"""Headless conversion of the six synthetic fixtures only, in a fresh profile."""
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from xml.sax.saxutils import escape

exe = shutil.which('soffice')
if not exe:
    sys.exit('Missing LibreOffice. PDF output and checks unavailable.')
src, dest = [Path(arg).resolve() for arg in sys.argv[1:]]
names = ('block','state-letter','state-memo','fhwa-memo','continuation','characters')
inputs = [src / (name + '.docx') for name in names]
if any(not f.is_file() or f.is_symlink() for f in inputs):
    sys.exit('Missing synthetic input or unexpected link')
dest.mkdir()
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    env = dict(os.environ, HOME=tmp, TMPDIR=tmp, XDG_CACHE_HOME=tmp, SAL_USE_VCLPLUGIN='svp')
    cmd = [exe, '-env:UserInstallation='+(root/'profile').as_uri()]
    if sys.platform == 'darwin':
        # Mac spell checking starts NSApplication even during PDF conversion.
        # Exclude this component only from this process's transient service list.
        registry = Path('/Applications/LibreOffice.app/Contents/Resources/services/services.rdb')
        if not registry.is_file():
            sys.exit('No verified headless service list for this LibreOffice installation')
        xml,count = re.subn(r'<component [^>]*><implementation name="org.openoffice.lingu.MacOSXSpellChecker"[^>]*><service [^>]*/></implementation></component>', '', registry.read_text())
        if count != 1:
            sys.exit('Unrecognized Mac spell-check service. Skipping conversion.')
        services = root/'headless.rdb'
        services.write_text(xml)
        cmd.append('-env:URE_MORE_SERVICES='+services.as_uri())
        fonts = root/'fonts.conf'
        fonts.write_text('<fontconfig><dir>/System/Library/Fonts/Supplemental</dir><cachedir>'+escape(tmp)+'</cachedir></fontconfig>')
        env['FONTCONFIG_FILE']=str(fonts)
    subprocess.run(cmd+['--headless','--norestore','--nodefault','--nofirststartwizard',
                         '--convert-to','pdf','--outdir',str(dest),*map(str,inputs)],
                   check=True, env=env, timeout=45)
    if not all((dest/(n+'.pdf')).is_file() for n in names):
        sys.exit('Incomplete PDF conversion')
