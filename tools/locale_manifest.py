"""Localise validated Word labels without changing the original routes or permissions."""
import argparse
from pathlib import Path
import re
import sys
from xml.etree import ElementTree as ET
from xml.sax.saxutils import quoteattr

if __package__:
    from . import locale_content as lc
else:
    import locale_content as lc

sys.path.insert(0, str(lc.ROOT))
from office import package, ribbon

TAGS = dict(zip(lc.TAGS, ('zh-CN','zh-HK','zh-MO','zh-TW','en-GB','en-US','en-SG','pt-MO')))
FONTS = {opt for _,_,records in ribbon.GROUPS for key,_,_,_,*opts in records
         if key == 'face' for opt in opts[0]}
BT = '{http://schemas.microsoft.com/office/officeappbasictypes/1.0}'
APP = '{http://schemas.microsoft.com/office/appforoffice/1.1}'


def vocabulary(core=None):
    data = lc.content()
    overrides = {t: lc.load(lc.CONTENT / (t+'.json')) for t in lc.VARIANTS}
    lc.check(data, overrides)
    merged = lc.bundle(data, overrides, core)
    translations = lc.load(lc.CONTENT / 'ribbon.json')
    def get(z, tag):
        col = lc.TAGS[tag]
        if not col or z in FONTS:
            return z
        if z in translations:
            val = translations[z][col-1]
            if tag == 'en-US':
                return val.replace('olour','olor').replace('grey','gray').replace('Centre','Center')
            return val
        if z in merged['catalog']:
            return merged['variants'].get(tag,{}).get('catalog',{}).get(z,merged['catalog'][z][col])
        size = re.fullmatch(r'(?:[小二三四五号]+\s+)?([0-9.]+) 磅', z)
        if size:
            value = size[1].replace('.',',') if tag == 'pt-MO' else size[1]
            return value + (' 點' if col in (1,2) else ' pt')
        raise ValueError('Missing ribbon label: '+z)
    return get


def elements(root):
    return [root.find(APP+n) for n in ('DisplayName','Description')] + list(root.iter(BT+'String'))


def validate(original, result, get):
    before, after = map(ET.fromstring, (original,result))
    if after.findtext(APP+'DefaultLocale') != 'zh-CN':
        raise ValueError('Unexpected default')
    short = set(after.find('.//'+BT+'ShortStrings'))
    for node in elements(after):
        key = node.get('id',node.tag)
        t = (BT if node.tag==BT+'String' else APP)+'Override'
        limit = 125 if node in short or node.tag==APP+'DisplayName' else 250
        expected = {loc:get(node.attrib['DefaultValue'],tag) for tag,loc in TAGS.items() if loc!='zh-CN'}
        if (len(node)!=len(expected) or any(x.tag!=t for x in node)
                or {x.get('Locale'):x.get('Value') for x in node}!=expected):
            raise ValueError('Override mismatch: '+key)
        for v in [node.attrib['DefaultValue'], *expected.values()]:
            if not v.strip() or '%%' in v or len(v.encode('utf-16-le'))//2 > limit:
                raise ValueError('Invalid or long string: '+key)
        for child in list(node):
            node.remove(child)
    if ET.tostring(before)!=ET.tostring(after):
        raise ValueError('Original package changed')


def generate(origin=package.DEFAULT, core=None):
    return localize(package.base_manifest(origin), core)


def localize(original, core):
    get = vocabulary(core)
    nodes = iter(elements(ET.fromstring(original)))
    def expand(m):
        node = next(nodes)
        value = node.attrib['DefaultValue']
        prefix = 'bt:' if node.tag==BT+'String' else ''
        overrides = ''.join('<'+prefix+'Override Locale="'+loc+'" Value='+quoteattr(get(value,tag))+'/>'
                            for tag,loc in TAGS.items() if loc != 'zh-CN')
        return m[0][:-2]+'>'+overrides+'</'+m[1]+'>'
    text = re.sub(r'<(DisplayName|Description|bt:String)\s+(?=[^>]*DefaultValue=)[^>]+?/>',
                  expand,original.decode('utf-8'))
    result = text.encode('utf-8')
    validate(original,result,get)
    return result


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--origin',default=package.DEFAULT)
    parser.add_argument('--core',type=Path)
    args=parser.parse_args()
    sys.stdout.buffer.write(generate(args.origin,args.core))
