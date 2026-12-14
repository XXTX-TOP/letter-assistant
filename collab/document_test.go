package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func synthetic(t *testing.T, kind, body string, extra map[string]any) *document {
	t.Helper()
	m := map[string]any{"format": "project-document/v1", "kind": kind, "title": "合成样稿", "body": body, "date": "2026-01-02"}
	for k, v := range extra {
		m[k] = v
	}
	raw, e := json.Marshal(m)
	if e != nil {
		t.Fatal(e)
	}
	d, e := readDoc(raw)
	if e != nil {
		t.Fatal(e)
	}
	return d
}
func altered(t *testing.T, d *document, path string, value any) *document {
	t.Helper()
	// Independent reference: deep-copy and replace directly, without edits.put.
	q, e := parseJSON(d.raw)
	if e != nil {
		t.Fatal(e)
	}
	p := strings.Split(path, ".")
	parent, ok := valueAt(q, p[:len(p)-1])
	if !ok || !setChild(parent, p[len(p)-1], value, true) {
		t.Fatal("Path missing", path)
	}
	doc, e := sealDoc(q.(map[string]any))
	if e != nil {
		t.Fatal(e)
	}
	return doc
}
func TestOnlyOneDraft(t *testing.T) {
	for _, payload := range []string{
		`{"version":1,"body":"测试","to":"","date":"","subject":"测试","blocks":[{"pics":[]}]}`,
		`{"format":"project-document/v1","kind":"合成测试","sheet":{"photos":[{}]}}`,
		`{"format":"project-document/v1","kind":"合成测试","data":{"__proto__":{}}}`,
		`{"format":"project-document/v1","kind":"合成测试","path":"/tmp/sample"}`,
		`{"format":"project-document/v1","kind":"合成测试","url":"file:///tmp/unknown"}`,
		`{"format":"project-document/v1","kind":"合成测试"} {}`,
		`{"version":2,"to":"测试同事"}`,
		`{"format":"word","content":"zip"}`, strings.Repeat("x", maxDocument+1),
	} {
		if _, e := readDoc([]byte(payload)); e == nil {
			t.Fatal("Accepted invalid input")
		}
	}
}
func TestUTF8BytesAndPatch(t *testing.T) {
	for _, a := range []string{"", "汉字✍🏻", "第 1 页", "工程组🌦️", "内☑", "a", "👨🏾‍🔧 复核", "①\n中文\n"} {
		for _, b := range []string{"", "中", "元", "測字✍🏻", "工程组🌨️", "a☑", "a🌨", "🎨", "①\n华文\n"} {
			x := span(a, b)
			if v, ok := x.apply(a); !ok || v != b {
				t.Fatal(a, b, x)
			}
		}
	}
	body := strings.Repeat("合成工程日报，第十二栋。\n", 2200)
	base := synthetic(t, "示例通知", body, map[string]any{"rows": [][]string{{"检查", "未定", ""}}})
	next := altered(t, base, "body", body+"补充一行。")
	next = altered(t, next, "rows.0.2", "明日复核")
	data, e := delta(base, next)
	if e != nil {
		t.Fatal(e)
	}
	out, e := applyPatch(base, data)
	if e != nil || !same(out, next) || len(data) > 220 || bytes.Contains(data, []byte("第十二栋")) {
		t.Fatal("Full document or damaged delta", e, len(data))
	}
	for _, bad := range []string{
		`[{"p":["body"],"t":{"s":2,"e":3,"i":"x"}}]`,
		`[{"p":["body"],"t":{"s":-2,"e":3}}]`,
		`[{"p":["kind"],"v":"另一个模板"}]`,
		`[{"p":["__proto__"],"v":{}}]`,
		`[{"p":["rows","0","7"],"v":"xx"}]`,
		`[{"p":["rows"],"v":[]},{"p":["rows"],"v":[]}]`,
		`[{"p":[],"d":true}]`,
	} {
		if _, e := applyPatch(base, []byte(bad)); e == nil {
			t.Fatal("Invalid edit", bad)
		}
	}
	t.Logf("UTF-8 document %d bytes, two edits %d bytes", len(base.raw), len(data))
}
func TestThreeWayMerge(t *testing.T) {
	base := synthetic(t, "示例通知", "甲乙丙丁", map[string]any{"daily": map[string]any{"closed": "31", "total": "42"}, "rows": [][]string{{"甲", "未定", ""}, {"乙", "未定", ""}}})
	local := altered(t, base, "body", "甲的乙丙丁")
	remote := altered(t, base, "body", "甲乙丙方丁")
	next, issues, e := merge(base, local, remote)
	if e != nil || len(issues) != 0 || next.fields["body"] != "甲的乙丙方丁" {
		t.Fatal("Concurrent body edits", e)
	}
	remote = altered(t, base, "body", "甲新乙丙丁")
	next, issues, e = merge(base, local, remote)
	if e != nil || len(issues) != 0 || next.fields["body"] != "甲新的乙丙丁" {
		t.Fatal("Same insertion point")
	}
	local = altered(t, local, "daily.closed", "311")
	remote = altered(t, remote, "daily.closed", "231")
	local = altered(t, local, "rows.0.2", "现场")
	remote = altered(t, remote, "rows.1.2", "查表")
	next, issues, e = merge(base, local, remote)
	if e != nil || len(issues) != 1 || issues[0].local.value != "311" || issues[0].remote.value != "231" {
		t.Fatal("Counter silently changed", e)
	}
	keep, e := useRemote(next, remote, issues)
	if e != nil || field(keep.fields, []string{"daily", "closed"}).value != "231" || field(keep.fields, []string{"rows", "0", "2"}).value != "现场" || field(keep.fields, []string{"rows", "1", "2"}).value != "查表" {
		t.Fatal("Resolution lost another edit")
	}
	a := altered(t, base, "date", "2026-01-03")
	b := altered(t, base, "date", "2026-02-02")
	if _, issues, e = merge(base, a, b); e != nil || len(issues) != 1 {
		t.Fatal("Dates spliced together")
	}
	a = altered(t, base, "body", "甲查丁")
	b = altered(t, base, "body", "甲验丁")
	if _, issues, e = merge(base, a, b); e != nil || len(issues) != 1 {
		t.Fatal("Overlapping text lost")
	}
	a = altered(t, base, "marks", map[string]any{"body": []any{[]any{json.Number("0"), json.Number("2"), json.Number("1"), ""}}})
	if _, issues, e = merge(base, a, b); e != nil || len(issues) != 1 || len(issues[0].path) != 0 {
		t.Fatal("Marked ranges could point to wrong text")
	}
}
func TestTaskIdentityAndHistory(t *testing.T) {
	body := "1. 甲：核实清单\n2. 乙：测量水表\n17:40汇总：提交记录"
	old := synthetic(t, "人员分工", body, nil)
	a := altered(t, old, "body", "1. 乙：测量水表\n2. 甲：核实清单\n17:40汇总：提交记录")
	b := altered(t, old, "body", strings.Replace(body, "测量水表", "确认水表读数", 1))
	n, issues, e := merge(old, a, b)
	if e != nil || len(issues) != 0 || !strings.HasPrefix(n.fields["body"].(string), "1. 乙：确认水表读数\n2. 甲：核实清单") {
		t.Fatal("Reassigned work", e)
	}
	duplicate := altered(t, old, "body", strings.Replace(body, "2. 乙", "2. 甲", 1))
	if _, issues, _ := merge(old, duplicate, b); len(issues) == 0 {
		t.Fatal("Ambiguous participant")
	}
	var log journal
	x, y := person{ID: "A", Name: "测试"}, person{ID: "B", Name: "测试"}
	add := func(a, b *document, actor person, id string, rev uint64) {
		p, _ := delta(a, b)
		log.add(a, b, packet{Base: rev - 1, Rev: rev, Actor: &actor, Token: id, Data: p, Hash: a.hash, Result: b.hash}, time.UnixMilli(int64(rev)*200))
	}
	add(old, b, x, "1", 2)
	c := altered(t, b, "title", "分工试填")
	add(b, c, y, "2", 3)
	d := altered(t, c, "title", "分工试填完毕")
	add(c, d, y, "3", 4)
	if len(log.items) != 2 || len(log.recent) != 3 {
		t.Fatal("Bad history grouping")
	}
	rolled, problems, e := log.undo("1", "A", d)
	if e != nil || len(problems) > 0 || rolled.fields["body"] != body || rolled.fields["title"] != d.fields["title"] {
		t.Fatal("Cross-user rollback")
	}
	if _, _, e = log.undo("3", "A", d); e == nil {
		t.Fatal("Undid another person's edit")
	}
	if recent, ok := log.since(2, b.hash, 4, d.hash); !ok || len(recent) != 2 {
		t.Fatal("Partial replay unavailable")
	}
	if _, ok := log.since(2, old.hash, 4, d.hash); ok {
		t.Fatal("Diverged hash trusted")
	}
}

