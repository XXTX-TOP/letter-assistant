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
	Internet   bool            `json:"internet"`
	DirectName string          `json:"directName"`
	Overlay    bool            `json:"overlay"`
	Media      bool            `json:"media"`
	Offset     uint64          `json:"offset"`
	Body       []byte          `json:"bytes"`
	Cmd        string          `json:"cmd"`
	Name       string          `json:"name"`
	Key        string          `json:"key"`
	Code       string          `json:"code"`
	Field      string          `json:"field"`
	Draft      json.RawMessage `json:"draft,omitempty"`
	Patch      json.RawMessage `json:"patch,omitempty"`
	Seen       string          `json:"seen"`
	Serial     uint64          `json:"serial"`
	Choice     string          `json:"choice"`
	Index      *int            `json:"index,omitempty"`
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
	internet          bool
	exchange          *exchange
	internetEvents    chan progress
	overlay           bool
	destination       *directHint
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
	retryDelay        time.Duration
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
	// Never put an internet session's name in the legacy start field.
	// An older helper must refuse the command, not quietly advertise on LAN.
	if cmd.Internet {
		if cmd.Name != "" || cmd.Overlay {
			return errors.New("每次协作只能选择一种连接方式。")
		}
		cmd.Name = cmd.DirectName
	} else if cmd.DirectName != "" {
		return errProtocol
	}
	if label(cmd.Name, 24) == "" || cmd.Name != label(cmd.Name, 24) {
		return errors.New("请填入 1 至 24 个字的协作显示名。")
	}
	if cmd.Internet {
		s.internet = true
		s.internetEvents = make(chan progress)
	}
	s.overlay = cmd.Overlay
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
	port   uint16
	udp    *announcer
	cancel context.CancelFunc
	stops  []stopper
	failed atomic.Bool
}

type announcer struct {
	cancel context.CancelFunc
	socket stopper
	failed atomic.Bool
}

func (b *discoveryBinding) stopUDP() {
	if a := b.udp; a != nil {
		a.cancel()
		if a.socket != nil {
			a.socket.Close()
		}
		b.udp = nil
	}
}
func (b *discoveryBinding) retryUDP() bool { return b.udp != nil && b.udp.failed.Load() }
func (s *session) startUDP(n network, b *discoveryBinding) {
	b.stopUDP()
	if s.overlay {
		return
	}
	ctx, cancel := context.WithCancel(s.ctx)
	a := &announcer{cancel: cancel}
	b.udp = a
	failed := func() { a.failed.Store(true) }
	var err error
	if s.me.Host {
		a.socket, err = advertise(ctx, n, s.room, s.device.id, int(b.port), failed)
	} else {
		a.socket, err = listenForRooms(ctx, n, s.device.id, s.found, failed)
	}
	if err != nil {
		failed()
		cancel()
	}
}
func (b *discoveryBinding) fail() { b.failed.Store(true) }
func (b *discoveryBinding) close() {
	b.cancel()
	b.stopUDP()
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
	if s.internet {
		return errProtocol
	}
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
		if (n.subnet == tailnet4) != s.overlay {
			continue
		}
		if existing := s.networks[n]; existing != nil {
			if existing.retryUDP() {
				s.startUDP(n, existing)
			}
			continue
		}
		ctx, stop := context.WithCancel(s.ctx)
		b := &discoveryBinding{cancel: stop}
		if s.me.Host {
			port := 0
			if s.overlay {
				port = tailnetPort
			}
			socket, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: n.ip(), Port: port})
			if err != nil {
				stop()
				continue
			}
			b.port = socket.Addr().(*net.TCPAddr).AddrPort().Port()
			b.stops = []stopper{socket}
			go s.accept(ctx, n, socket, s.room, s.me.Name, b.fail)
		}
		s.networks[n] = b
		// Losing discovery must not close an invitation's TCP listener.
		s.startUDP(n, b)
	}
	if len(s.networks) == 0 {
		if s.overlay {
			if len(items) > 0 && s.me.Host {
				return errors.New("无法在 Tailscale 上共享。请核对本机 TCP 41764 是否已在使用。")
			}
			return errors.New("未找到已连接的 Tailscale IPv4 网卡。请先连接，或取消此选项使用局域网。")
		}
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
	if s.internet || s.overlay || i.last.Before(s.refreshed) {
		return
	}
	key := invitationKey(i)
	_, ok := s.invitations[key]
	if !ok && len(s.invitations) >= 64 {
		return
	}
	s.invitations[key] = i
	if s.mode == "guest" && s.lookingFor == key && !ok && s.confirmed != nil && len(s.links) == 0 {
		s.retryDelay = 0
		s.redial = time.Time{}
	}
	if !ok && s.mode == "browse" {
		s.notified = true
	}
}
func (s *session) dial(options ...invitation) {
	if s.dialing || len(s.links) > 0 || len(options) == 0 {
		return
	}
	for _, i := range options {
		if time.Since(i.last) > expiration || invitationKey(i) != s.lookingFor {
			return
		}
	}
	s.dialing = true
	s.notified = true
	go func(name string) {
		ctx, cancel := context.WithTimeout(s.ctx, 14*time.Second)
		defer cancel()
		var c *link
		var err error
		for _, i := range options {
			timeout := 4 * time.Second
			if len(options) > 1 {
				timeout = 1500 * time.Millisecond
			}
			dialer := net.Dialer{LocalAddr: &net.TCPAddr{IP: net.IP(i.local.AsSlice())}, Timeout: timeout}
			var raw net.Conn
			raw, err = dialer.DialContext(ctx, "tcp4", i.addr.String())
			if err != nil {
				continue
			}
			c, err = establish(ctx, raw, s.device, i.room, i.pin, name, false)
			if err == nil {
				break
			}
			raw.Close()
			if errors.Is(err, errDraftProtocol) {
				break
			}
		}
		select {
		case s.joined <- connected{c, options[0].room, err}:
		case <-s.ctx.Done():
			if c != nil {
				c.close()
			}
		}
	}(s.me.Name)
}
func (s *session) join(key string) error {
	i, ok := s.invitations[key]
	if s.internet || s.overlay || !ok || s.mode != "browse" || time.Since(i.last) > expiration {
		return errors.New("邀请已过期，请重新选择。")
	}
	s.destination = nil
	s.mode = "guest"
	s.lookingFor = key
	s.room = i.room
	s.dial(i)
	s.status()
	return nil
}

