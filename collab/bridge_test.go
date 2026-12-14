package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

type editSample struct {
	Cmd      command         `json:"msg"`
	Expected json.RawMessage `json:"expected"`
}

func readSamples(t testing.TB) []editSample {
	raw, e := os.ReadFile(filepath.Join(os.Getenv("RUNNER_TEMP"), "peer-editor.json"))
	var data []editSample
	if e != nil || json.Unmarshal(raw, &data) != nil || len(data) != 8 {
		t.Fatal("missing editor fixture", e)
	}
	return data
}
func TestEditCommandWireChoice(t *testing.T) {
	for _, original := range []command{
		{Cmd: "edit", Draft: json.RawMessage(`{"field":"值"}`)},
		{Cmd: "edit", Patch: json.RawMessage(`[{"p":["field"],"v":"值"}]`)},
	} {
		raw, err := json.Marshal(original)
		if err != nil {
			t.Fatal(err)
		}
		var got command
		if err := json.Unmarshal(raw, &got); err != nil {
			t.Fatal(err)
		}
		if string(got.Patch) != string(original.Patch) || string(got.Draft) != string(original.Draft) {
			t.Fatal("absent payload became a null payload")
		}
	}
}

func TestEditorBridge(t *testing.T) {
	data := readSamples(t)
	base, e := readDoc(data[0].Expected)
	if e != nil {
		t.Fatal(e)
	}
	s := &session{emit: func(event) {}}
	s.startDocument(base, 1)
	for i, item := range data {
		if e := s.edit(item.Cmd); e != nil {
			t.Fatal(i, e)
		}
		expected, e := readDoc(item.Expected)
		if e != nil || !same(expected, s.working) {
			t.Fatal("lost local edit", i, e)
		}
		if i == 0 {
			bad := data[1].Cmd
			bad.Serial++
			if s.edit(bad) == nil || !same(s.working, expected) {
				t.Fatal("accepted missing base sequence")
			}
			bad = data[1].Cmd
			bad.Seen = "old-view"
			if s.edit(bad) == nil || !same(s.working, expected) {
				t.Fatal("accepted obsolete view")
			}
		}
	}
}
func TestEditorUnicodeBoundary(t *testing.T) {
	base := synthetic(t, "报告", "文🌲字", nil)
	valid := []byte(`[{"p":["body"],"t":{"s":1,"e":3,"i":"新"}}]`)
	draft, e := applyChanges(base, valid, true)
	if e != nil || draft.fields["body"] != "文新字" {
		t.Fatal("UTF16 offsets", e)
	}
	if _, e := applyPatch(base, valid); e == nil {
		t.Fatal("interpreted network offsets as UTF16")
	}
	split := []byte(`[{"p":["body"],"t":{"s":1,"e":2,"i":"新"}}]`)
	if _, e := applyChanges(base, split, true); e == nil {
		t.Fatal("accepted half a surrogate")
	}
}
func TestQueuedRemoteDuringLocalDelta(t *testing.T) {
	data := readSamples(t)
	base, e := readDoc(data[0].Expected)
	if e != nil {
		t.Fatal(e)
	}
	other := altered(t, base, "date", "2026-12-15")
	s := &session{emit: func(event) {}}
	s.startDocument(base, 1)
	if e := s.edit(data[0].Cmd); e != nil {
		t.Fatal(e)
	}
	s.confirmed = other
	s.working = other
	s.display()
	if e := s.edit(data[1].Cmd); e != nil {
		t.Fatal(e)
	}
	latest, e := readDoc(data[1].Expected)
	if e != nil || s.working.fields["date"] != other.fields["date"] || s.working.fields["body"] != latest.fields["body"] || len(s.conflicts) != 0 {
		t.Fatal("concurrent edit lost", e)
	}
}
func BenchmarkSharedBridge(b *testing.B) {
	data := readSamples(b)
	base, e := readDoc(data[0].Expected)
	if e != nil {
		b.Fatal(e)
	}
	next, e := readDoc(data[1].Expected)
	if e != nil {
		b.Fatal(e)
	}
	fullRaw, _ := json.Marshal(command{Cmd: "edit", Draft: data[1].Expected, Serial: 2})
	patchRaw, _ := json.Marshal(data[1].Cmd)
	for _, sample := range []struct {
		name string
		buf  []byte
	}{{"Full", fullRaw}, {"Patch", patchRaw}} {
		b.Run(sample.name, func(b *testing.B) {
			b.ReportAllocs()
			b.ReportMetric(float64(len(sample.buf)), "pipe-bytes/op")
			for b.Loop() {
				var c command
				if e := json.Unmarshal(sample.buf, &c); e != nil {
					b.Fatal(e)
				}
				var got *document
				var e error
				if len(c.Patch) > 0 {
					got, e = applyChanges(base, c.Patch, true)
				} else {
					got, e = readDoc(c.Draft)
				}
				if e != nil || !same(got, next) {
					b.Fatal(e)
				}
			}
		})
	}
}
