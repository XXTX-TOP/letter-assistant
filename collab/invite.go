package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"net"
	"net/netip"
	"slices"
	"strings"
	"time"
)

// A pasted hint contains no credential, device name, document title or draft.
// It is an alternate delivery of the room-scoped certificate pin. The checksum
// catches copying errors; TLS and the two confirmations authenticate the link.
const invitePrefix = "LA2-"
const inviteHeader = 1 + 16 + 32
const endpointSize = 4 + 2
const checkSize = 4
const maxEndpoints = 8
const maxInvite = 144

type directHint struct {
	room, pin string
	overlay   bool
	addresses []netip.AddrPort
}

var errInvite = errors.New("邀请不完整或格式不对，请重新复制发起人提供的整段邀请。")
var errScope = errors.New("没有匹配的局域网连接。请连接相同网段，或双方另选「跨网直连（内置）」。")

func (s *session) shareCode() string {
	if s.internet || !s.me.Host || s.noNetwork || s.device == nil {
		return ""
	}
	var addresses []netip.AddrPort
	for n, binding := range s.networks {
		if binding.port >= 1024 && !binding.failed.Load() && (n.subnet == tailnet4) == s.overlay {
			addresses = append(addresses, netip.AddrPortFrom(n.host, binding.port))
		}
	}
	if len(addresses) == 0 || len(addresses) > maxEndpoints {
		return ""
	}
	slices.SortFunc(addresses, netip.AddrPort.Compare)
	body := make([]byte, inviteHeader, inviteHeader+endpointSize*len(addresses)+checkSize)
	if s.overlay {
		body[0] = 1
	}
	room, _ := hex.DecodeString(s.room)
	pin, _ := hex.DecodeString(tag(s.room, s.device.id))
	copy(body[1:17], room)
	copy(body[17:49], pin)
	for _, endpoint := range addresses {
		body = append(body, endpoint.Addr().AsSlice()...)
		body = binary.BigEndian.AppendUint16(body, endpoint.Port())
	}
	sum := sha256.Sum256(body)
	return invitePrefix + base64.RawURLEncoding.EncodeToString(append(body, sum[:checkSize]...))
}

func readCode(code, ownID string, overlay bool) (*directHint, error) {
	if len(code) > maxInvite || !strings.HasPrefix(code, invitePrefix) || strings.ContainsAny(code, "\r\n") {
		return nil, errInvite
	}
	raw, err := base64.RawURLEncoding.Strict().DecodeString(code[len(invitePrefix):])
	length := len(raw) - checkSize
	n := length - inviteHeader
	if err != nil || n < endpointSize || n > maxEndpoints*endpointSize || n%endpointSize != 0 {
		return nil, errInvite
	}
	sum := sha256.Sum256(raw[:length])
	if !bytes.Equal(sum[:checkSize], raw[length:]) || raw[0] > 1 {
		return nil, errInvite
	}
	h := &directHint{room: hex.EncodeToString(raw[1:17]), pin: hex.EncodeToString(raw[17:49]), overlay: raw[0] == 1}
	if h.overlay != overlay {
		if h.overlay {
			return nil, errors.New("这是跨网邀请。请退出查找，选择「已有 Tailscale」后再加入。")
		}
		return nil, errors.New("这是局域网邀请。请退出查找，选择「局域网」后再加入。")
	}
	if tag(h.room, ownID) == h.pin {
		return nil, errors.New("不能加入自己发起的协作。")
	}
	for at := inviteHeader; at < length; at += endpointSize {
		ip := netip.AddrFrom4([4]byte(raw[at : at+4]))
		port := binary.BigEndian.Uint16(raw[at+4:])
		if port < 1024 || h.overlay && (!tailAddress(ip) || port != tailnetPort) ||
			!h.overlay && !ip.IsPrivate() && !ip.IsLinkLocalUnicast() {
			return nil, errInvite
		}
		ap := netip.AddrPortFrom(ip, port)
		if slices.Contains(h.addresses, ap) {
			return nil, errInvite
		}
		h.addresses = append(h.addresses, ap)
	}
	return h, nil
}

