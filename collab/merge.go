package main

import (
	"encoding/json"
	"reflect"
	"strconv"
	"strings"
)

type fieldValue struct {
	value any
	set   bool
}
type conflict struct {
	path          []string
	local, remote fieldValue
}

func field(tree any, p []string) fieldValue {
	a, ok := valueAt(tree, p)
	return fieldValue{a, ok}
}
func (f fieldValue) equal(g fieldValue) bool {
	return f.set == g.set && reflect.DeepEqual(f.value, g.value)
}
func show(f fieldValue, n int) string {
	if !f.set {
		return "（未设置）"
	}
	value, ok := f.value.(string)
	if !ok {
		b, _ := json.Marshal(f.value)
		value = string(b)
	}
	if value == "" {
		return "（空）"
	}
	return shorten(value, n)
}
func shorten(s string, n int) string {
	if len(s) <= n {
		return s
	}
	cut := 0
	for i := range s {
		if cut >= n {
			return s[:i] + "…"
		}
		cut++
	}
	return s
}
func combineText(base, local, remote string) (string, bool) {
	if local == base || local == remote {
		return remote, true
	}
	if remote == base {
		return local, true
	}
	x, y := span(base, local), span(base, remote)
	// The authority's insertion at a common caret precedes the next insertion.
	if y.End <= x.Start {
		return base[:y.Start] + y.Insert + base[y.End:x.Start] + x.Insert + base[x.End:], true
	}
	if x.End <= y.Start {
		return base[:x.Start] + x.Insert + base[x.End:y.Start] + y.Insert + base[y.End:], true
	}
	return "", false
}

// For canonical duty lists use the participant as the key while a reorder is
// in flight. An ambiguous rename, duplicate, unassigned slot or deletion
// must be resolved explicitly. Never copy a reply to the wrong worker.
type duties struct {
	order   []string
	values  map[string][]string
	summary string
}

func tasks(kind, text string) (duties, bool) {
	step := 1
	if kind == "工作日报" {
		step = 7
	}
	lines := strings.Split(text, "\n")
	q := duties{values: map[string][]string{}}
	if len(lines) < step+1 || len(lines) > step*80+1 || (len(lines)-1)%step != 0 {
		return q, false
	}
	q.summary = lines[len(lines)-1]
	if !strings.Contains(q.summary, "汇总：") {
		return q, false
	}
	for i := 0; i < len(lines)-1; i += step {
		tag := strconv.Itoa(i/step+1) + ". "
		if !strings.HasPrefix(lines[i], tag) {
			return q, false
		}
		name := strings.TrimPrefix(lines[i], tag)
		row := lines[i+1 : i+step]
		if step == 1 {
			n, task, ok := strings.Cut(name, "：")
			if !ok || task == "" {
				return q, false
			}
			name = n
			row = []string{task}
		} else {
			for k, prefix := range []string{"计划任务：", "实际完成：", "未测或未完点位：", "异常及影响：", "照片或记录编号：", "下一步及预计时间："} {
				if !strings.HasPrefix(row[k], prefix) {
					return q, false
				}
			}
		}
		if name == "" || name == "____" || q.values[name] != nil {
			return q, false
		}
		q.order = append(q.order, name)
		q.values[name] = row
	}
	return q, true
}
func combineDuties(kind, base, left, right string) (string, bool) {
	old, ok := tasks(kind, base)
	if !ok {
		return "", false
	}
	a, ok := tasks(kind, left)
	if !ok {
		return "", false
	}
	b, ok := tasks(kind, right)
	if !ok || len(old.order) != len(a.order) || len(a.order) != len(b.order) {
		return "", false
	}
	order := a.order
	if reflect.DeepEqual(a.order, old.order) {
		order = b.order
	} else if !reflect.DeepEqual(b.order, old.order) && !reflect.DeepEqual(a.order, b.order) {
		return "", false
	}
	var lines []string
	for i, k := range order {
		row := old.values[k]
		if row == nil || a.values[k] == nil || b.values[k] == nil {
			return "", false
		}
		title := strconv.Itoa(i+1) + ". " + k
		if kind == "工作日报" {
			lines = append(lines, title)
		}
		for j, v := range row {
			item, ok := combineText(v, a.values[k][j], b.values[k][j])
			if !ok {
				return "", false
			}
			if kind == "人员分工" {
				item = title + "：" + item
			}
			lines = append(lines, item)
		}
	}
	summary := a.summary
	if summary == old.summary {
		summary = b.summary
	} else if b.summary != old.summary && b.summary != summary {
		return "", false
	}
	return strings.Join(append(lines, summary), "\n"), true
}

func isText(p []string) bool {
	if len(p) == 0 || p[0] == "marks" {
		return false
	}
	switch p[len(p)-1] {
	case "body", "closing", "afterTable", "description", "summary", "advice", "problem", "requirements", "note", "remark", "attachments", "confirmation", "plan", "next", "impact":
		return true
	}
	return false
}
func decodeMap(f fieldValue) (map[string]any, bool) {
	m, ok := f.value.(map[string]any)
	return m, ok && f.set
}
func reordered(old, now []any) bool {
	if len(old) != len(now) {
		return true
	}
	// Detect moved rows before considering a cell-level merge. A row with an
	// unstable index may not inherit a colleague's edit. Bound work to O(n).
	indices := make(map[string]int, len(old))
	for i, v := range old {
		raw, _ := json.Marshal(v)
		indices[string(raw)] = i
	}
	for i, v := range now {
		if reflect.DeepEqual(old[i], v) {
			continue
		}
		raw, _ := json.Marshal(v)
		if last, ok := indices[string(raw)]; ok && last != i {
			return true
		}
	}
	return false
}

