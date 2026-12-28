#!/usr/bin/env python3
"""Build official static portal. Input must be public release metadata and stable-tag docs; drafts are discarded before output."""
from pathlib import Path
from datetime import datetime, timezone, timedelta
from copy import deepcopy
from urllib.parse import urlparse, urljoin, unquote, quote
from html import escape
import base64, hashlib, json, re, sys
from lxml import html, etree

ROOT='/letter-assistant/'
REPO='https://github.com/XXTX-TOP/letter-assistant'
STABLE='v1.6.18'
LINUX='v1.6.18-linux.1'
W=Path(__file__).resolve().parent.parent
data=Path(sys.argv[1] if len(sys.argv)>1 else '.').resolve()
old=W/'overview.html'
if not old.exists(): old.write_bytes((W/'index.html').read_bytes())
src=html.parse(str(old))
asset=W/'portal-assets'; asset.mkdir(exist_ok=True)
css=src.xpath('//style')[0].text
# Reuse the precise brand and publicly released product illustrations, externalized for shared caching.
names=['brand.png','overview.webp','templates.webp','layout.webp','check.webp','word-import.webp','ledger.webp','brand.png']
images=src.xpath('//img')
assert len(images)==len(names)
for img,name in zip(images,names):
    b=base64.b64decode(img.get('src').split(',',1)[1])
    p=asset/name
    if p.exists(): assert p.read_bytes()==b
    p.write_bytes(b); img.set('src',ROOT+'portal-assets/'+name)
