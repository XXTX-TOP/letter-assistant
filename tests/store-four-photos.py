"""Offline, single-case Mac Store check. Never runs the app or edits the incoming ZIP."""
import argparse
import base64
import io
import json
from pathlib import Path
import re
import runpy
import subprocess
from xml.etree import ElementTree as ET
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
audit = runpy.run_path(str(HERE/'store-archive-check.py'))
check, sha, assets = (audit[k] for k in ('check', 'sha', 'store_assets'))
ARCHIVE = 'b0d187f5c9bb5028630ccda57eca428fabfc9db5cd2c83a6c205c1d0e4706025'
FIXTURE = '1e4e9f4ec930ce5588dcd7c87190f88dda79c2080662a26ef7ab391a3889f8cf'
# Pin the exact contents of the synthetic Word copy, excluding ZIP timestamps.
REOPEN_PARTS = 'e746127d1573f660d7a9fa4652e2e79cc0b591f99cbb1655aad5f451352bf4ec'
RELS = 'word/_rels/document.xml.rels'
DOC = 'word/document.xml'
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
R = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
BLIP = '{http://schemas.openxmlformats.org/drawingml/2006/main}blip'


def neutral(text):
    check(not any(s in text for s in assets.FORBIDDEN) and
          not re.search(r'NORTH\s*PROPERTY|GOLDEN\s*KEY|data:image/', text, re.I),
          'Unexpected branding or embedded payload')


def package(project, archive):
    count = audit['project_inputs'](project, project.with_suffix('.sha256'), '19')
    check(sha(archive.read_bytes()) == ARCHIVE, 'Wrong validation archive')
    with ZipFile(archive) as z:
        parts = [p for p in z.namelist() if '.app/Contents/' in p and not p.endswith('/')]
        resources = {}
        for name in parts:
            part = name.split('.app/Contents/', 1)[1]
            if part.startswith('Resources/'):
                payload = z.read(name)
                check(part not in resources and part[10:] in audit['store'].RESOURCES and
                      payload == (project/part).read_bytes(), 'Unexpected or changed app resource')
                resources[part] = sha(payload)
        check(len(resources) == len(audit['store'].RESOURCES), 'Incomplete app resources')
    html = project/'Resources/LetterAssistant.html'
    audit['editor_assets'](html.read_text('utf8'))
    return html, dict(archiveSHA256=ARCHIVE, projectInputs=count, resources=resources)


def fixture(source, dest):
    check(sha(source.read_bytes()) == FIXTURE, 'Use only the reviewed synthetic 06 ZIP')
    with ZipFile(source) as z:
        name, = (n for n in z.namelist() if n.endswith('.草稿.json'))
        raw = z.read(name)
        (dest/'source.json').write_bytes(raw)
        draft = json.loads(raw)
        photos = []
        for i, b in enumerate(draft['blocks'], 1):
            name = f'{i:02d}.png'
            data = z.read('PNG/'+name)
            pic, = b['pics']
            check(pic['url'] == 'data:image/png;base64,'+base64.b64encode(data).decode() and
                  b['kind'] == 'photo' and b['caption'].startswith(f'图 {i}　'), 'Wrong starter pair')
            (dest/name).write_bytes(data)
            photos.append(sha(data))
        check(len(photos) == len(set(photos)) == 4 and not draft['embed'], 'Wrong synthetic fixture')
    return draft, photos


