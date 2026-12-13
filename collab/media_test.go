package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/png"
	"strings"
	"testing"
)

func sampleAttachment(t *testing.T) (*document, asset, []byte) {
	t.Helper()
	// Synthetic pixels. Disable compression to exercise multiple frames.
	pic := image.NewNRGBA(image.Rect(0, 0, 256, 270))
	var out bytes.Buffer
	enc := png.Encoder{CompressionLevel: png.NoCompression}
	if e := enc.Encode(&out, pic); e != nil {
		t.Fatal(e)
	}
	b := out.Bytes()
	r := asset{SHA: digest(b), Size: len(b), Kind: "png", W: 256, H: 270}
	block := map[string]any{"kind": "point", "caption": "", "drawing": "示意图", "place": "点位甲", "trade": "工程", "problem": "合成问题", "advice": "复核", "pics": []asset{r, r}}
	raw, _ := json.Marshal(map[string]any{"version": 1, "body": "合成正文", "subject": "测试", "date": "", "to": "合成单位", "blocks": []any{block}})
	d, e := readDoc(raw)
	if e != nil || len(b) <= pieceSize {
		t.Fatal("photo", e)
	}
	return d, r, b
}
func seedCommands(a asset, b []byte) <-chan command {
	ch := make(chan command, 1+len(b)/pieceSize)
	for i := 0; i < len(b); i += pieceSize {
		ch <- command{Cmd: "attach", Key: a.SHA, Offset: uint64(i), Body: b[i:min(i+pieceSize, len(b))]}
	}
	close(ch)
	return ch
}
func TestRoomPhotos(t *testing.T) {
	d, r, b := sampleAttachment(t)
	a, g := desktop(t, d), desktop(t, nil)
	g.media = true
	var received []byte
	display := g.emit
	g.emit = func(e event) {
		if e["event"] == "chunk" {
			if e["key"] != r.SHA || e["offset"] != uint64(len(received)) {
				t.Fatal("misrouted")
			}
			received = append(received, e["bytes"].([]byte)...)
		} else {
			display(e)
		}
	}
	if e := a.seed(seedCommands(r, b)); e != nil || len(a.assets) != 1 || len(a.working.attach.order) != 1 {
		t.Fatal("not deduplicated", e)
	}
	x, y := paired(t, a, g)
	if len(received) != 0 || !same(a.working, g.working) {
		t.Fatal("images must be pulled after acceptance")
	}
	if g.fetch(command{Key: r.SHA, Offset: 1}) == nil || g.fetch(command{Key: strings.Repeat("0", 64)}) == nil {
		t.Fatal("bad range requested")
	}
	if e := g.do(command{Cmd: "fetch", Key: r.SHA}); e != nil {
		t.Fatal(e)
	}
	drive(t, a, g, func() bool { return len(received) == pieceSize })
	// Resume over a different TLS link at the verified byte boundary.
	a.drop(x, false)
	g.drop(y, false)
	a.change(t, "blocks.0.advice", "复核后记录")
	u, v := linkUp(t, a, g)
	drive(t, a, g, func() bool { return u.ready && v.ready && same(a.working, g.working) })
	if e := g.fetch(command{Key: r.SHA, Offset: pieceSize}); e != nil {
		t.Fatal(e)
	}
	drive(t, a, g, func() bool { return len(received) == len(b) })
	if !bytes.Equal(received, b) {
		t.Fatal("binary content changed")
	}
	g.change(t, "blocks.0.problem", "合成问题二")
	drive(t, a, g, func() bool { return same(a.working, g.working) && g.inFlight == nil })
	if a.working.attach.layout != d.attach.layout || a.rev != 3 || len(received) != len(b) {
		t.Fatal("text edit affected image references")
	}
	if g.takePiece(v, packet{Hash: r.SHA, Binary: b[:pieceSize]}) == nil {
		t.Fatal("unsolicited data")
	}
}
func TestNoPartialPhotoDocument(t *testing.T) {
	d, r, b := sampleAttachment(t)
	host, guest := desktop(t, d), desktop(t, nil)
	damaged := bytes.Clone(b)
	damaged[len(b)-1] ^= 0x1
	if host.seed(seedCommands(r, damaged)) == nil || len(host.assets) != 0 {
		t.Fatal("undetected change")
	}
	if host.seed(seedCommands(r, b[:100])) == nil {
		t.Fatal("truncation")
	}
	if host.seed(seedCommands(r, b)) != nil {
		t.Fatal("valid data")
	}
	x, y := linkUp(t, host, guest)
	if !host.confirm(x, x.code) || !guest.confirm(y, y.code) {
		t.Fatal("pairing")
	}
	drive(t, host, guest, func() bool { return len(guest.links) == 0 })
	if guest.displayed != nil || guest.working != nil || x.ready {
		t.Fatal("document sent to client without media support")
	}
}
func TestPictureValidation(t *testing.T) {
	d, r, b := sampleAttachment(t)
	edits := []string{
		`[{"p":["blocks","0","pics"],"v":[]}]`,
		`[{"p":["blocks","0","kind"],"v":"photo"}]`,
		`[{"p":["blocks","0","pics","0","w"],"v":123}]`,
		`[{"p":["blocks","0","pics","0","sha"],"v":"` + strings.Repeat("0", 64) + `"}]`,
		`[{"p":["blocks","0","pics","0","url"],"v":"external"}]`,
	}
	for _, raw := range edits {
		if _, e := applyPatch(d, []byte(raw)); e == nil {
			t.Fatal("photo mutation", raw)
		}
	}
	single := synthetic(t, "装修提示", "", map[string]any{"sheet": map[string]any{"photos": []asset{r}}})
	if _, e := delta(single, altered(t, single, "sheet.photos", []any{})); e == nil {
		t.Fatal("form image mutation")
	}
	packetBytes, e := encode(packet{Type: "chunk", Hash: r.SHA, Binary: b[:pieceSize]})
	if e != nil || len(packetBytes) != pieceSize+41 || bytes.Contains(packetBytes, []byte(base64.StdEncoding.EncodeToString(b[:1024]))) {
		t.Fatal("binary encoding", e)
	}
	if _, _, e = receive(bytes.NewReader(packetBytes), false); e == nil {
		t.Fatal("unpaired media")
	}
	for _, raw := range [][]byte{packetBytes[:len(packetBytes)-1], {2, 0, 0, 0, 36}, {2, 0, 3, 0, 37}, append([]byte{0, 0, 0, 0, 16}, []byte(`{"type":"chunk"}`)...)} {
		if _, _, e = receive(bytes.NewReader(raw), true); e == nil {
			t.Fatal("invalid piece")
		}
	}
}
func BenchmarkSharedBinaryPhotoPiece(b *testing.B) {
	m := packet{Type: "chunk", Hash: strings.Repeat("a", 64), Binary: bytes.Repeat([]byte{1}, pieceSize)}
	b.SetBytes(pieceSize)
	b.ReportAllocs()
	for b.Loop() {
		p, e := encode(m)
		if e != nil || len(p) != pieceSize+41 {
			b.Fatal("frame")
		}
	}
}
