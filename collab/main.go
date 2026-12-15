// LetterPeer is a private, on-demand child process. Its only local interface
// is the two anonymous pipes inherited from the desktop application. EOF,
// stop, or a parent disconnect closes every invitation and live socket.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

func (s *session) invitesOnly() bool {
	if s.internet || s.overlay {
		return true
	}
	for _, b := range s.networks {
		if b.udp != nil && !b.retryUDP() {
			return false
		}
	}
	return len(s.networks) > 0
}

func (s *session) status() {
	s.notified = false
	rooms, pending, problems := []event{}, []event{}, []event{}
	sent, received := s.bytesOut, s.bytesIn
	awaitingPeer := false
	if s.mode == "browse" {
		for key, i := range s.invitations {
			rooms = append(rooms, event{"key": key, "code": visibleCode(i.room)})
		}
		sort.Slice(rooms, func(i, j int) bool { return rooms[i]["key"].(string) < rooms[j]["key"].(string) })
	}
	for _, p := range s.links {
		if s.internet && s.me.Host && p.approveLocal && !p.active.Load() {
			awaitingPeer = true
		}
		if !p.active.Load() && !p.approveLocal {
			pending = append(pending, event{"key": p.id, "code": p.code, "peer": p.peer})
		}
		sent += p.bytesOut.Load()
		received += p.bytesIn.Load()
	}
	for _, c := range s.conflicts {
		a, b := compareValues(c.local, c.remote)
		problems = append(problems, event{"field": fieldLabel(c.path), "local": a, "remote": b})
	}
	phase := s.mode
	if s.noNetwork {
		phase = "offline"
	} else if len(pending) > 0 {
		phase = "confirm"
	} else if awaitingPeer {
		phase = "waiting"
	} else if s.mode == "guest" {
		switch {
		case s.activeHost() != nil:
			phase = "online"
		case s.dialing:
			phase = "connecting"
		case len(s.links) > 0:
			phase = "waiting"
		case s.lookingFor == "":
			phase = "ended"
		default:
			phase = "offline"
		}
	}
	self, persons := s.statusPeople()
	doc := ""
	if s.working != nil {
		doc = s.working.kind
	}
	state := event{"event": "status", "mode": s.mode, "phase": phase, "self": self, "people": persons, "pending": pending,
		"invite": s.shareCode(), "inviteOnly": s.invitesOnly(), "overlay": s.overlay, "rooms": rooms, "room": visibleCode(s.room), "kind": doc, "rev": s.rev,
		"dirty": s.working != nil && (!same(s.working, s.confirmed) || s.inFlight != nil), "conflicts": problems, "choiceKey": s.conflictKey,
		"in": received, "out": sent, "serial": s.serial}
	if s.internet {
		state["internet"] = true
		if x := s.exchange; x != nil {
			state["exchange"] = x.step
			state["exchangeCode"] = x.code
		}
	}
	s.emit(state)
}
func (s *session) do(c command) error {
	// A panel can finish saving its safety copy after the socket dropped or
	// while a newer draft is still waiting for the editor. Keep both versions
	// until the current room and the working view are confirmed again.
	if c.Cmd == "resolve" || c.Cmd == "restore" {
		if s.noNetwork || s.mode == "guest" && s.activeHost() == nil ||
			!s.editorReady || len(s.views) != 1 || !same(s.views[0].draft, s.working) {
			return errors.New("连接或文稿已变化，未替换内容。请等同步完成后重新核对。")
		}
	}
	switch c.Cmd {
	case "fetch":
		return s.fetch(c)
	case "direct":
		if s.internet {
			return s.internetCode(c.Code)
		}
		return s.directJoin(c.Code)
	case "join":
		return s.join(c.Key)
	case "confirm":
		if !s.confirm(s.links[c.Key], c.Code) {
			return errors.New("核对码已失效，请重新连接。")
		}
	case "deny":
		p := s.links[c.Key]
		if p == nil || p.ready {
			return errProtocol
		}
		if s.me.Host {
			s.drop(p, true)
		} else {
			s.drop(p, false)
		}
	case "remove":
		if !s.me.Host || !validHex(c.Key, 64) || c.Key == s.me.ID {
			return errProtocol
		}
		delete(s.grants, c.Key)
		s.blocked[c.Key] = true
		for _, p := range s.links {
			if p.peer.ID == c.Key {
				if p.ready {
					p.end()
					select {
					case <-p.done:
					case <-time.After(260 * time.Millisecond):
					}
				}
				s.drop(p, true)
			}
		}
	case "focus":
		k := label(strings.TrimSpace(c.Field), 60)
		if s.me.Field != k {
			s.me.Field = k
			if s.me.Host {
				s.dirtyPresence = true
			} else if p := s.activeHost(); p != nil && !s.noNetwork {
				return p.send(packet{Type: "focus", Field: k})
			}
		}
	case "seen":
		s.displayed(c)
	case "edit":
		return s.edit(c)
	case "resolve":
		return s.resolve(c)
	case "restore":
		return s.restore(c.Key)
	case "history":
		s.emit(event{"event": "history", "entries": s.historyJSON()})
	case "status":
		s.status()
	case "refresh":
		if s.internet {
			return s.newOffer()
		}
		s.refreshNetworks(primaryNetworks(s.overlay), true)
	default:
		return errProtocol
	}
	return nil
}
func (s *session) loop(commands <-chan command) {
	defer s.close()
	// Coalesce receipts and presence after activity without polling an idle
	// editor at typing frequency. A fixed start avoids starvation under load.
	var flush <-chan time.Time
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	var networkChanges <-chan time.Time
	if !s.internet {
		scan := time.NewTicker(15 * time.Second)
		defer scan.Stop()
		networkChanges = scan.C
	}
	s.status()
	for {
		select {
		case <-s.ctx.Done():
			return
		case cmd, ok := <-commands:
			if !ok || cmd.Cmd == "stop" {
				s.finish()
				return
			}
			if e := s.do(cmd); e != nil {
				if cmd.Cmd == "edit" {
					// A malformed local edit must never be overwritten on the next
					// network tick. End sharing and let the editor keep the local text.
					s.warn(e)
					s.finish()
					return
				}
				s.warn(e)
			}
			if s.notified {
				s.status()
			}
		case m := <-s.internetEvents:
			s.internetProgress(m)
		case p := <-s.joined:
			s.admit(p)
		case item := <-s.inbox:
			s.receive(item)
		case hit := <-s.found:
			s.see(hit)
		case <-flush:
			flush = nil
			s.flushStatus()
			continue
		case now := <-tick.C:
			s.tick(now)
			continue
		case <-networkChanges:
			s.refreshNetworks(primaryNetworks(s.overlay), false)
		}
		if flush == nil {
			flush = time.After(45 * time.Millisecond)
		}
	}
}
func readCommands(ctx context.Context, in io.Reader, lines chan<- command) {
	defer close(lines)
	sc := bufio.NewScanner(in)
	sc.Buffer(make([]byte, 4096), maxDocument+131072)
	for sc.Scan() {
		var cmd command
		if json.Unmarshal(sc.Bytes(), &cmd) != nil || cmd.Cmd == "" {
			return
		}
		select {
		case lines <- cmd:
		case <-ctx.Done():
			return
		}
	}
}
func run(folder string, in io.Reader, out io.Writer) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	lines := make(chan command, 2)
	go readCommands(ctx, in, lines)
	writer := json.NewEncoder(out)
	emit := func(e event) {
		if writer.Encode(e) != nil {
			cancel()
		}
	}
	first, ok := <-lines
	if !ok || first.Cmd == "stop" {
		return
	}
	if first.Cmd != "host" && first.Cmd != "browse" {
		emit(event{"event": "error", "message": "请先选择共享当前文稿或查找同网邀请。"})
		return
	}
	device, e := loadIdentity(folder)
	if e != nil {
		emit(event{"event": "error", "message": "未能读取本机协作身份，请检查账户和存储权限。"})
		return
	}
	s := newSession(ctx, device, emit)
	defer s.close()
	if e = s.begin(first); e == nil {
		if e = s.seed(lines); e == nil {
			e = s.startNetwork()
		}
	}
	if e != nil {
		s.warn(e)
	} else {
		s.loop(lines)
	}
	emit(event{"event": "closed"})
}
func main() {
	if len(os.Args) == 2 && os.Args[1] == "--licenses" {
		if printNotices(os.Stdout) != nil {
			os.Exit(1)
		}
		return
	}
	if len(os.Args) != 3 || os.Args[1] != "--storage" || !filepath.IsAbs(os.Args[2]) || filepath.Base(os.Args[2]) != "Peers.noindex" {
		return
	}
	run(os.Args[2], os.Stdin, os.Stdout)
}
