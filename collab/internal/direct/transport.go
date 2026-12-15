package direct

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"io"
	"net"
	"net/netip"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/pion/ice/v4"
	"github.com/pion/logging"
	"github.com/pion/stun/v4"
	"github.com/pion/transport/v5"
	"github.com/pion/transport/v5/stdnet"
	"github.com/pion/webrtc/v4"
)

// One outbound route, one transient UDP socket. No wildcard interface, LAN
// discovery, router configuration, TURN server or account. An editor starts
// this work only after explicitly selecting the internet mode.
func Open(ctx context.Context) (*Endpoint, error) {
	ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip4", discoveryHost)
	if err != nil {
		return nil, ErrAddress
	}
	for _, ip := range ips {
		ip = ip.Unmap()
		if !publicIP(ip) {
			continue
		}
		target := netip.AddrPortFrom(ip, 3478)
		// A UDP dial chooses the route without writing any datagrams.
		d := net.Dialer{}
		route, err := d.DialContext(ctx, "udp4", target.String())
		if err != nil {
			continue
		}
		addr := route.LocalAddr().(*net.UDPAddr).AddrPort().Addr().Unmap()
		_ = route.Close()
		if !addr.Is4() || !(addr.IsPrivate() || carrier.Contains(addr)) {
			continue
		}
		return gather(ctx, addr, target, publicIP)
	}
	return nil, ErrAddress
}

var carrier = netip.MustParsePrefix("100.64.0.0/10")

// A binding indication preserves the temporary mapping while the human
// transfers an offer. Stop contacting STUN as soon as peer checks start.
type scopedNet struct {
	transport.Net
	local   netip.Addr
	server  netip.AddrPort
	waiting chan struct{}
	stop    sync.Once
}

func (n *scopedNet) done() { n.stop.Do(func() { close(n.waiting) }) }
func (n *scopedNet) ListenUDP(network string, local *net.UDPAddr) (transport.UDPConn, error) {
	if network != "udp4" || local == nil || local.Port != 0 || !local.IP.Equal(n.local.AsSlice()) {
		return nil, ErrAddress
	}
	conn, err := n.Net.ListenUDP(network, local)
	if err != nil {
		return nil, err
	}
	go func() {
		timer := time.NewTicker(15 * time.Second)
		defer timer.Stop()
		for {
			select {
			case <-n.waiting:
				return
			case <-timer.C:
				msg, err := stun.Build(stun.TransactionID, stun.NewType(stun.MethodBinding, stun.ClassIndication))
				if err != nil {
					return
				}
				if _, err = conn.WriteTo(msg.Raw, net.UDPAddrFromAddrPort(n.server)); err != nil {
					return
				}
			}
		}
	}()
	return conn, nil
}

type Endpoint struct {
	api       *webrtc.API
	net       *scopedNet
	ice       *webrtc.ICETransport
	dtls      *webrtc.DTLSTransport
	sctp      *webrtc.SCTPTransport
	allowed   atomic.Pointer[netip.Addr]
	local     signal
	permit    func(netip.Addr) bool
	closeOnce sync.Once
}

func credentials(s signal) webrtc.ICEParameters {
	enc := base64.RawStdEncoding
	return webrtc.ICEParameters{UsernameFragment: enc.EncodeToString(s.Entropy[:9]), Password: enc.EncodeToString(s.Entropy[9:])}
}

