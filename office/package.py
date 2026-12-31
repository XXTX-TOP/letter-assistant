"""Reproducible desktop add-ins and the public Word ribbon's static files."""
if __package__:
    from . import engine, ribbon
else:
    import engine, ribbon
import argparse
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
if not __package__:
    sys.path.insert(0, str(ROOT))
OFFICE = ROOT / 'office'
VERSION = json.loads((ROOT / '.codex-plugin/plugin.json').read_text(encoding='utf-8'))['version']
DEFAULT = 'https://xxtx-top.github.io/letter-assistant/word'
COMMON = ('taskpane.html', 'taskpane.js', 'taskpane.css', 'collector.js', 'README.md')


def require(ok, message):
    if not ok:
        raise ValueError(message)


def endpoint(raw):
    require(raw and re.fullmatch(r'https://[a-zA-Z0-9.-]+(?::[0-9]{1,5})?(?:/[a-zA-Z0-9._~-]+)*/?', raw),
            '请使用 HTTPS 目录，地址中不能含账号、查询参数或片段')
    url = urlsplit(raw)
    require(url.hostname and len(raw) < 1000 and url.port != 0 and
            all(re.fullmatch(r'(?!-)[A-Za-z0-9-]{1,63}(?<!-)', s) for s in url.hostname.split('.')) and
            all(s not in {'.', '..'} for s in url.path.split('/')), 'HTTPS 目录无效')
    return raw.rstrip('/')


def base_manifest(origin):
    src = (OFFICE / 'word/manifest.xml').read_text(encoding='utf-8')
    require(re.fullmatch(r'\d+\.\d+\.\d+', VERSION), '版本号不正确')
    src = src.replace('%%GROUPS%%', ribbon.XML).replace('%%RESOURCES%%', ribbon.RESOURCES)
    data = src.replace('%%VERSION%%', VERSION).replace('%%ORIGIN%%', endpoint(origin)).encode('utf-8')
    xml = ET.fromstring(data)
    require(xml.findtext('{*}Permissions') == 'ReadWriteDocument' and
            xml.find('.//{*}Host').get('Name') == 'Document' and
            xml.find('.//{*}SourceLocation').get('DefaultValue') == endpoint(origin) + '/taskpane.html',
            '请检查 Word 清单权限与任务窗格地址')
    tab = xml.find('.//{*}CustomTab')
    require(tab is not None and len(tab.findall('{*}Group')) == len(ribbon.GROUPS) and
            len(tab.findall('.//{*}Control')) == len(ribbon.ICONS) and
            {n.text for n in tab.findall('.//{*}FunctionName')} == set(ribbon.COMMANDS), 'Word 功能区不完整')
    ids = [e.get('id') for e in xml.iter() if e.get('id')]
    require(len(ids) == len(set(ids)) and all(len(key) <= 32 for key in ids) and all(e.get('resid') in ids for e in xml.iter() if e.get('resid')),
            'Word 按钮和资源没有一一对应')
    return data


def manifest(origin):
    from tools import locale_manifest
    return locale_manifest.localize(base_manifest(origin), ROOT / 'src/locale')


