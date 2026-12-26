"""Build a separate synthetic pressure asset; never ship it."""
import json, sys, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from original_completion_catalog import compile_original, WORD_PAGE_SIZE, PHRASE_PAGE_SIZE
from general_lexicon_catalog import compile_general_catalog
from phrase_catalog import compile_catalog

def main():
    source=json.loads((ROOT/'data/original-completion.v1.json').read_text(encoding='utf-8'))
    general=compile_general_catalog(ROOT/'data/general-office-lexicon')
    phrases=compile_catalog(ROOT/'data/professional-phrases.v1.json',ROOT/'data/engineering-terms.v1.json')
    normal=compile_original(ROOT/'data/original-completion.v1.json',general,phrases)
    legacy=compile_original(ROOT/'data/original-completion.v1.json',general,phrases,allow_sharded=False)
    assert normal==legacy and normal['schema'].endswith('packed-v2')
    # 1,700 earlier sorted fillers force the 800-wide range across word page 2,048.
    def words(prefix,n):return [prefix+chr(0x3420+i//100)+chr(0x3500+i%100)+'㐄' for i in range(n)]
    before=words('㐀㐀㐂',1700)
    wide=words('㐀㐁㐂',800)
    after=words('㐐㐑㐒',900)
    complete8=['㐘㐙㐚㐛㐜㐝㐞㐟','㐘㐙㐚㐛㐜㐝㐟㐞']
    synthetic_words=before+wide+after+complete8
    # Different code groups move the wide 220 range across at least one 1,024 record page boundary.
    ph_before=['㐅㐅㐇㐈㐉'+chr(0x3600+i)+'。' for i in range(280)]
    ph_wide=['㐅㐆㐇㐈㐉'+chr(0x3600+i)+'。' for i in range(220)]
    synthetic_phrases=ph_before+ph_wide
    for t in synthetic_words:source['words'].append({'term':t,'domain':'仅合成分页压力非词库'})
    for t in synthetic_phrases:source['phrases'].append({'phrase':t,'kinds':['函','报告','通知','请示','纪要'],'role':'problem','topic':'仅合成分页压力非词库'})
    source['words'].sort(key=lambda r:r['term'])
    with tempfile.TemporaryDirectory(prefix='letter-sharded-synthetic-') as temp:
        f=Path(temp)/'synthetic.json'
        def pack(x,legacy_only=False,padding=0):
            f.write_text(json.dumps(x,ensure_ascii=False,separators=(',',':'))+' '*padding,encoding='utf-8')
            return compile_original(f,general,phrases,allow_sharded=not legacy_only)
        scale=pack(source)
        assert scale['schema'].endswith('packed-v3')
        assert scale['wordCount']+scale['phraseCount']+len(scale['anchors'])>=5000
        assert scale['wordCount']==normal['wordCount']+len(synthetic_words)
        assert scale['phraseCount']==normal['phraseCount']+len(synthetic_phrases)
        first=next(i for i,t in enumerate(source['words']) if t['term'].startswith('㐀㐁㐂'))
        assert first//WORD_PAGE_SIZE != (first+len(wide)-1)//WORD_PAGE_SIZE
        table=''.join(scale['phrasePages'])
        records=[table[i:i+33].rstrip() for i in range(0,len(table),33)]
        locs=[]
        for code in '01234':
            start=next(i for i,t in enumerate(records) if t.startswith(code+'㐅㐆㐇㐈㐉'))
            locs.append([code,start,start+219,start//PHRASE_PAGE_SIZE!=(start+219)//PHRASE_PAGE_SIZE])
        assert any(r[-1] for r in locs)
        failures=[]
        def denied(label,x,legacy_only=False,padding=0):
            try:pack(x,legacy_only,padding)
            except ValueError:failures.append(label)
            else:raise AssertionError('invalid asset accepted: '+label)
        denied('legacy expanded',source,True)
        denied('duplicate',dict(source,words=source['words']+[source['words'][0]]))
        denied('private',dict(source,words=sorted(source['words']+[{'term':'账号密码记录','domain':'合成拒绝'}],key=lambda r:r['term'])))
        denied('supplementary',dict(source,words=sorted(source['words']+[{'term':'㐀㐁𠀀㐂','domain':'合成拒绝'}],key=lambda r:r['term'])))
        denied('unsorted',dict(source,words=list(reversed(source['words']))))
        denied('word hard cap',dict(source,words=[{'term':t,'domain':'合成拒绝'} for t in words('㐠㐡㐢',8193)]))
        rejected_ph=lambda n:[{'phrase':'㐐㐑㐒㐓㐔'+chr(0x3800+i)+'。','kinds':['函','报告','通知','请示','纪要'],'role':'problem','topic':'合成拒绝'} for i in range(n)]
        denied('phrase hard cap',dict(source,phrases=rejected_ph(2049)))
        denied('record hard cap',dict(source,phrases=rejected_ph(1640)))
        denied('packed byte cap',dict(source,words=[{'term':t,'domain':'合成拒绝'} for t in words('㐠㐡㐢',6000)],phrases=rejected_ph(800)))
        denied('source byte cap',source,padding=1_200_001)
        denied('legacy byte cap',json.loads((ROOT/'data/original-completion.v1.json').read_text()),padding=480_001)
    if len(sys.argv)==4 and sys.argv[1]=='--scale-html':
        src=Path(sys.argv[2]);dest=Path(sys.argv[3]).resolve()
        if ROOT==dest or ROOT in dest.parents or dest.exists():raise ValueError('scale HTML must be isolated outside source tree')
        expected=json.dumps(normal,ensure_ascii=False,separators=(',',':'))
        html=src.read_text(encoding='utf-8')
        if html.count(expected)!=1:raise ValueError('normal compiled payload not unique')
        dest.write_text(html.replace(expected,json.dumps(scale,ensure_ascii=False,separators=(',',':'))),encoding='utf-8')
        print('Wrote isolated synthetic sharded HTML')
    elif len(sys.argv)==1:
        print(json.dumps(dict(normal=normal,scale=scale,syntheticWords=synthetic_words,syntheticPhrases=synthetic_phrases,wide=wide,widePhrases=ph_wide,wordRange=[first,first+799],phraseRanges=locs,schemaRejections=failures),ensure_ascii=False,separators=(',',':')))
    else:raise ValueError('unexpected fixture arguments')
if __name__=='__main__':main()