// Re-evaluate the current local interface at every attempt, including resume
// after a DHCP change. Never resolve names, probe ranges, or cross modes.
func (s *session) routes(h *directHint) []invitation {
	if h == nil || h.overlay != s.overlay || s.noNetwork {
		return nil
	}
	var result []invitation
	for _, ap := range h.addresses {
		var best network
		self := false
		for n, b := range s.networks {
			if n.host == ap.Addr() {
				self = true
				break
			}
			if b.failed.Load() || (n.subnet == tailnet4) != s.overlay || !n.eligible(ap.Addr()) {
				continue
			}
			if !best.host.IsValid() || n.subnet.Bits() > best.subnet.Bits() ||
				n.subnet.Bits() == best.subnet.Bits() && n.host.Less(best.host) {
				best = n
			}
		}
		if !self && best.host.IsValid() {
			result = append(result, invitation{h.room, h.pin, ap, best.host, time.Now()})
		}
	}
	return result
}

// Retain only in memory and only for the authenticated room. The same
// address may remain reachable even after multicast discovery disappears.
func (s *session) rememberRoute(p *link) {
	if s.me.Host || p.conn == nil || s.lookingFor != p.session+"."+p.pin {
		return
	}
	a, ok := p.conn.RemoteAddr().(*net.TCPAddr)
	if !ok {
		return
	}
	ap := a.AddrPort()
	ap = netip.AddrPortFrom(ap.Addr().Unmap(), ap.Port())
	h := &directHint{room: p.session, pin: p.pin, overlay: s.overlay, addresses: []netip.AddrPort{ap}}
	if len(s.routes(h)) == 0 {
		return
	}
	if old := s.destination; old != nil && old.room == h.room && old.pin == h.pin && old.overlay == h.overlay {
		for _, alt := range old.addresses {
			if alt != ap && len(h.addresses) < maxEndpoints {
				h.addresses = append(h.addresses, alt)
			}
		}
	}
	s.destination = h
}

func (s *session) reconnect() {
	options := s.routes(s.destination)
	if hint, ok := s.invitations[s.lookingFor]; ok && !s.overlay && !s.noNetwork && time.Since(hint.last) <= expiration {
		// A fresh announcement may reflect a DHCP change. Keep the confirmed
		// destination as a fallback when the new route is temporarily stale.
		options = slices.DeleteFunc(options, func(i invitation) bool { return i.addr == hint.addr })
		options = append([]invitation{hint}, options...)
	}
	s.dial(options...)
}

func (s *session) directJoin(code string) error {
	if s.internet {
		return errProtocol
	}
	if strings.HasPrefix(strings.TrimSpace(code), "LA3-") || strings.HasPrefix(strings.TrimSpace(code), "LR3-") {
		return errors.New("这是内置直连的连接码。请双方选择「跨网直连（内置）」再连接。")
	}
	resuming := s.mode == "guest" && s.confirmed != nil && s.lookingFor != ""
	if s.mode != "browse" && !resuming || s.dialing || len(s.links) > 0 {
		return errors.New("已有连接在处理，请先完成核对或退出协作。")
	}
	h, err := readCode(strings.TrimSpace(code), s.device.id, s.overlay)
	if err != nil {
		return err
	}
	key := h.room + "." + h.pin
	if resuming && key != s.lookingFor {
		return errors.New("邀请与当前文稿不匹配。已保留本机修改，请核对原房间。")
	}
	routes := s.routes(h)
	if len(routes) == 0 {
		if s.overlay {
			return errors.New("未找到匹配的 Tailscale 连接，请确认双方已连入获准网络后刷新。")
		}
		return errScope
	}
	s.destination = h
	s.retryDelay = 0
	s.room = h.room
	s.lookingFor = key
	s.mode = "guest"
	s.dial(routes...)
	s.status()
	return nil
}
