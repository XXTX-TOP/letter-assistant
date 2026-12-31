"""Synthetic resource tests. No executable, VM or live process sampling."""
import ctypes as c
import json
import os
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest.mock import MagicMock, patch

module = runpy.run_path(str(Path(__file__).with_name("resources.py")))
measure = module["measure"]


class ResourcesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.output = Path(tmp.name) / "private.json"
        self.side = self.output.with_suffix(".resources.json")
        self.command = ["private-probe", "private.html", "appkit.js", self.output]
        self.report = dict(hosted=True, runnerEnvironment="self-hosted", hostCpuUserMs=7.25,
                           hostCpuSystemMs=2, probeHostMaxRssBytes=4000, text="private")
        self.lib = MagicMock()
        self.popen = MagicMock()
        self.child = self.popen.return_value.__enter__.return_value
        self.child.pid = 111
        self.child.returncode = None
        self.child.poll.side_effect = self.poll
        self.polls = 0
        self.lib.proc_pidinfo.side_effect = self.task
        self.lib.proc_pid_rusage.side_effect = self.io
        for p in (patch.dict(os.environ, module["_ENV"]), patch("sys.platform", "darwin"),
                  patch("ctypes.CDLL", return_value=self.lib), patch("subprocess.Popen", self.popen),
                  patch("time.sleep"), patch("time.monotonic", side_effect=[0, 0.001, 0.051, 0.101])):
            p.start()
            self.addCleanup(p.stop)

    def poll(self):
        self.polls += 1
        if self.polls == 3:
            self.output.write_text(json.dumps(self.report), encoding="utf-8")
            self.child.returncode = 0
        return self.child.returncode

    def task(self, pid, flavor, arg, buf, size):
        self.assertEqual((pid, flavor, arg, size), (111, 4, 0, 96))
        c.c_int32.from_address(c.cast(buf, c.c_void_p).value + 84).value = 9 - self.polls
        return size

    def io(self, pid, flavor, buf):
        self.assertEqual((pid, flavor, c.sizeof(module["_Usage"])), (111, 2, 160))
        data = (c.c_uint64 * 20).from_address(c.cast(buf, c.c_void_p).value)
        data[17:20] = (9999, self.polls * 200, 0)
        return 0

    def test_metrics(self):
        result = measure(self.command, self.side)
        self.assertEqual(json.loads(self.side.read_text()), result)
        self.assertNotIn("private", self.side.read_text())
        for key, value in dict(peakRssBytes=4000, cpuMs=9.25, threadsPeak=8, wallMs=101,
                               readBytes=400, writeBytes=0).items():
            self.assertEqual(result[key], value)
        for stream in ("stdin", "stdout", "stderr"):
            self.assertEqual(self.popen.call_args.kwargs[stream], module["subprocess"].DEVNULL)

    def test_denied_disk(self):
        self.lib.proc_pid_rusage.side_effect = [-1, -1]
        result = measure(self.command, self.side)
        self.assertIsNone(result["readBytes"])
        self.assertIsNone(result["writeBytes"])

    def test_no_thread_samples(self):
        self.lib.proc_pidinfo.side_effect = [0, 0]
        with self.assertRaises(RuntimeError):
            measure(self.command, self.side)
        self.assertFalse(self.side.exists())

    def test_invalid_cpu(self):
        self.report["hostCpuSystemMs"] = float("nan")
        with self.assertRaises(RuntimeError):
            measure(self.command, self.side)
        self.assertFalse(self.side.exists())

    def test_timeout_reaps(self):
        with self.assertRaises(TimeoutError):
            measure(self.command, self.side, timeout=0.01)
        self.child.kill.assert_called_once_with()
        self.child.wait.assert_called_once_with()
        self.assertFalse(self.side.exists())

    def test_nonzero_preserves_evidence(self):
        self.child.returncode = 4
        with self.assertRaisesRegex(RuntimeError, "^PreviewProbe exit 4$"):
            measure(self.command, self.side)
        self.assertFalse(self.side.exists())

    def test_stale(self):
        self.output.write_text("private", encoding="utf-8")
        with self.assertRaises(RuntimeError):
            measure(self.command, self.side)
        self.popen.assert_not_called()
        self.assertEqual(self.output.read_text(), "private")

    def test_launch_redacted(self):
        self.popen.side_effect = OSError("private")
        with self.assertRaises(RuntimeError) as error:
            measure(self.command, self.side)
        self.assertNotIn("private", str(error.exception))

    def test_no_local(self):
        os.environ.pop("LETTER_MAC_ISOLATED")
        with self.assertRaises(RuntimeError):
            measure(self.command, self.side)
        self.popen.assert_not_called()


if __name__ == "__main__":
    unittest.main()
