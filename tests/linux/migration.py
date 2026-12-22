"""Fetch one published package and the approved replacement. No source rebuilds."""
import importlib.util
import json
import os
from pathlib import Path
import platform
import subprocess

here = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('review', here.parents[1]/'packaging/linux/readback.py')
review = importlib.util.module_from_spec(spec)
spec.loader.exec_module(review)
c = review.c


def main():
    c.require(os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted' and
              os.environ.get('GITHUB_REPOSITORY') == c.REPO, 'requires hosted repository run')
    folder = Path(os.environ['RUNNER_TEMP'])
    arch = subprocess.check_output(['dpkg', '--print-architecture'], text=True).strip()
    c.require(platform.machine() == c.ARCHES[arch][1], 'native host required')
    old = json.loads((here/'legacy-preview.json').read_text())
    r = c.get('releases/tags/' + old['tag_name'])
    c.require(r['prerelease'] is True and r['draft'] is False and
              all(r[k] == old[k] for k in ('tag_name', 'target_commitish', 'id')) and
              c.get('commits/' + r['tag_name'])['sha'] == old['target_commitish'], 'old release changed')
    fields = ('digest', 'id', 'name', 'size')
    c.require(sorted(({k: a[k] for k in fields} for a in r['assets']), key=lambda x:x['name']) ==
              sorted(old['assets'], key=lambda x:x['name']), 'old asset inventory changed')
    item = c.unique(r['assets'], 'name', c.PACKAGE + '_' + old['version'] + '_' + arch + '.deb')
    c.download('releases/assets/' + str(item['id']), item, folder/'earlier.deb')
    src, approved = review.content((arch, folder/'next.deb'))
    print('Native migration', arch, old['tag_name'], item['digest'], '->', c.TAG, approved[src.deb(arch)][1])


if __name__ == '__main__':
    main()
