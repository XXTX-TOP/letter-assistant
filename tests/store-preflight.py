"""Verify the store checks fail closed even for a locally re-signed app."""
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile

if os.getenv('GITHUB_ACTIONS') != 'true' or os.getenv('RUNNER_ENVIRONMENT') != 'github-hosted':
    sys.exit('Use a GitHub hosted runner for the store preflight cases.')
original = Path(sys.argv[1]).resolve(strict=True)
assert original.is_relative_to(Path(os.environ['RUNNER_TEMP']).resolve())
checker = [sys.executable,'-B','packaging/store/build_store.py']

def reject(app, expected, signed=False):
    args = ['verify-signed','--team','AAAAAAAAAA'] if signed else ['verify']
    result = subprocess.run([*checker,*args,'--app',app], capture_output=True, text=True)
    assert result.returncode and expected in result.stderr, (result.returncode,result.stdout[-500:],result.stderr[-500:])

def sign(app, entitlements):
    path = app.parent/'test.entitlements'
    path.write_bytes(plistlib.dumps(entitlements))
    subprocess.run(['codesign','--force','--sign','-','--options','runtime','--entitlements',path,app],check=True)

reject(original,'Not signed for Mac App Store distribution',True)
with tempfile.TemporaryDirectory(dir=os.environ['RUNNER_TEMP']) as temp:
    app = Path(temp)/'Validation.app'
    shutil.copytree(original,app)
    base = plistlib.loads(Path('packaging/store/Store.entitlements').read_bytes())
    sign(app,{'com.apple.security.files.user-selected.read-write':True})
    reject(app,'Sandbox not enabled')
    sign(app,{k:v for k,v in base.items() if k!='com.apple.security.network.client'})
    reject(app,'Sandbox not enabled')
    sign(app,{k:v for k,v in base.items() if k!='com.apple.security.files.bookmarks.app-scope'})
    reject(app,'Sandbox not enabled')
    sign(app,{**base,'com.apple.security.network.server':True})
    reject(app,'Unreviewed entitlement')
    framework = app/'Contents/Frameworks'
    framework.mkdir(exist_ok=True)
    (framework/'Other.dylib').write_bytes(b'synthetic negative control')
    reject(app,'Unexpected framework')
    (framework/'Other.dylib').unlink()
    if not any(framework.iterdir()):
        framework.rmdir()
    (app/'Contents/Resources/Unexpected.TTF').write_bytes(b'synthetic negative control')
    reject(app,'Unexpected packaged resources')
    (app/'Contents/Resources/Unexpected.TTF').unlink()
    (app/'Contents/Resources/Privacy.html').write_text('<p>changed</p>')
    reject(app,'Release resource mismatch')
    (app/'Contents/MacOS/LetterPeer').write_bytes(b'placeholder')
    reject(app,'Unexpected helper')
print('Blocked ad hoc release, missing sandbox, missing WebKit client, missing scoped bookmarks, network server access, unknown library, added font, policy drift and unexpected helper.')
