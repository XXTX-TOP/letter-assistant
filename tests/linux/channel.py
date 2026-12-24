"""Small, offline contract checks. No native package build, install or environment overrides."""
import hashlib
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('channel', ROOT/'packaging/linux/channel.py')
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)
src = c.Source('a'*40, 'b'*40, c.STABLE[1:]+'+preview.42.aaaaaaaaa', '试用说明\r\n'.encode())
run = '123/1'


class Channel(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.rel = dict(id=27, tag_name=c.TAG, target_commitish=src.commit, draft=False,
                        prerelease=True, body='\r\n'.join(['说明', *src.lines(run)]), assets=[])
        self.ctx = dict(GITHUB_REPOSITORY=c.REPO, GITHUB_SHA=src.commit,
                        GITHUB_REF='refs/tags/'+c.TAG, GITHUB_EVENT_NAME='release')
        self.event = dict(release=self.rel, action='published', repository=dict(id=c.REPO_ID))
        self.run = dict(id=123, run_attempt=1, repository=dict(id=c.REPO_ID), head_branch='codex/test',
                        head_repository=dict(id=c.REPO_ID), head_sha=src.commit,
                        event='workflow_dispatch', path='.github/workflows/platforms.yml',
                        status='completed', conclusion='success')
        self.jobs, self.files = [], []
        for i, arch in enumerate(('amd64', 'arm64', 'parity', 'loongarch64', 'loong64')):
            name, image = 'linux-parity', 'ubuntu-24.04'
            if arch != 'parity':
                image, cpu = c.ARCHES[arch]
                name = (f'linux-loong ({arch})' if arch in c.LOONG else
                        f'linux-desktop ({image}, {arch}, {cpu})')
            self.jobs.append(dict(name=name, run_id=123, run_attempt=1, head_sha=src.commit,
                                  runner_group_id=0, runner_group_name='GitHub Actions', labels=[image],
                                  status='completed', conclusion='success', started_at='01', completed_at='03',
                                  steps=[dict(conclusion='success')]))
            self.files.append(dict(id=i+1, digest='sha256:'+'f'*64,name='linux-'+('parity' if i == 2 else 'preview-'+arch),
                                   expired=False, created_at='02', workflow_run=dict(id=123, head_sha=src.commit,
                                   head_branch='codex/test', head_repository_id=c.REPO_ID, repository_id=c.REPO_ID)))
        for name, index in [('rootfs (beige, amd64)', 0), ('rootfs (beige, arm64)', 1),
                            ('rootfs (nile, amd64)', 0), ('rootfs (nile, arm64)', 1),
                            ('rootfs (buster, amd64)', 0), ('rootfs (buster, arm64)', 1),
                            ('rootfs (bionic, amd64)', 0), ('rootfs (bionic, arm64)', 1),
                            ('rootfs (yangtze, amd64)', 0), ('layout', 0)]:
            rootfs_steps = [
                dict(number=n, name=label, status='completed', conclusion='success')
                for n, label in [
                    (3, 'Run actions/download-artifact@v4'),
                    (6, 'Check original image transport'),
                    (7, 'Run ./.github/actions/apt-test-archives'),
                    (8, 'Verify the deb, run offline on the native rootfs and check exports'),
                    (9, 'Run actions/upload-artifact@v4'),
                    (10, 'Run ./script/delivery/receipt'),
                ]
            ]
            self.jobs.append(dict(self.jobs[index], name='linux-community / ' + name,
                                  steps=rootfs_steps if name.startswith('rootfs (') else self.jobs[index]['steps']))
        self.jobs.append(dict(self.jobs[2], name='test-index'))
        self.api = {'commits/'+c.STABLE: dict(sha=c.STABLE_COMMIT), 'releases/tags/'+c.TAG: self.rel, 'git/ref/tags/'+c.TAG:
                    dict(object=dict(type='commit', sha=src.commit)),
                    'releases/latest': dict(tag_name=c.STABLE, id=25, prerelease=False, draft=False),
                    'actions/runs/123': self.run,
                    'actions/runs/123/attempts/1/jobs?per_page=100': dict(total_count=len(self.jobs), jobs=self.jobs),
                    'actions/runs/123/artifacts?per_page=100': dict(total_count=len(self.files), artifacts=self.files)}
        fake = patch.object(c, 'get', side_effect=self.api.__getitem__)
        fake.start()
        self.addCleanup(fake.stop)

    def test_binding(self):
        self.assertEqual(c.released(src, self.event, self.ctx), (run, []))
        for diff in (dict(tag_name=c.TAG.upper()), dict(prerelease=False), dict(draft=True),
                     dict(target_commitish='main'), dict(body=self.rel['body']+'\n'+src.lines(run)[0]),
                     dict(body=self.rel['body'].replace(src.tree, 'c'*40)),
                     dict(body=self.rel['body'].replace(run, '123/0'))):
            with self.subTest(change=diff), self.assertRaises(ValueError):
                c.binding(src, {**self.rel, **diff})
        with self.assertRaises(ValueError):
            c.released(src, self.event, {**self.ctx, 'GITHUB_REF':'refs/heads/main'})
        with patch.dict(self.api, {'commits/'+c.STABLE:{'sha':'0'*40}}), self.assertRaises(ValueError):
            c.released(src, self.event, self.ctx)
        with patch.dict(self.api, {'releases/latest':self.rel}), self.assertRaises(ValueError):
            c.released(src, self.event, self.ctx)

    def test_same_successful_attempt(self):
        self.assertEqual(set(c.provenance(src, run)), {'amd64', 'arm64', 'parity', 'loongarch64', 'loong64'})
        inventory = self.api['actions/runs/123/artifacts?per_page=100']
        with patch.dict(inventory, total_count=3), self.assertRaisesRegex(ValueError, 'incomplete GitHub inventory'):
            c.provenance(src, run)
        for job in self.jobs[3:]:
            with self.subTest(name=job['name']), patch.dict(job, conclusion='skipped'), self.assertRaises(ValueError):
                c.provenance(src, run)
        for obj, key, value in [(self.run,'head_sha','f'*40), (self.run,'path','other.yml'),
                                (self.run,'run_attempt',2), (self.jobs[2],'conclusion','skipped'),
                                (self.jobs[0],'labels',['self-hosted']), (self.jobs[1],'runner_group_id',1),
                                (self.files[0],'expired',True), (self.files[1],'created_at','00'),
                                (self.files[1]['workflow_run'],'id',125),
                                (self.files[2],'name','linux-preview-arm64')]:
            with self.subTest(key=key), patch.dict(obj,{key:value}), self.assertRaises(ValueError):
                c.provenance(src, run)

    def test_only_preinstalled_skopeo_apt_skip_is_allowed(self):
        rootfs = [j for j in self.jobs if j['name'].startswith('linux-community / rootfs (')]
        self.assertEqual(len(rootfs), 9)
        expected = {'amd64', 'arm64', 'parity', 'loongarch64', 'loong64'}
        # Both installation and the preinstalled transport branch are valid.
        for job in rootfs:
            with self.subTest(job=job['name']):
                self.assertEqual(set(c.provenance(src, run)), expected)
                step = next(s for s in job['steps'] if s['number'] == 7)
                with patch.dict(step, conclusion='skipped'):
                    self.assertEqual(set(c.provenance(src, run)), expected)
                    for required in [s for s in job['steps'] if s['number'] != 7]:
                        with patch.dict(required, conclusion='skipped'), self.assertRaises(ValueError):
                            c.provenance(src, run)
                    for change in [
                        dict(name='Unknown optional action'), dict(number=70),
                        dict(status='in_progress'), dict(conclusion='failure'),
                        dict(conclusion='cancelled'),
                    ]:
                        with patch.dict(step, change), self.assertRaises(ValueError):
                            c.provenance(src, run)
                    for altered in [
                        [s for s in job['steps'] if s['number'] != 7],
                        [s for s in job['steps'] if s['number'] != 8],
                        job['steps'] + [dict(step)],
                        job['steps'] + [dict(number=99, name='Unrecognized step', status='completed', conclusion='skipped')],
                    ]:
                        with patch.dict(job, steps=altered), self.assertRaises(ValueError):
                            c.provenance(src, run)
                # The exception must not apply to any unrelated job.
                foreign = self.jobs[0]
                with patch.dict(foreign, steps=[dict(step, conclusion='skipped')]), self.assertRaises(ValueError):
                    c.provenance(src, run)

    def test_three_lines_six_exact_downloads(self):
        content = {src.deb(a): b'!<arch>\ndebian-binary   '+a.encode() for a in c.ARCHES}

        def archive(path, item, dest):
            with ZipFile(dest, 'w') as z:
                if item['name'] == 'linux-parity':
                    z.writestr('parity.json',json.dumps(dict(commit=src.commit,arch=list(c.NATIVE),
                               version=src.version,package=c.PACKAGE,editor='f'*64,render={'p':1},members={'m':1},
                               pdf=dict(notice=dict(titleAndSignature=True),photos=dict(photoCaptionPages=[1]*4)))))
                else:
                    arch=item['name'].split('-')[-1]
                    n=src.deb(arch)
                    if arch in c.LOONG:
                        z.writestr('loong.json',json.dumps(dict(arch=arch,version=src.version,commit=src.commit,
                                   sha256=c.sha(content[n]),editor='f'*64,installed=True,offline=True,restored=True,
                                   removed=True,target='Loongnix 20' if arch=='loongarch64' else 'Loongnix 25')))
                    z.writestr(n,content[n])
                    z.writestr('SHA256SUMS',c.checksum(content[n],n))

        with patch.object(c, 'download', side_effect=archive):
            c.collect(src, run, self.folder)
        content[c.README]=src.readme
        content[c.SUMS]=''.join(f'{hashlib.sha256(b).hexdigest()}  {n}\n' for n,b in content.items()).encode()
        self.assertEqual({p.name:p.read_bytes() for p in self.folder.iterdir()},content)
        items=[dict(id=i+1,state='uploaded',name=k,size=len(v),digest='sha256:'+c.sha(v)) for i,(k,v) in enumerate(content.items())]
        with patch.object(c,'download',side_effect=lambda _,a,p:p.write_bytes(content[a['name']])):
            c.verify_assets(src,items,self.folder)
            for wrong in [items[:-1],items+items[:1],items+[dict(items[0],name='../bad')]]:
                with self.assertRaises(ValueError):
                    c.verify_assets(src,wrong,self.folder)
            content[c.README]=b'X'*len(src.readme)
            with self.assertRaises(ValueError):
                c.verify_assets(src,items,self.folder)

    def test_archive_and_api(self):
        self.assertNotIn('Accept: application/octet-stream',c.api('actions/artifacts/42/zip'))
        self.assertIn('Accept: application/octet-stream',c.api('releases/assets/42'))
        fake=self.folder/'x.zip'
        with ZipFile(fake,'w') as z:
            z.writestr('../misplaced',b'x')
        with self.assertRaises(ValueError):
            c.read_archive(fake,'amd64',src,self.folder)

    def test_routes(self):
        self.assertEqual(c.TAG, 'v1.6.16-linux.3')
        self.assertIn(c.TAG, (ROOT/'docs/Linux-README.txt').read_text())
        match="github.event_name == 'release' && github.event.release.prerelease && github.event.release.tag_name == 'v1.6.16-linux.3'"
        for file, count in (('cloud',1),('windows',1),('platforms',2)):
            y=(ROOT/'.github/workflows'/f'{file}.yml').read_text()
            self.assertEqual(y.count('!('+match+')'),count)
            if file=='cloud':
                self.assertIn('linux-release:\n    if: '+match,y)
                self.assertIn('python3 -IB packaging/linux/channel.py verify',y)
                self.assertIn("github.event_name == 'release' && !github.event.release.prerelease",y)


if __name__ == '__main__':
    unittest.main()
