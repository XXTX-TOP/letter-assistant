"""One language-only editor shell with synthetic IDs and no font, filing or personal assets."""
from pathlib import Path
import re
import runpy
import sys

root = Path(__file__).resolve().parents[2]
src = root / 'src'
embed = runpy.run_path(str(src / 'app-locale/bundle.py'))['embed']


def read(name):
    return (src / name).read_text(encoding='utf-8')


marker = '<script type="text/plain" id="ledgerDigestSource">'
html = read('header.html').split(marker)[0] + marker + '</script>'
for token, name in [('WORKSPACE_NAV', 'workspace-nav.html'), ('WORKSPACE_CSS', 'workspace.css'),
                    ('PROJECT_UI', 'project-panel.html'), ('WORD_PANEL', 'word-panel.html')]:
    html = html.replace('%%' + token + '%%', read(name))
html = re.sub(r'%%[A-Z_]+%%', '', html)
html = re.sub(r'@font-face\{[^}]+\}', '', html)
# Exercise the real menu button and list generator with two synthetic registrations.
picker = read('project-editor.js')
picker = picker[picker.index(' function button(name,'):picker.index(" $('projectLook').onclick")]
bootstrap = """
<script>
 const $=id=>document.getElementById(id);
 const visible=(id,on)=>$(id).hidden=!on;
 const original='工作联系函',groupId='标准公文';
 let group=groupId,kind=original;
 const items=new Map([original,'通知'].map(name=>[name,{group:groupId,guide:'语种测试'}]));
 const groups=new Map([[groupId,[...items.keys()]]]);
 const rectification={},projectRequest={};
 const choose=id=>{kind=id;$('docName').textContent=id;browse(false)};
 """ + picker + """
 const pin=button('工作联系函',true,$('quickTypes'),()=>choose(original));
 pin.dataset.templateKind=original;
 pin.insertAdjacentHTML('afterbegin','<svg></svg>');
 const heading=document.createElement('h3');
 heading.textContent='通知与提示';
 $('quickTypes').append(heading);
 const short=button('突发事件',false,$('quickTypes'),()=>choose('突发事件处理记录表'));
 short.dataset.templateKind='突发事件处理记录表';
 short.setAttribute('aria-label',short.dataset.templateKind);
 window.testRole='language-shell';
 const native=document.createElement('button');
 native.id='nativeBodyOpen';native.type='button';native.textContent='独立编辑';
 $('count').before(native);
 $('entry').hidden=false;
 $('chooseType').setAttribute('aria-expanded','false');
 $('sheets').textContent='通知 · 函件主题';
 $('quickClose').textContent='通知';
</script>
</body></html>
"""
result = embed(html + bootstrap, root, False)
sys.stdout.buffer.write(result.encode('utf-8'))
