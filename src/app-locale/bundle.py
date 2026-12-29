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
    resources = modules.locales(True, extra_messages=labels).replace('%%VERSION%%', version)
    css = _read(here / 'style.css')
    # Keep the browser branches of the four UMD-style modules in embedded hosts.
    js = '\n'.join(["(function(module){'use strict';", resources, _read(here / 'chrome.js'),
                    _read(here / 'app.js'), '})();'])
    if re.search(r'</script', js, re.I) or re.search(r'</style', css, re.I):
        raise ValueError('Unexpected inline delimiter in editor locale resources')
    html = _before(html, '</head>', '<style id="laLocaleStyle">\n' + css + '</style>')
    html = _before(html, '<aside id="officeNews"', _read(here / 'actions.html'))
    # Bind only the static shell, before the editor can populate it with user data.
    setup = _read(here / 'settings.html') + '\n<script id="laAppLocale">\n' + js + '\n</script>'
    return _before(html, '<script type="text/plain" id="ledgerDigestSource">', setup)