css+='''
:root{--accent:#2055c5}
html{scroll-padding-top:118px}
body{min-width:0;overflow-wrap:break-word}
.nav-row{gap:18px;min-height:76px}.nav{gap:24px}.nav a[aria-current="page"]{color:var(--blue);border-bottom:3px solid var(--blue);padding-bottom:9px}.header-cta{gap:8px}
.subhero{background:linear-gradient(180deg,#f5f8ff,#fff);padding:56px 0 48px;border-bottom:1px solid var(--line)}.subhero .eyebrow,.eyebrow{font-size:.83rem;letter-spacing:.12em;text-transform:uppercase;font-weight:760;color:var(--blue)}.subhero h1{font-size:clamp(2.3rem,5vw,3.65rem);max-width:880px;margin:10px 0 16px}.subhero p{max-width:850px;font-size:1.1rem}.subhero .actions{display:flex;gap:12px;flex-wrap:wrap;margin-top:24px}
.section.slim{padding-block:54px}.portal-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}.portal-card{display:flex;flex-direction:column;gap:14px;padding:28px;border:1px solid var(--line);border-radius:16px;background:#fff;box-shadow:0 6px 24px #142d5207;height:100%;min-width:0}.portal-card h3{font-size:1.24rem}.portal-card p{font-size:.96rem}.portal-card a{margin-top:auto;font-weight:700}.portal-card .num{font:750 .82rem/1 system-ui;color:var(--blue)}
.band{background:var(--navy);padding:47px 0;color:white}.band h2,.band h3{color:white}.band p{margin-top:14px;color:#dbe8fa}.band a{color:#d8e7ff}.band .button{color:var(--ink);margin-top:20px}
.mini-title{display:inline-block;font-size:.77rem;padding:4px 9px;background:#e8f0ff;color:#2055c5;border-radius:6px;font-weight:700;letter-spacing:.025em}.mini-title.preview{background:#fef3dd;color:#82531c}.mini-title.old{background:#ecf0f5;color:#495f74}.notice{padding:17px 20px;background:#f3f7ff;border:1px solid #d5e1f3;border-radius:12px;color:var(--text);margin:22px 0}.notice p{margin-top:5px;color:var(--text)}
.metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px;margin:26px 0}.metric{padding:22px;background:#fff;border:1px solid var(--line);border-radius:13px}.metric strong{display:block;font-size:2rem;color:var(--blue);line-height:1.3;letter-spacing:-.045em}.metric p{font-size:.85rem;margin-top:8px}.metric b{display:block}.evidence{color:var(--muted);font-size:.85rem}
.docs-layout{display:grid;grid-template-columns:minmax(0,1fr) 248px;gap:48px;align-items:start}.doc-nav{position:sticky;top:110px;border:1px solid var(--line);border-radius:12px;padding:16px;background:var(--soft);display:grid;gap:7px}.doc-nav h2{font-size:1rem;margin-bottom:7px}.doc-nav a{font-size:.9rem;display:block}.doc-article{max-width:940px;min-width:0}.prose h2{font-size:1.65rem;margin:32px 0 12px;padding-top:10px;border-top:1px solid var(--line)}.prose h3{margin:24px 0 10px;font-size:1.22rem}.prose h4{margin:20px 0 8px}.prose p{margin:12px 0;color:var(--text)}.prose li{margin:5px 0;color:var(--text)}.prose a{overflow-wrap:anywhere;text-decoration:underline;text-underline-offset:2px}.prose code{font: .93em/1.6 ui-monospace,SFMono-Regular,Consolas,monospace;background:#eaf0f6;padding:1px 4px;border-radius:3px;overflow-wrap:anywhere}.prose pre{overflow:auto;background:#f3f6fb;padding:17px;border:1px solid var(--line);border-radius:8px;white-space:pre-wrap;word-break:break-word}.prose pre code{background:none}.prose blockquote{margin:18px 0;border-left:4px solid var(--blue);padding:3px 18px;background:var(--soft)}.prose hr{border:none;border-top:1px solid var(--line);margin:25px 0}.table-scroll{overflow-x:auto;max-width:100%;margin:18px 0}.prose table{border-collapse:collapse;font-size:.88rem;width:100%}.prose th,.prose td{border:1px solid var(--line);padding:9px 13px;vertical-align:top;text-align:left;min-width:110px}.prose th{background:var(--soft);color:var(--ink)}.prose td{color:var(--text)}.prose img{max-width:100%;height:auto}
.breadcrumb{font-size:.85rem;display:flex;gap:10px;flex-wrap:wrap;color:var(--muted);margin:0 0 16px}.breadcrumb a{font-weight:650}
.release-tools{display:flex;gap:18px;flex-wrap:wrap;margin:0 0 22px;align-items:end}.release-tools label{font-size:.9rem;color:var(--text);font-weight:650;display:grid;gap:6px}.release-tools input,.release-tools select{border:1px solid var(--line);border-radius:8px;color:var(--ink);background:white;padding:10px 12px;font:inherit;max-width:100%;min-height:42px}.release-tools input{width:min(360px,70vw)}.release-list{display:grid;gap:12px}.release-row{border:1px solid var(--line);background:#fff;border-radius:12px;padding:20px 24px;display:grid;grid-template-columns:1fr auto;gap:10px 24px;align-items:center;min-width:0}.release-row[hidden]{display:none}.release-row h2{font-size:1.15rem;margin:7px 0 4px}.release-row p{font-size:.85rem;overflow-wrap:anywhere}.release-row em{font-style:normal;color:var(--blue);font-size:.86rem;font-weight:700;white-space:nowrap}.release-row .summary{color:var(--text);margin:6px 0}.release-meta{color:var(--muted);margin-top:12px}.release-headline{font-size:clamp(2rem,5vw,3.2rem)}.load-list{display:grid;gap:8px;padding:0;list-style:none;margin:16px 0}.load-list li{display:flex;justify-content:space-between;align-items:baseline;gap:12px;box-shadow:none;border:1px solid var(--line);border-radius:8px;padding:10px 13px;overflow-wrap:anywhere}.load-list li a{font-weight:640;overflow-wrap:anywhere}.load-list li span{flex:none;color:var(--muted);font-size:.82rem}.section-divider{margin:38px 0;border:0;border-top:1px solid var(--line)}.link-strip{display:flex;gap:18px;flex-wrap:wrap;margin-top:22px}.link-strip a{font-weight:650}
.home-topic .portal-card{border-top:3px solid #d2e0fb}.home-topic .portal-card:first-child{border-top-color:var(--blue)}.hero .eyebrow{margin-bottom:14px}.home-latest{display:grid;grid-template-columns:1.05fr .95fr;gap:22px;margin-top:28px}
@media(max-width:1050px){.nav-row{flex-wrap:wrap;gap:2px 16px;padding-block:10px;justify-content:space-between}.nav{order:3;flex-basis:100%;overflow:visible;flex-wrap:wrap;gap:4px 20px}.nav a{padding-block:5px}.nav a[aria-current="page"]{padding-bottom:2px}.header-cta{order:2}.docs-layout{grid-template-columns:1fr 200px;gap:24px}}
@media(max-width:760px){header{position:static}.wrap{width:calc(100% - 32px)}.brand{font-size:.98rem}.brand img{width:32px;height:32px}.nav-row{gap:12px}.nav{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px 14px;line-height:1.35}.nav a{font-size:.84rem;text-align:center;padding-block:7px}.nav a[aria-current="page"]{padding-bottom:4px}.header-cta .button{min-height:36px;font-size:.82rem;padding:6px 10px}.subhero{padding:35px 0 30px}.subhero p{font-size:.98rem}.portal-grid,.metrics,.docs-layout,.home-latest{grid-template-columns:1fr}.doc-nav{position:static}.docs-layout .doc-nav{order:-1}.portal-card{padding:22px}.section.slim{padding-block:38px}.release-row{grid-template-columns:1fr;padding:17px}.release-row em{white-space:normal}.release-tools{gap:14px}.load-list li{align-items:flex-start;flex-direction:column;gap:3px}.hero .actions{margin-top:22px}.load-list li a{max-width:100%}.prose h2{font-size:1.4rem}.proof div{padding:8px 13px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{transition:none!important}}
'''
(asset/'site.css').write_text(css)
(asset/'release-filter.js').write_text('''(()=>{const q=document.querySelector('#release-search'),channel=document.querySelector('#release-channel'),rows=[...document.querySelectorAll('.release-row')],counter=document.querySelector('#release-count');if(!q||!channel||!counter)return;function update(){const term=q.value.trim().toLocaleLowerCase();let n=0;for(const row of rows){const show=(!term||(row.textContent+' '+(row.dataset.search||'')).toLocaleLowerCase().includes(term))&&(channel.value==='all'||row.dataset.channel===channel.value);row.hidden=!show;if(show)n++}counter.textContent='显示 '+n+' 个版本 / 共 '+rows.length+' 个公开版本'}q.addEventListener('input',update);channel.addEventListener('change',update);update()})();''')
rels=[r for r in json.loads((data/'releases-pages.json').read_text()) if r.get('draft') is False and r.get('published_at') and re.fullmatch(r'v[0-9][A-Za-z0-9.-]*',r['tag_name'])]
rels.sort(key=lambda r:r['published_at'],reverse=True)
bytag={r['tag_name']:r for r in rels}; assert STABLE in bytag and LINUX in bytag
docs={'GUIDE.md':'guide','TEMPLATES.md':'templates','WORD-IMPORT.md':'word-import','ENGINEERING.md':'engineering','office/word/README.md':'word-addon'}
def path(p=''):return ROOT+p
def exactlink(h,origin=''):
    if not h: return h
    s=unquote(h)
    if s.startswith('#'):
        return {'#download':path('download/'),'#features':path('features/'),'#templates':path('features/#templates'),'#development':path('technology/'),'#help':path('help/'),'#faq':path('help/#faq'),'#about':path('technology/#about'),'#workflow':path('features/#workflow')}.get(s,h) if not origin else h
    if h.startswith('./'): return path(h[2:])
    if s.startswith(REPO+'/releases/tag/'):
        tag=s.split('/releases/tag/',1)[1].split('#')[0]
        if tag in bytag: return path('releases/'+tag+'/')
    if s in (REPO+'/releases',REPO+'/releases/latest'): return path('releases/' if not s.endswith('latest') else 'releases/'+STABLE+'/')
    if s.startswith(REPO+'/blob/'+STABLE+'/'):
        ref=s.split('/blob/'+STABLE+'/',1)[1]
        file,_,fragment=ref.partition('#')
        if file in docs: return path('help/'+docs[file]+'/'+('#'+fragment if fragment else ''))
    if origin and not urlparse(h).scheme and not h.startswith(('/', '#')):
        # Resolve source document-relative links against source tree, preserving the tag.
        import posixpath
        file,_,fragment=s.partition('#')
        norm=posixpath.normpath(posixpath.join(posixpath.dirname(origin),file))
        if norm in docs: return path('help/'+docs[norm]+'/'+('#'+fragment if fragment else ''))
        if norm=='README.md': return path('download/' if fragment=='安装' else '')
        if norm=='LICENSE.txt': return path('LICENSE.txt')
        return REPO+'/blob/'+STABLE+'/'+quote(norm,safe='/')+('#'+quote(fragment) if fragment else '')
    return h
