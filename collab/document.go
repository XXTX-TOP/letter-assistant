package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"reflect"
	"slices"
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
var errAttachment = errors.New("协作附图信息不完整或发生变化，已保留本机稿。请核对格式、大小和点位后重新共享。")
var errTemplate = errors.New("协作期间不能换文种或合同类型，请先结束协作。")

type document struct {
	fields map[string]any
	raw    json.RawMessage
	hash   string
	kind   string
	attach manifest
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
func checkTree(x any, depth int, n *int, parent string) error {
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
			if k == "blocks" && depth != 0 || k == "photos" && (depth != 1 || parent != "sheet") || k == "pics" && (depth != 2 || parent != "blocks") {
				return errAttachment
			}
			if e := checkTree(v, depth+1, n, k); e != nil {
				return e
			}
		}
	case []any:
		if len(q) > 10000 {
			return errDraft
		}
		for _, v := range q {
			if e := checkTree(v, depth+1, n, parent); e != nil {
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

const dispatchKind = "印发通知"

// A view must round-trip before the authority commits it or records an
// inverse. Empty strings and false are edits, not missing fields.
func checkDispatch(data map[string]any) error {
	if _, ok := data["sheet"]; ok {
		return errAttachment
	}
	if _, ok := data["contract"]; ok {
		return errDraftProtocol
	}
	if data["standard"] != "official" || (data["layout"] != "plain" && data["layout"] != "red") || data["number"] != "" {
		return errDraftProtocol
	}
	for _, key := range []string{"issuer", "dept", "date", "attachments", "title", "body", "to"} {
		if _, ok := data[key].(string); !ok {
			return errDraftProtocol
		}
	}
	for _, key := range []string{"rows", "headers"} {
		if _, ok := data[key].([]any); !ok {
			return errDraftProtocol
		}
	}
	if _, ok := data["showDate"].(bool); !ok {
		return errDraftProtocol
	}
	q, ok := data["dispatch"].(map[string]any)
	if !ok || len(q) != 4 {
		return errDraftProtocol
	}
	if _, ok := q["note"].(bool); !ok {
		return errDraftProtocol
	}
	for _, key := range []string{"prefix", "year", "serial"} {
		if _, ok := q[key].(string); !ok {
			return errDraftProtocol
		}
	}
	return nil
}

func sealDoc(data map[string]any) (*document, error) {
	if len(data) == 0 || len(data) > 256 {
		return nil, errDraft
	}
	count := 0
	if e := checkTree(data, 0, &count, ""); e != nil {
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
		if kind == dispatchKind {
			if e := checkDispatch(data); e != nil {
				return nil, e
			}
		}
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
	att, e := inspectAttachments(data)
	if e != nil {
		return nil, e
	}
	b, e := json.Marshal(data)
	if e != nil || len(b) > maxDocument {
		return nil, errDraft
	}
	return &document{data, b, digest(b), kind, att}, nil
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
	// Go's string equality works on whole byte spans on each target.
	// The final byte scan and rune correction preserve the wire offsets.
	limit := min(len(a), len(b))
	i := 0
	if a[:limit] == b[:limit] {
		i = limit
	}
	for i+64 <= limit && a[i:i+64] == b[i:i+64] {
		i += 64
	}
	for i < limit && a[i] == b[i] {
		i++
	}
	for i > 0 && i < len(a) && !utf8.RuneStart(a[i]) {
		i--
	}
	j, k := len(a), len(b)
	for j-i >= 64 && k-i >= 64 && a[j-64:j] == b[k-64:k] {
		j -= 64
		k -= 64
	}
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

// Sealed trees are immutable. Copy exactly the parent collections crossed
// by an edit, once per parent, even for a batch of cells in the same row.
// No path may enclose another edit in a single delta. This makes a packet
// independent of application order and prevents writes through shared nodes.
type edits struct {
	root    map[string]any
	touched map[string]bool // true: complete replacement, false: private container
}

func editTree(d *document) *edits {
	return &edits{maps.Clone(d.fields), make(map[string]bool)}
}
func setChild(parent any, k string, v any, exists bool) bool {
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
func (t *edits) put(path []string, v any, exists bool) bool {
	if len(path) == 0 || len(path) > maxDepth {
		return false
	}
	key := strings.Join(path, "/")
	if _, ok := t.touched[key]; ok {
		return false
	}
	var parent any = t.root
	pos := 0
	for i, k := range path {
		if len(k) == 0 || len(k) > 144 || strings.ContainsAny(k, "/\\") {
			return false
		}
		if i == len(path)-1 {
			t.touched[key] = true
			return setChild(parent, k, v, exists)
		}
		pos += len(k)
		prefix := key[:pos]
		pos++
		leaf, copied := t.touched[prefix]
		if leaf {
			return false
		}
		child, ok := valueAt(parent, path[i:i+1])
		if !ok {
			return false
		}
		if !copied {
			switch p := child.(type) {
			case map[string]any:
				child = maps.Clone(p)
			case []any:
				child = slices.Clone(p)
			default:
				return false
			}
			if !setChild(parent, k, child, true) {
				return false
			}
			t.touched[prefix] = false
		}
		parent = child
	}
	return false
}

// Convert offsets at the editor boundary only. The LAN protocol always
// uses checked UTF-8 byte offsets irrespective of the originating platform.
func (s splice) fromEditor(a string) (splice, bool) {
	if s.Start < 0 || s.End < s.Start || s.End > len(a) {
		return splice{}, false
	}
	pos, units := 0, 0
	advance := func(want int) bool {
		for units < want && pos < len(a) {
			r, n := utf8.DecodeRuneInString(a[pos:])
			pos += n
			units++
			if r >= 0x10000 {
				units++
			}
		}
		return units == want
	}
	if !advance(s.Start) {
		return splice{}, false
	}
	start := pos
	if !advance(s.End) {
		return splice{}, false
	}
	return splice{start, pos, s.Insert}, true
}
func applyPatch(base *document, raw json.RawMessage) (*document, error) {
	return applyChanges(base, raw, false)
}
func applyChanges(base *document, raw json.RawMessage, editor bool) (*document, error) {
	var changes []change
	if base == nil || len(raw) > maxDocument+256*1024 || json.Unmarshal(raw, &changes) != nil || len(changes) == 0 || len(changes) > maxChanges {
		return nil, errProtocol
	}
	tree := editTree(base)
	cost := 0
	for _, p := range changes {
		if len(p.Path) == 0 || len(p.Path) > maxDepth {
			return nil, errProtocol
		}
		var e error
		var v any
		switch {
		case p.Delete && p.Text == nil && len(p.Replace) == 0:
		case !p.Delete && p.Text != nil && len(p.Replace) == 0:
			a, _ := valueAt(base.fields, p.Path)
			s, ok := a.(string)
			if !ok {
				return nil, errProtocol
			}
			cost += len(s)
			if cost > maxDocument*2 {
				return nil, errProtocol
			}
			text := *p.Text
			if editor {
				text, ok = text.fromEditor(s)
				if !ok {
					return nil, errProtocol
				}
			}
			v, ok = text.apply(s)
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
		if !tree.put(p.Path, v, !p.Delete) {
			return nil, errProtocol
		}
	}
	next, e := sealDoc(tree.root)
	if e != nil {
		return nil, e
	}
	if next.attach.layout != base.attach.layout {
		return nil, errAttachment
	}
	if next.kind != base.kind {
		return nil, errTemplate
	}
	return next, nil
}
func delta(from, to *document) (json.RawMessage, error) {
	if from.attach.layout != to.attach.layout {
		return nil, errAttachment
	}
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
