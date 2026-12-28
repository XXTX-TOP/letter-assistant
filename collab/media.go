package main

import (
	"bytes"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf16"
)

// The document contains only immutable, room-local references. Never read a
// filesystem path or fetch an arbitrary URI on behalf of another participant.
// A 192 KiB piece maps to an integral number of unpadded base64 groups at
// the UI boundary. The TLS socket carries only the binary payload.
const pieceSize = 192 << 10
const pieceHeader = 32 + 4
const maxPhoto = 20 << 20

type asset struct {
	SHA  string `json:"sha"`
	Size int    `json:"size"`
	Kind string `json:"type"`
	W    int    `json:"w"`
	H    int    `json:"h"`
}

type manifest struct {
	layout string
	order  []string
	files  map[string]asset
}

// Photo support for a letter does not imply support for the new dispatch
// slots. A native client may implement dispatch pictures independently.
func (d *document) dispatchImages() bool { return d.kind == dispatchKind && d.attach.layout != "" }
func (s *session) canReadImages(d *document) bool {
	if d.dispatchImages() {
		return s.dispatch && s.dispatchPhotos
	}
	return d.attach.layout == "" || s.media
}

func validPhotoID(id string) bool {
	if len(id) == 0 || len(id) > 64 {
		return false
	}
	for _, c := range id {
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c == '_' || c == '-') {
			return false
		}
	}
	return true
}
func validCaption(text string) bool {
	n := 0
	for _, c := range text {
		n += utf16.RuneLen(c)
		if n > 240 || unicode.IsControl(c) || c == 0x2028 || c == 0x2029 || c == 0xfffe || c == 0xffff {
			return false
		}
	}
	return true
}

// Preserve occurrence order including empty points. Two equal pictures are
// charged twice to the draft budget but only once to network and storage.
func inspectAttachments(data map[string]any) (manifest, error) {
	var result manifest
	blocks, hasBlocks := data["blocks"]
	sheet, _ := data["sheet"].(map[string]any)
	photos, hasPhotos := sheet["photos"]
	if !hasBlocks && !hasPhotos {
		return result, nil
	}
	letter := data["version"] != nil
	dispatch := data["kind"] == dispatchKind && data["format"] == "project-document/v1"
	if hasBlocks && !letter && !dispatch || hasPhotos && (letter || dispatch) {
		return result, errAttachment
	}
	limit := 75 << 20
	if dispatch {
		limit = 10 << 20
	}
	var layout strings.Builder
	number := func(x any) int {
		v, ok := x.(json.Number)
		if !ok {
			return -1
		}
		i, e := strconv.Atoi(string(v))
		if e != nil {
			return -1
		}
		return i
	}
	add := func(kind string, v any, count int) error {
		pics, ok := v.([]any)
		if !ok || len(pics) > count {
			return errAttachment
		}
		layout.WriteString(kind)
		layout.WriteByte(0)
		for _, raw := range pics {
			fields, ok := raw.(map[string]any)
			if !ok || len(fields) != 5 {
				return errAttachment
			}
			a := asset{Size: number(fields["size"]), W: number(fields["w"]), H: number(fields["h"])}
			a.SHA, _ = fields["sha"].(string)
			a.Kind, _ = fields["type"].(string)
			if !validHex(a.SHA, 64) || a.Size < 1 || a.Size > maxPhoto || a.W < 1 || a.H < 1 || a.W > 30000 || a.H > 30000 || a.W*a.H > 45000000 || a.Kind != "jpeg" && a.Kind != "png" {
				return errAttachment
			}
			if dispatch && (a.Size > 8<<20 || a.W > 12000 || a.H > 12000 || a.W*a.H > 24000000) {
				return errAttachment
			}
			// The layout fingerprint binds both the digest and its declared metadata.
			for _, v := range []string{a.SHA, a.Kind, strconv.Itoa(a.Size), strconv.Itoa(a.W), strconv.Itoa(a.H)} {
				layout.WriteString(v)
				layout.WriteByte(0)
			}
			limit -= a.Size
			if limit < 0 {
				return errAttachment
			}
			if result.files == nil {
				result.files = make(map[string]asset)
			}
			if prev, exists := result.files[a.SHA]; exists {
				if prev != a {
					return errAttachment
				}
			} else {
				result.order = append(result.order, a.SHA)
				result.files[a.SHA] = a
			}
		}
		layout.WriteByte(1)
		return nil
	}
	if hasBlocks {
		group, ok := blocks.([]any)
		if !ok || len(group) > 80 || dispatch && (len(group) == 0 || len(group) > 12) {
			return result, errAttachment
		}
		ids := make(map[string]bool)
		for _, item := range group {
			fields, ok := item.(map[string]any)
			if dispatch {
				id, _ := fields["id"].(string)
				caption, text := fields["caption"].(string)
				pics, _ := fields["pics"].([]any)
				if !ok || len(fields) != 4 || fields["kind"] != "photo" || !validPhotoID(id) || ids[id] || !text || !validCaption(caption) || len(pics) != 1 {
					return result, errAttachment
				}
				ids[id] = true
				// IDs are in the immutable layout. Captions remain separately editable.
				if e := add("dispatch:"+id, pics, 1); e != nil {
					return result, e
				}
				continue
			}
			if !ok || len(fields) != 8 {
				return result, errAttachment
			}
			kind, _ := fields["kind"].(string)
			if kind != "point" && kind != "photo" {
				return result, errAttachment
			}
			for _, field := range []string{"caption", "place", "problem", "advice", "trade", "drawing"} {
				v, ok := fields[field].(string)
				// The editor shows a caption for photos and the five point
				// fields for issues. Never relay invisible text from an old draft.
				hidden := kind == "photo" && field != "caption" || kind == "point" && field == "caption"
				if !ok || len(v) > 20000 || hidden && v != "" {
					return result, errAttachment
				}
			}
			if e := add(kind, fields["pics"], 2); e != nil {
				return result, e
			}
		}
	}
	if hasPhotos {
		limit = 70 << 20
		if e := add("sheet", photos, 12); e != nil {
			return result, e
		}
		if len(result.order) == 0 {
			return result, nil
		}
	}
	if layout.Len() > 0 {
		result.layout = digest([]byte(layout.String()))
	}
	return result, nil
}

