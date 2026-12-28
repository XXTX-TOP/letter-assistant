"""Private offline execution guard. Restrict this process and inherited threads only."""
import ctypes, errno, runpy, socket, sys
lib=ctypes.CDLL("libseccomp.so.2")
lib.seccomp_init.argtypes=[ctypes.c_uint32];lib.seccomp_init.restype=ctypes.c_void_p
lib.seccomp_syscall_resolve_name.argtypes=[ctypes.c_char_p];lib.seccomp_syscall_resolve_name.restype=ctypes.c_int
lib.seccomp_rule_add.argtypes=[ctypes.c_void_p,ctypes.c_uint32,ctypes.c_int,ctypes.c_uint];lib.seccomp_rule_add.restype=ctypes.c_int
lib.seccomp_load.argtypes=[ctypes.c_void_p];lib.seccomp_load.restype=ctypes.c_int
lib.seccomp_release.argtypes=[ctypes.c_void_p]
ctx=lib.seccomp_init(0x7fff0000)
assert ctx
try:
    for name in ("socket","socketpair","connect","bind","sendto","sendmsg","sendmmsg","accept","accept4","listen","io_uring_setup"):
        call=lib.seccomp_syscall_resolve_name(name.encode())
        if call>=0: assert lib.seccomp_rule_add(ctx,0x00050000|errno.EPERM,call,0)==0,name
    assert lib.seccomp_load(ctx)==0
finally:
    lib.seccomp_release(ctx)
try:
    socket.socket(socket.AF_INET,socket.SOCK_STREAM)
except OSError as e:
    assert e.errno==errno.EPERM
else:
    raise RuntimeError("offline guard ineffective")
print("PASS process kernel network socket denied",flush=True)
script=sys.argv[1];sys.argv=sys.argv[1:];runpy.run_path(script,run_name="__main__")
