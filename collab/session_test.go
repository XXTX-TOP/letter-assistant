package main

import (
	"context"
	"encoding/json"
	"net/netip"
	"strings"
	"testing"
	"time"
)

type desk struct {
	*session
	latest    string
	displayed *document
	changes   int
	paused    bool
	paints    int
}

func desktop(t *testing.T, doc *document) *desk {
	t.Helper()
	d := &desk{}
	d.session = newSession(context.Background(), temporary(t), func(e event) {
		if e["event"] == "draft" {
			d.latest = e["seen"].(string)
			v, err := readDoc(e["draft"].(json.RawMessage))
			if err != nil {
				t.Fatal(err)
			}
			d.displayed = v
			d.paints++
			if !d.paused {
				d.displayedAck()
			}
		}
		if e["event"] == "change" {
			d.changes++
		}
	})
	c := command{Cmd: "browse", Name: "测试同事"}
	if doc != nil {
		c.Cmd = "host"
		c.Media = doc.attach.layout != "" && !doc.dispatchImages()
		c.Dispatch = doc.kind == dispatchKind
		c.DispatchPhotos = doc.dispatchImages()
		c.Draft = doc.raw
		d.displayed = doc
	}
	if e := d.begin(c); e != nil {
		t.Fatal(e)
	}
	t.Cleanup(d.close)
	return d
}
func linkUp(t *testing.T, a, b *desk) (*link, *link) {
	t.Helper()
	room := a.room
	pin := tag(room, a.device.id)
	x, y := connectPair(t, a.device, b.device, room, pin, true)
	b.mode = "guest"
	b.room = room
	b.lookingFor = room + "." + pin
	a.admit(connected{x, room, nil})
	b.admit(connected{y, room, nil})
	return x, y
}
func next(t *testing.T, s *desk) packet {
	t.Helper()
	select {
	case i := <-s.inbox:
		s.receive(i)
		return i.msg
	case <-time.After(3 * time.Second):
		t.Fatal("Missing frame", s.mode, s.rev)
	}
	return packet{}
}
func drive(t *testing.T, a, b *desk, until func() bool) {
	t.Helper()
	deadline := time.NewTimer(5 * time.Second)
	defer deadline.Stop()
	for !until() {
		select {
		case i := <-a.inbox:
			a.receive(i)
		case i := <-b.inbox:
			b.receive(i)
		case <-deadline.C:
			t.Fatal("Missing convergence", a.rev, b.rev, len(a.links), len(b.links), len(a.conflicts), len(b.conflicts))
		}
	}
}
func paired(t *testing.T, a, b *desk) (*link, *link) {
	t.Helper()
	x, y := linkUp(t, a, b)
	if !a.confirm(x, x.code) || !b.confirm(y, y.code) {
		t.Fatal("Confirmation rejected")
	}
	drive(t, a, b, func() bool { return x.ready && y.ready && len(b.people) == 2 })
	return x, y
}
func (d *desk) change(t *testing.T, path string, value any) {
	t.Helper()
	v := altered(t, d.displayed, path, value)
	d.displayed = v
	if e := d.do(command{Cmd: "edit", Serial: d.serial + 1, Seen: d.latest, Draft: v.raw}); e != nil {
		t.Fatal(e)
	}
}
func TestOneSidedApprovalLeaksNothing(t *testing.T) {
	a := desktop(t, synthetic(t, "对外通知", "未批准不得收到", nil))
	b := desktop(t, nil)
	x, y := linkUp(t, a, b)
	if a.confirm(x, "0000 invalid") || !b.confirm(y, y.code) {
		t.Fatal("Approval not bound to challenge")
	}
	m := next(t, a)
	if m.Type != "confirm" || x.active.Load() || b.working != nil || x.bytesOut.Load() != 0 {
		t.Fatal("Premature draft")
	}
	if e := a.do(command{Cmd: "deny", Key: x.id}); e != nil {
		t.Fatal(e)
	}
	drive(t, a, b, func() bool { return len(b.links) == 0 })
	if b.working != nil || len(a.grants) > 0 {
		t.Fatal("Denied request retained a grant")
	}
	newHost, newGuest := linkUp(t, a, b)
	if a.links[newHost.id] != nil || newHost.approveLocal || newGuest.approveLocal {
		t.Fatal("Removed participant reauthorized")
	}
}
func TestDesktopConvergence(t *testing.T) {
	a := desktop(t, synthetic(t, "对外通知", "甲乙丙丁", map[string]any{"daily": map[string]any{"total": "105", "closed": "55"}}))
	b := desktop(t, nil)
	x, y := paired(t, a, b)
	if a.me.Name != b.me.Name || a.me.ID == b.me.ID || !same(a.working, b.displayed) {
		t.Fatal("Initial state")
	}
	_ = b.do(command{Cmd: "focus", Field: "今日复查"})
	drive(t, a, b, func() bool { return x.peer.Field == "今日复查" })
	a.tick(time.Now())
	drive(t, a, b, func() bool { return b.people[1].Field == "今日复查" })
	// Two editors type before reading the other socket.
	b.change(t, "body", "甲乙丙的丁")
	b.change(t, "body", "甲乙丙的丁！")
	a.change(t, "body", "甲组乙丙丁")
	drive(t, a, b, func() bool {
		return same(a.confirmed, b.confirmed) && same(b.working, a.working) && a.rev >= 3 && b.inFlight == nil
	})
	if b.working.fields["body"] != "甲组乙丙的丁！" {
		t.Fatal("Lost keystrokes", b.working.fields["body"])
	}
	if !same(a.displayed, b.displayed) {
		t.Fatal("Stale editor")
	}
	a.change(t, "daily.closed", "60")
	b.change(t, "daily.closed", "62")
	drive(t, a, b, func() bool { return len(b.conflicts) == 1 })
	if len(a.conflicts) != 0 || b.conflicts[0].local.value != "62" || b.conflicts[0].remote.value != "60" {
		t.Fatal("No choice")
	}
	if b.do(command{Cmd: "resolve", Choice: "local", Key: "expired"}) == nil {
		t.Fatal("Accepted stale resolution")
	}
	if e := b.do(command{Cmd: "resolve", Choice: "local", Key: b.conflictKey}); e != nil {
		t.Fatal(e)
	}
	drive(t, a, b, func() bool { return same(a.confirmed, b.confirmed) && same(b.working, a.working) && b.inFlight == nil })
	if field(a.working.fields, []string{"daily", "closed"}).value != "62" {
		t.Fatal("Wrong resolution")
	}
	token := b.history.items[len(b.history.items)-1].token
	a.change(t, "title", "现场记录")
	drive(t, a, b, func() bool { return same(a.confirmed, b.confirmed) })
	if b.do(command{Cmd: "restore", Key: token, Rev: b.rev - 1}) == nil {
		t.Fatal("restored from a stale history panel")
	}
	if e := b.do(command{Cmd: "restore", Key: token, Rev: b.rev}); e != nil {
		t.Fatal(e)
	}
	drive(t, a, b, func() bool { return same(a.confirmed, b.confirmed) && b.inFlight == nil })
	if field(a.working.fields, []string{"daily", "closed"}).value != "60" || a.working.fields["title"] != "现场记录" {
		t.Fatal("Restore crossed fields")
	}
	if !y.active.Load() || a.changes != b.changes || a.changes < 6 {
		t.Fatal("Missing authorship or dropped link")
	}
}
func TestRejoinByPinnedRoomAndMissingChanges(t *testing.T) {
	a := desktop(t, synthetic(t, "对外通知", strings.Repeat("甲乙丙丁", 500), nil))
	b := desktop(t, nil)
	x, _ := paired(t, a, b)
	x.close()
	drive(t, a, b, func() bool { return len(a.links) == 0 && len(b.links) == 0 })
	a.change(t, "title", "已确认的标题")
	b.change(t, "date", "2026-01-03")
	u, v := linkUp(t, a, b)
	if !u.resuming || !v.resuming {
		t.Fatal("Expected same-room reconnect")
	}
	snapshots := 0
	deadline := time.After(5 * time.Second)
	for !(v.ready && u.ready && a.rev == 3 && b.rev == 3 && same(a.working, b.working) && b.inFlight == nil) {
		select {
		case i := <-a.inbox:
			a.receive(i)
		case i := <-b.inbox:
			if i.msg.Type == "snapshot" {
				snapshots++
			}
			b.receive(i)
		case <-deadline:
			t.Fatal("Missing offline edits")
		}
	}
	if snapshots != 0 || a.working.fields["date"] != "2026-01-03" || a.working.fields["title"] != "已确认的标题" {
		t.Fatal("Replayed full draft")
	}
	if e := a.do(command{Cmd: "remove", Key: b.device.id}); e != nil {
		t.Fatal(e)
	}
	drive(t, a, b, func() bool { return len(b.links) == 0 })
	if b.lookingFor != "" || len(a.grants) > 0 || b.working == nil {
		t.Fatal("Disconnected guest lost local copy or retained access")
	}
	a.change(t, "title", "未共享的新标题")
	if b.working.fields["title"] != "已确认的标题" {
		t.Fatal("Post-stop leak")
	}
}
func TestExpiredAndNearbyRooms(t *testing.T) {
	b := desktop(t, nil)
	i := invitation{room: randomHex(16), pin: randomHex(32), addr: netip.MustParseAddrPort("192.168.12.5:45211"), last: time.Now().Add(-2 * expiration)}
	b.see(i)
	if b.join(invitationKey(i)) == nil || b.dialing {
		t.Fatal("Expired invitation")
	}
	b.tick(time.Now())
	if len(b.invitations) != 0 || b.join("10.0.0.1:1234") == nil {
		t.Fatal("Arbitrary dialing")
	}
}

