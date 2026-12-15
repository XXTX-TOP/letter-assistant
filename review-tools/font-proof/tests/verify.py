"""Local cross-check, independent of the JS and browser font verifier. Stdlib only."""
import base64
import hashlib
import json
import sys
import uuid
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
R = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
PIN = {'Letter Fang': 'f65fc45e6ac03f1bb846f5b11ddb2c6b5c5d4f3ccbeefe9e60eef11c5b58d39e',
       'Letter Song': 'bcbe047f44c0b3bce2a129e4f515072e1e91e563d3a84e3c6b208a1ac54beaef'}
sha = lambda data: hashlib.sha256(data).hexdigest()


def read(path):
    return json.loads(path.read_bytes())


def relations(pkg, source):
    ids = {}
    for rel in ET.fromstring(pkg.read(source)):
        i = rel.get('Id')
        assert i and i not in ids and not rel.get('TargetMode')
        ids[i] = rel.get('Type').rsplit('/', 1)[-1], rel.get('Target')
    return ids


def font_table(pkg, rels, embedded):
    files = {k for k in pkg.namelist() if k.endswith('.odttf')}
    table = 'word/fontTable.xml'
    settings = ET.fromstring(pkg.read('word/settings.xml'))
    full = settings.find(W+'embedTrueTypeFonts') is not None
    assert full is embedded
    assert settings.find(W+'saveSubsetFonts') is None
    if not embedded:
        assert table not in pkg.namelist() and not files and not any(t=='fontTable' for t,_ in rels.values())
        return {}, {}
    assert [path for t,path in rels.values() if t=='fontTable']==['fontTable.xml']
    font_rels = relations(pkg,'word/_rels/fontTable.xml.rels')
    actual, aliases = {}, {}
    for row in ET.fromstring(pkg.read(table)):
        name = row.get(W+'name')
        alt = row.find(W+'altName')
        if alt is not None:
            aliases[name] = alt.get(W+'val')
        embed = row.find(W+'embedRegular')
        if embed is None:
            continue
        assert embed.get(W+'subsetted')=='0'
        kind, target = font_rels[embed.get(R+'id')]
        assert kind=='font' and name not in actual
        key = uuid.UUID(embed.get(W+'fontKey')).bytes[::-1]
        member = 'word/'+target
        files.remove(member)
        encrypted = pkg.read(member)
        raw = bytes(a ^ b for a,b in zip(encrypted[:32], key+key)) + encrypted[32:]
        assert raw[:4]==bytes.fromhex('00010000')
        actual[name] = sha(raw)
    assert not files and actual == PIN
    return actual, aliases


def validate(folder, name):
    path = folder/(name+'.docx')
    data = read(folder/(name+'.json' if name.startswith('example-') else 'input.json'))
    ofl = name=='control'
    embedded = name!='alternative'
    title = 'Letter Song' if ofl else '宋体'
    main = 'Letter Fang' if ofl else '宋体' if name in ('selected-no-source','example-1') else '仿宋_GB2312'
    with ZipFile(path) as pkg:
        assert not pkg.testzip()
        assert len(set(pkg.namelist())) == len(pkg.namelist())
        rels = relations(pkg, 'word/_rels/document.xml.rels')
        actual, aliases = font_table(pkg,rels,embedded)
        if embedded and not ofl:
            assert aliases['宋体']=='Letter Song' and aliases['仿宋_GB2312']=='Letter Fang'
        root = ET.fromstring(pkg.read('word/document.xml')).find(W+'body')
        ps = list(root.findall(W+'p'))
        text = lambda p: ''.join(s.text or '' for s in p.iter(W+'t'))
        runs = Counter()
        def check(p,expected,family):
            assert text(p) == expected
            assert ''.join(text(r) for r in p.findall(W+'r')) == expected
            for run in p.findall(W+'r'):
                if not text(run):
                    continue
                faces = run.find(W+'rPr/'+W+'rFonts')
                assert faces is not None and all(faces.get(W+k)==family for k in ('ascii','hAnsi','eastAsia','cs'))
                assert not any(k.lower().endswith('theme') for k in faces.attrib)
                runs[family] += 1

        assert not text(ps[0])
        check(ps[1],'工作联系函',title)
        assert 'DEMO-'+data['date'][:7]+'-'+data['seq'] in text(ps[2])
        check(ps[3],'主题：'+data['subject'],title)
        check(ps[4],data['to']+'：',main)
        lines = data['body'].splitlines()
        for i,line in enumerate(lines):
            check(ps[5+i],line,main)
        pos = 5+len(lines)
        photos = []
        for block in data['blocks']:
            blips = list(ps[pos].iter(A+'blip'))
            assert len(blips) == len(block['pics']) == 1
            rel = rels[blips[0].get(R+'embed')]
            assert rel[0]=='image' and rel[1].startswith('media/')
            body = pkg.read('word/'+rel[1])
            assert body==base64.b64decode(block['pics'][0]['url'].split(',',1)[1],validate=True)
            check(ps[pos+1],block['caption'],main)
            photos.append({'sha256':sha(body),'caption':text(ps[pos+1]),'target':rel[1]})
            pos += 2
        check(ps[pos],data['closing'],main)
        if data['attachment']:
            pos += 1
            check(ps[pos],'附件：'+data['attachment'],main)
        year,month,day = map(int,data['signDate'].split('-'))
        assert len(ps)==pos+2
        check(ps[-1],f"{data['org']}{data['branch']}{year}年{month}月{day}日",main)
        # DOCX flow rules, not an Office page count.
        section = root.find(W+'sectPr')
        dims = section.find(W+'pgSz')
        margins = section.find(W+'pgMar')
        geometry = {k:int(dims.get(W+k)) for k in ('w','h')}
        geometry.update({k:int(margins.get(W+k)) for k in ('top','bottom','left','right')})
        geometry.update(explicitPageBreaks=sum(e.get(W+'type')=='page' for e in root.iter(W+'br')),
                        pageBreakBefore=len(list(root.iter(W+'pageBreakBefore'))),
                        keepLines=len(list(root.iter(W+'keepLines'))),keepNext=len(list(root.iter(W+'keepNext'))))
        return {'sha256':sha(path.read_bytes()),'bytes':path.stat().st_size,'title':title,'body':main,
                'directTextRunCounts':dict(runs),'embedded':actual,'fontAliases':aliases,'photos':photos,
                'layoutRules':geometry,'wordRenderedPageCount':None}


