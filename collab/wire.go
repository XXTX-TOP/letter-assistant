package main

import (
	"bytes"
	"compress/flate"
	"context"
	"crypto/tls"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net"
	"sync"
	"sync/atomic"
	"time"
)

const (
	maxPacket           = 5 << 20
	maxPlain            = 9 << 20
	maxPending          = 16
	maxPeople           = 12
	maxQueueBytes       = 12 << 20
	handshakeTimeout    = 7 * time.Second
	confirmationTimeout = 90 * time.Second
	keepAlive           = 8 * time.Second
	idleLimit           = 26 * time.Second
)

// This negotiates live draft semantics only. It does not version local files,
// archive manifests, device identities or the underlying transport.
const draftProtocol = 2

var errDraftProtocol = errors.New("协作文稿版本不兼容，请双方更新到相同版本后重新发起。已保留本机草稿。")
var errProtocol = errors.New("无法识别协作数据")
var errClosed = errors.New("连接已关闭")

type person struct {
	Applied *uint64 `json:"applied,omitempty"`
	ID      string  `json:"id"`
	Name    string  `json:"name"`
	Field   string  `json:"field,omitempty"`
	Host    bool    `json:"host,omitempty"`
}
type packet struct {
	Receipts bool            `json:"receipts,omitempty"`
	Schema   int             `json:"schema,omitempty"`
	Media    bool            `json:"media,omitempty"`
	Binary   []byte          `json:"-"`
	Type     string          `json:"type"`
	Room     string          `json:"room,omitempty"`
	Name     string          `json:"name,omitempty"`
	Token    string          `json:"token,omitempty"`
	Field    string          `json:"field,omitempty"`
	Rev      uint64          `json:"rev,omitempty"`
	Base     uint64          `json:"base,omitempty"`
	Hash     string          `json:"hash,omitempty"`
	Result   string          `json:"result,omitempty"`
	Time     int64           `json:"time,omitempty"`
	Actor    *person         `json:"actor,omitempty"`
	People   []person        `json:"people,omitempty"`
	Data     json.RawMessage `json:"data,omitempty"`
}

// Reuse the expensive deflate tables. Detach request buffers even on errors.
// DEFLATE streams remain independent across rooms and authenticated messages.
var encoders = sync.Pool{New: func() any {
	z, err := flate.NewWriter(io.Discard, flate.BestSpeed)
	if err != nil {
		panic(err)
	}
	return z
}}

func deflatePacket(buf *bytes.Buffer, raw []byte) error {
	z := encoders.Get().(*flate.Writer)
	z.Reset(buf)
	if _, err := z.Write(raw); err != nil {
		return err
	}
	if err := z.Close(); err != nil {
		return err
	}
	z.Reset(io.Discard)
	encoders.Put(z)
	return nil
}
func encode(msg packet) ([]byte, error) {
	if msg.Type == "chunk" {
		return encodePiece(msg)
	}
	raw, err := json.Marshal(msg)
	if err != nil || len(raw) > maxPlain {
		return nil, errProtocol
	}
	flags := byte(0)
	body := raw
	if len(raw) >= 2048 {
		var buf bytes.Buffer
		if err = deflatePacket(&buf, raw); err != nil {
			return nil, err
		}
		if buf.Len()+48 < len(raw) {
			flags = 1
			body = buf.Bytes()
		}
	}
	if len(body) > maxPacket {
		return nil, errProtocol
	}
	out := make([]byte, len(body)+5)
	out[0] = flags
	binary.BigEndian.PutUint32(out[1:], uint32(len(body)))
	copy(out[5:], body)
	return out, nil
}
func receive(r io.Reader, paired bool) (packet, int, error) {
	return readPacket(r, func() bool { return paired })
}
func readPacket(r io.Reader, paired func() bool) (packet, int, error) {
	var head [5]byte
	if _, err := io.ReadFull(r, head[:]); err != nil {
		return packet{}, 0, err
	}
	n := binary.BigEndian.Uint32(head[1:])
	if n < 2 || n > maxPacket || head[0] > 2 || head[0] == 2 && (n <= pieceHeader || n > pieceHeader+pieceSize) || (!paired() && (n > 1024 || head[0] != 0)) {
		return packet{}, 0, errProtocol
	}
	raw := make([]byte, n)
	if _, err := io.ReadFull(r, raw); err != nil {
		return packet{}, 0, err
	}
	if head[0] == 2 {
		return decodePiece(raw)
	}
	if head[0] == 1 {
		src := bytes.NewReader(raw)
		z := flate.NewReader(src)
		var err error
		raw, err = io.ReadAll(io.LimitReader(z, maxPlain+1))
		z.Close()
		if err != nil || len(raw) > maxPlain || src.Len() != 0 {
			return packet{}, 0, errProtocol
		}
	}
	var m packet
	if err := json.Unmarshal(raw, &m); err != nil || m.Type == "" || m.Type == "chunk" {
		return packet{}, 0, errProtocol
	}
	return m, int(n) + len(head), nil
}

// Each socket owns one writer and one reader. A bounded queue isolates
// slow participants. Receivers use a revision hash to resume after a drop.
type link struct {
	release                     func()
	receipts                    bool
	applied                     uint64 // last verified (host) or sent (guest), scoped to this connection
	requested                   string
	offset                      uint64
	session                     string
	id                          string
	peer                        person
	pin                         string
	code                        string
	born                        time.Time
	conn                        *tls.Conn
	ready, received, resuming   bool
	approveLocal, approveRemote bool // session actor only
	active                      atomic.Bool
	bytesIn, bytesOut           atomic.Uint64
	backlog                     atomic.Int64
	outgoing                    chan []byte
	done                        chan struct{}
	once                        sync.Once
}