// Back off while a peer stays away. A fresh beacon after expiry, a change
// of interface or an explicit refresh allows an immediate new attempt.
func (s *session) retryLater(now time.Time) {
	s.retryDelay = min(20*time.Second, max(2*time.Second, s.retryDelay*2))
	s.redial = now.Add(s.retryDelay)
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
				s.destination = nil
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
				if errors.Is(result.err, errPeerChanged) {
					s.warn(errPeerChanged)
				} else if errors.Is(result.err, errPeerCertificate) {
					s.warn(errPeerCertificate)
				} else if s.overlay {
					s.warn(errors.New("跨网连接未成功。请确认双方 Tailscale 在线、允许访问 TCP 41764，并重新复制本次邀请。"))
				} else {
					s.warn(errors.New("无法连接发起人。请确认仍在共享、同一网段且允许设备互访，再复制最新邀请。"))
				}
				s.destination = nil
			} else {
				s.retryLater(time.Now())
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
		s.rememberRoute(p)
		s.retryDelay = 0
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
		if s.lookingFor == "" {
			s.destination = nil
		}
		s.retryLater(time.Now())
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
		unconfirmed := !s.me.Host && s.confirmed == nil && !p.active.Load()
		s.drop(p, false)
		if unconfirmed {
			s.warn(errors.New("未完成双方确认，尚未收到文稿。请与发起人核对是否拒绝或超时。"))
		}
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
	if !s.internet && s.mode == "guest" && s.lookingFor != "" && s.confirmed != nil && len(s.links) == 0 && !s.dialing && !now.Before(s.redial) {
		s.reconnect()
	}
	s.flushStatus()
}
func (s *session) flushStatus() {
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
		if b := s.networks[n]; b == nil || b.failed.Load() || b.retryUDP() {
			return true
		}
	}
	return false
}
func (s *session) refreshNetworks(items []network, force bool) {
	if s.internet {
		return
	}
	if force {
		// Refresh discovery in place, so printed invitations stay valid.
		for _, b := range s.networks {
			if b.udp != nil {
				b.udp.failed.Store(true)
			}
		}
		clear(s.invitations)
		s.refreshed = time.Now()
	} else if !s.needsDiscovery(items) {
		return
	}
	e := s.connectNetwork(items)
	if e != nil && (!s.noNetwork || force) {
		s.warn(e)
	}
	wasOffline := s.noNetwork
	s.noNetwork = e != nil
	if force || wasOffline && !s.noNetwork {
		s.redial = time.Time{}
		s.retryDelay = 0
	}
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
