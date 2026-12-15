"""Check help links and the five-field intake form using saved HTTP receipts only."""
import argparse
import json
from pathlib import Path
import re
from urllib.parse import urldefrag
from copy import deepcopy
from check_site import EDITOR, HOME, LICENSE, ROOT, GITHUB, SOURCE, TARGET, require
from live_readonly import assess

def links(page):
    return re.findall(r'\]\(([^)]+)\)',page)

def support(folder):
    first=(folder/'wiki/Home-before-pages.md').read_text(encoding='utf-8')
    final=(folder/'wiki/Home.md').read_text(encoding='utf-8')
    form=(folder/'support/feedback.md').read_text(encoding='utf-8')
    flow=(folder/'support/support-flow.md').read_text(encoding='utf-8')
    fields=['版本','平台','复现步骤','预期','实际']
    require(re.findall(r'^### (.+)$',form,re.M)==fields,'intake fields')
    require('、'.join(fields) in final,'public intake labels')
    require(all(term in flow for term in ('产品','验收','隐私')) and '不等复现' in flow,
            'escalation')
    require(all(item in first and item in final for item in ('打开草稿','备份与恢复','问题反馈','Windows 10 / 11',
                        'macOS 11','历史包','升级失败','疑似泄露','丢稿','文件打不开','虚构','请勿发送')),
            'missing help topic or scope')
    require('github.io' not in first,'prelaunch page contains Pages URL')
    receipts={}
    for name in ('home','editor','issues','releases','templates','guide','install','license','import'):
        proof=(folder/'evidence'/(name+'.http')).read_text()
        receipts[name]=int(re.search(r'status=(\d+)',proof).group(1))
    articles={'TEMPLATES.md':'templates','GUIDE.md':'guide','README.md':'install','LICENSE':'license',
              'WORD-IMPORT.md':'import'}
    allowed={GITHUB+'blob/v1.6.11/'+p:key for p,key in articles.items()}
    allowed.update({GITHUB+'issues':'issues', GITHUB+'releases':'releases',ROOT:'home',ROOT+'editor/':'editor'})
    for page in [first,final]:
        for link in links(page):
            raw,fragment=urldefrag(link)
            if not raw:
                require(fragment=='问题反馈' and '\n## '+fragment in page,'bad local anchor')
                continue
            require(raw in allowed,'unexpected URL')
            require(not fragment or (allowed[raw]=='guide' and fragment=='备份与换机'),'unexpected fragment')
            if raw.startswith(ROOT):
                require(page==final,'prelaunch link')
            else:
                require(receipts[allowed[raw]]==200,'unavailable help link '+raw)
    require(ROOT in links(final) and ROOT+'editor/' in links(final),'missing public Pages link')
    return {'form':fields,'prelaunchLinkCount':len(links(first)),'finalLinkCount':len(links(final)),
            'supportEvidence':receipts, 'matchedExistingHelpAndReleaseLinks':True,
            'pendingActivation':[ROOT,ROOT+'editor/',GITHUB+'wiki']}

def phase_controls(folder):
    observed=json.loads((folder/'evidence/confirm.json').read_text())
    require(all(assess(observed,'before',SOURCE,HOME).values()),'saved source baseline mismatch')
    require(not all(assess(observed,'complete',SOURCE,HOME).values()),'offline site reported live')
    # Local counterfactuals. No POST, no attempt to make these results true on the host.
    pretend=deepcopy(observed)
    pretend['wordBranch']['sha']=pretend['build']['commit']=TARGET
    pretend['repository']['has_wiki']=True
    pretend['http']['wiki'].update(status=200,hasHomeCopy=True,hasEditorLink=True)
    for name,h,kind in [('home',HOME,'text/html'),('editor',EDITOR,'text/html'),('license',LICENSE,'text/plain')]:
        pretend['http'][name]={'status':200,'sha256':h,'type':kind}
    require(all(assess(pretend,'complete',TARGET,HOME).values()),'complete-phase positive control')
    failures={'wrong editor at HTTP 200':('editor','sha256','stale'),
              'redirected Wiki':('wiki','status',302),
              'lost Word taskpane':('word/taskpane.html','status',404),
              'directory listing at HTTP 200':('home','sha256','other-page'),
              'wrong manifest type':('word/manifest.xml','type','text/html')}
    for title,(name,k,v) in failures.items():
        candidate=deepcopy(pretend)
        candidate['http'][name][k]=v
        require(not all(assess(candidate,'complete',TARGET,HOME).values()),'false pass '+title)
    return {'phaseSimulationOnly':True,'rejectedFixtures':list(failures),'observedOnlineAcceptance':False}

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('packet',type=Path)
    root=parser.parse_args().packet
    print(json.dumps({**support(root),**phase_controls(root)},ensure_ascii=False,indent=2))
