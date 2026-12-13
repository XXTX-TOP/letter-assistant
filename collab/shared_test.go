package main

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"
)

func TestRetainedDocumentsAreImmutable(t *testing.T) {
	first := synthetic(t, "工作日报", "正文", map[string]any{"rows": [][]string{{"甲", "任务甲"}, {"乙", "任务乙"}}, "sheet": map[string]string{"memo": "无"}})
	second := altered(t, first, "rows.1.1", "复核")
	second = altered(t, second, "rows.1.0", "丙")
	second = altered(t, second, "sheet.memo", "稍后")
	patch, e := delta(first, second)
	if e != nil {
		t.Fatal(e)
	}
	out, e := applyPatch(first, patch)
	if e != nil || !same(second, out) {
		t.Fatal("mismatch", e)
	}
	if raw, _ := json.Marshal(first.fields); !bytes.Equal(raw, first.raw) {
		t.Fatal("base mutated")
	}
	// Unchanged siblings share their backing array, but touched rows cannot.
	a := first.fields["rows"].([]any)
	b := out.fields["rows"].([]any)
	if &a[0] == &b[0] || &a[0].([]any)[0] != &b[0].([]any)[0] || &a[1].([]any)[0] == &b[1].([]any)[0] {
		t.Fatal("unexpected aliases")
	}
	for _, bad := range []string{
		`[{"p":["rows","1"],"v":["x"]},{"p":["rows","1","0"],"v":"y"}]`,
		`[{"p":["rows","0","0"],"v":"y"},{"p":["rows"],"v":[]}]`,
		`[{"p":["rows","1","1"],"v":"y"},{"p":["rows","0","9"],"v":"invalid"}]`,
	} {
		if _, e := applyPatch(first, []byte(bad)); e == nil {
			t.Fatal("ambiguous edit accepted")
		}
		if raw, _ := json.Marshal(first.fields); !bytes.Equal(raw, first.raw) {
			t.Fatal("rollback damaged base")
		}
	}
}
func TestWordBoundary(t *testing.T) {
	for n := 59; n < 131; n++ {
		head := strings.Repeat("1", n)
		tail := strings.Repeat("元", n/3)
		a, b := head+"😎检查"+tail, head+"👌复核"+tail
		x := span(a, b)
		if got, ok := x.apply(a); !ok || got != b {
			t.Fatal(x)
		}
		left, right := compareValues(fieldValue{value: a, set: true}, fieldValue{value: b, set: true})
		if !strings.Contains(left, "检查") || !strings.Contains(right, "复核") {
			t.Fatal("missing context")
		}
	}
}
func BenchmarkShared(b *testing.B) {
	q := strings.Repeat("合成日报，工程组跟进。\n", 3800)
	many := make([][]string, 500)
	for i := range many {
		many[i] = []string{"示例项目", "复查情况", "合成数据"}
	}
	raw, e := json.Marshal(map[string]any{"format": "project-document/v1", "kind": "示例日报", "rows": many, "body": q})
	if e != nil {
		b.Fatal(e)
	}
	base, e := readDoc(raw)
	if e != nil {
		b.Fatal(e)
	}
	patch := []byte(`[{"p":["rows","429","1"],"v":"待核实"}]`)
	b.Run("ApplyCell", func(b *testing.B) {
		b.SetBytes(int64(len(raw)))
		b.ReportAllocs()
		for b.Loop() {
			if next, e := applyPatch(base, patch); e != nil || same(base, next) {
				b.Fatal(e)
			}
		}
	})
	b.Run("DeepCopyReference", func(b *testing.B) {
		b.SetBytes(int64(len(raw)))
		b.ReportAllocs()
		for b.Loop() {
			data, e := parseJSON(base.raw)
			if e != nil {
				b.Fatal(e)
			}
			row, _ := valueAt(data, []string{"rows", "429"})
			if !setChild(row, "1", "待核实", true) {
				b.Fatal()
			}
			if _, e := sealDoc(data.(map[string]any)); e != nil {
				b.Fatal(e)
			}
		}
	})
	b.Run("EditFooter", func(b *testing.B) {
		a, c := fieldValue{value: q, set: true}, fieldValue{value: q + "复核。", set: true}
		b.SetBytes(int64(len(q)))
		b.ReportAllocs()
		for b.Loop() {
			compareValues(a, c)
		}
	})
	b.Run("CompressedSnapshot", func(b *testing.B) {
		packet := packet{Type: "snapshot", Data: raw}
		b.SetBytes(int64(len(raw)))
		b.ReportAllocs()
		for b.Loop() {
			if _, e := encode(packet); e != nil {
				b.Fatal(e)
			}
		}
	})
}
