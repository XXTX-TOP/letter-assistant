"""Static surface register, plus localised handbook with unchanged scope flags."""
import argparse
from collections import Counter
import hashlib
import json
import re
from pathlib import Path

if __package__:
    from . import locale_content as lc
else:
    import locale_content as lc

EMAIL = re.compile(r'[a-zA-Z0-9_.+-]+@[a-zA-Z0-9.-]+[a-zA-Z0-9]')
IDENTIFIERS = {'仿宋_GB2312', '宋体', '宋体（SimSun）'}
FIXED = {'特此函达。','特此函达，敬请批复！','关于','的通知'}
KINDS = {'text','title','placeholder','alt','aria-label'}
MARKS = re.compile(r'⌘[A-Z0-9]|Ctrl\+(?:Shift\+)?[A-Z0-9]|\b(?:Tab|Esc|F1|F6)\b|\.letterpack|\.模板\.json|\.json|\.docx?|\.wps|\.ofd|%%\w+%%|\{\{[^{}]+\}\}|\{[a-z]+\}|JL-RS-50|RC-GW-48|##|%|MB|[0-9]+')
def packages():
    data = lc.content()
    variants = {k:lc.load(lc.CONTENT/(k+'.json')) for k in lc.VARIANTS}
    lc.check(data,variants)
    return data,variants


def handbook(tag, data, variants):
    # Bind by original wording, never by the current row number.
    keys={r[0]:k for k,r in data.items() if k.startswith(('handbook.','guide.'))}
    used=set()
    def localise(original):
        source=EMAIL.sub('{email}',original)
        k=keys[source]
        used.add(k)
        label=lc.resolve(data,variants,tag,k,None)
        if Counter(MARKS.findall(source))!=Counter(MARKS.findall(label)):
            raise ValueError('Check tokens for '+k+' '+tag)
        if '{email}' in label:
            label=label.replace('{email}',EMAIL.search(original)[0])
        return label
    result=[]
    for heading,*paragraphs in lc.load(lc.ROOT/'src/handbook.json'):
        result.append([localise(heading), *[[scope,localise(txt)] for scope,txt in paragraphs]])
    if used!=set(keys.values()):
        raise ValueError('Stale help keys')
    return result


def audit(data):
    rows,_=lc.inventory(data)
    fields={}
    for file,line,kind,key,z in rows:
        if kind not in KINDS:
            continue
        if z in FIXED:
            role,key='fixed',''
        elif z in IDENTIFIERS or (file=='src/header.html' and not key and
                                  (z.startswith(('工作联系函助手 · ','深圳市')) or z==lc.product_author())):
            role,key='identifier',''
        elif file=='packaging/installer-welcome.html' and not key:
            if not (z.startswith('如需与原稿') or z=='和'):
                raise ValueError('Review installer copy')
            role,key='runtime','install.macFonts'
        elif key in ('panel.feedback','panel.changes'):
            role='runtime'
        else:
            role='ui'
        if role in ('ui','runtime') and (not key or any(k not in data for k in key.split(','))):
            raise ValueError('Missing label at '+file+' '+str(line))
        entry=fields.setdefault(z,dict(fingerprint=hashlib.sha256(z.encode()).hexdigest(),
            role=role,keys=key.split(',') if key else [],locations=[]))
        if entry['role']!=role:
            raise ValueError('Review ambiguous binding at '+file)
        entry['locations'].append([file,line,kind])
    return list(fields.values())


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--handbook',choices=list(lc.TAGS))
    args=parser.parse_args()
    data,variants=packages()
    result=handbook(args.handbook,data,variants) if args.handbook else audit(data)
    print(json.dumps(result,ensure_ascii=False,indent=2))
