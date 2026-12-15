package main

import (
	"encoding/json"
	"errors"
	"strings"
	"time"
)

type view struct {
	id    string
	draft *document
	rev   uint64
}
type proposal struct {
	token string
	sent  *document
}
type replica struct {
	editorReady        bool // host source or the first acknowledged guest view
	rev                uint64
	confirmed, working *document
	inFlight           *proposal
	history            journal
	conflicts          []conflict
	conflictKey        string
	serial             uint64
	views              []view
}

func (r *replica) startDocument(doc *document, rev uint64) {
	r.rev = rev
	r.working = doc
	r.confirmed = doc
	r.views = []view{{draft: doc, rev: rev}}
}

// Each UI edit names the snapshot the user could actually see. A delayed
// UI acknowledgement cannot reverse a concurrent change or IME composition.
func (s *session) display() {
	if s.working == nil {
		return
	}
	// Keep the visible base plus one outstanding delivery. An editor can be
	// printing, waiting for consent or composing for arbitrarily many revisions.
	// The actor still accepts changes and will emit only the newest view on ack.
	if len(s.views) > 1 {
		return
	}
	// Identical content may be delivered again after undo or reconnect.
	// An earlier receipt must not acknowledge this delivery.
	key := randomHex(32)
	s.views = append(s.views, view{id: key, draft: s.working, rev: s.rev})
	s.emit(event{"event": "draft", "seen": key, "serial": s.serial, "draft": s.working.raw, "rev": s.rev, "kind": s.working.kind})
}
func (s *session) displayed(cmd command) {
	if cmd.Serial != s.serial || len(s.views) != 2 || s.views[1].id != cmd.Seen {
		return
	}
	v := s.views[1]
	s.views = []view{v}
	s.editorReady = v.rev == s.rev
	s.notified = true
	if v.rev != s.rev || !same(v.draft, s.working) {
		s.display()
	}
}
func (s *session) setConflicts(changes []conflict) {
	if len(changes) == 0 && len(s.conflicts) == 0 {
		return
	}
	check := map[string]bool{}
	out := []conflict{}
	for _, list := range [][]conflict{s.conflicts, changes} {
		for _, c := range list {
			key := strings.Join(c.path, "/")
			if check[key] {
				continue
			}
			check[key] = true
			mine, other := field(s.working.fields, c.path), field(s.confirmed.fields, c.path)
			if mine.equal(other) {
				continue
			}
			// A whole draft, table, or annotation already contains the
			// dependent rows. Never offer a contradictory child choice.
			blocked := false
			for i := 0; i < len(out); {
				prior := strings.Join(out[i].path, "/")
				if prior == "" || strings.HasPrefix(key, prior+"/") {
					blocked = true
					break
				}
				if key == "" || strings.HasPrefix(prior, key+"/") {
					out = append(out[:i], out[i+1:]...)
				} else {
					i++
				}
			}
			if !blocked {
				out = append(out, conflict{c.path, mine, other})
			}
			if len(out) > 32 {
				s.conflicts = []conflict{{nil, field(s.working.fields, nil), field(s.confirmed.fields, nil)}}
				s.conflictKey = randomHex(12)
				return
			}
		}
	}
	s.conflicts = out
	s.conflictKey = randomHex(12)
}
func (s *session) edit(cmd command) error {
	if s.working == nil {
		return errors.New("请先等待共享文稿同步完成。")
	}
	if cmd.Serial == 0 || cmd.Serial <= s.serial {
		return nil
	}
	var base, next *document
	var e error
	if len(cmd.Patch) > 0 {
		// Only the first view was acknowledged by this editor. A newer view
		// can already be queued while a local IME session is finishing.
		if len(cmd.Draft) > 0 || s.serial == 0 || cmd.Serial != s.serial+1 || len(s.views) == 0 || s.views[0].id != cmd.Seen {
			return errProtocol
		}
		base = s.views[0].draft
		next, e = applyChanges(base, cmd.Patch, true)
	} else {
		next, e = readDoc(cmd.Draft)
		for i := len(s.views) - 1; i >= 0; i-- {
			if s.views[i].id == cmd.Seen {
				base = s.views[i].draft
				break
			}
		}
	}
	if e != nil {
		return e
	}
	if next.attach.layout != s.working.attach.layout {
		return errAttachment
	}
	if next.kind != s.working.kind {
		return errTemplate
	}
	if base == nil {
		return errors.New("当前视图已过期，已暂停同步。请先保存本机草稿，再重新加入。")
	}
	value, issues, e := merge(base, next, s.working)
	if e != nil {
		return e
	}
	// The editor still holds next, not the merged view, until it acknowledges.
	s.views = []view{{id: cmd.Seen, draft: next, rev: s.rev}}
	s.serial = cmd.Serial
	s.working = value
	s.setConflicts(issues)
	if !same(value, next) || (s.mode != "" && !s.editorReady) {
		s.display()
	}
	return s.flush()
}
func (s *session) resolve(cmd command) error {
	if cmd.Key != s.conflictKey || len(s.conflicts) == 0 {
		return errors.New("冲突已发生变化，请重新核对。")
	}
	// The revision-scoped key binds the index to exactly the comparison
	// the editor saw. An old all-or-nothing client may resolve just one row.
	at := 0
	if cmd.Index != nil {
		at = *cmd.Index
	} else if len(s.conflicts) != 1 {
		return errors.New("请逐项核对需要保留的内容。")
	}
	if at < 0 || at >= len(s.conflicts) {
		return errProtocol
	}
	prior := s.working
	switch cmd.Choice {
	case "remote":
		next, e := useRemote(s.working, s.confirmed, s.conflicts[at:at+1])
		if e != nil {
			return e
		}
		s.working = next
	case "local":
	default:
		return errProtocol
	}
	copy(s.conflicts[at:], s.conflicts[at+1:])
	s.conflicts[len(s.conflicts)-1] = conflict{}
	s.conflicts = s.conflicts[:len(s.conflicts)-1]
	s.conflictKey = ""
	s.setConflicts(nil)
	if !same(prior, s.working) {
		s.display()
	}
	return s.flush()
}
func (s *session) restore(token string) error {
	if s.working == nil || len(s.conflicts) > 0 || s.inFlight != nil || !same(s.confirmed, s.working) {
		return errors.New("请等待同步完成并先处理冲突。")
	}
	doc, changes, e := s.history.undo(token, s.me.ID, s.working)
	if e != nil {
		return errors.New("仅可恢复本次会话内自己已确认的修改。")
	}
	if len(changes) > 0 {
		return errors.New("该处已有其他改动，已取消恢复。请对照记录手工合并。")
	}
	if same(s.working, doc) {
		return errors.New("该处已经是原内容。")
	}
	s.working = doc
	s.display()
	return s.flush()
}
func (s *session) flush() error {
	defer func() { s.notified = true }()
	if len(s.conflicts) > 0 || s.working == nil || same(s.working, s.confirmed) || s.inFlight != nil {
		return nil
	}
	p := s.activeHost()
	if !s.me.Host && p == nil {
		return nil
	}
	data, e := delta(s.confirmed, s.working)
	if e != nil {
		return e
	}
	msg := packet{Type: "proposal", Token: randomHex(16), Base: s.rev, Hash: s.confirmed.hash, Result: s.working.hash, Data: data}
	if s.me.Host {
		return s.commit(msg, s.working, s.me)
	}
	if e := p.send(msg); e != nil {
		if errors.Is(e, errClosed) {
			// The reader will deliver any final acknowledgements and the drop.
			// Keep this valid local edit for the next sync instead of ending the session.
			return nil
		}
		return e
	}
	s.inFlight = &proposal{msg.Token, s.working}
	return nil
}

