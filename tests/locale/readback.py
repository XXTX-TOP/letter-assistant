"""Verify only the synthetic editor.cjs fixture, not arbitrary user documents."""
import argparse
import json
import re
import zipfile
from copy import deepcopy
from pathlib import Path
from xml.etree import ElementTree as ET

try:
    import fitz
except ImportError as exc:
    raise SystemExit('Missing test dependency: PyMuPDF (fitz). No PDF was verified.') from exc


W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'


def require(ok, code):
    if not ok:
        raise ValueError(code)


def negative(test, code):
    try:
        test()
    except ValueError as error:
        if str(error) == code:
            return
        raise
    raise ValueError('missed negative: ' + code)


def expected(draft):
    require(draft['format'] == 'business-locales/v1' and draft['kind'] == '函', 'format')
    require(draft['document'] == 'zh-Hant-MO' and draft['secondary'] == 'pt-MO', 'locale')
    require(draft['date'] == '2026-12-28' and draft['pageBreak'] and draft['number'] == 'EX–A7', 'fixture')
    a, b = draft['first'], draft['second']
    return [
        [a['title'], '編號：EX–A7', a['to'] + '：', *a['body'].split('\n'), a['closing'], a['sender'], '2026年12月28日'],
        [b['title'], 'Referência: EX–A7', b['to'], *b['body'].split('\n'), b['closing'], b['sender'], '28 de dezembro de 2026']
    ]


def verify_word(doc, pages):
    body = doc.find(W + 'body')
    size = body.find(W + 'sectPr/' + W + 'pgSz')
    require((size.get(W + 'w'), size.get(W + 'h')) == ('11906', '16838'), 'word.paper')
    margins = body.find(W + 'sectPr/' + W + 'pgMar')
    require(all(margins.get(W + k) == '1417' for k in ('left', 'right', 'bottom', 'top')), 'word.margin')
    paragraphs = body.findall(W + 'p')
    require(len(paragraphs) == sum(map(len, pages)) == 16, 'word.count')
    names = set()
    for i, (para, content) in enumerate(zip(paragraphs, pages[0] + pages[1])):
        require(''.join(t.text or '' for t in para.iter(W + 't')) == content, 'word.content')
        ppr = para.find(W + 'pPr')
        require((ppr.find(W + 'pageBreakBefore') is not None) == (i == 8), 'word.break')
        k = i % 8
        if k in (0, 4, 5, 6):
            require(ppr.find(W + 'keepNext') is not None, 'word.keep')
        require((ppr.find(W + 'pStyle') is not None) == (k == 0), 'word.title')
        if k in (3, 4):
            indent = ppr.find(W + 'ind').get(W + 'firstLine')
            require(indent == ('560' if i < 8 else '0'), 'word.indent')
            require(ppr.find(W + 'spacing').get(W + 'line') == ('480' if i < 8 else '360'), 'word.line')
        runs = para.findall(W + 'r')
        require(len(runs) > 0, 'word.runs')
        for parent in [ppr, *runs]:
            prop = parent.find(W + 'rPr')
            require(prop is not None and prop.find(W + 'lang') is not None, 'word.language')
            lang = prop.find(W + 'lang')
            require(lang.get(W + 'val') == 'pt-MO' and lang.get(W + 'eastAsia') == 'zh-MO', 'word.language')
            font = prop.find(W + 'rFonts')
            require(font is not None, 'word.font')
            names.add((font.get(W + 'ascii'), font.get(W + 'eastAsia')))
            require(font.get(W + 'hint') == ('eastAsia' if i < 8 else 'default'), 'word.hint')
    require(len(names) == 1 and next(iter(names)) in {
        ('Times New Roman', 'PingFang HK'), ('Times New Roman', 'MingLiU_HKSCS'),
        ('Liberation Serif', 'Noto Sans CJK HK')}, 'word.font')
    return {'paragraphs': len(paragraphs), 'requestedFonts': list(next(iter(names))), 'pageBreakBefore': [9]}


