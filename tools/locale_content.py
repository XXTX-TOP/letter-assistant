"""Audit interface copy offline. Never change documents or the host's locale sources."""
import argparse
from collections import defaultdict
from html.parser import HTMLParser
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
def product_author():
    """Use the checked-in attribution without adding a personal fixture."""
    name = json.loads((ROOT / '.codex-plugin/plugin.json').read_text(encoding='utf-8'))['author']['name']
    if not isinstance(name, str) or not name.strip():
        raise ValueError('Missing product attribution')
    return name


CONTENT = ROOT / 'src/locale/content'
TAGS = {'zh-Hans-CN': 0, 'zh-Hant-HK': 1, 'zh-Hant-MO': 1, 'zh-Hant-TW': 2,
        'en-GB': 3, 'en-US': 3, 'en-SG': 3, 'pt-MO': 4}
VARIANTS = ('zh-Hant-MO', 'en-US', 'en-SG')
TOKEN = re.compile(r'\.模板\.json|\.docx|\.dotx|\{\{[^{}]+\}\}|%%\w+%%|\$?\{[\w.]+\}|\$\\[rn]|YYYY-MM-DD|[0-9]+')
HAN = re.compile(r'[\u3400-\u9fff]')
QUOTED = re.compile(r'''(["'\x60])((?:\\.|(?!\1)[^\\\n])*)\1''')
MSG = {'msg.templateCount': ('src/project-editor.js', ('显示 ', ' 种，共 ', ' 种。切换文种会保留各自草稿。')),
       'msg.textStats': ('src/workspace.js', (' 字 · ', ' 段')),
       'msg.oneLine': ('src/letter.js', ('该字段应为单行 ',))}


def unique(pairs):
    result = {}
    for k, v in pairs:
        if k in result:
            raise ValueError('Duplicate key ' + k)
        result[k] = v
    return result


def load(path):
    return json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=unique)


MONTHS = {'header.april', 'header.august', 'header.november', 'header.grey', 'header.standard', 'header.high'}


def tokens(key, label):
    parts = TOKEN.findall(label)
    return sorted(t for t in parts if key not in MONTHS or not t.isdigit())


def check(data, overrides):
    for tag, entries in overrides.items():
        if tag not in VARIANTS or not entries.keys() <= data.keys():
            raise ValueError('Unknown variant or key in ' + tag)
    for key, row in data.items():
        if not re.fullmatch(r'[a-zA-Z]\w*\.[a-zA-Z]\w*', key) or not isinstance(row, list) or len(row) != 5:
            raise ValueError('Invalid key or missing language column ' + key)
        for label in row + [o[key] for o in overrides.values() if key in o]:
            if not isinstance(label, str) or not label.strip() or label != label.strip() or '\ufffd' in label or '</' in label:
                raise ValueError('Invalid label ' + key)
            if tokens(key, row[0]) != tokens(key, label):
                raise ValueError('Placeholder mismatch ' + key)
            if row[0].count('\n') != label.count('\n'):
                raise ValueError('Line breaks ' + key)
            if key.startswith('install.') and row[0].count('$\\r$\\n') != label.count('$\\r$\\n'):
                raise ValueError('NSIS breaks ' + key)


def resolve(data, overrides, tag, key, fallback):
    if key not in data:
        return fallback
    row = data[key]
    return overrides.get(tag, {}).get(key) or row[TAGS.get(tag, 0)] or row[0]


def bundle(data, overrides, core=None):
    # Host translations take precedence. Output goes to stdout only.
    result = {'messages': {}, 'catalog': {}, 'variants': {}, 'review': []}
    if core:
        profile = load(core / 'profiles.json')
        if profile['columns'] != ['cn', 'hk', 'tw', 'en', 'pt']:
            raise ValueError('Review locale column order before merging')
        for name in ('messages', 'catalog', 'variants'):
            result[name] = load(core / (name + '.json'))
    for k, row in data.items():
        is_name = k.startswith(('template.', 'category.'))
        name, key = ('catalog', row[0]) if is_name else ('messages', k)
        prev = result[name].setdefault(key, row)
        if prev[0] != row[0]:
            raise ValueError('Key conflict ' + k)
        if prev != row:
            result['review'].append(k)
        for tag, entries in overrides.items():
            group = result['variants'].setdefault(tag, {'messages': {}, 'catalog': {}})[name]
            if k in entries and group.setdefault(key, entries[k]) != entries[k]:
                result['review'].append(tag + '/' + k)
    return result


