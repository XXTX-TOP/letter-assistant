"""Read-only preflight for the public site. Inspect Git objects, never publish or change a checkout."""
import argparse
from base64 import b64decode
from hashlib import sha1, sha256
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import subprocess
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

SOURCE = '23b7ee4e91879887f11b8d09d0a6c5451584ac0f'
TARGET = '6cda46c520455ade16508ed6432772fc3d63e665'
WORD = '90f0c1c7f34f41c36aacced30a4b0fc2411e3675'
ROOT = 'https://xxtx-top.github.io/letter-assistant/'
GITHUB = 'https://github.com/XXTX-TOP/letter-assistant/'
EDITOR = '65f89d2516a87edc756976c37ec7b56032cca025b5b006183b2a318d890ae966'
LICENSE = 'eeb22423b9dcc07d2cbf1d143e32bb7fa528b6442434afb0cb829c1027ac7479'
HOME = '38302aa5123f534f02e9d6c3c08c9a9b271c4e70be870fd6986f1bbde2802438'
ADD = {'index.html','LICENSE.txt','editor/index.html'}
KEEP = {'.nojekyll','word/manifest.xml','word/taskpane.html','word/taskpane.js',
        'word/version.json','word/commands.html','word/commands.js'}
FONTS = {'e141ea86feab959fd61cbccbd4a421b7ed8b77a4', 'dee3136b44559211dbf2513ba43e5d35126ea71b'}

def require(ok,detail):
    if not ok:
        raise ValueError(detail)

def git(repo,*args):
    return subprocess.check_output(['git','--no-optional-locks','-C',str(repo),*args],
                                   env={**os.environ,'GIT_TERMINAL_PROMPT':'0','GIT_NO_REPLACE_OBJECTS':'1'})

def inventory(repo,rev):
    require(re.fullmatch(r'[0-9a-f]{40}',rev),'full commit ID required')
    result={}
    for line in git(repo,'ls-tree','-rz',rev).split(b'\0'):
        if not line:
            continue
        attrs,name=line.decode('utf-8').split('\t',1)
        mode,kind,oid=attrs.split()
        require(mode=='100644' and kind=='blob','unexpected Git entry: '+name)
        result[name]=oid
    return result

def guard(base,head,mode):
    require(KEEP <= set(head),'missing required Word service or .nojekyll')
    touched={x for x in set(base)|set(head) if base.get(x)!=head.get(x)}
    if mode=='initial':
        require(set(head)-set(base)==ADD and touched==ADD,'only the three site files may be added')
    else:
        require(ADD <= set(base) and ADD <= set(head),'web files missing during Word refresh')
        require(all(x.startswith('word/') for x in touched),'Word refresh touched a non-Word file')
    return sorted(touched)

class Landing(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls=[]
        self.csp=False
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        require(tag not in ('script','iframe','object','embed','form','input','base','video','audio'),
                'unexpected landing page element')
        require(not any(k.startswith('on') or k in ('src','srcset','ping') for k in a),'active landing attribute')
        if tag=='meta' and a.get('http-equiv','').lower()=='content-security-policy':
            self.csp="default-src 'none'" in a['content'] and "form-action 'none'" in a['content']
        if tag=='a':
            self.urls.append(a.get('href'))
        if tag=='link':
            require(a.get('rel')=='icon' and a.get('href','').startswith('data:'),'unexpected linked resource')

def check(repo,base,head,mode):
    before=inventory(repo,base)
    after=inventory(repo,head)
    changed=guard(before,after,mode)
    def data(name):
        return git(repo,'cat-file','blob',after[name])
    tree=git(repo,'rev-parse',head+':word').decode().strip()
    parent=git(repo,'show','-s','--format=%P',head).decode().strip()
    if mode=='initial':
        require(base==SOURCE and head==TARGET and parent==base,'review baseline has changed')
        require(tree==WORD,'Word tree changed')
        require(sha256(data('index.html')).hexdigest()==HOME,'unreviewed landing page')
        parser=Landing()
        parser.feed(data('index.html').decode('utf-8'))
        require(parser.csp and sorted(parser.urls)==sorted([
            './editor/','./LICENSE.txt',GITHUB+'releases',GITHUB+'issues',GITHUB+'blob/v1.6.11/GUIDE.md'
        ]),'landing page navigation')
    word_files=[p for p in after if p.startswith('word/')]
    require(data('.nojekyll')==b'','expected empty .nojekyll marker')
    require(sha256(data('LICENSE.txt')).hexdigest()==LICENSE,'wrong project license')
    editor=data('editor/index.html')
    require(len(editor)==28946684 and sha256(editor).hexdigest()==EDITOR,'wrong Offline release')
    fonts=[]
    for encoded in re.findall(rb'data:font/ttf;base64,([a-zA-Z0-9+/=]+)',editor):
        blob=b64decode(encoded,validate=True)
        digest=sha1(('blob %d\0'%len(blob)).encode()+blob).hexdigest()
        fonts.append(dict(size=len(blob),gitBlob=digest))
    require(len(fonts)==2 and {f['gitBlob'] for f in fonts}==FONTS,'unexpected font payload')
    require(editor.count(b'SIL OPEN FONT LICENSE')==2,'missing embedded font notices')
    manifest=ET.fromstring(data('word/manifest.xml'))
    resources={urlsplit(v).path[len('/letter-assistant/'):] for node in manifest.iter()
               for v in node.attrib.values() if v.startswith(ROOT+'word/')}
    require('word/taskpane.html' in resources and resources<=set(word_files),'manifest target missing')
    controls=[]
    legacy={k:v for k,v in after.items() if k not in ADD}
    for name,simulation_base,replacement,kind in (
        ('earlier pages-web root',legacy,{k:v for k,v in after.items() if k in ADD or k=='.nojekyll'},'initial'),
        ('changed add-in file',legacy,{**after,'word/taskpane.html':'wrong-version'},'initial'),
        ('word-only full replacement',after,legacy,'refresh-word'),
        ('unapproved new site path',legacy,{**after,'unexpected.html':'new'},'initial')
    ):
        try:
            guard(simulation_base,replacement,kind)
        except ValueError:
            controls.append(name)
        else:
            raise ValueError('negative control accepted: '+name)
    guard(after,{**after,'word/taskpane.html':'simulated-next-version'},'refresh-word')
    return {'pass':True,'mode':mode,'base':base,'candidate':head,'changes':changed,'wordTree':tree,
            'wordFiles':len(word_files),'wordManifestResources':len(resources),'wordVersion':json.loads(data('word/version.json')),
            'siteTree':git(repo,'rev-parse',head+'^{tree}').decode().strip(),'editorBytes':len(editor),
            'editorSHA256':EDITOR,'licenseSHA256':LICENSE,'fontBlobs':fonts,'rejectedSimulations':controls}

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('repo',type=Path)
    parser.add_argument('--base',default=SOURCE)
    parser.add_argument('--candidate',default=TARGET)
    parser.add_argument('--mode',choices=['initial','refresh-word'],default='initial')
    args=parser.parse_args()
    print(json.dumps(check(args.repo,args.base,args.candidate,args.mode),indent=2))
