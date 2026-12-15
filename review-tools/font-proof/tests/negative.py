"""A negative DOCX control made only from this test's public OFL output."""
import io
import sys
from pathlib import Path
from zipfile import ZIP_STORED, ZipFile

output = io.BytesIO()
with ZipFile(Path(sys.argv[1])/"control.docx") as source, ZipFile(output, "w", ZIP_STORED) as dest:
    for member in source.infolist():
        data = source.read(member)
        if member.filename == "word/document.xml":
            # One of the title run's script declarations no longer agrees.
            token = b'w:ascii="Letter Song"'
            assert token in data
            data = data.replace(token, b'w:ascii="Songti SC"')
        if member.filename == "word/fontTable.xml":
            # The payload is the same but the declared key will not decode it.
            token = b'1E66E4F0-2C57-43A5-BFEC-6071388A3391'
            assert token in data
            data = data.replace(token, b'00000000-0000-0000-0000-000000000000')
        dest.writestr(member.filename, data)
sys.stdout.buffer.write(output.getvalue())
