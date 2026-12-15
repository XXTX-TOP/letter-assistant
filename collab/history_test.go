package main

import (
	"encoding/json"
	"strconv"
	"strings"
	"testing"
	"time"
)

// Delta source, canonical read and traditional three-way merge are kept
// independent from the journal's inverse representation.
func addAudit(t testing.TB, j *journal, a, b *document, actor, token string, n int) {
	t.Helper()
	p, e := delta(a, b)
	if e != nil {
		t.Fatal(e)
	}
	j.add(a, b, packet{Base: uint64(n), Rev: uint64(n + 1), Hash: a.hash, Result: b.hash, Data: p, Actor: &person{ID: actor, Name: "示例同事"}, Token: token}, time.Unix(int64(n), 0))
}
func TestCompactHistory(t *testing.T) {
	body := strings.Repeat("合成工程日志，等候补齐。\n", 5200)
	a := synthetic(t, "报告", body, map[string]any{"rows": [][]string{{"一", "原值"}, {"二", "不动"}}})
	var j journal
	now := a
	for i := range 50 {
		d := altered(t, now, "rows.0.1", "改动"+strconv.Itoa(i))
		addAudit(t, &j, now, d, strconv.Itoa(i%2), strconv.Itoa(i), i+1)
		now = d
	}
	if len(j.items) != 50 || j.size > 120<<10 || j.tail != now {
		t.Fatal(len(j.items), j.size)
	}
	// Nothing outside the requested field should revert even on the oldest
	// item. A later replacement to that field must still conflict.
	if _, issues, e := j.undo("0", "0", now); e != nil || len(issues) != 1 {
		t.Fatal("lost conflicting edit", issues, e)
	}
	if _, _, e := j.undo("49", "0", now); e == nil {
		t.Fatal("cross actor")
	}
	t.Logf("history charged %d bytes, previous two-snapshot accounting ~%d bytes before eviction; not a heap reading", j.size, len(now.raw)*6*len(j.items))
}
func TestInverseHistoryGroupingAndGaps(t *testing.T) {
	a := synthetic(t, "报告", strings.Repeat("汉🌿", 100), nil)
	b := altered(t, a, "body", a.fields["body"].(string)+"乙")
	c := altered(t, b, "body", b.fields["body"].(string)+"✅")
	d := altered(t, c, "title", "同事的标题")
	var j journal
	addAudit(t, &j, a, b, "A", "one", 1)
	addAudit(t, &j, b, c, "A", "two", 2)
	addAudit(t, &j, c, d, "B", "later", 3)
	if len(j.items) != 2 || j.items[0].first != 2 || j.items[0].last != 3 {
		t.Fatal("incorrect group")
	}
	if _, _, e := j.undo("one", "A", d); e == nil {
		t.Fatal("obsolete undo")
	}
	check := func(current *document) {
		out, conflicts, e := j.undo("two", "A", current)
		if e != nil || len(conflicts) > 0 || out.fields["body"] != a.fields["body"] || out.fields["date"] != current.fields["date"] || out.fields["title"] != d.fields["title"] {
			t.Fatal(e, conflicts)
		}
	}
	check(d)
	// A full resync skipped a peer's update. Preserve the previous anchor.
	gap := altered(t, d, "date", "2026-02-01")
	latest := altered(t, gap, "date", "2026-02-02")
	addAudit(t, &j, gap, latest, "A", "after-gap", 90)
	if j.items[1].checkpoint != d {
		t.Fatal("snapshot discontinuity")
	}
	check(latest)
	// Unobserved revisions can also have returned to exactly the same text.
	// Do not claim the next edit was part of the earlier typing burst.
	again := altered(t, latest, "date", "2026-02-03")
	addAudit(t, &j, latest, again, "A", "after-revert", 93)
	if len(j.items) != 4 || j.items[3].first != 94 {
		t.Fatal("grouped edits across a gap with an identical snapshot hash")
	}
	j.items[0].reverse[0].Text.Insert = "损坏"
	if _, _, e := j.undo("two", "A", latest); e == nil {
		t.Fatal("accepted unverified inverse")
	}
}
func TestHistoryArrayAbsentAndNull(t *testing.T) {
	a := synthetic(t, "报告", "稿", map[string]any{"rows": [][]string{{"原始"}}, "extra": nil, "old": true})
	b := synthetic(t, "报告", "稿", map[string]any{"rows": [][]string{{"改过"}, {"增补"}}, "extra": "示例", "new": "新"})
	var s session
	s.me = person{ID: "A", Name: "示例"}
	addAudit(t, &s.history, a, b, "A", "batch", 1)
	out, problems, e := s.history.undo("batch", "A", b)
	if e != nil || len(problems) > 0 || !same(out, a) {
		t.Fatal("bad array/null/absent inverse", e)
	}
	first := s.historyJSON()
	current := s.historyJSON()
	if len(current) != 1 || !json.Valid(current[0]) || &first[0][0] != &current[0][0] {
		t.Fatal("regenerated unchanged display")
	}
}
func BenchmarkSharedHistory(b *testing.B) {
	body := strings.Repeat("合成台账情况。", 12000)
	a, e := readDoc([]byte(`{"format":"project-document/v1","kind":"报告","title":"甲","body":"` + body + `"}`))
	if e != nil {
		b.Fatal(e)
	}
	z, e := applyPatch(a, []byte(`[{"p":["title"],"v":"乙"}]`))
	if e != nil {
		b.Fatal(e)
	}
	var s session
	pair := [2]*document{a, z}
	for n := range 100 {
		addAudit(b, &s.history, pair[n%2], pair[(n+1)%2], strconv.Itoa(n%2), strconv.Itoa(n), n+1)
	}
	b.Run("Review100", func(b *testing.B) {
		s.historyJSON()
		b.ReportAllocs()
		for b.Loop() {
			if len(s.historyJSON()) != 100 {
				b.Fatal("short history")
			}
		}
	})
	b.Run("Record", func(b *testing.B) {
		data, _ := delta(a, z)
		back, _ := delta(z, a)
		msgs := [2]packet{{Data: data, Actor: &person{ID: "a"}}, {Data: back, Actor: &person{ID: "b"}}}
		i := 0
		b.ReportAllocs()
		for b.Loop() {
			s.history.add(pair[i], pair[1-i], msgs[i], time.Unix(1, 0))
			i = 1 - i
		}
	})
}