def main(base):
    if not __debug__:
        raise RuntimeError('Do not use -O for acceptance checks')
    assert read(base/'input.json')==read(base/'saved.json')
    a, b = read(base/'browser.json'), read(base/'examples.json')
    assert a['passed'] and b['passed'] and a['candidate']==b['candidate']
    assert not a['errors'] and not b['errors'] and not a['otherRequests'] and not b['otherRequests']
    assert read(base/'sfnt.json')['passed']
    # RC1 was held as independent evidence. Neither the document bytes nor
    # the injected 3-byte catalog value may change between the two runs.
    bad = read(base/'counterexample.json')
    assert bad['candidate']==a['candidate'] and bad['passed'] and not bad['errors'] and not bad['otherRequests']
    case=bad['runs']['negative']
    assert case['sample']==case['legacy']['source']=='83cb5ceae9ca52cc8a2ac9da2131ebe6f2caab81fc2d7d58d859f71c32822197'
    assert case['input']==sha((base/'example-1.json').read_bytes())
    assert case['cacheBytes']==[1,2,3] and case['unchangedDraft'] and not case['downloads']
    cache=case['cache']
    assert cache['prior']==cache['after']=='unconfirmed' and not cache['has'] and not cache['loaded']
    assert cache['read']=='字体校验失败' and cache['word']==0 and '校验失败' in cache['option']
    assert case['import']==case['retry'] and case['reopen']['state']=='warn'
    for text in (case['reopen']['roles'],case['import']['detail']):
        assert '字库身份不符' in text and 'LetterSong-Regular' in text
        assert '已嵌 宋体' not in text and '同字库' not in text
    assert case['legacy']['incomplete']
    song=case['legacy']['song']
    assert song['declaredFaces']=={'regular':'full'} and not song['embeddedFaces'] and song['embedded']=='none'
    assert song['identity'][0]['hash']==PIN['Letter Song'] and song['identity'][0]['state']=='mismatch'
    repair=bad['runs']['repair']
    assert repair['initial']==repair['repaired'] and repair['initial']['where']=='library'
    assert repair['rejected']['where']=='unconfirmed' and repair['rejected']['bytes']==0
    assert all(v=='unconfirmed' for v in repair['other'].values())
    assert not repair['downloads'] and repair['html']!=a['candidate']
    runs = a['runs']
    pub, control = runs['public-candidate'], runs['ofl-control']
    assert pub['html']==a['candidate'] and control['html']!=a['candidate']
    assert pub['pages']==control['pages']==control['reloadedPages']
    assert sum(p['photos'] for p in pub['pages'])==4
    assert all(row['html']==a['candidate'] for row in b['runs'].values())
    docs = {key:validate(base,key) for key in ('alternative','open-full','selected-no-source','control','example-1','example-2')}
    assert all(docs[k]['photos']==docs['open-full']['photos'] for k in ('control','selected-no-source','alternative'))
    assert all(docs[k]['layoutRules']==docs['open-full']['layoutRules'] for k in ('control','selected-no-source','alternative'))
    print(json.dumps({'candidate':a['candidate'],'passed':True,'draftReopened':True,'previewPages':pub['pages'],
                      'actualWordChecked':False,'files':docs},ensure_ascii=False,indent=2))


if __name__=='__main__':
    main(Path(sys.argv[1]))
