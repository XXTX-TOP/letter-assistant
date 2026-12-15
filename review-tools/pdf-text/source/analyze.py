"""Read only synthetic A. Fail if text/asset identity changes; never rewrite or normalize a PDF."""
import sys, hashlib, json, re, unicodedata as U, zipfile
import xml.etree.ElementTree as ET
from pathlib import Path
import pymupdf as Mu
if not __debug__: raise SystemExit('Assertions required')
H=lambda b:hashlib.sha256(b).hexdigest()
cc=lambda c:'U+%04X'%ord(c)
root=Path(__file__).resolve().parents[1]
draft=(root/'inputs/example-1.json').read_bytes()
expected='32e5b262fd5b5655269a23c3564b4a11f0e4bd161eb57596788f00684fc1c227'
assert H(draft)==expected
a=json.loads(draft)
folder=Path(sys.argv[1]) if len(sys.argv)>1 else root/'tmp/pdfs'
receipt=json.loads((folder/'pdfkit.json').read_bytes())
assert receipt['input']==expected and receipt['dims']==[1,595,842] and receipt['signals']==1
assert receipt['nonPersistent'] and receipt['visibleWindows']==0 and not receipt['webViewAttached'] and receipt['unexpectedRequests']==0
assert sorted(receipt['servedPublicFonts'])==['LetterFang','Song']
assert receipt['start']['bodyInDOM'] and receipt['start']['orgInDOM']==2 and receipt['start']['hasTitle']
assert receipt['start']['confirmations']==[{'allow':True,'reason':'synthetic fallback'}]
assert receipt['writerReceiptMatches'] and receipt['writerSHA']==receipt['written']['sha256']
assert len(a['body'])==19
roles={'title':'工作联系函','table.issuer':a['org'],'subject':'主题：'+a['subject'],'body':a['body'],'signature':a['org']}
diffs={'工':'⼯','心':'⼼','文':'⽂','户':'⼾','门':'⻔'}
def word_proof(p):
    with zipfile.ZipFile(p) as z:
        assert len(z.namelist())==len(set(z.namelist()))==13
        xml=z.read('word/document.xml')
        assert H(xml)=='67d4335bc41b736c39ec827fd89a70e01751476c1f37d5347f93406cee3b0b52'
        allparts={k:H(z.read(k)) for k in z.namelist()}
    w='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
    ptext=[''.join(t.text or '' for t in para.iter(w+'t')) for para in ET.fromstring(xml).iter(w+'p')]
    docx={'title':ptext[1],'table.issuer':ptext[4],'subject':ptext[15],'body':ptext[17],'signature':ptext[19][:len(a['org'])]}
    assert docx==roles
    return {'sha256':H(p.read_bytes()),'xmlSHA256':H(xml),'paragraphs':docx,'parts':allparts}
comparisons=[word_proof(Path(path))for path in sys.argv[2:]]
if not comparisons: comparisons=[word_proof(root/'inputs/example-1.docx')]
assert all(x['parts']==comparisons[0]['parts'] for x in comparisons)
def mapping(pdf):
    faces={}
    for xref,ext,ft,font,tag,enc in pdf[0].get_fonts():
        kind,reference=pdf.xref_get_key(xref,'ToUnicode')
        if kind!='xref':continue
        n=int(reference.split()[0]);cmap=pdf.xref_stream(n)
        referenceMap={}
        for start,stop,unicode in re.findall(rb'<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>',cmap):
            left=int(start,16); right=int(stop,16)
            if right<left or right-left>256: continue
            for shift in range(right-left+1):
                cp=int(unicode,16)+shift
                if cp>0x10ffff or chr(cp) not in diffs.values(): continue
                referenceMap[chr(cp)]={'fromByte':hex(left+shift),'unicode':cc(chr(cp))}
        faces[font.split('+')[-1]]={'xref':xref,'tag':tag,'ToUnicode':n,'decodedStreamSHA256':H(cmap),'entries':referenceMap}
    return faces
