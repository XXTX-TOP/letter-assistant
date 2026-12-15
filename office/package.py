"""Package only the two collector task panes, rules and deployment instructions."""
import argparse
import json
import re
from pathlib import Path
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
OFFICE = ROOT / 'office'
VERSION = json.loads((ROOT / '.codex-plugin/plugin.json').read_text(encoding='utf-8'))['version']
DEFAULT = 'https://localhost:39331/word'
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


def manifest(origin):
    src = (OFFICE / 'word/manifest.xml').read_text(encoding='utf-8')
    require(re.fullmatch(r'\d+\.\d+\.\d+', VERSION), '版本号不正确')
    data = src.replace('%%VERSION%%', VERSION).replace('%%ORIGIN%%', endpoint(origin)).encode('utf-8')
    xml = ET.fromstring(data)
    require(xml.findtext('{*}Permissions') == 'ReadWriteDocument' and
            xml.find('.//{*}Host').get('Name') == 'Document' and
            xml.find('.//{*}SourceLocation').get('DefaultValue') == endpoint(origin) + '/taskpane.html',
            '请检查 Word 清单权限与任务窗格地址')
    return data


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
    for host in ('word', 'wps'):
        for name in COMMON + (('main.js', 'ribbon.xml') if host == 'wps' else ()):
            path = OFFICE / host / name
            require(path.resolve() == path and path.is_file(), '请核对加载项文件')
            data[host + '/' + name] = path.read_bytes()
        html = data[host + '/taskpane.html'].decode('utf-8')
        scripts = re.findall(r'<script (?:defer )?src="([^"]+)">', html)
        allowed = ['rules.js', 'collector.js', 'taskpane.js']
        if host == 'word':
            allowed.insert(0, 'https://appsforoffice.microsoft.com/lib/1/hosted/office.js')
        require(scripts == allowed, '请检查任务窗格脚本列表')
    require(ET.fromstring(data['wps/ribbon.xml']).tag.endswith('customUI'), 'WPS 菜单无效')
    return data


def verify(path, origin):
    data = contents(origin)
    with ZipFile(path) as z:
        require(z.namelist() == sorted(data), '加载项发行清单不匹配')
        for name, expected in data.items():
            require(z.getinfo(name).file_size == len(expected) and z.read(name) == expected, '加载项文件不匹配 ' + name)
    print(f'Layout Lab {VERSION} verified {len(data)} files. Word root {endpoint(origin)}')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--origin', default=DEFAULT, help='Word 任务窗格实际部署的 HTTPS 目录')
    parser.add_argument('--verify', action='store_true')
    args = parser.parse_args()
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
