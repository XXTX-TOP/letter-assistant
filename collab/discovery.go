package main

import (
	"context"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"net"
	"net/netip"
	"strconv"
	"strings"
	"time"
)

// The only discovery endpoint is this application-specific, link-local
// advertisement. Never probe other addresses or include a name, title,
// filename, user identifier, thumbnail or document content in a beacon.
const groupIP = "239.255.78.67"
const groupPort = 41763
const beaconSize = 4 + 16 + 32 + 2
const expiration = 8 * time.Second
const announceEvery = 2 * time.Second

type network struct {
	number int
	host   netip.Addr
	subnet netip.Prefix
}
type invitation struct {
	room  string
	pin   string
	addr  netip.AddrPort
	local netip.Addr
	last  time.Time
}

func primaryNetworks() []network {
	interfaces, err := net.Interfaces()
	if err != nil {
		return nil
	}
	var result []network
	for _, iface := range interfaces {
		if iface.Flags&(net.FlagLoopback|net.FlagPointToPoint) != 0 || iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagMulticast == 0 {
			continue
		}
		name := strings.ToLower(iface.Name)
		skip := false
		for _, prefix := range []string{"awdl", "utun", "p2p", "llw", "tailscale", "wireguard", "wg", "docker", "vbox", "virtualbox", "vmnet", "vethernet", "zerotier", "tun", "tap"} {
			if strings.HasPrefix(name, prefix) {
				skip = true
				break
			}
		}
		if skip {
			continue
		}
		addrs, e := iface.Addrs()
		if e != nil {
			continue
		}
		for _, addr := range addrs {
			block, e := netip.ParsePrefix(addr.String())
			if e != nil || block.Bits() == 0 {
				continue
			}
			local := block.Addr()
			if !local.Is4() || (!local.IsPrivate() && !local.IsLinkLocalUnicast()) {
				continue
			}
			result = append(result, network{iface.Index, local, block.Masked()})
			break
		}
		if len(result) >= 8 {
			break
		}
	}
	return result
}
func (n network) eligible(remote netip.Addr) bool {
	return remote.Is4() && remote != n.host && n.subnet.Contains(remote) &&
		(remote.IsPrivate() || remote.IsLinkLocalUnicast()) && remote.IsLoopback() == n.host.IsLoopback()
}
func (n network) ip() net.IP { return net.IP(n.host.AsSlice()) }
func encodeBeacon(room, deviceID string, port int) []byte {
	msg := make([]byte, beaconSize)
	copy(msg, "LAD1")
	session, _ := hex.DecodeString(room)
	copy(msg[4:20], session)
	key, _ := hex.DecodeString(tag(room, deviceID))
	copy(msg[20:52], key)
	binary.BigEndian.PutUint16(msg[52:], uint16(port))
	return msg
}
func readBeacon(data []byte, source netip.Addr, n network, ownID string) (invitation, bool) {
	if len(data) != beaconSize || string(data[:4]) != "LAD1" || !n.eligible(source) {
		return invitation{}, false
	}
	room, pin := hex.EncodeToString(data[4:20]), hex.EncodeToString(data[20:52])
	port := binary.BigEndian.Uint16(data[52:])
	if port < 1024 || tag(room, ownID) == pin {
		return invitation{}, false
	}
	return invitation{room, pin, netip.AddrPortFrom(source, port), n.host, time.Now()}, true
}

type stopper interface{ Close() error }

var group = &net.UDPAddr{IP: net.ParseIP(groupIP), Port: groupPort}

// Only the owning interface is invalidated. A normal interface change cancels
// its context before closing sockets and must not invalidate the replacement.
func discoveryStopped(ctx context.Context, onFailure []func()) {
	if ctx.Err() == nil && len(onFailure) != 0 && onFailure[0] != nil {
		onFailure[0]()
	}
}

func listenForRooms(ctx context.Context, n network, id string, found chan<- invitation, onFailure ...func()) (stopper, error) {
	iface, err := net.InterfaceByIndex(n.number)
	if err != nil {
		return nil, err
	}
	socket, err := net.ListenMulticastUDP("udp4", iface, group)
	if err != nil {
		return nil, err
	}
	go func() {
		defer discoveryStopped(ctx, onFailure)
		buf := make([]byte, beaconSize+1)
		seen := map[string]time.Time{}
		for {
			length, address, e := socket.ReadFromUDPAddrPort(buf)
			if e != nil {
				return
			}
			hint, ok := readBeacon(buf[:length], address.Addr().Unmap(), n, id)
			if !ok {
				continue
			}
			key := hint.room + hint.pin
			if last, got := seen[key]; got && hint.last.Sub(last) < time.Second {
				continue
			}
			if len(seen) >= 128 {
				for k, at := range seen {
					if hint.last.Sub(at) > expiration {
						delete(seen, k)
					}
				}
				if len(seen) >= 128 {
					continue
				}
			}
			seen[key] = hint.last
			select {
			case found <- hint:
			case <-ctx.Done():
				return
			default:
			}
		}
	}()
	return socket, nil
}
func advertise(ctx context.Context, n network, room, device string, port int, onFailure ...func()) (stopper, error) {
	if !n.host.Is4() || port < 1024 || port > 65535 {
		return nil, errors.New("无效的局域网地址")
	}
	socket, err := net.ListenUDP("udp4", &net.UDPAddr{IP: n.ip()})
	if err != nil {
		return nil, err
	}
	msg := encodeBeacon(room, device, port)
	if _, err = socket.WriteToUDP(msg, group); err != nil {
		socket.Close()
		return nil, err
	}
	go func() {
		defer discoveryStopped(ctx, onFailure)
		timer := time.NewTicker(announceEvery)
		defer timer.Stop()
		failures := 0
		for {
			select {
			case <-ctx.Done():
				return
			case <-timer.C:
			}
			if _, err := socket.WriteToUDP(msg, group); err != nil {
				// Keep the healthy socket across a short Wi-Fi interruption.
				failures++
				if failures >= 3 {
					return
				}
			} else {
				failures = 0
			}
		}
	}()
	return socket, nil
}
func visibleCode(room string) string {
	if !validHex(room, 32) {
		return ""
	}
	return strings.ToUpper(room[:4] + "-" + room[4:8])
}
func invitationKey(i invitation) string { return i.room + "." + i.pin }
func tcpAddress(ip netip.Addr, port int) string {
	return net.JoinHostPort(ip.String(), strconv.Itoa(port))
}
