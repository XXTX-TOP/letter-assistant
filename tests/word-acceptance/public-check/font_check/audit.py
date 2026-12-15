"""LA-01 read-only embedded-font check for a single synthetic contact letter."""
import argparse
import json
from pathlib import Path
import re
import struct
import sys
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile

from package_fonts import Package, digest, name
from font_roles import usage, SLOTS
from font_bytes import family, require

ROLES = ("title","body","footer")


def validate(policy):
    require(isinstance(policy,dict) and set(policy)<={"expected","allowFallback","sha256","paragraphs"},
            "policy.keys")
    for k in policy:
        require(isinstance(policy[k],dict),"policy.mapping")
    expected = policy.get("expected",{})
    for role,slots in expected.items():
        require(role in ROLES and isinstance(slots,dict) and set(slots)<=set(SLOTS),"policy.slots")
        for label in slots.values():
            name(label)
    allowed = {family(name(k)):family(name(v)) for k,v in policy.get("allowFallback",{}).items()}
    pins = {family(name(k)):v for k,v in policy.get("sha256",{}).items()}
    require(all(re.fullmatch("[0-9a-f]{64}",v) for v in pins.values()),"policy.digest")
    override = {int(k):v for k,v in policy.get("paragraphs",{}).items()}
    require(all(k>0 and v in ("title","body") for k,v in override.items()),"policy.paragraphs")
    return expected,allowed,pins,override


def assess(pkg,row,expected,allowed):
    locations = row.pop("points")
    points = set(locations)
    fields = sorted(row["fields"])
    preferred = expected.get(row["role"],{}).get(row["slot"])
    reasons = []
    row.update(expected=preferred,fields=fields,codepoints=len(points),issues=reasons,
               binding="declared-only",coverage=None,matchedOriginal=False,verifiedFamily=None)
    label = row["declared"]
    if not label:
        row["binding"] = "unresolved"
        reasons.append("run.themeUnresolved" if "/theme:" in row["from"] else "run.noFont")
        return
    chosen = family(preferred or label)
    key = label.casefold()
    face = row["face"]
    entry = pkg.table.get(key)
    if entry is None:
        # English and localized aliases are not the same thing as altName.
        matches = [k for k,r in pkg.table.items() if family(r["name"])==family(label)]
        if len(matches)==1:
            key = matches[0]
            entry = pkg.table[key]
    if family(label)!=chosen and allowed.get(chosen)!=family(label):
        reasons.append("run.unexpectedFamily")
    if not entry:
        reasons.append("font.notEmbedded")
        return
    # Never let a broken explicit binding be rescued by an alternate.
    target = entry
    if not entry["faces"] and entry["alternate"]:
        alternate = pkg.table.get(entry["alternate"].casefold())
        if alternate and alternate["faces"]:
            key, target = entry["alternate"].casefold(),alternate
    row["tableFamily"] = target["name"]
    row["viaAlternate"] = target!=entry
    if not target["faces"]:
        reasons.append("font.notEmbedded")
        return
    actual_face = face
    if face not in target["faces"]:
        reasons.append("font.faceNotEmbedded")
        if "regular" not in target["faces"]:
            return
        actual_face = "regular"
    row["embeddedFace"] = actual_face
    evidence = target["faces"][actual_face]
    row["fontPart"] = evidence["part"]
    row["sha256"] = evidence.get("sha256")
    if evidence["errors"]:
        row["binding"] = "invalid"
        reasons.extend(evidence["errors"])
        return
    font = pkg.faces[key,actual_face]
    row["verifiedFamily"] = target["name"]
    row["subsetDeclared"] = evidence["subsetDeclared"]
    if not evidence["pinned"]:
        reasons.append("font.sourceUnpinned")
    if family(target["name"])!=chosen:
        approved = allowed.get(chosen)==family(target["name"])
        row["binding"] = "intentional-fallback" if approved else "fallback-unconfirmed"
        reasons.append("font.fallbackApproved" if approved else "font.fallbackNotApproved")
    else:
        row["binding"] = "embedded" if actual_face==face else "regular-only"
    coverage = font.coverage(points)
    row["coverage"] = coverage
    if coverage is None or not coverage["complete"]:
        reasons.append("glyph.incomplete")
    if coverage and coverage["missingCount"]:
        reasons.append("glyph.missing")
        coverage["firstOccurrences"] = []
        for code in coverage["missing"]:
            para,run,at,offset = locations[int(code[2:],16)]
            coverage["firstOccurrences"].append({"code":code,"paragraph":para,"run":run,
                "character":at,"utf16Offset":offset})
    if fields and row["slot"]=="ascii":
        # Separate the saved field result from the possible future digits.
        reserve = font.coverage(set(range(48,58)))
        row["pageDigitReserve"] = reserve
        if not reserve or not reserve["complete"] or reserve["missingCount"]:
            reasons.append("glyph.pageDigits")
    if not preferred:
        reasons.append("policy.noExpectation")
    row["matchedOriginal"] = row["binding"]=="embedded" and not reasons


