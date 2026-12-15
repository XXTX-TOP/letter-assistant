#!/usr/bin/env python3
"""Prepare or inspect an internal desktop candidate. Never launch, install, sign or publish."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import subprocess as sp
import sys
import tempfile
from xml.etree import ElementTree as ET

sys.path.insert(0,str(Path(__file__).resolve().parent))
import editor
import native as n

WELCOME = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<style>body{{font:15px/1.6 -apple-system,sans-serif}}h1{{font-size:19px}}</style>
<h1>工作联系函助手 · {version}</h1><p>内部测试 · {cpu} · macOS {minimum} 及以上</p>
<p>未用开发者证书签名或公证。系统可能阻止安装或启动。请保留安全设置，遇到拦截请停止。</p>
<p>安装到“应用程序”中的“工作联系函助手 RC2”。正式版和测试版分别保存草稿。先备份原稿，在副本上试用。</p>
<p>此版不附带字体或企业标识。可自行导入有权使用的字体和页眉图片。对外发送前请检查实际字体、页眉和分页。</p>
</html>"""
ARCHS = {'arm64':'Apple 芯片','x86_64':'Intel 芯片'}
COMPONENT = 'DesktopRC2.pkg'
CONTENTS = {'Info.plist','MacOS/'+n.EXE,'Resources/Letter.icns','Resources/LetterAssistant.html'}


def check(expr, why):
    if not expr:
        raise ValueError(why)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def files(root):
    paths = list(root.rglob('*'))
    check(all(not p.is_symlink() and (p.is_dir() or p.is_file()) for p in paths),'Unexpected link or device')
    return {p.relative_to(root).as_posix():sha(p) for p in paths if p.is_file()}


def welcome(arch, minimum):
    return WELCOME.format(version=n.VERSION,cpu=ARCHS[arch], minimum=minimum).encode()


def package_name(arch):
    return 'LetterAssistant-' + n.VERSION + '-INTERNAL-macOS-' + arch + '-Setup.pkg'


def run(*args):
    return sp.check_output(list(map(str,args)))


def inspect(pkg, work, html, expected=None):
    check(pkg.is_file() and not pkg.is_symlink(),'Regular package required')
    arch, = [a for a in ARCHS if pkg.name==package_name(a)]
    expanded = work/'expanded'
    run('/usr/sbin/pkgutil','--expand-full',pkg,expanded)
    outer = {p.name for p in expanded.iterdir()}
    component = expanded/COMPONENT
    check(outer=={'Distribution','Resources',COMPONENT} and {p.name for p in component.iterdir()}=={'Payload','Bom','PackageInfo'},
          'Unexpected component or scripts')
    dist = ET.parse(expanded/'Distribution').getroot()
    check(dist.find('options').get('hostArchitectures')==arch,'CPU guard mismatch')
    check(dist.find('options').get('require-scripts')=='false' and not dist.findall('.//script'),'Unexpected installer script')
    check([e.text.strip() for e in dist.findall('.//pkg-ref') if (e.text or '').strip()]==['#'+COMPONENT],'Unexpected component path')
    minimum = dist.find('volume-check/allowed-os-versions/os-version').get('min')
    check(minimum in (('11.0',) if arch=='arm64' else ('11.0','13.0')),'Unsupported deployment target')
    check(files(expanded/'Resources')=={'welcome.html':hashlib.sha256(welcome(arch,minimum)).hexdigest()},
          'Installer welcome or other content differs')
    check(dist.find('welcome').get('file')=='welcome.html','Missing installer notice')
    receipt = ET.parse(component/'PackageInfo').getroot()
    check(receipt.get('identifier')==n.ID+'.pkg' and receipt.get('install-location')=='/Applications'
          and receipt.get('version')==n.SHORT+'.2','Receipt or install location mismatch')
    check(receipt.get('relocatable')=='false' and receipt.find('bundle').get('path')=='./'+n.NAME+'.app'
          and receipt.find('strict-identifier/bundle').get('id')==n.ID,'Unprotected target')
    check(not receipt.findall('.//scripts') and not receipt.findall('relocate/bundle'),'Script or relocation not allowed')
    payload = component/'Payload'
    app = payload/(n.NAME+'.app')
    content = app/'Contents'
    prefix = app.name + '/Contents/'
    check(set(files(payload))=={prefix+key for key in CONTENTS},'Unexpected payload resources')
    hashes = files(content)
    if expected is not None:
        check(hashes==expected,'Package contents differ from staged app')
    check(plistlib.loads((content/'Info.plist').read_bytes())==n.info(minimum),'Bundle metadata mismatch')
    check(hashes['Resources/Letter.icns']==n.ICON_SHA,'Unreviewed icon')
    page = content/'Resources/LetterAssistant.html'
    check(sha(page)==sha(html),'Packaged editor does not match the pinned source')
    editor.validate(page.read_text(encoding='utf-8'))
    exe = content/'MacOS'/n.EXE
    check(os.access(exe,os.X_OK),'Missing executable permission')
    check(run('lipo','-archs',exe).decode().strip()==arch,'Wrong architecture')
    load = run('otool','-l',exe).decode()
    check(re.search(r'(?m)^\s*minos\s+'+re.escape(minimum)+r'\s*$',load),'Deployment target mismatch')
    check(re.search(r'(?m)^\s*platform\s+(?:MACOS|1|macos)\s*$',load),'Not macOS')
    dependencies=[line.strip().split(' (compatibility')[0] for line in run('otool','-L',exe).decode().splitlines()[1:]]
    check(all(path.startswith(('/System/Library/','/usr/lib/','@rpath/libswift')) for path in dependencies), 'Non-system dependency')
    raw = exe.read_bytes()
    for token in ('Fonts.noindex','/DFonts/', '/Library/Fonts/', 'UpdateMenu','WordAddin','NativeVault','NativePeer',
                  'api.github.com','/releases/download/','StorePersonal','北方物业','金钥匙'):
        check(token.encode() not in raw and token.encode('utf-16-le') not in raw,'Unexpected native resource '+token)
    # Display Mach-O metadata only. A linker seal is not a signed application bundle.
    sig=sp.run(['/usr/bin/codesign','-dvvv',str(exe)],stdout=sp.PIPE,stderr=sp.STDOUT)
    signing='unsigned'
    if 'LC_CODE_SIGNATURE' in load:
        check(sig.returncode==0 and b'linker-signed' in sig.stdout and b'TeamIdentifier=not set' in sig.stdout,'Unexpected identity')
        signing='linker-only'
    else:
        check(sig.returncode!=0,'Unexpected executable signature')
    return dict(pkg=pkg.name,sha256=sha(pkg),bytes=pkg.stat().st_size,arch=arch,macOS=minimum,bundle=n.ID,
                source=n.BASE,tree=n.TREE,version=n.VERSION,files=hashes,dependencies=dependencies,
                executableSignature=signing,applicationSigning=False,installerSigning=False,
                scripts=False,installed=False,launched=False,notarization=False)


