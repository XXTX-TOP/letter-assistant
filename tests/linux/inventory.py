"""Verify the installed inventory against candidate bytes and source notices."""
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess

assert os.environ['RUNNER_ENVIRONMENT'] == 'github-hosted'
name = 'letter-assistant-preview'
folder = Path('/usr/share') / name
docs = Path('/usr/share/doc') / name
install = Path('/opt') / name
meta = json.loads((folder/'build.json').read_text())
sbom = json.loads((folder/'sbom.json').read_text())
copyrights = (docs/'copyright').read_text()


def digest(file):
    return sha256(file.read_bytes()).hexdigest()


def props(item):
    return {p['name'].removeprefix('letter:'):p['value'] for p in item['properties']}


def query(field):
    return subprocess.check_output(['dpkg-query','-W','-f=${'+field+'}',name],text=True)


assert meta['commit'] == os.environ['GITHUB_SHA'] and meta['sbom'] == digest(folder/'sbom.json')
assert sbom['bomFormat'] == 'CycloneDX' and sbom['specVersion'] == '1.5'
app = sbom['metadata']['component']
assert app['name'] == name and app['version'] == query('Version') == meta['version']
assert props(app) == dict(arch=query('Architecture'),commit=meta['commit'],editorSHA256=meta['editor'])
assert (docs/'linux.md').read_bytes() == Path('docs/linux.md').read_bytes()
assert (docs/'Linux-README.txt').read_bytes() == Path('docs/Linux-README.txt').read_bytes()
assert Path('LICENSE').read_text() in copyrights and (install/'LICENSE').read_text() in copyrights
assert Path('fonts/Font-notice.txt').read_text() in copyrights
items = {it['bom-ref']:it for it in sbom['components']}
assert len(items) == len(sbom['components'])
assert {ref for deps in sbom['dependencies'] for ref in deps['dependsOn']} == set(items)
# Explicit dependency even when another desktop package also pulls it in.
assert 'libx11-xcb1' in query('Depends').split(', '), 'undeclared Chromium X11 bridge'
assert {'libudev1', 'libgcc-s1 | libgcc1'} <= set(query('Depends').split(', ')), 'old distro providers'
assert {props(c)['requirement'] for key,c in items.items() if key.startswith('deb:')} == set(query('Depends').split(', '))
assert {key for key in items if not key.startswith('deb:')} == {
    'electron','Letter Song','Letter Fang','js-sha256','fflate','harfbuzzjs','harfbuzz','icon',
    'THUOCL-derived-terms','Standards-derived-terms'}
for key,it in items.items():
    ref = props(it)
    if 'source' in ref:
        assert it['hashes'] == [{'alg':'SHA-256','content':digest(Path(ref['source']))}]
    if 'notice' in ref:
        notice = Path(ref['notice'])
        assert digest(notice) == ref['licenseSHA256'] and notice.read_text() in copyrights
assert items['electron']['version'] == meta['runtime']
assert items['electron']['hashes'][0]['content'] == digest(install/'electron')
assert props(items['electron'])['chromiumNoticesSHA256'] == digest(install/'LICENSES.chromium.html')
assert items['icon']['hashes'][0]['content'] == digest(install/'resources/app/icon.png')
print('PASS installed inventory',len(items),'components, declared dependencies, source digests and notices')
