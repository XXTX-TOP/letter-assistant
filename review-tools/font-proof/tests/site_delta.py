"""Read-only simulation of a one-path Pages change at the approved snapshot.
No index, worktree, object store, branch, remote or deployment is changed.
"""
import hashlib
import json
import os
from pathlib import Path
import re
from subprocess import check_output
import sys

BASE = '6cda46c520455ade16508ed6432772fc3d63e665'
WORD = '90f0c1c7f34f41c36aacced30a4b0fc2411e3675'
SOURCE = '65f89d2516a87edc756976c37ec7b56032cca025b5b006183b2a318d890ae966'
PAGE = 'editor/index.html'
sha = lambda b: hashlib.sha256(b).hexdigest()


def object_id(kind, data):
    return hashlib.sha1(f'{kind} {len(data)}\0'.encode()+data).hexdigest()


def tree(entries):
    # Regular files and directories only, sorted using Git's virtual trailing slash.
    children = {}
    for path, (mode, oid) in entries.items():
        key, _, rest = path.partition('/')
        if rest:
            children.setdefault(key+'/', {})[rest] = (mode, oid)
        else:
            children[key] = (mode, oid)
    data = bytearray()
    for name, value in sorted(children.items()):
        if name.endswith('/'):
            mode, oid = '40000', tree(value)
        else:
            mode, oid = value
        data.extend((mode+' '+name.rstrip('/')+'\0').encode()+bytes.fromhex(oid))
    return object_id('tree', data)


def section(html, name):
    marker = html.index(b'id="'+name.encode()+b'"')
    a, b = html.rindex(b'<',0,marker), html.index(b'</',marker)
    return html[a:b]


def main(source, output):
    def git(*args):
        return check_output(['git','--no-optional-locks','-C',str(source),*args],
                            env={**os.environ,'GIT_NO_LAZY_FETCH':'1','GIT_TERMINAL_PROMPT':'0'})
    assert git('rev-parse','HEAD').decode().strip()==BASE, 'Snapshot changed. Check for overlap before updating.'
    entries = {}
    for line in git('ls-tree','-r','-z',BASE).rstrip(b'\0').split(b'\0'):
        info, name = line.split(b'\t',1)
        mode, kind, obj = info.decode().split()
        assert kind=='blob' and mode in ('100644','100755')
        entries[name.decode()] = (mode, obj)
    assert tree(entries)==git('rev-parse',BASE+'^{tree}').decode().strip()
    before = git('cat-file','blob',BASE+':'+PAGE)
    after = output.read_bytes()
    assert sha(before)==SOURCE and before!=after
    assert entries[PAGE][1]==object_id('blob',before)
    planned = {**entries, PAGE:(entries[PAGE][0], object_id('blob',after))}
    changed = [name for name in entries if entries[name]!=planned[name]]
    assert changed==[PAGE]
    def addin(files):
        return {k[5:]:v for k,v in files.items() if k.startswith('word/')}
    assert len(addin(entries))==68 and tree(addin(entries))==tree(addin(planned))==WORD
    blocks = {}
    for key in ('officeBaseFonts','wordSubsetProgram','exportWorkerSource'):
        a, b = section(before,key), section(after,key)
        assert a==b
        blocks[key] = sha(b)
    pattern = b'<meta http-equiv="Content-Security-Policy"[^>]*>'
    assert re.findall(pattern,before)==re.findall(pattern,after) and len(re.findall(pattern,before))==1
    # No added inline font data or third-party hosts elsewhere.
    assert re.findall(rb'data:font/[\w+.-]+;base64,',after)==re.findall(rb'data:font/[\w+.-]+;base64,',before)
    hosts = lambda data:set(re.findall(rb'https?://([a-zA-Z0-9.-]+)',data))
    assert not hosts(after)-hosts(before)
    def describe(html):
        return {'bytes':len(html),'sha256':sha(html),'gitBlob':object_id('blob',html)}
    print(json.dumps({'method':'in-memory, no push or deploy', 'base':BASE,'paths':changed,
          'before':describe(before),'after':describe(after),'bytesAdded':len(after)-len(before),
          'beforeTree':tree(entries),'proposedTree':tree(planned),
          'unchangedWordPaths':len(addin(entries)),'wordTreeBefore':WORD,'wordTreeProposed':tree(addin(planned)),
          'unchangedBlocks':blocks,'cspUnchanged':True,'newHosts':[],'published':False}, indent=2))


if __name__=='__main__':
    if not __debug__:
        raise RuntimeError('Use the regular interpreter to execute assertions.')
    main(Path(sys.argv[1]),Path(sys.argv[2]))
