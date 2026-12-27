"""Single-child accounting for a reviewed PreviewProbe in the isolated Mac VM.

Only PreviewProbe's PID is sampled, never WebContent, GPU or other processes.
The caller must pin the executable and synthetic inputs and use a fresh private
output directory. The environment check prevents accidental local invocation.
"""
import ctypes as c
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import time


_INTERVAL = 0.05
_ENV = dict(GITHUB_ACTIONS="true", GITHUB_REPOSITORY_ID="1494600358",
            RUNNER_ENVIRONMENT="self-hosted", RUNNER_OS="macOS",
            RUNNER_ARCH="ARM64", LETTER_MAC_ISOLATED="1")


# Darwin sys/resource.h rusage_info_v2 and sys/proc_info.h proc_taskinfo.
# Skip unrelated fields, including the separate cumulative child counters.
class _Usage(c.Structure):
    _fields_ = [("uuid", c.c_uint8 * 16), ("unused", c.c_uint64 * 16),
                ("read", c.c_uint64), ("written", c.c_uint64)]


class _Task(c.Structure):
    _fields_ = [("sizes_times", c.c_uint64 * 6), ("events", c.c_int32 * 9),
                ("threads", c.c_int32), ("running_priority", c.c_int32 * 2)]


class _Sampler:
    def __init__(self):
        lib = c.CDLL("/usr/lib/libproc.dylib")
        self.info = lib.proc_pidinfo
        self.info.argtypes = [c.c_int, c.c_int, c.c_uint64, c.c_void_p, c.c_int]
        self.info.restype = c.c_int
        self.usage = getattr(lib, "proc_pid_rusage", None)
        if self.usage is not None:
            self.usage.argtypes = [c.c_int, c.c_int, c.c_void_p]
            self.usage.restype = c.c_int
        self.task, self.disk = _Task(), _Usage()
        self.threads = 0
        self.read = self.written = None

    def sample(self, pid):
        size = c.sizeof(self.task)
        if self.info(pid, 4, 0, c.byref(self.task), size) == size:  # PROC_PIDTASKINFO
            self.threads = max(self.threads, self.task.threads)
        if self.usage is not None and self.usage(pid, 2, c.byref(self.disk)) == 0:  # RUSAGE_INFO_V2
            # Cumulative, not deltas. A final race with exit must not erase a sample.
            self.read, self.written = self.disk.read, self.disk.written


def _run(command, timeout, sampler):
    start = time.monotonic()
    with subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL) as child:
        try:
            while child.poll() is None:
                # poll has not reaped this child, so the PID cannot be reused.
                sampler.sample(child.pid)
                remaining = timeout - (time.monotonic() - start)
                if remaining <= 0:
                    raise TimeoutError("PreviewProbe timeout")
                time.sleep(min(_INTERVAL, remaining))
        finally:
            if child.returncode is None:
                child.kill()
                child.wait()
        wall = (time.monotonic() - start) * 1000
        if child.returncode:
            raise RuntimeError(f"PreviewProbe exit {child.returncode}")
        return wall


def _metrics(path, wall, sampler):
    if path.is_symlink() or not path.is_file():
        raise RuntimeError("PreviewProbe report missing")
    report = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(report, dict) and report.get("failure") is True:
        code, stage = report.get("checkId"), report.get("stage")
        if type(code) is int and 0 <= code <= 21 and stage in ("setup", "1p", "10p", "50p", "100p"):
            raise RuntimeError(f"PreviewProbe check {code} {stage}")
    if (not isinstance(report, dict) or report.get("hosted") is not True
            or report.get("runnerEnvironment") != "self-hosted"
            or report.get("failure") or report.get("passed", True) is not True):
        raise RuntimeError("PreviewProbe did not complete")
    cpu = [report.get(key) for key in ("hostCpuUserMs", "hostCpuSystemMs")]
    rss = report.get("probeHostMaxRssBytes")
    if (not all(type(v) in (float, int) and math.isfinite(v) and v >= 0 for v in cpu)
            or not math.isfinite(sum(cpu)) or sum(cpu) <= 0 or type(rss) is not int or rss <= 0
            or wall <= 0 or sampler.threads <= 0):
        raise RuntimeError("PreviewProbe incomplete resource counters")
    return dict(wallMs=wall, cpuMs=sum(cpu), peakRssBytes=rss, readBytes=sampler.read,
                writeBytes=sampler.written, threadsPeak=sampler.threads,
                scope="PreviewProbe PID only, excludes WebKit helpers",
                wallSource="monotonic launch to observed exit",
                cpuRssSource="Darwin RUSAGE_SELF at probe report, user+system, ru_maxrss bytes",
                ioSource="last sampled cumulative disk I/O, RUSAGE_INFO_V2, null if unavailable",
                threadsSource="sampled peak PROC_PIDTASKINFO", sampleIntervalMs=int(_INTERVAL * 1000))


def measure(command, result_path, timeout=300):
    """Return and write sanitized counters. Never overwrite prior evidence."""
    if sys.platform != "darwin" or any(os.getenv(k) != v for k, v in _ENV.items()):
        raise RuntimeError("Isolated Mac Actions runner required")
    if (not isinstance(command, (tuple, list)) or len(command) != 4
            or not isinstance(result_path, Path) or not result_path.name.endswith(".resources.json")
            or type(timeout) not in (float, int) or not math.isfinite(timeout) or timeout <= 0):
        raise ValueError("Invalid PreviewProbe invocation")
    try:
        output = Path(command[-1])
        if (not output.is_absolute() or output == result_path.absolute()
                or any(os.path.lexists(p) for p in (output, result_path))):
            raise ValueError("Fresh output paths required")
        sampler = _Sampler()
        wall = _run(command, timeout, sampler)
        metrics = _metrics(output, wall, sampler)
        with result_path.open("x", encoding="utf-8") as stream:
            stream.write(json.dumps(metrics, allow_nan=False) + "\n")
        return metrics
    except TimeoutError:
        raise TimeoutError("PreviewProbe timeout") from None
    except (OSError, ValueError, TypeError, OverflowError, RecursionError, AttributeError):
        # Filenames, argv, probe messages and malformed JSON must not enter CI logs.
        raise RuntimeError("PreviewProbe launch, sampling or output error") from None