func (s *session) record(next *document, msg packet, own bool) error {
	if msg.Actor == nil || msg.Rev != s.rev+1 || msg.Base != s.rev || msg.Hash != s.confirmed.hash || next.hash != msg.Result ||
		!validHex(msg.Token, 32) || !validPerson(*msg.Actor) || msg.Time <= 0 || next.kind != s.confirmed.kind {
		return errProtocol
	}
	before := s.confirmed
	working := s.working
	var issues []conflict
	if !own {
		var e error
		working, issues, e = merge(before, s.working, next)
		if e != nil {
			return e
		}
	}
	// A merged IME edit may have queued its exact visible result just before
	// this actor committed it. Bind that in-flight delivery to the commit.
	// Never transfer a receipt from an earlier connection or a different view.
	if own && len(s.views) == 2 && s.views[1].rev != 0 && s.views[1].rev == msg.Base && same(s.views[1].draft, next) {
		s.views[1].rev = msg.Rev
	}
	s.rev = msg.Rev
	s.confirmed = next
	s.working = working
	s.inFlight = nil
	s.setConflicts(issues)
	item := s.history.add(before, next, msg, time.UnixMilli(msg.Time))
	s.emit(event{"event": "change", "entry": item.display(s.me.ID), "rev": s.rev})
	s.notified = true
	return nil
}
func (s *session) commit(msg packet, next *document, actor person) error {
	if same(s.confirmed, next) {
		return errProtocol
	}
	m := packet{Type: "change", Base: s.rev, Hash: s.confirmed.hash, Rev: s.rev + 1, Token: msg.Token,
		Actor: &actor, Result: next.hash, Data: msg.Data, Time: time.Now().UnixMilli()}
	before := s.working
	if e := s.record(next, m, actor.ID == s.me.ID); e != nil {
		return e
	}
	if g, ok := s.grants[actor.ID]; ok && g.name == actor.Name {
		g.last = m
		g.last.Data = nil
		s.grants[actor.ID] = g
	}
	s.broadcast(m)
	if !same(s.working, before) {
		s.display()
	}
	return nil
}
func (s *session) serve(p *link, m packet) error {
	if p.ready {
		return errProtocol
	}
	if s.confirmed.attach.layout != "" && !m.Media {
		return p.send(packet{Type: "media-required"})
	}
	sent := false
	snapshot := packet{Type: "snapshot", Rev: s.rev, Hash: s.confirmed.hash, Data: s.confirmed.raw}
	g := s.grants[p.peer.ID]
	if m.Base > 0 && validHex(m.Hash, 64) && g.name == p.peer.Name && p.resuming {
		if recent, ok := s.history.since(m.Base, m.Hash, s.rev, s.confirmed.hash); ok {
			for _, diff := range recent {
				if e := p.send(diff); e != nil {
					return e
				}
			}
			sent = true
		} else if last := g.last; m.Token != "" && m.Token == last.Token && m.Base == last.Base && m.Hash == last.Hash {
			// The replay window has expired. Return only this authenticated
			// device's missing receipt alongside the current full snapshot.
			snapshot.Token, snapshot.Base, snapshot.Result = last.Token, last.Base, last.Result
			snapshot.Actor, snapshot.Time = last.Actor, last.Time
		}
	}
	if !sent {
		if e := p.send(snapshot); e != nil {
			return e
		}
	}
	p.receipts = m.Receipts
	if e := p.send(packet{Type: "ready", Receipts: p.receipts, Rev: s.rev, Hash: s.confirmed.hash}); e != nil {
		return e
	}
	p.ready = true
	s.presence()
	return nil
}
func (s *session) hostPacket(p *link, m packet) error {
	if m.Type == "sync" {
		return s.serve(p, m)
	}
	if !p.ready {
		return errProtocol
	}
	switch m.Type {
	case "applied":
		return s.acceptReceipt(p, m)
	case "want":
		return s.offerPiece(p, m)
	case "focus":
		if m.Field != "" && label(m.Field, 60) != m.Field {
			return errProtocol
		}
		if p.peer.Field != m.Field {
			p.peer.Field = m.Field
			s.dirtyPresence = true
		}
		return nil
	case "proposal":
		if !validHex(m.Token, 32) || !validHex(m.Result, 64) || m.Base == 0 || m.Actor != nil || m.People != nil {
			return errProtocol
		}
		if m.Hash != s.confirmed.hash || m.Base != s.rev {
			// The authoritative updates are already ahead of the retry in this
			// connection's ordered queue. Never apply an edit to an unagreed base.
			return p.send(packet{Type: "retry", Token: m.Token, Rev: s.rev, Hash: s.confirmed.hash})
		}
		next, e := applyPatch(s.confirmed, m.Data)
		if e != nil || next.hash != m.Result {
			return errProtocol
		}
		return s.commit(m, next, p.peer)
	default:
		return errProtocol
	}
}
func validPerson(a person) bool {
	return validHex(a.ID, 64) && a.Name != "" && label(a.Name, 24) == a.Name && label(a.Field, 60) == a.Field
}
func (s *session) acceptSnapshot(m packet) error {
	if m.Rev == 0 || m.Rev < s.rev {
		return errProtocol
	}
	next, e := readDoc(m.Data)
	if e != nil || next.hash != m.Hash {
		return errProtocol
	}
	if next.attach.layout != "" && !s.media || s.confirmed != nil && s.confirmed.attach.layout != next.attach.layout {
		return errAttachment
	}
	if m.Token != "" {
		if s.confirmed == nil || s.inFlight == nil || m.Token != s.inFlight.token || m.Base != s.rev || m.Rev <= m.Base ||
			m.Result != s.inFlight.sent.hash || m.Actor == nil || m.Actor.ID != s.me.ID || m.Actor.Name != s.me.Name || m.Actor.Host ||
			next.kind != s.confirmed.kind || m.Rev == m.Base+1 && next.hash != m.Result {
			return errProtocol
		}
		// The original delta was retained locally. Rebuild the missing change
		// with its actual author and time, then merge only subsequent typing.
		data, err := delta(s.confirmed, s.inFlight.sent)
		if err != nil {
			return err
		}
		ack := packet{Type: "change", Base: m.Base, Rev: m.Base + 1, Hash: s.confirmed.hash, Result: m.Result,
			Actor: m.Actor, Time: m.Time, Token: m.Token, Data: data}
		if err := s.record(s.inFlight.sent, ack, true); err != nil {
			return err
		}
	}
	if s.confirmed == nil {
		s.startDocument(next, m.Rev)
		return nil
	}
	if s.rev == m.Rev && !same(s.confirmed, next) {
		return errProtocol
	}
	// A confirmed update may have crossed a dropped acknowledgement. Match by
	// content, otherwise merge offline changes against the last shared version.
	working := s.working
	var issues []conflict
	if s.inFlight == nil || !same(s.inFlight.sent, next) {
		working, issues, e = merge(s.confirmed, working, next)
		if e != nil {
			return e
		}
	}
	s.working = working
	s.rev = m.Rev
	s.confirmed = next
	s.inFlight = nil
	s.setConflicts(issues)
	return nil
}
func (s *session) guestPacket(p *link, m packet) error {
	if !p.peer.Host || tag(s.room, p.peer.ID) != p.pin {
		return errProtocol
	}
	switch m.Type {
	case "media-required":
		if p.ready || p.received || s.media {
			return errProtocol
		}
		s.drop(p, true)
		s.warn(errors.New("此文稿含附页或照片，本机版本暂不支持，未接收共享内容。"))
		return nil
	case "chunk":
		return s.takePiece(p, m)
	case "snapshot":
		if p.ready || p.received {
			return errProtocol
		}
		p.received = true
		return s.acceptSnapshot(m)
	case "ready":
		if p.ready || s.confirmed == nil || s.rev != m.Rev || m.Hash != s.confirmed.hash {
			return errProtocol
		}
		p.ready = true
		p.receipts = m.Receipts
		// Keep the prior visible base available to IME edits. If a UI
		// delivery was pending when the link dropped, require a fresh
		// delivery after its acknowledgement, even at the same revision.
		if len(s.views) == 2 {
			s.views[1].rev = 0
		}
		s.editorReady = false
		s.inFlight = nil
		s.display()
		s.status()
		if s.me.Field != "" && !s.noNetwork {
			_ = p.send(packet{Type: "focus", Field: s.me.Field})
		}
		return s.flush()
	case "change":
		if s.confirmed == nil || (!p.ready && !p.resuming) || m.Actor == nil {
			return errProtocol
		}
		if m.Rev <= s.rev && s.history.duplicate(m) {
			return nil
		}
		// Reject gaps, forks and unknown replays before constructing a new
		// document. receive will pause this connection, preserving both views.
		if m.Rev != s.rev+1 || m.Base != s.rev || m.Hash != s.confirmed.hash {
			return errProtocol
		}
		next, e := applyPatch(s.confirmed, m.Data)
		if e != nil {
			return e
		}
		own := m.Actor.ID == s.me.ID && s.inFlight != nil && m.Token == s.inFlight.token
		if own && !same(next, s.inFlight.sent) {
			return errProtocol
		}
		before := s.working
		if e := s.record(next, m, own); e != nil {
			return e
		}
		if p.ready {
			if !same(before, s.working) {
				s.display()
			}
			return s.flush()
		}
		return nil
	case "people":
		if !p.ready || len(m.People) < 2 || len(m.People) > maxPeople {
			return errProtocol
		}
		unique := map[string]bool{}
		for _, a := range m.People {
			if a.Applied != nil && (!p.receipts || *a.Applied > s.rev) || !validPerson(a) || unique[a.ID] || a.Host != (a.ID == p.peer.ID) {
				return errProtocol
			}
			if a.ID == p.peer.ID && a.Name != p.peer.Name || a.ID == s.me.ID && a.Name != s.me.Name {
				return errProtocol
			}
			unique[a.ID] = true
		}
		if !unique[s.me.ID] || !unique[p.peer.ID] {
			return errProtocol
		}
		s.people = m.People
		s.notified = true
		return nil
	case "retry":
		if !p.ready || m.Rev != s.rev || m.Hash != s.confirmed.hash {
			return errProtocol
		}
		if s.inFlight != nil && s.inFlight.token == m.Token {
			s.inFlight = nil
			return s.flush()
		}
		return nil
	default:
		return errProtocol
	}
}
func (s *session) handlePacket(p *link, m packet) error {
	if s.me.Host {
		return s.hostPacket(p, m)
	}
	return s.guestPacket(p, m)
}

// Every replica has one fixed viewer. A typing burst only changes the newest
// group, so keep immutable previews as encoded JSON within the response budget.
func (s *session) historyJSON() []json.RawMessage {
	out := make([]json.RawMessage, 0, len(s.history.items))
	size := 0
	for i := len(s.history.items) - 1; i >= 0; i-- {
		e := &s.history.items[i]
		if e.encoded == nil {
			e.encoded, _ = json.Marshal(e.display(s.me.ID))
		}
		size += len(e.encoded)
		if size > 400000 {
			break
		}
		out = append(out, e.encoded)
	}
	return out
}
