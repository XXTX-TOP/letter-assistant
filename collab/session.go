package main

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"slices"
	"sort"
	"sync/atomic"
	"time"
)

type command struct {
	Media  bool            `json:"media"`
	Offset uint64          `json:"offset"`
	Body   []byte          `json:"bytes"`
	Cmd    string          `json:"cmd"`
	Name   string          `json:"name"`
	Key    string          `json:"key"`
	Code   string          `json:"code"`
	Field  string          `json:"field"`
	Draft  json.RawMessage `json:"draft,omitempty"`
	Patch  json.RawMessage `json:"patch,omitempty"`
	Seen   string          `json:"seen"`
	Serial uint64          `json:"serial"`
	Choice string          `json:"choice"`
	Index  *int            `json:"index,omitempty"`
}
type connected struct {
	peer *link
	room string
	err  error
}

type grant struct {
	name string
	last packet // Most recent accepted proposal metadata only, without document data.
}

type session struct {
	media             bool
	assets            map[string][]byte
	ctx               context.Context
	cancel            context.CancelFunc
	emit              func(event)
	device            *identity
	me                person
	mode              string
	room              string
	lookingFor        string
	remoteName        string
	networks          map[network]*discoveryBinding
	refreshed         time.Time
	invitations       map[string]invitation
	grants            map[string]grant
	blocked           map[string]bool
	links             map[string]*link
	found             chan invitation
	joined            chan connected
	inbox             chan incoming
	slots             chan struct{}
	dialing           bool
	redial            time.Time
	lastVersionNotice time.Time
	people            []person
	notified          bool
	dirtyPresence     bool
	noNetwork         bool
	bytesIn, bytesOut uint64
	replica
}

func newSession(ctx context.Context, device *identity, out func(event)) *session {
	child, cancel := context.WithCancel(ctx)
	return &session{ctx: child, cancel: cancel, device: device, emit: out,
		invitations: map[string]invitation{}, grants: map[string]grant{}, blocked: map[string]bool{},
		links: map[string]*link{}, found: make(chan invitation, 32), joined: make(chan connected),
		inbox: make(chan incoming, 4), slots: make(chan struct{}, maxPending)}
}
func (s *session) begin(cmd command) error {
	if s.mode != "" {
		return errors.New("请先退出当前协作。")
	}
	if label(cmd.Name, 24) == "" || cmd.Name != label(cmd.Name, 24) {
		return errors.New("请填入 1 至 24 个字的协作显示名。")
	}
	s.media = cmd.Media
	s.me = person{ID: s.device.id, Name: cmd.Name, Host: cmd.Cmd == "host"}
	switch cmd.Cmd {
	case "host":
		d, e := readDoc(cmd.Draft)
		if e != nil {
			return e
		}
		if d.attach.layout != "" && !s.media {
			return errAttachment
		}
		s.mode = "host"
		s.room = randomHex(16)
		s.startDocument(d, 1)
		s.editorReady = true
	case "browse":
		s.mode = "browse"
	default:
		return errProtocol
	}
	return nil
}

// Discovery sockets belong to one interface generation. Their failure or
// replacement must not close established, authenticated editing streams.
type discoveryBinding struct {
	cancel context.CancelFunc
	stops  []stopper
	failed atomic.Bool
}