func TestDisconnectBetweenSnapshotAndReady(t *testing.T) {
	a := desktop(t, synthetic(t, "报告", "首次同步", nil))
	b := desktop(t, nil)
	x, y := linkUp(t, a, b)
	if !a.confirm(x, x.code) || !b.confirm(y, y.code) {
		t.Fatal("confirmation rejected")
	}
	drive(t, a, b, func() bool { return b.confirmed != nil })
	if y.ready || b.displayed != nil {
		t.Fatal("displayed an unfinished sync")
	}
	a.drop(x, false)
	b.drop(y, false)
	// Losing the first ready frame and a subsequent dial must not strand the
	// guest or permit selecting a different room with this document as base.
	b.admit(connected{room: b.room, err: errClosed})
	if b.mode != "guest" || b.lookingFor != a.room+"."+tag(a.room, a.me.ID) || b.redial.IsZero() {
		t.Fatal("lost the verified room after a failed redial")
	}
	u, v := linkUp(t, a, b)
	drive(t, a, b, func() bool { return u.ready && v.ready && same(a.confirmed, b.displayed) })
}

func TestEditWhileSocketDropIsQueued(t *testing.T) {
	a := desktop(t, synthetic(t, "报告", "原稿", nil))
	b := desktop(t, nil)
	_, y := paired(t, a, b)
	y.close() // The writer has closed before the actor consumes the read error.
	b.change(t, "body", "保留本机输入")
	drive(t, a, b, func() bool { return len(a.links) == 0 && len(b.links) == 0 })
	if b.inFlight != nil || b.working.fields["body"] != "保留本机输入" || same(b.working, b.confirmed) {
		t.Fatal("unsent edit was discarded or treated as acknowledged")
	}
	u, v := linkUp(t, a, b)
	drive(t, a, b, func() bool {
		return u.ready && v.ready && a.rev == 2 && same(a.confirmed, b.confirmed) && b.inFlight == nil
	})
	if a.confirmed.fields["body"] != "保留本机输入" {
		t.Fatal("lost the offline edit")
	}
}

