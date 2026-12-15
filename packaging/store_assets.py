"""Compile only the public editor's own sources. Never process an imported document."""
import json
import re
from pathlib import Path

# Patches are scoped to source files, including the separate DOCX worker. Require
# expected anchors so a new template cannot silently restore a customer default.
def section(text, start, stop, replacement=''):
    if text.count(start) != 1:
        raise ValueError(f'Check the store source boundary {start!r}')
    i = text.index(start)
    return text[:i] + replacement + text[text.index(stop, i + len(start)):]


def source(name, text):
    # Keep the public editor's browser-side state separate from the company editor.
    text = text.replace("'bfwy.", "'letter.store.")
    if name == 'header.html':
        text = section(text, '<link rel="icon"', '<title>')
        text = section(text, '<img class="mark"', '<h1>')
        text = section(text, '<label class="field"><span>内置发文单位', '\n',
                       '<select hidden id="letterCenter"></select>')
        text = section(text, '<script type="application/octet-stream" id="liftArtPng">', '<script>')
        text, marker, assets = text.partition('const brandVectors=')
        if not marker or not assets.rstrip().endswith("%%RECORDKEY%%'}\n};"):
            raise ValueError('Check the end of the HTML asset declarations')
    elif name == 'song.js':
        text = section(text, 'const editorArt={', 'const writeLetter=', 'const editorArt={};\n')
    elif name == 'preview.js':
        text = section(text, '<img alt="北方物业"', '</div>')
    elif name == 'docx.js':
        # Preserve the letter's first horizontal rule, paragraph position and
        # page numbering. With no static image, even image #4 can be user content.
        text = section(text, 'function documentArtwork(', 'function makeDocx(', 'function documentArtwork(){return {}}\n')
        text = section(text, '  // Every supported Office reader', '  return `<w:r><w:drawing>',
                       """  const blip='<a:blip r:embed="rId'+ref+'"/>';\n""")
    elif name == 'project-preview.js':
        text = section(text, '  if(m.liftPaper)', '  if(m.header.notice)')
        text = section(text, '   const src=source===', '   return \'<img class="noticeMark"',
                       "   const src=url,alt='自定义页眉标识';\n")
        text = section(text, '  const style=document.documentElement.style;', '  return `<div class="recordHead')
        text = re.sub(r"   const (mark|background)=(?:branding|m.header.watermark)\?.*?;\n",r"   const \1='';\n",text)
    elif name == 'project-docx.js':
        text = section(text, ' if(m.liftPaper){', 'if(m.assessment){', ' ')
        text = section(text, '  // Use one floating drawing', '  const f=face(', "  const background='';\n")
        text = section(text, '   const north=source===', '   return draw.replace(',
                       "   const draw=imageRun(url,w,h,rs,'自定义页眉标识');\n")
        text = re.sub(r"  const (mark|logo|seal)=branding\?imageRun\(.*?;\n",r"  const \1='';\n",text)
    elif name == 'project-editor.js':
        text = section(text, ' // Built-in sites are not part', ' function refreshPicker()',
                       ' function reflectCenter(){}\n')
    elif name == 'resident.js':
        text = section(text, ' const centers=', ' const numbered=',
                       " const centers=[],defaults={issuer:'',issued:''};\n")
    elif name == 'register.js':
        text = section(text, '  const matches=[...new Set([issuer', '  const explicit=')
        text = section(text, '  const project=explicit||', '  const num=', '  const project=explicit;\n')
    elif name == 'forms-ui.js':
        text = section(text, "'<div class=\"wfChecks\">'+(def.id", "   '<label class=\"check\"><input type=\"checkbox\" id=\"wfEmbed\"",
                       "'<div class=\"wfChecks\">'+\n")
    elif name == 'contract-ui.js':
        text = section(text, "[['branding','北方物业", "['embed','Word 内嵌字体']", '[')
    elif name == 'project-special.js':
        text = section(text, "  $('brandLabel').textContent=", '  for(const id of', "  $('brandField').hidden=true;\n")
    elif name == 'project.js':
        text = section(text, "   intro:'为统筹推进各项工作", "  });\n  const mask=",
                       "   intro:'',when:'',early:'',venue:'',attendees:'',agenda:[''],rules:['']\n")
        text = section(text, "   issuer:record||brief||publicView", "   box:record?", "   issuer:'',dept:'',\n")
        # Suppress legacy flags in generated stationery only. The caller's
        # draft and the separate custom left/right picture objects stay intact.
        text = section(text, '   if(value===\'none\')continue;', '  if(marks.length)', """   if(typeof value==='string')continue;
   const ratio=value.w/value.h,w=Math.min(116,height*ratio),h=w/ratio;
   marks.push({side,source:'custom',w,h,y:mid-h/2,url:value.url});
  }
""")
    for old, new in REPLACEMENTS.get(name, {}).items():
        if old not in text:
            raise ValueError(f'Check store replacement in {name}: {old!r}')
        text = text.replace(old, new)
    return text