// Only an EXIF orientation of 5..8 exchanges the displayed axes.
// Exif offsets are relative to the TIFF header, never the JPEG itself.
func dispatchAxes(data []byte) (bool, error) {
	var rotate, found bool
	if len(data) < 16 || !bytes.HasPrefix(data, []byte{0xff, 0xd8}) || !bytes.HasSuffix(data, []byte{0xff, 0xd9}) {
		return false, errAttachment
	}
	for pos := 2; pos+4 <= len(data); {
		if data[pos] != 0xff {
			return false, errAttachment
		}
		for pos < len(data) && data[pos] == 0xff {
			pos++
		}
		if pos+3 > len(data) {
			return false, errAttachment
		}
		tag := data[pos]
		pos++
		length := int(binary.BigEndian.Uint16(data[pos:]))
		if length < 2 || length > len(data)-pos-2 {
			return false, errAttachment
		}
		part := data[pos+2 : pos+length]
		pos += length
		if tag == 0xda {
			return rotate, nil
		}
		if tag != 0xe1 || len(part) < 14 || !bytes.HasPrefix(part, []byte("Exif\x00\x00")) {
			continue
		}
		t := part[6:]
		var order binary.ByteOrder
		switch string(t[:2]) {
		case "II":
			order = binary.LittleEndian
		case "MM":
			order = binary.BigEndian
		default:
			return false, errAttachment
		}
		start := order.Uint32(t[4:])
		if order.Uint16(t[2:]) != 42 || start < 8 || start > uint32(len(t)-2) {
			return false, errAttachment
		}
		entries := int(order.Uint16(t[start:]))
		records := t[start+2:]
		if entries > len(records)/12 {
			return false, errAttachment
		}
		for i := 0; i < entries; i++ {
			entry := records[i*12:]
			if order.Uint16(entry) != 274 {
				continue
			}
			value := order.Uint16(entry[8:])
			if found || order.Uint16(entry[2:]) != 3 || order.Uint32(entry[4:]) != 1 || value < 1 || value > 8 {
				return false, errAttachment
			}
			found = true
			rotate = value >= 5
		}
	}
	return false, errAttachment
}

// Decode only once, during host seeding. DecodeConfig alone accepts a
// truncated image. Bound the raw dimensions before allocating pixel buffers.
func verifyOriginal(data []byte, a asset, dispatch bool) error {
	cfg, kind, e := image.DecodeConfig(bytes.NewReader(data))
	if e != nil || kind != a.Kind {
		return errAttachment
	}
	w, h := cfg.Width, cfg.Height
	if !dispatch {
		if w == a.W && h == a.H || w == a.H && h == a.W {
			return nil
		}
		return errAttachment
	}
	if w <= 0 || h <= 0 || w > 12000 || h > 12000 || w*h > 24000000 {
		return errAttachment
	}
	switch kind {
	case "jpeg":
		rotate, err := dispatchAxes(data)
		if err != nil {
			return err
		}
		if rotate {
			w, h = h, w
		}
	case "png":
		if !bytes.HasSuffix(data, []byte("\x00\x00\x00\x00IEND\xae\x42\x60\x82")) {
			return errAttachment
		}
		for off := 8; off+12 <= len(data); {
			n := binary.BigEndian.Uint32(data[off:])
			if n > uint32(len(data)-off-12) || string(data[off+4:off+8]) == "acTL" {
				return errAttachment
			}
			off += 12 + int(n)
		}
	default:
		return errAttachment
	}
	if w != a.W || h != a.H {
		return errAttachment
	}
	reader := bytes.NewReader(data)
	decoded, actual, err := image.Decode(reader)
	if err != nil || actual != kind || decoded.Bounds().Dx() != cfg.Width || decoded.Bounds().Dy() != cfg.Height || kind == "png" && reader.Len() != 0 {
		return errAttachment
	}
	return nil
}

