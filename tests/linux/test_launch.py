"""Replay a disappearing X11 window and default dispatch options without a real display."""
import ast
import os
import socket
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1]))
from script.delivery import catalog


class Launch(unittest.TestCase):
    def test_dispatch_inputs(self):
        args = dict(linux_only="true", linux_rootfs="true", apple_locally="false", tag="")
        for value in ("false", False):
            self.assertEqual(catalog.lane_for("platforms.yml", dict(args, verify_shared_artifacts=value)), "linux-rootfs")
        for extra in ({"verify_shared_artifacts": "true"}, {"unknown": "false"}):
            with self.assertRaises(ValueError):
                catalog.lane_for("platforms.yml", dict(args, **extra))

    def _display_launch_fixture(self, root):
        # Run the actual generated launcher, replacing only its final
        # executable with a fixture that records the argument list.
        source = ast.parse((HERE.parents[1] / 'packaging/linux/build.py').read_text())
        launcher = next(ast.literal_eval(n.value) for n in source.body
                        if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'LAUNCHER' for t in n.targets))
        target = root / 'electron'
        target.write_text('#!/bin/sh\nprintf "%s\\n" "$@"\n')
        target.chmod(0o700)
        path = root / 'launch'
        path.write_text(launcher.replace('/opt/letter-assistant-preview/electron', str(target)))
        path.chmod(0o700)
        env = {k: v for k, v in os.environ.items()
               if k not in {'XDG_RUNTIME_DIR', 'XDG_SESSION_TYPE', 'WAYLAND_DISPLAY', 'WAYLAND_SOCKET', 'DISPLAY'}}
        env.update(XDG_RUNTIME_DIR=str(root), XDG_SESSION_TYPE='wayland')
        def invoke(args=(), overrides=None):
            return subprocess.run([str(path), *args], env={**env, **(overrides or {})},
                                  capture_output=True, text=True, timeout=10)
        def accepted(args, expected, overrides=None):
            r = invoke(args, overrides)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertEqual(r.stdout.splitlines(), ['--class=letter-assistant-preview', *expected])
        def rejected(args, overrides=None):
            r = invoke(args, overrides)
            self.assertEqual(r.returncode, 2, r.stderr)
            self.assertFalse(r.stdout)
        return accepted, rejected

    def test_display_launch_choices(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            accepted, rejected = self._display_launch_fixture(root)
            accepted((), [])
            accepted(('--software-render',), ['--disable-gpu'])
            rejected(('--wayland',))
            (root / 'wayland-0').write_text('not a socket')
            rejected(('--wayland',))
            rejected(('--wayland',), {'XDG_SESSION_TYPE':'x11'})
            rejected(('--wayland',), {'XDG_RUNTIME_DIR':'relative'})
            rejected(('--wayland',), {'WAYLAND_DISPLAY':'../wayland-0'})
            rejected(('--wayland',), {'WAYLAND_SOCKET':'9'})
            rejected(('--wayland',), {'WAYLAND_DISPLAY':'wayland-missing'})
            rejected(('--x11',))
            accepted(('--x11',), ['--ozone-platform=x11'], {'DISPLAY':':99'})
            rejected(('--ozone-platform=wayland',))
            rejected(('--wayland','--x11'))
            rejected(('--no-sandbox',))

    def test_wayland_socket_prerequisite(self):
        # This must use an actual Unix socket, never a fabricated file or flag.
        # It does not test connection, server protocol or a Treeland session.
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            accepted, rejected = self._display_launch_fixture(root)
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as display:
                display.bind(str(root / 'wayland-0'))
                accepted(('--wayland',), ['--ozone-platform=wayland'])
                accepted(('--wayland',), ['--ozone-platform=wayland'], {'WAYLAND_DISPLAY':str(root / 'wayland-0')})
                rejected(('--wayland',), {'XDG_SESSION_TYPE':'x11'})
                rejected(('--wayland',), {'WAYLAND_SOCKET':'9'})

    def test_window(self):
        with tempfile.TemporaryDirectory() as tmp:
            tool = Path(tmp) / "xdotool"
            tool.write_text("""#!/bin/bash
echo "$1" >> "$TRACE"
if [[ $1 == "$FAIL_ON" && ! -e "$TRACE.failed" ]]; then
    touch "$TRACE.failed"
    echo "X Error of failed request: $FAILURE" >&2
    exit 1
fi
case $1 in
    search) printf '7788\\n9911\\n' ;;
    windowfocus) test "$2" = 7788 ;;
    *) exit 2 ;;
esac
""")
            tool.chmod(0o700)
            for op, reason, calls, ok in (
                ("search", "BadWindow", ["search", "search", "windowfocus"], True),
                ("windowfocus", "BadWindow", ["search", "windowfocus"] * 2, True),
                ("search", "BadAccess", ["search"], False),
                ("windowfocus", "BadAccess", ["search", "windowfocus"], False),
            ):
                trace = Path(tmp) / (op + reason)
                env = dict(os.environ, PATH=tmp + os.pathsep + os.environ["PATH"],
                           TRACE=str(trace), FAIL_ON=op, FAILURE=reason)
                result = subprocess.run(["bash", HERE/"focus-editor.sh", "5"], env=env,
                                        capture_output=True, timeout=10)
                self.assertEqual(result.returncode == 0, ok, result.stderr)
                self.assertEqual(trace.read_text().splitlines(), calls)


if __name__ == "__main__":
    unittest.main()
