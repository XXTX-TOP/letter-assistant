"""Build an offline editor or a host asset, using only files from this checkout."""
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE.parent


def packed(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c')


def read(path):
    return path.read_text(encoding='utf-8')


def data(directory, key):
    return json.loads(read(directory / (key + '.json')))


def locale_data(content=False, *, extra_messages=None):
    res = {k: data(HERE, k) for k in ('profiles', 'messages', 'catalog', 'variants', 'examples')}
    if content:
        tool = SRC.parent / 'tools' / 'locale_content.py'
        if not tool.is_file():
            raise SystemExit('Missing tools/locale_content.py for --content')
        # The content tool prints multilingual JSON. Never inherit a legacy console code page.
        raw = subprocess.check_output([sys.executable, '-I', '-X', 'utf8', '-B', str(tool),
                                       '--bundle', '--core', str(HERE)])
        merged = json.loads(raw.decode('utf-8'))
        for key in ('messages', 'catalog', 'variants'):
            res[key] = merged[key]
    for key, row in (extra_messages or {}).items():
        if (key in res['messages'] or not isinstance(row, list)
                or len(row) != len(res['profiles']['columns'])
                or not all(isinstance(label, str) and label.strip() for label in row)):
            raise ValueError('Invalid or duplicate host locale entry: ' + key)
        res['messages'][key] = row
    # Keep independent defaults even when an optional host drops an entire label.
    res['baseLabels'] = {key: row[0] for key, row in res['messages'].items()}
    return res


def runtime():
    return '\n'.join(read(HERE / (key + '.js')) for key in ('index', 'coverage', 'document', 'controls'))


def locales(content=False, *, extra_messages=None):
    res = locale_data(content, extra_messages=extra_messages)
    return 'const letterLocaleResources=' + packed(res) + ';\n' + runtime()


def engine():
    # Export only the two letter helpers needed by these business documents.
    # Do not include private defaults, font payloads, images or project records.
    shared = read(SRC / 'letter.js').splitlines()
    helpers = []
    for key in ('today', 'clean', 'symbols', 'esc'):
        matches = [line for line in shared if line.startswith('const ' + key + '=')]
        if len(matches) != 1 or not matches[0].endswith(';'):
            raise ValueError('Review upstream letter helper: ' + key)
        helpers.append(matches[0])
    tools = 'const letterTools=(()=>{\n' + '\n'.join(helpers) + '\nreturn {today,esc};})();'
    layout = read(SRC / 'layout.js').replace("'%%PRINT_RULES%%'", packed(data(SRC, 'print-rules')))
    faces = read(SRC / 'font-library.js').replace("JSON.parse('%%FACES%%')", packed(data(SRC, 'faces')))
    if '%%PRINT_RULES%%' in layout or '%%FACES%%' in faces:
        raise ValueError('Check template substitutions')
    return '\n'.join([tools, layout, faces, read(SRC / 'marks.js'),
                      read(SRC / 'project-docx.js'), read(SRC / 'docx.js')])


def standalone(example, content=False):
    html = read(HERE / 'editor.html')
    css = read(HERE / 'style.css')
    js = '\n'.join([engine(), locales(content), read(HERE / 'editor.js')])
    if re.search(r'</script', js, re.I) or re.search(r'</style', css, re.I):
        raise ValueError('Unexpected inline HTML delimiter')
    if example:
        html = html.replace('<body>', '<body data-example="mo">')
    return html.replace('/*__STYLE__*/', css).replace('/*__SCRIPTS__*/', js)


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('output', type=Path)
    cli.add_argument('--content', action='store_true', help='merge the optional local language catalogue')
    mode = cli.add_mutually_exclusive_group()
    mode.add_argument('--host', action='store_true', help='write the four JS modules without the app shell')
    mode.add_argument('--example', action='store_true', help='open with an editable Macao bilingual example')
    args = cli.parse_args()
    if args.output.suffix.lower() != ('.js' if args.host else '.html'):
        cli.error('Set the output extension to .js for --host or .html for the editor')
    args.output.write_text(locales(args.content) if args.host else standalone(args.example, args.content), encoding='utf-8')
