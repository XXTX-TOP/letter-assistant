"""Diagnose one re-opened synthetic copy, without changing the original strict gate."""
import argparse
import json
from pathlib import Path
import sys
from xml.etree import ElementTree as ET
from zipfile import BadZipFile

from word_parts import W, digest, insist, snapshot, text, unpack, xml
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from documents import MAIN, compare, sample


def text_differences(expected, actual, add):
    # Only these two pinned templates use these fixed slots. Do not align
    # arbitrary documents by position after a paragraph has moved.
    old, new = expected["paragraphs"], actual["paragraphs"]
    if len(old) != len(new):
        mismatch = next((i for i,(a,b) in enumerate(zip(old,new),1)
                         if a["text"]!=b["text"] or a["pictures"]!=b["pictures"]),min(len(old),len(new))+1)
        add("paragraph.count",mismatch,wanted=len(old),found=len(new))
        return
    last = len(old)
    positions = {2:"documentType",5:"sender",6:"department",12:"recipient",17:"title",
                 18:"greeting",19:"body",20 if last==21 else 28:"closing"}
    if last==30:
        positions[29]="annex"
        positions.update({i:"photo.caption" for i in (21,23,25,27)})
    for i,(a,b) in enumerate(zip(old,new),1):
        # Preserve all logical breaks. The caller never receives the new text.
        if a["text"]!=b["text"]:
            if i in (3,last):
                sep, names = ("\t",["number","urgency","issueDate"]) if i==3 else (
                    "\n",["issuer","issuer.branch","date"])
                left,right = a["text"].split(sep,2),b["text"].split(sep,2)
                if len(left)!=3 or len(right)!=3:
                    add("metadata.layout" if i==3 else "signature.layout",i)
                else:
                    for name,x,y in zip(names,left,right):
                        if x!=y:
                            add(name,i,breaks=any(c in y for c in "\n\r\v\f\u2028\u2029"))
            else:
                add(positions.get(i,"paragraph.text"),i)
        changes = sorted(k for k in a if k not in {"pictures","text","index"} and a[k]!=b[k])
        if changes:
            add("paragraph.format",i,attributes=changes)


# Compare explicit formatting by character spans, independent of where Word
# happens to split its runs. No inference about installed or substituted fonts.
DIRECT = ("rStyle","rFonts","sz","szCs","b","bCs","i","iCs","u","color","highlight",
          "shd","strike","dstrike","vanish","spacing","position","vertAlign")


def spans(p):
    result={}
    offset=0
    for run in p.iter(W+"r"):
        n=len(text(run))
        if not n:
            continue
        props=run.find(W+"rPr")
        if props is not None:
            for name in DIRECT:
                value=props.find(W+name)
                if value is None:
                    continue
                attrs=sorted(value.attrib.items())
                active=result.setdefault(name,[])
                if active and active[-1][1]==offset and active[-1][2]==attrs:
                    active[-1][1]+=n
                else:
                    active.append([offset,offset+n,attrs])
        offset+=n
    return result


def direct_differences(want, got, add):
    def rows(parts):
        return list(xml(parts[MAIN]).find(W+"body").iter(W+"p"))
    left,right=rows(want),rows(got)
    if len(left)!=len(right):
        return
    for i,(a,b) in enumerate(zip(left,right),1):
        if text(a)!=text(b):
            continue  # A text edit alone can shift the end of a formatted run.
        old,new=spans(a),spans(b)
        changes=sorted(k for k in DIRECT if old.get(k)!=new.get(k))
        if changes:
            add("run.direct",i,attributes=changes)


def visual_differences(expected, actual, add):
    def images(record):
        return [(p["index"],picture) for p in record["paragraphs"] for picture in p["pictures"]]
    a,b=images(expected),images(actual)
    if len(a)!=len(b):
        add("image.count",wanted=len(a),found=len(b))
    for i,((row,x),(pos,y)) in enumerate(zip(a,b)):
        # Position 0 is the header logo, not an attachment.
        if x["sha256"]!=y["sha256"]:
            add("image.orderOrBytes",pos,slot=i)
        if pos!=row or x["emu"]!=y["emu"] or x["floating"]!=y["floating"]:
            add("image.anchorOrSize",pos,slot=i,expectedParagraph=row)
    if expected["tables"]!=actual["tables"]:
        add("table.count",wanted=expected["tables"],found=actual["tables"])
    for key,value in expected["page"].items():
        if value!=actual["page"][key]:
            add("page."+key)


def review(root, key, data):
    insist(key in ("one","four"),"Invalid reference")
    origin=sample(root,key,"original")
    target=sample(root,key,"edited")
    # The target itself must still be exactly the intended date-only edit.
    base=compare(key,origin,target)
    want,got=unpack(target),unpack(data)
    differences=[]
    def add(code,paragraph=None,**meta):
        row={"code":code,**meta}
        if paragraph is not None:
            row["paragraph"]=paragraph
        differences.append(row)

    report={"schema":"la01-saved-copy/1","case":key,"readOnly":True,
            "strictDateOnly":False,"status":"unverified","hostVerified":False,"pages":None,
            "originalSHA256":base["beforeSHA256"],"targetSHA256":base["afterSHA256"],
            "savedSHA256":digest(data),"differences":differences}
    # Only names present in the pinned fixtures may leave this process.
    report["parts"]={"otherExpected":len(want)-1,
                     "otherUnchanged":sum(n!=MAIN and got.get(n)==v for n,v in want.items()),
                     "changed":sorted(n for n in want if n!=MAIN and n in got and want[n]!=got[n]),
                     "missing":sorted(want.keys()-got.keys()),"extraCount":len(got.keys()-want.keys())}
    if report["parts"]["changed"] or report["parts"]["missing"] or report["parts"]["extraCount"]:
        add("package.inventoryOrContent")
    expected=snapshot(target)
    try:
        actual=snapshot(data)
    except (ValueError,TypeError,KeyError,AttributeError,ET.ParseError,RecursionError):
        add("story.unsupported")
        return report
    text_differences(expected,actual,add)
    visual_differences(expected,actual,add)
    if got[MAIN]!=want[MAIN]:
        direct_differences(want,got,add)
    try:
        # Never substitute the semantic comparison for the existing strict one.
        compare(key,origin,data)
        strict=True
    except (ValueError,TypeError,KeyError,AttributeError,IndexError,ET.ParseError):
        strict=False
    if not strict and got[MAIN]!=want[MAIN] and ET.canonicalize(got[MAIN])!=ET.canonicalize(want[MAIN]):
        add("main.xmlDiffersFromTarget")
    if not strict and not differences:
        add("strict.unresolved")
    report["strictDateOnly"]=strict and not differences
    report["status"]="strict-date-only" if report["strictDateOnly"] else "review-required"
    return report


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference",type=Path)
    parser.add_argument("case",choices=("one","four"))
    parser.add_argument("saved",type=Path,help="One synthetic DOCX copy, no launch or write")
    args=parser.parse_args()
    try:
        p=args.saved
        insist(p.is_file() and not p.is_symlink() and p.suffix.lower()==".docx"
               and p.stat().st_size<2_000_000,"Use a small synthetic DOCX")
        result=review(args.reference,args.case,p.read_bytes())
    except (OSError,ValueError,BadZipFile,RuntimeError,ET.ParseError,LookupError):
        print("无法核对该副本，请保留合成原稿与另存件。未回显文件内容。",file=sys.stderr)
        return 1
    print(json.dumps(result,indent=2))
    return 0 if result["strictDateOnly"] else 2


if __name__=="__main__":
    sys.exit(main())
