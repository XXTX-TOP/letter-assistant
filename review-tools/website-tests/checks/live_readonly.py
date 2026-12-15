"""Fixed-endpoint GETs. No login, publication, settings change, upload, or redirect following."""
from datetime import datetime, timezone
from hashlib import sha256
import json
import shutil
import subprocess
import os
import argparse
import re
from check_site import EDITOR, HOME, LICENSE, SOURCE, ROOT, GITHUB
from concurrent.futures import ThreadPoolExecutor

WORD_ASSETS={
    'word/taskpane.html':'4f1a80c03eb0f68504e7f13c13cc05249db7f0633677fb6c77352babc2ec01e5',
    'word/manifest.xml':'a716206f29be1d9381f9ed3492122d3ed1e9490d01063baf67aba4595ebc60eb',
    'word/commands.html':'79448b07dec5741d698e70f5f06d11eef06413996e200b7689264a44796ffd7d',
    'word/version.json':'e8fca2a9395f63c8b1fb31763452b04054d735132fb61c23fb3fed466eba3bb3'
}

def clock():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')

def api(endpoint,query):
    if not shutil.which('gh'):
        return {'unknown':'gh not installed'}
    try:
        p=subprocess.run(['gh','api','--hostname','github.com','--method','GET',
                         'repos/XXTX-TOP/letter-assistant'+endpoint,'--jq',query],
                         env={**os.environ,'GH_PROMPT_DISABLED':'1','GH_NO_UPDATE_NOTIFIER':'1'},
                         stdin=subprocess.DEVNULL,capture_output=True,timeout=18)
        if p.returncode:
            if endpoint.endswith('heads/pages-web') and b'HTTP 404' in p.stderr:
                return {'httpStatus':404}
            return {'unknown':'API permission, connection or status error'}
        return json.loads(p.stdout)
    except (subprocess.TimeoutExpired,OSError,ValueError):
        return {'unknown':'API result unavailable'}

def fetch(entry):
    name,url=entry
    # -q disables user config. No cookies or Authorization. No redirect following.
    cmd=['curl','-q','--silent','--show-error','--proto','=https','--connect-timeout','6',
         '--max-time','30','--max-filesize','32000000','--write-out','\n%{http_code}\t%{content_type}\t%{redirect_url}',url]
    try:
        p=subprocess.run(cmd,stdin=subprocess.DEVNULL,capture_output=True,timeout=34)
        if p.returncode:
            return name,{'url':url,'error':'curl exit '+str(p.returncode)}
        content,meta=p.stdout.rsplit(b'\n',1)
        status,kind,target=meta.decode().split('\t',2)
        row={'url':url,'status':int(status),'type':kind.split(';')[0],
             'bytes':len(content),'sha256':sha256(content).hexdigest(),'timeUTC':clock()}
        if target:
            row['redirectToRepo']=target.rstrip('/')==GITHUB.rstrip('/')
        if name=='wiki':
            row['hasHomeCopy']=all(k.encode() in content for k in ['打开草稿','备份与恢复','问题反馈'])
            row['hasEditorLink']=(ROOT+'editor/').encode() in content
        return name,row
    except (subprocess.TimeoutExpired,OSError,ValueError):
        return name,{'url':url,'error':'no usable HTTP response'}

def assess(report,phase,expected,home):
    repo,site,build,ref=[report[k] for k in ('repository','pages','build','wordBranch')]
    urls=report['http']
    def served(k,h,kind):
        row=urls.get(k,{})
        return row.get('status')==200 and row.get('sha256')==h and row.get('type') in kind
    checks={
       'config':site.get('build_type')=='legacy' and site.get('source')=={'branch':'codex/word-pages','path':'/'} and
                site.get('html_url')==ROOT and site.get('https_enforced') is True and site.get('cname') is None and
                site.get('public') is True and repo.get('visibility')=='public',
       'publishedCommit':ref.get('sha')==expected==build.get('commit') and site.get('status')=='built' and build.get('status')=='built',
       'wordFiles':all(served(k,h,{'xml':('application/xml','text/xml'), 'html':('text/html',),
                                      'json':('application/json',)}[k.split('.')[-1]]) for k,h in WORD_ASSETS.items()),
       'downloadsAndIssues':repo.get('has_issues') is True and all(urls[k].get('status')==200 for k in ('issues','releases'))
    }
    if phase=='before':
        checks.update(baselineOnly=all(urls[k].get('status')==404 for k in ('home','editor')),
                      branchAbsent=report['pagesWeb'].get('httpStatus')==404)
    else:
        checks.update(home=served('home',home,('text/html',)),editor=served('editor',EDITOR,('text/html',)),
                      license=served('license',LICENSE,('text/plain',)))
    wiki=urls['wiki']
    if phase=='complete':
        checks['wiki']=repo.get('has_wiki') is True and wiki.get('status')==200 and wiki.get('hasHomeCopy') and wiki.get('hasEditorLink')
    elif phase=='before':
        checks['wikiOff']=repo.get('has_wiki') is False and wiki.get('status')==302 and wiki.get('redirectToRepo')
    return checks

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--phase',choices=['before','pages','complete'],default='before')
    p.add_argument('--published',help='approved real deployment commit after review')
    p.add_argument('--home-sha256',default=HOME,help='reviewed home hash after Wiki navigation change')
    args=p.parse_args()
    expected=args.published or (SOURCE if args.phase=='before' else '')
    if not re.fullmatch('[a-f0-9]{40}',expected) or not re.fullmatch('[a-f0-9]{64}',args.home_sha256):
        p.error('Use the full approved deployment SHA and reviewed homepage SHA-256.')
    report={'phase':args.phase,'startUTC':clock(),'expectedPublished':expected,'expectedHomeSHA256':args.home_sha256}
    endpoints={'home':ROOT,'editor':ROOT+'editor/','wiki':GITHUB+'wiki','releases':GITHUB+'releases','issues':GITHUB+'issues',
               **{k:ROOT+k for k in WORD_ASSETS}}
    if args.phase!='before':
        endpoints['license']=ROOT+'LICENSE.txt'
    jobs={
      'repository':('','{visibility,has_pages,has_wiki,has_issues}'),
      'pages':('/pages','{html_url,source,status,build_type,https_enforced,cname,public}'),
      'build':('/pages/builds/latest','{commit,status,created_at,updated_at}'),
      'wordBranch':('/git/ref/heads/codex/word-pages','{sha:.object.sha}'),
      'pagesWeb':('/git/ref/heads/pages-web','{sha:.object.sha}'),
    }
    with ThreadPoolExecutor(max_workers=3) as pool:
        api_jobs={k:pool.submit(api,*data) for k,data in jobs.items()}
        report['http']=dict(pool.map(fetch,endpoints.items()))
        report.update({k:j.result() for k,j in api_jobs.items()})
    report['checks']=assess(report,args.phase,expected,args.home_sha256)
    report['matchesExpectedPhase']=all(report['checks'].values())
    report['endUTC']=clock()
    print(json.dumps(report,ensure_ascii=False,indent=2))
    return 0 if report['matchesExpectedPhase'] else 1

if __name__=='__main__':
    raise SystemExit(main())
