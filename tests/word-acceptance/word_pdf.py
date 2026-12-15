"""Render one pinned, synthetic DOCX via Mac Word. Does not install an add-in."""
import argparse
import hashlib
import json
import plistlib
import subprocess
import tempfile
import uuid
from pathlib import Path

from pinned_docx import SAMPLES, checked_sample


SCRIPT = r"""
on run args
  set baseName to item 2 of args
  set inputRef to POSIX file ((item 1 of args) & "/" & baseName) as alias
  set originalPath to inputRef as text
  set dest to (POSIX file ((item 1 of args) & "/proof.pdf")) as text
  set ours to false
  set phase to "open"
  tell application id "com.microsoft.Word"
    with timeout of 45 seconds
      if exists document baseName then error "Duplicate"
      try
        open inputRef read only true add to recent files false confirm conversions false repair false
        repeat 50 times
          try
            set d to document baseName
            if (full name of d) as text is not originalPath then error "Unexpected path"
            set ours to true
            exit repeat
          on error number -1728
            delay 0.1
          end try
        end repeat
        if not ours then error "Sample unavailable"
        try
          set w to window 1 of d
          if ((full name of document of w) as text) is originalPath then set visible of w to false
        end try
        set phase to "repaginate"
        repaginate d
        set n to compute statistics d statistic statistic pages
        set pieces to {n as text}
        set phase to "sign-off"
        set textEnd to end of content of text object of d
        set signRange to text object of last paragraph of (text object of d)
        set p1 to start of content of signRange
        set p2 to (end of content of signRange) - 2
        if p1 < 0 or p2 < p1 or p2 > textEnd then error "No signature"
        set phase to "sign-off pages"
        repeat with mark in {p1, p2}
          set pt to mark as integer
          set span to create range d start pt end pt
          set end of pieces to (get range information span information type active end page number) as text
        end repeat
        set phase to "images"
        set wholeStory to create range d start 0 end textEnd
        set graphicList to inline shapes of wholeStory
        repeat with art in graphicList
          set artRange to text object of art
          set offsetA to start of content of artRange
          set artPage to (get range information artRange information type active end page number) as integer
          set end of pieces to (offsetA as text) & ":" & (artPage as text)
        end repeat
        if ((full name of d) as text) is not originalPath then error "Sample changed"
        set phase to "save PDF"
        save as d file name dest file format format PDF add to recent files false
        set phase to "close"
        if exists document baseName then
          if ((full name of document baseName) as text) is originalPath then close document baseName saving no
        end if
        set AppleScript's text item delimiters to ","
        set replyText to pieces as text
        set AppleScript's text item delimiters to ""
        return replyText
      on error messageText number errCode
        if ours then
          try
            if ((full name of document baseName) as text) is originalPath then close document baseName saving no
          end try
        end if
        error ("Synthetic Word export failed at " & phase) number errCode
      end try
    end timeout
  end tell
end run
"""


def render(root, key, output):
    data = checked_sample(key, root / "samples" / (key + ".docx"))
    pdf, receipt = output / (key + ".pdf"), output / (key + "-word.json")
    output.mkdir(parents=True, exist_ok=True)
    if pdf.exists() or receipt.exists():
        raise FileExistsError("Choose a fresh output directory to preserve the previous proof")
    version = plistlib.loads(Path("/Applications/Microsoft Word.app/Contents/Info.plist")
                             .read_bytes())["CFBundleShortVersionString"]
    container = Path.home() / "Library/Containers/com.microsoft.Word/Data/Documents"
    with tempfile.TemporaryDirectory(prefix="LA-synthetic-", dir=container) as tmp:
        copy = Path(tmp) / ("LA-" + uuid.uuid4().hex + ".docx")
        copy.write_bytes(data)
        result = subprocess.run(["/usr/bin/osascript", "-", tmp, copy.name], input=SCRIPT,
                                text=True, capture_output=True, timeout=85)
        if result.returncode:
            raise RuntimeError(result.stderr.strip()[:300])
        if copy.read_bytes() != data:
            raise ValueError("Word modified the read-only copy")
        payload = (Path(tmp) / "proof.pdf").read_bytes()
        if not payload.startswith(b"%PDF-") or b"%%EOF" not in payload[-1024:]:
            raise ValueError("Missing or incomplete PDF")
    count, first, last, *images = result.stdout.strip().split(",")
    record = {
        "sample": key, "engine": "Microsoft Word for Mac", "version": version,
        "scope": "Read-only copy, repagination and export. No add-in was mounted by this step.",
        "docxSHA256": hashlib.sha256(data).hexdigest(), "partsSHA256": SAMPLES[key],
        "pdfSHA256": hashlib.sha256(payload).hexdigest(), "wordPages": int(count),
        "signStartEndPages": [int(first), int(last)],
        "inlineShapeOffsetPages": sorted([int(v) for v in pair.split(":")] for pair in images),
    }
    expected = 5 if key.startswith("four-") else 1
    if len(record["inlineShapeOffsetPages"]) != expected:
        raise ValueError("Word returned incomplete image positions, comparison unavailable")
    with pdf.open("xb") as stream:
        stream.write(payload)
    with receipt.open("x", encoding="utf-8") as stream:
        json.dump(record, stream, indent=2)
    print(key, version, "Word pages", count, "signature", first, last,
          "inline shapes", record["inlineShapeOffsetPages"], "PDF bytes", len(payload))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("sample", choices=sorted(SAMPLES))
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--isolated-word", action="store_true",
                        help="Explicitly run on an approved, separate Mac Word test account")
    args = parser.parse_args()
    if not args.isolated_word:
        parser.error("Use offline verification here. Real rendering requires a separate Word test environment.")
    render(args.root, args.sample, args.out)
