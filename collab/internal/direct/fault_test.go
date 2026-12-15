package direct

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"net"
	"net/netip"
	"os"
	"sync/atomic"
	"testing"
	"time"
)

// Block the two private test forwarders only, never an interface or a
// firewall. A successful address lookup does not imply a working peer path.
func (p mappedPair) blockUDP() {
	p.leftEdge.blocked.Store(true)
	p.rightEdge.blocked.Store(true)
}

func TestDiscoveryNoResponse(t *testing.T) {
	var dropped atomic.Uint32
	server := loopbackSTUN(t, func(int) int { dropped.Add(1); return 0 })
	permit := func(ip netip.Addr) bool { return ip == server.Addr() }
	start := time.Now()
	ctx, cancel := context.WithTimeout(context.Background(), 650*time.Millisecond)
	defer cancel()
	ep, err := gather(ctx, server.Addr(), server, permit)
	if ep != nil {
		ep.Close()
		t.Fatal("discovery without a response produced a usable endpoint")
	}
	if !errors.Is(err, ErrAddress) || dropped.Load() == 0 || !errors.Is(ctx.Err(), context.DeadlineExceeded) {
		t.Fatal("expected a bounded address failure after reaching the test responder")
	}
	t.Logf("loopback lookup: requests_dropped=%d endpoint=none elapsed_ms=%d", dropped.Load(), time.Since(start).Milliseconds())
}

func TestMappedUDPBlocked(t *testing.T) {
	root, done := context.WithTimeout(context.Background(), 5*time.Second)
	defer done()
	p := behindMappings(t, root)
	p.blockUDP()
	start := time.Now()
	ctx, cancel := context.WithTimeout(root, 650*time.Millisecond)
	defer cancel()
	a, b, err := p.open(ctx)
	if a != nil || b != nil || !errors.Is(err, ErrConnect) || !errors.Is(ctx.Err(), context.DeadlineExceeded) {
		t.Fatal("expected a bounded connection failure with no usable stream")
	}
	left, right := p.leftEdge.dropped.Load(), p.rightEdge.dropped.Load()
	if left == 0 || right == 0 {
		t.Fatal("both endpoints must have actually attempted the connection")
	}
	// A failed attempt must consume the previous exchange on both sides.
	if c, err := p.left.Connect(root, p.reply); c != nil || !errors.Is(err, ErrCode) {
		t.Fatal("owner reused a timed-out exchange")
	}
	if c, err := p.right.Connect(root, p.offer); c != nil || !errors.Is(err, ErrCode) {
		t.Fatal("guest reused a timed-out exchange")
	}
	t.Logf("loopback pair: left_dropped=%d right_dropped=%d streams=0 reuse=rejected elapsed_ms=%d", left, right, time.Since(start).Milliseconds())
}

// Exchange a complete synthetic letter and send the received digest back.
// This is a transport check, not a substitute for the application's revision
// acknowledgements and conflict UI exercised by the hosted two-peer fixture.
func verifyDraft(t *testing.T, from, to net.Conn, payload []byte) map[string]any {
	t.Helper()
	got := make([]byte, len(payload))
	if n, err := from.Write(payload); n != len(payload) || err != nil {
		t.Fatal("draft write failed")
	}
	if _, err := io.ReadFull(to, got); err != nil || !bytes.Equal(got, payload) {
		t.Fatal("received draft did not match")
	}
	receipt := sha256.Sum256(got)
	if n, err := to.Write(receipt[:]); n != len(receipt) || err != nil {
		t.Fatal("test digest write failed")
	}
	var back [sha256.Size]byte
	if _, err := io.ReadFull(from, back[:]); err != nil || back != sha256.Sum256(payload) {
		t.Fatal("test digest missing or different")
	}
	var draft map[string]any
	if err := json.Unmarshal(got, &draft); err != nil {
		t.Fatal("invalid received draft")
	}
	return draft
}

func TestDraftOverReopenedMapping(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 7*time.Second)
	defer cancel()
	end, _ := ctx.Deadline()
	open := func(p mappedPair) (net.Conn, net.Conn) {
		t.Helper()
		a, b, err := p.open(ctx)
		if err != nil || a.SetDeadline(end) != nil || b.SetDeadline(end) != nil {
			t.Fatal("mapped connection unavailable")
		}
		return a, b
	}
	encodeDraft := func(doc map[string]any) []byte {
		t.Helper()
		data, err := json.Marshal(doc)
		if err != nil {
			t.Fatal("invalid test fixture")
		}
		return data
	}
	data, err := os.ReadFile("testdata/letter.json")
	var initial map[string]any
	if err != nil || json.Unmarshal(data, &initial) != nil || initial["stem"] != "DEMO" || initial["embed"] != false {
		t.Fatal("missing synthetic letter")
	}
	initial["subject"], initial["to"] = "联测标题", "终审组"
	before := behindMappings(t, ctx)
	owner, author := open(before)
	local := verifyDraft(t, owner, author, encodeDraft(initial))

	// Let the sender buffer an edit after the path is lost. No bytes may
	// reach the old receiver. Retain both parties' independent snapshots.
	before.blockUDP()
	remote := maps.Clone(initial)
	remote["body"] = "主持方确认稿"
	local["body"], local["date"], local["signDate"] = "离线重新起草", "2026-01-05", "2026-01-05"
	confirmed, pending := encodeDraft(remote), encodeDraft(local)
	if n, err := author.Write(pending); n != len(pending) || err != nil {
		t.Fatal("failed to exercise a buffered edit")
	}
	if err := owner.SetReadDeadline(time.Now().Add(300 * time.Millisecond)); err != nil {
		t.Fatal("read deadline unavailable")
	}
	n, err := owner.Read(make([]byte, len(pending)))
	var timeout net.Error
	if n != 0 || !errors.As(err, &timeout) || !timeout.Timeout() || before.leftEdge.dropped.Load() == 0 {
		t.Fatal("expected undelivered edit while the test path was blocked")
	}
	before.left.Close()
	before.right.Close()

	start := time.Now()
	after := behindMappings(t, ctx)
	if _, err := parse(encode(before.reply.s), after.code, time.Now(), after.left.permit); !errors.Is(err, ErrMismatch) {
		t.Fatal("stale reply accepted after reconnect")
	}
	freshOwner, freshAuthor := open(after)
	connected := time.Since(start)
	// Exchange both ways on a new channel. Model an explicit choice of
	// the owner's received body while keeping the author's offline date.
	received := verifyDraft(t, freshOwner, freshAuthor, confirmed)
	selected := maps.Clone(local)
	selected["body"] = received["body"]
	merged := verifyDraft(t, freshAuthor, freshOwner, encodeDraft(selected))
	if merged["body"] != remote["body"] || merged["date"] != local["date"] || merged["signDate"] != local["signDate"] {
		t.Fatal("wrong committed body or pending date after reopen")
	}
	if !bytes.Equal(confirmed, encodeDraft(remote)) || !bytes.Equal(pending, encodeDraft(local)) {
		t.Fatal("independent snapshots changed")
	}
	t.Logf("loopback interruption: delivered_during_loss=0 stale_reply=rejected reopen_ms=%d roundtrip_from_reopen_ms=%d synthetic_sha256=%x", connected.Milliseconds(), time.Since(start).Milliseconds(), sha256.Sum256(encodeDraft(merged)))
}
