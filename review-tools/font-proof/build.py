"""Build a Pages-only file from the immutable v1.6.11 web artifact. No network."""
import argparse
import hashlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
DIST = HERE.parents[1] / "dist"
BASE_SHA = "65f89d2516a87edc756976c37ec7b56032cca025b5b006183b2a318d890ae966"


def original_reader(edit):
    # Preserve existing style inheritance, theme, rel, CRC and MIME checks.
    edit("const embeddedFaces={};", "const embeddedFaces={},refs={};")
    edit("?'subset':'full';\n   }\n   let alternate=attr(child(item",
         """?'subset':'full';
    refs[face]={path:file.path,key:guid,subset:embeddedFaces[face]==='subset'};
   }
   let alternate=attr(child(item""")
    edit("const result={alternate,embeddedFaces};", "const result={alternate,embeddedFaces,refs};")
    edit("const result=[];\n  for(const row of used.values()){\n"
         "   const {alternate,embeddedFaces}=declaration(row.name),applied=[...row.faces];",
         """const result=[],proof=pageFontIdentity.original(declaration,pageFontIdentity.reader(pkg),check);
  for(const row of used.values()){
   const {alternate,embeddedFaces:declaredFaces}=declaration(row.name),applied=[...row.faces];
   const {faces:embeddedFaces,checks}=await proof(row.name);
   const backup=alternate?await proof(alternate):{faces:{},checks:[]};
   const identity=checks.concat(backup.checks.map(item=>({...item,alternate:true})));
   if(identity.some(item=>item.state!=='matched'))incomplete=true;""")
    edit("const alternateEmbedded=alternate&&declaration(alternate).embeddedFaces.regular||'none';",
         "const alternateEmbedded=backup.faces.regular||'none';")
    edit("faces:applied,embedded,embeddedFaces,alternate,alternateEmbedded",
         "faces:applied,embedded,embeddedFaces,declaredFaces,identity,alternate,alternateEmbedded")
    edit("heading(text,!!pending.length||incomplete||!rows.length);",
         """const conflicts=rows.filter(r=>r.identity.some(item=>item.state==='mismatch'));
  heading(conflicts.length?'字库身份不符 · '+conflicts[0].name+(conflicts.length>1?' 等':''):text,
   !!pending.length||incomplete||!rows.length);""")
    edit("li.classList.toggle('needsReview',row.where!=='system');",
         """const alerts=row.identity.filter(item=>item.state!=='matched');
   li.classList.toggle('needsReview',row.where!=='system'||alerts.length>0);""")
    edit("detail.textContent=local[row.where]+' · '+",
         "detail.textContent=(alerts.length?'原稿字库待核':local[row.where])+' · '+")
    edit("li.append(name,' · '+row.roles.map",
         """for(const item of alerts)detail.append(' · '+(item.alternate?'备用':'')+faces[item.face]+item.note);
   if(!alerts.length&&row.identity.length)detail.append(' · 内部名称相符，文件来源待核');
   li.append(name,' · '+row.roles.map""")
    edit("仅检查打开时的原稿，嵌入声明不保证字形齐全。",
         "只核对打开时的原稿。声明和内部名称相符也不能保证来源、授权或字形齐全。")


