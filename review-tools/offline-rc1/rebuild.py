"""Local-only reconstruction in a new temp directory. No checkout, refs or workflows."""
import os,hashlib,subprocess as sp,tempfile,pathlib,sys,shutil,io,tarfile,json
P=pathlib.Path
root=P(__file__).resolve().parent
base='6395273e3b977de59711346b0f0fdcc8f549da34'
tree='2e51a4bcd2ee44b5baaa5020096be352ab9a2dd2'
old='3b6aeb37dbd5dadf13ebaa0e7dff65bfb929f8f9'
A='ac8c52a7b3a31d9ff2158ee0f48a2e3b160a2c47138f9f193e306b3d6d774fe9'
B='48e0f3e0005b4b5201b54c7ffe2ff79657b9fc5c421b6c6f33a1d01c99bc20d2'
if not __debug__ or len(sys.argv)!=2:raise SystemExit('python3 -IB rebuild.py PATH_TO_LOCAL_REPO_WITH_6395273')
env=dict(os.environ,GIT_NO_LAZY_FETCH='1',GIT_ALLOW_PROTOCOL='file',GIT_OPTIONAL_LOCKS='0',GIT_NO_REPLACE_OBJECTS='1',GIT_TERMINAL_PROMPT='0',PYTHONDONTWRITEBYTECODE='1')
def gh(*a):return sp.check_output(['git','-C',sys.argv[1],*a],env=env)
def H(b):return hashlib.sha256(b).hexdigest()
assert gh('show','-s','--format=%T %P',base).decode().strip()==tree+' '+old
assert gh('diff','--name-only',old,base)==b'src/layout-check.js\n'
target={'3f01044eb59905d0288655fdac690398c7fb85b08dc9ee7b831c6e2989b31a4e':A,'de1868d5707ac3ec9cb30d907a5f8e3449776dfc81b4b3be38787314e657228c':B}[H((root/'make.py').read_bytes())]
assert H((root/'packaging/store_assets.py').read_bytes())=='92134ac7f785f67d5edd53b2130b5e62d21eaa0cde367fdb96fb6e93f998b1f0'
with tempfile.TemporaryDirectory(prefix='la07-rc-rebuild-') as work:
 d=P(work)
 with tarfile.open(fileobj=io.BytesIO(gh('archive',base,'build.py','distribution_fonts.py','packaging/handbook.py','src','LICENSE','fonts')),mode='r:') as tf:
  for row in tf:
   if row.isdir():continue
   assert row.isfile() and not P(row.name).is_absolute() and '..' not in P(row.name).parts
   if row.name.startswith('src/assets/') or row.name=='src/logo.jpg':continue
   out=d/row.name
   out.parent.mkdir(parents=True,exist_ok=True)
   with out.open('xb') as f:f.write(tf.extractfile(row).read())
 for name in ('make.py','packaging/store_assets.py'):shutil.copyfile(root/name,d/name)
 sp.run([sys.executable,'-E','-s','-B','make.py'],cwd=d,env=env,check=True)
 data=(d/'dist/LetterAssistant-1.6.12-rc.1-Offline.html').read_bytes()
 assert H(data)==target
 print(json.dumps({'base':base,'tree':tree,'resultSHA256':target,'bytes':len(data),'builtWithoutBrandFiles':True}))
