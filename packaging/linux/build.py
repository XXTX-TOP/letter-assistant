"""Native, non-root Debian package builder. No postinstall scripts or network on install."""
from pathlib import Path
import json
import os
import shutil
import subprocess
import sys
import tempfile

from runtime import LOONG, audit, digest, require, target, version_for
from sbom import inventory

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
NAME = 'letter-assistant-preview'
DEPENDENCIES = ('libc6 (>= 2.25), libstdc++6, libgcc-s1 | libgcc1, libexpat1, zlib1g, libudev1, libglib2.0-0, libnss3, libnspr4, libatk1.0-0, '
                'libatk-bridge2.0-0, libcups2, libdbus-1-3, libdrm2, libgtk-3-0, libgbm1, libasound2, '
                'libpango-1.0-0, libcairo2, libx11-6, libx11-xcb1, libxcb1, libxcomposite1, libxdamage1, '
                'libxext6, libxfixes3, libxkbcommon0, libxrandr2, libxss1, libxtst6, libatspi2.0-0, fontconfig')

DESKTOP = """[Desktop Entry]
Version=1.0
Type=Application
Name=工作联系函助手（测试版）
Name[zh_CN]=工作联系函助手（测试版）
Comment=本机起草公文、保存草稿与导出可编辑的 Word 文件
Exec=/usr/bin/letter-assistant-preview
TryExec=/usr/bin/letter-assistant-preview
Icon=letter-assistant-preview
Terminal=false
StartupNotify=true
StartupWMClass=letter-assistant-preview
Categories=Office;WordProcessor;
Keywords=公文;工作联系函;通知;草稿;Word;
"""
LAUNCHER = """#!/bin/sh
set -eu
if [ "$(id -u)" = 0 ]; then
    echo "请用普通桌面用户运行工作联系函助手。" >&2
    exit 1
fi
unset ELECTRON_RUN_AS_NODE ELECTRON_NO_ASAR NODE_OPTIONS NODE_PATH ELECTRON_DISABLE_SECURITY_WARNINGS
case "$#:${1-}" in
    0:) ;;
    1:--software-render) set -- --disable-gpu ;;
    1:--preflight) exec /usr/bin/letter-assistant-preflight ;;
    1:--wayland)
        # A socket is only a prerequisite, not a verified compositor/backend.
        if [ "${XDG_SESSION_TYPE-}" != wayland ] || [ -n "${WAYLAND_SOCKET-}" ]; then
            echo "未确认独立 Wayland 会话；请使用普通启动，或在 XWayland 可用时明确选择 --x11。" >&2; exit 2
        fi
        wayland_display=${WAYLAND_DISPLAY:-wayland-0}
        case "$wayland_display" in
            /*) socket=$wayland_display ;;
            */*|.|..) echo "Wayland 显示名称无效，请检查桌面会话。" >&2; exit 2 ;;
            *)
                case "${XDG_RUNTIME_DIR-}" in
                    /*) socket=$XDG_RUNTIME_DIR/$wayland_display ;;
                    *) echo "Wayland 运行目录未确认，请检查桌面会话。" >&2; exit 2 ;;
                esac ;;
        esac
        if [ ! -S "$socket" ]; then
            echo "未发现 Wayland 显示套接字；请检查桌面会话，或在 XWayland 可用时明确选择 --x11。" >&2; exit 2
        fi
        set -- --ozone-platform=wayland ;;
    1:--x11)
        if [ -z "${DISPLAY-}" ]; then
            echo "未发现 X11/XWayland 显示提示；请使用普通启动或 --wayland。" >&2; exit 2
        fi
        set -- --ozone-platform=x11 ;;
    *) echo "仅支持 --preflight、--software-render、--wayland 或 --x11。" >&2; exit 2 ;;
esac
exec /opt/letter-assistant-preview/electron --class=letter-assistant-preview "$@"
"""


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True).strip()


def make_file(file, text, mode=0o644):
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_bytes(text.encode('utf-8'))
    file.chmod(mode)


