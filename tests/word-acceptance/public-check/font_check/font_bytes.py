"""Read one embedded font in memory, reusing the product's TrueType checks."""
from hashlib import sha256
import importlib.util
from pathlib import Path
import re
import struct

_ROOT = Path(__file__).resolve().parents[4]
_SPEC = importlib.util.spec_from_file_location(
    "_letter_font_checks", _ROOT / "skills/work-contact-letter/scripts/verify.py")
base = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(base)
KNOWN = {name: pair[1] for name, pair in base._LICENSED.items()}
ALIASES = {s.casefold(): key.casefold() for key, s in base._FAMILY.items()}
GUID = re.compile(r"\{[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}\}")


def family(value):
    key = value.strip().casefold()
    return ALIASES.get(key, key)


def require(ok, code):
    if not ok:
        raise ValueError(code)


def decode(data, guid):
    require(GUID.fullmatch(guid or "") and len(data) >= 32, "font.key")
    key = bytes.fromhex(guid[1:-1].replace("-", ""))[::-1]
    buf = bytearray(data)
    for i in range(32):
        buf[i] ^= key[i % 16]
    return buf


def identities(raw):
    # Read family names before comparing to w:name. A wrong association must
    # report which bytes were present, not just a generic parser exception.
    require(len(raw) >= 12 and raw[:4] == b"\0\1\0\0", "font.notTrueType")
    n = struct.unpack_from(">H", raw, 4)[0]
    require(0 < n <= 1024 and len(raw) >= 12+16*n, "font.directory")
    tables = [struct.unpack_from(">4sIII", raw, 12+16*i) for i in range(n)]
    names = [t for t in tables if t[0] == b"name"]
    require(len(names) == 1, "font.nameTable")
    _, _, at, length = names[0]
    require(6 <= length <= 2**20 and at+length <= len(raw), "font.nameBounds")
    data = memoryview(raw)[at:at+length]
    version, count, start = struct.unpack_from(">3H", data)
    require(version in (0, 1) and 6+12*count <= start <= length, "font.nameRecords")
    result = {1:set(), 16:set(), 6:set(), 2:set(), 17:set()}
    for i in range(count):
        platform, _, _, kind, size, off = struct.unpack_from(">6H", data, 6+12*i)
        if kind not in result or platform not in (0, 3):
            continue
        require(start+off+size <= length and size <= 512, "font.nameBounds")
        value = bytes(data[start+off:start+off+size]).decode("utf-16-be").strip()
        require(value and not re.search(r"[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]", value),
                "font.nameInvalid")
        result[kind].add(value)
    require(result[1] or result[16], "font.noFamily")
    return result


class Face:
    def __init__(self, data, label, variant, subset, pinned):
        ids = identities(data)
        names = sorted(ids[1] | ids[16])
        sha = sha256(data).hexdigest()
        self.info = {"families":names, "postScript":sorted(ids[6]),
                     "subfamilies":sorted(ids[2] | ids[17]),
                     "bytes":len(data), "sha256":sha, "subsetDeclared":subset}
        self.errors = []
        self._checked = {}
        # A PostScript name, an altName, or a substring is not a family match.
        key = family(label)
        if not any(key == family(name) for name in names):
            self.errors.append("font.familyMismatch")
        canonical = next((n for n in names if n in KNOWN), names[0])
        reference = pinned.get(key)
        if reference and sha != reference:
            self.errors.append("font.digestMismatch")
        if not subset and canonical in KNOWN and sha != KNOWN[canonical]:
            self.errors.append("font.releaseMismatch")
        if subset and sha in KNOWN.values():
            self.errors.append("font.falseSubset")
        self.info["pinned"] = sha == reference or (not subset and sha == KNOWN.get(canonical))
        try:
            self.tables = base._tables(data, canonical, subset)
            # The shared verifier normally validates a released subset by
            # rebuilding it. Here no font program is executed; require a pin
            # to certify its origin, and separately inspect its checksums.
            if canonical in KNOWN and sha != KNOWN[canonical]:
                require(base._checksum(data) == 0xb1b0afba, "font.checksum")
            os2, head = self.tables[b"OS/2"], self.tables[b"head"]
            self.info["fsType"] = int.from_bytes(os2[8:10],"big")
            require(len(os2) >= 64, "font.styleBits")
            flags = int.from_bytes(os2[62:64], "big")
            mac = int.from_bytes(head[44:46], "big")
            bold, italic = bool(flags & 32), bool(flags & 1)
            self.info["style"] = ("boldItalic" if bold and italic else "bold" if bold else
                                  "italic" if italic else "regular")
            if (bold,italic) != (bool(mac & 1),bool(mac & 2)) or self.info["style"] != variant:
                self.errors.append("font.faceMismatch")
            base._verify_glyphs(self.tables, set(), canonical)
        except (ValueError,struct.error,IndexError,OverflowError):
            self.errors.append("font.invalidTables")
            self.tables = None

    def coverage(self, points):
        """Batch first. Partition only a failing set, with bounded diagnostics."""
        if not self.tables:
            return None
        work = 0

        def visit(group):
            nonlocal work
            if not group or work >= 96:
                return
            work += 1
            try:
                base._verify_glyphs(self.tables, group, "face")
            except ValueError as error:
                if "字形覆盖不足" not in str(error):
                    raise
                if len(group) == 1:
                    self._checked[group[0]] = False
                else:
                    middle = len(group)//2
                    visit(group[:middle])
                    visit(group[middle:])
            else:
                self._checked.update(dict.fromkeys(group, True))

        try:
            visit(sorted(set(points)-self._checked.keys()))
        except (ValueError,struct.error,IndexError,OverflowError):
            return None
        missing = sorted(cp for cp in points if self._checked.get(cp) is False)
        return {"tested":sum(cp in self._checked for cp in points),
                "missing":["U+%04X" % cp for cp in missing[:32]],
                "missingCount":len(missing), "complete":all(cp in self._checked for cp in points)}
