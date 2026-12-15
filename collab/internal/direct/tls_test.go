package direct

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"io"
	"math/big"
	"testing"
	"time"
)

// Only the transport adapter is under test. The two in-memory certificates
// have no connection to the application's stored identities or trust policy.
func syntheticCertificate(t *testing.T, dns string) (tls.Certificate, *x509.CertPool) {
	t.Helper()
	pub, key, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	spec := &x509.Certificate{
		SerialNumber: big.NewInt(1), DNSNames: []string{dns},
		NotBefore: now.Add(-time.Minute), NotAfter: now.Add(time.Minute),
		KeyUsage:    x509.KeyUsageDigitalSignature,
		ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageClientAuth, x509.ExtKeyUsageServerAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, spec, spec, pub, key)
	if err != nil {
		t.Fatal(err)
	}
	leaf, err := x509.ParseCertificate(der)
	if err != nil {
		t.Fatal(err)
	}
	pool := x509.NewCertPool()
	pool.AddCert(leaf)
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key, Leaf: leaf}, pool
}

func TestMappedTLSRecords(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
	defer cancel()
	deadline, _ := ctx.Deadline()
	a, b, err := behindMappings(t, ctx).open(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	defer b.Close()
	owner, ownerRoot := syntheticCertificate(t, "owner.invalid")
	author, authorRoot := syntheticCertificate(t, "author.invalid")
	x := tls.Server(a, &tls.Config{MinVersion: tls.VersionTLS13, Certificates: []tls.Certificate{owner},
		ClientAuth: tls.RequireAndVerifyClientCert, ClientCAs: authorRoot})
	y := tls.Client(b, &tls.Config{MinVersion: tls.VersionTLS13, Certificates: []tls.Certificate{author},
		RootCAs: ownerRoot, ServerName: "owner.invalid"})
	if x.SetDeadline(deadline) != nil || y.SetDeadline(deadline) != nil {
		t.Fatal("initial deadline")
	}
	handshake := make(chan error, 1)
	go func() { handshake <- x.HandshakeContext(ctx) }()
	if err = y.HandshakeContext(ctx); err != nil {
		t.Fatal("client handshake", err)
	}
	if err = <-handshake; err != nil {
		t.Fatal("server handshake", err)
	}
	var reference []byte
	for _, c := range []*tls.Conn{x, y} {
		state := c.ConnectionState()
		if state.Version != tls.VersionTLS13 || len(state.VerifiedChains) != 1 {
			t.Fatal("mutual verification failed")
		}
		key, err := state.ExportKeyingMaterial("EXPORTER-synthetic", []byte("test-room"), 8)
		if err != nil || reference != nil && !bytes.Equal(reference, key) {
			t.Fatal("different channel bindings")
		}
		reference = key
		if c.SetDeadline(time.Time{}) != nil || c.SetReadDeadline(deadline) != nil || c.SetWriteDeadline(deadline) != nil {
			t.Fatal("reset deadline")
		}
	}
	// A full TLS record plus its header and authentication tag exceeds one
	// SCTP block. Read as a byte stream independent of either framing layer.
	data := make([]byte, 5*blockSize+107)
	if _, err = rand.Read(data); err != nil {
		t.Fatal(err)
	}
	got := make([]byte, len(data))
	for _, pair := range [][2]*tls.Conn{{x, y}, {y, x}} {
		if n, err := pair[0].Write(data); err != nil || n != len(data) {
			t.Fatal("TLS write", n, err)
		}
		if _, err := io.ReadFull(pair[1], got); err != nil || !bytes.Equal(data, got) {
			t.Fatal("TLS record mismatch", err)
		}
	}
	t.Logf("simulated mappings only; mutual TLS 1.3, matching channel bindings, %d bytes each direction", len(data))
}