// Called only when both participants edited the same object. If one
// repurposed a row, counts or comments about the original subject must not
// silently follow its array index to the new subject.
func subjectChanged(kind string, path []string, left, right map[string]any) bool {
	differs := func(key string) bool {
		x, xok := left[key]
		y, yok := right[key]
		return xok != yok || !reflect.DeepEqual(x, y)
	}
	switch len(path) {
	case 1:
		switch path[0] {
		case "daily", "job":
			return differs("project")
		case "sheet":
			switch kind {
			case "考核单", "警告通知书":
				return differs("employeeId") || differs("employee")
			case "约谈记录表":
				return differs("project") || differs("target")
			}
		}
	case 3:
		switch path[0] {
		case "daily":
			switch path[1] {
			case "workRates":
				return differs("company") || differs("trade")
			case "urgentUnits":
				return differs("room")
			case "trades":
				return differs("trade") || differs("area")
			case "firms":
				return differs("name")
			}
		case "job":
			return path[1] == "areas" && differs("name")
		case "sheet":
			return kind == "约谈记录表" && path[1] == "entries" && differs("issue")
		}
	case 5:
		return path[0] == "daily" && path[1] == "firms" && path[3] == "issues" && differs("label")
	}
	return false
}

func merge(base, local, remote *document) (*document, []conflict, error) {
	if base == nil || local == nil || remote == nil || base.kind != local.kind || base.kind != remote.kind {
		return nil, nil, errTemplate
	}
	if base.attach.layout != local.attach.layout || base.attach.layout != remote.attach.layout {
		return nil, nil, errAttachment
	}
	if same(local, remote) || same(base, local) {
		return remote, nil, nil
	}
	if same(base, remote) {
		return local, nil, nil
	}
	var conflicts []conflict
	// Character formatting refers to UTF-16 offsets. A conflict across a
	// marked range must move text and marks together or ask the editor.
	whole := func() (*document, []conflict, error) {
		return local, []conflict{{nil, fieldValue{local.fields, true}, fieldValue{remote.fields, true}}}, nil
	}
	for _, src := range []*document{base, local, remote} {
		marks, _ := src.fields["marks"].(map[string]any)
		for key := range marks {
			path := strings.Split(key, ".")
			old, a, b := field(base.fields, path), field(local.fields, path), field(remote.fields, path)
			style := []string{"marks", key}
			x, y, z := field(base.fields, style), field(local.fields, style), field(remote.fields, style)
			if !(a.equal(old) && x.equal(y)) && !(b.equal(old) && x.equal(z)) && !(a.equal(b) && y.equal(z)) {
				return whole()
			}
		}
	}
	var visit func([]string, fieldValue, fieldValue, fieldValue) fieldValue
	visit = func(p []string, o, a, b fieldValue) fieldValue {
		if a.equal(b) || o.equal(a) {
			return b
		}
		if o.equal(b) {
			return a
		}
		if old, ok := decodeMap(o); ok {
			l, ok1 := decodeMap(a)
			r, ok2 := decodeMap(b)
			if ok1 && ok2 {
				if subjectChanged(base.kind, p, l, r) {
					conflicts = append(conflicts, conflict{p, a, b})
					return a
				}
				out := map[string]any{}
				for _, k := range keys(old, l, r) {
					v1, u1 := old[k]
					v2, u2 := l[k]
					v3, u3 := r[k]
					f := visit(child(p, k), fieldValue{v1, u1}, fieldValue{v2, u2}, fieldValue{v3, u3})
					if f.set {
						out[k] = f.value
					}
				}
				return fieldValue{out, true}
			}
		}
		if t, ok := o.value.([]any); ok && len(p) > 0 && p[0] != "marks" {
			x, ok1 := a.value.([]any)
			y, ok2 := b.value.([]any)
			if ok1 && ok2 && !reordered(t, x) && !reordered(t, y) {
				result := make([]any, len(t))
				for i, v := range t {
					f := visit(child(p, strconv.Itoa(i)), fieldValue{v, true}, fieldValue{x[i], true}, fieldValue{y[i], true})
					result[i] = f.value
				}
				return fieldValue{result, true}
			}
		}
		// An attachment name identifies a separate file. Never manufacture
		// a third reference by concatenating concurrent suffixes.
		if old, ok := o.value.(string); ok && isText(p) && !(base.kind == dispatchKind && len(p) == 1 && p[0] == "attachments") {
			x, ok1 := a.value.(string)
			y, ok2 := b.value.(string)
			if ok1 && ok2 {
				var value string
				var merged bool
				if p[0] == "body" && (base.kind == "工作日报" || base.kind == "人员分工") {
					value, merged = combineDuties(base.kind, old, x, y)
				} else {
					value, merged = combineText(old, x, y)
				}
				if merged {
					return fieldValue{value, true}
				}
			}
		}
		conflicts = append(conflicts, conflict{p, a, b})
		return a
	}
	out := visit(nil, fieldValue{base.fields, true}, fieldValue{local.fields, true}, fieldValue{remote.fields, true})
	if len(conflicts) > 32 {
		return whole()
	}
	doc, e := sealDoc(out.value.(map[string]any))
	if e != nil {
		return whole()
	}
	return doc, conflicts, nil
}

// Resolution never changes unrelated fields. A choice on obsolete remote
// values is rejected so the UI must present the latest choice again.
func useRemote(working, confirmed *document, blocked []conflict) (*document, error) {
	tree := editTree(working)
	for _, c := range blocked {
		if len(c.path) == 0 {
			return confirmed, nil
		}
		next := field(confirmed.fields, c.path)
		if !tree.put(c.path, next.value, next.set) {
			return nil, errProtocol
		}
	}
	return sealDoc(tree.root)
}