def inspect(data,policy=None):
    """Read a single bytes object. Return no document text, path or font payload."""
    expected,allowed,pins,override = validate({} if policy is None else policy)
    report = {"schema":"la01-font/1","readOnly":True,"docxSHA256":digest(data),
              "hostVerified":False,"wordPages":None,"wpsPages":None,"originalVerified":False,
              "status":"invalid","issues":[],"roles":{},"uses":[]}
    try:
        pkg = Package(data,pins)
        report["fontTable"] = {"part":pkg.table_path, "embedSetting":pkg.embedded,
                               "subsetSetting":pkg.subset,"entries":list(pkg.table.values())}
        report["issues"] = list(dict.fromkeys(pkg.errors))
        rows,excluded = usage(pkg,override)
        report["excludedRuns"] = excluded
        for row in rows:
            assess(pkg,row,expected,allowed)
        report["uses"] = rows
        for key in ROLES:
            group = [r for r in rows if r["role"]==key]
            conditions = list(dict.fromkeys(c for r in group for c in r["issues"]))
            if not group:
                conditions.append("role.unobserved")
            for slot in expected.get(key,{}):
                if not any(r["slot"]==slot for r in group):
                    conditions.append("role.unobserved."+slot)
            report["roles"][key] = {"runs":len({(r["part"],*pos) for r in group for pos in r["runs"]}),
                "issues":conditions,"originalVerified":not conditions and not pkg.errors
                    and all(row["matchedOriginal"] for row in group)}
        if not pkg.errors:
            passed = all(r["originalVerified"] for r in report["roles"].values())
            report["originalVerified"] = passed
            errors = {c for r in rows for c in r["issues"]}
            wrong = errors.intersection({"run.unexpectedFamily","glyph.missing","glyph.pageDigits",
                                         "font.fallbackNotApproved"})
            report["status"] = "verified" if passed else "mismatch" if wrong else "review"
    except (ValueError,ParseError,BadZipFile,RuntimeError,LookupError,struct.error,OverflowError) as e:
        # Do not echo XML, uploaded paths or exception strings into a receipt.
        code = str(e)
        if not isinstance(e,ValueError) or not re.fullmatch(r"[A-Za-z0-9.]{1,64}",code):
            code = "package.unreadable"
        report["issues"].append(code)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("docx",type=Path)
    parser.add_argument("--policy",type=Path,help="Expected roles, allowed substitutes and digests")
    args = parser.parse_args()
    try:
        require(args.docx.is_file() and not args.docx.is_symlink()
                and args.docx.suffix.lower()==".docx" and args.docx.stat().st_size<=64*1024**2,"input")
        policy = None
        if args.policy:
            require(args.policy.is_file() and not args.policy.is_symlink()
                    and args.policy.stat().st_size<=32*1024,"policy")
            policy = json.loads(args.policy.read_bytes())
        result = inspect(args.docx.read_bytes(),policy)
    except (ValueError,OSError,TypeError,AttributeError):
        print("请核对合成 DOCX 和策略文件，未取得有效输入。",file=sys.stderr)
        return 1
    print(json.dumps(result,ensure_ascii=False,indent=2))
    return 0 if result["originalVerified"] else 2


if __name__=="__main__":
    sys.exit(main())
