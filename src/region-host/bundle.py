"""Embed only the offline region models and the desktop form, after the locale layer."""

from pathlib import Path

_MODELS = (
    'src/hk-correspondence/index.js',
    'src/regions/zh-TW/index.js',
    'src/regions/zh-TW/ui.js',
    'src/regions/en-GB/letters.js',
    'src/regions/en-SG/index.js',
    'src/regions/en-US/index.js',
)


def script(root: Path) -> str:
    def read(path):
        return (root / path).read_text(encoding='utf-8').rstrip()

    # The Macao model and its writer share one private object. The standalone
    # editor scripts (including the optional online stationery host) stay out.
    source = '\n'.join((
        "(function(module) {\n'use strict';",
        read('src/region-host/labels.js'),
        "function createRegionalEditor(button) {",
        *(read(path) for path in _MODELS),
        "const regionalMO = (() => { const globalThis = Object.create(null);",
        read('regions/mo/macau.js'),
        read('regions/mo/word.js'),
        "return globalThis.LetterMacau; })();",
        *(read('src/region-host/' + path) for path in
          ('catalog.js', 'preview.js', 'host.js')),
        # Use the same private writers and models as the regional editor.
        # Nothing here should resolve a font or construct an example on load.
        *(read('src/batch/reg-' + group + '.js') for group in
          ('general', 'hk', 'mo', 'tw', 'gb', 'sg', 'us')),
        "return mountRegionalEditor(button);\n}",
        read('src/region-host/launcher.js'),
        "})();",
    ))
    if '</script' in source.lower():
        raise ValueError('Unexpected closing script tag in region desktop')
    return source


def embed(html: str, root: Path, native: bool) -> str:
    if 'id="laRegionShell"' in html or '</body>' not in html:
        raise ValueError('Expected one complete editor without a regional host')
    style = '\n'.join((root / 'src' / css).read_text(encoding='utf-8')
                      for css in ('regions/zh-TW/style.css', 'region-host/panel.css'))
    if '</style' in style.lower():
        raise ValueError('Unexpected closing style tag in region desktop')
    shell = (root / 'src/region-host/shell.html').read_text(encoding='utf-8')
    if '<script' in shell.lower() or '</template' in shell.lower():
        raise ValueError('Expected static regional shell markup')
    head, end = html.rsplit('</body>', 1)
    return (head + '<template id="laRegionShell"><style>' + style +
            '</style>' + shell + '</template>\n<script>\n' + script(root) + '\n</script>\n</body>' + end)
