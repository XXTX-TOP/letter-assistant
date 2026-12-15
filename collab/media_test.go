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

// The JS component checks actual pixels. This test models four distinct
// verified references, without sockets, and exercises the real merge/receipt
// path when a guest edits a caption offline and the host also edits it.
func TestFourPhotoCaptionConflict(t *testing.T) {
	refs := make([]asset, 4)
	for i := range refs {
		refs[i] = asset{SHA: digest([]byte{byte(i)}), Kind: "png", Size: 70, W: 1, H: 1}
	}
	group := func(label string, photos []asset) map[string]any {
		return map[string]any{"kind": "photo", "caption": label, "place": "", "drawing": "", "trade": "", "problem": "", "advice": "", "pics": photos}
	}
	raw, err := json.Marshal(map[string]any{"version": 1, "body": "合成", "subject": "表述", "date": "", "to": "演示",
		"blocks": []any{group("原甲", refs[:2]), group("原乙", refs[2:])}})
	if err != nil {
		t.Fatal(err)
	}
	d, err := readDoc(raw)
	if err != nil || len(d.attach.order) != 4 {
		t.Fatal("four distinct photo positions required", err)
	}
	if _, err := applyPatch(d, []byte(`[{"p":["blocks","0","problem"],"v":"不可见"}]`)); err == nil {
		t.Fatal("hidden issue text relayed with photo")
	}
	mine := altered(t, d, "blocks.0.caption", "本机甲")
	remote := altered(t, altered(t, d, "blocks.0.caption", "对方甲"), "blocks.1.caption", "对方乙")
	for _, choice := range []string{"local", "remote"} {
		t.Run(choice, func(t *testing.T) {
			s := &session{mode: "guest", media: true, room: randomHex(16), me: person{ID: randomHex(32), Name: "乙"}, emit: func(event) {}}
			s.startDocument(d, 1)
			s.editorReady = true
			if err := s.edit(command{Serial: 1, Draft: mine.raw}); err != nil || s.inFlight != nil || s.localApplied() != 0 {
				t.Fatal("offline caption promoted", err)
			}
			s.display()
			stale := command{Seen: s.views[1].id, Serial: 1}
			p := receiptLink(person{ID: randomHex(32), Name: "甲", Host: true})
			p.pin = tag(s.room, p.peer.ID)
			s.links = map[string]*link{p.id: p}
			for _, m := range []packet{
				{Type: "snapshot", Rev: 2, Hash: remote.hash, Data: remote.raw},
				{Type: "ready", Rev: 2, Hash: remote.hash, Receipts: true},
			} {
				if err := s.guestPacket(p, m); err != nil {
					t.Fatal(err)
				}
			}
			s.displayed(stale)
			s.displayed(stale)
			if len(s.views) != 2 || s.views[1].id == stale.Seen || s.editorReady || s.localApplied() != 0 {
				t.Fatal("old view acknowledged a different delivery")
			}
			decision := command{Cmd: "resolve", Key: s.conflictKey, Choice: choice}
			before := s.working
			if s.do(decision) == nil || s.working != before || s.conflictKey != decision.Key {
				t.Fatal("replaced a caption before the current editor acknowledged it")
			}
			s.displayed(command{Seen: s.views[1].id, Serial: 1})
			delete(s.links, p.id)
			if s.do(decision) == nil || s.working != before || s.conflictKey != decision.Key {
				t.Fatal("replaced a caption after the peer disconnected")
			}
			s.links[p.id] = p
			if len(s.conflicts) != 1 || strings.Join(s.conflicts[0].path, ".") != "blocks.0.caption" ||
				s.localApplied() != 0 || s.inFlight != nil || !same(s.confirmed, remote) {
				t.Fatal("wrong conflict or premature receipt")
			}
			if err := s.do(decision); err != nil || s.do(decision) == nil {
				t.Fatal("choice must be applied exactly once", err)
			}
			want := remote
			if choice == "local" {
				want = altered(t, remote, "blocks.0.caption", "本机甲")
			}
			if !same(s.working, want) || s.working.attach.layout != d.attach.layout || s.localApplied() != 0 {
				t.Fatal("image, caption, or receipt drift before fresh acknowledgement")
			}
			if choice == "remote" {
				s.displayed(command{Seen: s.views[1].id, Serial: 1})
				if s.localApplied() != 2 {
					t.Fatal("chosen host view not acknowledged")
				}
			} else if s.inFlight == nil || !same(s.inFlight.sent, want) {
				t.Fatal("selected local caption missing from proposal")
			}
		})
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