class Markup(HTMLParser):
    def __init__(self, record):
        super().__init__()
        self.record = record
        self.ignore = False

    def handle_starttag(self, tag, attrs):
        if tag in ('style', 'script'):
            self.ignore = True
        for k, val in attrs:
            if val and k in ('aria-label', 'title', 'placeholder', 'alt'):
                self.record(self.getpos()[0], val, k)

    def handle_endtag(self, tag):
        if tag in ('style', 'script'):
            self.ignore = False

    def handle_data(self, txt):
        if not self.ignore:
            self.record(self.getpos()[0], txt, 'text')


def inventory(data):
    by_text = defaultdict(list)
    for k, row in data.items():
        by_text[row[0]].append(k)
    covered, rows = set(), []
    for folder in ('src', 'office', 'packaging', 'windows-native'):
        for path in sorted((ROOT / folder).rglob('*')):
            if path.suffix not in ('.js', '.cjs', '.html', '.swift', '.cpp', '.hpp', '.nsi', '.json', '.py', '.rc', '.ps1', '.mjs'):
                continue
            rel = path.relative_to(ROOT)
            if set(rel.parts) & {'vendor', 'locale', 'node_modules', '.git'}:
                continue
            source = path.read_text(encoding='utf-8-sig')
            def record(line, text, kind):
                text = text.strip()
                if not HAN.search(text):
                    return
                keys = by_text.get(text, [])
                covered.update(keys)
                rows.append([str(rel), line, kind, ','.join(keys), text])
            if path.suffix == '.html':
                Markup(record).feed(source)
                if rel.as_posix() == 'packaging/installer-welcome.html':
                    for match in re.finditer('<p>(.*?)</p>', source, re.S):
                        if '<b>' in match[1]:
                            record(source.count('\n', 0, match.start())+1, re.sub('</?b>', '', match[1]), 'paragraph')
            else:
                for i, line in enumerate(source.splitlines(), 1):
                    if line.lstrip().startswith(('//', '/*', '* ', '# ', '; ')):
                        continue
                    for m in QUOTED.finditer(line):
                        txt = m[2]
                        dynamic = '$'+'{' in txt or '\\(' in txt or line[m.end():].lstrip().startswith('+')
                        kind = 'variable-review' if dynamic else 'literal'
                        if path.suffix == '.nsi':
                            kind = 'nsis'
                        elif '<' in txt and '>' in txt:
                            kind = 'markup-review'
                        record(i, txt, kind)
            for k, (f, chunks) in MSG.items():
                if f == str(rel) and all(x in source for x in chunks):
                    covered.add(k)
            for k, row in data.items():
                if k not in covered and row[0] in source:
                    covered.add(k)
    # Dynamic text is matched against the source form, never a user's value.
    for r in rows:
        if r[0]=='src/header.html' and re.fullmatch(r'反馈邮箱：[^ ]+@[^ ]+',r[4]):
            r[3]='panel.feedback'
        if r[0]=='src/word-panel.html' and r[4]=='已改 0':
            r[3]='panel.changes'
        if r[3]: covered.update(r[3].split(','))
    for k,row in data.items():
        if k.startswith('guide.') and '{email}' in row[0]:
            if row[0] in re.sub(r'[a-zA-Z0-9_.+-]+@[a-zA-Z0-9.-]+[a-zA-Z0-9]', '{email}', (ROOT/'src/handbook.json').read_text()):
                covered.add(k)
    return rows, sorted(data.keys() - covered)


def content():
    data = load(CONTENT / 'messages.json')
    extra = load(CONTENT / 'supplement.json')
    if data.keys() & extra.keys():
        raise ValueError('Repeated content key')
    data.update(extra)
    return data


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--inventory', action='store_true')
    parser.add_argument('--core', type=Path, help='read-only shared locale directory')
    parser.add_argument('--bundle', action='store_true')
    opts = parser.parse_args()
    data = content()
    variants = {tag: load(CONTENT / (tag + '.json')) for tag in VARIANTS}
    check(data, variants)
    if opts.inventory:
        rows, missing = inventory(data)
        obj = dict(columns=['path','line','type','possibleKeys','source'], entries=rows, untraced=missing)
    elif opts.bundle:
        obj = bundle(data, variants, opts.core)
    else:
        obj = dict(keys=len(data), localeCount=len(TAGS), variantCounts={k:len(v) for k,v in variants.items()})
    print(json.dumps(obj, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
