"""Compile an independent original, neutral completion-only catalog."""
import json
import re
from pathlib import Path

SCHEMA = "letter-original-completion/v1"
PACKED_SCHEMA = "letter-original-completion/packed-v2"
SHARDED_SCHEMA = "letter-original-completion/packed-v3"
WORD_WIDTH, PHRASE_WIDTH = 8, 33
MAX_WORDS, MAX_PHRASES, MAX_PHRASE_RECORDS, MAX_ANCHORS = 2048, 768, 3072, 64
# Legacy caps remain unchanged. Expanded data uses bounded physical pages,
# never one unbounded global table. Widths and maximum page counts are fixed.
WORD_PAGE_SIZE, PHRASE_PAGE_SIZE = 2048, 1024
MAX_WORD_PAGES, MAX_PHRASE_PAGES = 4, 8
MAX_SHARDED_WORDS, MAX_SHARDED_PHRASES = WORD_PAGE_SIZE * MAX_WORD_PAGES, 2048
MAX_SHARDED_RECORDS = PHRASE_PAGE_SIZE * MAX_PHRASE_PAGES
MAX_SOURCE, MAX_SHARDED_SOURCE = 480_000, 1_200_000
# Independent packed byte ceiling even if each page/count limit is satisfied.
MAX_SHARDED_UNITS = 160_000
CODES = {"函":"0","请示":"1","报告":"2","通知":"3","纪要":"4"}
TEXT = re.compile(r"[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+")
HAN = re.compile(r"[\u3400-\u9fff]+")
PRIVATE = re.compile(r"姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|账号|账户|密码|密钥|金额|单价|银行卡|合同编号|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)")
ROLES = {'函': {'coordination','suggestion','problem','closing'},
         '请示': {'request','problem','suggestion','coordination'},
         '报告': {'report','problem','suggestion','coordination','closing'},
         '通知': {'notice','problem'}, '纪要': {'minutes','coordination','suggestion','problem'}}

def require(ok):
    if not ok:
        raise ValueError("Invalid original completion catalog")

def unique(pairs):
    out = {}
    for key, value in pairs:
        require(key not in out)
        out[key] = value
    return out

def compile_original(path, general_data, existing_phrases, *, allow_sharded=True):
    path = Path(path)
    require(path.is_file() and not path.is_symlink() and path.stat().st_size <= (MAX_SHARDED_SOURCE if allow_sharded else MAX_SOURCE))
    raw = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique)
    require(type(raw) is dict and set(raw) == {'schema','edition','source','words','phrases','anchors'}
            and raw['schema']==SCHEMA and all(type(raw[k]) is str and 1<=len(raw[k])<=150 for k in ('edition','source')))
    for name, cap in [('words',MAX_SHARDED_WORDS if allow_sharded else MAX_WORDS),('phrases',MAX_SHARDED_PHRASES if allow_sharded else MAX_PHRASES),('anchors',MAX_ANCHORS)]:
        require(type(raw[name]) is list and 0<len(raw[name])<=cap)
    old_words = set(general_data['words'].splitlines())
    old_phrases = {r[1] for r in existing_phrases['rows']}
    old_anchors = {r[0] for r in existing_phrases['terms']}
    words, phrases, anchors, seen, seen_anchors = [], [], [], set(), set()
    for row in raw['words']:
        require(type(row) is dict and set(row)=={'term','domain'})
        text=row['term']
        require(type(text) is str and 3<=len(text)<=8 and HAN.fullmatch(text) and not PRIVATE.search(text)
                and text not in seen and text not in old_words)
        require(type(row['domain']) is str and 1<=len(row['domain'])<=30)
        seen.add(text); words.append(text)
    require(words==sorted(words))
    for row in raw['phrases']:
        require(type(row) is dict and set(row)=={'phrase','kinds','role','topic'})
        text=row['phrase']; kinds=row['kinds']; role=row['role']
        require(type(text) is str and 6<=len(text)<=32 and TEXT.fullmatch(text) and not PRIVATE.search(text)
                and text[-1] in '。；：，' and text not in seen and text not in old_phrases)
        require(type(kinds) is list and 1<=len(kinds)<=5 and all(type(k) is str and k in ROLES for k in kinds)
                and len(kinds)==len(set(kinds)) and type(role) is str and all(role in ROLES[k] for k in kinds))
        require(type(row['topic']) is str and 1<=len(row['topic'])<=30)
        seen.add(text); phrases.append([text,kinds])
    for row in raw['anchors']:
        require(type(row) is dict and set(row)=={'anchor','suffixes','topic'})
        key=row['anchor']; opts=row['suffixes']
        require(type(key) is str and 1<=len(key)<=2 and HAN.fullmatch(key) and key not in seen_anchors and key not in old_anchors)
        require(type(opts) is list and (2 if len(key)==1 else 1)<=len(opts)<=5
                and all(type(s) is str and 1<=len(s)<=5 and HAN.fullmatch(s) and not PRIVATE.search(key+s) for s in opts))
        require(len(set(opts))==len(opts) and type(row['topic']) is str and 1<=len(row['topic'])<=30)
        seen_anchors.add(key);anchors.append([key,opts])
    records = sorted(CODES[k] + text for text,kinds in phrases for k in kinds)
    require(len(records) <= (MAX_SHARDED_RECORDS if allow_sharded else MAX_PHRASE_RECORDS) and len(records)==len(set(records)))
    # Fixed-width BMP-only records provide binary-search access without
    # materializing thousands of JS strings/arrays/Maps at startup. Space is
    # padding only (source regex excludes it), never part of a record.
    legacy = len(words) <= MAX_WORDS and len(phrases) <= MAX_PHRASES and len(records) <= MAX_PHRASE_RECORDS
    if not legacy:
        require(allow_sharded and len(words)*WORD_WIDTH + len(records)*PHRASE_WIDTH <= MAX_SHARDED_UNITS)
        def pages(items,width,size):
            return [''.join(v.ljust(width) for v in items[i:i+size]) for i in range(0,len(items),size)]
        return {'schema':SHARDED_SCHEMA,
                'wordCount':len(words),'wordPages':pages(words,WORD_WIDTH,WORD_PAGE_SIZE),
                'phraseCount':len(phrases),'phraseRecordCount':len(records),
                'phrasePages':pages(records,PHRASE_WIDTH,PHRASE_PAGE_SIZE),'anchors':anchors}
    # In particular, larger source padding never bypasses legacy size cap.
    require(path.stat().st_size <= MAX_SOURCE)
    return {'schema':PACKED_SCHEMA,
            'wordCount':len(words),'wordTable':''.join(w.ljust(WORD_WIDTH) for w in words),
            'phraseCount':len(phrases),'phraseRecordCount':len(records),
            'phraseTable':''.join(r.ljust(PHRASE_WIDTH) for r in records),'anchors':anchors}

