package direct

import (
	"io"
	"net"
	"net/netip"
	"time"

	"github.com/pion/datachannel"
	"github.com/pion/webrtc/v4"
)

// The existing TLS record reader asks for arbitrary byte counts. SCTP instead
// delivers one whole message per Read. A bounded staging buffer prevents both
// truncating a record and holding the entire draft while sending large frames.
const blockSize = 16 << 10

type stream struct {
	channel       datachannel.ReadWriteCloserDeadliner
	dc            *webrtc.DataChannel
	owner         *Endpoint
	local, remote netip.AddrPort
	block         [blockSize]byte
	rest          []byte
}

func (s *stream) LocalAddr() net.Addr  { return net.UDPAddrFromAddrPort(s.local) }
func (s *stream) RemoteAddr() net.Addr { return net.UDPAddrFromAddrPort(s.remote) }
func (s *stream) Close() error         { s.owner.Close(); return nil }
func (s *stream) Read(p []byte) (int, error) {
	if len(p) == 0 {
		return 0, nil
	}
	if len(s.rest) == 0 {
		n, text, err := s.channel.ReadDataChannel(s.block[:])
		if err != nil {
			return 0, err
		}
		if n <= 0 || text {
			return 0, ErrConnect
		}
		s.rest = s.block[:n]
	}
	n := copy(p, s.rest)
	s.rest = s.rest[n:]
	return n, nil
}
func (s *stream) Write(b []byte) (int, error) {
	total := 0
	for len(b) > 0 {
		chunk := b[:min(len(b), blockSize)]
		n, err := s.channel.Write(chunk)
		total += n
		if err != nil {
			return total, err
		}
		if n != len(chunk) {
			return total, io.ErrShortWrite
		}
		b = b[n:]
	}
	return total, nil
}
func (s *stream) SetReadDeadline(t time.Time) error  { return s.channel.SetReadDeadline(t) }
func (s *stream) SetWriteDeadline(t time.Time) error { return s.channel.SetWriteDeadline(t) }
func (s *stream) SetDeadline(t time.Time) error {
	if err := s.SetReadDeadline(t); err != nil {
		return err
	}
	return s.SetWriteDeadline(t)
}

// Only the last application end marker needs to drain before tearing down
// SCTP. Ordinary writes remain pipelined and use the peer's normal deadlines.
func (s *stream) Drain(until time.Time) {
	for s.dc.BufferedAmount() > 0 && time.Now().Before(until) {
		time.Sleep(4 * time.Millisecond)
	}
}
