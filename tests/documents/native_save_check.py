"""Focused macOS NSDocument probe. Only generated files, no application or window.

No arguments means the repaired path. --reproduce selects the old save method
and its independent wall guard. It never qualifies a new candidate.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile

from check_word import inspect, require
from synthetic_letter import fixture

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BASE = 'c0feb2493d543642f57da647ed4babbd58bb81e5'
DOC = ROOT / 'packaging/documents'
EXECUTABLE = 'save-probe'
TYPE = 'com.xxtx.letter-assistant.draft'
ACK = re.compile(r'completion ([\w-]+) trigger=(\d+) current=(\d+) written=(\d+) error=(-?\d+) elapsed=([\d.]+)ms')


def compile_probe(out, original):
    # A command-line binary needs its own document type information. It
    # links neither the app delegate nor the WebView/NSWindow host.
    info = dict(
        CFBundleIdentifier='com.xxtx.letter-assistant.lab.autosavecheck',
        CFBundleExecutable=EXECUTABLE, LSBackgroundOnly=True, CFBundleSupportedPlatforms=['MacOSX'],
        CFBundleDocumentTypes=[dict(CFBundleTypeName='工作文稿', CFBundleTypeRole='Editor',
                                    LSHandlerRank='Alternate', LSItemContentTypes=[TYPE],
                                    NSDocumentClass='LetterOfficeDocument')],
        UTExportedTypeDeclarations=[dict(UTTypeIdentifier=TYPE, UTTypeDescription='工作文稿',
                                          UTTypeConformsTo=['public.json'],
                                          UTTypeTagSpecification={'public.filename-extension':['letterdoc']})])
    meta = out / 'probe.plist'
    meta.write_bytes(plistlib.dumps(info))
    source = DOC / 'OfficeDocument.swift'
    flags = ['-D', 'DOCUMENT_SESSION_FIXTURE']
    if original:
        if subprocess.run(['git', 'cat-file', '-e', BASE+'^{commit}'], cwd=ROOT,
                          env=dict(os.environ,GIT_NO_LAZY_FETCH='1'),
                          stderr=subprocess.DEVNULL).returncode:
            raise SystemExit('Historical control source unavailable here. Use the current probe without --reproduce.')
        source = out / 'Original.swift'
        source.write_bytes(subprocess.check_output(
            ['git', 'show', BASE+':packaging/documents/OfficeDocument.swift'], cwd=ROOT))
        flags += ['-D', 'ORIGINAL_AUTOSAVE_PROBE']
    subprocess.run([
        '/usr/bin/xcrun', 'swiftc', '-parse-as-library', '-target', platform.machine()+'-apple-macos11.0',
        '-module-cache-path', out/'modules', *flags,
        source, DOC/'DocumentData.swift', ROOT/'packaging/NativeFiles.swift', ROOT/'packaging/LayoutProof.swift',
        HERE/'NativeSaveCheck.swift', '-o', out/EXECUTABLE,
        '-Xlinker', '-sectcreate', '-Xlinker', '__TEXT', '-Xlinker', '__info_plist', '-Xlinker', meta,
    ], cwd=ROOT, check=True)


def evidence_folder(out):
    case = Path(tempfile.mkdtemp(prefix='la06-probe-', dir=out))
    fixture(case)
    return case


def isolated_env(folder):
    return dict(os.environ, HOME=str(folder), CFFIXED_USER_HOME=str(folder), TMPDIR=str(folder)+'/')


def invoke(folder, label, mode, expected=0):
    binary = folder.parent / EXECUTABLE
    try:
        result = subprocess.run([binary, '--'+mode], cwd=folder, env=isolated_env(folder),
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=9)
    except subprocess.TimeoutExpired as exc:
        (folder.parent/(label+'.log')).write_bytes(exc.stdout or b'')
        raise RuntimeError('No process exit within 9s. The OS watchdog did not confirm a result.') from exc
    log = result.stdout.replace(str(folder), '<temporary>')
    (folder.parent/(label+'.log')).write_text(log + 'exit=%d\n'%result.returncode, encoding='utf-8')
    if result.returncode != expected:
        raise RuntimeError('%s exited %d, expected %d\n%s'%(label,result.returncode,expected,log[-1100:]))
    require('NSApp=nil' in log, 'no non-interactive startup marker')
    if expected == 76:
        for token in ('AppKit write op=4','main pulse at 250ms writes=1 receipts=0','WALL TIMEOUT 4s diskChanged=false'):
            require(token in log, 'missing baseline evidence '+token)
        require('AppKit receipt' not in log and 'completion in-place' not in log, 'baseline did complete')
    elif expected == 87:
        require('invalid snapshot rejected=true close=false lastIntact=true' in log and
                'CUT after rejected snapshot before retry; last confirmed=1 NSApp=nil' in log and
                log.count('AppKit write op=') == log.count('AppKit receipt op=') == 1,
                'invalid snapshot failure or close preflight missing')
    elif expected:
        require('CUT ' in log, 'interruption marker absent')
    else:
        require('PASS all requested writes received callbacks NSApp=nil' in log, 'native test incomplete')
        if mode.startswith('recover'):
            require('PASS fresh process --'+mode in log, 'missing independent read')
    receipts = [dict(operation=op,trigger=int(trigger),current=int(current),written=int(written),
                     error=int(error),ms=float(ms)) for op,trigger,current,written,error,ms in ACK.findall(log)]
    if mode=='normal':
        require(len(receipts)==log.count('[main] request returned to caller'), 'requests without final receipts')
        require(any(r['trigger']==2 and r['current']==3 and r['written']==2 and not r['error']
                    for r in receipts), 'missing delayed receipt')
        require('PASS save while close pending' in log and 'PASS input during close check' in log,
                'close preflight absent')
        require('PASS native write failure' in log and 'PASS external file replacement' in log,
                'refusal paths absent')
    print(label, 'exit', result.returncode, 'writes', log.count('AppKit write op='),
          'receipts', log.count('AppKit receipt op='), flush=True)
    return dict(stage=label, exit=result.returncode, write_requests=log.count('AppKit write op='),
                write_receipts=log.count('AppKit receipt op='), completions=receipts)


def verify_word(folder):
    # Use the normal portable company template here. The independent native
    # host check uses the public, unbranded template in check_word.py.
    exports = []
    original = (folder/'typed.letterdoc').read_bytes()
    persisted = (folder/'working.letterdoc').read_bytes()
    require(original==persisted, 'native bytes changed between save and reopen')
    (folder/'Long.letterdoc').write_bytes(persisted)
    for name, data in [('Before', original), ('Reopen', persisted)]:
        pair = folder/name
        raw = subprocess.check_output(['node', ROOT/'src/engine.cjs', pair], input=data, cwd=ROOT, timeout=12,
                                      env=dict(isolated_env(folder), LETTER_WORD_FONTS='none'))
        metadata = json.loads(raw)
        require(metadata['wordFonts']=='none' and not metadata['embedded'], 'unexpected font embedding')
        require(json.loads((pair/'draft.json').read_bytes())==json.loads(data), 'exported draft changed')
        output = folder/(name+'.docx')
        shutil.copyfile(pair/'letter.docx', output)
        exports.append(dict(name=name, bytes=output.stat().st_size, sha256=hashlib.sha256(output.read_bytes()).hexdigest()))
    inspect(folder, company=True)
    print('Word company template zipped bytes identical', exports[0]['sha256']==exports[1]['sha256'])
    return exports


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--parent', type=Path, help='Existing private temporary folder outside the checkout')
    modes = p.add_mutually_exclusive_group()
    modes.add_argument('--reproduce', action='store_true', help='Require the historical four-second timeout')
    modes.add_argument('--refusal', action='store_true', help='Interrupt one rejected save and reopen in a new process')
    args = p.parse_args()
    if sys.platform!='darwin':
        p.error('The native probe requires macOS and Swift.')
    parent = (args.parent or Path(tempfile.gettempdir())).resolve()
    if not parent.is_dir() or ROOT==parent or ROOT in parent.parents:
        p.error('Use an existing temporary directory outside the checkout')
    out = Path(tempfile.mkdtemp(prefix='la06-check-', dir=parent))
    print('Evidence', out, flush=True)
    compile_probe(out, args.reproduce)
    checks = []
    head = subprocess.check_output(['git','rev-parse','HEAD'], cwd=ROOT, text=True).strip()
    summary = dict(probe='macOS NSDocument CLI with substitute editor, no interactive close',
                   source=BASE if args.reproduce else head, os=platform.mac_ver()[0],
                   working_tree_changes=bool(subprocess.check_output(['git','status','--porcelain'],cwd=ROOT)),
                   arch=platform.machine(), checks=checks)
    if args.reproduce:
        case = evidence_folder(out)
        initial = (case/'working.letterdoc').read_bytes()
        checks.append(invoke(case, 'original', 'first-only', 76))
        require((case/'working.letterdoc').read_bytes()==initial, 'baseline disk changed')
    elif args.refusal:
        case = evidence_folder(out)
        expected = (case/'typed.letterdoc').read_bytes()
        checks.append(invoke(case, 'cut-refusal', 'cut-refusal', 87))
        checks.append(invoke(case, 'recover-refusal', 'recover-refusal'))
        require((case/'working.letterdoc').read_bytes() == expected, 'unexpected draft after interrupted rejection')
        summary['lastGood'] = dict(size=len(expected), sha256=hashlib.sha256(expected).hexdigest())
    else:
        # Two consecutive checks on one small fixture, not a soak or suite.
        for label in ('normal-1','normal-2'):
            case = evidence_folder(out)
            checks.append(invoke(case, label, 'normal'))
            require((case/'working.letterdoc').read_bytes()==(case/'typed.letterdoc').read_bytes(), 'on-disk mismatch')
        summary['word'] = verify_word(case)
        summary['evidence'] = case.name
        for stage, code in [('before',85),('after',86)]:
            case = evidence_folder(out)
            checks.append(invoke(case, 'cut-'+stage, 'cut-'+stage, code))
            checks.append(invoke(case, 'recover-'+stage, 'recover-'+stage))
            expected = json.loads((case/'typed.letterdoc').read_bytes())
            if stage=='after':
                expected['body']+='\n第二次写入的变更。'
            require(json.loads((case/'working.letterdoc').read_bytes())==expected,
                    'recovered content differs after interruption')
    (out/'result.json').write_text(json.dumps(summary,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')
    print('REPRODUCED old native save timeout' if args.reproduce else 'PASS targeted native save and recovery')


if __name__ == '__main__':
    main()
