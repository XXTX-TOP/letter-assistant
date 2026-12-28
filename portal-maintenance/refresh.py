#!/usr/bin/env python3
"""Refresh public release sources/Markdown in an isolated temp directory.
Never copies authenticated API snapshots (which may contain drafts) to the site.
Run: python3 portal-maintenance/refresh.py
Requires gh CLI authenticated to GitHub and Python lxml. No pushes or commits.
If stable changed, intentionally keep the 1.6.18 product snapshot pinned;
review current distribution and product statements before updating STABLE in build.py.
"""
import concurrent.futures, json, pathlib, subprocess, tempfile
HERE=pathlib.Path(__file__).resolve().parent
def gh(*args, data=None):
    return subprocess.check_output(['gh','api',*args],input=data)
with tempfile.TemporaryDirectory(prefix='letter-site-public-') as d:
    root=pathlib.Path(d);docs=root/'public-docs';docs.mkdir();rendered=root/'rendered-md';rendered.mkdir()
    pages=json.loads(gh('repos/XXTX-TOP/letter-assistant/releases?per_page=100','--paginate','--slurp'))
    # Authenticate only for transport/rendering; filter out private drafts in memory.
    rel=[r for page in pages for r in page if r.get('draft') is False and r.get('published_at')]
    fields=('tag_name','name','body','published_at','prerelease','draft','html_url','assets')
    rel=[dict((k,r[k]) for k in fields) for r in rel]
    (root/'releases-pages.json').write_text(json.dumps(rel,ensure_ascii=False))
    paths=['GUIDE.md','TEMPLATES.md','WORD-IMPORT.md','ENGINEERING.md','office/word/README.md']
    import base64
    for p in paths:
        data=json.loads(gh('repos/XXTX-TOP/letter-assistant/contents/'+p+'?ref=v1.6.18'))
        (docs/p.replace('/','_')).write_bytes(base64.b64decode(data['content']))
    inputs=[(r['tag_name'],r['body'] or '') for r in rel]+[(p.stem,p.read_text()) for p in docs.glob('*.md')]
    def render(pair):
        n,s=pair
        payload=json.dumps(dict(text=s,mode='gfm',context='XXTX-TOP/letter-assistant'),ensure_ascii=False).encode()
        (rendered/(n+'.html')).write_bytes(gh('markdown','--method','POST','--input','-',data=payload))
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as ex: list(ex.map(render,inputs))
    subprocess.run(['python3',str(HERE/'build.py'),str(root)],check=True)
    subprocess.run(['python3',str(HERE/'verify.py'),str(root)],check=True)
