"""Offline, no writes. Use tree metadata, purely synthetic contents and in-memory stat calls."""
import argparse
import contextlib
import hashlib
from io import BytesIO, StringIO
import itertools
import json
import os
from pathlib import Path
import stat
from types import SimpleNamespace
import subprocess
import sys
from unittest.mock import patch

if not __debug__:
    raise SystemExit('Run without -O')
root=Path(__file__).resolve().parent
sys.dont_write_bytecode=True
sys.path.insert(0, str(root))
import check_word_pages as guard
import proposal

OLD='23b7ee4e91879887f11b8d09d0a6c5451584ac0f'
BASE='6cda46c520455ade16508ed6432772fc3d63e665'
EDITOR='fe669f0442e0da3bc12a44a9e2e5b268294b4e22'
CODE='3b6aeb37dbd5dadf13ebaa0e7dff65bfb929f8f9'
SHA=lambda b:hashlib.sha256(b).hexdigest()
raw=(root/'current.ls-tree').read_bytes().replace(b'\n',b'\0')
raw_old=(root/'legacy.ls-tree').read_bytes().replace(b'\n',b'\0')
staged=(root/'current.index-records').read_bytes().replace(b'\n',b'\0')
old=guard.tracked(raw_old)
site=guard.tracked(raw)
web={p:site[p] for p in guard.SITE}
rejected=[]


def require_refusal(label, fn, *args, **kwargs):
    try:
        fn(*args,**kwargs)
    except ValueError as exc:
        rejected.append([label, str(exc)[:100]])
    else:
        raise AssertionError('should have refused '+label)


def oid(data, kind='blob'):
    return hashlib.sha1(f'{kind} {len(data)}\0'.encode()+data).hexdigest()


def tree(files):
    parts={}
    for path,value in files.items():
        name,sep,tail=path.partition('/')
        if not sep:
            parts[name]=value
        else:
            parts.setdefault(name+'/',{})[tail]=value
    data=b''
    for path,value in sorted(parts.items()):
        folder=path.endswith('/')
        mode='40000' if folder else '100644'
        key=tree(value) if folder else value
        data+=f"{mode} {path.rstrip('/')}\0".encode()+bytes.fromhex(key)
    return oid(data, 'tree')


def checks():
    assert SHA(raw_old)=='8fb5fe227b1a250d233cce76273554b7cf87e3863e168d270d78ab4ac50ae590'
    assert SHA(raw)=='748f9f176de0aa17d33ec659abc334b83e36fd2701b816f14185b84f2de4ae1d'
    assert SHA(staged)=='5380a81cf321d188b3765a1797100d2df136246b60d2a91c742ed552d0bc0ab1'
    assert tree(old)=='2bbd11609648aac67ca7a2f311985e7ff373124f'
    assert tree(site)=='47e076f6160359e631c7a721e6876778ee0473e1'
    assert len(old)==69 and len(site)==72 and site==old|web==guard.tracked(staged,True)
    assert tree(site|{'editor/index.html':EDITOR})=='848ad2e1f1611c54f3fa36b6b58906d173d64dd0'
    for n in (1,2):
        for keys in itertools.combinations(sorted(web),n):
            require_refusal('partial web '+','.join(keys),guard.validate,old|{p:site[p] for p in keys})
    for path in ['.nojekyll.bak','.nojekyll/x','editor/extra','editor/INDEX.html','editor/index.html\n',
                 '.github/test','word/private.js','word/icons/extra.png','word/../index.html','word/.keep',
                 'word/icons/remote/entry','word/tab\thtml','always.exe','word','editor','word\\bad','外部']:
        require_refusal('extra '+repr(path),guard.validate,site|{path:oid(b'extra')})
    for path in ['.nojekyll','word/version.json','word/manifest.xml','word/icons/app32.png','word/taskpane.html']:
        require_refusal('missing '+path, guard.validate, {p:v for p,v in site.items() if p!=path})
    for path in sorted(web)+['.nojekyll','word/engine.js']:
        value=oid(b'changed') if path=='.nojekyll' else oid(b'')
        require_refusal('marker or empty '+path, guard.validate,site|{path:value})
    require_refusal('unsafe incoming root',guard.validate,site,source=True)
    require_refusal('missing incoming resource',guard.verify,site,site,site,{k:v for k,v in old.items() if k!='word/editing.js'})
    for path in ['.nojekyll','editor','editor/index.html','word','word/icons','word/engine.js','word/icons/app32.png']:
        updated=[]
        for row in raw.split(b'\0'):
            if row.endswith(b'\t'+path.encode()):
                row=b'120000 blob '+row.split(b' ',2)[2]
            updated.append(row)
        require_refusal('symlink at '+path, guard.tracked,b'\0'.join(updated))
    for scenario,mode in [('submodule',b'160000 commit'),('executable',b'100755 blob')]:
        require_refusal(scenario,guard.tracked,raw.replace(b'100644 blob',mode,1))
    require_refusal('untracked git tree',guard.tracked,raw+b'040000 tree '+b'0'*40+b'\tother\0')
    require_refusal('duplicate',guard.tracked,raw+raw.split(b'\0')[0]+b'\0')
    require_refusal('truncated',guard.tracked,raw[:-1])
    require_refusal('empty index',guard.tracked,b'',True)
    require_refusal('unmerged index',guard.tracked,staged.replace(b' 0\t',b' 3\t',1),True)
    require_refusal('symlink index',guard.tracked,staged.replace(b'100644 ',b'120000 ',1),True)


