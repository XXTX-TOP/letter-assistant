"""Test-only synthetic scale fixture; never install the generated data."""
import json
import sys
import tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from original_completion_catalog import compile_original,MAX_WORDS,MAX_PHRASES,MAX_PHRASE_RECORDS
from general_lexicon_catalog import compile_general_catalog
from phrase_catalog import compile_catalog

def main():
    source=json.loads((ROOT/'data/original-completion.v1.json').read_text(encoding='utf-8'))
    general=compile_general_catalog(ROOT/'data/general-office-lexicon')
    phrases=compile_catalog(ROOT/'data/professional-phrases.v1.json',ROOT/'data/engineering-terms.v1.json')
    normal=compile_original(ROOT/'data/original-completion.v1.json',general,phrases,allow_sharded=False)
    # Rare Han characters deliberately make these synthetic, not quality
    # vocabulary. Hundreds share one prefix to stress whole-range decisions.
    extra_words=min(800,MAX_WORDS-normal['wordCount'])
    extra_phrases=min(220,MAX_PHRASES-normal['phraseCount'],(MAX_PHRASE_RECORDS-normal['phraseRecordCount'])//5)
    assert extra_words>=101 and extra_phrases>=2, 'review stress fixture near hard capacity'
    words=['㐀㐁㐂'+chr(0x3420+i//100)+chr(0x3500+i%100)+'㐄' for i in range(extra_words)]
    sentences=['㐅㐆㐇㐈㐉'+chr(0x3600+i)+'。' for i in range(extra_phrases)]
    for t in words:source['words'].append({'term':t,'domain':'仅合成容量压力非词库'})
    for t in sentences:source['phrases'].append({'phrase':t,'kinds':['函','报告','通知','请示','纪要'],'role':'problem','topic':'仅合成容量压力非词库'})
    source['words'].sort(key=lambda x:x['term'])
    with tempfile.TemporaryDirectory(prefix='letter-compact-synthetic-') as temp:
        f=Path(temp)/'synthetic.json'
        def pack(x):
            f.write_text(json.dumps(x,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
            return compile_original(f,general,phrases,allow_sharded=False)
        scale=pack(source)
        assert scale['wordCount']==normal['wordCount']+len(words) and scale['phraseCount']==normal['phraseCount']+len(sentences)
        # Reject actual schema violations, not merely syntactically valid ones.
        failures=0
        def denied(x):
            nonlocal failures
            try:pack(x)
            except ValueError:failures+=1
            else:raise AssertionError('invalid asset accepted')
        duplicate=dict(source,words=source['words']+[source['words'][0]])
        denied(duplicate)
        ill=dict(source,words=sorted(source['words']+[{'term':'账号密码记录','domain':'合成拒绝'}],key=lambda r:r['term']))
        denied(ill)
        over=dict(source,words=source['words']*3)
        denied(over)
        over_phrase=dict(source,phrases=source['phrases']*3)
        denied(over_phrase)
        too_many_records=dict(source,phrases=[{'phrase':'㐐㐑㐒㐓㐔'+chr(0x3800+i)+'。','kinds':['函','报告','通知','请示','纪要'],'role':'problem','topic':'合成拒绝'} for i in range(650)])
        denied(too_many_records)
        assert failures==5
    if len(sys.argv)==4 and sys.argv[1]=='--scale-html':
        src=Path(sys.argv[2]);dest=Path(sys.argv[3]).resolve()
        # Never overwrite a build, commit synthetic vocabulary, or write a
        # shipping output. The caller must explicitly choose a temp location.
        if ROOT==dest or ROOT in dest.parents or dest.exists():raise ValueError('scale HTML must be a new path outside the source tree')
        expected=json.dumps(normal,ensure_ascii=False,separators=(',',':'))
        html=src.read_text(encoding='utf-8')
        if html.count(expected)!=1:raise ValueError('normal compiled payload not unique')
        dest.write_text(html.replace(expected,json.dumps(scale,ensure_ascii=False,separators=(',',':'))),encoding='utf-8')
        print('Wrote isolated synthetic scale HTML')
    elif len(sys.argv)==1:
        print(json.dumps({'normal':normal,'scale':scale,'syntheticWords':words,'syntheticPhrases':sentences,'schemaRejections':failures},ensure_ascii=False,separators=(',',':')))
    else:raise ValueError('unexpected fixture arguments')
if __name__=='__main__':main()