# Preserve the original screenshots with local assets and generate an archive for old links.
def segment(id):
    el=deepcopy(src.xpath(f'//section[@id="{id}"]')[0])
    for a in el.xpath('.//a[@href]'): a.set('href',exactlink(a.get('href')))
    return html.tostring(el,encoding='unicode',method='html').replace('并非 147 套独立排版引擎','并非 148 套独立排版引擎').replace('本官网的所有页面样式、品牌和真实产品截图内嵌','本官网的页面样式、品牌和真实产品截图均由本站提供')
def size(n): return (f'{n/1024/1024:.1f} MiB' if n>=1024*1024 else f'{n/1024:.1f} KiB')
def date(r):return datetime.fromisoformat(r['published_at'].replace('Z','+00:00')).astimezone(timezone(timedelta(hours=8))).strftime('%Y-%m-%d')
def nav(active):
    tabs=[('','首页'),('features/','功能'),('technology/','技术与性能'),('download/','软件下载'),('help/','帮助中心'),('releases/','更新日志')]
    return '<a class="skip" href="#main">跳到正文</a><header><div class="wrap nav-row"><a class="brand" href="'+ROOT+'"><img src="'+path('portal-assets/brand.png')+'" alt="" width="38" height="38">工作联系函助手</a><nav class="nav" aria-label="主导航">'+''.join('<a href="'+path(p)+'"'+(' aria-current="page"' if active==p else '')+'>'+n+'</a>' for p,n in tabs)+'</nav><div class="header-cta"><a class="button small primary" href="'+path('editor/')+'">在线体验</a></div></div></header>'