func TestPickConflictByField(t *testing.T) {
	a := synthetic(t, "户内整改日报", "不改正文", map[string]any{"daily": map[string]string{"closed": "10", "homes": "13"}})
	mine := altered(t, altered(t, a, "daily.closed", "11"), "date", "2026-01-04")
	remote := altered(t, altered(t, a, "daily.closed", "12"), "date", "2026-01-05")
	doc, issues, e := merge(a, mine, remote)
	if e != nil || len(issues) != 2 {
		t.Fatal("conflicts", issues, e)
	}
	s := &session{emit: func(event) {}}
	s.startDocument(remote, 9)
	s.working = doc
	s.setConflicts(issues)
	key := s.conflictKey
	if s.resolve(command{Choice: "remote", Key: key}) == nil {
		t.Fatal("unscoped bulk choice")
	}
	bad := -1
	if s.resolve(command{Choice: "remote", Index: &bad, Key: key}) == nil {
		t.Fatal("negative choice")
	}
	index := 0
	if s.conflicts[0].path[0] != "date" {
		index = 1
	}
	if e = s.resolve(command{Choice: "remote", Index: &index, Key: key}); e != nil {
		t.Fatal(e)
	}
	if len(s.conflicts) != 1 || s.working.fields["date"] != "2026-01-05" || s.rev != 9 {
		t.Fatal("changed another field")
	}
	if s.resolve(command{Choice: "remote", Key: key}) == nil {
		t.Fatal("stale choice")
	}
	if e = s.resolve(command{Choice: "local", Key: s.conflictKey}); e != nil {
		t.Fatal(e)
	}
	if len(s.conflicts) > 0 || s.working.fields["date"] != "2026-01-05" || field(s.working.fields, []string{"daily", "closed"}).value != "11" {
		t.Fatal("mixed choices lost")
	}
	s.setConflicts([]conflict{{path: []string{"daily", "closed"}}, {path: []string{"daily"}}})
	if len(s.conflicts) != 1 || len(s.conflicts[0].path) != 1 {
		t.Fatal("parent and child both selectable")
	}
}
