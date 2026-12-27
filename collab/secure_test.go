package main

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"net"
	"net/netip"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestMain(m *testing.M) {
	allowed := os.Getenv("GITHUB_ACTIONS") == "true"
	if runtime.GOOS == "darwin" {
		allowed = allowed && exec.Command("/bin/bash", "../tests/mac-ci-runtime.sh").Run() == nil
	} else {
		allowed = allowed && os.Getenv("RUNNER_ENVIRONMENT") == "github-hosted"
	}
	if !allowed {
		fmt.Fprintln(os.Stderr, "Run the peer suite on GitHub-hosted runners or an isolated Apple Silicon VM")
		os.Exit(2)
	}
	os.Exit(m.Run())
}
func temporary(t *testing.T) *identity {
	t.Helper()
	_, key, e := ed25519.GenerateKey(rand.Reader)
	if e != nil {
		t.Fatal(e)
	}
	id, e := newIdentity(key)
	if e != nil {
		t.Fatal(e)
	}
	return id
}
func TestSeedIsLocal(t *testing.T) {
	folder := filepath.Join(t.TempDir(), "device")
	a, e := loadIdentity(folder)
	if e != nil {
		t.Fatal(e)
	}
	b, e := loadIdentity(folder)
	if e != nil || b.id != a.id {
		t.Fatal("Identity not stable", e)
	}
	f := filepath.Join(folder, "identity-v1")
	if e = os.WriteFile(f, []byte{1, 2}, 0600); e != nil {
		t.Fatal(e)
	}
	if _, e = loadIdentity(folder); e == nil {
		t.Fatal("Damaged seed accepted")
	}
	if e = os.Remove(f); e != nil {
		t.Fatal(e)
	}
	c, e := loadIdentity(folder)
	if e != nil || a.id == c.id {
		t.Fatal("Identity not refreshed", e)
	}
}
func TestBeaconDataBoundary(t *testing.T) {
	room, id := randomHex(16), temporary(t).id
	n := network{host: netip.MustParseAddr("192.168.49.1"), subnet: netip.MustParsePrefix("192.168.49.0/24")}
	data := encodeBeacon(room, id, 51423)
	if len(data) != 54 || bytes.Contains(data, []byte(id)) {
		t.Fatal("Invalid invitation format")
	}
	own := temporary(t).id
	for _, ip := range []string{"192.168.49.1", "192.168.48.2", "203.0.113.1", "127.0.0.1", "::1"} {
		if _, ok := readBeacon(data, netip.MustParseAddr(ip), n, own); ok {
			t.Fatal("Out of scope", ip)
		}
	}
	source := netip.MustParseAddr("192.168.49.2")
	if _, ok := readBeacon(data, source, n, id); ok {
		t.Fatal("Loopback invitation")
	}
	hint, ok := readBeacon(data, source, n, own)
	if !ok || hint.room != room || hint.pin != tag(room, id) || hint.addr.Port() != 51423 || hint.local != n.host {
		t.Fatal("Missing invitation")
	}
	for _, wrong := range [][]byte{nil, data[:21], append(append([]byte(nil), data...), 1), make([]byte, 54), encodeBeacon(room, id, 443)} {
		if _, ok = readBeacon(wrong, source, n, own); ok {
			t.Fatal("Bad invitation accepted")
		}
	}
	if tag(randomHex(16), id) == hint.pin {
		t.Fatal("Stable tracking tag")
	}
}

type resultSocket struct {
	c *link
	e error
}

func connectPair(t *testing.T, owner, guest *identity, room, pin string, valid bool) (*link, *link) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	listener, e := net.Listen("tcp4", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	defer listener.Close()
	served := make(chan resultSocket, 1)
	go func() {
		raw, e := listener.Accept()
		if e != nil {
			served <- resultSocket{nil, e}
			return
		}
		host, e := establish(ctx, raw, owner, room, "", "测试同事", true)
		if e != nil {
			raw.Close()
		}
		served <- resultSocket{host, e}
	}()
	tcp, e := net.DialTimeout("tcp4", listener.Addr().String(), 5*time.Second)
	if e != nil {
		t.Fatal(e)
	}
	other, e := establish(ctx, tcp, guest, room, pin, "测试同事", false)
	if e != nil {
		tcp.Close()
	}
	got := <-served
	if valid && (e != nil || got.e != nil) {
		t.Fatal("TLS pair", e, got.e)
	}
	if !valid && (got.c != nil || other != nil) {
		t.Fatal("Admission accepted wrong identity")
	}
	if valid {
		t.Cleanup(got.c.close)
		t.Cleanup(other.close)
	}
	return got.c, other
}
func TestEncryptedPair(t *testing.T) {
	owner, guest := temporary(t), temporary(t)
	room := randomHex(16)
	pin := tag(room, owner.id)
	a, b := connectPair(t, owner, guest, room, pin, true)
	if a.code != b.code || len(a.code) != 9 || a.peer.ID == b.peer.ID || a.peer.Name != b.peer.Name {
		t.Fatal("Challenge mismatch")
	}
	if a.send(packet{Type: "snapshot", Data: json.RawMessage(`{"body":"示例"}`)}) == nil {
		t.Fatal("Leaked document before acceptance")
	}
	if a.conn.ConnectionState().DidResume || b.conn.ConnectionState().DidResume {
		t.Fatal("Unverified TLS resumption")
	}
	x, y := connectPair(t, owner, guest, room, pin, true)
	if x.code != y.code || x.peer.ID != a.peer.ID {
		t.Fatal("Reconnected peer changed identity")
	}
	connectPair(t, temporary(t), guest, room, pin, false)
	connectPair(t, owner, owner, room, pin, false)
	connectPair(t, owner, guest, randomHex(16), pin, false)
}
func TestFrameLimitAndCompression(t *testing.T) {
	body, _ := json.Marshal(map[string]string{"body": strings.Repeat("合成测试段落", 8000)})
	encoded, e := encode(packet{Type: "snapshot", Data: body})
	if e != nil {
		t.Fatal(e)
	}
	if len(encoded) > len(body)/5 {
		t.Fatal("Highly repetitive input did not compress")
	}
	p, _, e := receive(bytes.NewReader(encoded), true)
	if e != nil || !bytes.Equal(p.Data, body) {
		t.Fatal("Lossy frame", e)
	}
	if _, _, e = receive(bytes.NewReader(encoded), false); e == nil {
		t.Fatal("Accepted oversized handshake")
	}
	for _, raw := range [][]byte{nil, {2, 0, 0, 0, 2, 0, 0}, {0, 255, 255, 255, 255}, encoded[:len(encoded)-1]} {
		if _, _, e = receive(bytes.NewReader(raw), true); e == nil {
			t.Fatal("Damaged frame")
		}
	}
	t.Log("Synthetic snapshot", len(body), "bytes to", len(encoded), "bytes before TLS")
}
