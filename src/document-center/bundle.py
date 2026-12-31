"""Single-file launch routes. Opening the empty shell must not start editing a draft."""
import json
from pathlib import Path


def embed(html: str, root: Path, native: bool, *, prepare_source=None) -> str:
    here = root / 'src' / 'document-center'

    def part(name):
        code = (here / name).read_text(encoding='utf-8').rstrip()
        if prepare_source is not None and name.endswith('.js'):
            # The centre must use the editor's existing storage namespace.
            code = prepare_source('document-center/' + name, code)
        if any(x in code.lower() for x in ('</style', '</script', '</template')):
            raise ValueError(f'Unsafe inline delimiter in {name}')
        return code

    if html.count('<body>') != 1 or html.count('</body>') != 1:
        raise ValueError('Expected one offline workspace')
    head, body = html.split('<body>', 1)
    contents, end = body.rsplit('</body>', 1)
    if not contents.startswith('<script id="laJournal">'):
        raise ValueError('Journal must precede both launch routes')
    journal, editor = contents.split('</script>', 1)
    profiles = json.loads((root / 'src' / 'locale' / 'profiles.json').read_text(encoding='utf-8'))
    languages = {key: [value['name'], value['ui']] for key, value in profiles['locales'].items()}
    # The pre-existing translation table is ordered as groups, then IDs.
    # tests/document-center/catalog.cjs verifies both order and each partition
    # against the live JS catalogue. Do not import the whole editor at startup.
    counts = [15, 1, 16, 24, 16, 11, 6, 2, 10, 23, 3, 7, 14]
    settings = json.dumps({'languages': languages, 'aliases': profiles['aliases'], 'counts': counts},
                          ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    base = ('chrome.css', 'style.css')
    styles = '\n'.join(part(name) for name in base)
    runtime = '\n'.join(part(name) for name in ('store.js', 'thumbnails.js', 'view.js', 'home.js'))
    host = part('strings.js') + '\n' + part('launch.js').replace('/*CENTER_LANGUAGES*/null', settings)
    if '</script' in host.lower():
        raise ValueError('Unexpected script delimiter')
    # Keep the existing font nodes inert until the first editor transition.
    # The Linux packer has verified two single-copy compressed members.
    # Native font URLs are tiny and must stay ready for early WKWebView loads.
    if not native and 'data-payload="FDF1"' in head:
        tags = [f'<script type="text/plain" data-payload="FDF1" id="officeFont{key}">'
                for key in ('Fang', 'Song')]
        if ('<style id="officeBaseFonts">' in head or head.count('data-payload="FDF1"') != 2 or
                any(head.count(tag) != 1 for tag in tags)):
            raise ValueError('Unexpected packed editor fonts')
        prefix, _, assets = head.partition(tags[0])
        fang, joined, song = assets.partition('</script>' + tags[1])
        second, closed, suffix = song.partition('</script>')
        if not joined or not closed or not fang or not second or '<' in fang or '<' in second:
            raise ValueError('Invalid packed font order')
        head = prefix + '<template id="laEditorFonts">' + tags[0] + fang + joined + second + closed + '</template>' + suffix
    elif not native:
        marker = '<style id="officeBaseFonts">'
        prefix, start, tail = head.partition(marker)
        block, stop, suffix = tail.partition('</style>')
        if not start or not stop or block.count('data:font/ttf;base64,') != 2:
            raise ValueError('Unexpected offline editor fonts')
        head = prefix + '<template id="laEditorFonts">' + start + block + stop + '</template>' + suffix
    # Import each inert tree exactly once, without eval, serialized markup,
    # iframe navigation, a file server, user-generated HTML or remote scripts.
    return (head.replace('</head>', '<style id="laCenterStyle">\n' + styles + '\n</style>\n</head>') +
            '<body>' + journal + '</script>\n' +
            '<div id="documentRoot" hidden></div>\n' +
            '<template id="laCenterView"><script>\n' + runtime + '\n</script></template>\n' +
            '<template id="laEditorView">' + editor + '<script>\n' + part('session.js') +
            '\n</script></template>\n<script id="laEntryPoint">\n' + host + '\n</script>\n</body>' + end)
