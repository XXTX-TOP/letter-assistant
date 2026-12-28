#!/usr/bin/env python3
"""Validate generated site against public release records and original renderer.
Usage: python3 portal-maintenance/verify.py /path/to/public-source-snapshot
"""
from pathlib import Path
from urllib.parse import urlparse,unquote
from lxml import html
import json,sys
root=Path(__file__).resolve().parent.parent
data=Path(sys.argv[1])
rels=json.loads((data/'releases-pages.json').read_text())
public=[r for r in rels if not r['draft'] and r['published_at']]
files=[root/'index.html',*root.glob('features/**/*.html'),*root.glob('technology/**/*.html'),*root.glob('download/**/*.html'),*root.glob('help/**/*.html'),*root.glob('releases/**/*.html')]
assert len(files)==len(public)+11,(len(files),len(public))
for r in public:
 p=root/'releases'/r['tag_name']
 assert (p/'release-notes.txt').read_bytes()==(r['body'] or '').encode()
 actual=html.parse(str(p/'index.html'))
 rendered=html.fragment_fromstring((data/'rendered-md'/(r['tag_name']+'.html')).read_text(),create_parent='div')
 # Source note text remains intact unless intentionally blocked active elements.
 def norm(s):return ' '.join(s.split())
 original=norm(' '.join(rendered.itertext()))
 result=norm(' '.join(actual.xpath('//div[@class="prose"]')[0].itertext()))
 assert original==result,(r['tag_name'],original[:100],result[:100])
 expected=set(a['browser_download_url'] for a in r['assets'])
 actual_urls=set(actual.xpath('//ul[@class="load-list"]//a/@href'))
 assert expected==actual_urls,(r['tag_name'],len(expected),len(actual_urls))
for r in rels:
 if r['draft']: assert not (root/'releases'/r['tag_name']).exists()
bad=[]
for p in files:
 tree=html.parse(str(p))
 assert len(tree.xpath('//h1'))==1,(p,'h1')
 for a in tree.xpath('//*[@href]|//*[@src]'):
  u=a.get('href') or a.get('src')
  if not u or not (u.startswith('/letter-assistant/') or u.startswith('#')):continue
  up=urlparse(u)
  to=(root/unquote(up.path.removeprefix('/letter-assistant/'))) if up.path else p
  if up.path.endswith('/'):to=to/'index.html'
  if not to.is_file():bad.append((str(p),u,'missing path'));continue
  if up.fragment and to.suffix=='.html' and 'editor' not in to.parts:
   x=html.parse(str(to))
   if not x.xpath('//*[@id=$id or @name=$id]',id=unquote(up.fragment)):bad.append((str(p),u,'missing fragment'))
assert not bad,bad
print('PASS',len(files),'pages all links/anchors;',len(public),'exact original notes;',sum(len(r['assets']) for r in public),'assets;',sum(r['prerelease'] for r in public),'pre-releases; drafts excluded')
