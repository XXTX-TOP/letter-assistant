package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"net"
	"net/netip"
	"strings"
	"testing"
	"time"
)

func testInterface(name string, flags net.Flags, values ...string) (net.Interface, []net.Addr) {
	var addrs []net.Addr
	for _, v := range values {
		ip, block, err := net.ParseCIDR(v)
		if err != nil {
			panic(err)
		}
		block.IP = ip
		addrs = append(addrs, block)
	}
	return net.Interface{Index: 1, Name: name, Flags: flags}, addrs
}

func TestOverlayExplicitAndIsolated(t *testing.T) {
	const ip = "100.74.0.2/32"
	const v6 = "fd7a:115c:a1e0::3/128"
	const up = net.FlagUp
	for _, test := range []struct {
		name         string
		flags        net.Flags
		addresses    []string
		lan, overlay bool
	}{
		{"utun9", up | net.FlagPointToPoint, []string{v6, ip}, false, true},
		{"utun3", up, []string{ip}, false, false},
		{"utun9", up, []string{"172.18.0.1/24", v6}, false, false},
		{"Tailscale", up, []string{ip}, false, true},
		{"tailscale0", up | net.FlagPointToPoint, []string{ip}, false, true},
		{"tailscale0", 0, []string{ip}, false, false},
		{"wlan0", up, []string{v6, ip}, false, false},
		{"en0", up, []string{"192.168.1.1/24"}, true, false},
		{"en1", up | net.FlagMulticast, []string{"10.2.2.8/16"}, true, false},
		{"tailScale", up, []string{"100.100.100.100/32"}, false, false},
		{"Tailscale", up, []string{"100.115.92.4/32"}, false, false},
		{"en2", up, []string{"203.0.113.2/24"}, false, false},
	} {
		iface, addrs := testInterface(test.name, test.flags, test.addresses...)
		_, lan := selectNetwork(iface, addrs, false)
		n, overlay := selectNetwork(iface, addrs, true)
		if test.lan != lan || test.overlay != overlay {
			t.Fatalf("unexpected network mode for %s", test.name)
		}
		if overlay {
			if !n.eligible(netip.MustParseAddr("100.70.2.3")) {
				t.Fatal("valid peer rejected")
			}
			for _, remote := range []string{"192.168.1.3", "100.74.0.2", "100.100.100.100", "100.115.93.1", "203.0.113.99", "127.0.0.1", "::1"} {
				if n.eligible(netip.MustParseAddr(remote)) {
					t.Fatal("non-overlay target accepted")
				}
			}
			if _, ok := readBeacon(encodeBeacon(randomHex(16), randomHex(32), tailnetPort), netip.MustParseAddr("100.70.2.3"), n, "self"); ok {
				t.Fatal("broadcast accepted on overlay")
			}
		}
	}
}

func fakeNetwork(ip string, overlay bool) network {
	p := netip.MustParsePrefix(ip)
	if overlay {
		return network{1, p.Addr(), tailnet4}
	}
	return network{1, p.Addr(), p.Masked()}
}

