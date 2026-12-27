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

// Use the production delta, ledger and session paths; no network or user files.
func TestJointDispatchCompatibilityAndConflict(t *testing.T) {
	base := synthetic(t, dispatchKind, "请执行。", map[string]any{
		"issuer": "甲局", "dept": "乙局", "number": "", "showDate": true, "standard": "official", "layout": "plain", "to": "各站：",
		"rows": []any{}, "headers": []string{"事项", "人员", "时间"},
		"attachments": "附图一", "dispatch": map[string]any{"prefix": "甲发", "year": "", "serial": "11", "note": true},
	})
	left := altered(t, base, "dispatch.serial", "12")
	right := altered(t, base, "dispatch.serial", "13")
	right = altered(t, right, "dept", "丙局")
	right = altered(t, right, "date", "2027-01-02")
	right = altered(t, right, "dispatch.note", false)
	data, e := delta(base, right)
	if e != nil {
		t.Fatal(e)
	}
	actor := person{ID: strings.Repeat("a", 64), Name: "甲", Host: true}
	token := strings.Repeat("1", 32)
	s := session{me: actor, emit: func(event) {}, dispatch: true}
	s.startDocument(base, 1)
	if e = s.edit(command{Serial: 1, Draft: right.raw}); e != nil || !same(s.confirmed, right) {
		t.Fatal("host edit", e)
	}
	undo, issues, e := s.history.undo(s.history.items[0].token, actor.ID, s.confirmed)
	if e != nil || len(issues) != 0 || !same(undo, base) {
		t.Fatal("undo did not restore exact draft", e)
	}
	// Reject legacy initial and resumed requests before sending draft data.
	for _, resume := range []bool{false, true} {
		p := &link{outgoing: make(chan []byte, 4), resuming: resume}
		p.active.Store(true)
		if e = s.serve(p, packet{Type: "sync", Media: true, Base: 1, Hash: base.hash}); e != nil || p.ready || len(p.outgoing) != 1 {
			t.Fatal("legacy sync", e)
		}
		msg, _, err := receive(bytes.NewReader(<-p.outgoing), true)
		if err != nil || msg.Type != "end" || len(msg.Data) > 0 {
			t.Fatal("unexpected legacy payload", err)
		}
	}
	modern := &link{outgoing: make(chan []byte, 4)}
	modern.active.Store(true)
	if e = s.serve(modern, packet{Type: "sync", Dispatch: true}); e != nil || !modern.ready || len(modern.outgoing) < 2 {
		t.Fatal("current sync", e)
	}
	view, _, err := receive(bytes.NewReader(<-modern.outgoing), true)
	fresh := session{dispatch: true}
	if err != nil || view.Type != "snapshot" || fresh.acceptSnapshot(view) != nil || !same(fresh.working, right) {
		t.Fatal("current view", err)
	}
	guest := session{dispatch: true, emit: func(event) {}}
	guest.startDocument(base, 1)
	guest.working = left
	old := packet{Type: "snapshot", Rev: 2, Hash: right.hash, Data: right.raw}
	if guest.acceptSnapshot(old) != errDraftProtocol || !same(guest.working, left) || guest.rev != 1 {
		t.Fatal("old host replaced local work")
	}
	next, e := applyPatch(base, data)
	if e != nil {
		t.Fatal(e)
	}
	if e = guest.record(next, packet{Rev: 2, Base: 1, Hash: base.hash, Result: next.hash, Actor: &actor, Token: token, Time: 1, Data: data}, false); e != nil {
		t.Fatal(e)
	}
	if len(guest.conflicts) != 1 || strings.Join(guest.conflicts[0].path, ".") != "dispatch.serial" || !same(guest.working, altered(t, right, "dispatch.serial", "12")) {
		t.Fatal("unrelated fields or local serial lost")
	}
	if guest.resolve(command{Choice: "remote", Key: "stale"}) == nil || len(guest.conflicts) != 1 {
		t.Fatal("stale choice")
	}
	if e = guest.resolve(command{Choice: "remote", Key: guest.conflictKey}); e != nil || !same(guest.working, right) {
		t.Fatal("remote choice", e)
	}
	a := altered(t, base, "attachments", "附图一甲")
	b := altered(t, base, "attachments", "附图一乙")
	m, conflicts, e := merge(base, a, b)
	if e != nil || len(conflicts) != 1 || !same(m, a) {
		t.Fatal("invented attachment name", e)
	}
	for _, path := range []string{"issuer", "dept", "date", "showDate", "attachments", "rows", "headers", "dispatch", "dispatch.note", "dispatch.prefix", "dispatch.year", "dispatch.serial"} {
		raw, err := json.Marshal([]change{{Path: strings.Split(path, "."), Delete: true}})
		if err != nil {
			t.Fatal(err)
		}
		if _, err = applyPatch(base, raw); err != errDraftProtocol {
			t.Fatalf("missing %s: %v", path, err)
		}
	}
	if _, err := applyPatch(base, []byte(`[{"p":["sheet"],"v":{"photos":[]}}]`)); err != errAttachment {
		t.Fatal("foreign photo slots", err)
	}
}

func TestDispatchHeaderBeforePhotos(t *testing.T) {
	_, ref, _ := sampleAttachment(t)
	fields := dispatchWithPhotos([]any{map[string]any{"id": "a", "kind": "photo", "caption": "北侧", "pics": []asset{ref}}})
	raw, err := json.Marshal(fields)
	if err != nil {
		t.Fatal(err)
	}
	base, err := readDoc(raw)
	if err != nil {
		t.Fatal(err)
	}
	for _, bad := range []struct{ path, s string }{
		{"dispatch.prefix", strings.Repeat("甲", 37)}, {"dispatch.prefix", "甲\n发"}, {"dispatch.prefix", "甲〔"},
		{"dispatch.year", "12345"}, {"dispatch.year", "２０２Ａ"}, {"dispatch.year", "0000"},
		{"dispatch.serial", "0"}, {"dispatch.serial", "01号"}, {"dispatch.serial", strings.Repeat("1", 21)},
		{"title", "含\uffff字符"}, {"date", "2026-02-30"}, {"body", "含\u0002字符"},
	} {
		value, _ := json.Marshal(bad.s)
		patch, e := json.Marshal([]change{{Path: strings.Split(bad.path, "."), Replace: value}})
		if e != nil {
			t.Fatal(e)
		}
		if _, e = applyPatch(base, patch); e == nil {
			t.Fatal("accepted invalid", bad.path)
		}
	}
	for _, tc := range []struct {
		caption string
		valid   bool
	}{
		{strings.Repeat("中", 238) + `\uD83D\uDE00`, true},
		{strings.Repeat("中", 239) + `\uD83D\uDE00`, false},
		{strings.Repeat("中", 239) + `\uD83D`, false}, {`\uDE00`, false}, {`\uD83D\u0041`, false},
		{`\\uD83D`, true}, {"\ufffd", true},
	} {
		_, e := readDoc(bytes.Replace(raw, []byte("北侧"), []byte(tc.caption), 1))
		if (e == nil) != tc.valid {
			t.Fatal("escaped UTF-16", tc.valid, e)
		}
	}
	q := fields["dispatch"].(map[string]any)
	for _, serial := range []string{"", "００１"} {
		q["prefix"], q["year"], q["serial"] = "甲发", "２０２６", serial
		b, _ := json.Marshal(fields)
		if _, e := readDoc(b); e != nil {
			t.Fatal("editable or full-width", e)
		}
	}
}
