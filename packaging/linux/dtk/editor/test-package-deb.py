"""Offline package contract. Synthetic tar streams only, no actual installer or ELF."""
import importlib.util
import io
import shutil
import os
from pathlib import Path
import stat
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET

spec = importlib.util.spec_from_file_location('editor_deb', Path(__file__).with_name('package-deb.py'))
deb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deb)


def archive(folder):
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode='w') as t:
        for file in [folder, *folder.rglob('*')]:
            name = file.relative_to(folder)
            if name.parts and name.parts[0] == 'DEBIAN':
                continue
            item = t.gettarinfo(str(file), './' + str(name))
            item.uid = item.gid = 0
            if file.is_file():
                with file.open('rb') as f:
                    t.addfile(item, f)
            else:
                t.addfile(item)
    return stream.getvalue()


class Package(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.binary = self.base/deb.NAME
        self.binary.write_bytes(b'synthetic editor')
        self.binary.chmod(0o700)
        self.out = self.base/'fresh output'
        self.machine = 'aarch64'
        self.reject = ''
        self.deps = 'libc6 (>= 2.36), libdtk6widget, libqt6widgets6, libstdc++6 (>= 13)'
        for mock in (patch.object(deb.sys, 'platform', 'linux'),
                     patch.object(deb.platform, 'machine', lambda: self.machine),
                     patch.dict(deb.BUILD['destination'].__globals__, SCRATCH=(self.base,)),
                     patch.dict(deb.BUILD, audit=self.audit), patch.object(deb, 'command', self.fake)):
            mock.start()
            self.addCleanup(mock.stop)

    def audit(self, exe, machine, env):
        self.assertEqual(machine, self.machine)
        self.assertEqual(exe.read_bytes(), b'synthetic editor')
        if self.reject == 'abi':
            raise ValueError('toolkit mismatch')

    def fake(self, cwd, tool, *args):
        arch, loader = deb.TARGETS[self.machine]
        if tool == 'dpkg':
            return b'i386' if self.reject == 'arch' else arch.encode()
        if tool == 'readelf':
            if self.reject == 'loader':
                loader = '/tmp/wrong'
            return f'[Requesting program interpreter: {loader}]'.encode()
        if tool == 'dpkg-shlibdeps':
            self.assertTrue((cwd/'debian/control').is_file())
            self.assertTrue(args[1].endswith('/usr/bin/letter-dtk-editor'))
            if self.reject == 'missing':
                raise subprocess.CalledProcessError(1, tool)
            return ('shlibs:Depends=' + ('libc6' if self.reject == 'deps' else self.deps)).encode()
        if tool == 'desktop-file-validate':
            text = Path(args[0]).read_text()
            entry, action = text.split('[Desktop Action NewLetter]\n')
            self.assertIn('\nTryExec=/usr/bin/letter-dtk-editor\n', entry)
            self.assertIn('\nExec=/usr/bin/letter-dtk-editor %f\n', entry)
            self.assertIn('\nActions=NewLetter;\n', entry)
            self.assertIn('\nMimeType=application/x-letter-assistant-draft;application/x-letter-assistant-letter;\n', entry)
            self.assertIn('\nName[zh_CN]=新建工作联系函\n', action)
            self.assertIn('\nExec=/usr/bin/letter-dtk-editor --letter\n', action)
            self.assertEqual(text.count('%'), 1)
            return b''
        self.assertEqual(tool, 'dpkg-deb')
        tree = cwd/'package'
        if args[0] == '--root-owner-group':
            self.assertIn('--build', args)
            self.control = (tree/'DEBIAN/control').read_text()
            if self.reject == 'script':
                (tree/'DEBIAN/postinst').write_bytes(b'unexpected')
            if self.reject == 'extra':
                (tree/'usr/secret').write_bytes(b'unexpected')
            if self.reject == 'mode':
                (tree/'usr/bin').chmod(0o700)
            if self.reject == 'changed':
                (tree/'usr/bin'/deb.NAME).write_bytes(b'changed')
            if self.reject == 'collision':
                (self.out/Path(args[-1]).name).write_bytes(b'preserve')
            Path(args[-1]).write_bytes(b'synthetic deb')
            return b''
        self.assertIn(args[0], ('--ctrl-tarfile', '--fsys-tarfile'))
        return archive(tree/'DEBIAN' if args[0] == '--ctrl-tarfile' else tree)

    def test_contract(self):
        files = deb.payload(b'editor')
        self.assertEqual(len(files), 5)
        self.assertEqual(files['usr/bin/letter-dtk-editor'], (b'editor', 0o755))
        self.assertEqual({ET.fromstring(data)[0].find('{*}glob').attrib['pattern']
                          for name, (data, _) in files.items() if name.endswith('.xml')},
                         {'*.ladraft', '*.laletter'})
        for self.machine, (arch, _) in deb.TARGETS.items():
            out = self.base/arch
            previous = os.umask(0o077)
            try:
                path, deps = deb.package(self.binary, out)
            finally:
                os.umask(previous)
            self.assertEqual(list(out.iterdir()), [path])
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o644)
            self.assertTrue(path.name.endswith('_' + arch + '.deb'))
            version = deb.BUILD['preview_version']()
            self.assertEqual(path.name, f'letter-dtk-editor-preview_{version}_{arch}.deb')
            self.assertIn('\nVersion: ' + version + '\n', self.control)
            self.assertIn('Package: letter-dtk-editor-preview\n', self.control)
            self.assertIn('Architecture: ' + arch + '\n', self.control)
            self.assertIn('Depends: ' + deps + '\n', self.control)
            self.assertTrue(deps.startswith(self.deps + ', '))
            self.assertIn('qt6-wayland', deps)
            self.assertNotIn('letter-assistant-preview', self.control)

    def test_reject_other_associations_and_commands(self):
        folder = self.base/'integration'
        shutil.copytree(deb.HERE/'integration', folder)
        for suffix, old, new in (
                ('.desktop', 'DTK 原生预览版', '测试版'),
                ('.desktop', 'DTK Native Preview', 'Test Version'),
                ('.desktop', 'letter-dtk-editor', 'letter-assistant-preview'),
                ('.desktop', ' %f', ' %U'),
                ('.desktop', ' %f', ' %F'),
                ('.desktop', ' %f', ' %f %f'),
                ('.desktop', ' --letter', ' --letter %f'),
                ('.desktop', 'Actions=NewLetter;', 'Actions=NewLetter;Other;'),
                ('.desktop', 'application/x-letter-assistant-letter;', ''),
                ('.desktop', 'application/x-letter-assistant-letter;', 'application/msword;'),
                ('.desktop', 'application/x-letter-assistant-draft;', 'application/json;'),
                ('.letter.xml', '*.laletter', '*.docx'),
                ('.xml', '*.ladraft', '*.json'),
                ('.letter.xml', '</mime-type>', '<glob pattern="*.doc"/></mime-type>')):
            file = folder/(deb.APP+suffix)
            text = file.read_text(encoding='utf-8')
            self.assertIn(old, text)
            file.write_text(text.replace(old, new), encoding='utf-8')
            with self.subTest(suffix=suffix, new=new), patch.object(deb, 'HERE', self.base):
                with self.assertRaises(ValueError):
                    deb.payload(b'editor')
            file.write_text(text, encoding='utf-8')

    def test_incomplete_or_modified(self):
        for self.reject in ('arch', 'abi', 'loader', 'missing', 'deps', 'script', 'extra', 'mode', 'changed'):
            with self.subTest(self.reject), self.assertRaises((ValueError, subprocess.CalledProcessError)):
                deb.package(self.binary, self.out)
            self.assertFalse(self.out.exists())

    def test_no_dependency_on_full_workbench(self):
        for unrelated in ('letter-assistant-preview', 'electron', 'libc6 | letter-assistant-preview (>= 1.6)'):
            with self.subTest(unrelated=unrelated), patch.object(self, 'deps', self.deps + ', ' + unrelated):
                with self.assertRaisesRegex(ValueError, 'runtime dependency'):
                    deb.package(self.binary, self.out)
                self.assertFalse(self.out.exists())

    def test_no_overwrite(self):
        self.reject = 'collision'
        with self.assertRaises(FileExistsError):
            deb.package(self.binary, self.out)
        with self.assertRaises(ValueError):
            deb.package(self.binary, self.out)
        self.assertEqual([p.read_bytes() for p in self.out.iterdir()], [b'preserve'])

    def test_bad_paths(self):
        link = self.base/'bad'
        link.mkdir()
        (link/deb.NAME).symlink_to(self.binary)
        with self.assertRaises(ValueError):
            deb.package(link/deb.NAME, self.out)
        self.out.symlink_to(self.base/'missing')
        with self.assertRaises(ValueError):
            deb.package(self.binary, self.out)
        self.assertTrue(self.out.is_symlink())


if __name__ == '__main__':
    unittest.main()