func TestInvitationsAndSessionScope(t *testing.T) {
	for _, overlay := range []bool{false, true} {
		h := &session{device: temporary(t), room: randomHex(16), overlay: overlay, me: person{Host: true}}
		g := &session{device: temporary(t), mode: "browse", overlay: overlay}
		from, to := "192.168.1.1/24", "192.168.1.2/24"
		if overlay {
			from, to = "100.73.21.11/32", "100.95.21.112/32"
		}
		host, guest := fakeNetwork(from, overlay), fakeNetwork(to, overlay)
		h.networks = map[network]*discoveryBinding{host: {port: tailnetPort}}
		g.networks = map[network]*discoveryBinding{guest: {}}
		code := h.shareCode()
		if len(code) > maxInvite || code == "" || g.shareCode() != "" {
			t.Fatal("bad invite scope")
		}
		hint, err := readCode(code, g.device.id, overlay)
		if err != nil || hint.room != h.room || hint.pin != tag(h.room, h.device.id) {
			t.Fatal("bad pin")
		}
		routes := g.routes(hint)
		if len(routes) != 1 || routes[0].local != guest.host || routes[0].addr.Addr() != host.host {
			t.Fatal("incorrect network binding")
		}
		if _, err = readCode(code, h.device.id, overlay); err == nil {
			t.Fatal("self")
		}
		if _, err = readCode(code, g.device.id, !overlay); err == nil {
			t.Fatal("mode mismatch")
		}
		for _, bad := range []string{"", code[1:], code + "x", code[:len(code)-1], code[:12] + "\n" + code[12:], "https://example.invalid/", strings.Repeat("A", maxInvite+1)} {
			if g.directJoin(bad) == nil || g.dialing || g.mode != "browse" {
				t.Fatal("malformed code changed state")
			}
		}
		raw, _ := base64.RawURLEncoding.DecodeString(code[len(invitePrefix):])
		if bytes.Contains(raw, []byte(h.device.id)) {
			t.Fatal("device identifier in invitation")
		}
		for _, ip := range []string{"203.0.113.10", "127.0.0.1", "100.100.100.100", "169.254.169.254", "0.0.0.0"} {
			copy(raw[inviteHeader:], netip.MustParseAddr(ip).AsSlice())
			sum := sha256.Sum256(raw[:len(raw)-checkSize])
			copy(raw[len(raw)-checkSize:], sum[:checkSize])
			if g.directJoin(invitePrefix+base64.RawURLEncoding.EncodeToString(raw)) == nil || g.dialing {
				t.Fatal("unexpected target dialed")
			}
		}
		g.mode = "guest"
		g.confirmed = &document{}
		g.lookingFor = "different"
		if g.directJoin(code) == nil || g.dialing || g.lookingFor != "different" {
			t.Fatal("reconnect switched room")
		}
		g.noNetwork = true
		if len(g.routes(hint)) > 0 {
			t.Fatal("offline address reused")
		}
		h.networks[host].fail()
		if h.shareCode() != "" {
			t.Fatal("dead listener offered")
		}
	}
}

func TestMultipleInterfacesAndLostBeacons(t *testing.T) {
	host := &session{device: temporary(t), room: randomHex(16), me: person{Host: true}, networks: map[network]*discoveryBinding{}}
	guest := &session{device: temporary(t), networks: map[network]*discoveryBinding{}}
	for i := range maxEndpoints {
		ip := netip.AddrFrom4([4]byte{10, 4, byte(i), 1})
		n := network{i, ip, netip.PrefixFrom(ip, 24).Masked()}
		host.networks[n] = &discoveryBinding{port: uint16(41900 + i)}
		n.host = ip.Next()
		guest.networks[n] = &discoveryBinding{}
	}
	code := host.shareCode()
	hint, err := readCode(code, guest.device.id, false)
	if err != nil || len(guest.routes(hint)) != maxEndpoints || code != host.shareCode() {
		t.Fatal("unstable multi-interface invitation")
	}
	for _, b := range host.networks {
		b.udp = &announcer{}
		b.udp.failed.Store(true)
	}
	if host.shareCode() != code {
		t.Fatal("multicast failure broke TCP invitation")
	}
	guest.overlay = true
	guest.see(invitation{room: host.room, last: time.Now()})
	if len(guest.invitations) != 0 || len(guest.routes(hint)) != 0 {
		t.Fatal("overlay accepted LAN discovery")
	}
}

func TestReconnectBackoffAndRefresh(t *testing.T) {
	s := &session{mode: "guest", lookingFor: "room.pin", replica: replica{confirmed: &document{}}, invitations: map[string]invitation{}}
	now := time.Now()
	for _, seconds := range []int{2, 4, 8, 16, 20, 20} {
		s.retryLater(now)
		if s.redial.Sub(now) != time.Duration(seconds)*time.Second {
			t.Fatal("incorrect retry schedule")
		}
	}
	s.see(invitation{room: "other", pin: "pin", last: now})
	if s.redial.IsZero() {
		t.Fatal("another room accelerated retries")
	}
	s.see(invitation{room: "room", pin: "pin", last: now})
	if !s.redial.IsZero() || s.retryDelay != 0 {
		t.Fatal("lost the returned host")
	}
	s.retryLater(now)
	s.see(invitation{room: "room", pin: "pin", last: now})
	if s.redial.IsZero() {
		t.Fatal("repeated broadcasts disabled backoff")
	}
}