def word_labels(html):
    """Include only the pane copy and the catalogue. No examples or review notes."""
    from tools import locale_content as lc
    root = ROOT / 'src/locale'
    sources = [root / 'index.js', root / 'controls.js', OFFICE / 'word/labels.js']
    for path in sources:
        require(path.resolve() == path and path.is_file(), '请检查加载项语言组件')
    data = lc.bundle(lc.content(), {t: lc.load(lc.CONTENT / (t + '.json')) for t in lc.VARIANTS}, root)
    keys = set(re.findall(r'data-la-(?:text|placeholder|label)="([A-Za-z0-9.]+)"', html))
    keys.update(('office.templates', 'status.noResults'))
    require(keys <= set(data['messages']), '请核对任务窗格语言键')
    def keep(values):
        return {k: v for k, v in values.items() if k in keys}

    resources = {'profiles': lc.load(root / 'profiles.json'), 'catalog': data['catalog'],
                 'messages': keep(data['messages']), 'variants': {}}
    for tag, group in data['variants'].items():
        resources['variants'][tag] = {'messages': keep(group.get('messages', {})),
                                      'catalog': group.get('catalog', {})}
    payload = json.dumps(resources, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c')
    # Isolate host-specific scripts from CommonJS globals exposed by some WebViews.
    return ('(function(module){\n"use strict";\nconst letterLocaleResources=' + payload + ';\n' +
            '\n'.join(path.read_text(encoding='utf-8') for path in sources) + '\n})();\n').encode()


def offline_checker(rules):
    """One self-contained file. Never include Office.js or the document writer."""
    from base64 import b64encode
    from hashlib import sha256
    def read(path):
        f = ROOT / 'src' / path
        require(f.resolve() == f and f.is_file(), '请检查离线校验资源')
        return f.read_text(encoding='utf-8')
    archive, end, _ = read('word-archive.js').partition(' async function open(file,')
    writer = read('docx.js')
    crc = re.search(r'let documentCrcTable;\s*function documentCRC\(.*?\n\}', writer, re.S)
    require(end and crc and 'function inventory(' in archive, '请检查共享的归档读取器和校验组件')
    parts = ["(function(module){'use strict';", read('vendor/inflate.js'), crc.group(),
             read('layout.js').replace("'%%PRINT_RULES%%'", json.dumps(rules, ensure_ascii=False)),
             archive + ' return {inventory};\n})();']
    parts.extend(read('word-' + part + '.js') for part in ('sections', 'provenance', 'difference', 'audit', 'audit-view'))
    parts.append("wordAuditView(document.getElementById('review'));})(undefined);")
    script = '\n'.join(parts)
    require('</script' not in script.lower(), '请检查离线核对脚本')
    page = (OFFICE / 'offline.html').read_text(encoding='utf-8')
    digest = b64encode(sha256(script.encode()).digest()).decode()
    return page.replace('%%VERSION%%', VERSION).replace('%%CSS%%', read('word-audit.css')).replace(
        '%%SHA%%', digest).replace('%%SCRIPT%%', script).encode()


def contents(origin):
    rules = json.loads((ROOT / 'src/print-rules.json').read_text(encoding='utf-8'))
    require(rules['schema'] == 'letter-print/1' and rules['unit'] == 'twip', '排版规则不匹配')
    rule_data = ('globalThis.letterPrintRules=' + json.dumps(rules, ensure_ascii=False, separators=(',', ':')) + ';\n').encode()
    checker = OFFICE / 'font-check.js'
    require(checker.resolve() == checker and checker.is_file(), '请检查字体核对组件')
    rule_data += checker.read_bytes()
    data = {'LICENSE.txt': (ROOT / 'LICENSE').read_bytes(),
            'README.md': (OFFICE / 'README.md').read_bytes(),
            'word/manifest.xml': manifest(origin),
            'word/rules.js': rule_data, 'wps/rules.js': rule_data,
            'print-rules.json': (ROOT / 'src/print-rules.json').read_bytes()}
    data['Word-Check.html'] = offline_checker(rules)
    data['word/engine.js'] = engine.build()
    data['word/fflate-LICENSE.txt'] = (ROOT / 'src/vendor/fflate-LICENSE.txt').read_bytes()
    data['word/LICENSE.txt'] = data['LICENSE.txt']
    from hashlib import sha256
    data['word/rules.js'] += ('\nglobalThis.letterVersion="' + VERSION + '";\n').encode()
    data['word/rules.js'] += ('globalThis.letterBuild="' + sha256(data['word/engine.js']).hexdigest()[:12] + '";\n').encode()
    data['word/rules.js'] += ('globalThis.letterRibbon=' + json.dumps(ribbon.COMMANDS, ensure_ascii=False, separators=(',', ':')) + ';\n').encode()
    icons = {f'icons/{k}{n}.png' for k in ribbon.ICONS for n in ribbon.SIZES} | {'icons/app32.png', 'icons/app64.png'}
    word = ('commands.html', 'commands.js', 'editing.js', 'inspect.js', 'Fluent-LICENSE.txt', *sorted(icons))
    for host in ('word', 'wps'):
        for name in COMMON + (('main.js', 'ribbon.xml') if host == 'wps' else word):
            path = OFFICE / host / name
            require(path.resolve() == path and path.is_file(), '请核对加载项文件')
            data[host + '/' + name] = path.read_bytes()
        html = data[host + '/taskpane.html'].decode('utf-8')
        scripts = re.findall(r'<script (?:defer )?src="([^"]+)">', html)
        allowed = ['rules.js', 'collector.js', 'taskpane.js']
        if host == 'word':
            data['word/labels.js'] = word_labels(html)
            for shared in ('issue.css', 'word-audit.css'):
                data['word/taskpane.css'] += b'\n' + (ROOT / 'src' / shared).read_bytes()
            allowed.insert(0, 'https://appsforoffice.microsoft.com/lib/1/hosted/office.js')
            allowed[-1:-1] = ['inspect.js', 'labels.js', 'editing.js', 'commands.js']
            require(re.findall(r'<script (?:defer )?src="([^"]+)">', data['word/commands.html'].decode()) ==
                    [allowed[0], 'commands.js'], '请检查功能区命令脚本')
            digest = sha256()
            for name in sorted(data):
                if name.startswith('word/') and name.endswith(('.css', '.js', '.html')):
                    digest.update(sha256(data[name]).digest())
            stamp = digest.hexdigest()[:16]
            data['word/rules.js'] += ('globalThis.letterRevision="' + stamp + '";\n').encode()
            data['word/version.json'] = json.dumps({'version': VERSION, 'revision': stamp}).encode()
            for page in ('taskpane.html', 'commands.html'):
                path = 'word/' + page
                def revision(m):
                    asset = data['word/' + m.group(2)]
                    return m.group(1) + '?v=' + sha256(asset).hexdigest()[:12] + '"'
                data[path] = re.sub(r'((?:src|href)="([a-z-]+\.(?:css|js)))"', revision, data[path].decode()).encode()
        require(scripts == allowed, '请检查任务窗格脚本列表')
    for e in ET.fromstring(data['word/manifest.xml']).iter():
        url = e.get('DefaultValue', '')
        if url.startswith(endpoint(origin) + '/'):
            name = url[len(endpoint(origin)) + 1:].split('?')[0]
            require('word/' + name in data, '找不到 Word 资源 ' + name)
    require(ET.fromstring(data['wps/ribbon.xml']).tag.endswith('customUI'), 'WPS 菜单无效')
    return data


def verify(path, origin):
    data = contents(origin)
    with ZipFile(path) as z:
        require(z.namelist() == sorted(data), '加载项发行清单不匹配')
        for name, expected in data.items():
            require(z.getinfo(name).file_size == len(expected) and z.read(name) == expected, '加载项文件不匹配 ' + name)
    print(f'Layout Lab {VERSION} verified {len(data)} files. Word root {endpoint(origin)}')


def site(target, data):
    # Deploy only explicit Word assets. Reject reused directories to prevent
    # a stale package, private fixture or a symlink from joining the website.
    target.mkdir(parents=True, exist_ok=True)
    require(not target.is_symlink() and not any(target.iterdir()), '网站发布目录必须是空目录')
    for name, body in data.items():
        if name.startswith('word/') and not name.endswith('.md'):
            file = target / name
            file.parent.mkdir(exist_ok=True, parents=True)
            file.write_bytes(body)
    (target / '.nojekyll').write_bytes(b'')
    print('Word site', VERSION, 'prepared in', target)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--origin', default=DEFAULT, help='Word 任务窗格实际部署的 HTTPS 目录')
    parser.add_argument('--verify', action='store_true')
    parser.add_argument('--site', type=Path)
    parser.add_argument('--word-manifest', type=Path)
    args = parser.parse_args()
    if args.word_manifest:
        args.word_manifest.write_bytes(manifest(args.origin))
        return
    if args.site:
        site(args.site, contents(args.origin))
        return
    directory = ROOT / 'dist'
    target = directory / f'LetterAssistant-{VERSION}-LayoutLab.zip'
    if not args.verify:
        data = contents(args.origin)
        directory.mkdir(exist_ok=True)
        require(not target.is_symlink() and directory.resolve() == directory, '发行目录无效')
        with ZipFile(target, 'w') as z:
            for name in sorted(data):
                entry = ZipInfo(name, (2020, 1, 1, 0, 0, 0))
                entry.external_attr = 0o100644 << 16
                entry.create_system = 3
                z.writestr(entry, data[name], ZIP_DEFLATED)
    verify(target, args.origin)


if __name__ == '__main__':
    main()