def inspect(parts, draft, photos):
    media = {n:sha(b) for n, b in parts.items() if n.startswith('word/media/')}
    check(len(media) == 4 and set(media.values()) == set(photos), 'Media inventory')
    check(parts.keys()-media.keys() == {DOC, RELS, 'word/styles.xml', 'word/footer1.xml',
          'word/settings.xml', '[Content_Types].xml', '_rels/.rels'}, 'Unexpected part or header')
    links = {}
    for name in parts.keys()-media.keys():
        neutral(parts[name].decode('utf8'))
        root = ET.fromstring(parts[name])
        neutral(''.join(root.itertext()))
        if name.endswith('.rels'):
            seen = set()
            for rel in root:
                rid, target = rel.get('Id'), rel.get('Target')
                check(rid and rid not in seen and rel.get('TargetMode','Internal') == 'Internal',
                      'External or duplicate relationship')
                seen.add(rid)
                path = ('word/' if name == RELS else '')+target
                check(path in parts, 'Dangling relationship')
                if rel.get('Type','').endswith('/image') or path in media:
                    check(name == RELS and rel.get('Type') == R[1:-1]+'/image' and path in media,
                          'Non-document image relationship')
                    links[rid] = path
        # Word page numbers use a text box with an empty VML imagedata fallback.
        for el in root.iter():
            tag = el.tag.split('}')[-1]
            check(tag not in ('headerReference','svgBlip','binData','object','altChunk') and
                  not (tag == 'imagedata' and (any(el.attrib.values()) or el.text)) and
                  R+'link' not in el.attrib and (R+'embed' not in el.attrib or el.tag == BLIP and name == DOC),
                  'Unexpected image reference')
    check(len(links) == 4 and set(links.values()) == set(media), 'Image relationships')
    body = ET.fromstring(parts[DOC]).find(W+'body')
    ids = [x.get(R+'embed') for x in body.iter(BLIP)]
    check(len(ids) == 4 and set(ids) == set(links) and [media[links[k]] for k in ids] == photos,
          'Drawing order')
    check(len(list(body.iter(W+'drawing'))) == 4 and
          [x.get('descr') for x in body.iter() if x.tag.endswith('}docPr')] == ['函件插图']*4,
          'Unexpected drawing description')
    rows = [''.join(t.text or '' for t in p.iter(W+'t')) for p in body]
    check(rows[1] == '工作联系函' and '主题：'+draft['subject'] in rows and draft['body'] in rows and
          rows.count(draft['closing']) == 1 and all(draft[k] in ''.join(rows) for k in ('org','branch','to')),
          'Letter text')
    drawings = [i for i,p in enumerate(body) if p.find('.//'+BLIP) is not None]
    check(len(drawings) == 4 and drawings[0] > rows.index(draft['body']), 'Image before letter body')
    for i, b in zip(drawings, draft['blocks']):
        check(rows[i+1] == b['caption'] and rows.count(b['caption']) == 1, 'Caption pairing')
    footer = ET.fromstring(parts['word/footer1.xml'])
    fields = {t.text.strip().split()[0] for t in footer.iter(W+'instrText')}
    check({'PAGE','NUMPAGES'} <= fields, 'Page fields')
    return dict(mediaInOrder=[links[r] for r in ids], imageRelations=4, headerParts=0, captionPairs=4,
                footerFields=sorted(fields), closingAfterPhotos=rows.index(draft['closing']) > drawings[-1])


def mutations(parts, draft, photos):
    xml = parts[DOC]
    first = draft['blocks'][0]['caption'].encode()
    bad = {
        'extra image': ({'word/media/extra.png':parts['word/media/image4.png']}, 'Media inventory'),
        'hidden header': ({'word/header1.xml':b'<header/>'}, 'Unexpected part or header'),
        'unused relationship': ({RELS:parts[RELS].replace(b'</Relationships>',
            b'<Relationship Id="extra" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image4.png"/></Relationships>')},
            'Image relationships'),
        'swapped pictures': ({DOC:xml.replace(b'rId4',b'swap').replace(b'rId5',b'rId4').replace(b'swap',b'rId5')},
                             'Drawing order'),
        'wrong caption': ({DOC:xml.replace(first,b'wrong')}, 'Caption pairing'),
    }
    for case, (change, reason) in bad.items():
        try:
            inspect({**parts,**change}, draft, photos)
        except ValueError as e:
            check(str(e) == reason, 'Incorrect rejection for '+case)
        else:
            raise ValueError('Missed '+case)
    return list(bad)


