package main

import (
	"bytes"
	"context"
	"testing"
	"time"
)

// Transfer encoded frames between actors without opening network sockets.
func receiptLink(peer person) *link {
	p := &link{id: randomHex(16), peer: peer, outgoing: make(chan []byte, 20), done: make(chan struct{}), born: time.Now()}
	p.active.Store(true)
	return p
}
func relayReceiptFrames(t *testing.T, src, dst *link, to *session) {
	t.Helper()
	for len(src.outgoing) > 0 {
		raw := <-src.outgoing
		m, _, err := receive(bytes.NewReader(raw), true)
		if err != nil {
			t.Fatal(err)
		}
		if err = to.handlePacket(dst, m); err != nil {
			t.Fatal(m.Type, err)
		}
	}
}
func TestEditorReceipts(t *testing.T) {
	doc, photo, b := sampleAttachment(t)
	host := newSession(t.Context(), temporary(t), func(event) {})
	defer host.cancel()
	if err := host.begin(command{Cmd: "host", Name: "甲", Media: true, Draft: doc.raw}); err != nil {
		t.Fatal(err)
	}
	if host.localApplied() != 0 {
		t.Fatal("unverified host images")
	}
	if err := host.seed(seedCommands(photo, b)); err != nil {
		t.Fatal(err)
	}
	guest := &session{mode: "guest", me: person{ID: randomHex(32), Name: "乙", Field: "正文"}, room: host.room, media: true, emit: func(event) {}}
	x, y := receiptLink(guest.me), receiptLink(host.me)
	x.peer.Field = ""
	y.pin = tag(host.room, host.me.ID)
	host.links = map[string]*link{x.id: x}
	guest.links = map[string]*link{y.id: y}
	if err := host.serve(x, packet{Type: "sync", Media: true, Receipts: true}); err != nil {
		t.Fatal(err)
	}
	relayReceiptFrames(t, x, y, guest)
	relayReceiptFrames(t, y, x, host)
	if x.peer.Field != "正文" || *host.people[0].Applied != 1 || *host.people[1].Applied != 0 {
		t.Fatal("initial presence")
	}
	guest.displayed(command{Seen: guest.views[1].id, Serial: 2})
	guest.tick(time.Now())
	if len(y.outgoing) != 0 {
		t.Fatal("queued draft reported as applied")
	}
	for i := 0; i < len(b); i += pieceSize {
		if err := guest.fetch(command{Key: photo.SHA, Offset: uint64(i)}); err != nil {
			t.Fatal(err)
		}
		relayReceiptFrames(t, y, x, host)
		relayReceiptFrames(t, x, y, guest)
	}
	if guest.localApplied() != 0 {
		t.Fatal("bytes are not editor acknowledgement")
	}
	guest.displayed(command{Seen: guest.views[1].id})
	guest.tick(time.Now())
	guest.tick(time.Now())
	if len(y.outgoing) != 1 {
		t.Fatal("expected a single receipt")
	}
	relayReceiptFrames(t, y, x, host)
	host.tick(time.Now())
	host.tick(time.Now())
	if len(x.outgoing) != 1 {
		t.Fatal("expected a single membership update")
	}
	relayReceiptFrames(t, x, y, guest)
	if *guest.people[1].Applied != 1 {
		t.Fatal("not reflected")
	}
	for _, bad := range []packet{
		{Type: "applied", Base: 2, Rev: 2, Hash: doc.hash},
		{Type: "applied", Base: 1, Rev: 1, Hash: randomHex(32)},
		{Type: "applied", Base: 1, Rev: 1, Hash: doc.hash, Actor: &host.me},
	} {
		if host.hostPacket(x, bad) == nil {
			t.Fatal("invalid receipt accepted")
		}
	}
	guest.conflicts = []conflict{{}}
	guest.updateReceipt()
	relayReceiptFrames(t, y, x, host)
	if x.applied != 0 {
		t.Fatal("conflicted receipt")
	}
	guest.conflicts = nil
	guest.noNetwork = true
	if me, people := guest.statusPeople(); len(people) != 1 || me.Field != "" || *me.Applied != 0 {
		t.Fatal("stale offline state")
	}
	guest.noNetwork = false
	y.receipts = false
	guest.updateReceipt()
	if len(y.outgoing) != 0 {
		t.Fatal("legacy peer received unknown packet")
	}
	legacy := receiptLink(person{ID: randomHex(32), Name: "丙"})
	host.links = map[string]*link{legacy.id: legacy}
	if err := host.serve(legacy, packet{Type: "sync", Media: true}); err != nil || host.people[1].Applied != nil {
		t.Fatal("legacy guest", err)
	}
	if host.hostPacket(legacy, packet{Type: "applied", Base: 1, Rev: 1, Hash: doc.hash}) == nil {
		t.Fatal("unnegotiated receipt")
	}
}

