"""Single synthetic fixture in memory. Neither writes fonts nor launches Office."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import argparse
import json
from zipfile import ZipFile, ZipInfo

from audit import inspect
from font_bytes import KNOWN, decode
from package_fonts import REL, CT, R, W, OBF, MIME, TYPE

GUID = "{6AA95213-2C57-43A5-BFEC-6071388A3391}"
DEMO = "Letter Fang"
ROOT = Path(__file__).resolve().parents[4]
MAX = 50_000_000


def donor(path):
    """Use only the pinned public Letter Fang, never the machine font catalog."""
    if path.suffix.lower()==".docx":
        with ZipFile(path) as doc:
            part="word/fonts/font1.odttf"
            if doc.getinfo(part).file_size>MAX:
                raise ValueError("Unexpected fixture")
            data=decode(doc.read(part),"{1E66E4F0-2C57-43A5-BFEC-6071388A3391}")
    else:
        if path.stat().st_size>MAX:
            raise ValueError("Unexpected fixture")
        data=path.read_bytes()
    if sha256(data).hexdigest()!=KNOWN[DEMO]:
        raise ValueError("Only the public release fixture is accepted")
    return decode(data,GUID)


def policy(label):
    return {"expected":{"title":{"eastAsia":label},"body":{"eastAsia":label},
                        "footer":{"eastAsia":label,"ascii":label}}}


def relationships(*items):
    links = "".join(f'<Relationship Id="{kind}" Type="{TYPE}{kind}" Target="{target}"/>'
                    for kind,target in items)
    return f'<Relationships xmlns="{REL[1:-1]}">{links}</Relationships>'


def fixture(embedded, label=DEMO, table_label=DEMO, digits=DEMO, extra="", theme=False,
            broken="", bold=False, rare="", alias=False):
    ns=f'xmlns:w="{W[1:-1]}" xmlns:r="{R[1:-1]}"'
    root=f'<w:document {ns}><w:body>'
    title_font = f'<w:rFonts w:eastAsia="{label}"/>' if not theme else (
        f'<w:rFonts w:eastAsia="wrong-literal" w:eastAsiaTheme="majorEastAsia"/>')
    doc=root+f'''<w:p><w:r><w:rPr>{title_font}{'<w:b/>' if bold else ''}</w:rPr>
      <w:t>工作联系函</w:t></w:r></w:p>
      <w:p><w:pPr><w:pStyle w:val="Body"/><w:rPr><w:rFonts w:eastAsia="not-a-text-run"/></w:rPr></w:pPr>
      <w:r><w:rPr><w:rFonts w:ascii="unrelated"/></w:rPr><w:t>合成正文{rare}</w:t></w:r>
      <w:r><w:rPr><w:rStyle w:val="Mark"/></w:rPr><w:t>合</w:t></w:r>{extra}</w:p>
      <w:sectPr><w:footerReference r:id="footer" w:type="default"/></w:sectPr>
      </w:body></w:document>'''
    styles=f'''<w:styles {ns}>
      <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:eastAsia="{label}"/></w:rPr></w:rPrDefault></w:docDefaults>
      <w:style w:type="paragraph" w:styleId="Base"><w:rPr><w:rFonts w:eastAsia="{label}"/></w:rPr></w:style>
      <w:style w:type="paragraph" w:styleId="Body"><w:basedOn w:val="Base"/></w:style>
      <w:style w:type="character" w:styleId="Mark"><w:rPr><w:rFonts w:eastAsia="{label}"/></w:rPr></w:style>
      <w:style w:type="paragraph" w:styleId="End"><w:rPr><w:rFonts w:ascii="{digits}"/></w:rPr></w:style>
      </w:styles>'''
    if broken=="cycle":
        styles=styles.replace('w:val="Base"','w:val="Body"')
    footer=f'''<w:ftr {ns}><w:p><w:pPr><w:pStyle w:val="End"/></w:pPr><w:r><w:t>第</w:t></w:r>
      <w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple>
      <w:r><w:t>页</w:t></w:r></w:p></w:ftr>'''
    links=[("styles","styles.xml"),("settings","settings.xml"),("footer","footer1.xml")]
    parts={"word/document.xml":doc,"word/styles.xml":styles,"word/footer1.xml":footer,
           "_rels/.rels":relationships(("officeDocument","word/document.xml"))}
    if theme and broken!="noTheme":
        links.append(("theme","theme/theme1.xml"))
        parts["word/theme/theme1.xml"]=f'''<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
         <a:themeElements><a:fontScheme><a:majorFont><a:ea typeface=""/>
         <a:font script="Hans" typeface="{label}"/></a:majorFont></a:fontScheme></a:themeElements></a:theme>'''
    settings='<w:themeFontLang w:eastAsia="zh-CN"/>'
    types=f'''<Types xmlns="{CT[1:-1]}"><Default Extension="xml" ContentType="application/xml"/>
        <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
        <Override PartName="/word/document.xml" ContentType="{MIME}document.main+xml"/>
        <Override PartName="/word/settings.xml" ContentType="{MIME}settings+xml"/>
        <Override PartName="/word/styles.xml" ContentType="{MIME}styles+xml"/>
        <Override PartName="/word/footer1.xml" ContentType="{MIME}footer+xml"/>'''
    if embedded is not None:
        if broken!="orphan":
            links.append(("fontTable","fontTable.xml"))
        if broken!="off":
            settings+="<w:embedTrueTypeFonts/>"
        types+=f'<Override PartName="/word/fontTable.xml" ContentType="{MIME}fontTable+xml"/>'
        types+=f'<Default Extension="odttf" ContentType="{OBF if broken!="mime" else "application/xml"}"/>'
        alt=f'<w:font w:name="{label}"><w:altName w:val="{table_label}"/></w:font>' if alias else ""
        key=GUID if broken!="key" else GUID.replace("A","B")
        parts["word/fontTable.xml"]=f'''<w:fonts {ns}>{alt}<w:font w:name="{table_label}">
          <w:embedRegular r:id="font" w:fontKey="{key}" w:subsetted="0"/></w:font></w:fonts>'''
        dest="fonts/font1.odttf" if broken!="target" else "fonts/absent.odttf"
        parts["word/_rels/fontTable.xml.rels"]=relationships(("font",dest))
        parts["word/fonts/font1.odttf"]=embedded
    parts["word/settings.xml"]=f'<w:settings {ns}>{settings}</w:settings>'
    parts["word/_rels/document.xml.rels"]=relationships(*links)
    parts["[Content_Types].xml"]=types+"</Types>"
    temp=BytesIO()
    with ZipFile(temp,"w") as z:
        for key,data in parts.items():
            z.writestr(ZipInfo(key),data)
    return temp.getvalue()


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case",choices=("exact","authorized","wrong-name"))
    parser.add_argument("donor",type=Path,nargs="?",default=ROOT/"fonts"/"LetterFang.ttf")
    args=parser.parse_args()
    raw=donor(args.donor)
    label=DEMO if args.case=="exact" else "仿宋_GB2312"
    data=fixture(raw,label=label,digits=label,alias=args.case=="authorized",
                 table_label=label if args.case=="wrong-name" else DEMO)
    chosen=policy(label)
    if args.case!="exact":
        chosen["allowFallback"]={label:DEMO}
    result=inspect(data,chosen)
    print(json.dumps(result,ensure_ascii=False,indent=2))
    raise SystemExit(0 if result["originalVerified"] else 2)