def examine(dest, draft, photos, names, report):
    results = {}
    for name in names:
        if name != 'copy':
            saved = json.loads((dest/(name+'.json')).read_bytes())
            check(saved['blocks'] == draft['blocks'], 'Saved photo groups changed')
            if name in ('new','import','reopen'):
                check(saved == draft, 'Draft fields changed')
        path = dest/(name+'.docx')
        raw = path.read_bytes()
        with ZipFile(path) as z:
            check(len(z.namelist()) == len(set(z.namelist())), 'Duplicate ZIP entry')
            parts = {p:z.read(p) for p in z.namelist()}
        item = inspect(parts,draft,photos)
        if name == 'reopen':
            report['blocked'] = mutations(parts,draft,photos)
        if name in ('new','import','reopen','copy'):
            check(item['closingAfterPhotos'], 'Closing moved')
        else:
            item['embeddingSelected'] = saved['embed']
        results[name] = dict(item, sha256=sha(raw), bytes=len(raw), xmlSHA256=sha(parts[DOC]))
    return results


def run(shell, html, dest, mode):
    script = HERE/'store-four-photos.cjs'
    raw = subprocess.check_output(['node',script,shell,html,sha(html.read_bytes()),dest,mode],timeout=65)
    trial = json.loads(raw)
    for stage in trial['previews'].values():
        neutral(stage.pop('text'))
    return trial


def candidate_input(html, editor, reopened, dest):
    original = html.read_text('utf8')
    candidate = editor.read_text('utf8')
    source = (HERE.parent/'src/word-letter.js').read_text('utf8')
    check(original.count(source) == 1 and source.count('embed:true') == 2 and
          candidate == original.replace(source, source.replace('embed:true', 'embed:letterTools.embedDefault')),
          'Unexpected change beyond the two Store import defaults')
    audit['editor_assets'](candidate)
    check(reopened.stat().st_size < 1024*1024, 'Wrong test input size')
    raw = reopened.read_bytes()
    with ZipFile(io.BytesIO(raw)) as z:
        check(len(z.infolist()) == 11 and len(set(z.namelist())) == 11 and
              sum(p.file_size for p in z.infolist()) < 1024*1024, 'Wrong set of test parts')
        digests = {p:sha(z.read(p)) for p in z.namelist()}
    check(sha(json.dumps(digests, sort_keys=True).encode()) == REOPEN_PARTS, 'Wrong reopened document')
    (dest/'reopen.docx').write_bytes(raw)
    return dict(editorSHA256=sha(candidate.encode()), reopenPartsSHA256=REOPEN_PARTS)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('project','archive','fixture','shell','output'):
        parser.add_argument('--'+arg, type=Path, required=True)
    parser.add_argument('--candidate-editor', type=Path)
    parser.add_argument('--reopen', type=Path)
    args = parser.parse_args()
    if bool(args.reopen) != bool(args.candidate_editor):
        parser.error('Supply both --candidate-editor and --reopen for the conversion check')
    dest = args.output.resolve()
    html, report = package(args.project.resolve(), args.archive)
    dest.mkdir(mode=0o700)
    draft, photos = fixture(args.fixture, dest)
    report.update(fixtureSHA256=FIXTURE, photosInOrder=photos, captions=[b['caption'] for b in draft['blocks']])
    if args.candidate_editor:
        editor = args.candidate_editor.resolve()
        report['candidate'] = candidate_input(html,editor,args.reopen,dest)
        report['conversion'] = run(args.shell,editor,dest,'conversion')
        report['docx'] = examine(dest,draft,photos,['patched'],report)
        check(not report['docx']['patched']['embeddingSelected'] and not report['conversion']['prompts'],
              'Unexpected embedding or confirmation')
    else:
        report['original'] = run(args.shell,html,dest,'original')
        report['docx'] = examine(dest,draft,photos,['new','import','reopen','copy','convert'],report)
        check((dest/'copy.docx').read_bytes() == (dest/'reopen.docx').read_bytes(), 'Word copy changed')
    check(sha(args.fixture.read_bytes()) == FIXTURE, 'Starter changed')
    summary = json.dumps(report,ensure_ascii=False,indent=2)+'\n'
    (dest/'report.json').write_text(summary, encoding='utf-8')
    print('Store 06 photo checks passed.',len(report['docx']),'DOCX,',len(report.get('blocked',[])),
          'negative checks.',dest/'report.json')
    for name, result in report['docx'].items():
        if not result['closingAfterPhotos']:
            print('Separate warning, closing moved before photos in', name)


if __name__ == '__main__':
    main()