def simulate():
    # Synthetic Word contents, real site Git object names. Never modify the frozen Pages tree.
    new=old|{'word/engine.js':oid(b'// simulated release'),'word/version.json':oid(b'{"example":2}')}
    later=new|{'word/editing.js':oid(b'// simulated newer editing.js')}
    next_web=web|{'editor/index.html':EDITOR}
    def word(head,incoming):
        result=head|{p:incoming[p] for p in guard.WORD}
        plan=guard.verify(head,head,head,incoming)
        assert guard.verify(head,result,result,incoming,plan)==plan
        assert {p for p in head if head[p]!=result[p]}<=guard.WORD
        return result
    def pages(head,before,after):
        guard.validate(head)
        assert {p:v for p,v in head.items() if p in guard.SITE}==before
        merged={p:v for p,v in head.items() if p not in guard.SITE}|after
        assert {k:merged[k] for k in guard.LEGACY}=={k:head[k] for k in guard.LEGACY}
        return guard.validate(merged)
    one=pages(word(old,new),{},web)
    two=word(pages(old,{},web),new)
    assert one==two==new|web
    a=pages(word(site,new),web,next_web)
    b=word(pages(site,web,next_web),new)
    assert a==b==new|next_web
    after=word(a,later)
    assert pages(after,next_web,web)==later|web
    assert pages(after,next_web,{})==later
    assert word(after,new)==new|next_web
    assert word(after,old)==old|next_web
    assert word(after,later)==after
    assert word(site,old)==site
    plan=guard.verify(site,site,site,new)
    require_refusal('dirty checkout',guard.verify,site,site,a,new)
    require_refusal('pre-staged change',guard.verify,site,one,one,new)
    require_refusal('stale copy',guard.verify,site,site,site,new,plan)
    require_refusal('changed editor',guard.verify,site,a,a,new,plan)
    require_refusal('removed website',guard.verify,site,new,new,new,plan)
    require_refusal('changed working tree',guard.verify,site,one,a,new,plan)
    require_refusal('release switched mid-copy',guard.verify,site,later|web,later|web,later,plan)
    require_refusal('head switched mid-copy',guard.verify,one,one,one,new,plan)
    require_refusal('empty plan',guard.verify,site,one,one,new,'')
    return {'kind':'in-memory model only','addWordFirst':tree(one),'addPagesFirst':tree(two),
            'editorWordFirst':tree(a),'editorPagesFirst':tree(b),'newerWord':tree(after),
            'undoEditor':tree(pages(after,next_web,web)),'undoAllWeb':tree(pages(after,next_web,{})),
            'undoWord':tree(word(after,old)), 'wordKeptOnWebRollback':True, 'webKeptOnWordRollback':True,
            'sameSourceNoChange':True}


