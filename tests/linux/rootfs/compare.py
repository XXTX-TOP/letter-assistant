"""Compare only complete native-rootfs reports from this exact hosted run."""
import json
import os
import runpy
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
checks = runpy.run_path(str(HERE.parents[1] / 'linux-parity.py'))
require, compare = checks['require'], checks['compare']


def check(folder, lock, sha, suite, arch):
    require((folder / 'stage').read_text().strip() == 'complete', 'incomplete job')
    origin = json.loads((folder / 'origin.json').read_text())
    build = json.loads((folder / 'build.json').read_text())
    image = lock['images'][suite]
    libc = (folder / 'libc.txt').read_text().strip()
    print('User-space', suite, arch, libc)
    if suite in {'buster', 'bionic'}:
        require(libc == {'buster':'glibc 2.28','bionic':'glibc 2.27'}[suite], 'old base moved')
    require(origin['test'] == sha and origin['arch'] == build['arch'] == arch, 'test revision or arch')
    require(origin['suite'] == suite and origin['image'] == image['base'] + '@sha256:' + image[arch], 'image')
    require(origin['source'] == build['commit'] == lock['commit'], 'source')
    require(build['version'] == lock['version'], 'unexpected package version')
    require(origin['file'] == f"letter-assistant-preview_{lock['version']}_{arch}.deb",
            'unexpected package file')
    pdf = json.loads((folder / 'pdf-check.json').read_text())
    for name in ('notice', 'photos'):
        data = pdf[name]
        require(data['pages'] == len(data['wordGeometrySHA256']) > 0 and data['embeddedFonts'] > 0, name)
        # PDF timestamps and identifiers vary. Compare text and positions, not file IDs.
        del data['sha256']
    require(pdf['notice']['titleAndSignature'] and pdf['notice']['pages'] == pdf['notice']['ofdPages'], 'notice')
    require(len(pdf['photos']['photoCaptionPages']) == 4, 'photo captions')
    return origin['sha256'], {'editor': build['editor'], 'pdf': pdf}


def main(root, sha):
    lock = json.loads((HERE / 'sources.json').read_text())
    mode = os.environ['TEST_INPUT']
    require(mode in ('candidate', 'published'), 'unknown rootfs input')
    if mode == 'candidate':
        # Use the same full Debian identity as prepare, never just its SHA suffix.
        channel = runpy.run_path(str(HERE.parents[2] / 'packaging/linux/channel.py'))
        source = channel['source']()
        require(source.commit == sha, 'candidate checkout')
        lock = dict(lock, commit=sha, version=source.version)
    baseline, packages = None, {}
    for suite, image in lock['images'].items():
        for arch in sorted(image.keys() - {'base'}):
            env = f'{suite}-{arch}'
            print('Comparing', env, flush=True)
            package, report = check(root / ('rootfs-' + env), lock, sha, suite, arch)
            require(packages.setdefault(arch, package) == package, 'package differs within architecture')
            if baseline is None:
                baseline = report
            else:
                compare(baseline, report)
    print('PASS same editor, PDF page geometry, notice pages and photo placement',
          baseline['pdf']['photos']['photoCaptionPages'])


if __name__ == '__main__':
    main(Path(sys.argv[1]), os.environ['GITHUB_SHA'])