REPLACEMENTS = {
    'header.html': {'工作联系函助手 · 北方物业':'工作联系函助手'},
    'letter.js': {
        ".toLowerCase().replace(/紫樾府/g,'紫境雅苑')":".toLowerCase()",
        "to:'鑫远集团长沙项目开发管理中心'":"to:''",
        "org:'深圳市北方物业管理有限公司',branch:'湖南分公司',stem:'BFWY/HN'":"org:'',branch:'',stem:'LH'",
    },
    'docx.js': {
        'const photo=owner===links&&(m.project||owner.length>3);':'const photo=owner===links;',
        'imageRun(art.logo,1027430/12700,295910/12700)':"''",
        "photo?'函件插图':'北方物业'":"photo?'函件插图':'页眉图片'",
    },
    'project.js': {
        "left:'north',right:'key'":"left:'none',right:'none'",
        "venue:record?'物业办公室':'',recordCode:'JL-XZ-06B',effective:'23-05-26'":"venue:'',recordCode:'',effective:''",
        "branding:true,grid":"branding:noticeBrand(kind),grid",
        " function buildModel(d){":" function buildModel(d){\n  d={...d,branding:false};",
        "when:'17:40'":"when:''",
    },
    'notice-brand.js': {
        "north:'北方物业',key:'金钥匙',":"",
        "typeof value==='string'?value:'custom'":"typeof value==='string'?'none':'custom'",
        "id==='custom'?value.url:vectorData(id==='north'?'gold':'seal')":"value.url",
    },
    'project-panel.html': {
        '内置客户服务中心':'客户服务中心',
        '使用原表的北方物业和金钥匙标识':'使用自定义页眉图片',
        '如 1-101，自动带入标题和主送':'填写后自动带入标题和主送',
    },
    'contract.js': {"terms,watermark:true":"terms,watermark:false"},
    'contract-print.js': {
        "(d.branding?'深圳市北方物业管理有限公司湖南分公司':'')+'费用合同'":"'费用合同'",
        'watermark:q.watermark':'watermark:false',
    },
    'daily.js': {"project:'紫境雅苑一期'":"project:''"},
    'resident.js': {
        'centers,greeting,applyCenter,':'centers,',
        "start:'14:00',end:'16:00',place:'融泽府12栋',company:'电梯维保单位'":"start:'',end:'',place:'',company:''",
        "salutation:'尊敬的融泽府业主：',issuer:'融泽府物业服务中心'":"salutation:hello,issuer:''",
        "holiday:'国庆'":"holiday:''",
    },
    'register.js': {
        ' Never let 5-704 select 15-704 or 5-7041.':'',
    },
    'forms-layout.js': {"liftPaper:true,header:{branding:true},date:q.day":"date:q.day"},
    'forms.js': {
        "id?'RC-'+(id===12?'ZW':'GW')+'-'+id:''":"id?'FORM-'+id:''",
        'RC-ZW-12 ':'','RC-GW-46 2024修改版 ':'','RC-GW-59 ':'','维保安排表 底图':'维保安排表',
    },
    'forms-ui.js': {
        "def.id===46?' · 2024 修改版':''":"''",
        '原表含员工同意处罚结果的印刷声明。请核对适用范围，留给员工本人签署。':'员工意见及签字栏留给本人填写。',
    },
    'register-ui.js': {'输入完整房号如 5-704，输入 5栋 查整栋':'输入完整房号或楼栋名称'},
    'daily-ui.js': {
        '地坪漆（2条）｜车库：主要未整改内容':'专业（条数）｜区域：主要未整改内容',
        '1. 2-601（3条）：主要未整改内容':'房号（条数）：主要未整改内容',
        '例 2-601':'填写完整房号',
    },
    'template-preset.js': {'RC-GW-57/58':'FORM-57/58',
        'const knownNames=text=>text.match(/紫樾府|紫境雅苑|融泽府/g)||[];':'const knownNames=()=>[];'},
    'assessment.js': {
        "JL-RS-50":"FORM-26", "25-07-01":"____________",
        "本人同意以上的处罚结果，对此无疑义，并将在日后工作中自觉遵守公司的各项管理规定。":"员工意见：________________________________________",
    },
    # A newly reconstructed draft has no embedded typeface files. Inherit the
    # same channel setting as a fresh letter. Explicit JSON choices stay intact.
    'word-letter.js': {
        "sync:true,embed:true,subject,to,body,blocks:[]":
            "sync:true,embed:letterTools.embedDefault,subject,to,body,blocks:[]",
        "level:'普通',embed:true,sync:true,to:'',blocks:[]":
            "level:'普通',embed:letterTools.embedDefault,sync:true,to:'',blocks:[]",
    },
    'word-difference.js': {
        '北方物业|金钥匙标识|维保通知底图':'页眉图片|自定义页眉标识',
    },
    'word-forms.js': {'生效时间：25-07-01':'生效时间：____________'},
}


