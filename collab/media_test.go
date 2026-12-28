package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/jpeg"
	"image/png"
	"strconv"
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
		`[{"p":["blocks","0","caption"],"v":"不可见"}]`,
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

// Keep the guest's first view pending, just as the editor does until every
// image is verified. The new caption must arrive only on the matching view.
func TestFourOriginalsResumeWithUpdatedCaption(t *testing.T) {
	fourOriginalsResume(t, false)
}
func TestDispatchFourOriginalsResume(t *testing.T) {
	fourOriginalsResume(t, true)
}
func fourOriginalsResume(t *testing.T, dispatch bool) {
	t.Helper()
	captions := []string{"北侧", "东侧", "南侧", "西侧"}
	blocks := make([]any, len(captions))
	var originals [][]byte
	var parts []command
	for i, caption := range captions {
		pic := image.NewNRGBA(image.Rect(0, 0, 256, 270))
		pic.Pix[0], pic.Pix[3] = byte(i+1), 255
		var out bytes.Buffer
		enc := png.Encoder{CompressionLevel: png.NoCompression}
		if err := enc.Encode(&out, pic); err != nil {
			t.Fatal(err)
		}
		b := out.Bytes()
		r := asset{SHA: digest(b), Size: len(b), Kind: "png", W: 256, H: 270}
		originals = append(originals, b)
		blocks[i] = map[string]any{"kind": "photo", "caption": caption, "drawing": "", "place": "", "trade": "", "problem": "", "advice": "", "pics": []asset{r}}
		if dispatch {
			blocks[i] = map[string]any{"kind": "photo", "id": "slot-" + strconv.Itoa(i), "caption": caption, "pics": []asset{r}}
		}
		for part := range seedCommands(r, b) {
			parts = append(parts, part)
		}
	}
	draft := map[string]any{"version": 1, "body": "合成正文", "subject": "合成标题", "date": "", "to": "示例单位", "blocks": blocks}
	if dispatch {
		draft = dispatchWithPhotos(blocks)
	}
	raw, err := json.Marshal(draft)
	if err != nil {
		t.Fatal(err)
	}
	d, err := readDoc(raw)
	if err != nil || len(d.attach.order) != 4 || len(parts) != 8 {
		t.Fatal("expected four two-piece originals", err)
	}
	host, guest := desktop(t, d), desktop(t, nil)
	guest.media, guest.paused = !dispatch, true
	guest.dispatch, guest.dispatchPhotos = dispatch, dispatch
	seed := func(parts []command) error {
		in := make(chan command, len(parts))
		for _, c := range parts {
			in <- c
		}
		close(in)
		return host.seed(in)
	}
	if seed(parts[:7]) == nil || len(host.assets) != 0 {
		t.Fatal("published partial set of originals")
	}
	if err := seed(parts); err != nil {
		t.Fatal(err)
	}
	received := make(map[string][]byte)
	display := guest.emit
	guest.emit = func(e event) {
		if e["event"] != "chunk" {
			display(e)
			return
		}
		key := e["key"].(string)
		if e["offset"] != uint64(len(received[key])) {
			t.Fatal("piece repeated or missing")
		}
		received[key] = append(received[key], e["bytes"].([]byte)...)
	}
	x, y := paired(t, host, guest)
	first := guest.latest
	for i, part := range parts {
		if i == 5 {
			host.drop(x, false)
			guest.drop(y, false)
			captions[2] = "南侧复查"
			host.change(t, "blocks.2.caption", captions[2])
			u, v := linkUp(t, host, guest)
			drive(t, host, guest, func() bool { return u.ready && v.ready && guest.rev == host.rev })
		}
		if err := guest.fetch(command{Key: part.Key, Offset: part.Offset}); err != nil {
			t.Fatal(err)
		}
		drive(t, host, guest, func() bool { return len(received[part.Key]) == int(part.Offset)+len(part.Body) })
	}
	if guest.latest != first || guest.paints != 1 {
		t.Fatal("replaced the draft while receiving photos")
	}
	guest.displayedAck()
	guest.displayedFrom(first, 0)
	if len(guest.views) != 2 || guest.paints != 2 {
		t.Fatal("late receipt consumed the caption update")
	}
	guest.displayedAck()
	for i, key := range d.attach.order {
		if guest.displayed.attach.order[i] != key || !bytes.Equal(received[key], originals[i]) ||
			field(guest.displayed.fields, []string{"blocks", strconv.Itoa(i), "caption"}).value != captions[i] {
			t.Fatalf("original or caption changed in slot %d", i)
		}
	}
}

