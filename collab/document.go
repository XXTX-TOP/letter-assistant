package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"
)

// The transport accepts only a single editor draft, never paths, raw Word
// packages, saved files or an archive. Both native UIs also run the same
// template-specific validation that is used to open a local draft.
const maxDocument = 2 << 20
const maxChanges = 2048
const maxDepth = 13

var errDraft = errors.New("协作文稿格式不符或超过 2 MB，请保留本机草稿。")
var errAttachment = errors.New("当前协作仅支持文字和表格。带现场图片或附页的文稿请保存到本机。")
var errTemplate = errors.New("协作期间不能换文种或合同类型，请先结束协作。")

type document struct {
	fields map[string]any
	raw    json.RawMessage
	hash   string
	kind   string
}

func parseJSON(b []byte) (any, error) {
	if len(b) == 0 || len(b) > maxDocument || !utf8.Valid(b) {
		return nil, errDraft
	}
	var v any
	d := json.NewDecoder(bytes.NewReader(b))
	d.UseNumber()
	if d.Decode(&v) != nil || d.Decode(new(any)) != io.EOF {
		return nil, errDraft
	}
	return v, nil
}
func readDoc(raw []byte) (*document, error) {
	tree, e := parseJSON(raw)
	if e != nil {
		return nil, e
	}
	data, _ := tree.(map[string]any)
	return sealDoc(data)
}
func checkTree(x any, depth int, n *int) error {
	*n++
	if depth > maxDepth || *n > 70000 {
		return errDraft
	}
	switch q := x.(type) {
	case map[string]any:
		if len(q) > 2048 {
			return errDraft
		}
		for k, v := range q {
			if len(k) > 144 || k == "" || label(k, 144) != k || strings.ContainsAny(k, "/\\") || k == "__proto__" || k == "constructor" || k == "prototype" || k == "url" || k == "path" {
				return errDraft
			}
			if k == "blocks" || k == "photos" || k == "pics" {
				if a, ok := v.([]any); !ok || len(a) > 0 {
					return errAttachment
				}
			}
			if e := checkTree(v, depth+1, n); e != nil {
				return e
			}
		}
	case []any:
		if len(q) > 10000 {
			return errDraft
		}
		for _, v := range q {
			if e := checkTree(v, depth+1, n); e != nil {
				return e
			}
		}
	case string:
		if len(q) > 1024*1024 || strings.ContainsRune(q, 0) || strings.HasPrefix(q, "data:image/") {
			return errDraft
		}
	case json.Number:
		if _, e := q.Float64(); e != nil || len(q) > 32 {
			return errDraft
		}
	case bool, nil:
	default:
		return errDraft
	}
	return nil
}
func sealDoc(data map[string]any) (*document, error) {
	if len(data) == 0 || len(data) > 256 {
		return nil, errDraft
	}
	count := 0
	if e := checkTree(data, 0, &count); e != nil {
		return nil, e
	}
	kind := ""
	switch {
	case data["version"] == json.Number("1") && data["format"] == nil && data["kind"] == nil:
		for _, field := range []string{"subject", "body", "to", "date"} {
			if _, ok := data[field].(string); !ok {
				return nil, errDraft
			}
		}
		kind = "工作联系函"
	case data["format"] == "project-document/v1" && data["version"] == nil:
		k, _ := data["kind"].(string)
		if k == "" || k == "工作联系函" || label(k, 120) != k {
			return nil, errDraft
		}
		kind = k
		if q, ok := data["contract"].(map[string]any); ok {
			variant, _ := q["type"].(string)
			if variant != "sump" && variant != "pump" && variant != "service" {
				return nil, errDraft
			}
			kind += " · " + variant
		}
	default:
		return nil, errDraft
	}
	b, e := json.Marshal(data)
	if e != nil || len(b) > maxDocument {
		return nil, errDraft
	}
	return &document{data, b, digest(b), kind}, nil
}
func same(a, b *document) bool { return a != nil && b != nil && a.hash == b.hash }

// The (start,end) coordinates are UTF-8 byte boundaries in the acknowledged
// base, not UTF-16 offsets in the DOM. Concurrent insertion ties put the
// already committed text first. Numeric values and dates are atomic.
type splice struct {
	Start  int    `json:"s"`
	End    int    `json:"e"`
	Insert string `json:"i"`
}

func span(a, b string) splice {
	i := 0
	for i < len(a) && i < len(b) && a[i] == b[i] {
		i++
	}
	for i > 0 && i < len(a) && !utf8.RuneStart(a[i]) {
		i--
	}
	j, k := len(a), len(b)
	for j > i && k > i && a[j-1] == b[k-1] {
		j--
		k--
	}
	for j < len(a) && !utf8.RuneStart(a[j]) {
		j++
		k++
	}
	return splice{i, j, b[i:k]}
}
func (s splice) apply(a string) (string, bool) {
	if s.Start < 0 || s.End < s.Start || s.End > len(a) || s.Start < len(a) && !utf8.RuneStart(a[s.Start]) || s.End < len(a) && !utf8.RuneStart(a[s.End]) ||
		len(a)-(s.End-s.Start)+len(s.Insert) > maxDocument {
		return "", false
	}
	return a[:s.Start] + s.Insert + a[s.End:], true
}