func TestSnapshotAfterUncertainProposal(t *testing.T) {
	for _, accepted := range []bool{false, true} {
		a := desktop(t, synthetic(t, "报告", "原稿", nil))
		b := desktop(t, nil)
		x, y := paired(t, a, b)
		b.change(t, "body", "原稿甲")
		token := b.inFlight.token
		if accepted {
			if next(t, a).Type != "proposal" || a.rev != 2 || a.grants[b.me.ID].last.Data != nil {
				t.Fatal("missing commit or retained proposal body")
			}
		}
		// Drop the connection before the guest can see an acknowledgement.
		a.drop(x, false)
		b.drop(y, false)
		b.change(t, "body", "原稿甲乙")
		for i := 1; i <= 65; i++ { // Exceed the incremental replay window.
			a.change(t, "title", strings.Repeat("新", i))
		}
		rev := a.rev
		u, v := linkUp(t, a, b)
		drive(t, a, b, func() bool {
			return u.ready && v.ready && a.rev == rev+1 && same(a.confirmed, b.confirmed) && b.inFlight == nil
		})
		if a.confirmed.fields["body"] != "原稿甲乙" || a.confirmed.fields["title"] != strings.Repeat("新", 65) || len(b.conflicts) != 0 {
			t.Fatalf("duplicated or lost typing (accepted=%v): %s", accepted, a.confirmed.raw)
		}
		items := b.history.items
		if accepted {
			if len(items) != 2 || items[0].token != token || items[0].actor.ID != b.me.ID || items[0].last != 2 ||
				!items[0].when.Equal(a.history.items[0].when) || items[1].first != rev+1 {
				t.Fatal("the lost receipt did not restore the original author, time and revisions")
			}
		} else if len(items) != 1 || items[0].token == token || items[0].first != rev+1 {
			t.Fatal("attributed an unaccepted proposal to the guest")
		}
	}
}