func dispatchWithPhotos(blocks []any) map[string]any {
	return map[string]any{"kind": dispatchKind, "format": "project-document/v1", "title": "试行办法", "body": "请执行。", "date": "2026-12-26", "showDate": true,
		"issuer": "甲局", "dept": "乙局", "number": "", "standard": "official", "layout": "plain", "to": "各站：", "rows": []any{}, "headers": []string{"事项", "人", "日"},
		"attachments": "附图", "dispatch": map[string]any{"prefix": "甲发", "year": "", "serial": "11", "note": true}, "blocks": blocks}
}
func TestDispatchDuplicateOriginalAndLegacyResume(t *testing.T) {
	_, ref, _ := sampleAttachment(t)
	blocks := []any{
		map[string]any{"id": "slot-A", "kind": "photo", "caption": "甲", "pics": []asset{ref}},
		map[string]any{"id": "slot-B", "kind": "photo", "caption": "乙", "pics": []asset{ref}},
	}
	file := dispatchWithPhotos(blocks)
	raw, err := json.Marshal(file)
	if err != nil {
		t.Fatal(err)
	}
	d, err := readDoc(raw)
	if err != nil || len(d.attach.order) != 1 {
		t.Fatal("not deduplicated", err)
	}
	s := session{me: person{ID: strings.Repeat("a", 64), Name: "甲", Host: true}, emit: func(event) {}, dispatch: true, dispatchPhotos: true}
	s.startDocument(d, 1)
	for _, resume := range []bool{false, true} {
		p := &link{outgoing: make(chan []byte, 4), resuming: resume}
		p.active.Store(true)
		if err = s.serve(p, packet{Type: "sync", Media: true, Dispatch: true, Base: 1, Hash: d.hash}); err != nil || p.ready || len(p.outgoing) != 1 {
			t.Fatal("legacy accepted", err)
		}
		msg, _, err := receive(bytes.NewReader(<-p.outgoing), true)
		if err != nil || msg.Type != "end" || len(msg.Data) != 0 {
			t.Fatal("disclosed dispatch", err)
		}
	}
	blocks[0], blocks[1] = blocks[1], blocks[0]
	swapped, err := json.Marshal(file)
	if err != nil {
		t.Fatal(err)
	}
	if err = s.edit(command{Serial: 1, Draft: swapped}); err != errAttachment || !same(s.working, d) {
		t.Fatal("exchanged identical positions", err)
	}
	for _, patch := range []string{
		`[{"p":["blocks","1","id"],"v":"slot-A"}]`,
		`[{"p":["blocks","0","pics"],"v":[]}]`,
		`[{"p":["blocks","1","caption"],"v":"新\n行"}]`,
		`[{"p":["blocks","0","extra"],"v":"hidden"}]`,
	} {
		if _, err := applyPatch(d, []byte(patch)); err == nil {
			t.Fatal("accepted malformed photo", patch)
		}
	}
	first := altered(t, d, "blocks.0.caption", "")
	second := altered(t, d, "blocks.1.caption", "另一处")
	merged, conflicts, err := merge(d, first, second)
	if err != nil || len(conflicts) > 0 || !same(merged, altered(t, second, "blocks.0.caption", "")) {
		t.Fatal("independent captions", err)
	}
	other := altered(t, d, "blocks.0.caption", "不同意见")
	kept, conflicts, err := merge(d, first, other)
	if err != nil || len(conflicts) != 1 || strings.Join(conflicts[0].path, ".") != "blocks.0.caption" || !same(kept, first) {
		t.Fatal("same caption conflict", err)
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

func TestDispatchOriginalPreflight(t *testing.T) {
	_, ref, pngData := sampleAttachment(t)
	// Only a real orientation tag can exchange axes. Recompute each digest
	// so a checksum mismatch cannot hide a dimension or decoding defect.
	verify := func(label string, b []byte, kind string, w, h int, valid bool) {
		t.Helper()
		r := asset{SHA: digest(b), Size: len(b), Kind: kind, W: w, H: h}
		raw, e := json.Marshal(dispatchWithPhotos([]any{map[string]any{"id": "p", "kind": "photo", "caption": "北侧", "pics": []asset{r}}}))
		if e != nil {
			t.Fatal(e)
		}
		doc, e := readDoc(raw)
		if e != nil {
			t.Fatal(label, e)
		}
		s := session{ctx: context.Background(), me: person{ID: strings.Repeat("a", 64), Name: "甲", Host: true}, emit: func(event) {}, dispatch: true, dispatchPhotos: true}
		s.startDocument(doc, 1)
		err := s.seed(seedCommands(r, b))
		if valid {
			if err != nil || !bytes.Equal(s.assets[r.SHA], b) {
				t.Fatal(label, "lost original", err)
			}
		} else if err == nil || len(s.assets) != 0 {
			t.Fatal(label, "invalid file published")
		}
	}
	verify("png", pngData, "png", ref.W, ref.H, true)
	verify("swapped png", pngData, "png", ref.H, ref.W, false)
	verify("cut png", pngData[:len(pngData)-1], "png", ref.W, ref.H, false)
	damaged := bytes.Clone(pngData)
	damaged[48] ^= 1
	verify("bad pixels with valid file digest", damaged, "png", ref.W, ref.H, false)
	var out bytes.Buffer
	if err := jpeg.Encode(&out, image.NewRGBA(image.Rect(0, 0, 31, 17)), nil); err != nil {
		t.Fatal(err)
	}
	jpg := out.Bytes()
	verify("jpeg", jpg, "jpeg", 31, 17, true)
	verify("swapped jpeg", jpg, "jpeg", 17, 31, false)
	verify("cut jpeg", jpg[:len(jpg)-2], "jpeg", 31, 17, false)
	// APP1, little-endian TIFF, orientation=6, no next directory.
	tag := []byte{255, 225, 0, 34, 'E', 'x', 'i', 'f', 0, 0, 'I', 'I', 42, 0, 8, 0, 0, 0, 1, 0, 18, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0}
	rotated := append(append(bytes.Clone(jpg[:2]), tag...), jpg[2:]...)
	verify("rotated jpeg", rotated, "jpeg", 17, 31, true)
	verify("raw axes despite rotation", rotated, "jpeg", 31, 17, false)
	rotated[16] = 255
	verify("invalid TIFF offset", rotated, "jpeg", 17, 31, false)
}