func gather(ctx context.Context, local netip.Addr, server netip.AddrPort, permit func(netip.Addr) bool) (*Endpoint, error) {
	if ctx.Err() != nil {
		return nil, ErrAddress
	}
	stack, err := stdnet.NewNet()
	if err != nil {
		return nil, ErrAddress
	}
	e := &Endpoint{permit: permit, net: &scopedNet{Net: stack, local: local, server: server, waiting: make(chan struct{})}}
	ok := false
	defer func() {
		if !ok {
			e.Close()
		}
	}()
	if _, err = rand.Read(e.local.Entropy[:]); err != nil {
		return nil, ErrAddress
	}
	params := credentials(e.local)
	var settings webrtc.SettingEngine
	settings.LoggerFactory = &logging.DefaultLoggerFactory{DefaultLogLevel: logging.LogLevelDisabled, Writer: io.Discard}
	settings.SetNet(e.net)
	settings.SetNetworkTypes([]webrtc.NetworkType{webrtc.NetworkTypeUDP4})
	settings.SetICEMulticastDNSMode(ice.MulticastDNSModeDisabled)
	settings.SetIncludeLoopbackCandidate(local.IsLoopback())
	settings.SetIPFilter(func(ip net.IP) bool { return ip.Equal(local.AsSlice()) })
	settings.SetInterfaceFilter(func(name string) bool {
		name = strings.ToLower(name)
		for _, prefix := range []string{"utun", "tailscale", "wireguard", "wg", "tun", "tap", "docker", "vmnet", "vbox"} {
			if strings.HasPrefix(name, prefix) {
				return false
			}
		}
		return true
	})
	settings.SetRemoteIPFilter(func(ip net.IP) bool {
		a := e.allowed.Load()
		return a != nil && ip.Equal(a.AsSlice())
	})
	settings.SetSTUNGatherTimeout(5 * time.Second)
	settings.SetICECredentials(params.UsernameFragment, params.Password)
	settings.SetICETimeouts(10*time.Second, 50*time.Second, 3*time.Second)
	// The partner may still be copying their reply. Cover the full window
	// at Pion's 200ms check interval, including the first immediate check.
	// The exchange also has an independent hard deadline.
	settings.SetICEMaxBindingRequests(uint16(ConnectLimit/(200*time.Millisecond)) + 1)
	settings.DetachDataChannels()
	settings.EnableDataChannelBlockWrite(true)
	settings.SetSCTPMaxReceiveBufferSize(1 << 20)
	settings.SetSCTPMaxMessageSize(blockSize)
	e.api = webrtc.NewAPI(webrtc.WithSettingEngine(settings), webrtc.WithMediaEngine(&webrtc.MediaEngine{}))
	g, err := e.api.NewICEGatherer(webrtc.ICEGatherOptions{
		ICEGatherPolicy: webrtc.ICETransportPolicyNoHost,
		ICEServers:      []webrtc.ICEServer{{URLs: []string{"stun:" + server.String()}}},
	})
	if err != nil {
		return nil, ErrAddress
	}
	e.ice = e.api.NewICETransport(g)
	completed := make(chan struct{}, 1)
	g.OnLocalCandidate(func(c *webrtc.ICECandidate) {
		if c == nil {
			select {
			case completed <- struct{}{}:
			default:
			}
		}
	})
	if g.Gather() != nil {
		return nil, ErrAddress
	}
	select {
	case <-ctx.Done():
		return nil, ErrAddress
	case <-completed:
	}
	candidates, err := g.GetLocalCandidates()
	if err != nil || len(candidates) != 1 {
		return nil, ErrAddress
	}
	c := candidates[0]
	addr, err := netip.ParseAddr(c.Address)
	if err != nil || c.Protocol != webrtc.ICEProtocolUDP || c.Typ != webrtc.ICECandidateTypeSrflx || c.Port < 1024 || !permit(addr) {
		return nil, ErrAddress
	}
	e.local.IP, e.local.Port = addr.As4(), c.Port
	e.dtls, err = e.api.NewDTLSTransport(e.ice, nil)
	if err != nil {
		return nil, ErrAddress
	}
	p, err := e.dtls.GetLocalParameters()
	if err != nil {
		return nil, ErrAddress
	}
	for _, fp := range p.Fingerprints {
		if strings.EqualFold(fp.Algorithm, "sha-256") {
			raw, err := hex.DecodeString(strings.ReplaceAll(fp.Value, ":", ""))
			if err == nil && len(raw) == 32 {
				e.local.Fingerprint = [32]byte(raw)
				ok = true
				return e, nil
			}
		}
	}
	return nil, ErrAddress
}

// Connect consumes a single ticket. No SDP or user-provided server is ever
// passed to the WebRTC stack. The calling room still requires its TLS 1.3
// identity handshake and both editors' explicit approval.
func (e *Endpoint) Connect(ctx context.Context, t Ticket) (net.Conn, error) {
	ip := t.address()
	if !t.Deadline().After(time.Now()) {
		return nil, ErrExpired
	}
	if !e.permit(ip) || t.s.Port < 1024 || !e.allowed.CompareAndSwap(nil, &ip) {
		return nil, ErrCode
	}
	e.net.done()
	role := webrtc.ICERoleControlled
	if t.isReply() {
		role = webrtc.ICERoleControlling
	}
	candidate := webrtc.ICECandidate{Foundation: "1", Component: 1, Priority: 1694498815,
		Protocol: webrtc.ICEProtocolUDP, Typ: webrtc.ICECandidateTypeSrflx, Address: ip.String(), Port: t.s.Port}
	if e.ice.SetRemoteCandidates([]webrtc.ICECandidate{candidate}) != nil || e.ice.StartContext(ctx, nil, credentials(t.s), &role) != nil {
		return nil, ErrConnect
	}
	fp := webrtc.DTLSFingerprint{Algorithm: "sha-256", Value: strings.ReplaceAll(fmt.Sprintf("% X", t.s.Fingerprint[:]), " ", ":")}
	if e.dtls.StartContext(ctx, webrtc.DTLSParameters{Role: webrtc.DTLSRoleAuto, Fingerprints: []webrtc.DTLSFingerprint{fp}}) != nil {
		return nil, ErrConnect
	}
	e.sctp = e.api.NewSCTPTransport(e.dtls)
	e.sctp.OnDataChannel(func(d *webrtc.DataChannel) { _ = d.Close() })
	if e.sctp.StartContext(ctx, webrtc.SCTPCapabilities{MaxMessageSize: blockSize}) != nil {
		return nil, ErrConnect
	}
	id := uint16(0)
	dc, err := e.api.NewDataChannel(e.sctp, &webrtc.DataChannelParameters{Label: "letter", ID: &id, Ordered: true, Negotiated: true})
	if err != nil {
		return nil, ErrConnect
	}
	channel, err := dc.DetachWithDeadline()
	if err != nil {
		return nil, ErrConnect
	}
	return &stream{channel: channel, dc: dc, owner: e, local: netip.AddrPortFrom(netip.AddrFrom4(e.local.IP), e.local.Port),
		remote: netip.AddrPortFrom(ip, t.s.Port)}, nil
}

func (e *Endpoint) Close() {
	e.closeOnce.Do(func() {
		e.net.done()
		if e.sctp != nil {
			_ = e.sctp.Stop()
		}
		if e.dtls != nil {
			_ = e.dtls.Stop()
		}
		if e.ice != nil {
			_ = e.ice.Stop()
		}
	})
}
