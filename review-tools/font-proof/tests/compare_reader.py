"""Optional independent checks for the pinned OFL negative sample.
No font extraction to disk. Arguments are an optional external font-checker directory,
the isolated test zip, and the directory containing counterexample.json.
"""
import hashlib
import json
from pathlib import Path
import sys
from zipfile import ZipFile

if not __debug__:
    raise SystemExit('Please run without -O')
sha=lambda b:hashlib.sha256(b).hexdigest()
root,archive,target=map(Path,sys.argv[1:])
assert sha(archive.read_bytes())=='5827a7843b5e76be060d1704af189de152a3251ca3e95434f1c40af1f4670721'
with ZipFile(archive) as z:
    sample=z.read('negative.docx.sample')
assert sha(sample)=='83cb5ceae9ca52cc8a2ac9da2131ebe6f2caab81fc2d7d58d859f71c32822197'
sys.path.insert(0,str(root.resolve()))
from audit import inspect

web=json.loads((target/'counterexample.json').read_bytes())
actual=web['runs']['negative']['legacy']['song']['identity'][0]
r=inspect(sample,json.loads((root/'song.json').read_bytes()))
assert r['docxSHA256']==sha(sample)==web['runs']['negative']['sample']
assert r['status']=='invalid' and not r['originalVerified'] and not r['hostVerified']
assert r['wordPages'] is None and r['wpsPages'] is None
row,=[row for row in r['fontTable']['entries'] if row['name']=='宋体']
reg=row['faces']['regular']
assert 'font.familyMismatch' in reg['errors'] and actual['state']=='mismatch'
assert reg['families']==['Letter Song'] and reg['postScript']==['LetterSong-Regular']==[actual['postscript']]
assert reg['sha256']==actual['hash']=='bcbe047f44c0b3bce2a129e4f515072e1e91e563d3a84e3c6b208a1ac54beaef'
print(json.dumps({'status':r['status'],'agreement':True,'candidate':web['candidate'],
 'auditSHA256':sha((root/'audit.py').read_bytes()),'policySHA256':sha((root/'song.json').read_bytes()),
 'docxSHA256':r['docxSHA256'],'name':row['name'],'regular':reg,
 'hostVerified':False,'wordPages':None,'wpsPages':None},indent=2,ensure_ascii=False))