type change struct {
	Path    []string        `json:"p"`
	Text    *splice         `json:"t,omitempty"`
	Replace json.RawMessage `json:"v,omitempty"`
	Delete  bool            `json:"d,omitempty"`
}

func keys(ms ...map[string]any) []string {
	all := map[string]bool{}
	for _, m := range ms {
		for k := range m {
			all[k] = true
		}
	}
	a := make([]string, 0, len(all))
	for k := range all {
		a = append(a, k)
	}
	sort.Strings(a)
	return a
}
func differences(from, to *document) []change {
	var changes []change
	var visit func([]string, any, any, bool, bool)
	visit = func(path []string, old, cur any, before, now bool) {
		if before == now && reflect.DeepEqual(old, cur) {
			return
		}
		if !now {
			changes = append(changes, change{Path: path, Delete: true})
			return
		}
		switch a := old.(type) {
		case map[string]any:
			if b, ok := cur.(map[string]any); ok {
				for _, k := range keys(a, b) {
					v, was := a[k]
					w, is := b[k]
					visit(child(path, k), v, w, was, is)
				}
				return
			}
		case []any:
			if b, ok := cur.([]any); ok && len(a) == len(b) && len(path) > 0 && path[0] != "marks" {
				for i, v := range a {
					visit(child(path, strconv.Itoa(i)), v, b[i], true, true)
				}
				return
			}
		case string:
			if b, ok := cur.(string); ok && len(b) > 40 {
				x := span(a, b)
				if len(x.Insert)+24 < len(b) {
					changes = append(changes, change{Path: path, Text: &x})
					return
				}
			}
		}
		value, _ := json.Marshal(cur)
		changes = append(changes, change{Path: path, Replace: value})
	}
	visit(nil, from.fields, to.fields, true, true)
	return changes
}
func child(path []string, k string) []string {
	return append(path[:len(path):len(path)], k)
}
func arrayIndex(a []any, k string) (int, bool) {
	i, e := strconv.Atoi(k)
	return i, e == nil && i >= 0 && i < len(a) && strconv.Itoa(i) == k
}
func valueAt(tree any, path []string) (any, bool) {
	for _, k := range path {
		switch t := tree.(type) {
		case map[string]any:
			v, ok := t[k]
			if !ok {
				return nil, false
			}
			tree = v
		case []any:
			i, ok := arrayIndex(t, k)
			if !ok {
				return nil, false
			}
			tree = t[i]
		default:
			return nil, false
		}
	}
	return tree, true
}
func assign(tree any, path []string, v any, exists bool) bool {
	if len(path) == 0 {
		return false
	}
	parent, ok := valueAt(tree, path[:len(path)-1])
	if !ok {
		return false
	}
	k := path[len(path)-1]
	switch a := parent.(type) {
	case map[string]any:
		if exists {
			a[k] = v
		} else {
			if _, ok := a[k]; !ok {
				return false
			}
			delete(a, k)
		}
	case []any:
		i, ok := arrayIndex(a, k)
		if !exists || !ok {
			return false
		}
		a[i] = v
	default:
		return false
	}
	return true
}
func applyPatch(base *document, raw json.RawMessage) (*document, error) {
	var changes []change
	if base == nil || len(raw) > maxDocument+256*1024 || json.Unmarshal(raw, &changes) != nil || len(changes) == 0 || len(changes) > maxChanges {
		return nil, errProtocol
	}
	tree, e := parseJSON(base.raw)
	if e != nil {
		return nil, e
	}
	seen := make(map[string]bool, len(changes))
	cost := 0
	for _, p := range changes {
		if len(p.Path) == 0 || len(p.Path) > maxDepth {
			return nil, errProtocol
		}
		for _, k := range p.Path {
			if k == "" || len(k) > 144 || strings.Contains(k, "/") {
				return nil, errProtocol
			}
		}
		key := strings.Join(p.Path, "/")
		if seen[key] {
			return nil, errProtocol
		}
		seen[key] = true
		var v any
		switch {
		case p.Delete && p.Text == nil && len(p.Replace) == 0:
		case !p.Delete && p.Text != nil && len(p.Replace) == 0:
			a, _ := valueAt(tree, p.Path)
			s, ok := a.(string)
			if !ok {
				return nil, errProtocol
			}
			cost += len(s)
			if cost > maxDocument*2 {
				return nil, errProtocol
			}
			v, ok = p.Text.apply(s)
			if !ok {
				return nil, errProtocol
			}
		case !p.Delete && p.Text == nil && len(p.Replace) > 0:
			v, e = parseJSON(p.Replace)
			if e != nil {
				return nil, e
			}
		default:
			return nil, errProtocol
		}
		if !assign(tree, p.Path, v, !p.Delete) {
			return nil, errProtocol
		}
	}
	next, e := sealDoc(tree.(map[string]any))
	if e != nil {
		return nil, e
	}
	if next.kind != base.kind {
		return nil, errTemplate
	}
	return next, nil
}
func delta(from, to *document) (json.RawMessage, error) {
	if from.kind != to.kind {
		return nil, errTemplate
	}
	changes := differences(from, to)
	if len(changes) > maxChanges {
		return nil, errors.New("单次改动过多，请先保存副本。")
	}
	b, e := json.Marshal(changes)
	if e != nil || len(b) > maxDocument+256*1024 {
		return nil, errDraft
	}
	return b, nil
}