func (c *link) close() {
	c.once.Do(func() {
		close(c.done)
		if c.release != nil {
			c.release()
		}
		c.conn.NetConn().Close()
	})
}
func (c *link) send(msg packet) error {
	if !c.active.Load() && msg.Type != "confirm" && msg.Type != "ping" && msg.Type != "refuse" {
		return errProtocol
	}
	b, err := encode(msg)
	if err != nil {
		return err
	}
	return c.enqueue(b)
}
func (c *link) enqueue(b []byte) error {
	if c.backlog.Add(int64(len(b))) > maxQueueBytes {
		c.close()
		return errClosed
	}
	select {
	case <-c.done:
		return errClosed
	default:
	}
	select {
	case c.outgoing <- b:
		return nil
	default:
		c.close()
		return errClosed
	}
}
func (c *link) end() {
	if !c.active.Load() {
		c.close()
		return
	}
	// Finish on the existing writer. Pending edits must precede the end marker.
	select {
	case c.outgoing <- nil:
	default:
		c.close()
	}
}
func (c *link) writeLoop() {
	defer c.close()
	ticker := time.NewTicker(keepAlive)
	defer ticker.Stop()
	heartbeat, _ := encode(packet{Type: "ping"})
	for {
		var frame []byte
		select {
		case <-c.done:
			return
		case frame = <-c.outgoing:
			if frame == nil {
				b, _ := encode(packet{Type: "end"})
				until := time.Now().Add(240 * time.Millisecond)
				_ = c.conn.SetWriteDeadline(until)
				if _, err := c.conn.Write(b); err == nil {
					if stream, ok := c.conn.NetConn().(interface{ Drain(time.Time) }); ok {
						stream.Drain(until)
					}
				}
				return
			}
			c.backlog.Add(-int64(len(frame)))
		case <-ticker.C:
			frame = heartbeat
		}
		_ = c.conn.SetWriteDeadline(time.Now().Add(handshakeTimeout))
		n, err := c.conn.Write(frame)
		if err != nil || n != len(frame) {
			return
		}
		c.bytesOut.Add(uint64(n))
	}
}

type incoming struct {
	link      *link
	msg       packet
	err       error
	challenge chan struct{}
}

func (c *link) readLoop(ctx context.Context, receiver chan<- incoming) {
	defer c.close()
	// Pairing is processed by the session actor. Wait for its decision after
	// a confirm so that an immediately following snapshot uses the proper limit.
	since := time.Now()
	count := 0
	volume := 0
	for {
		_ = c.conn.SetReadDeadline(time.Now().Add(idleLimit))
		msg, n, err := readPacket(c.conn, c.active.Load)
		c.bytesIn.Add(uint64(n))
		if time.Since(since) > time.Second {
			since = time.Now()
			count = 0
			volume = 0
		}
		if msg.Type != "chunk" {
			volume += n
		}
		count++
		if count > 256 || volume > 16<<20 {
			err = errProtocol
		}
		if err == nil && msg.Type == "ping" {
			continue
		}
		item := incoming{link: c, msg: msg, err: err}
		if msg.Type == "confirm" {
			item.challenge = make(chan struct{})
		}
		select {
		case receiver <- item:
		case <-ctx.Done():
			return
		}
		if err != nil {
			return
		}
		if item.challenge != nil {
			select {
			case <-item.challenge:
			case <-ctx.Done():
				return
			case <-c.done:
				return
			}
		}
	}
}

func checkHello(peer packet, room string) error {
	if peer.Type != "hello" || peer.Room != room || label(peer.Name, 24) != peer.Name || peer.Name == "" || len(peer.Data) != 0 {
		return errProtocol
	}
	if peer.Schema != draftProtocol {
		return errDraftProtocol
	}
	return nil
}

func establish(ctx context.Context, raw net.Conn, device *identity, room, pin, name string, host bool) (*link, error) {
	config := device.config(room, pin, host)
	var secure *tls.Conn
	if host {
		secure = tls.Server(raw, config)
	} else {
		secure = tls.Client(raw, config)
	}
	_ = secure.SetDeadline(time.Now().Add(handshakeTimeout))
	if err := secure.HandshakeContext(ctx); err != nil {
		return nil, err
	}
	state := secure.ConnectionState()
	peerID, e := fingerprint(state)
	if e != nil {
		return nil, e
	}
	check, e := confirmation(state, room)
	if e != nil {
		return nil, e
	}
	hello, _ := encode(packet{Type: "hello", Room: room, Name: name, Schema: draftProtocol})
	// A deterministic order also permits tests with unbuffered transports.
	if !host {
		if _, e = secure.Write(hello); e != nil {
			return nil, e
		}
	}
	peer, _, e := receive(secure, false)
	if e != nil {
		return nil, errProtocol
	}
	if err := checkHello(peer, room); err != nil {
		return nil, err
	}
	if host {
		if _, e = secure.Write(hello); e != nil {
			return nil, e
		}
	}
	_ = secure.SetDeadline(time.Time{})
	return &link{session: room, id: randomHex(16), peer: person{ID: peerID, Name: peer.Name, Host: !host}, pin: pin, code: check,
		conn: secure, born: time.Now(), outgoing: make(chan []byte, 96), done: make(chan struct{})}, nil
}
