"""Attach the local language controls to the built offline editor, without changing its modules."""
import importlib.util
import json
import re
from pathlib import Path


def _read(file):
    return file.read_text(encoding='utf-8')


def _before(html, anchor, content):
    if html.count(anchor) != 1:
        raise ValueError('Review editor locale insertion point: ' + anchor)
    return html.replace(anchor, content + '\n' + anchor, 1)


def _tables(data, packed):
    """Keep unused translations in inert, offline JSON, outside the startup JS heap."""
    chrome = set('app menu field editor layout format library file project header panel hint settings surface'.split())
    # Exact strings used when the blank editor opens. Namespace partitions
    # pulled in all 217 menu, regional and status messages for only 18 reads.
    common = set(('app.title menu.open menu.back menu.importWord menu.save menu.saveWord '
                  'menu.export menu.settings menu.close library.common file.blank '
                  'surface.learnButton surface.scope surface.notices surface.engineering '
                  'surface.incident surface.handover surface.group').split())
    partitions = {name: {} for name in ('common', 'other', 'journal')}
    partitions['catalog'] = data['catalog']
    sources = {}
    for key, row in data['messages'].items():
        namespace = key.partition('.')[0]
        # The five extra template names are the fallback for catalogue misses.
        # Keep that lookup in the small startup table, even for an unknown ID.
        group = 'journal' if namespace == 'journal' else 'common' if key in common or namespace == 'template' else 'other'
        partitions[group][key] = row
        if namespace in chrome and '{' not in row[0]:
            sources.setdefault(row[0], key)
    small = {name: data[name] for name in ('profiles', 'examples')}
    small['restored'] = {k: data['messages'][k] for k in ('menu.export', 'file.blank')}
    small['common'] = sorted(common)
    small['identityCatalog'] = all(row[0] == name for name, row in data['catalog'].items()) and not (
        data['variants'].get(data['profiles']['default'], {}).get('catalog'))
    small['special'] = list(data['variants'])
    tables = {'chrome': list(sources), 'chrome-ids': list(sources.values())}
    for group, rows in partitions.items():
        tables[group + '-keys'] = list(rows)
        for index, column in enumerate(data['profiles']['columns']):
            tables[group + '-' + column] = [row[index] for row in rows.values()]
    for language, overrides in data['variants'].items():
        tables['variants-' + language] = overrides
    blocks = []
    for key, value in tables.items():
        if not re.fullmatch('[a-zA-Z0-9-]+', key):
            raise ValueError('Unsafe locale table identifier')
        blocks.append('<script type="application/json" id="laI18n-' + key + '">' +
                      packed(value) + '</script>')
    return '\n'.join(blocks), small


def embed(html: str, root: Path, native: bool) -> str:
    """The browser and native builds share UI vocabulary and catalogue IDs."""
    source = root / 'src'
    here = source / 'app-locale'
    spec = importlib.util.spec_from_file_location('editor_languages', source / 'locale' / 'bundle.py')
    modules = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modules)
    labels = json.loads(_read(here / 'labels.json'))
    journal = json.loads(_read(here / 'journal.json'))
    originals = set()
    for key, row in journal.items():
        if not key.startswith('journal.') or key in labels or not row or row[0] in originals:
            raise ValueError('Invalid or ambiguous journal label: ' + key)
        originals.add(row[0])
        labels[key] = row
    version = json.loads(_read(root / '.codex-plugin/plugin.json'))['version']
    if not re.fullmatch(r'[0-9a-zA-Z.+-]+', version):
        raise ValueError('Invalid version in language resources')
    data = modules.locale_data(True, extra_messages=labels)
    blocks, small = _tables(data, modules.packed)
    blocks = blocks.replace('%%VERSION%%', version)
    resources = _read(here / 'tables.js').replace('/*__DATA__*/', modules.packed(small))
    resources = (resources + '\n' + modules.runtime()).replace('%%VERSION%%', version)
    css = _read(here / 'style.css')
    # Keep the browser branches of the four UMD-style modules in embedded hosts.
    js = '\n'.join(["(function(module){'use strict';", resources, _read(here / 'chrome.js'),
                    _read(here / 'app.js'), '})();'])
    if re.search(r'</script', js, re.I) or re.search(r'</style', css, re.I):
        raise ValueError('Unexpected inline delimiter in editor locale resources')
    html = _before(html, '</head>', '<style id="laLocaleStyle">\n' + css + '</style>')
    html = _before(html, '<aside id="officeNews"', _read(here / 'actions.html'))
    # Bind only the static shell, before the editor can populate it with user data.
    setup = _read(here / 'settings.html') + '\n' + blocks + '\n<script id="laAppLocale">\n' + js + '\n</script>'
    return _before(html, '<script type="text/plain" id="ledgerDigestSource">', setup)
