"""Rebuild the RC from pinned public sources and verify the four approved files."""
import base64
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
HTML = 'LetterAssistant-1.6.12-rc.1-Offline.html'
NOTICE = 'LetterAssistant-1.6.12-rc.1-THIRD-PARTY-NOTICES.txt'
FILES = {
    HTML: (28383660, '48e0f3e0005b4b5201b54c7ffe2ff79657b9fc5c421b6c6f33a1d01c99bc20d2'),
    'LICENSE.txt': (3083, 'eeb22423b9dcc07d2cbf1d143e32bb7fa528b6442434afb0cb829c1027ac7479'),
    NOTICE: (15644, 'b8c7559f86ce39081db116cca8154418ff8e7f7d01b0b5f1dcd9e7cfd1086a9e'),
    'SHA256SUMS': (303, '40149054656781fbe12ddca7db35c144b07ee0d54ca6b73cccb7052582898b34'),
}


def require(cond, msg):
    if not cond:
        raise ValueError(msg)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def rebuild():
    # The unmodified build is intermediate only. The recorded operations remove
    # artwork/presets and isolate storage. Every replaced range is hash-bound.
    subprocess.run([sys.executable, '-E', '-s', '-B', 'build.py'], cwd=ROOT, check=True)
    raw = (ROOT / 'dist/LetterAssistant.html').read_bytes()
    spec = (HERE / 'changes.json').read_bytes()
    require(sha(spec) == '5225b16ab3bfce792a4c96ee71a6d140a01f380f502e173b5673361852cb87dd', 'recipe')
    plan = json.loads(spec)
    require(sha(raw) == plan['input'], 'public build changed')
    pos = 0
    out = bytearray()
    for start, end, old, replace in plan['changes']:
        require(pos <= start <= end <= len(raw) and sha(raw[start:end]) == old, 'unknown source range')
        out.extend(raw[pos:start])
        out.extend(replace.encode())
        pos = end
    out.extend(raw[pos:])
    return bytes(out)


def verify(directory):
    require(not directory.is_symlink() and {p.name for p in directory.iterdir()} == set(FILES), 'asset set')
    for name, (size, digest) in FILES.items():
        p = directory / name
        require(p.is_file() and not p.is_symlink() and p.stat().st_size == size
                and sha(p.read_bytes()) == digest, name)
    html = (directory / HTML).read_bytes()
    require(html == rebuild(), 'editor differs from rebuild')
    require((directory / 'LICENSE.txt').read_bytes() == (ROOT / 'LICENSE').read_bytes(), 'project license')
    notice = (directory / NOTICE).read_bytes()
    require(notice == (HERE / NOTICE).read_bytes() and FILES[HTML][1].encode() in notice, 'notices')
    sums = ''.join(f'{h}  {n}\n' for n, (_, h) in FILES.items() if n != 'SHA256SUMS')
    require((directory / 'SHA256SUMS').read_bytes() == sums.encode(), 'sums')
    terms = ['fonts/Font-notice.txt', 'fonts/Zhuque-OFL.txt', 'fonts/Noto-OFL.txt',
             *['src/vendor/' + n + '-LICENSE.txt' for n in ('sha256', 'harfbuzzjs', 'harfbuzz', 'fflate')]]
    for f in ['LICENSE', *terms]:
        b = (ROOT / f).read_bytes().strip()
        require(b.replace(b'--', b'- -') in html, 'embedded ' + f)
        if f != 'LICENSE':
            require(b in notice, 'notice ' + f)
    layout = (ROOT / 'src/layout-check.js').read_bytes()
    require(sha(layout) == '8a1d29b55842d3fe2852c21c9549360e89f2fb312952067cab503fbe89f38290'
            and html.count(layout) == 1, 'layout source')
    fonts = sorted(sha(base64.b64decode(s, validate=True)) for s in
                   re.findall(rb'data:font/ttf;base64,([A-Za-z0-9+/=]+)', html))
    require(fonts == sorted(sha((ROOT / 'fonts' / f).read_bytes())
                            for f in ('Song.ttf', 'LetterFang.ttf')), 'font set')
    require(not re.search(rb'''data:image/[^,\s"']+,[a-zA-Z0-9+/]{24}|<script[^>]+type="image/svg\+xml"''',
                          html, re.I), 'bundled artwork')
    for asset in ('src/logo.jpg', 'packaging/brand.png'):
        require(base64.b64encode((ROOT / asset).read_bytes()) not in html, 'brand image')
    for svg in json.loads((ROOT / 'src/assets/brand-vectors.json').read_bytes()).values():
        require(svg.encode() not in html, 'vector')
    for key in ('letter.notice.', 'letter.word.subset.', 'letter.peer.', 'letter.store.',
                'bfwy.', 'LetterAssistant.fonts.1', '/Users/', 'wxid_'):
        require(key.encode() not in html, 'unexpected ' + key)
    for key in ('la1612rc1.word.subset.1', 'la1612rc1.notice.version', 'la1612rc1.notice.fonts',
                "connect-src 'none';", '<title>工作联系函助手 · 1.6.12-rc.1 非商业离线测试</title>'):
        require(key.encode() in html, 'missing ' + key)
    print(json.dumps(dict(assets=FILES, rebuilt=True, fonts=fonts, embeddedNotices=8,
                          layout=sha(layout), hostWordVerified=False), indent=2))


if __name__ == '__main__':
    require(len(sys.argv) == 2, 'check.py ASSET_DIR')
    verify(Path(sys.argv[1]))
