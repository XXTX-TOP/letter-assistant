"""Build a self-contained, offline Mac/browser OFD viewer from pinned local files."""
from pathlib import Path
import hashlib,base64
ROOT=Path(__file__).resolve().parents[2]
HERE=Path(__file__).resolve().parent
def sri(data):return base64.b64encode(hashlib.sha256(data).digest()).decode()
def main():
 engine=(HERE/'engine-0.3.2.min.js').read_bytes()
 assert hashlib.sha256(engine).hexdigest()=='74e38266eae902d571f603837a088982077fc75cd89e082048c6af4f8308da6d'
 inflate=(ROOT/'src/vendor/inflate.js').read_bytes()
 font=base64.b64encode((ROOT/'fonts/LetterFang.ttf').read_bytes()).decode()
 reader=(HERE/'reader.js').read_text().replace('FONT_BASE64',font).encode()
 html=(HERE/'reader.html').read_text()
 for key,data in [('ENGINE',engine),('INFLATE',inflate),('READER',reader)]:
  text=data.decode()
  assert '</script' not in text.lower()
  html=html.replace(key+'_HASH',sri(data)).replace(key+'_CODE',text)
 out=ROOT/'dist/macos/OFDReader.html';out.parent.mkdir(parents=True,exist_ok=True)
 notices=(HERE/'THIRD-PARTY-NOTICES.txt').read_text(encoding='utf-8')
 out.write_text(html+'\n<!--\n'+notices.replace('--','- -')+'\n-->\n',encoding='utf-8')
 print(out)
if __name__=='__main__':main()