func (s *session) seed(lines <-chan command) error {
	if !s.me.Host || s.working == nil || len(s.working.attach.order) == 0 {
		return nil
	}
	timer := time.NewTimer(2 * time.Minute)
	defer timer.Stop()
	files := make(map[string][]byte)
	for _, id := range s.working.attach.order {
		a := s.working.attach.files[id]
		data := make([]byte, a.Size)
		for offset := 0; offset < a.Size; {
			select {
			case <-timer.C:
				return errAttachment
			case <-s.ctx.Done():
				return errClosed
			case c, ok := <-lines:
				if !ok || c.Cmd == "stop" {
					return errClosed
				}
				if c.Cmd != "attach" || c.Key != id || c.Offset != uint64(offset) || len(c.Body) != min(pieceSize, a.Size-offset) {
					return errAttachment
				}
				offset += copy(data[offset:], c.Body)
			}
		}
		if digest(data) != id {
			return errAttachment
		}
		if verifyOriginal(data, a, s.working.dispatchImages()) != nil {
			return errAttachment
		}
		files[id] = data
	}
	// Publish only when every declared image has arrived and was verified.
	s.assets = files
	return nil
}

func encodePiece(m packet) ([]byte, error) {
	if len(m.Binary) == 0 || len(m.Binary) > pieceSize || !validHex(m.Hash, 64) || m.Base >= maxPhoto || m.Base%pieceSize != 0 {
		return nil, errProtocol
	}
	n := pieceHeader + len(m.Binary)
	frame := make([]byte, 5+n)
	frame[0] = 2
	binary.BigEndian.PutUint32(frame[1:], uint32(n))
	if _, e := hex.Decode(frame[5:37], []byte(m.Hash)); e != nil {
		return nil, errProtocol
	}
	binary.BigEndian.PutUint32(frame[37:], uint32(m.Base))
	copy(frame[41:], m.Binary)
	return frame, nil
}
func decodePiece(raw []byte) (packet, int, error) {
	if len(raw) <= pieceHeader || len(raw) > pieceHeader+pieceSize {
		return packet{}, 0, errProtocol
	}
	offset := uint64(binary.BigEndian.Uint32(raw[32:]))
	if offset >= maxPhoto || offset%pieceSize != 0 {
		return packet{}, 0, errProtocol
	}
	return packet{Type: "chunk", Hash: hex.EncodeToString(raw[:32]), Base: offset, Binary: raw[pieceHeader:]}, len(raw) + 5, nil
}

func (s *session) offerPiece(p *link, m packet) error {
	b := s.assets[m.Hash]
	if len(b) == 0 || m.Base >= uint64(len(b)) || m.Base%pieceSize != 0 {
		return errProtocol
	}
	i := int(m.Base)
	return p.send(packet{Type: "chunk", Hash: m.Hash, Base: m.Base, Binary: b[i:min(i+pieceSize, len(b))]})
}
func (s *session) fetch(c command) error {
	if s.me.Host || s.confirmed == nil || !s.canReadImages(s.confirmed) {
		return errProtocol
	}
	a, ok := s.confirmed.attach.files[c.Key]
	if !ok || c.Offset >= uint64(a.Size) || c.Offset%pieceSize != 0 {
		return errProtocol
	}
	p := s.activeHost()
	if p == nil {
		s.status()
		return nil
	}
	// No read-ahead into the native view. One outstanding piece per link.
	if p.requested != "" {
		if p.requested == c.Key && p.offset == c.Offset {
			return nil
		}
		return errProtocol
	}
	p.requested = c.Key
	p.offset = c.Offset
	if e := p.send(packet{Type: "want", Hash: c.Key, Base: c.Offset}); e != nil {
		s.drop(p, false)
	}
	return nil
}
func (s *session) takePiece(p *link, m packet) error {
	if !p.ready || p.requested == "" || m.Hash != p.requested || m.Base != p.offset || s.confirmed == nil {
		return errProtocol
	}
	a, ok := s.confirmed.attach.files[m.Hash]
	if !ok || m.Base >= uint64(a.Size) || len(m.Binary) != min(pieceSize, a.Size-int(m.Base)) {
		return errProtocol
	}
	p.requested = ""
	s.emit(event{"event": "chunk", "key": m.Hash, "offset": m.Base, "bytes": m.Binary})
	return nil
}
