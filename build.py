from pathlib import Path
from base64 import b64encode
import json
root=Path(__file__).resolve().parent
src=root/'src'
dist=root/'dist'
dist.mkdir(exist_ok=True)
html='\n'.join((src/p).read_text(encoding='utf-8') for p in ('header.html','layout.js','letter.js','preview.js','docx.js','song-face.js','song.js','editor.js'))+'\n</script>\n</body>\n</html>\n'
for name,path in [('LOGO',src/'logo.jpg'),('BRAND',root/'packaging/brand.png'),('SONG',root/'fonts/Song.ttf'),('FANG',root/'fonts/Fang.ttf')]:
    html=html.replace('%%'+name+'%%',b64encode(path.read_bytes()).decode('ascii'))
html=html.replace('%%EXTRA%%',json.dumps(json.loads((src/'extra.json').read_text(encoding='utf-8'))))
html=html.replace('%%FOOTER%%',json.dumps((src/'footer.xml').read_text(encoding='utf-8'),ensure_ascii=False))
notices='\n'.join((root/'fonts'/n).read_text(encoding='utf-8') for n in ('Noto-OFL.txt','Font-notice.txt'))
html=html.replace('</body>', '<!--\n'+notices.replace('--','- -')+'\n-->\n</body>')
(dist/'LetterAssistant.html').write_text(html,encoding='utf-8')
print('Built',len(html),'characters')
