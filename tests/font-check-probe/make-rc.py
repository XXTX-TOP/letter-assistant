"""Internal synthetic component only. No build script, accounts, install, signing or network."""
from pathlib import Path
import base64,hashlib,html,sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
src = Path(sys.argv[1])
dest = Path(sys.argv[2])
def sha(b):
    return hashlib.sha256(b).hexdigest()
def read(path,digest):
    p=src/path
    b=p.read_bytes()
    if p.is_symlink() or sha(b)!=digest:
        raise ValueError('Unexpected RC input '+path)
    return b.decode('utf-8')
js=read('src/layout-check.js','8a1d29b55842d3fe2852c21c9549360e89f2fb312952067cab503fbe89f38290')
license=read('LICENSE','eeb22423b9dcc07d2cbf1d143e32bb7fa528b6442434afb0cb829c1027ac7479')
version='v1.6.12-rc.1'
script=js+"""
const examples=[['FangSong_GB2312','PingFangSC-Regular'],['FangSong_GB2312'],['PingFangSC-Regular'],[]];
function check(n){
 const fonts=examples[n],text='请核对这一行中的中文字体。';
 const p={text,width:595,height:842,number:1};
 const snapshot={font:{names:['FangSong_GB2312'],label:'仿宋'},pageStyle:'none',pages:[{...p,lines:[{text,role:'body'}]}]};
 const report={format:'letter-layout/v1',synthetic:true,engine:'PDF',source:'PDFKit',includesText:true,pageCount:1,pages:[{...p,lines:[{text,x:70,y:80,width:220,height:22,fonts}]}]};
 const a=layoutCheck.compare(snapshot,report);
 const el=id=>document.getElementById(id);
 el('names').textContent=fonts.join(' / ')||'未提供';
 el('verdict').textContent=a.mixedFontLines?'发现混排':a.unverifiedFontPages?'信息不足':a.substituted?'发现替代字体':'指定字体一致';
 el('verdict').className=a.warnings.length?'warning':'pass';
 el('detail').textContent=a.warnings.join(' ')||'第 1 页的合成正文仅记录了指定字体。';
 for (const [i,b] of [...document.querySelectorAll('button')].entries())b.setAttribute('aria-pressed',String(i===n));
 return [a.mixedFontLines,a.substituted,a.unverifiedFontPages];
}
document.querySelectorAll('button').forEach((button,i)=>button.onclick=()=>check(i));
check(0);
"""
digest=base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
page="""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'; script-src 'sha256-@hash@'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>正文混排核验 · 内部测试 @version@</title><style>
*{box-sizing:border-box}body{font:16px/1.65 system-ui,sans-serif;color:#172f38;background:#f1f4f5;margin:0}
main{max-width:800px;margin:6vh auto;padding:20px}header{display:flex;justify-content:space-between;flex-wrap:wrap;gap:.5rem;font-size:14px;border-bottom:1px solid #bacace;padding-bottom:10px}
h1{font-size:30px;margin:24px 0 6px}p{margin:0 0 14px}nav{display:flex;gap:8px;flex-wrap:wrap;margin:24px 0 14px}
button{font:inherit;background:white;border:1px solid #a5b7be;border-radius:7px;color:#203e48;padding:8px 15px;cursor:pointer}
button[aria-pressed=true]{background:#134b56;border-color:#134b56;color:white}button:focus-visible{outline:3px solid #b36a16;outline-offset:3px}
article{padding:24px;background:white;border:1px solid #d5dfe1;border-radius:10px;overflow-wrap:anywhere}
h2{font-size:23px;margin:16px 0 4px}.warning{color:#924811}.pass{color:#096452}small,footer,details{font-size:14px;color:#52646a}
footer,details{margin-top:16px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}summary{cursor:pointer}
</style></head><body><main><header><strong>工作联系函助手 · 内部验收</strong><span>@version@　离线样件</span></header>
<h1>正文混排核验</h1><p>切换同一行文字的字体记录，查看检查结果。四组数据均为模拟，页面不会读取本机字体或文档。</p>
<nav aria-label="模拟字体记录"><button>混用两种字体</button><button>仅指定字体</button><button>仅替代字体</button><button>缺少记录</button></nav>
<article aria-live="polite"><small>第 1 页　·　正文一行　·　指定仿宋</small><p id="names"></p><h2 id="verdict">等待核验</h2><p id="detail"></p></article>
<footer>仅检查排版模块的判断逻辑，未调用 Word 或 PDF 引擎。此文件不安装软件，不更新稳定版，也不提供完整编辑功能。</footer>
<details><summary>作者熊世洁　·　许可与修改说明</summary><p>原始排版模块取自 6395273，代码未作修改。另附合成示例与离线操作界面，限内部验证。</p><pre>@license@</pre></details>
</main><script>@script@</script></body></html>"""
page=page.replace('@version@',version).replace('@hash@',digest).replace('@license@',html.escape(license)).replace('@script@',script)
if any(x in page for x in ('data:image','data:font','北方物业','金钥匙','紫境雅苑','融泽府','紫樾府','BFWY/HN','@font-face','<img ','<svg ','fetch(','WebSocket','localStorage')):
    raise ValueError('Unexpected asset or external operation')
dest.mkdir(mode=0o700)
prefix='LetterAssistant-'+version+'-INTERNAL-FontCheck'
data={prefix+'.html':page.encode(),'LICENSE.txt':license.encode()}
with ZipFile(dest/(prefix+'.zip'),'x') as z:
    for name,blob in data.items():
        (dest/name).write_bytes(blob)
        info=ZipInfo(name,(2026,12,16,0,0,0))
        info.external_attr=0o100644<<16
        z.writestr(info,blob,compress_type=ZIP_DEFLATED,compresslevel=9)
with (dest/'SHA256SUMS').open('x') as f:
    for name in sorted([*data,prefix+'.zip']):
        print(sha((dest/name).read_bytes()),' '+name,file=f)
print(dest/'SHA256SUMS')
