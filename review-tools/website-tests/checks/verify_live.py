"""Offline receipt audit for the actual Pages deployment. No credentials or network access."""
from pathlib import Path
import json
from check_site import SOURCE,TARGET,ROOT,EDITOR,HOME,LICENSE,WORD,require
from verify_pair import verify

folder=Path(__file__).resolve().parents[1]/'evidence'
def read(key):
    return json.loads((folder/(key+'.json')).read_bytes())

before,live,stream=map(read,['before','live-1','streamed'])
actual=read('run')
branch='codex/word-pages'
require(before['matchesExpectedPhase'] and before['wordBranch']['sha']==SOURCE,'prior baseline')
require(all(live['checks'][key] for key in ('config','home','wordFiles','license','downloadsAndIssues')),
        'failed static checks')
require(live['pages']['source']=={'branch':branch,'path':'/'} and live['pages']['status']=='built','published path')
require(live['wordBranch']['sha']==actual['head_sha']==read('commit')['sha']==TARGET and
        actual['head_branch']==branch and actual['conclusion']=='success' and actual['id']>0,'run')
require(read('commit')['parents']==[SOURCE] and read('commit')['tree']==read('site-check')['siteTree'],'commit tree')
require(read('active')==read('deploy')[0] and read('active')['sha']==TARGET and
        read('active')['environment']=='github-pages' and read('active')['ref']==branch,'active deployment')
jobs=read('jobs')
status=read('deploy-status')[0]
require(status['state']=='success' and status['environment_url']==ROOT and
        any(job['name']=='deploy' and job['html_url']==status['log_url'] for job in jobs) and
        all(job['conclusion']=='success' for job in jobs) and
        {(j['id'],j['conclusion']) for j in read('connector-jobs')}=={(j['id'],j['conclusion']) for j in jobs},'jobs')
require(read('remote')['sha']==TARGET and read('remote')['ref']=='refs/heads/'+branch,'one published ref')
trees=[{i['path']:i['sha'] for i in read(x)['tree']} for x in ['baseline-tree','remote-tree']]
require(trees[0]['word']==WORD and all(trees[1][k]==v for k,v in trees[0].items())
        and set(trees[1])-set(trees[0])=={'editor','index.html','LICENSE.txt'},'Word changed')
require(read('editor-tree')['sha']==trees[1]['editor'] and read('editor-tree')['tree']==[
        {'path':'index.html','sha':stream['gitBlob'],'size':stream['bytes'],'type':'blob'}],'editor tree')
release=read('release')
asset=next(i for i in release['assets'] if i['name']=='LetterAssistant-1.6.11-Offline.html')
require(not release['draft'] and not release['prerelease'] and stream['status']==200 and stream['tlsAuthorized']
        and stream['url']==ROOT+'editor/' and stream['bytes']==asset['size']==28946684
        and stream['sha256']==EDITOR and asset['digest']=='sha256:'+EDITOR,'public release vs streamed HTML')
require(live['http']['home']['sha256']==HOME and live['http']['license']['sha256']==LICENSE,'home and license')
s=read('online/smoke')
require(s['passed'] and len(s['requests'])==len(s['http'])==4 and
        all(r['method']=='GET' and not r['hasBody'] for r in s['requests']),'browser traffic')
for phase in ['desktop','mobile']:
    home,editor=[h for h in s['http'] if h['phase']==phase]
    require(home['status']==editor['status']==200 and home['sha256']==HOME and
            editor['url']==stream['url'] and editor['bytes']==stream['bytes'] and
            editor['compressedBytes']==stream['encodedBytes'] and editor['etag']==stream['etag'],'browser hashes and sizes')
verify(folder/'online',None)
require(read('office')['review']['success'] and read('paired')['allPartsEqualToFirstRun'] and
        read('paired')['draftEqualToFirstRun'] and read('paired')['negativeTitleChangeDetected'],'paired sample')
r=read('rollback')
require(r['simulatedReversalTree']==r['expectedBaseTree'] and r['candidate']==TARGET and
        r['wordTreeBeforeAndAfter']==WORD and r['subsequentSyntheticWordChangeKept'] and not r['remoteMutation'],'rollback rehearsal')
print(json.dumps({'pages':'served and tested','commit':TARGET,'run':actual['html_url'],'legacyBuildSHA':live['build']['commit'],
                  'legacyBuildSHAConflicts':True,'editorSha256':EDITOR,'office':True,'filesPreserved':68,
                  'wikiAtCheck':'disabled','realWordPagination':'untested','rollback':'temporary clone only'},indent=2))
