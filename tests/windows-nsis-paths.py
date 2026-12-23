"""Keep the editor's NSIS inputs usable by makensis on Windows and Unix."""
from pathlib import Path
import re

script = Path(__file__).resolve().parents[1] / "packaging" / "windows.nsi"
paths = re.findall(r'^\s*(?:OutFile|File)(?: /oname=\S+)? "([^"]+)"\s*$',
                   script.read_text(encoding="utf-8"), re.MULTILINE)
# Windows makensis 3.10 can reject "../dist/..." even when the file exists.
# Only check the quoted paths. The /oname switch must retain its slash.
expected = [
    r"..\dist\Launch-${FLAVOR}.exe",
    r"..\dist\LetterAssistant-${VER}-${FLAVOR}-Setup.exe",
    r"..\dist\LetterAssistant.html",
    r"..\dist\Launch-${FLAVOR}.exe",
    r"..\fonts\Noto-OFL.txt",
    r"..\fonts\Zhuque-OFL.txt",
    r"..\fonts\Font-notice.txt",
]
if sorted(paths) != sorted(expected):
    raise SystemExit(f"Unexpected NSIS editor inputs or outputs: {paths}")
print("NSIS editor paths OK (5 inputs, 2 outputs)")
