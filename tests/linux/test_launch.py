"""Replay a disappearing X11 window and default dispatch options without a real display."""
import os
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
