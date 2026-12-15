package direct

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/netip"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pion/stun/v4"
)

var testRoom = strings.Repeat("22", 16)
var testOwner = strings.Repeat("33", 32)
var testMember = strings.Repeat("44", 32)

func TestTicketBoundaries(t *testing.T) {
	now := time.Unix(1761000000, 0)
	e := Endpoint{permit: publicIP, local: signal{IP: [4]byte{1, 1, 1, 1}, Port: 51000, Entropy: [30]byte{1}, Fingerprint: [32]byte{15}}}
	offer, err := e.Code(testRoom, testOwner, "", now)
	if err != nil || len(offer) > 240 {
		t.Fatal("offer length", len(offer), err)
	}
	a, err := Parse(offer, "", now)
	if err != nil || a.Pin() != testOwner || a.Room() != testRoom {
		t.Fatal("offer", err)
	}
	e.local.Fingerprint[0]++
	reply, err := e.Code(testRoom, testMember, offer, now.Add(time.Second))
	if err != nil {
		t.Fatal("reply", err)
	}
	b, err := Parse(reply, offer, now)
	if err != nil || b.Pin() != testMember || b.Deadline() != a.Deadline() {
		t.Fatal("reply", err)
	}
	for _, c := range []string{"", offer + "!", offer[:40] + "#" + offer[41:], offer[:40], reply, strings.Repeat("A", 5000)} {
		if _, err := Parse(c, "", now); err == nil {
			t.Fatal("invalid invitation accepted")
		}
	}
	if _, err := Parse(reply, offer+"x", now); !errors.Is(err, ErrMismatch) {
		t.Fatal("wrong offer accepted")
	}
	for _, mutate := range []func(*signal){
		func(s *signal) { s.Until++ },
		func(s *signal) { s.Room[0]++ },
		func(s *signal) { s.Pin = a.s.Pin },
		func(s *signal) { s.Fingerprint = a.s.Fingerprint },
	} {
		altered := b.s
		mutate(&altered)
		if _, err := Parse(encode(altered), offer, now); !errors.Is(err, ErrMismatch) {
			t.Fatal("reply could change the invitation or impersonate its author")
		}
	}
	if _, err := Parse(offer, "", now.Add(Lifetime)); !errors.Is(err, ErrExpired) {
		t.Fatal("expired offer accepted")
	}
	if _, err := Parse(offer, "", now.Add(-time.Hour)); !errors.Is(err, ErrExpired) {
		t.Fatal("future offer accepted")
	}
	if _, err := e.Code("x"+testRoom, testMember, offer, now); !errors.Is(err, ErrCode) {
		t.Fatal("invalid room")
	}
	for _, ip := range []string{"127.0.0.1", "0.0.0.0", "10.0.0.1", "172.16.0.1", "192.168.1.1", "169.254.169.254",
		"100.85.1.2", "192.0.2.1", "198.18.0.1", "198.51.100.1", "203.0.113.4", "224.0.0.1", "245.0.0.1", "255.255.255.255"} {
		s := a.s
		s.IP = netip.MustParseAddr(ip).As4()
		if _, err := Parse(encode(s), "", now); !errors.Is(err, ErrAddress) {
			t.Fatal("non-public destination accepted")
		}
	}
	s := a.s
	s.Port = 80
	if _, err := Parse(encode(s), "", now); !errors.Is(err, ErrAddress) {
		t.Fatal("privileged port accepted")
	}
}

// This fixture can bind only to 127.0.0.1. It returns the source address
// the caller already has and never forwards any packet or registers a peer.
func loopbackSocket(t *testing.T) *net.UDPConn {
	t.Helper()
	c, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = c.Close() })
	return c
}

func loopbackSTUN(t *testing.T, mapping func(int) int) netip.AddrPort {
	t.Helper()
	c := loopbackSocket(t)
	go func() {
		var buf [1500]byte
		for {
			n, a, err := c.ReadFromUDP(buf[:])
			if err != nil {
				return
			}
			req := stun.New()
			if !a.IP.IsLoopback() || stun.Decode(buf[:n], req) != nil || req.Type != stun.BindingRequest {
				continue
			}
			port := mapping(a.Port)
			if port == 0 { // The synthetic server can drop a single request.
				continue
			}
			res, err := stun.Build(stun.NewTransactionIDSetter(req.TransactionID), stun.BindingSuccess, &stun.XORMappedAddress{IP: a.IP, Port: port})
			if err != nil {
				return
			}
			_, _ = c.WriteToUDP(res.Raw, a)
		}
	}()
	return c.LocalAddr().(*net.UDPAddr).AddrPort()
}

