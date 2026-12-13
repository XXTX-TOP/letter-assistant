package main

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

type event map[string]any
type historyItem struct {
	token    string
	actor    person
	at       time.Time
	when     time.Time
	from, to *document
	paths    [][]string
	cost     int
}
type journal struct {
	items []historyItem
	size  int
	// Encoded deltas include neither old text nor editor-only metadata. Only
	// an already admitted device may resume, and only on this room's chain.
	recent []packet
	bytes  int
}

const historyEntries = 160
const auditBytes = 12 << 20
const replayBytes = 3 << 20

func (j *journal) add(from, to *document, msg packet, ts time.Time) historyItem {
	var changes []struct {
		Path []string `json:"p"`
	}
	_ = json.Unmarshal(msg.Data, &changes)
	item := historyItem{token: msg.Token, actor: *msg.Actor, at: ts, when: ts, from: from, to: to}
	for _, c := range changes {
		item.paths = append(item.paths, c.Path)
	}
	if len(j.items) > 0 {
		prev := j.items[len(j.items)-1]
		if prev.actor.ID == item.actor.ID && len(prev.paths) == 1 && len(item.paths) == 1 &&
			strings.Join(prev.paths[0], "/") == strings.Join(item.paths[0], "/") &&
			ts.Sub(prev.when) >= 0 && ts.Sub(prev.when) < 20*time.Second && ts.Sub(prev.at) < 2*time.Minute && same(prev.to, from) {
			item.at = prev.at
			item.from = prev.from
			j.size -= prev.cost
			j.items = j.items[:len(j.items)-1]
		}
	}
	// Count decoded as well as encoded data conservatively, and drop references
	// to evicted values so the backing slice cannot keep large drafts alive.
	item.cost = 3*(len(item.from.raw)+len(item.to.raw)) + len(item.paths)*64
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
func (j *journal) undo(token, own string, current *document) (*document, []conflict, error) {
	for i := len(j.items) - 1; i >= 0; i-- {
		e := j.items[i]
		if e.token == token && e.actor.ID == own {
			return merge(e.to, e.from, current)
		}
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
	changes := make([]event, 0)
	for i, p := range h.paths {
		if i >= 12 {
			break
		}
		a, b := compareValues(field(h.from.fields, p), field(h.to.fields, p))
		changes = append(changes, event{"name": fieldLabel(p), "before": a, "after": b})
	}
	return event{"token": h.token, "actor": h.actor, "own": h.actor.ID == own, "time": h.when.Local().Format("15:04:05"), "count": len(h.paths), "changes": changes}
}
