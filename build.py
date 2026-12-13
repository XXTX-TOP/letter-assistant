from pathlib import Path
from base64 import b64encode
import json
import sys
root=Path(__file__).resolve().parent
src=root/'src'
dist=root/'dist'
native = '--macos' in sys.argv
if native:
    dist = dist/'macos'
dist.mkdir(parents=True,exist_ok=True)
html='\n'.join((src/p).read_text(encoding='utf-8') for p in ('header.html','layout.js','letter.js','preview.js','docx.js','song-face.js','song.js','editor.js'))+'\n</script>\n</body>\n</html>\n'
for name,path in [('LOGO',src/'logo.jpg'),('BRAND',root/'packaging/brand.png'),('SONG',root/'fonts/Song.ttf'),('FANG',root/'fonts/Fang.ttf')]:
    token='%%'+name+'%%'
    if native and name in ('SONG','FANG'):
        html=html.replace('data:font/ttf;base64,'+token, 'letterfont://local/'+path.stem)
    else:
        html=html.replace(token,b64encode(path.read_bytes()).decode('ascii'))
if native:
    html=html.replace('font-src data:;', 'font-src letterfont:;')
    assert 'data:font/' not in html
    assert all('letterfont://local/'+key in html for key in ('Song','Fang'))
html=html.replace('%%EXTRA%%',json.dumps(json.loads((src/'extra.json').read_text(encoding='utf-8'))))
html=html.replace('%%FOOTER%%',json.dumps((src/'footer.xml').read_text(encoding='utf-8'),ensure_ascii=False))
notices='\n'.join((root/'fonts'/n).read_text(encoding='utf-8') for n in ('Noto-OFL.txt','Font-notice.txt'))
html=html.replace('</body>', '<!--\n'+notices.replace('--','- -')+'\n-->\n</body>')
(dist/'LetterAssistant.html').write_text(html,encoding='utf-8')
print('Built',len(html),'characters')