// Lose the initial address response. The normal STUN transaction must
// recover on the same socket, without opening another service or a relay.
func TestAddressResponseLoss(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	var attempts, firstPort atomic.Int32
	server := loopbackSTUN(t, func(p int) int {
		if attempts.Add(1) == 1 {
			firstPort.Store(int32(p))
			return 0
		}
		return p
	})
	permit := func(ip netip.Addr) bool { return ip == server.Addr() }
	e, err := gather(ctx, server.Addr(), server, permit)
	if err != nil {
		t.Fatal("discovery did not recover")
	}
	defer e.Close()
	if attempts.Load() < 2 || int32(e.local.Port) != firstPort.Load() {
		t.Fatal("discovery changed the socket after a dropped response")
	}
	select {
	case <-e.net.waiting:
		t.Fatal("invitation no longer open")
	default:
	}
	e.Close()
	select {
	case <-e.net.waiting:
	default:
		t.Fatal("timed keepalive still running")
	}
	t.Logf("synthetic STUN only; first response lost; attempts=%d, socket preserved", attempts.Load())
}

// Test one byte stream, with real ICE/DTLS/SCTP and no public traffic,
// user identity, relay, desktop, file IO or external service.
func TestLocalDataChannel(t *testing.T) {
	ctx, stop := context.WithTimeout(context.Background(), 6*time.Second)
	defer stop()
	server := loopbackSTUN(t, func(p int) int { return p })
	permit := func(ip netip.Addr) bool { return ip == server.Addr() }
	newEndpoint := func() *Endpoint {
		e, err := gather(ctx, server.Addr(), server, permit)
		if err != nil {
			t.Fatal("local STUN", err)
		}
		t.Cleanup(e.Close)
		return e
	}
	a, b := newEndpoint(), newEndpoint()
	now := time.Now()
	first, err := a.Code(testRoom, testOwner, "", now)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = Parse(first, "", now); !errors.Is(err, ErrAddress) {
		t.Fatal("test address escaped production policy")
	}
	offer, err := parse(first, "", now, permit)
	if err != nil {
		t.Fatal(err)
	}
	second, err := b.Code(testRoom, testMember, first, now)
	if err != nil {
		t.Fatal(err)
	}
	reply, err := parse(second, first, now, permit)
	if err != nil {
		t.Fatal(err)
	}
	type connection struct {
		raw net.Conn
		err error
	}
	ch := make(chan connection, 2)
	dial := func(e *Endpoint, remote Ticket) { raw, err := e.Connect(ctx, remote); ch <- connection{raw, err} }
	go dial(b, offer)
	go dial(a, reply)
	left, right := <-ch, <-ch
	if left.err != nil || right.err != nil {
		t.Fatal("channel", left.err, right.err)
	}
	if _, err = a.Connect(ctx, reply); !errors.Is(err, ErrCode) {
		t.Fatal("reused pair")
	}
	deadline, _ := ctx.Deadline()
	if left.raw.SetDeadline(deadline) != nil || right.raw.SetDeadline(deadline) != nil {
		t.Fatal("deadline")
	}
	data := bytes.Repeat([]byte("合成样稿"), 4097)
	for _, sides := range [][2]net.Conn{{left.raw, right.raw}, {right.raw, left.raw}} {
		if n, err := sides[0].Write(data); err != nil || n != len(data) {
			t.Fatal("write", n, err)
		}
		got := make([]byte, len(data))
		for cursor := 0; cursor < len(got); {
			n, err := sides[1].Read(got[cursor:min(cursor+537, len(got))])
			if n <= 0 || err != nil {
				t.Fatal("read", n, err)
			}
			cursor += n
		}
		if !bytes.Equal(data, got) {
			t.Fatal("stream mismatch")
		}
	}
	if err := left.raw.SetReadDeadline(time.Now().Add(10 * time.Millisecond)); err != nil {
		t.Fatal(err)
	}
	if _, err := io.ReadFull(left.raw, make([]byte, 1)); err == nil {
		t.Fatal("unexpected payload")
	}
	_ = right.raw.Close()
	_ = left.raw.Close()
	t.Logf("loopback-only; %d bytes per direction, segmented reads and deadlines accepted", len(data))
}