func TestSnapshotRejectsMismatchedReceipt(t *testing.T) {
	b := desktop(t, nil)
	base := synthetic(t, "报告", "初稿", nil)
	sent := altered(t, base, "body", "初稿甲")
	b.startDocument(base, 1)
	b.working = sent
	b.inFlight = &proposal{randomHex(16), sent}
	other := person{ID: randomHex(32), Name: b.me.Name}
	m := packet{Type: "snapshot", Rev: 66, Base: 1, Hash: sent.hash, Result: sent.hash, Data: sent.raw,
		Actor: &other, Time: time.Now().UnixMilli(), Token: b.inFlight.token}
	if b.acceptSnapshot(m) == nil {
		t.Fatal("accepted another device's receipt")
	}
	m.Actor, m.Token = &b.me, randomHex(16)
	if b.acceptSnapshot(m) == nil {
		t.Fatal("accepted an unrelated proposal's receipt")
	}
	if b.rev != 1 || b.confirmed != base || b.working != sent || b.inFlight == nil || len(b.history.items) != 0 {
		t.Fatal("a rejected receipt changed the local document or its history")
	}
}

func TestPipelinedEditsAndLatency(t *testing.T) {
	body := strings.Repeat("测试场地：完成数据复查。\n", 1800)
	a := desktop(t, synthetic(t, "通知", body, nil))
	b := desktop(t, nil)
	x, y := paired(t, a, b)
	samples := []time.Duration{}
	sent := y.bytesOut.Load()
	for i := 0; i < 40; i++ {
		body += "复"
		start := time.Now()
		b.change(t, "body", body)
		drive(t, a, b, func() bool { return same(a.confirmed, b.confirmed) && b.inFlight == nil })
		samples = append(samples, time.Since(start))
	}
	if x.bytesIn.Load() < 1000 || !same(a.displayed, b.displayed) || len(b.history.items) != 1 {
		t.Fatal("Draft or grouped history mismatch")
	}
	bytes := y.bytesOut.Load() - sent
	if bytes > 48000 {
		t.Fatal("Document resent on typing", bytes)
	}
	for i := 1; i < len(samples); i++ {
		for j := i; j > 0 && samples[j] < samples[j-1]; j-- {
			samples[j], samples[j-1] = samples[j-1], samples[j]
		}
	}
	t.Logf("40 authenticated loopback edits (editor JSON through round trip, no rendering) p50=%v p95=%v, guest frames=%d bytes, document=%d bytes", samples[19], samples[37], bytes, len(b.working.raw))
}

