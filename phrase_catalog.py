"""Compile versioned non-factual phrase assets into a minimal offline data table."""
import json
import re
from pathlib import Path

TEXT = re.compile(r"[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+")
PRIVATE = re.compile(r"姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)")
ID = re.compile(r"[a-z]+-\d{2,3}")
ROLES = {
    "函": {"coordination", "suggestion", "problem", "closing"},
    "请示": {"request", "problem", "suggestion", "coordination"},
    "报告": {"report", "problem", "suggestion", "coordination", "closing"},
    "通知": {"notice", "problem"},
    "纪要": {"minutes", "coordination", "suggestion", "problem"},
}
ENTRY = {"id", "text", "kinds", "intent", "placement", "minPrefix", "priority",
         "eligibility", "topics", "scope"}
TOP = {"schema", "edition", "source", "entries", "semanticReviewShortlist", "schemaNotes"}

def unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate phrase field")
        result[key] = value
    return result

def require(condition):
    if not condition:
        raise ValueError("Invalid professional phrase catalog")

def compile_catalog(path, terms_path=None):
    path = Path(path)
    require(path.is_file() and not path.is_symlink() and path.stat().st_size <= 512_000)
    data = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique)
    require(type(data) is dict and set(data) == TOP and data["schema"] == "letter-professional-phrases/v1")
    require(type(data["entries"]) is list and 1 <= len(data["entries"]) <= 512)
    ids, phrases, shortlist, rows = set(), set(), set(), []
    for row in data["entries"]:
        require(type(row) is dict and set(row) == ENTRY)
        ident, phrase, kinds, role, priority = (row[k] for k in ("id", "text", "kinds", "intent", "priority"))
        require(type(ident) is str and ID.fullmatch(ident) and ident not in ids)
        require(type(phrase) is str and 3 <= len(phrase) <= 32 and TEXT.fullmatch(phrase) and not PRIVATE.search(phrase) and phrase not in phrases)
        require(type(kinds) is list and 1 <= len(kinds) <= 5 and all(type(k) is str and k in ROLES for k in kinds))
        require(len(set(kinds)) == len(kinds) and type(role) is str and all(role in ROLES[k] for k in kinds))
        require(type(priority) is int and 0 <= priority <= 10_000 and row["minPrefix"] == 3)
        require(row["scope"] in ("general", "professional") and row["eligibility"] in ("prefix-only", "neutral-request"))
        require(type(row["placement"]) is str and 1 <= len(row["placement"]) <= 80)
        require(type(row["topics"]) is list and 1 <= len(row["topics"]) <= 8 and all(type(t) is str and 1 <= len(t) <= 80 for t in row["topics"]))
        if row["eligibility"] == "neutral-request":
            shortlist.add(ident)
        ids.add(ident)
        phrases.add(phrase)
        rows.append([ident, phrase, kinds, role, priority])
    choices = data["semanticReviewShortlist"]
    require(type(choices) is list and all(type(k) is str for k in choices) and len(choices) == len(shortlist) and set(choices) == shortlist)
    # Only deterministic selector fields travel to the HTML; never inject
    # the semantic shortlist or infer an AI context from placement labels.
    result={"schema": 1, "rows": rows}
    if terms_path is not None:
        result["terms"] = compile_terms(terms_path)
    return result


def compile_terms(path):
    path=Path(path)
    require(path.is_file() and not path.is_symlink() and path.stat().st_size <= 64_000)
    data=json.loads(path.read_text(encoding="utf-8"),object_pairs_hook=unique)
    require(type(data) is dict and set(data)=={"schema","edition","source","entries"} and data["schema"]=="letter-engineering-terms/v1")
    require(type(data["entries"]) is list and 1<=len(data["entries"])<=64)
    anchors,ids,rows=set(),set(),[]
    for row in data["entries"]:
        require(type(row) is dict and set(row)=={"id","anchor","suffix","topic","kinds"})
        ident,anchor,suffix,kinds=(row[k] for k in ("id","anchor","suffix","kinds"))
        require(type(ident) is str and re.fullmatch(r"eng-\d{2,3}",ident) and ident not in ids)
        require(type(anchor) is str and re.fullmatch(r"[\u3400-\u9fff]{2}",anchor) and anchor not in anchors)
        require(type(suffix) is str and re.fullmatch(r"[\u3400-\u9fff]{1,5}",suffix) and not PRIVATE.search(anchor+suffix))
        require(type(kinds) is list and 1<=len(kinds)<=5 and all(type(k) is str and k in ROLES for k in kinds) and len(set(kinds))==len(kinds))
        require(type(row["topic"]) is str and 1<=len(row["topic"])<=30)
        ids.add(ident);anchors.add(anchor);rows.append([anchor,suffix,kinds])
    return rows
