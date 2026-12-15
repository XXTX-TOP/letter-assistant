"""Pinned test files shared by offline reads and the opt-in Word PDF recorder."""
import hashlib
import io
import zipfile

# Bind every part, including relationships, settings, images, and the edited XML.
# ZIP timestamps and choice of compression are immaterial. Never open an
# arbitrary path in Word or trust the sample's name / text alone.
SAMPLES = {
    "one-original": "12bf71f00479354e5e666ec4cb10c11f91197efdc6a94509a21c60a5120b38f2",
    "one-edited": "1fe3ec567553fbfe708ec8a7d02c8dac5dca816338c42576641e7babdf2a1533",
    "four-original": "f120f0e0c91f1cdaaf33e82de195f45ceaab1804c9a486ce816d29752f596069",
    "four-edited": "253d9c8f8e90a85a68f670ff0b9f06521b16c709a6166bbf6a09370dd8f70e00",
}


def checked_sample(key, path):
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 512000:
        raise ValueError("Expected the small local reference file")
    data = path.read_bytes()
    digest = hashlib.sha256()
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        if (len(z.infolist()) > 16 or len(set(z.namelist())) != len(z.namelist())
                or sum(n.file_size for n in z.infolist()) > 1000000):
            raise ValueError("Unexpected synthetic package")
        for name in sorted(z.namelist()):
            digest.update(name.encode() + b"\0" + hashlib.sha256(z.read(name)).digest())
    if digest.hexdigest() != SAMPLES[key]:
        raise ValueError("Wrong synthetic reference. Word was not called.")
    return data