func (d *desk) displayedAck() { d.displayedFrom(d.latest, d.serial) }
func (d *desk) displayedFrom(seen string, serial uint64) {
	d.session.displayed(command{Seen: seen, Serial: serial})
}

func TestSlowIMEKeepsTheVisibleBase(t *testing.T) {
	v := synthetic(t, "对外通知", "原文", nil)
	a := desktop(t, v)
	// The host parses the initial JSON just like a real bridge. Track the
	// exact instance retained by that session, not the fixture we encoded.
	visible := a.working
	if !same(visible, v) {
		t.Fatal("unexpected initial document")
	}
	a.paused = true
	// Simulate remote commits while the editor holds an unfinished IME input.
	for i := 1; i <= 64; i++ {
		next := altered(t, v, "title", strings.Repeat("甲", i))
		a.working = next
		a.confirmed = next
		a.display()
	}
	if a.paints != 1 || len(a.views) != 2 {
		t.Fatalf("unbounded delivery: %d paints, %d views", a.paints, len(a.views))
	}
	if a.views[0].draft != visible || !same(a.views[0].draft, v) {
		t.Fatal("the acknowledged IME base changed while delivery was paused")
	}
	first := a.latest
	a.displayedFrom(first, 7)
	if a.paints != 1 {
		t.Fatal("wrong serial released a view")
	}
	mine := altered(t, v, "body", "原文输入")
	if e := a.do(command{Cmd: "edit", Serial: 1, Draft: mine.raw}); e != nil {
		t.Fatal(e)
	}
	if a.paints != 2 || a.working.fields["body"] != "原文输入" || a.displayed.fields["title"] != strings.Repeat("甲", 64) {
		t.Fatal("lost IME edit")
	}
	a.displayedFrom(first, 0)
	if len(a.views) != 2 {
		t.Fatal("stale ACK")
	}
	a.displayedAck()
	if len(a.views) != 1 || !same(a.views[0].draft, a.working) {
		t.Fatal("unacknowledged")
	}
}
func TestSlowUIOnlyRendersTheLatestVersion(t *testing.T) {
	a := desktop(t, synthetic(t, "对外通知", "原稿", nil))
	a.paused = true
	for _, s := range []string{"首次", "后续", "最新"} {
		a.working = altered(t, a.working, "body", s)
		a.display()
	}
	if a.paints != 1 {
		t.Fatal("too many frames")
	}
	a.displayedAck()
	if a.paints != 2 || a.displayed.fields["body"] != "最新" {
		t.Fatal("did not coalesce")
	}
	a.displayedAck()
	if len(a.views) != 1 {
		t.Fatal("pending frame after latest")
	}
}

func TestIncompatibleEditorsStopBeforeSharing(t *testing.T) {
	room := randomHex(16)
	hello := packet{Type: "hello", Room: room, Name: "合成同事", Schema: draftProtocol}
	if err := checkHello(hello, room); err != nil {
		t.Fatal(err)
	}
	for _, version := range []int{0, draftProtocol - 1, draftProtocol + 1} {
		hello.Schema = version
		if checkHello(hello, room) != errDraftProtocol {
			t.Fatalf("Accepted incompatible draft schema %d", version)
		}
	}
	host := desktop(t, synthetic(t, "户内整改日报", "合成数据", nil))
	guest := desktop(t, nil)
	guest.mode, guest.room, guest.lookingFor = "guest", room, "selected"
	for _, d := range []*desk{host, guest} {
		var warned bool
		d.emit = func(e event) {
			if e["event"] == "error" && e["message"] == errDraftProtocol.Error() {
				warned = true
			}
			if e["event"] == "draft" {
				t.Fatal("Incompatible editor received draft")
			}
		}
		original := d.working
		d.admit(connected{room: d.room, err: errDraftProtocol})
		if !warned || len(d.links) != 0 || original != d.working {
			t.Fatal("Incompatible editor did not preserve the working copy")
		}
	}
	if guest.mode != "browse" || guest.lookingFor != "" || host.mode != "host" {
		t.Fatal("Version rejection should preserve the host and let the guest choose another room")
	}
}