def footer():
    return '<footer class="footer"><div class="wrap footer-grid"><div><a class="brand" href="'+ROOT+'"><img src="'+path('portal-assets/brand.png')+'" alt="" width="38" height="38">工作联系函助手</a><p>专业文书编制与规范化管理工具。源码公开，限非商业使用。</p></div><div><h3>产品</h3><a href="'+path('features/')+'">功能与场景</a><br><a href="'+path('technology/')+'">技术与性能</a><br><a href="'+path('download/')+'">下载</a></div><div><h3>支持</h3><a href="'+path('help/')+'">帮助中心</a><br><a href="'+path('releases/')+'">更新日志</a><br><a href="'+REPO+'/issues">问题反馈</a></div><div><h3>关于</h3><a href="'+REPO+'">GitHub 源码</a><br><a href="'+path('LICENSE.txt')+'">使用许可</a><br><a href="'+path('overview.html')+'">旧版全景</a></div></div></footer>'
def page(loc,title,description,active,content,script=''):
    target=W/(loc if loc.endswith('.html') else loc+'index.html')
    target.parent.mkdir(parents=True,exist_ok=True)
    canonical='https://xxtx-top.github.io'+path(loc)
    body='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\'; style-src \'self\'; img-src \'self\' data:; object-src \'none\'; base-uri \'none\'; form-action \'none\'"><title>'+escape(title)+'｜工作联系函助手</title><meta name="description" content="'+escape(description,quote=True)+'"><link rel="canonical" href="'+canonical+'"><link rel="icon" href="'+path('portal-assets/brand.png')+'"><link rel="stylesheet" href="'+path('portal-assets/site.css')+'"></head><body>'+nav(active)+'<main id="main">'+content+'</main>'+footer()+script+'</body></html>\n'
    target.write_text(body)
def subhero(eyebrow,title,desc,extra=''):
    return '<section class="subhero"><div class="wrap"><span class="eyebrow">'+eyebrow+'</span><h1>'+title+'</h1><p>'+desc+'</p>'+extra+'</div></section>'
def btn(url,label,primary=False):
    return '<a class="button'+(' primary' if primary else '')+'" href="'+path(url)+'">'+label+'</a>'
def cards(lst):
    return '<div class="portal-grid">'+''.join('<article class="portal-card"><span class="num">'+n+'</span><h3>'+h+'</h3><p>'+d+'</p><a href="'+path(u)+'">'+a+' →</a></article>' for n,h,d,u,a in lst)+'</div>'
def section(title,text,content,id='',cls=''):
    return '<section class="section slim '+cls+'"'+(' id="'+id+'"' if id else '')+'><div class="wrap"><div class="section-head"><h2>'+title+'</h2><p>'+text+'</p></div>'+content+'</div></section>'
def screenshot(file,alt):
    return '<figure class="shot"><img loading="lazy" src="'+path('portal-assets/'+file)+'" alt="'+escape(alt)+'"><figcaption class="caption">'+escape(alt)+'</figcaption></figure>'
