#!/usr/bin/env python3
"""Build the optional chooser on the *authenticated target* SDK, never install it.
No receipt is created. No cache object is used without independent attestation.
"""
import argparse,os,re,shlex,subprocess as sp
from pathlib import Path

def run(argv,env):return sp.check_output(argv,text=True,env=env).strip()

def build(abi,out):
    env={'PATH':'/usr/bin:/bin','LANG':'C','LC_ALL':'C'}
    mods=['dtkwidget','dtkgui','dtkcore','Qt5Widgets','Qt5Gui','Qt5Core'] if abi=='5' else ['dtk6widget','dtk6gui','dtk6core','Qt6Widgets','Qt6Gui','Qt6Core']
    versions={m:run(['/usr/bin/pkg-config','--modversion',m],env) for m in mods}
    if not all(v.startswith(abi+'.') for v in versions.values()) or len({versions[m] for m in mods[3:]})!=1:raise RuntimeError('DTK/Qt ABI or version mismatch')
    cflags=shlex.split(run(['/usr/bin/pkg-config','--cflags',*mods],env));libs=shlex.split(run(['/usr/bin/pkg-config','--libs',*mods],env))
    src=Path(__file__).resolve().with_name('choose-pdf.cpp');out=Path(out).absolute();out.mkdir(mode=0o700,exist_ok=False)
    obj=out/'choose-pdf.o';helper=out/'choose-pdf';flags=['-std=c++17','-fPIC','-Wall','-Wextra','-DLETTER_DTK_ABI='+abi]
    sp.run(['/usr/bin/g++',*flags,*cflags,'-c',str(src),'-o',str(obj)],env=env,check=True)
    sp.run(['/usr/bin/g++',str(obj),*libs,'-o',str(helper)],env=env,check=True)
    elf=run(['/usr/bin/readelf','-d',str(helper)],env)
    if 'RPATH' in elf or 'RUNPATH' in elf or not re.search(r'libQt'+abi+r'Widgets\.so\.'+abi,elf) or not re.search(r'libdtk'+('6' if abi=='6' else '')+r'widget\.so',elf):raise RuntimeError('unexpected DTK/Qt dynamic linkage')
    other='6' if abi=='5' else '5'
    if re.search(r'libQt'+other+r'(?:Widgets|Gui|Core)\.so',elf):raise RuntimeError('mixed Qt ABI')
    print(versions);print('Built only; target session, architecture, transitive SONAME, permission and modal tests still required; no receipt created.')

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('abi',choices=('5','6'));p.add_argument('output');args=p.parse_args();build(args.abi,args.output)