def docx(path, pages):
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        require(archive.testzip() is None and len(set(names)) == len(names), 'word.zip')
        require(not any(k.startswith(('word/media/', 'word/fonts/')) for k in names), 'word.assets')
        require('PAGE' in archive.read('word/footer1.xml').decode('utf-8'), 'word.pageField')
        for name in names:
            if name.endswith('.rels'):
                require(b'TargetMode="External"' not in archive.read(name), 'word.external')
        doc = ET.fromstring(archive.read('word/document.xml'))
    stats = verify_word(doc, pages)
    wrong = deepcopy(doc)
    next(wrong.iter(W + 't')).text += '改'
    negative(lambda: verify_word(wrong, pages), 'word.content')
    wrong = deepcopy(doc)
    next(wrong.iter(W + 'lang')).set(W + 'val', 'en-US')
    negative(lambda: verify_word(wrong, pages), 'word.language')
    wrong = deepcopy(doc)
    ppr = wrong.find(W + 'body').findall(W + 'p')[8].find(W + 'pPr')
    ppr.remove(ppr.find(W + 'pageBreakBefore'))
    negative(lambda: verify_word(wrong, pages), 'word.break')
    return stats


def compare(pages, actual):
    require(len(actual) == len(pages) == 2, 'pdf.pages')
    for i, (expected_lines, text) in enumerate(zip(pages, actual)):
        require('\ufffd' not in text and '\u25a1' not in text, 'pdf.glyph')
        if i:
            # Latin text must retain spaces between words, including wrapped lines.
            ok = ' '.join(' '.join(expected_lines).split()) == ' '.join(text.split())
        else:
            ok = ''.join(''.join(expected_lines).split()) == ''.join(text.split())
        require(ok, 'pdf.content')


def pdf(path, pages):
    texts, faces, dimensions = [], set(), []
    with fitz.open(path) as document:
        require(len(document) == 2, 'pdf.pages')
        for i, page in enumerate(document, start=1):
            w, h = page.rect.width, page.rect.height
            require(abs(w - 210 * 72 / 25.4) < 1 and abs(h - 297 * 72 / 25.4) < 1, 'pdf.paper')
            dimensions.append([round(w, 2), round(h, 2)])
            lines, footer = [], []
            for block in page.get_text('dict')['blocks']:
                for line in block.get('lines', []):
                    x, y, right, bottom = line['bbox']
                    chars = ''.join(span['text'] for span in line['spans'])
                    if not chars.strip():
                        continue
                    if y > h - 60:
                        require(abs((x + right - w) / 2) < 3 and bottom < h, 'pdf.footerPosition')
                        footer.append(chars.strip())
                        continue
                    require(67 < x < right < w - 67 and 67 < y < bottom < h - 67, 'pdf.overflow')
                    faces.update(span['font'] for span in line['spans'])
                    lines.append(chars)
            require(footer == [str(i)], 'pdf.footer')
            texts.append('\n'.join(lines))
    compare(pages, texts)
    negative(lambda: compare(pages, [texts[0]]), 'pdf.pages')
    negative(lambda: compare(pages, [texts[0], texts[1].replace('ç', 'c', 1)]), 'pdf.content')
    negative(lambda: compare(pages, [texts[0].replace('關', '\ufffd', 1), texts[1]]), 'pdf.glyph')
    return {'pages': len(texts), 'pageSizePt': dimensions, 'fontTokens': sorted(faces),
            'payloadCharacters': [len(re.sub(r'\s+', '', s)) for s in texts],
            'fontIdentityVerified': False, 'footer': ['1', '2']}


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('dir', type=Path)
    cli.add_argument('--roundtrip', type=Path, help='optional PDF rendered by a separate DOCX reader')
    cli.add_argument('--renderer-report', type=Path, help='optional officecli JSON for that rendering')
    args = cli.parse_args()
    fixture = json.loads((args.dir / 'example.json').read_text(encoding='utf-8'))
    shown = expected(fixture)
    result = {'docx': docx(args.dir / 'example.docx', shown), 'print': pdf(args.dir / 'print.pdf', shown)}
    if args.roundtrip:
        result['fromWordFile'] = pdf(args.roundtrip, shown)
    if args.renderer_report:
        report = json.loads(args.renderer_report.read_text(encoding='utf-8'))
        require(args.roundtrip and report.get('success') and Path(report['data']).resolve() == args.roundtrip.resolve(),
                'unrelated renderer report')
        result['rendererWarnings'] = [w['code'] for w in report.get('warnings', [])]
    result['negativeChecks'] = ['word.content', 'word.language', 'word.break', 'pdf.pages', 'pdf.content', 'pdf.glyph']
    result['textAndLayout'] = 'PASS'
    print(json.dumps(result, ensure_ascii=False, indent=2))