# Homepage is a user-facing product entry, not the README's giant single-page structure.
hero='<section class="hero"><div class="wrap hero-inner"><div><p class="eyebrow">OFFICE DOCUMENT WORKSPACE · v1.6.18</p><h1>让专业公文编制<br><span>更简单。</span></h1><p class="intro">一个围绕真实办公流程设计的专业文书工作台。选文种、填内容、核格式、交付 Word；把重复排版交给工具，把判断留给经办人。</p><div class="actions">'+btn('download/','下载正式版',True)+btn('editor/','打开网页版')+'</div><div class="trust"><span>148 个用途入口</span><span>13 类文书</span><span>本机编制</span></div><p class="web-version">网页体验 v1.6.18，首次加载约 29.4 MB；本软件限非商业使用。</p></div><div class="hero-media"><div class="window"><div class="window-bar"><span class="traffic"><i></i><i></i><i></i></span><span>工作联系函助手 · 产品实录</span><span>正式发行</span></div><img src="'+path('portal-assets/overview.webp')+'" alt="真实工作联系函编辑界面：左侧结构化字段与右侧 A4 实时预览"></div><p class="caption">真实 v1.6.16 离线编辑器截图，演示单位及数据均为虚构。</p></div></div></section>'
proof='<div class="wrap proof"><div><strong>148</strong><small>用途入口（共享模板引擎）</small></div><div><strong>13</strong><small>正式文书类别</small></div><div><strong>Word</strong><small>可编辑成品输出</small></div><div><strong>本机优先</strong><small>桌面与离线 HTML</small></div></div>'
homecards=cards([('01','按业务选文书','从公文、商务函件到工程、会议及表单，按实际办公场景查找并保留草稿。','features/#templates','查看文书模板'),('02','边写边检查','规范版心、标题和段落，预览 A4，检查附件与字体；已有原稿可继续修改。','features/#features','查看功能详解'),('03','保留交付与核对','导出可编辑 Word，按平台支持 PDF，实际签发后登记及归档。','features/#workflow','查看编制流程')])
home=hero+proof+section('统一文档结构，而不是替代 Word','在原有 Word、WPS 或 OA 工作流之前，把经办中反复出现的格式操作做得更稳定。',homecards,'features','home-topic')
home+=section('深入认识工作台','从核心架构、真实验证，到设备版本、原稿导入与日常操作，每一部分都可以单独查看。',cards([('01','技术与性能','阅读公开工程证据、真实 Mac 测试结果，明确稳定版本与开发实验的区别。','technology/','技术与性能'),('02','跨平台下载','按 Mac、Windows、完整 HTML 或 Linux 信创测试版选择，直达原始安装文件。','download/','软件下载'),('03','独立帮助中心','保留用途目录、正式版手册、Word 导入和加载项指南。','help/','使用帮助')]),'templates','alt')
home+=section('版本进展，一眼看到','正式版与独立测试版本不混淆，发布说明在官网内展开。','<div class="home-latest"><article class="portal-card"><span class="mini-title">当前正式版</span><h3>v1.6.18</h3><p>Mac 原生分栏正文、印发通知、带图联系函及保存和导出稳定性修复。</p><a href="'+path('releases/'+STABLE+'/')+'">查看完整正式发布说明 →</a></article><article class="portal-card"><span class="mini-title preview">独立预发布</span><h3>v1.6.18-linux.1</h3><p>AMD64、ARM64、龙芯新旧世界四种 Debian 测试包，核对架构和适用边界。</p><a href="'+path('releases/'+LINUX+'/')+'">查看完整 Linux 发布说明 →</a></article></div><div class="link-strip"><a href="'+path('releases/')+'">全部 '+str(len(rels))+' 个公开版本 →</a><a href="'+path('technology/#development')+'">尚未正式发行的研发动态 →</a></div>','development')
home=home.replace('<h3>跨平台下载</h3>','<h3 id="download">跨平台下载</h3>').replace('<h3>独立帮助中心</h3>','<h3 id="help">独立帮助中心</h3>').replace('<h3>技术与性能</h3>','<h3 id="about">技术与性能</h3>').replace('<a href="'+path('help/')+'">使用帮助', '<a id="faq" href="'+path('help/')+'">使用帮助')
home+='<section class="band" id="workflow"><div class="wrap"><h2>开始编制你的下一份文书</h2><p>先试用完整网页版，或下载适合本机的正式版。正式发出之前，请在单位指定办公软件中复核。</p>'+btn('download/','选择安装版本')+'</div></section>'
page('','专业办公文书编制工作台','专业文书模板、规范排版、Word 导出、版本更新及技术验证。','',''.join(home))
# Feature page: detailed module narratives and original real screenshots, 13 category catalog and business flow.
page('features/','功能与办公场景','深入理解 148 个用途入口、实际业务编制、Word 原稿修改、格式检查与发文管理。','features/',subhero('PRODUCT / FEATURES','从文种到正式成品','围绕真实经办场景拆解软件功能；同一底层规则形成多种文书入口，减少各岗位反复排版。','<div class="actions">'+btn('help/templates/','全部模板目录')+btn('editor/','开始体验',True)+'</div>')+segment('features')+segment('templates')+segment('workflow'))
# Technical performance, with public source and exact observed sample metrics.
tech=subhero('ENGINEERING / EVIDENCE','技术架构与性能证据','从共享文书能力到各平台宿主，公开可追溯的开发和验收证据。性能数字只代表注明版本、提交、设备和合成样本，不表示真实用户速度或正式版新增功能。')
tech+=section('同一套文书规则，面向不同客户端','各平台按自身运行时实现界面和输入；具体支持范围以正式版手册与对应安装包为准。',cards([('01 / MODEL','文种与字段','分类目录、结构化输入、独立草稿、项目模型、表单计算。模板条目不是独立排版引擎。','help/templates/','文种及用途'),('02 / LAYOUT','版式与实时预览','按模板处理页面、段落、标记、字体和预览；对比导出的实际文档结构。','help/guide/','使用与核对'),('03 / OUTPUT','成品和原稿','Word 打包及导入、图片说明、导出校验、本机草稿与实际办公流程。','help/word-import/','原稿导入')]),'architecture','alt')
tech+=section('已公开的测试数字','正式版 1.6.18 的工程文档保留了历史开发性能结果，分别对待每项样本和验证边界。','<div class="metrics"><article class="metric"><strong>39 → 23 ms</strong><b>百页合成函 · 第 2 页</b><p>1.6.16 Mac 预览优化：插字至预览帧回调 P95 中位数，三轮托管对照。</p></article><article class="metric"><strong>32 → 22 ms</strong><b>百页合成函 · 第 80 页</b><p>同一测试方法。24 组中 15 组降低、3 组持平、6 组升高。</p></article><article class="metric"><strong>17 件</strong><b>1.6.18 正式发行白名单</b><p>含 SHA256 校验表；发行后托管任务重新下载核对。不是性能指标。</p></article></div><p class="evidence">源码依据：<a href="'+REPO+'/commit/623a1ab0ce8c73ed80dac918b0354dddba460cf3">623a1ab</a> · <a href="'+REPO+'/actions/runs/50952532965">托管 Mac 三轮对照</a> · <a href="'+path('help/engineering/')+'">正式工程与验收说明</a>。短文组词确认与带图长文仍需跟踪。不同版本、平台不得直接横比。</p>','performance')
tech+=section('端侧语义生成 · 研发实验','不把研究样本当作正式产品能力。以下记录来自公开合并请求及隔离 Mac 客机实测。','<div class="notice"><span class="mini-title preview">开发实验 · 非 1.6.18 发行功能</span><p>本地 Qwen3 1.7B 四位模型逐字对照，输入仅限固定合成样本。测试观察条无文稿写入入口。</p></div><div class="metrics"><article class="metric"><strong>12 句 / 48 点</strong><b>独立模型预测对照</b><p>完整计算与复用实验所得前三词元和首字逐项一致。</p></article><article class="metric"><strong>≈ 230 ms</strong><b>复用位置首字解码 P95</b><p>36 个位置；5 次系统拼音确认的观察条约 208–417 ms。</p></article><article class="metric"><strong>≈ 14.8 ms</strong><b>检修语境规则候选</b><p>另一组单次观察；不是模型推理延迟，也不代表总体准确率。</p></article></div><p class="evidence">公开依据：<a href="'+REPO+'/pull/128">PR #128 本地模型对照</a> · <a href="'+REPO+'/pull/129">PR #129 检修规则修复</a>。未接入正式安装包，不能据此推断用户采纳率或真实 GPU 速度；不声称模型已自由生成业务正文。</p>','ai','alt')
tech+=segment('development')+segment('about')
page('technology/','技术架构与性能','文书引擎、历史 Mac 预览对照、真实本地模型实验、发行与安全边界。','technology/',tech)
page('download/','软件下载与安装','按操作系统、CPU 架构与实际业务选择官方发行包，查看下载校验与适用限制。','download/',subhero('DOWNLOAD / VERIFIED ASSETS','选择适合你的版本','正式稳定版、网页体验及独立信创测试版分别提供。安装文件来自原始发布资产；更新前备份草稿和台账。','<div class="actions">'+btn('releases/'+STABLE+'/','正式版发布说明')+btn('releases/','全部历史版本')+'</div>')+segment('download'))
# In-site accessible documentation. Only public, pinned release documents are used.
docnav='<aside class="doc-nav" aria-label="帮助目录"><h2>帮助目录 · v1.6.18</h2>'+''.join('<a href="'+path('help/'+slug+'/')+'">'+label+'</a>' for slug,label in [('guide','完整使用手册'),('templates','全量模板目录'),('word-import','Word 原稿导入'),('word-addon','Word 加载项说明'),('engineering','工程与验收说明')])+'<a href="'+path('help/#faq')+'">常见问题</a><a href="'+path('download/')+'">安装与校验</a><a href="'+path('releases/')+'">更新日志</a></aside>'
def markdown_render(p,origin=''):
    # GitHub's GFM rendering is precomputed from public texts. Strip active and remote content.
    tree=html.fragment_fromstring(p.read_text(),create_parent='div')
    for el in list(tree.xpath('.//script|.//style|.//iframe|.//object|.//embed|.//form|.//input|.//button|.//svg|.//video|.//audio')):
        el.drop_tree()
    for el in tree.iter():
        if not isinstance(el.tag,str):continue
        for attr in list(el.attrib):
            if attr.lower().startswith('on') or attr in ('style','srcset','target','autofocus'):el.attrib.pop(attr,None)
        if el.tag=='a':
            href=el.get('href','')
            if href.lower().startswith(('javascript:','data:','vbscript:','file:','//')):el.attrib.pop('href',None)
            else:el.set('href',exactlink(href,origin))
        elif el.tag=='img':
            # Keep remote imagery opt-in; public source link rather than browser tracking.
            a=etree.Element('a');a.text='查看原图：'+str(el.get('alt') or '文档插图')
            h=exactlink(el.get('src',''),origin)
            if h.startswith('https://'):a.set('href',h)
            el.getparent().replace(el,a)
        elif el.tag=='markdown-accessiblity-table':
            el.tag='div';el.set('class','table-scroll')
    # Assign predictable heading IDs (and ensure duplicates never shadow earlier headings).
    used=set()
    for el in tree.xpath('.//h1|.//h2|.//h3|.//h4'):
        raw=''.join(el.itertext()).strip().lower()
        slug=re.sub(r'[^\w\s-]','',raw);slug=re.sub(r'\s+','-',slug).strip('-')
        if not slug: continue
        orig=slug;i=1
        while slug in used:slug=orig+'-'+str(i);i+=1
        used.add(slug);el.set('id',slug)
        if el.tag=='h1':el.tag='h2'
    return ''.join(html.tostring(el,encoding='unicode',method='html') for el in tree)
