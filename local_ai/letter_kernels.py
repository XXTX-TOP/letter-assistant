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
    if path.resolve() != path or not path.is_file():
        return None
    try:
        api = ct.CDLL(str(path))
        api.letter_abi.argtypes = ()
        api.letter_abi.restype = ct.c_uint32
        if api.letter_abi() != 1:
            return None
        api.letter_order.argtypes = (ct.c_void_p, ct.c_void_p, ct.c_uint32)
        api.letter_order.restype = ct.c_int
        api.letter_terms.argtypes = (ct.c_wchar_p, ct.c_uint32, ct.POINTER(ct.c_wchar_p),
                                     ct.c_uint32, ct.POINTER(ct.c_ubyte), ct.c_int)
        api.letter_terms.restype = ct.c_int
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