def guide(raw):
    articles=json.loads(raw)
    for lines in articles:
        for i, text in enumerate(lines):
            if '北方物业' in text or '金钥匙' in text:
                text='通知和公告默认不显示标识。可在“页眉标识”中选择有权使用的图片，左右两侧可分别设置。'
            if '同网协作前请用副本改选内置标识' in text:
                text='自定义页眉图片随本稿保存。对外发送前请确认图片使用范围。'
            text=text.replace('例如累计 12,331 条、销项 123 条，未销项为 12,208 条。','')
            text=text.replace('例如“合同含税总价为 12,000.00 元”。','')
            text=text.replace('另核等级、次数和印刷声明是否适用','另核等级和次数')
            lines[i]=text.replace('RC-GW-48','FORM-48').replace('JL-RS-50','FORM-26')
    return json.dumps(articles, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')


FORBIDDEN = ('北方物业','金钥匙','融泽府','紫樾府','紫境雅苑','鑫远','湖南分公司','BFWY/HN',
             'JL-XZ-06B','JL-RS-50','RC-GW-','RC-ZW-','12,331','12,208','23-05-26','25-07-01',
             'brandVectors','vectorData(','liftArtPng','art.logo','%%VECTOR_ART%%','%%BRAND%%',
             '%%LOGO%%','%%LIFTPAPER%%','%%REQUESTMARK%%','%%RECORD','%%CTANNUAL%%','%%CTJOB%%','%%CTWATER%%')


# macOS 26 WebKit needs the App Sandbox client capability even to launch
# a file-only page. Keep this editor restricted to inline assets, workers and
# the native font/file handlers. Reject even a single broadened directive.
OFFLINE_CSP = "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data: blob:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; worker-src blob:; connect-src letterfont: letterfile:; base-uri 'none'; form-action 'none'\">"


def verify(html):
    if html.count(OFFLINE_CSP) != 1 or OFFLINE_CSP not in html[:768]:
        raise ValueError('Store editor requires its local-only content security policy')
    for item in FORBIDDEN:
        if item in html:
            raise ValueError(f'Unexpected store content: {item}')
    if re.search(r'data:(?:image/[^,\s"\']+|font/[^,\s"\']+),[a-zA-Z0-9+/]{24}|<script[^>]+type="image/svg\+xml"', html, re.I):
        raise ValueError('Unexpected built-in image or font in store editor')
    # Keep required attribution in the UI and third-party copyright notices only.
    emails=set(re.findall(r'[A-Za-z0-9_.+-]{1,64}@[A-Za-z0-9_.-]+\.[a-zA-Z]{2,}',html))
    if emails-{'xxtxtop@gmail.com','emn178@gmail.com'} or re.search(r'(?<!\w)1[3-9][0-9]{9}(?!\w)', html, re.ASCII):
        raise ValueError('Unexpected contact details in store editor')
    license_text=(Path(__file__).resolve().parents[1]/'LICENSE').read_text(encoding='utf-8')
    if license_text.replace('--','- -') not in html:
        raise ValueError('The store package must retain the original author license')
