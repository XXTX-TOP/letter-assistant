package main

import (
	"bytes"
	"errors"
	"testing"
	"time"
)

// Capture a legitimate, already-acknowledged update. A repeated proposal
// may prompt a retry, but it must never be committed or logged twice.
func TestRepeatedEditsAndOutOfOrderChanges(t *testing.T) {
	a := desktop(t, synthetic(t, "对外通知", "初始内容", nil))
	b := desktop(t, nil)
	x, y := paired(t, a, b)
	b.change(t, "body", "乙确认的内容")
	drive(t, a, b, func() bool { return b.rev == 2 && a.rev == 2 && b.inFlight == nil && same(a.confirmed, b.confirmed) })
	first := a.history.recent[0]
	proposal := packet{Type: "proposal", Token: first.Token, Hash: first.Hash, Base: first.Base, Result: first.Result, Data: first.Data}
	if err := a.hostPacket(x, proposal); err != nil {
		t.Fatal("repeat proposal", err)
	}
	// The queued retry arrives before the next real edit on this stream.
	a.change(t, "title", "确认的标题")
	drive(t, a, b, func() bool { return b.rev == 3 && a.rev == 3 && same(a.working, b.working) })
	last := a.history.recent[1]
	stable := b.working
	before := b.paints
	for _, m := range []packet{first, last, last} {
		b.receive(incoming{link: y, msg: m})
	}
	if b.rev != 3 || a.rev != 3 || b.changes != 2 || a.changes != 2 || b.paints != before || len(b.links) != 1 || b.working != stable {
		t.Fatal("duplicate was applied twice, redrawn, logged or disconnected")
	}
	other := *last.Actor
	other.Name = "另一人"
	altered := last
	altered.Actor = &other
	if err := b.guestPacket(y, altered); !errors.Is(err, errProtocol) {
		t.Fatal("replay accepted a different author")
	}
	altered = last
	altered.Data = first.Data
	if err := b.guestPacket(y, altered); !errors.Is(err, errProtocol) {
		t.Fatal("replay accepted different data")
	}
	// Revision five cannot jump over revision four. Drop the inconsistent
	// link, keep a locally edited field, then recover the missing update.
	b.change(t, "date", "2026-03-19")
	bad := last
	bad.Base, bad.Rev = 4, 5
	b.receive(incoming{link: y, msg: bad})
	if b.rev != 3 || b.confirmed.hash != stable.hash || b.working.fields["date"] != "2026-03-19" || len(b.links) != 0 || b.changes != 2 {
		t.Fatal("ordering failure lost a confirmed or local edit")
	}
	drive(t, a, b, func() bool { return len(a.links) == 0 })
	a.change(t, "title", "重新连接后的标题")
	u, v := linkUp(t, a, b)
	drive(t, a, b, func() bool {
		return u.ready && v.ready && a.rev == 5 && b.rev == 5 && b.inFlight == nil && same(a.working, b.working)
	})
	if b.working.fields["body"] != "乙确认的内容" || b.working.fields["title"] != "重新连接后的标题" || b.working.fields["date"] != "2026-03-19" {
		t.Fatal("failed to recover after rejecting a gap")
	}
}

func TestConflictAfterOfflineEdits(t *testing.T) {
	for _, choice := range []string{"local", "remote"} {
		t.Run(choice, func(t *testing.T) {
			a := desktop(t, synthetic(t, "对外通知", "原始表述", nil))
			b := desktop(t, nil)
			x, _ := paired(t, a, b)
			a.change(t, "title", "已确认标题")
			drive(t, a, b, func() bool { return b.rev == 2 && same(a.working, b.working) })
			x.close()
			drive(t, a, b, func() bool { return len(a.links) == 0 && len(b.links) == 0 })
			a.change(t, "body", "甲方决定")
			b.change(t, "body", "乙端补记")
			b.change(t, "date", "2026-01-05")
			if b.localApplied() != 0 || b.inFlight != nil || b.rev != 2 || a.rev != 3 {
				t.Fatal("offline edit promoted")
			}
			start := time.Now()
			u, v := linkUp(t, a, b)
			drive(t, a, b, func() bool { return u.ready && v.ready && len(b.conflicts) == 1 })
			conflictAfter := time.Since(start)
			if a.rev != 3 || b.rev != 3 || !same(a.confirmed, b.confirmed) || b.localApplied() != 0 || b.inFlight != nil ||
				b.displayed.fields["body"] != "乙端补记" || a.displayed.fields["body"] != "甲方决定" {
				t.Fatal("conflict lost a view or was acknowledged too soon")
			}
			// Take the same two independent serialized copies available to
			// local Save Draft before the participant makes any decision.
			left, right := bytes.Clone(a.displayed.raw), bytes.Clone(b.displayed.raw)
			key := b.conflictKey
			if err := b.do(command{Cmd: "resolve", Key: key, Choice: choice}); err != nil {
				t.Fatal(err)
			}
			if b.do(command{Cmd: "resolve", Key: key, Choice: "remote"}) == nil {
				t.Fatal("replayed local choice")
			}
			drive(t, a, b, func() bool { return a.rev == 4 && b.rev == 4 && b.inFlight == nil && same(a.working, b.working) })
			b.tick(time.Now())
			drive(t, a, b, func() bool { return u.applied == 4 })
			body := "甲方决定"
			if choice == "local" {
				body = "乙端补记"
			}
			if b.working.fields["body"] != body || a.working.fields["title"] != "已确认标题" || a.working.fields["date"] != "2026-01-05" ||
				len(b.conflicts) != 0 || b.localApplied() != 4 || !same(b.displayed, a.displayed) {
				t.Fatal("selected body or unaffected fields differed after recovery")
			}
			for i, copy := range [][]byte{left, right} {
				doc, e := readDoc(copy)
				if e != nil || doc.fields["body"] != []string{"甲方决定", "乙端补记"}[i] || doc.fields["title"] != "已确认标题" {
					t.Fatal("reopened local copy changed")
				}
			}
			t.Logf("synthetic TLS loopback; choice=%s conflict=%dms ready=%dms", choice, conflictAfter.Milliseconds(), time.Since(start).Milliseconds())
		})
	}
}