help_cards=cards([('01','新手工作流','选择文种、填写、预览、保存草稿、导出和实际审核。','help/guide/','阅读完整正式手册'),('02','全部文种目录','正式版按类别列出的完整用途目录。','help/templates/','查找模板与分类'),('03','Word 原稿导入','导入普通 DOCX / DOTX、编辑副本、样式和填写项复用。','help/word-import/','原稿导入说明'),('04','Word 加载项','安装、操作、选区核对及适用范围；需要 Word 宿主。','help/word-addon/','加载项完整指南'),('05','工程与验收','技术实现、运行记录、构建和历史数据源。','help/engineering/','工程技术说明'),('06','安装与平台限制','按 CPU 架构、软件宿主及检查项选择下载文件。','download/','下载安装')])
page('help/','帮助中心','正式版完整说明、模板目录、已有 Word 原稿、加载项和常见问题。','help/',subhero('HELP / DOCUMENTATION','帮助中心','以正式 1.6.18 为准的文档集合：从第一次使用到专业操作、原稿处理和实际成品核验。')+section('选择你要解决的问题','说明在本站阅读，原始源码与必要外部链接仍保留。',help_cards,'guides')+segment('faq')+segment('help'))
for f,slug in docs.items():
    n=f.replace('/','_').removesuffix('.md')
    title={'guide':'完整使用手册','templates':'正式模板目录','word-import':'Word 原稿导入','word-addon':'Word 加载项说明','engineering':'工程与验收说明'}[slug]
    html_doc=markdown_render(data/'rendered-md'/(n+'.html'),f)
    p= W/'help'/slug; p.mkdir(parents=True,exist_ok=True)
    raw=data/'public-docs'/f.replace('/','_')
    (p/'source.txt').write_bytes(raw.read_bytes())
    content=subhero('HELP / v1.6.18',title,'固定于正式发行标签；历史工程结果仅对应所列验证版本。')+'<section class="section slim"><div class="wrap docs-layout"><article class="doc-article"><nav class="breadcrumb" aria-label="当前位置"><a href="'+path('help/')+'">帮助中心</a> / '+title+'</nav><div class="prose">'+html_doc+'</div><hr class="section-divider"><div class="link-strip"><a href="'+path('help/'+slug+'/source.txt')+'">原始 Markdown 文本</a><a href="'+REPO+'/blob/'+STABLE+'/'+f+'">对应发行源码</a></div></article>'+docnav+'</div></section>'
    page('help/'+slug+'/',title,'正式发行 v1.6.18 的完整'+title+'。','help/',content)
