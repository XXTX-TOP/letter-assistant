// Package direct implements the manually signalled, data-only internet mode.
// Codes are private, single-use connection material. They never contain a
// document, username, machine ID, LAN address or a caller-supplied STUN URL.
package direct

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"net/netip"
	"strings"
	"time"
)

const (
	OfferPrefix  = "LA3-"
	ReplyPrefix  = "LR3-"
	Lifetime     = 2 * time.Minute
	ConnectLimit = time.Minute
	checksumSize = 8
)

var (
	ErrCode     = errors.New("请粘贴本次完整的直连邀请或回码。")
	ErrExpired  = errors.New("直连邀请已过期，请发起人重新生成邀请。")
	ErrMismatch = errors.New("回码与本次邀请不符，请核对后重新粘贴。")
	ErrAddress  = errors.New("未获得可直连的公网地址。请检查网络，或改用同网协作。")
	ErrConnect  = errors.New("网络未能建立直连。请重新交换邀请和回码，或改用同网协作。文稿已留在本机。")
)

// Fixed-size binary signaling keeps arbitrary SDP, candidate lists, DNS
// names, TURN credentials and application data out of the receive path.
type signal struct {
	Room        [16]byte
	Pin         [32]byte
	ForOffer    [16]byte
	Until       uint32
	IP          [4]byte
	Port        uint16
	Entropy     [30]byte
	Fingerprint [32]byte
}

type Ticket struct{ s signal }

func (t Ticket) Room() string        { return hex.EncodeToString(t.s.Room[:]) }
func (t Ticket) Pin() string         { return hex.EncodeToString(t.s.Pin[:]) }
func (t Ticket) Deadline() time.Time { return time.Unix(int64(t.s.Until), 0) }
func (t Ticket) isReply() bool       { return t.s.ForOffer != [16]byte{} }
func (t Ticket) address() netip.Addr { return netip.AddrFrom4(t.s.IP) }
func offerID(code string) [16]byte {
	h := sha256.Sum256([]byte(code))
	return [16]byte(h[:16])
}

func (e *Endpoint) Code(room, pin, offer string, now time.Time) (string, error) {
	s := e.local
	if len(room) != 32 || len(pin) != 64 {
		return "", ErrCode
	}
	if n, err := hex.Decode(s.Room[:], []byte(room)); n != 16 || err != nil {
		return "", ErrCode
	}
	if n, err := hex.Decode(s.Pin[:], []byte(pin)); n != 32 || err != nil {
		return "", ErrCode
	}
	s.Until = uint32(now.Add(Lifetime).Unix())
	if offer != "" {
		original, err := parse(offer, "", now, e.permit)
		if err != nil {
			return "", err
		}
		if original.s.Room != s.Room || original.s.Pin == s.Pin {
			return "", ErrMismatch
		}
		s.ForOffer = offerID(offer)
		s.Until = original.s.Until
	}
	return encode(s), nil
}

func encode(s signal) string {
	prefix := OfferPrefix
	if s.ForOffer != [16]byte{} {
		prefix = ReplyPrefix
	}
	raw, _ := binary.Append(nil, binary.BigEndian, s)
	h := sha256.Sum256(raw)
	return prefix + base64.RawURLEncoding.EncodeToString(append(raw, h[:checksumSize]...))
}

// Parse rejects expired or misrouted invitations before any network work.
// The checksum catches copy errors. Authentication is provided separately
// by DTLS fingerprints, application TLS pins and both users' comparison.
func Parse(code, offer string, now time.Time) (Ticket, error) {
	return parse(code, offer, now, publicIP)
}
func parse(code, offer string, now time.Time, permit func(netip.Addr) bool) (Ticket, error) {
	var t Ticket
	prefix := OfferPrefix
	if offer != "" {
		prefix = ReplyPrefix
	}
	size := binary.Size(t.s)
	if len(code) != len(prefix)+base64.RawURLEncoding.EncodedLen(size+checksumSize) || !strings.HasPrefix(code, prefix) {
		return Ticket{}, ErrCode
	}
	b, err := base64.RawURLEncoding.Strict().DecodeString(code[len(prefix):])
	if err != nil || len(b) != size+checksumSize {
		return Ticket{}, ErrCode
	}
	h := sha256.Sum256(b[:size])
	if !bytes.Equal(h[:checksumSize], b[size:]) {
		return Ticket{}, ErrCode
	}
	if _, err = binary.Decode(b[:size], binary.BigEndian, &t.s); err != nil {
		return Ticket{}, ErrCode
	}
	if (offer != "") != t.isReply() || offer != "" && t.s.ForOffer != offerID(offer) {
		return Ticket{}, ErrMismatch
	}
	if !t.Deadline().After(now) || t.Deadline().After(now.Add(Lifetime+30*time.Second)) {
		return Ticket{}, ErrExpired
	}
	if offer != "" {
		original, err := parse(offer, "", now, permit)
		if err != nil {
			return Ticket{}, err
		}
		if t.s.Room != original.s.Room || t.s.Until != original.s.Until ||
			t.s.Pin == original.s.Pin || t.s.Fingerprint == original.s.Fingerprint {
			return Ticket{}, ErrMismatch
		}
	}
	if t.s.Port < 1024 || !permit(t.address()) {
		return Ticket{}, ErrAddress
	}
	if t.s.Room == [16]byte{} || t.s.Pin == [32]byte{} || t.s.Entropy == [30]byte{} || t.s.Fingerprint == [32]byte{} {
		return Ticket{}, ErrCode
	}
	return t, nil
}
