package main

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/XXTX-TOP/letter-assistant/collab/internal/direct"
)

func TestDirectChoiceAndPrivacy(t *testing.T) {
	device := temporary(t)
	events := []event{}
	newPeer := func() *session {
		s := newSession(context.Background(), device, func(e event) { events = append(events, e) })
		t.Cleanup(s.close)
		return s
	}
	for _, c := range []command{
		{Cmd: "browse", Internet: true, Overlay: true, DirectName: "模拟"},
		{Cmd: "browse", Internet: true, Name: "模拟"},
		{Cmd: "browse", DirectName: "模拟"},
		{Cmd: "browse", Internet: true},
	} {
		s := newPeer()
		if s.begin(c) == nil || s.mode != "" || s.exchange != nil || s.networks != nil {
			t.Fatal("ambiguous network selection")
		}
	}
	s := newPeer()
	if s.begin(command{Cmd: "browse", Internet: true, DirectName: "模拟乙"}) != nil || s.startNetwork() != nil {
		t.Fatal("guest startup")
	}
	s.refreshNetworks([]network{fakeNetwork("192.168.56.18", false)}, true)
	s.see(invitation{room: randomHex(16), last: time.Now()})
	s.tick(time.Now().Add(5 * time.Minute))
	if !s.internet || s.overlay || s.networks != nil || len(s.invitations) != 0 || s.exchange != nil || !s.invitesOnly() {
		t.Fatal("idle guest tried another network")
	}
	for _, c := range []command{{Cmd: "refresh"}, {Cmd: "join", Key: "other"}, {Cmd: "direct", Code: "LA2-private"}, {Cmd: "direct", Code: "LA3-private"}} {
		if s.do(c) == nil || s.exchange != nil || s.dialing || s.mode != "browse" {
			t.Fatal("bad input opened a connection")
		}
	}
	s.status()
	guest := events[len(events)-1]
	if guest["internet"] != true || guest["exchangeCode"] != nil || guest["invite"] != "" || guest["phase"] != "browse" {
		t.Fatal("wrong guest UI")
	}
	h := newPeer()
	doc := synthetic(t, "对外通知", "合成私密正文", nil)
	if h.begin(command{Cmd: "host", Internet: true, DirectName: "模拟甲", Draft: doc.raw}) != nil {
		t.Fatal("host start")
	}
	// Only inject actor events. No call to Open, lookup or socket binding.
	_, cancel := context.WithCancel(h.ctx)
	current := &exchange{cancel: cancel, step: "gathering"}
	h.exchange = current
	h.internetProgress(progress{owner: &exchange{}, step: "offer", code: "stale"})
	if h.exchange != current || current.step != "gathering" {
		t.Fatal("stale event replaced active request")
	}
	h.internetProgress(progress{owner: current, step: "offer", code: "LA3-private"})
	if h.do(command{Cmd: "direct", Code: "LR3-wrong"}) == nil || h.exchange != current || current.step != "offer" {
		t.Fatal("invalid reply consumed valid invitation")
	}
	h.internetProgress(progress{owner: current, err: direct.ErrExpired})
	if h.exchange != nil || h.working != doc && !same(h.working, doc) || h.rev != 1 || len(h.links) != 0 {
		t.Fatal("expired offer affected draft")
	}
	for _, e := range events {
		b, err := json.Marshal(e)
		if err != nil || strings.Contains(string(b), "合成私密正文") ||
			e["event"] != "status" && strings.Contains(string(b), "private") {
			t.Fatal("private material in diagnostics")
		}
	}
	if events[len(events)-1]["exchangeCode"] != nil {
		t.Fatal("retired offer exposed")
	}
}

func TestDirectBothIdentityPins(t *testing.T) {
	host, guest := temporary(t), temporary(t)
	room := randomHex(16)
	x, y := connectWithPins(t, host, guest, room, tag(room, guest.id), tag(room, host.id), true)
	if x.code != y.code || x.active.Load() || y.active.Load() {
		t.Fatal("pins bypassed editor authorization")
	}
	connectWithPins(t, host, guest, room, tag(room, temporary(t).id), tag(room, host.id), false)
	connectWithPins(t, host, guest, room, tag(room, guest.id), tag(room, temporary(t).id), false)
}

func TestDirectOfflineGuestKeepsRoom(t *testing.T) {
	h := desktop(t, synthetic(t, "对外通知", "已核对", nil))
	g := desktop(t, nil)
	x, _ := paired(t, h, g)
	g.internet = true
	x.close()
	drive(t, h, g, func() bool { return len(h.links) == 0 && len(g.links) == 0 })
	g.change(t, "body", "离线修改")
	old := g.lookingFor
	g.tick(time.Now().Add(time.Hour))
	if g.dialing || g.exchange != nil || old == "" {
		t.Fatal("automatic WAN retry")
	}
	_, cancel := context.WithCancel(g.ctx)
	req := &exchange{cancel: cancel, step: "reply", code: "LR3-test"}
	g.exchange, g.dialing = req, true
	g.internetProgress(progress{owner: req, err: direct.ErrConnect})
	if g.lookingFor != old || g.exchange != nil || g.dialing || g.mode != "guest" || g.working.fields["body"] != "离线修改" || g.confirmed.fields["body"] != "已核对" {
		t.Fatal("failed reconnect changed the guest copy")
	}
}