# 36 published releases, original Markdown (lossless) and GFM HTML. No draft material retained.
def release_badge(r):
    t=r['tag_name']
    if t==STABLE:return '<span class="mini-title">当前正式版</span>'
    if t==LINUX:return '<span class="mini-title preview">当前 Linux 预发布</span>'
    return '<span class="mini-title '+('preview' if r['prerelease'] else 'old')+'">'+('独立预发布 / 测试' if r['prerelease'] else '历史正式版')+'</span>'
rows=[]
for r in rels:
    t=r['tag_name'];c='preview' if r['prerelease'] else 'stable'
    title=r.get('name') or t
    desc=next((re.sub(r'^[#*\-\s]+','',x).strip() for x in (r['body'] or '').splitlines() if x.strip() and not x.startswith('#')), '')
    rows.append('<article class="release-row" data-channel="'+c+'" data-search="'+escape(r['body'] or '',quote=True)+'"><div>'+release_badge(r)+'<h2><a href="'+path('releases/'+t+'/')+'">'+escape(title)+'</a></h2><p>'+t+' · '+date(r)+'（北京时间） · '+str(len(r['assets']))+' 个发行文件</p><p class="summary">'+escape(desc[:150]+('…' if len(desc)>150 else ''))+'</p></div><a href="'+path('releases/'+t+'/')+'"><em>查看完整更新说明 →</em></a></article>')
    desc='完整原始发布说明，'+date(r)+' 公开。'+('预发布/测试版，非正式稳定渠道。' if r['prerelease'] else '正式发行记录。')
    html_notes=markdown_render(data/'rendered-md'/(t+'.html'))
    # Every note is accessible as exact raw text including all lines. No synthetic summaries replace release content.
    p=W/'releases'/t;p.mkdir(parents=True,exist_ok=True)
    (p/'release-notes.txt').write_bytes((r['body'] or '').encode('utf-8'))
    files='<ul class="load-list">'+''.join('<li><a href="'+escape(a['browser_download_url'],quote=True)+'">'+escape(a['name'])+'</a><span>'+size(a['size'])+'</span></li>' for a in r['assets'] if a['browser_download_url'].startswith(REPO+'/releases/download/'))+'</ul>'
    notehead='<div class="release-meta">'+release_badge(r)+'<p>版本 '+escape(t)+' · '+date(r)+'（北京时间） · '+str(len(r['assets']))+' 个发行文件</p></div>'
    other=('<div class="notice"><strong>历史版本 / 测试版本</strong><p>需要日常使用请优先选择当前正式版；测试包按对应说明和系统架构安装，不用于生产或涉密材料。</p><a href="'+path('download/')+'">查看当前安装版本 →</a></div>' if t!=STABLE else '')
    body=subhero('RELEASE / '+escape(t),escape(title),desc,notehead)+'<section class="section slim"><div class="wrap docs-layout"><article class="doc-article"><nav class="breadcrumb"><a href="'+path('releases/')+'">全部更新日志</a> / '+escape(t)+'</nav>'+other+'<div class="prose">'+html_notes+'</div><hr class="section-divider"><h2 id="assets">原始发行文件</h2><p>下载文件来自对应 GitHub Release，校验按该版本清单核对。</p>'+files+'<div class="link-strip"><a href="'+path('releases/'+t+'/release-notes.txt')+'">完整发布说明原始文本</a><a href="'+escape(r['html_url'],quote=True)+'">GitHub 原始发布记录（来源）</a></div></article><aside class="doc-nav" aria-label="版本导航"><h2>版本导航</h2><a href="'+path('releases/')+'">全部 '+str(len(rels))+' 个公开版本</a><a href="'+path('releases/'+STABLE+'/')+'">当前正式版 '+STABLE+'</a><a href="'+path('releases/'+LINUX+'/')+'">当前 Linux 测试版</a><a href="#assets">本版本全部发行文件</a><a href="'+path('download/')+'">软件下载</a></aside></div></section>'
    page('releases/'+t+'/',title,'正式公开版本 '+t+' 的完整发布说明和原始发行文件。','releases/',body)