def make(work, paths, cache, html, sources, arch, minimum):
    root = work/'root'
    contents = root/(n.NAME+'.app')/'Contents'
    (contents/'MacOS').mkdir(parents=True)
    (contents/'Resources').mkdir()
    icon = contents/'Resources/Letter.icns'
    icon.write_bytes(n.checked(sources,'packaging/Letter.icns'))
    check(sha(icon)==n.ICON_SHA,'App icon not approved')
    shutil.copyfile(html,contents/'Resources/LetterAssistant.html')
    (contents/'Info.plist').write_bytes(plistlib.dumps(n.info(minimum)))
    n.compile_mac(paths,arch,contents/'MacOS'/n.EXE,cache,minimum)
    run('/usr/bin/plutil','-lint',contents/'Info.plist')
    component = work/COMPONENT
    cfg = work/'component.plist'
    cfg.write_bytes(plistlib.dumps([dict(BundleIsRelocatable=False,BundleIsVersionChecked=True,
                                          BundleHasStrictIdentifier=True,BundleOverwriteAction='upgrade',
                                          RootRelativeBundlePath=n.NAME+'.app')]))
    run('/usr/bin/pkgbuild','--root',root,'--component-plist',cfg,'--identifier',n.ID+'.pkg',
        '--version',n.SHORT+'.2','--install-location','/Applications','--ownership','recommended',component)
    spec = work/'Distribution'
    run('/usr/bin/productbuild','--synthesize','--package',component,spec)
    doc = ET.parse(spec)
    dist = doc.getroot()
    dist.insert(0, ET.Element('title'))
    dist[0].text = n.NAME+' · '+n.VERSION
    dist.insert(1, ET.Element('welcome',{'file':'welcome.html','mime-type':'text/html'}))
    for old in list(dist.findall('volume-check')):
        dist.remove(old)
    allowed = ET.SubElement(ET.SubElement(dist,'volume-check'),'allowed-os-versions')
    ET.SubElement(allowed,'os-version',{'min':minimum})
    options = dist.find('options')
    if options is None:
        options = ET.SubElement(dist,'options')
    options.set('hostArchitectures',arch)
    options.set('require-scripts','false')
    doc.write(spec,encoding='utf-8',xml_declaration=True)
    resources = work/'welcome'
    resources.mkdir()
    (resources/'welcome.html').write_bytes(welcome(arch,minimum))
    pkg = work/package_name(arch)
    run('/usr/bin/productbuild','--distribution',spec,'--resources',resources,'--package-path',work,pkg)
    return pkg, inspect(pkg,work,html,files(contents))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode=parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--output',type=Path,help='New local directory for candidate packages')
    mode.add_argument('--check',type=Path,help='Expand one candidate, do not install')
    mode.add_argument('--editor',type=Path,help='Write a new standalone editor for offline inspection')
    parser.add_argument('--arch',choices=('both',*ARCHS),default='both')
    parser.add_argument('--intel-minimum',choices=('11.0','13.0'),default='11.0',
                        help='Opt into 13.0 only on ARM-only Swift compatibility toolchains')
    args=parser.parse_args()
    sources=n.origin()
    if args.output:
        check(not args.output.exists() and not args.output.is_symlink(),'Use a fresh destination')
    with tempfile.TemporaryDirectory(prefix='rc2-') as tmp:
        temp=Path(tmp)
        html=editor.build(sources,temp/'editor')
        if args.editor:
            with args.editor.open('xb') as f:
                f.write(html.read_bytes())
            print(sha(args.editor),args.editor)
        elif args.check:
            print(json.dumps(inspect(args.check.absolute(),temp,html),ensure_ascii=False,indent=2))
        else:
            paths=n.stage_swift(sources,temp/'swift')
            completed=[]
            for cpu in ARCHS if args.arch=='both' else [args.arch]:
                work=temp/cpu
                work.mkdir()
                minimum='11.0' if cpu=='arm64' else args.intel_minimum
                completed.append(make(work,paths,temp/'cache',html,sources,cpu,minimum))
            args.output.mkdir(mode=0o700)
            for pkg,result in completed:
                dest=args.output/pkg.name
                with dest.open('xb') as f:
                    f.write(pkg.read_bytes())
                check(sha(dest)==result['sha256'],'Candidate copy mismatch')
                with dest.with_suffix('.json').open('x',encoding='utf-8') as f:
                    json.dump(result,f,ensure_ascii=False,indent=2)
                print(result['sha256'],dest)


if __name__=='__main__':
    main()
