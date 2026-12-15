package direct

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/netip"
	"sync/atomic"
	"testing"
	"time"
)

// Two test endpoints, each behind a different port mapping. All six sockets
// belong to this process and bind to 127.0.0.1. Only the two ports registered
// by the test's STUN responders can exchange datagrams. A first unsolicited
// packet is discarded until the receiver has also sent to its counterpart.
type mapping struct {
	edge     *net.UDPConn
	inside   atomic.Int32
	outbound atomic.Bool
	blocked  atomic.Bool
	dropped  atomic.Uint32
}

func (m *mapping) register(p int) int {
	m.inside.CompareAndSwap(0, int32(p))
	return m.edge.LocalAddr().(*net.UDPAddr).Port
}

func (m *mapping) accept(other *mapping) {
	var buf [2048]byte
	for {
		n, from, err := m.edge.ReadFromUDP(buf[:])
		if err != nil {
			return
		}
		if !from.IP.IsLoopback() || from.Port != int(other.inside.Load()) {
			continue
		}
		if m.blocked.Load() {
			m.dropped.Add(1)
			continue
		}
		other.outbound.Store(true)
		if !m.outbound.Load() || m.inside.Load() == 0 {
			continue
		}
		dest := &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: int(m.inside.Load())}
		if _, err = other.edge.WriteToUDP(buf[:n], dest); err != nil {
			return
		}
	}
}

type mappedPair struct {
	left, right         *Endpoint
	offer, reply        Ticket
	code                string
	leftEdge, rightEdge *mapping
}

func behindMappings(t *testing.T, ctx context.Context) mappedPair {
	t.Helper()
	local := netip.MustParseAddr("127.0.0.1")
	permit := func(ip netip.Addr) bool { return ip == local }
	build := func(m *mapping) *Endpoint {
		e, err := gather(ctx, local, loopbackSTUN(t, m.register), permit)
		if err != nil {
			t.Fatal("mapping lookup failed")
		}
		t.Cleanup(e.Close)
		if e.local.Port != uint16(m.edge.LocalAddr().(*net.UDPAddr).Port) || int32(e.local.Port) == m.inside.Load() {
			t.Fatal("expected a translated port")
		}
		return e
	}
	a, b := &mapping{edge: loopbackSocket(t)}, &mapping{edge: loopbackSocket(t)}
	p := mappedPair{left: build(a), right: build(b), leftEdge: a, rightEdge: b}
	go a.accept(b)
	go b.accept(a)
	now := time.Now()
	var err error
	p.code, err = p.left.Code(testRoom, testOwner, "", now)
	if err != nil {
		t.Fatal("offer failed")
	}
	p.offer, err = parse(p.code, "", now, permit)
	if err != nil {
		t.Fatal("bad offer")
	}
	answer, err := p.right.Code(testRoom, testMember, p.code, now)
	if err != nil {
		t.Fatal("reply failed")
	}
	p.reply, err = parse(answer, p.code, now, permit)
	if err != nil {
		t.Fatal("bad reply")
	}
	return p
}

func (p mappedPair) open(ctx context.Context) (net.Conn, net.Conn, error) {
	type result struct {
		conn net.Conn
		err  error
	}
	arrived := make(chan result, 1)
	go func() { c, err := p.right.Connect(ctx, p.offer); arrived <- result{c, err} }()
	owner, err := p.left.Connect(ctx, p.reply)
	partner := <-arrived
	return owner, partner.conn, errors.Join(err, partner.err)
}

func (p mappedPair) verify(t *testing.T, ctx context.Context) {
	t.Helper()
	a, b, err := p.open(ctx)
	if err != nil {
		t.Fatal("could not establish mapped connection", err)
	}
	defer a.Close()
	defer b.Close()
	end, _ := ctx.Deadline()
	if a.SetDeadline(end) != nil || b.SetDeadline(end) != nil {
		t.Fatal("deadline")
	}
	msg := []byte("synthetic-confirmation")
	got := make([]byte, len(msg))
	for _, pair := range [][2]net.Conn{{a, b}, {b, a}} {
		if n, err := pair[0].Write(msg); err != nil || n != len(msg) {
			t.Fatal("write failed")
		}
		if _, err := io.ReadFull(pair[1], got); err != nil || !bytes.Equal(got, msg) {
			t.Fatal("verification failed")
		}
	}
}

func TestMappingRecovery(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	start := time.Now()
	before := behindMappings(t, ctx)
	before.verify(t, ctx)
	openTime := time.Since(start)
	// A missing reply must stop on the caller's deadline without changing
	// a draft. The next connection uses new sockets and new credentials.
	lost := behindMappings(t, ctx)
	wait, stop := context.WithTimeout(ctx, 180*time.Millisecond)
	defer stop()
	start = time.Now()
	if _, err := lost.right.Connect(wait, lost.offer); !errors.Is(err, ErrConnect) || !errors.Is(wait.Err(), context.DeadlineExceeded) {
		t.Fatal("one-sided join did not time out cleanly")
	}
	failure := time.Since(start)
	lost.left.Close()
	lost.right.Close()
	start = time.Now()
	after := behindMappings(t, ctx)
	if after.offer.s.Port == before.offer.s.Port || after.offer.s.Entropy == before.offer.s.Entropy || after.offer.s.Fingerprint == before.offer.s.Fingerprint {
		t.Fatal("reused expired mapping")
	}
	if _, err := parse(encode(before.reply.s), after.code, time.Now(), after.left.permit); !errors.Is(err, ErrMismatch) {
		t.Fatal("old reply reached a new generation")
	}
	after.verify(t, ctx)
	t.Logf("loopback fake mappings only; first=%dms no_reply_deadline=%dms stale_reply=rejected fresh_pair=%dms", openTime.Milliseconds(), failure.Milliseconds(), time.Since(start).Milliseconds())
}

func TestWrongRemoteFingerprint(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
	defer cancel()
	p := behindMappings(t, ctx)
	p.reply.s.Fingerprint[0] ^= 1
	if a, b, err := p.open(ctx); !errors.Is(err, ErrConnect) || a != nil || b != nil {
		t.Fatal("invalid DTLS identity did not fail closed")
	}
	if ctx.Err() != nil || !p.leftEdge.outbound.Load() || !p.rightEdge.outbound.Load() {
		t.Fatal("an unavailable path or outer timeout cannot establish identity rejection")
	}
	t.Log("loopback bad fingerprint: both_sides_attempted=yes streams=0 outer_timeout=no")
}