// Network health is scoped to a listener generation. A delayed failure from
// the cancelled generation must not restart its healthy replacement.
func TestDiscoveryRefreshKeepsEditing(t *testing.T) {
	n := network{number: 3}
	closed := 0
	old := &discoveryBinding{cancel: func() { closed++ }}
	p := receiptLink(person{})
	p.ready = true
	s := &session{emit: func(event) {}, links: map[string]*link{p.id: p}, networks: map[network]*discoveryBinding{n: old}, invitations: map[string]invitation{"old": {}}}
	items := []network{n}
	s.refreshNetworks(items, false)
	if closed != 0 || s.needsDiscovery(items) {
		t.Fatal("healthy interface restarted")
	}
	discoveryStopped(t.Context(), []func(){old.fail})
	if !s.needsDiscovery(items) {
		t.Fatal("dead socket ignored")
	}
	current := &discoveryBinding{cancel: func() { closed++ }}
	s.networks[n] = current
	discoveryStopped(t.Context(), []func(){old.fail})
	cancelled, cancel := context.WithCancel(t.Context())
	cancel()
	discoveryStopped(cancelled, []func(){current.fail})
	if s.needsDiscovery(items) {
		t.Fatal("stale failure")
	}
	prior := invitation{last: time.Now().Add(-time.Second)}
	s.refreshNetworks(nil, true)
	s.see(prior)
	if closed != 1 || !s.noNetwork || len(s.invitations) != 0 || s.links[p.id] != p || !p.active.Load() {
		t.Fatal("refresh dropped stream or retained stale discovery")
	}
}

func TestReceiptReconnectAndLocalEdit(t *testing.T) {
	d := synthetic(t, "通知", "内容", nil)
	h := &session{me: person{ID: randomHex(32), Name: "甲", Host: true}, room: randomHex(16), emit: func(event) {}}
	h.startDocument(d, 1)
	h.editorReady = true
	g := &session{me: person{ID: randomHex(32), Name: "乙"}, room: h.room, emit: func(event) {}}
	connect := func() (*link, *link) {
		x, y := receiptLink(g.me), receiptLink(h.me)
		y.pin = tag(h.room, h.me.ID)
		h.links = map[string]*link{x.id: x}
		g.links = map[string]*link{y.id: y}
		if err := h.serve(x, packet{Type: "sync", Receipts: true}); err != nil {
			t.Fatal(err)
		}
		relayReceiptFrames(t, x, y, g)
		return x, y
	}
	x, y := connect()
	seen := g.views[1].id
	g.displayed(command{Seen: seen})
	next := altered(t, d, "body", "新内容")
	if err := g.edit(command{Serial: 1, Seen: seen, Draft: next.raw}); err != nil {
		t.Fatal(err)
	}
	if g.localApplied() != 0 {
		t.Fatal("proposal still in flight")
	}
	relayReceiptFrames(t, y, x, h)
	relayReceiptFrames(t, x, y, g)
	if g.localApplied() != 2 || h.localApplied() != 0 {
		t.Fatal("author and pending viewer conflated")
	}
	g.updateReceipt()
	relayReceiptFrames(t, y, x, h)
	if x.applied != 2 {
		t.Fatal("author not confirmed")
	}
	if err := h.hostPacket(x, packet{Type: "applied", Base: 1, Rev: 1, Hash: d.hash}); err != nil || x.applied != 2 {
		t.Fatal("stale receipt rolled back")
	}
	h.displayed(command{Seen: h.views[1].id})
	if h.localApplied() != 2 {
		t.Fatal("host acknowledgement")
	}
	old := x
	x, y = connect()
	if *h.people[1].Applied != 0 || g.localApplied() != 0 {
		t.Fatal("receipt from previous connection")
	}
	h.receive(incoming{link: old, msg: packet{Type: "applied", Base: 2, Rev: 2, Hash: next.hash}})
	if x.applied != 0 {
		t.Fatal("old link advanced new connection")
	}
	pending := g.views[1].id
	x, y = connect()
	g.displayed(command{Seen: pending, Serial: 1})
	g.displayed(command{Seen: pending, Serial: 1})
	if g.localApplied() != 0 || len(g.views) != 2 || g.views[1].id == pending {
		t.Fatal("prior delivery acknowledged a new connection")
	}
	g.displayed(command{Seen: g.views[1].id, Serial: 1})
	g.updateReceipt()
	relayReceiptFrames(t, y, x, h)
	if x.applied != 2 {
		t.Fatal("reconnected editor failed to acknowledge")
	}
	delete(h.links, x.id)
	h.presence()
	if len(h.people) != 1 {
		t.Fatal("removed editor retained")
	}
}
