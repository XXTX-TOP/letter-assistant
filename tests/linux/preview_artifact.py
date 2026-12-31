"""Bind each platforms.yml preview upload to the tested deb and checkout."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'packaging/linux'))
import channel
from channel import require
from runtime import digest


def check(folder, arch, src, env, mode):
    sha = env['GITHUB_SHA']
    require(arch in channel.ARCHES and src.commit == sha, 'wrong preview target or checkout')
    # source() uses the pinned stable version, HEAD committer time and SHA.
    # The Actions run number is provenance, not the Debian build suffix.
    require(re.fullmatch(re.escape(channel.STABLE) + r'-linux\.[1-9]\d*', channel.TAG)
            and src.readme.decode('utf-8').splitlines()[0].split()[-1] == channel.TAG,
            'preview tag and instructions disagree')
    loong = arch in channel.LOONG
    directory = folder / 'debs'
    deb = directory / src.deb(arch)
    evidence = folder if loong else folder / 'linux-evidence'
    abi = json.loads((evidence / 'abi.json').read_bytes())
    require((abi['arch'], abi['commit']) == (arch, sha), 'wrong audited target')
    build = {k: env[k] for k in ('GITHUB_RUN_ID', 'GITHUB_RUN_ATTEMPT', 'GITHUB_RUN_NUMBER')}
    require(all(re.fullmatch('[1-9][0-9]*', v) for v in build.values()), 'invalid run identity')
    build.update(arch=arch, version=src.version, commit=sha, tree=src.tree, tag=channel.TAG,
                 sha256=abi['sha256'])
    # Keep the binding outside the upload. The preview archive has a fixed contract.
    receipt = folder / 'preview-build.json'
    if mode == 'bind':
        with receipt.open('x') as out:
            json.dump(build, out, sort_keys=True)
        return
    require(mode == 'verify' and json.loads(receipt.read_bytes()) == build, 'build or attempt changed')
    expected = {deb.name, 'SHA256SUMS'}
    if loong:
        expected.add('loong.json')
    files = list(directory.iterdir())
    require({f.name for f in files} == expected and all(
        f.is_file() and not f.is_symlink() and 0 < f.stat().st_size <= channel.LIMIT for f in files),
        'unexpected preview upload contents')
    for field, want in [('Package', channel.PACKAGE), ('Architecture', arch), ('Version', src.version)]:
        actual = subprocess.check_output(['dpkg-deb', '-f', str(deb), field], text=True).strip()
        require(actual == want, 'unexpected deb ' + field)
    checksum = digest(deb)
    require((directory / 'SHA256SUMS').read_bytes() == f'{checksum}  {deb.name}\n'.encode(),
            'preview checksum or filename mismatch')
    require(abi['sha256'] == checksum, 'deb differs from audited binary')
    if loong:
        vm = json.loads((directory / 'loong.json').read_bytes())
        require((vm['arch'], vm['commit'], vm['version'], vm['sha256']) ==
                (arch, sha, src.version, checksum), 'wrong VM build')
    else:
        app = json.loads((evidence / 'sbom.json').read_bytes())['metadata']['component']
        props = {p['name']: p['value'] for p in app['properties']}
        require((app['name'], app['version'], props['letter:arch'], props['letter:commit']) ==
                (channel.PACKAGE, src.version, arch, sha), 'wrong installed build')
        lines = (evidence / 'preflight.txt').read_text().splitlines()
        require(f'package_version={src.version}' in lines and f'arch={arch}' in lines,
                'wrong installed preflight')
    return build


if __name__ == '__main__':
    env = os.environ
    require(env['RUNNER_ENVIRONMENT'] == 'github-hosted', 'hosted builds only')
    result = check(Path(env['RUNNER_TEMP']), sys.argv[2], channel.source(), env, sys.argv[1])
    if result:
        print('PASS Linux preview upload', json.dumps(result, sort_keys=True))
