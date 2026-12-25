"""Build/verify the versioned public low-priority office terminology catalog.
No network, user files, arbitrary source formats, or product text is consumed.
Generator reads exactly the four pinned public data files in an explicit directory.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re

SCHEMA = "letter-general-office-lexicon/v1"
SOURCE_SCHEMA = "letter-general-office-source/v1"
THU_REV = "a30ce79d895d01ab5132a5c74c29703ff7efb4cc"
STD_REV = "4c264df48ed5f2164f0acdbb57ba68e1895669e7"
DOMAINS = frozenset("电力工程 工程结构 暖通空调 建筑与结构 建筑门窗 供热 地基基础 建筑部件与构件 室内装修 建筑防护 通用空间 给水排水 弱电工程 屋面工程 住宅建筑 城市排水工程 城市给水工程 城市燃气工程 风景园林 工程造价 设计管理与控制 建设程序与设计依据 生态环境保护工程 公用设施 城市绿地系统 绿色建筑 建筑节能 既有建筑与文物保护 竖向规划和工程管线综合 安全保卫工程 工程测量 工程抗震 建材工程 装配式建筑 土石方工程 环保、节能、安全 城市防灾 建筑设计 电子工程 建设信息技术".split())
TERM = re.compile(r"[\u3400-\u9fff]{2,8}")
STANDARD = re.compile(r"(?:GB(?:/T)?|CJJ/T|JGJ/T) [0-9]{3,6}-[0-9]{4}")
CLAUSE = re.compile(r"[0-9]+(?:\.[0-9]+){1,5}")
# Restrict irrelevant or sensitive names/technical domains conservatively.
# This is not a personal-name recognizer, nor is the corpus a verified
# current-law source. A termbank OCR token remains an unverified candidate.
DENY = re.compile(r"枪|炮|导弹|炸弹|爆破|武器|军事|作战|核反应|核能|核电|核燃料|核弹|放射|人名|地名|身份证|公安|中共|共产党|习近平|北京|上海|天津|重庆|长沙|武汉|南京|广州|深圳|中国|中华人民共和国|台湾|香港|澳门|某某|某地区|有限公司|集团|委员会|管理局|人民政府|国家机关")
ATTRIBUTION = {
    "thuocl": "THUOCL (THU Open Chinese Lexicon), Copyright (c) 2018 THUNLP; https://github.com/thunlp/THUOCL",
    "standards": "Chinese Standards Bilingual Term Bank by Bancheng Fengyu (banchengfengyu-maker); https://github.com/banchengfengyu-maker/chinese-standards-termbank"
}
CATEGORIES = ("IT", "caijing", "law")
ROOT = Path(__file__).resolve().parent / "data" / "general-office-lexicon"


def git_blob(raw):
    return hashlib.sha1(f"blob {len(raw)}\0".encode("ascii") + raw).hexdigest()


def checked_file(path, spec):
    if path.is_symlink() or not path.is_file() or path.stat().st_size != spec["bytes"]:
        raise ValueError("missing, linked or resized public source")
    raw = path.read_bytes()
    if (len(raw) != spec["bytes"] or hashlib.sha256(raw).hexdigest() != spec["sha256"] or
            git_blob(raw) != spec["git_blob_sha1"]):
        raise ValueError("public source identity mismatch")
    return raw


def manifest(data):
    m = json.loads((data / "manifest.json").read_text(encoding="utf-8"))
    if (m["schema"] != SOURCE_SCHEMA or m["thuocl"]["revision"] != THU_REV or
            m["standards"]["revision"] != STD_REV or
            [(s["category"], s["name"]) for s in m["thuocl"]["files"]] !=
            [(c, f"THUOCL_{c}.txt") for c in CATEGORIES] or
            m["standards"]["file"]["name"] != "standard_terms_all.jsonl"):
        raise ValueError("unexpected source manifest")
    for fname, source in [("LICENSE-THUOCL.txt", "thuocl"), ("LICENSE-Standards.txt", "standards")]:
        license_text = (data / fname).read_bytes()
        if git_blob(license_text) != m[source]["licenseGitBlob"]:
            raise ValueError("source license identity mismatch")
    return m


def approved_pairs(data):
    rows = []
    for line in (data / "approved.tsv").read_text(encoding="utf-8").splitlines():
        parts = line.split("\t")
        if (len(parts) != 2 or parts[0] not in CATEGORIES or
                not TERM.fullmatch(parts[1]) or DENY.search(parts[1])):
            raise ValueError("invalid approved public term")
        rows.append(tuple(parts))
    if rows != sorted(set(rows)) or len(rows) > 2000:
        raise ValueError("unbounded, duplicate or unsorted approved terms")
    return rows


def thuocl_records(raw):
    records = {}
    count = invalid = 0
    for line in raw.decode("utf-8-sig").splitlines():
        if not line.strip():
            continue
        count += 1
        parts = line.split("\t")
        if len(parts) != 2 or not parts[0].strip() or not re.fullmatch("[0-9]+", parts[1].strip()):
            invalid += 1
            continue
        word, df = parts[0].strip(), int(parts[1].strip())
        records.setdefault(word, []).append(df)
    return count, invalid, records


def safe_standard_row(row):
    # No definitions, translations, raw filenames, source_ref, instructions
    # or arbitrary data are copied. English and confidence only act as basic
    # OCR sanity gates; score is upstream metadata, not legal confirmation.
    word = row["zh"].strip()
    en = row["en"]
    code = row["standard_code"]
    title = row["source_name"]
    clause = row["clause"]
    domain = row["domain"]
    if (domain not in DOMAINS or not STANDARD.fullmatch(code) or
            not title.startswith(code + " ") or len(title) > 96 or
            not re.fullmatch(r"[A-Za-z0-9/\-\u3400-\u9fff ]+", title) or
            not TERM.fullmatch(word) or DENY.search(word) or
            not CLAUSE.fullmatch(clause) or
            not 2 <= len(en) <= 100 or not re.search("[A-Za-z]", en) or
            re.search(r"GB\s*/?\s*T?\s*[0-9]|[\u3400-\u9fff]", en) or
            type(row["trust_score"]) is not int or row["trust_score"] < 400):
        return None
    return word, code, title, domain, clause


def encode_catalog(obj):
    return (json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")


def generate(data, source_dir):
    m = manifest(data)
    approved = approved_pairs(data)
    terms = {}
    for spec in m["thuocl"]["files"]:
        category = spec["category"]
        count, invalid, records = thuocl_records(checked_file(source_dir / spec["name"], spec))
        if (count, len(records), invalid) != (spec["rows"], spec["validUnique"], spec["malformed"]):
            raise ValueError("source row count mismatch")
        for cat, word in approved:
            if cat != category:
                continue
            df = records.get(word)
            if not df or len(df) != 1 or df[0] <= 0:
                raise ValueError("approved term missing or ambiguous")
            terms.setdefault(word, [[], []])[0].append([category, df[0]])

    spec = m["standards"]["file"]
    rows = [json.loads(line) for line in checked_file(source_dir / spec["name"], spec).decode("utf-8").splitlines() if line.strip()]
    if (len(rows), len({r["zh"] for r in rows}), len({r["domain"] for r in rows}),
            len({r["source_name"] for r in rows})) != (spec["rows"], spec["uniqueZh"], spec["domains"], spec["sources"]):
        raise ValueError("engineering source counts mismatch")
    standard_names = {}
    refs = {}
    for row in rows:
        selected = safe_standard_row(row)
        if selected is None:
            continue
        word, code, title, domain, clause = selected
        if code in standard_names and standard_names[code] != title:
            raise ValueError("ambiguous source standard")
        standard_names[code] = title
        refs.setdefault(word, set()).add((code, domain, clause))
    standard_codes = sorted(standard_names)
    domains = sorted({r[1] for entries in refs.values() for r in entries})
    for word, found in refs.items():
        terms.setdefault(word, [[], []])[1].extend(
            [standard_codes.index(code), domains.index(domain), clause] for code, domain, clause in sorted(found)
        )
    return {
        "schema": SCHEMA,
        "thuoclRevision": THU_REV, "standardsRevision": STD_REV,
        "standards": [[c, standard_names[c]] for c in standard_codes], "domains": domains,
        "terms": [[w, sorted(v[0]), v[1]] for w, v in sorted(terms.items())],
    }


def compile_general_catalog(data):
    """Build-time fail-closed validation of the small derived catalog."""
    m = manifest(data)
    raw = (data / "catalog.json").read_bytes()
    if len(raw) > 750000 or hashlib.sha256(raw).hexdigest() != m.get("catalog_sha256"):
        raise ValueError("derived public catalog identity mismatch")
    catalog = json.loads(raw)
    if (set(catalog) != {"schema", "thuoclRevision", "standardsRevision", "standards", "domains", "terms"} or
            catalog["schema"] != SCHEMA or catalog["thuoclRevision"] != THU_REV or catalog["standardsRevision"] != STD_REV or
            not 1 <= len(catalog["terms"]) <= 10000 or len(catalog["standards"]) > 32 or len(catalog["domains"]) > 94):
        raise ValueError("invalid derived catalog schema")
    standards = catalog["standards"]
    domains = catalog["domains"]
    if (standards != sorted(standards) or len({s[0] for s in standards}) != len(standards) or
            domains != sorted(set(domains)) or any(domain not in DOMAINS for domain in domains)):
        raise ValueError("invalid standard provenance")
    for code, title in standards:
        if (not STANDARD.fullmatch(code) or not title.startswith(code + " ") or len(title) > 96 or
                not re.fullmatch(r"[A-Za-z0-9/\-\u3400-\u9fff ]+", title)):
            raise ValueError("invalid source title")
    seen = []
    actual_pairs = []
    for term, thu, std in catalog["terms"]:
        if not TERM.fullmatch(term) or DENY.search(term) or not (thu or std) or len(thu)>3 or len(std)>32:
            raise ValueError("unsafe term or provenance")
        seen.append(term)
        for cat, df in thu:
            if cat not in CATEGORIES or type(df) is not int or not 0 < df <= 10**9:
                raise ValueError("bad source DF")
            actual_pairs.append((cat, term))
        for source, field, clause in std:
            if (type(source) is not int or type(field) is not int or not 0 <= source < len(standards) or
                    not 0 <= field < len(domains) or not CLAUSE.fullmatch(clause)):
                raise ValueError("bad standard reference")
    if seen != sorted(set(seen)) or sorted(actual_pairs) != approved_pairs(data):
        raise ValueError("catalog words not unique or approval mismatched")
    # Preserve the complete license notices and explicit attribution in every
    # distributed editor HTML, not only in the repository.
    return {
        "schema": SCHEMA,
        "words": "\n".join(seen),
        "attribution": ATTRIBUTION,
        "licenses": [(data / f).read_text(encoding="utf-8") for f in ("LICENSE-THUOCL.txt", "LICENSE-Standards.txt")],
        "sourceRevisions": [THU_REV, STD_REV],
        # Source summary/links are retained; exact per-word mapping is a
        # separate versioned catalog.json, not another live runtime object.
        "standardSources": standards,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-dir", required=True, type=Path)
    parser.add_argument("--data-dir", type=Path, default=ROOT)
    parser.add_argument("--check", action="store_true", help="compare regenerated bytes; never overwrite")
    args = parser.parse_args()
    result = encode_catalog(generate(args.data_dir, args.source_dir))
    if args.check:
        compile_general_catalog(args.data_dir)
        if result != (args.data_dir / "catalog.json").read_bytes():
            raise SystemExit("derived catalog differs from fixed sources")
        print("Exact fixed-source general lexicon regeneration PASS")
    else:
        import sys
        sys.stdout.buffer.write(result)

if __name__ == "__main__":
    main()
