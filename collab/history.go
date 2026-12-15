package main

import (
	"bytes"
	"encoding/json"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

type event map[string]any
type auditLine struct {
	Name   string `json:"name"`
	Before string `json:"before"`
	After  string `json:"after"`
}
type historyItem struct {
	token            string
	actor            person
	at, when         time.Time
	first, last      uint64
	fromHash, toHash string
	reverse          []change
	lines            []auditLine
	cost             int
	encoded          json.RawMessage
	// Only the end of an interrupted chain needs its own snapshot. Never
	// assign changes from an unobserved disconnect gap to the next editor.
	checkpoint *document
}
type journal struct {
	items []historyItem
	size  int
	// The last agreed draft already belongs to the session. Keep the initial
	// state for the open typing group only, not two full drafts per edit.
	tail, groupBase *document
	// Encoded deltas include neither old text nor editor-only metadata. Only
	// an already admitted device may resume, and only on this room's chain.
	recent []packet
	bytes  int
}

const historyEntries = 160
const auditBytes = 12 << 20
const replayBytes = 3 << 20

func (item *historyItem) capture(path []string, from, to *document) {
	a, b := field(from.fields, path), field(to.fields, path)
	inv := change{Path: path}
	item.cost += 128 + 24*len(path)
	for _, k := range path {
		item.cost += len(k)
	}
	// A short removed substring must never keep a complete source string alive.
	old, first := a.value.(string)
	now, last := b.value.(string)
	switch {
	case !a.set:
		inv.Delete = true
	case first && last:
		diff := span(now, old)
		diff.Insert = strings.Clone(diff.Insert)
		inv.Text = &diff
		item.cost += len(diff.Insert) + 48
	default:
		inv.Replace, _ = json.Marshal(a.value)
		item.cost += cap(inv.Replace)
	}
	item.reverse = append(item.reverse, inv)
	if len(item.lines) < 12 {
		x, y := compareValues(a, b)
		line := auditLine{fieldLabel(path), strings.Clone(x), strings.Clone(y)}
		item.lines = append(item.lines, line)
		// Include space for the lazily cached JSON display. Escaped bytes
		// may occupy up to six times their original length.
		item.cost += 7*(len(line.Name)+len(x)+len(y)) + 192
	}
}
func (j *journal) add(from, to *document, msg packet, ts time.Time) historyItem {
	var paths []struct {
		Path []string `json:"p"`
	}
	_ = json.Unmarshal(msg.Data, &paths)
	item := historyItem{token: msg.Token, actor: *msg.Actor, at: ts, when: ts, first: msg.Rev, last: msg.Rev, toHash: to.hash, cost: 1120}
	if n := len(j.items); n > 0 {
		prev := &j.items[n-1]
		if !same(j.tail, from) {
			prev.checkpoint = j.tail
			extra := 3 * len(j.tail.raw)
			prev.cost += extra
			j.size += extra
		} else if prev.last == msg.Base && prev.actor.ID == item.actor.ID && len(prev.reverse) == 1 && len(paths) == 1 && slices.Equal(prev.reverse[0].Path, paths[0].Path) &&
			ts.Sub(prev.when) >= 0 && ts.Sub(prev.when) < 20*time.Second && ts.Sub(prev.at) < 2*time.Minute {
			item.at = prev.at
			item.first = prev.first
			from = j.groupBase
			j.size -= prev.cost
			j.items = j.items[:n-1]
		}
	}
	j.groupBase = nil
	if len(paths) == 1 {
		j.groupBase = from
	}
	j.tail = to
	item.fromHash = from.hash
	item.reverse = make([]change, 0, len(paths))
	item.lines = make([]auditLine, 0, min(12, len(paths)))
	for _, c := range paths {
		item.capture(c.Path, from, to)
	}
	j.items = append(j.items, item)
	j.size += item.cost
	for len(j.items) > 1 && (len(j.items) > historyEntries || j.size > auditBytes) {
		j.size -= j.items[0].cost
		j.items[0] = historyItem{}
		j.items = j.items[1:]
	}
	j.recent = append(j.recent, msg)
	j.bytes += len(msg.Data) + 400
	for len(j.recent) > 400 || j.bytes > replayBytes {
		j.bytes -= len(j.recent[0].Data) + 400
		j.recent[0] = packet{}
		j.recent = j.recent[1:]
	}
	return item
}

// Only an exact retransmission of a retained, authenticated change is a
// duplicate. A revision number on its own never proves a match. The bounded
// journal is already in memory; the normal forward path does not scan it.
func (j *journal) duplicate(m packet) bool {
	if m.Actor == nil || m.Actor.Applied != nil {
		return false
	}
	for i := len(j.recent) - 1; i >= 0; i-- {
		old := j.recent[i]
		if old.Rev == m.Rev {
			return old.Actor != nil && *old.Actor == *m.Actor && old.Type == m.Type && old.Base == m.Base &&
				old.Time == m.Time && old.Token == m.Token && old.Hash == m.Hash && old.Result == m.Result &&
				bytes.Equal(old.Data, m.Data)
		}
		if old.Rev < m.Rev {
			break
		}
	}
	return false
}

func (j *journal) since(base uint64, hash string, rev uint64, now string) ([]packet, bool) {
	if base == rev {
		return nil, hash == now
	}
	for i, m := range j.recent {
		if m.Base == base && m.Hash == hash && len(j.recent)-i <= 64 {
			return j.recent[i:], true
		}
	}
	return nil, false
}

// Rewind through private copy-on-write paths. Only the two endpoints are
// serialized and verified; intermediate states are never published.
func (h *historyItem) rewind(fields map[string]any) (map[string]any, error) {
	tree := editTree(&document{fields: fields})
	for _, r := range h.reverse {
		var v any
		switch {
		case r.Delete:
			// An added and immediately removed field can group into a no-op.
			if _, ok := valueAt(fields, r.Path); !ok {
				continue
			}
		case r.Text != nil:
			raw, _ := valueAt(fields, r.Path)
			str, ok := raw.(string)
			if !ok {
				return nil, errProtocol
			}
			if v, ok = r.Text.apply(str); !ok {
				return nil, errProtocol
			}
		default:
			var err error
			v, err = parseJSON(r.Replace)
			if err != nil {
				return nil, errProtocol
			}
		}
		if !tree.put(r.Path, v, !r.Delete) {
			return nil, errProtocol
		}
	}
	return tree.root, nil
}
func (j *journal) undo(token, own string, current *document) (*document, []conflict, error) {
	index := -1
	for i := len(j.items) - 1; i >= 0; i-- {
		h := &j.items[i]
		if h.token == token && h.actor.ID == own {
			index = i
			break
		}
	}
	if index < 0 || j.tail == nil {
		return nil, nil, errProtocol
	}
	end := index
	for end < len(j.items)-1 && j.items[end].checkpoint == nil {
		end++
	}
	start := j.items[end].checkpoint
	if start == nil {
		start = j.tail
	}
	fields := start.fields
	hash := start.hash
	for i := end; i >= index; i-- {
		h := &j.items[i]
		if h.toHash != hash {
			return nil, nil, errProtocol
		}
		before, e := h.rewind(fields)
		if e != nil {
			return nil, nil, e
		}
		if i == index {
			changed, e := sealDoc(fields)
			if e != nil || changed.hash != h.toHash {
				return nil, nil, errProtocol
			}
			original, e := sealDoc(before)
			if e != nil || original.hash != h.fromHash {
				return nil, nil, errProtocol
			}
			return merge(changed, original, current)
		}
		fields, hash = before, h.fromHash
	}
	return nil, nil, errProtocol
}

var fieldNames = map[string]string{
	"blocks": "附页", "caption": "照片说明", "trade": "专业", "drawing": "图纸名称", "problem": "问题", "advice": "建议",
	"body": "正文", "subject": "主题", "title": "标题", "to": "收文对象", "host": "主持人", "date": "日期", "theme": "议题", "signDate": "落款日期",
	"venue": "会议地点", "seq": "编号", "number": "文件编号", "level": "紧急程度", "attendees": "参会人员", "excused": "请假人员", "clock": "时间",
	"agent": "经办人", "receiver": "收件人", "org": "公司", "branch": "分公司", "dept": "部门", "closing": "结语", "issuer": "署名单位",
	"attachment": "附件说明", "attachments": "附件说明", "embed": "嵌入字体", "pageStyle": "页码样式", "afterTable": "表后说明", "contact": "联系人",
	"rows": "明细", "headers": "表头", "typography": "文字样式", "marks": "文字标记", "daily": "整改日报", "sheet": "记录表", "contract": "合同", "request": "请示",
	"rect": "整改通知", "job": "维改进度", "homes": "累计户数", "total": "累计问题", "closed": "累计销项", "full": "整户销项", "project": "项目", "day": "日期", "month": "月份",
	"entries": "记录", "place": "地点", "area": "范围", "days": "工作日期", "workers": "保养人", "company": "单位", "summary": "汇总", "description": "情况描述",
	"urgentUnits": "加急户", "room": "房号", "pending": "未整改内容", "count": "问题数", "trades": "专业整改", "progress": "进度",
	"workRates": "单位工种销项", "urgentHomes": "加急户数", "urgentFull": "加急整户销项", "urgentTotal": "加急问题", "urgentClosed": "加急销项",
	"soldTotal": "已售问题", "soldClosed": "已售销项", "unsoldTotal": "未售问题", "unsoldClosed": "未售销项", "salesAuto": "按销售状态汇总",
	"firms": "协调单位", "issues": "问题明细", "previous": "上日数据", "omitCoordination": "略去协调栏", "areas": "维改板块",
	"employee": "员工姓名", "employeeId": "工号", "department": "部门", "detail": "事项说明", "target": "约谈对象", "issue": "约谈事项",
}

func fieldLabel(path []string) string {
	if len(path) == 0 {
		return "整份文稿及格式"
	}
	parts := make([]string, len(path))
	for i, k := range path {
		if v := fieldNames[k]; v != "" {
			parts[i] = v
		} else if n, e := strconv.Atoi(k); e == nil && n >= 0 && n < 10000 {
			parts[i] = "第" + strconv.Itoa(n+1) + "项"
		} else {
			parts[i] = shorten(k, 40)
		}
	}
	return strings.Join(parts, " · ")
}

// Show context around the first changed character, including edits far
// below the first page of the document.
func compareValues(a, b fieldValue) (string, string) {
	x, ax := a.value.(string)
	y, by := b.value.(string)
	if !ax || !by || len(x)+len(y) < 300 {
		return show(a, 180), show(b, 180)
	}
	diff := span(x, y)
	start := diff.Start
	// Only 35 preceding characters are visible. Do not allocate an entire
	// rune array for a one-character edit at the end of a long report.
	left := start
	for count := 0; count < 35 && left > 0; count++ {
		_, size := utf8.DecodeLastRuneInString(x[:left])
		left -= size
	}
	prefix := x[left:start]
	if left > 0 {
		prefix = "…" + prefix
	}
	return prefix + shorten(x[start:], 125), prefix + shorten(y[start:], 125)
}
func (h historyItem) display(own string) event {
	return event{"token": h.token, "actor": h.actor, "own": h.actor.ID == own, "time": h.when.Local().Format("2006-01-02 15:04:05"),
		"first": h.first, "last": h.last, "count": len(h.reverse), "changes": h.lines}
}