func (b *discoveryBinding) fail() { b.failed.Store(true) }
func (b *discoveryBinding) close() {
	b.cancel()
	for _, socket := range b.stops {
		socket.Close()
	}
}
func (s *session) closeNetwork() {
	for n, b := range s.networks {
		b.close()
		delete(s.networks, n)
	}
}
func (s *session) finish() {
	for _, p := range s.links {
		if p.ready {
			p.end()
		}
	}
	timer := time.NewTimer(300 * time.Millisecond)
	defer timer.Stop()
	for _, p := range s.links {
		if !p.ready {
			continue
		}
		select {
		case <-p.done:
		case <-timer.C:
			return
		}
	}
}
func (s *session) close() {
	s.cancel()
	s.closeNetwork()
	for _, p := range s.links {
		p.close()
	}
}
func (s *session) connectNetwork(items []network) error {
	if s.networks == nil {
		s.networks = make(map[network]*discoveryBinding)
	}
	for n, b := range s.networks {
		if b.failed.Load() || !slices.Contains(items, n) {
			b.close()
			delete(s.networks, n)
			for k, hint := range s.invitations {
				if hint.local == n.host {
					delete(s.invitations, k)
				}
			}
		}
	}
	for _, n := range items {
		if s.networks[n] != nil {
			continue
		}
		ctx, stop := context.WithCancel(s.ctx)
		b := &discoveryBinding{cancel: stop}
		if s.me.Host {
			socket, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: n.ip()})
			if err != nil {
				stop()
				continue
			}
			ad, err := advertise(ctx, n, s.room, s.device.id, socket.Addr().(*net.TCPAddr).Port, b.fail)
			if err != nil {
				socket.Close()
				stop()
				continue
			}
			b.stops = []stopper{socket, ad}
			go s.accept(ctx, n, socket, s.room, s.me.Name, b.fail)
		} else {
			socket, err := listenForRooms(ctx, n, s.device.id, s.found, b.fail)
			if err != nil {
				stop()
				continue
			}
			b.stops = []stopper{socket}
		}
		s.networks[n] = b
	}
	if len(s.networks) == 0 {
		return errors.New("没有可用的同网连接。请核对 Wi-Fi、以太网和本地网络权限。离线编辑仍可使用。")
	}
	return nil
}
func (s *session) accept(ctx context.Context, n network, listener *net.TCPListener, room, name string, failed func()) {
	for {
		tcp, err := listener.AcceptTCP()
		if err != nil {
			if ctx.Err() == nil {
				failed()
			}
			return
		}
		peer := tcp.RemoteAddr().(*net.TCPAddr).AddrPort().Addr().Unmap()
		if !n.eligible(peer) {
			tcp.Close()
			continue
		}
		select {
		case s.slots <- struct{}{}:
			go func(raw net.Conn) {
				defer func() { <-s.slots }()
				c, e := establish(ctx, raw, s.device, room, "", name, true)
				if e != nil {
					raw.Close()
					if errors.Is(e, errDraftProtocol) {
						select {
						case s.joined <- connected{room: room, err: e}:
						case <-ctx.Done():
						}
					}
					return
				}
				select {
				case s.joined <- connected{c, room, nil}:
				case <-ctx.Done():
					c.close()
				}
			}(tcp)
		default:
			tcp.Close()
		}
	}
}
func (s *session) see(i invitation) {
	if i.last.Before(s.refreshed) {
		return
	}
	key := invitationKey(i)
	_, ok := s.invitations[key]
	if !ok && len(s.invitations) >= 64 {
		return
	}
	s.invitations[key] = i
	if !ok && s.mode == "browse" {
		s.notified = true
	}
}
func (s *session) dial(i invitation) {
	if s.dialing || len(s.links) > 0 || time.Since(i.last) > expiration || invitationKey(i) != s.lookingFor {
		return
	}
	s.dialing = true
	s.notified = true
	go func(name string) {
		dialer := net.Dialer{LocalAddr: &net.TCPAddr{IP: net.IP(i.local.AsSlice())}, Timeout: 4 * time.Second}
		raw, err := dialer.DialContext(s.ctx, "tcp4", tcpAddress(i.addr.Addr(), int(i.addr.Port())))
		var c *link
		if err == nil {
			c, err = establish(s.ctx, raw, s.device, i.room, i.pin, name, false)
			if err != nil {
				raw.Close()
			}
		}
		select {
		case s.joined <- connected{c, i.room, err}:
		case <-s.ctx.Done():
			if c != nil {
				c.close()
			}
		}
	}(s.me.Name)
}
func (s *session) join(key string) error {
	i, ok := s.invitations[key]
	if !ok || s.mode != "browse" || time.Since(i.last) > expiration {
		return errors.New("邀请已过期，请重新选择。")
	}
	s.mode = "guest"
	s.lookingFor = key
	s.room = i.room
	s.dial(i)
	s.status()
	return nil
}
func (s *session) admit(result connected) {
	p := result.peer
	if s.mode == "guest" {
		s.dialing = false
	}
	if result.room != s.room || s.mode == "browse" || result.err != nil || p == nil {
		if p != nil {
			p.close()
		}
		if result.room == s.room && errors.Is(result.err, errDraftProtocol) {
			// An incompatible reconnect cannot succeed by retrying. Leave
			// local changes untouched and let the participant choose to exit.
			if s.mode == "guest" {
				s.lookingFor = ""
				if s.confirmed == nil {
					s.mode = "browse"
					s.room = ""
				}
				s.status()
			}
			if s.mode != "host" || time.Since(s.lastVersionNotice) > 10*time.Second {
				s.lastVersionNotice = time.Now()
				s.warn(errDraftProtocol)
			}
			return
		}
		if s.mode == "guest" && result.room == s.room {
			if s.confirmed == nil {
				s.mode = "browse"
				s.room = ""
				s.lookingFor = ""
				s.warn(errors.New("未能连接该邀请，请核对房间号和网络。"))
			} else {
				s.redial = time.Now().Add(5 * time.Second)
			}
			s.status()
		}
		return
	}
	if len(s.links) >= maxPending || s.blocked[p.peer.ID] || p.session != s.room || p.peer.Host == s.me.Host {
		p.close()
		return
	}
	for _, existing := range s.links {
		if existing.peer.ID == p.peer.ID || !s.me.Host {
			p.close()
			return
		}
	}
	s.links[p.id] = p
	go p.writeLoop()
	go p.readLoop(s.ctx, s.inbox)
	if s.grants[p.peer.ID].name == p.peer.Name {
		p.resuming = true
		if !s.confirm(p, p.code) {
			s.drop(p, false)
		}
	} else {
		s.status()
	}
}
func (s *session) confirm(p *link, code string) bool {
	if p == nil || p.code != code || p.approveLocal || time.Since(p.born) > confirmationTimeout {
		return false
	}
	if p.send(packet{Type: "confirm", Token: p.code}) != nil {
		return false
	}
	p.approveLocal = true
	s.activate(p)
	s.status()
	return true
}
func (s *session) activate(p *link) {
	if !p.approveLocal || !p.approveRemote || p.active.Load() {
		return
	}
	if s.me.Host {
		live := 1
		for _, c := range s.links {
			if c.active.Load() {
				live++
			}
		}
		if live >= maxPeople {
			s.drop(p, true)
			s.warn(errors.New("这个文稿已达在线人数上限。"))
			return
		}
	}
	if !p.resuming {
		s.grants[p.peer.ID] = grant{name: p.peer.Name}
	}
	p.active.Store(true)
	if !s.me.Host {
		s.remoteName = p.peer.Name
		msg := packet{Type: "sync", Receipts: true, Media: s.media}
		if s.confirmed != nil {
			msg.Base = s.rev
			msg.Hash = s.confirmed.hash
			if p.resuming && s.inFlight != nil {
				msg.Token = s.inFlight.token
			}
		}
		if p.send(msg) != nil {
			p.close()
		}
	}
}
func (s *session) drop(p *link, revoke bool) {
	if p == nil || s.links[p.id] != p {
		return
	}
	if revoke {
		delete(s.grants, p.peer.ID)
		s.blocked[p.peer.ID] = true
	}
	delete(s.links, p.id)
	p.close()
	s.bytesIn += p.bytesIn.Load()
	s.bytesOut += p.bytesOut.Load()
	if s.me.Host {
		s.presence()
	} else {
		s.people = nil
		if s.confirmed == nil {
			s.mode = "browse"
			s.lookingFor = ""
			s.room = ""
			s.grants = map[string]grant{}
		} else if revoke {
			s.lookingFor = ""
		}
		s.redial = time.Now().Add(2 * time.Second)
	}
	s.status()
}
func (s *session) receive(item incoming) {
	p, m := item.link, item.msg
	if item.challenge != nil {
		defer close(item.challenge)
	}
	if s.links[p.id] != p {
		return
	}
	if item.err != nil {
		s.drop(p, false)
		return
	}
	if !p.active.Load() {
		if m.Type != "confirm" || m.Token != p.code || p.approveRemote || time.Since(p.born) > confirmationTimeout {
			s.drop(p, false)
			return
		}
		p.approveRemote = true
		s.activate(p)
		s.status()
		return
	}
	if m.Type == "end" {
		if s.me.Host {
			s.drop(p, false)
		} else {
			s.drop(p, true)
			s.warn(errors.New("发起人已结束共享，当前文稿保留在本机。"))
		}
		return
	}
	if e := s.handlePacket(p, m); e != nil {
		s.drop(p, false)
		if !s.me.Host {
			s.warn(errors.New("收到的版本无法验证，已暂停同步并保留本地稿。"))
		}
	}
}
func (s *session) activeHost() *link {
	if s.me.Host {
		return nil
	}
	for _, p := range s.links {
		if p.ready {
			return p
		}
	}
	return nil
}
func (s *session) broadcast(msg packet) {
	raw, e := encode(msg)
	if e != nil {
		return
	}
	for _, p := range s.links {
		if p.ready && p.active.Load() {
			_ = p.enqueue(raw)
		}
	}
}
func (s *session) presence() {
	if !s.me.Host {
		return
	}
	s.dirtyPresence = false
	s.people = []person{s.localPresence()}
	for _, p := range s.links {
		if p.ready {
			a := p.peer
			if p.receipts {
				a.Applied = appliedVersion(p.applied)
			}
			s.people = append(s.people, a)
		}
	}
	sort.Slice(s.people[1:], func(i, j int) bool { return s.people[1+i].ID < s.people[1+j].ID })
	s.broadcast(packet{Type: "people", People: s.people})
	s.notified = true
}
func (s *session) tick(now time.Time) {
	for key, i := range s.invitations {
		if now.Sub(i.last) > expiration {
			delete(s.invitations, key)
			if s.mode == "browse" {
				s.notified = true
			}
		}
	}
	for _, p := range s.links {
		if !p.ready && now.Sub(p.born) > confirmationTimeout {
			s.drop(p, false)
		}
	}
	// A verified snapshot can arrive just before a disconnect loses "ready".
	// It already pins this replica to its room, even before the first display.
	if s.mode == "guest" && s.lookingFor != "" && s.confirmed != nil && len(s.links) == 0 && !s.dialing && !now.Before(s.redial) {
		if i, ok := s.invitations[s.lookingFor]; ok {
			s.dial(i)
		}
	}
	s.updateReceipt()
	if s.dirtyPresence {
		s.presence()
	}
	if s.notified {
		s.status()
	}
}
func (s *session) needsDiscovery(items []network) bool {
	if len(s.networks) != len(items) {
		return true
	}
	for _, n := range items {
		if b := s.networks[n]; b == nil || b.failed.Load() {
			return true
		}
	}
	return false
}
func (s *session) refreshNetworks(items []network, force bool) {
	if force {
		s.closeNetwork()
		clear(s.invitations)
		s.refreshed = time.Now()
		s.redial = time.Time{}
	} else if !s.needsDiscovery(items) {
		return
	}
	e := s.connectNetwork(items)
	if e != nil && (!s.noNetwork || force) {
		s.warn(e)
	}
	wasOffline := s.noNetwork
	s.noNetwork = e != nil
	if wasOffline != s.noNetwork {
		if s.me.Host {
			s.dirtyPresence = true
		} else if p := s.activeHost(); p != nil {
			// A discovery outage may leave a healthy encrypted stream. Clear
			// focus there too, then replay the latest field after recovery.
			_ = p.send(packet{Type: "focus", Field: s.localPresence().Field})
		}
	}
	s.status()
}
func (s *session) warn(e error) { s.emit(event{"event": "error", "message": e.Error()}) }