def memory_disk():
    # In-memory filenames, stat and content only. Even the symlink cases do
    # not create a real directory, checkout, link, or workflow.
    def read(checkout, target='', failure=''):
        keys=site if checkout else old
        values={k:(k.encode() if k!='.nojekyll' else b'') for k in keys}
        dirs={'', 'word','word/icons'} | ({'editor','.git'} if checkout else set())
        paths=dirs | set(keys)
        relative=lambda p: '' if p==Path('/mock') else p.relative_to('/mock').as_posix()
        def lstat(p):
            name=relative(p)
            assert name in paths, name
            mode=(stat.S_IFDIR|0o755 if name in dirs else stat.S_IFREG|0o644)
            links=1
            if name==target:
                if failure=='symlink':mode=stat.S_IFLNK|0o777
                if failure=='hardlink':links=2
                if failure=='fifo':mode=stat.S_IFIFO|0o600
                if failure=='executable':mode|=0o100
            return SimpleNamespace(st_mode=mode,st_nlink=links,st_size=len(values.get(name,b'')))
        def children(p):
            name=relative(p)
            result={os.path.basename(f) for f in paths if f and os.path.dirname(f)==name}
            if name==target and failure=='extra':result.add('.ignored')
            return result
        def stream(p,mode):
            assert mode=='rb' and (not failure or relative(p)!=target)
            return BytesIO(values[relative(p)])
        with patch.object(Path,'lstat',lstat),patch.object(Path,'open',stream),patch.object(os,'listdir',children):
            actual=guard.disk(Path('/mock'), keys, checkout=checkout)
        assert actual=={k:oid(v) for k,v in values.items()}
    for checkout in (False,True):
        read(checkout)
        desc='disk destination' if checkout else 'disk source'
        paths=['','word','word/icons','word/icons/app64.png','word/taskpane.js','.nojekyll']
        if checkout:paths+=['editor','editor/index.html','.git']
        for p in paths:
            require_refusal(desc+' symlink '+(p or '/'),read,checkout,p,'symlink')
        for problem in ('hardlink','fifo','executable'):
            require_refusal(desc+' '+problem,read,checkout,'word/engine.js',problem)
        for p in ['','word','word/icons']+(['editor'] if checkout else []):
            require_refusal(desc+' extra '+(p or '/'),read,checkout,p,'extra')


def command_contract():
    # Drive the proposed CLI with read-only synthetic Git responses.
    def read(argv,env):
        assert argv[:2]==['git','--no-optional-locks'] and env.get('GIT_ALLOW_PROTOCOL')=='file'
        assert argv[2:] in (['ls-tree','-rtz','HEAD'],['ls-files','-sz'])
        return raw if argv[2]=='ls-tree' else staged
    def contents(path, expected, checkout=False):
        assert (checkout and expected==site) or (not checkout and expected==guard.LEGACY)
        return site if checkout else old
    with patch.object(subprocess,'check_output',read),patch.object(guard,'disk',contents),\
         patch.object(Path,'lstat',return_value=SimpleNamespace(st_mode=stat.S_IFDIR)):
        with contextlib.redirect_stdout(StringIO()) as out:
            guard.main(['public','before'])
        key=out.getvalue().strip()
        assert len(key)==64
        guard.main(['public','staged',key])
        require_refusal('unknown phase',guard.main,['public','invalid'])
        require_refusal('missing seal',guard.main,['public','staged'])
        with patch.object(subprocess,'check_output',side_effect=subprocess.CalledProcessError(128,['git'])):
            try:guard.main(['public','before'])
            except subprocess.CalledProcessError:rejected.append(['Git read error','fail closed'])
            else:raise AssertionError('Git failure suppressed')