def package(base, cross=None):
    arch = target(cross)
    require(os.getuid() != 0, 'Use an ordinary build user')
    require(not git('status', '--porcelain', '--untracked-files=normal'), 'Use a clean checkout')
    sha = git('rev-parse', 'HEAD')
    if os.getenv('GITHUB_SHA'):
        require(sha == os.environ['GITHUB_SHA'], 'Checkout mismatch')
    epoch = git('show', '-s', '--format=%ct', 'HEAD')
    build = json.loads((ROOT/'.codex-plugin/plugin.json').read_text())['version']
    version = f'{build}+preview.{epoch}.{sha[:9]}'
    subprocess.run([sys.executable, '-B', str(ROOT/'build.py'), '--linux'], check=True, cwd=ROOT)
    editor = ROOT/'dist/linux/LetterAssistant.html'
    runtime = base/'runtime'
    levels = audit(runtime, arch)
    ceiling = LOONG[arch]['glibc'] if arch in LOONG else (2, 25)
    require(levels['GLIBC'][0] <= ceiling, 'Needs glibc newer than the compatibility target')
    out = base/'debs'
    out.mkdir()
    with tempfile.TemporaryDirectory(dir=base) as stage:
        root = Path(stage)
        root.chmod(0o755)
        install = root/'opt'/NAME
        shutil.copytree(runtime, install)
        # User namespaces only. Never install a setuid helper or turn off Chromium's sandbox.
        for name in ('resources/default_app.asar', 'chrome-sandbox'):
            (install/name).unlink(missing_ok=True)
        app = install/'resources/app'
        make_file(app/'package.json', json.dumps({
            'name':NAME, 'productName':NAME, 'version':build, 'main':'main.cjs',
            'desktopName':NAME+'.desktop'
        }))
        for file in ('main.cjs', 'download.cjs', 'download-staging.cjs', 'pdf.cjs', 'dtk-pdf-dialog.cjs', 'ukui-pdf-dialog.cjs', 'pdf-preload.cjs', 'fonts.cjs', 'desktop.cjs'):
            shutil.copyfile(HERE/file, app/file)
        shutil.copyfile(ROOT/'src/faces.json', app/'faces.json')
        shutil.copyfile(editor, app/'index.html')
        shutil.copyfile(ROOT/'packaging/brand.png', app/'icon.png')
        launcher = LAUNCHER
        if arch in LOONG:
            guard = f'''if [ "$(/usr/bin/dpkg --print-architecture)" != "{arch}" ] || [ ! -x "{LOONG[arch]['loader']}" ]; then
    echo "安装包与龙芯用户空间不符。请按 dpkg --print-architecture 选择安装包。" >&2
    exit 1
fi
'''
            if arch == 'loong64':
                guard += '''if ! grep -Eiq '(^|[[:space:]])lsx([[:space:]]|$)' /proc/cpuinfo; then
    echo "未检测到所需的龙芯 LSX 指令。" >&2
    exit 1
fi
'''
            launcher = launcher.replace('exec /opt/', guard + 'exec /opt/')
        make_file(root/'usr/bin'/NAME, launcher, 0o755)
        make_file(root/'usr/bin/letter-assistant-preflight', (HERE/'preflight.sh').read_text(), 0o755)
        share = root/'usr/share'
        make_file(share/f'applications/{NAME}.desktop', DESKTOP)
        icon = share/f'icons/hicolor/128x128/apps/{NAME}.png'
        icon.parent.mkdir(parents=True)
        shutil.copyfile(app/'icon.png', icon)
        docs = share/'doc'/NAME
        # Minimal Debian systems may exclude /usr/share/doc at extraction.
        evidence = share/NAME
        make_file(docs/'copyright', (ROOT/'LICENSE').read_text()+'\n\nElectron\n'+(install/'LICENSE').read_text()+
                  '\nChromium: /opt/'+NAME+'/LICENSES.chromium.html\n'+
                  '\n'.join(p.read_text() for p in sorted((ROOT/'fonts').glob('*.txt')))+
                  '\n'.join(p.read_text() for p in sorted((ROOT/'src/vendor').glob('*LICENSE.txt')))+
                  '\n'+'\n'.join(p.read_text(encoding='utf-8') for p in sorted((ROOT/'data/general-office-lexicon').glob('LICENSE-*.txt'))))
        record = dict(channel='linux-preview', version=version, commit=sha, arch=arch, runtime=version_for(arch),
                      abi={k: '.'.join(map(str, v[0])) for k,v in levels.items()}, editor=digest(editor))
        # Match the control file to the actual ELF floor of this architecture.
        minimum = '.'.join(map(str, max((2,25), levels['GLIBC'][0])))
        depends = DEPENDENCIES.replace('libc6 (>= 2.25)', f'libc6 (>= {minimum})')
        if arch == 'loong64':
            depends += ', libffi8, libpulse0'
        elif arch == 'loongarch64':
            depends += ', libgdk-pixbuf2.0-0'
        sbom = inventory(ROOT,install,record,depends,NAME)
        make_file(evidence/'sbom.json', json.dumps(sbom, ensure_ascii=False, sort_keys=True, indent=2)+'\n')
        make_file(docs/'linux.md', (ROOT/'docs/linux.md').read_text())
        make_file(docs/'Linux-README.txt', (ROOT/'docs/Linux-README.txt').read_text())
        record['sbom'] = digest(evidence/'sbom.json')
        make_file(evidence/'build.json', json.dumps(record, sort_keys=True)+'\n')
        size = sum((f.stat().st_size+1023)//1024 for f in root.rglob('*') if f.is_file())
        make_file(root/'DEBIAN/control', f"""Package: {NAME}
Version: {version}
Architecture: {arch}
Maintainer: Letter Assistant <xxtxtop@gmail.com>
Section: editors
Priority: optional
Installed-Size: {size}
Depends: {depends}
Description: Offline letter and document editor (isolated noncommercial test edition)
 本地公文与工作联系函编辑器，测试版数据与正式版隔离。
""")
        for f in root.rglob('*'):
            require(not f.is_symlink() and not (f.stat().st_mode & 0o6000), 'Unexpected privileged file')
        deb = out/f'{NAME}_{version}_{arch}.deb'
        subprocess.run(['dpkg-deb','--root-owner-group','-Zxz','-z3','--build',str(root),str(deb)],
                       env={**os.environ, 'SOURCE_DATE_EPOCH':epoch},check=True)
        make_file(out/'SHA256SUMS', f'{digest(deb)}  {deb.name}\n')
        print(json.dumps({**record,'package':digest(deb),'bytes':deb.stat().st_size}),flush=True)


if __name__ == '__main__':
    package(Path(sys.argv[1]).resolve(), *sys.argv[2:])
