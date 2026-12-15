"""Follow one editor-headless.cjs snapshot through a real NSDocument receipt.

No UI. The only accepted input is the four-photo fixture with its exact
scripted edits. Nothing is written into the source evidence directory.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZipFile

from check_word import inspect, require
from native_save_check import ROOT, compile_probe, evidence_folder, invoke, verify_word


def editor_snapshot(source, case):
    # Refuse other drafts before invoking the native save or export code.
    target = case/'typed.letterdoc'
    expected = json.loads(target.read_bytes())
    expected['body'] += '另请复核附图。工程复核'
    draft = source/'Long.letterdoc'
    require(not draft.is_symlink() and draft.is_file() and draft.stat().st_size < 320000, 'expected synthetic editor draft')
    data = draft.read_bytes()
    require(json.loads(data)==expected, 'expected the exact edited four-photo fixture')
    record = json.loads((source/'editor.json').read_bytes())
    require(record['parts']>1 and record['composition']['cacheClean'] and record['input']['undoRedo'],
            'missing editor evidence')
    require(len(record['exports'])==2, 'expected two editor exports')
    for name, item in zip(('Before','Reopen'),record['exports']):
        payload = (source/(name+'.docx')).read_bytes()
        require(item['name']==name and item['sha256']==hashlib.sha256(payload).hexdigest(), 'editor export changed')
    verify = inspect(source)
    require(record['package']==verify,'editor part fingerprint changed')
    target.write_bytes(data)
    return data,verify


def reject_matching_errors(source, out, snapshot):
    # Two equally incorrect exports must not pass a "before == after" test.
    refused = []
    with tempfile.TemporaryDirectory(dir=out) as temp:
        folder = Path(temp)
        (folder/'Long.letterdoc').write_bytes(snapshot)
        for pic in range(1,5):
            name='Figure-%d.png'%pic
            (folder/name).write_bytes((source/name).read_bytes())
        with ZipFile(source/'Reopen.docx') as doc:
            parts = {name:doc.read(name) for name in doc.namelist()}
        main = 'word/document.xml'
        text = parts[main].decode()
        wrong_title = text.replace('关于核对工程附图的函','关于另一事项的函')
        wrong_caption = text.replace('合成附图1','占位').replace('合成附图2','合成附图1').replace('占位','合成附图2')
        for changed,reason in [(wrong_title,'subject or recipient'),(wrong_caption,'caption mapped to changed image')]:
            require(text!=changed,'negative control did not change the XML')
            with ZipFile(folder/'Before.docx','w') as doc:
                for key,value in parts.items():
                    doc.writestr(key,changed.encode() if key==main else value)
            (folder/'Reopen.docx').write_bytes((folder/'Before.docx').read_bytes())
            try:
                inspect(folder)
            except ValueError as error:
                require(str(error).startswith(reason),'unexpected failure: '+str(error))
                refused.append(str(error))
            else:
                raise ValueError('mutated Word accepted: '+reason)
    return refused


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path,help='Synthetic evidence directory printed by editor-headless.cjs')
    parser.add_argument('--parent',type=Path,help='Existing private temporary directory outside the checkout')
    args = parser.parse_args()
    if sys.platform!='darwin':
        parser.error('The document receipt requires macOS and Swift.')
    root = (args.parent or Path(tempfile.gettempdir())).resolve()
    if not root.is_dir() or root==ROOT or ROOT in root.parents:
        parser.error('Use an existing temporary folder outside the checkout.')
    out = Path(tempfile.mkdtemp(prefix='la06-link-',dir=root))
    print('Evidence',out,flush=True)
    case = evidence_folder(out)
    data,editor = editor_snapshot(args.source,case)
    refused = reject_matching_errors(args.source,out,data)
    print('PASS matching incorrect exports rejected',refused,flush=True)
    compile_probe(out,False)
    cut = invoke(case,'cut','cut-before',85)
    receipts = cut['completions']
    require(len(receipts)==1 and receipts[0]['written']==1 and receipts[0]['error']==0,
            'expected a successful save before interruption')
    reopen = invoke(case,'reopen','recover-before')
    recovered = (case/'working.letterdoc').read_bytes()
    require(recovered==data,'freshly reopened document differs from the editor snapshot')
    word = verify_word(case)
    summary = dict(source=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),
                   evidence=case.name,editor=editor,word=word,checks=[cut,reopen],rejected=refused,
                   input_bytes=len(data),input_sha256=hashlib.sha256(data).hexdigest(),
                   reopened_sha256=hashlib.sha256(recovered).hexdigest())
    (out/'handoff.json').write_text(json.dumps(summary,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')
    print('PASS editor snapshot, confirmed NSDocument save, next write interrupted, fresh read, four photos and captions')


if __name__=='__main__':
    main()