def make(source):
    original = source.read_bytes()
    if hashlib.sha256(original).hexdigest() != BASE_SHA:
        raise ValueError("Unexpected baseline. Audit the new version before porting.")
    # Keep all existing resources, licenses, application logic and the export
    # worker unchanged. Work on the short prefix/suffix outside base64 payloads.
    start = original.index(b'</style>', original.index(b'<style id="officeBaseFonts">'))
    head, html = original[:start], original[start:].decode("utf-8")

    def edit(old, new, times=1):
        nonlocal html
        if html.count(old) != times:
            raise ValueError(f"Expected {times} matches of {old[:50]} (got {html.count(old)})")
        html = html.replace(old, new)

    def read(name):
        return (HERE / name).read_text(encoding="utf-8")

    def inject(anchor, *names):
        code = "\n".join(read(n + ".js") for n in names)
        if "</script" in code.lower():
            raise ValueError("Unsafe inline block")
        edit(anchor, code + "\n" + anchor)

    edit("</head>", "<style>\n" + read("panel.css") + "</style>\n</head>")
    heading = '<div class="heading" id="draftHeading">'
    edit(heading, read("panel.html") + heading)
    inject("// The catalog travels", "sfnt", "identity", "sources")
    inject("let allowFallback=false;", "roles", "ooxml", "panel")
    # Legacy DOCX readers and the export panel share the same identity proof.
    original_reader(edit)

    # Browser local() availability never proves system installation or identity.
    edit(r"""const normalize=n=>String(n||'').trim().toLowerCase().replace(/[\s_-]+/g,'');
 function aliases(name){
  const key=normalize(name);
  const group=officeFaces.list.find(r=>[r.cn,r.en].some(n=>normalize(n)===key));""",
         """function aliases(name){
  const family=letterSfnt.canonical(name);
  const group=officeFaces.list.find(r=>r.cn===name||r.en===name||r.cn===family);""")
    edit("let installed=possible.some(n=>found.has(n));",
         "const installed=possible.some(n=>found.has(n));let web=false;")
    edit("if(await local(n)){installed=true;break}", "if(await local(n)){web=true;break}")
    edit("installed?'system':library?'library':'unconfirmed'",
         "installed?'system':library?'library':web?'web':'unconfirmed'")
    edit("const library=officeFaces.list.some(row=>possible.includes(row.cn)&&personalFonts.has(row));",
         "const library=!installed&&await personalFonts.available(possible);")
    edit("system:'本机系统可用',library:'助手字库可用，系统未核实',unconfirmed:'本机未核实'",
         "system:'桌面原生接口确认字名',library:'已核验本页导入字库，系统未核实',web:'网页可引用字名，文件未核实',unconfirmed:'网页无法确认'")
    edit("本机系统待核实 ", "字库来源待核实 ")
    edit("如有缺字，可在系统安装获授权的字体后重新检查。", "浏览器可能无法访问已安装的字体，请在 Word 中复查。")
    edit("本机未检出不代表文件一定会换字", "网页无法确认字体时")
    edit("fontKey='letter.notice.fonts'", "fontKey='letter.notice.web.fonts.2'")
    edit("""const known=await fontAvailability.check(missing);
  if(dismissed)return;
  const list=missing.filter(k=>known.get(k)==='unconfirmed'&&
    !(k==='宋体'&&(nativeSong||originalFace))&&!(k==='仿宋_GB2312'&&personalFonts.hasOriginalFang()));""",
         """const list=missing.filter(k=>k==='宋体'?!pageFontSources.current?.known:!personalFonts.hasOriginalFang());
  if(!list.length){note.hidden=manage.hidden=true;if(seen)news.hidden=true}""")
    edit("const mark=list.join('、'),warn=!!mark&&read(fontKey)!==mark;",
         "const mark=list.join('、'),warn=!!mark&&(read(fontKey)!==mark||!note.hidden);")
    edit("load().catch(()=>{if(!seen&&!dismissed)news.hidden=false});",
         """document.addEventListener('la-font-change',()=>load().catch(()=>{}));
 load().catch(()=>{if(!seen&&!dismissed)news.hidden=false});""")
    edit("note.textContent='未检出'+mark+'。可继续使用内置备用字体，也可导入有权使用的原字库。';",
         "note.textContent='网页无法确认'+mark+'。浏览器可能无法访问已安装的字体。请展开「字体核对」查看当前预览与导出用字。';")
    edit("const count=list.filter(has).length;\n  $('fontCount').textContent='本机 '+count+' / '+list.length+' 款';",
         """const count=list.filter(confirmed).length,bad=list.filter(r=>has(r)&&failed.has(r.id)).length;
  const pending=list.filter(r=>has(r)&&!failed.has(r.id)&&!confirmed(r)).length;
  $('fontCount').textContent='已核验 '+count+' 款'+(bad?' · 校验失败 '+bad+' 款':'')+(pending?' · 待核验 '+pending+' 款':'');""")
    edit("failed.has(row.id)?'（预览失败）':has(row)?'':'（待导入）'",
         "confirmed(row)?'（已核验）':!has(row)?'（待导入）':failed.has(row.id)?'（校验失败，需重新导入）':'（待核验）'")
    edit("本机未能加载 ", "网页未能载入 ")
    edit("本机无法解析此版本。", "当前浏览器无法解析此版本。")
    edit('<p id="fontSample">', '<small id="proofMini"></small><p id="fontSample">')
    edit('id="bodyFont">仿宋_GB2312 14 磅', 'id="bodyFont">正在核对字体')
    edit("const bodyName=officeFaces.name(b,m.family||'仿宋_GB2312');\n  "
         "const label=(bodyName==='仿宋_GB2312'&&!hasOriginalFang()?'仿宋（开源备用）':bodyName)+' '+(m.size||14)+' 磅';",
         "const label=pageFontSources.status(m,loaded);")
    edit("status.textContent=get(id).title+' 暂用备用字体。'",
         "status.textContent='已选择 '+get(id).title+'，字库未确认。默认预览使用 '+pageFontSources.fallback(id)+'。'")

    # Give the generic Song family a deterministic OFL fallback. The first
    # registered personal (or local-name-only) face is tied to its actual bytes.
    edit('font-family:"OriginalSong","宋体",SimSun,"Letter Song","Songti SC",STSong,"华文宋体",serif',
         'font-family:var(--proof-song,"Letter Song"),"Letter Song","宋体",SimSun,serif')
    edit("originalFace=face;resetMetrics();",
         "originalFace=face;pageFontSources.songChanged(face);resetMetrics();")
    edit("async function useSong(bytes,automatic=false){",
         "async function useSong(bytes,automatic=false,row=null,token=pageFontSources.begin()){")
    edit("installSong(face);nativeSong=data;",
         """if(!await pageFontSources.importedSong(bytes,data,face,row,token))return false;
 installSong(face);nativeSong=data;pageFontSources.changed();""")
    edit("$('songInfo').textContent='宋体 SimSun · 可嵌入';\n render();",
         """$('songInfo').textContent=pageFontSources.current?.known?'已导入宋体 SimSun':'宋体版本待核对';
 render();return true;""")
    edit("'本机宋体 SimSun'", "'网页可引用宋体 · 文件未核实'")
    edit("catch(_){$('songInfo').textContent='宋体缺失 · 内置宋体替代'}",
         "catch(_){if(!originalFace)$('songInfo').textContent='网页无法确认宋体 · 使用 Letter Song 备用'}")
    edit("await useSong(new Uint8Array(await f.arrayBuffer()));notify('本次已加载宋体 SimSun，可嵌入 Word。')",
         """const token=pageFontSources.begin();
 if(await useSong(new Uint8Array(await f.arrayBuffer()),false,null,token))notify('已载入宋体，请展开「字体核对」确认字库版本。')""")
    edit("async function data(row){\n  if(get(row.id)!==row)return;", "async function readStored(row){")
    edit("""if(!raw&&stored.has(row.sha)){
   raw=await access('get',row.sha);
   if(!(raw instanceof Uint8Array)||raw.length!==row.bytes||await digest(raw)!==row.sha)throw Error('字体校验失败');
  }
  if(!raw||raw.length!==row.bytes)return;""",
         """if(!raw&&stored.has(row.sha))raw=await access('get',row.sha);
  if(!raw&&!has(row))return;
  if(!(raw instanceof Uint8Array)||raw.length!==row.bytes||await digest(raw)!==row.sha)throw Error('字体校验失败');""")
    edit("""if(!unpacked&&native.has(row.sha)&&!temporary.has(row.sha)&&row.source!=='simsun.ttc'){
   const key=row.id==='fang'?wordFaceKeys[0]:row.cn==='宋体'?wordFaceKeys[1]:row.sha.slice(0,32).toUpperCase();
   try{return await fontBytes('word-'+key+'-'+row.sha)}catch(_){}
  }""",
         """if(failed.has(row.id))return;
  if(['sunTtf','sun','fang'].includes(row.id)&&!confirmed(row)&&!await load(row.id))return;""")
    edit("const hasOriginalFang=()=>loaded.has('fang');", "const hasOriginalFang=()=>confirmed(get('fang'));")
    edit("catalog,ensure,has,close,activateBase", "catalog,ensure,has:confirmed,listed:has,available,close,activateBase")
    edit("if(loaded.has(id))return true;",
         """if(loaded.has(id)&&document.fonts.has(loaded.get(id))&&loaded.get(id).status==='loaded')return true;""")
    edit("document.fonts.add(face);loaded.set(id,face);\n    if(id==='fang')document.documentElement.style.setProperty('--face-fang','LA_fang');",
         """await pageFontSources.register(face,raw,get(id),get(id).sha);
    document.fonts.add(face);loaded.set(id,face);
    document.documentElement.style.setProperty('--face-'+id,'LA_'+id);refresh();pageFontSources.changed();""")
    edit("document.fonts.delete(face);loaded.delete(id);",
         """document.fonts.delete(face);loaded.delete(id);
   if(!pageFontSources.confirmed(get(id),originalFace))document.documentElement.style.removeProperty('--face-'+id);
   refresh();""")
    inject(" const options=[title,body,selection];", "catalog-check")
    edit("""style.textContent=':root{--face-fang:"Letter Fang"}body.pdfCapture{'+""",
         """style.textContent=':root{'+list.map(row=>'--face-'+row.id+':"'+pageFontSources.fallback(row.id)+'";').join('')+'}body.pdfCapture{'+""")
    edit("if(has(get('fang')))await load('fang');",
         """await pageFontSources.base(has,data);
  if(has(get('fang')))await load('fang');""")
    edit("refresh();await activateBase();await ensure(requested);",
         "pageFontSources.selected(accepted);refresh();await activateBase();await ensure(requested);refresh();")
    edit("status.textContent='已核对 '+accepted.size+' 个字库文件。'",
         """const invalid=new Set(list.filter(row=>accepted.has(row.sha)&&failed.has(row.id)).map(row=>row.sha));
   status.textContent='已核对 '+(accepted.size-invalid.size)+' 个字库文件。'+(invalid.size?'有 '+invalid.size+' 个未能核验，请重新导入。':'')""")
    edit("finally{button.disabled=false}\n };\n return {apply,source",
         """finally{
   button.disabled=false;$('proofImport').textContent=status.textContent;
   pageFonts.invalidate(true);
  }
 };
 return {apply,source""")

    # Snapshot the one-shot choice before any asynchronous host call. Existing
    # validation, archive, draft and save paths still own the actual download.
    edit("const snapshot=revision;", "const snapshot=revision,method=pageFonts.mode();")
    edit("const name=fileName(m)+'.docx',btn=", "const name=fileName(m)+(pageFonts.mode()==='fallback'?'-字体替代版':'')+'.docx',btn=")
    edit("label=btn.innerHTML,version=stamp;", "label=btn.innerHTML,version=stamp,method=empty?'normal':pageFonts.mode();")
    edit("if(!await personalFonts.ready(false,m))return;", "if(method==='normal'&&!await personalFonts.ready(false,m))return;")
    edit("if(!await personalFonts.ready(false,get()))return;", "if(method==='normal'&&!await personalFonts.ready(false,get()))return;")
    edit("if(m.embed&&!nativeSong&&!allowFallback){", "if(method==='normal'&&m.embed&&!nativeSong&&!allowFallback){", 2)
    edit("const blob=await docx(m);if(snapshot", "const blob=await pageFonts.write(m,method);if(snapshot")
    edit("+'.docx',blob=await docx(m);",
         "+(method==='fallback'?'-字体替代版':'')+'.docx',blob=empty?await docx(m):await pageFonts.write(m,method);")
    return head + html.encode("utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DIST/"LetterAssistant.html")
    args = parser.parse_args()
    payload = make(args.source)
    DIST.mkdir(exist_ok=True)
    target = DIST / "PagesFonts.html"
    if target.resolve() == args.source.resolve() or target.is_symlink():
        raise ValueError("Refusing to overwrite the source")
    target.write_bytes(payload)
    print(target.name, len(payload), hashlib.sha256(payload).hexdigest())


if __name__ == "__main__":
    main()
