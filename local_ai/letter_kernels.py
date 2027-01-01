"""Fixed-path ABI for optional native loops. No runtime builds or library search."""
from array import array
import ctypes as ct
from pathlib import Path
import sys


def _open():
    base = Path(__file__).resolve().parent
    name = {"darwin": "libLetterKernels.dylib", "linux": "libLetterKernels.so",
            "win32": "LetterKernels.dll"}.get(sys.platform)
    if not name or array("I").itemsize != 4 or array("d").itemsize != 8:
        return None
    # A packaged worker must not consult a developer checkout or cwd.
    if base.name == "Resources" and base.parent.name == "Contents":
        folder = base.parent / "Frameworks"
    else:
        folder = base / "native" / "build"
    path = folder / name
    try:
        if not path.is_file() or path.resolve() != path:
            return None
        api = ct.CDLL(str(path))
        api.letter_abi.argtypes = ()
        api.letter_abi.restype = ct.c_uint32
        if api.letter_abi() != 2:
            return None
        api.letter_order.argtypes = (ct.c_void_p, ct.c_void_p, ct.c_uint32)
        api.letter_order.restype = ct.c_int
        api.letter_terms.argtypes = (ct.c_wchar_p, ct.c_uint32, ct.POINTER(ct.c_wchar_p),
                                     ct.c_uint32, ct.POINTER(ct.c_ubyte), ct.c_int)
        api.letter_terms.restype = ct.c_int
        api.letter_weights.argtypes = (ct.c_void_p, ct.c_uint32, ct.POINTER(ct.c_ubyte),
                                       ct.c_uint32, ct.POINTER(ct.c_uint32), ct.c_uint32)
        api.letter_weights.restype = ct.c_int
        api.letter_dot512.argtypes = (ct.c_void_p, ct.c_void_p, ct.c_int)
        api.letter_dot512.restype = ct.c_double
        return api
    except (OSError, AttributeError):
        return None


api = _open()


def order(tokens, scores):
    if api is None or not (0 < len(tokens) == len(scores) <= 256):
        return None
    try:
        ids = array("I", tokens)
        values = array("d", scores)
    except (OverflowError, ValueError, TypeError):
        return None
    # Both arrays are private copies; the C++ call may release the GIL.
    if len(ids) == len(values) and api.letter_order(ids.buffer_info()[0], values.buffer_info()[0], len(ids)):
        return ids
    return None


class Terms:
    """Own only a validated public table. No prefix, query or document cache."""
    def __init__(self, rows):
        self.rows = tuple(rows)
        self.table = (ct.c_wchar_p * len(rows))(*rows)

    def match(self, text, overlaps=False):
        if not 0 < len(text) <= 240 or len(self.rows) > 4096:
            return None
        result = (ct.c_ubyte * len(self.rows))()
        if api.letter_terms(text, len(text), self.table, len(self.rows), result, overlaps):
            return bytes(result)
        return None


class Weights:
    """Compile public cue containment once. No query results are cached."""
    def __init__(self, ids, rows):
        self.ids = ids
        self.names = tuple(rows)
        self.cells = array("I")
        for weights, action in rows.values():
            words = sorted(weights, key=ids.__getitem__)  # longest, then lexical
            literals = [i for word, i in ids.items() if word in action]
            self.cells.extend((len(words), len(literals)))
            for i, word in enumerate(words):
                larger = sum(1 << j for j in range(i) if word in words[j])
                self.cells.extend((ids[word], weights[word], larger & 0xffffffff, larger >> 32))
            self.cells.extend(literals)

    def scores(self, hints):
        present = (ct.c_ubyte * len(self.ids))()
        for word in hints:
            if not isinstance(word, str):
                return None
            i = self.ids.get(word)
            if i is None or present[i]:
                return None
            present[i] = 1
        result = (ct.c_uint32 * len(self.names))()
        address, count = self.cells.buffer_info()
        if api.letter_weights(address, count, present, len(present), result, len(result)):
            return dict(zip(self.names, result))
        return None


def scorer(query):
    # Only CPython's two known float sum algorithms are supported. The
    # caller validates shape and normalisation before selecting this path.
    if (api is None or len(query) != 512 or sys.implementation.name != "cpython"
            or not (3, 9) <= sys.version_info[:2] <= (3, 15)):
        return None
    q = array("d", query)
    compensated = sys.version_info >= (3, 12)
    def dot(vector):
        v = array("d", vector)
        if len(q) != 512 or len(v) != 512:
            raise ValueError("expected a 512-component vector")
        return api.letter_dot512(q.buffer_info()[0], v.buffer_info()[0], compensated)
    return dot