func TestSharedTemplates(t *testing.T) {
	data, e := os.ReadFile(filepath.Join(os.Getenv("RUNNER_TEMP"), "peer-templates.json"))
	if e != nil {
		t.Fatal(e)
	}
	var docs []json.RawMessage
	if json.Unmarshal(data, &docs) != nil || len(docs) < 144 {
		t.Fatal("Missing fixtures", len(docs))
	}
	for i, raw := range docs {
		base, e := readDoc(raw)
		if e != nil {
			t.Fatal(i, e)
		}
		next := altered(t, base, "body", "合成测试内容，供正文同步复核。")
		patch, e := delta(base, next)
		if e != nil {
			t.Fatal(base.kind, e)
		}
		result, e := applyPatch(base, patch)
		if e != nil || !same(next, result) {
			t.Fatal(base.kind, "Did not replay", e)
		}
	}
	t.Log("Verified", len(docs), "synthetic cross-platform template shapes")
}

func TestAvoidMovingCountsToAnotherSubject(t *testing.T) {
	d := synthetic(t, "户内整改日报", "", map[string]any{
		"daily": map[string]any{
			"project": "示例项目",
			"workRates": []map[string]string{
				{"company": "甲单位", "trade": "弱电", "total": "8", "closed": "2"},
				{"company": "乙单位", "trade": "地坪", "total": "9", "closed": ""},
			},
			"trades":      []map[string]string{{"trade": "消防", "area": "A", "pending": "待核"}},
			"urgentUnits": []map[string]string{{"room": "示例101", "pending": "待核"}},
		},
	})
	remote := altered(t, d, "daily.workRates.0.closed", "4")
	for _, change := range []struct {
		key, value, other, next, path string
	}{
		{"daily.workRates.0.trade", "强电", "daily.workRates.0.closed", "4", "daily.workRates.0"},
		{"daily.workRates.0.company", "乙单位", "daily.workRates.0.closed", "4", "daily.workRates.0"},
		{"daily.trades.0.area", "B", "daily.trades.0.pending", "待复验", "daily.trades.0"},
		{"daily.urgentUnits.0.room", "示例102", "daily.urgentUnits.0.pending", "待复验", "daily.urgentUnits.0"},
		{"daily.project", "另一个项目", "daily.workRates.0.closed", "4", "daily"},
	} {
		local := altered(t, d, change.key, change.value)
		theirs := altered(t, d, change.other, change.next)
		out, conflicts, err := merge(d, local, theirs)
		if err != nil || !same(out, local) || len(conflicts) != 1 || strings.Join(conflicts[0].path, ".") != change.path {
			t.Fatal("Changed subject did not require a choice", change, err)
		}
		confirmed, err := useRemote(out, theirs, conflicts)
		if err != nil || !same(confirmed, theirs) {
			t.Fatal("Resolving a subject did not preserve the chosen row", err)
		}
	}
	local := altered(t, d, "daily.workRates.1.closed", "0")
	out, conflicts, err := merge(d, local, remote)
	if err != nil || len(conflicts) != 0 || !same(out, altered(t, local, "daily.workRates.0.closed", "4")) {
		t.Fatal("Independent trade rows should merge, preserving zero", err)
	}
	staff := synthetic(t, "考核单", "", map[string]any{"sheet": map[string]string{"employeeId": "0001", "detail": "待核实"}})
	_, conflicts, err = merge(staff, altered(t, staff, "sheet.employeeId", "0002"), altered(t, staff, "sheet.detail", "需补充"))
	if err != nil || len(conflicts) != 1 || strings.Join(conflicts[0].path, ".") != "sheet" {
		t.Fatal("Assessment transferred to another employee", err)
	}
}