def readgit(path,*cmd):
    return subprocess.check_output(['git','--no-optional-locks','-C',str(path),*cmd],env={
        **os.environ,'GIT_ALLOW_PROTOCOL':'file','GIT_NO_LAZY_FETCH':'1','GIT_TERMINAL_PROMPT':'0'})


def run(args):
    assert SHA(proposal.patch().encode())=='85f059068248acf9da228a93c11d2bd6f4691326c515f2c05764903193579e3b'
    before,after=proposal.content()
    assert before.splitlines()[73].startswith('          test -z "$(git ls-files')
    assert before.replace(proposal.OLD,'')==after.replace(proposal.NEW,'')
    assert '[[ -d published && ! -L published ]]' in after
    assert 'rsync -ac --delete "$RUNNER_TEMP/public/word/" word/' in after and 'git add -A -- word/' in after
    assert 'git push origin HEAD:refs/heads/codex/word-pages' in after and '--force' not in after
    checks()
    sim=simulate()
    memory_disk()
    command_contract()
    program=after.split('        run: |\n')[-1]
    subprocess.run(['bash','-n'],input=program.encode(),check=True)
    extra={'bashSyntax':True,'actionlint':False,'realSnapshotChecked':False,'gitApplyCheck':False}
    if args.lint:
        for data in (before,after):
            subprocess.run(['actionlint','-no-color','-'],input=data.encode(),check=True)
        extra.update(actionlint=True,actionlintVersion=subprocess.check_output(['actionlint','-version']).decode().splitlines()[0])
    if args.pages:
        def check_site():
            assert readgit(args.pages,'rev-parse','HEAD').decode().strip()==BASE
            assert readgit(args.pages,'ls-tree','-rtz',OLD)==raw_old
            assert readgit(args.pages,'ls-tree','-rtz',BASE)==raw
            assert readgit(args.pages,'ls-files','-sz')==staged
            assert guard.disk(args.pages,site,checkout=True)==site
        check_site()
        extra['realSnapshotChecked']=True
        if args.source:
            def cli(*args0):
                return subprocess.check_output([sys.executable, '-IB',str(root/'check_word_pages.py'),
                                               str(args.source.resolve()), *args0],cwd=args.pages)
            key=cli('before').decode().strip()
            assert key==guard.verify(site,site,site,old)
            assert cli('staged',key)==b''
            check_site()
            extra['readonlyCliBothPhases']=True
    if args.code:
        def pristine():
            assert SHA(readgit(args.code,'show',CODE+':'+proposal.WORKFLOW))==proposal.BASE
            assert SHA((args.code/proposal.WORKFLOW).read_bytes())==proposal.BASE
            assert not (args.code/proposal.GUARD).exists()
            assert not readgit(args.code,'status','--porcelain')
        pristine()
        subprocess.run(['git','-C',args.code,'apply','--check','--whitespace=error-all','-'],input=proposal.patch().encode(),check=True)
        pristine()
        extra['gitApplyCheck']=True
    return {'base':CODE,'workflowSHA256':proposal.BASE,'oldPages':OLD,'newPages':BASE,
            'patchSHA256':SHA(proposal.patch().encode()),'wordFiles':len(guard.WORD),
            'acceptedCounts':[len(old),len(site)],'simulation':sim,'negativeCount':len(rejected),
            'negatives':rejected,**extra,'realRsync':False,'remoteActions':False,'published':False}


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--pages',type=Path,help='optional isolated copy of the 6cda46c Pages snapshot')
    p.add_argument('--source',type=Path,help='optional local Word-only 23b7ee4 snapshot with no .git directory')
    p.add_argument('--code',type=Path,help='optional clean full checkout containing the reviewed workflow blob')
    p.add_argument('--lint',action='store_true',help='also run actionlint via stdin')
    print(json.dumps(run(p.parse_args()),ensure_ascii=False,indent=2))
