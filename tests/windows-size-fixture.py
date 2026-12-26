"""Issue WM_SIZE only to the visible Edge process under test in a hosted VM."""
import ctypes
from ctypes import wintypes as win
import os
from pathlib import Path
import sys

if (sys.platform != "win32" or os.getenv("RUNNER_ENVIRONMENT") != "github-hosted"
        or os.getenv("GITHUB_ACTIONS") != "true"):
    sys.exit("requires an isolated GitHub-hosted Windows VM")

pid, target_w, target_h = map(int, sys.argv[1:])
if pid <= 0 or not (700 <= target_w <= 2300 and 450 <= target_h <= 1650):
    sys.exit("unexpected window or requested bounds")

user = ctypes.WinDLL("user32", use_last_error=True)
kernel = ctypes.WinDLL("kernel32", use_last_error=True)
user.SetProcessDPIAware()
callback = ctypes.WINFUNCTYPE(win.BOOL, win.HWND, win.LPARAM)
user.EnumWindows.argtypes = [callback, win.LPARAM]
user.GetWindowThreadProcessId.argtypes = [win.HWND, ctypes.POINTER(win.DWORD)]
user.GetClassNameW.argtypes = [win.HWND, win.LPWSTR, ctypes.c_int]
user.IsWindowVisible.argtypes = [win.HWND]
user.GetWindowRect.argtypes = [win.HWND, ctypes.POINTER(win.RECT)]
user.SetWindowPos.argtypes = [win.HWND, win.HWND, ctypes.c_int, ctypes.c_int,
                              ctypes.c_int, ctypes.c_int, win.UINT]
kernel.OpenProcess.argtypes = [win.DWORD, win.BOOL, win.DWORD]
kernel.OpenProcess.restype = win.HANDLE
kernel.QueryFullProcessImageNameW.argtypes = [win.HANDLE, win.DWORD, win.LPWSTR, ctypes.POINTER(win.DWORD)]
kernel.CloseHandle.argtypes = [win.HANDLE]
matches = []


@callback
def eligible(hwnd, _):
    owner = win.DWORD()
    user.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
    if owner.value == pid and user.IsWindowVisible(hwnd):
        kind = ctypes.create_unicode_buffer(100)
        user.GetClassNameW(hwnd, kind, len(kind))
        if kind.value == "Chrome_WidgetWin_1":
            matches.append(hwnd)
    return True


# Edge's DevTools resize command clamps to the VM monitor. SetWindowPos allows
# a larger window without changing display settings or emulating a viewport.
handle = kernel.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
if not handle:
    raise ctypes.WinError(ctypes.get_last_error())
try:
    path = ctypes.create_unicode_buffer(32768)
    length = win.DWORD(len(path))
    if not kernel.QueryFullProcessImageNameW(handle, 0, path, ctypes.byref(length)):
        raise ctypes.WinError(ctypes.get_last_error())
    if Path(path.value).name.lower() != "msedge.exe":
        sys.exit("unexpected browser executable")
    if not user.EnumWindows(eligible, 0) or len(matches) != 1:
        sys.exit(f"expected exactly one visible Edge test window, got {len(matches)}")
    hwnd = matches[0]
    # Keep the z-order and focus untouched.
    if not user.SetWindowPos(hwnd, None, 0, 0, target_w, target_h, 0x0014):
        raise ctypes.WinError(ctypes.get_last_error())
    rect = win.RECT()
    if not user.GetWindowRect(hwnd, ctypes.byref(rect)):
        raise ctypes.WinError(ctypes.get_last_error())
    print("Windows native outer bounds", rect.right - rect.left, rect.bottom - rect.top)
finally:
    kernel.CloseHandle(handle)
