package main

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// One local Ed25519 identity per account. The reusable seed never leaves this
// process. The discovery tag is salted by a fresh, per-document room nonce.
const protocol = "xxtx-letter/1"

type identity struct {
	id   string
	cert tls.Certificate
}

func randomHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}
func validHex(s string, length int) bool {
	if len(s) != length || length%2 != 0 {
		return false
	}
	for i := 0; i < len(s); i++ {
		b := s[i]
		if (b < '0' || b > '9') && (b < 'a' || b > 'f') {
			return false
		}
	}
	return true
}
func digest(b []byte) string     { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }
func tag(room, id string) string { return digest([]byte(protocol + "|" + room + "|" + id)) }
func label(s string, n int) string {
	s = strings.TrimSpace(s)
	if s == "" || !utf8.ValidString(s) || utf8.RuneCountInString(s) > n {
		return ""
	}
	for _, r := range s {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) {
			return ""
		}
	}
	return s
}

func loadIdentity(folder string) (*identity, error) {
	if err := os.MkdirAll(folder, 0700); err != nil {
		return nil, err
	}
	info, err := os.Lstat(folder)
	if err != nil || !info.IsDir() || !safePermissions(info) {
		return nil, errors.New("设备身份目录权限异常")
	}
	file := filepath.Join(folder, "identity-v1")
	info, err = os.Lstat(file)
	if os.IsNotExist(err) {
		seed := make([]byte, ed25519.SeedSize)
		if _, err = rand.Read(seed); err != nil {
			return nil, err
		}
		sealed, e := seal(seed)
		if e != nil {
			return nil, e
		}
		f, e := os.OpenFile(file, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0600)
		if e != nil {
			return nil, e
		}
		_, e = f.Write(sealed)
		if e == nil {
			e = f.Sync()
		}
		end := f.Close()
		if e != nil {
			return nil, e
		}
		if end != nil {
			return nil, end
		}
		info, err = os.Lstat(file)
	}
	if err != nil || !info.Mode().IsRegular() || !safePermissions(info) || info.Size() > 16384 {
		return nil, errors.New("无法安全读取设备身份")
	}
	blob, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	seed, err := unseal(blob)
	if err != nil || len(seed) != ed25519.SeedSize {
		return nil, errors.New("本机设备身份校验失败")
	}
	return newIdentity(ed25519.NewKeyFromSeed(seed))
}

func newIdentity(private ed25519.PrivateKey) (*identity, error) {
	pub := private.Public().(ed25519.PublicKey)
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 126))
	if err != nil {
		return nil, err
	}
	serial.Add(serial, big.NewInt(1))
	now := time.Now()
	info := x509.Certificate{
		SerialNumber: serial,
		Subject:      pkix.Name{CommonName: "Letter Desktop"},
		NotBefore:    now.Add(-24 * time.Hour), NotAfter: now.Add(30 * 24 * time.Hour),
		KeyUsage:    x509.KeyUsageDigitalSignature,
		ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth, x509.ExtKeyUsageClientAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, &info, &info, pub, private)
	if err != nil {
		return nil, err
	}
	return &identity{id: digest(pub), cert: tls.Certificate{Certificate: [][]byte{der}, PrivateKey: private}}, nil
}

var errPeerCertificate = errors.New("对方设备身份无法验证，请核对双方系统时间和发起人的最新邀请。")
var errPeerChanged = errors.New("共享设备与邀请不匹配，已中止连接。请联系发起人重新核对。")

func fingerprint(state tls.ConnectionState) (string, error) {
	if state.Version != tls.VersionTLS13 || state.NegotiatedProtocol != protocol || len(state.PeerCertificates) != 1 {
		return "", errPeerCertificate
	}
	cert := state.PeerCertificates[0]
	key, ok := cert.PublicKey.(ed25519.PublicKey)
	now := time.Now()
	if !ok || cert.IsCA || cert.KeyUsage&x509.KeyUsageDigitalSignature == 0 || now.Before(cert.NotBefore) || now.After(cert.NotAfter) ||
		cert.SignatureAlgorithm != x509.PureEd25519 || !bytes.Equal(cert.RawIssuer, cert.RawSubject) ||
		cert.CheckSignature(cert.SignatureAlgorithm, cert.RawTBSCertificate, cert.Signature) != nil {
		return "", errPeerCertificate
	}
	return digest(key), nil
}

func (device *identity) config(room, pin string, host bool) *tls.Config {
	c := &tls.Config{Certificates: []tls.Certificate{device.cert}, MinVersion: tls.VersionTLS13, MaxVersion: tls.VersionTLS13,
		NextProtos: []string{protocol}, SessionTicketsDisabled: true, Renegotiation: tls.RenegotiateNever,
		VerifyConnection: func(state tls.ConnectionState) error {
			id, err := fingerprint(state)
			if err != nil {
				return err
			}
			if device.id == id {
				return errors.New("不能连接本机身份")
			}
			// Built-in internet signaling also binds the guest's identity to its reply.
			if (!host || pin != "") && subtle.ConstantTimeCompare([]byte(tag(room, id)), []byte(pin)) != 1 {
				return errPeerChanged
			}
			return nil
		}}
	if host {
		c.ClientAuth = tls.RequireAnyClientCert
	} else {
		// There is no public CA or DNS name for a local peer. VerifyConnection
		// verifies the self-signature, ALPN and discovery pin instead. No document
		// may leave until both applications have also confirmed this TLS channel.
		c.InsecureSkipVerify = true
	}
	return c
}
func confirmation(state tls.ConnectionState, room string) (string, error) {
	key, err := state.ExportKeyingMaterial("EXPORTER-XXTX-LETTER-PAIR-v1", []byte(room), 8)
	if err != nil {
		return "", err
	}
	value := binary.BigEndian.Uint64(key) % 100000000
	return fmt.Sprintf("%04d %04d", value/10000, value%10000), nil
}