def analyze(which):
    data=(folder/(which+'.pdf')).read_bytes()
    known=receipt[which]
    assert H(data)==known['sha256'] and len(data)==known['bytes']
    pdf=Mu.open(stream=data,filetype='pdf')
    assert len(pdf)==1 and known['pageCount']==1 and known['box']==[595,842]
    pg=pdf[0]
    faces=mapping(pdf)
    rows=[]
    for block in pg.get_text('rawdict',flags=Mu.TEXTFLAGS_RAWDICT&~Mu.TEXT_PRESERVE_IMAGES)['blocks']:
        for line in block.get('lines',[]):
            chars=[(ch['c'],span['font'],[round(v,2)for v in ch['bbox']])for span in line['spans'] for ch in span['chars']]
            s=''.join(c[0]for c in chars)
            if s.startswith(('⼯作联系函','工作联系函','合成服务中','主题：关于','合成正')):rows.append((chars[0][2][1],s,chars))
    rows.sort()
    assert len(rows)==len(roles)
    out={};allChanges=[]
    for (role,raw),(y,observed,chars) in zip(roles.items(),rows):
        # Only compare characters from the same, uniquely located line.
        assert len(raw)==len(observed)
        changes=[]
        for i,(old,(new,font,rect)) in enumerate(zip(raw,chars),1):
            if old==new:continue
            assert diffs.get(old)==new
            e=faces[font]['entries'][new]
            diff={'role':role,'indexOneBased':i,'expected':old,'got':new,'expectedCode':cc(old),'gotCode':cc(new),
                  'font':font,'regionTopLeft':rect,'sourceByte':e['fromByte'],'toUnicodeObject':faces[font]['ToUnicode']}
            changes.append(diff);allChanges.append(diff)
        assert observed in known['string']
        pdfKit=known['matchBoundsPDFKit']
        out[role]={'wordAndInput':raw,'observed':observed,'searchHitsFullPagePDFKit':{q:len(pdfKit[q]) for q in dict.fromkeys((raw,observed)) if q in pdfKit},'differences':changes}
        if changes:
            assert raw not in known['string'] and len(pdfKit[raw])==0
            assert len(pdfKit[observed])==list(roles.values()).count(raw)
    assert [v['indexOneBased'] for v in allChanges]==[1,6,4,16,17,6]
    assert [v['expected'] for v in allChanges]==list('工心文户门心')
    assert not out['subject']['differences']
    pix=pg.get_pixmap(matrix=Mu.Matrix(1,1),alpha=False,colorspace=Mu.csRGB)
    return {'sha256':H(data),'raster72dpi':H(pix.samples),'roles':out,'maps':faces,'differencesInChosenFields':len(allChanges)}
web=analyze('web-page');written=analyze('written')
for key in ('raster72dpi','roles','maps','differencesInChosenFields'):
    assert web[key]==written[key],key
glyph={}
for fn,expectedHash in {'Song':'bcbe047f44c0b3bce2a129e4f515072e1e91e563d3a84e3c6b208a1ac54beaef','LetterFang':'f65fc45e6ac03f1bb846f5b11ddb2c6b5c5d4f3ccbeefe9e60eef11c5b58d39e'}.items():
    data=(root/'src611/fonts'/(fn+'.ttf')).read_bytes()
    assert H(data)==expectedHash
    face=Mu.Font(fontbuffer=data)
    glyph[fn]={old:[face.has_glyph(ord(old)),face.has_glyph(ord(new))] for old,new in diffs.items()}
result={'sample':expected,'docx':comparisons,'pymupdf':Mu.VersionBind,'oneOutputTwoStages':[web['sha256'],written['sha256']],
        'unmergedAndSavedEqual':{'inspectedPositions':True,'extractedPDFKit':receipt['web-page']['string']==receipt['written']['string'],
        'toUnicode':True,'raster72dpi':True},'identicalPixelSHA256':written['raster72dpi'],'roles':written['roles'],'maps':written['maps'],
        'changedInFiveFields':written['differencesInChosenFields'],'publicGlyphIds':glyph,
        'nfkcOnlyForDiagnosis':{cc(old):{'observed':cc(new),'NFKC':cc(U.normalize('NFKC',new))} for old,new in diffs.items()}}
assert all(result['unmergedAndSavedEqual'].values())
print(json.dumps(result,ensure_ascii=False,indent=2))