filters='<div class="release-tools"><label>查找版本或更新内容<input id="release-search" placeholder="例如 v1.6.18、Word、Linux" type="search"></label><label>发行渠道<select id="release-channel"><option value="all">全部公开版本</option><option value="stable">仅正式版</option><option value="preview">仅预发布 / 测试版</option></select></label><p id="release-count" role="status" aria-live="polite">共 '+str(len(rels))+' 个公开版本</p></div><noscript><p>全部版本已展示；无需脚本即可点开每个更新说明。</p></noscript>'
page('releases/','版本更新日志','所有公开历史版本的独立站内更新说明，区分正式版和预发布测试版。','releases/',subhero('CHANGELOG / RELEASE HISTORY','每一次进步，完整可查。','本站保留 '+str(len(rels))+' 个已公开版本的完整发布说明，正式发行与测试渠道明确区分。点击任一版本即可在官网阅读，而不是跳到 GitHub。','<div class="actions">'+btn('releases/'+STABLE+'/','当前正式版',True)+btn('releases/'+LINUX+'/','Linux 当前测试版')+'</div>')+section('所有公开版本','按发布时间排列；支持关键词与发行渠道筛选。草稿及未公开版本不展示。',filters+'<div class="release-list">'+''.join(rows)+'</div>','versions'),'<script src="'+path('portal-assets/release-filter.js')+'" defer></script>')
# Separate public minimal index; no draft or unpublished text.
(W/'releases'/'index.json').write_text(json.dumps([{'tag':r['tag_name'],'title':r['name'],'published_at':r['published_at'],'prerelease':r['prerelease'],'url':path('releases/'+r['tag_name']+'/'),'notes_sha256':hashlib.sha256((r['body'] or '').encode()).hexdigest(),'assets':len(r['assets'])} for r in rels],ensure_ascii=False,indent=2))
print('Generated',len(rels),'published versions;',len(docs),'full on-site manuals; prior archive',old)
