"""Small synthetic build contract. No compiler, GUI, SDK, network or install."""
import importlib.util
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('editor_build', Path(__file__).with_name('build-editor.py'))
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)


class Build(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.out = self.root/'new output'
        self.source = self.root/'repo/packaging/linux/dtk/editor'
        self.source.mkdir(parents=True)
        self.metadata = self.root/'repo/.codex-plugin/plugin.json'
        self.metadata.parent.mkdir()
        self.metadata.write_text('{"version":"1.2.3"}')
        (self.source/'main.cpp').write_text('int main() { return 0; }\n')
        self.machine = 'aarch64'
        self.fail = None
        self.commands = []
        self.sonames = {'libQt6Widgets.so.6.8.0': 'libQt6Widgets.so.6',
                        'libdtk6widget.so.6.7.52': 'libdtk6widget.so.6',
                        'libdtk6log.so.0.1': 'libdtk6log.so.0'}
        for arch in builder.MACHINES:
            libs = self.root/(arch+'-linux-gnu')
            libs.mkdir()
            for real, name in self.sonames.items():
                (libs/real).touch()
                (libs/name).symlink_to(real)
        for target in (patch.object(builder.sys, 'platform', 'linux'),
                       patch.object(builder.platform, 'machine', lambda: self.machine),
                       patch.multiple(builder, HERE=self.source, SCRATCH=(self.root,),
                                      LIBROOT=self.root, run=self.fake)):
            target.start()
            self.addCleanup(target.stop)

    def fake(self, args, env):
        self.commands.append(args)
        self.assertLessEqual(set(env), {'PATH', 'LC_ALL', 'LANG', 'PKG_CONFIG_LIBDIR', 'TMPDIR'})
        if args[0] == '/usr/bin/pkg-config':
            if self.fail == 'missing':
                raise FileNotFoundError('no SDK')
            if args[1] == '--modversion':
                if args[2] == self.fail:
                    return '5.15.1'
                return '6.8.0' if args[2].startswith('Qt') else '6.7.52'
            if args[1] == '--cflags':
                return '-DQT_WIDGETS_LIB'
            self.assertEqual(args[1], '--libs')
            return ' '.join('-l' + m for m in builder.MODULES)
        if args[0] == builder.CXX:
            if args[1] == '-dumpmachine':
                return self.machine + '-linux-gnu'
            phase = 'compile' if '-c' in args else 'link'
            if self.fail == phase:
                raise subprocess.CalledProcessError(1, args)
            if phase == 'compile':
                self.assertEqual(args[args.index('-c')+1], str(self.source/'main.cpp'))
                header = Path(args[args.index('-include')+1]).read_text()
                self.assertIn(f'#define LETTER_DTK_VERSION "1.2.3~dtk.preview.{builder.PREVIEW_REVISION}"', header)
                self.assertIn('DTK_VERSION >> 24', header)
                self.assertIn('QT_VERSION_CHECK(6,8,0)', header)
            else:
                self.assertTrue(Path(args[1]).is_file())
                if self.fail == 'collision':
                    (self.out/builder.NAME).write_text('keep')
            dest = Path(args[-1])
            dest.write_bytes(b'synthetic only')
            dest.chmod(0o700)
            return ''
        self.assertEqual(args[0], '/usr/bin/readelf')
        name = Path(args[-1]).name
        arch = 'other' if self.fail == 'arch' else builder.MACHINES[self.machine]
        data = f'Class: ELF64\nMachine: {arch}\n'
        if name == builder.NAME:
            if self.fail == 'rpath':
                data += '(RUNPATH) [/tmp]\n'
            data += '(NEEDED) [libQt6Widgets.so.6]\n'
            if self.fail != 'widget':
                data += '(NEEDED) [libdtk6widget.so.6]\n'
        else:
            soname = 'libQt5Core.so.5' if self.fail == 'soname' else self.sonames[name]
            data += f'(SONAME) [{soname}]\n(NEEDED) [libc.so.6]\n'
            if name.startswith('libdtk6widget'):
                data += '(NEEDED) [libdtk6log.so.0]\n'
                if self.fail == 'mixed':
                    data += '(NEEDED) [libQt5Core.so.5]\n'
        return data

    def test_version_contract(self):
        with patch.object(builder, 'PREVIEW_REVISION', 12):
            self.assertEqual(builder.preview_version(), '1.2.3~dtk.preview.12')
        for value in (True, 0, -1, 1000000, '2', 1.1):
            with self.subTest(revision=value), patch.object(builder, 'PREVIEW_REVISION', value):
                with self.assertRaises(ValueError):
                    builder.preview_version()
        for value in ('null', '123', '"1.2"', '"1.2.3-rc.1"', '"1.2.3~dtk.preview.1"', '"1.2.3/other"'):
            self.metadata.write_text('{"version":' + value + '}')
            with self.subTest(source=value), self.assertRaises(ValueError):
                builder.preview_version()

    def test_build_contract(self):
        with patch.dict(os.environ, {'LD_LIBRARY_PATH': '/fake', 'CXXFLAGS': '-fake'}):
            for self.machine in builder.MACHINES:
                dst = self.root/('result ' + self.machine)
                builder.build(dst)
                self.assertEqual(list(dst.iterdir()), [dst/builder.NAME])
                self.assertEqual((dst/builder.NAME).read_bytes(), b'synthetic only')

    def test_reject(self):
        for self.fail, error in [('missing', FileNotFoundError), ('dtk6widget', ValueError),
                                 ('Qt6Gui', ValueError), ('compile', subprocess.CalledProcessError),
                                 ('link', subprocess.CalledProcessError), ('rpath', ValueError),
                                 ('mixed', ValueError), ('arch', ValueError), ('widget', ValueError),
                                 ('soname', ValueError)]:
            with self.subTest(case=self.fail), self.assertRaises(error):
                builder.build(self.out)
            self.assertFalse(self.out.exists())

    def test_paths(self):
        old = self.root/'old'
        old.mkdir()
        (old/'keep').touch()
        alias = self.root/'alias'
        alias.symlink_to(old)
        dangling = self.root/'dangling'
        dangling.symlink_to(self.out)
        for bad in [old, alias, alias/'child', dangling, self.source/'output', self.root/'.local',
                    self.root/'missing/child', Path('/usr/libexec/letter-dtk-editor')]:
            with self.subTest(path=bad), self.assertRaises(ValueError):
                builder.build(bad)
        self.assertFalse(self.commands)
        self.assertTrue((old/'keep').is_file())
        self.fail = 'collision'
        with self.assertRaises(FileExistsError):
            builder.build(self.out)
        self.assertEqual((self.out/builder.NAME).read_text(), 'keep')

    def test_inputs(self):
        for arg in ['-Wl,-rpath,/opt', '-lQt5Gui', '-ldtkcore', '-L/tmp']:
            with self.subTest(arg=arg), self.assertRaisesRegex(ValueError, 'unexpected|non-system'):
                builder.checked_flags(arg, True)
        with self.assertRaisesRegex(ValueError, 'non-system'):
            builder.checked_flags('-I/usr/include/qt5', False)
        with patch.object(builder.sys, 'platform', 'darwin'), self.assertRaisesRegex(ValueError, 'native Linux'):
            builder.build(self.out)
        self.machine = 'loongarch64'
        with self.assertRaisesRegex(ValueError, 'native Linux'):
            builder.build(self.out)
        self.machine = 'aarch64'
        (self.source/'main.cpp').unlink()
        with self.assertRaisesRegex(ValueError, 'main.cpp'):
            builder.build(self.out)
        self.assertFalse(self.commands)


if __name__ == '__main__':
    unittest.main()
