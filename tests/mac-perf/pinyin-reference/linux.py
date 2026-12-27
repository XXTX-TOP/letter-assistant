"""Disposable Ubuntu-only librime probe, temporary deployment, no host IME data."""
import hashlib
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent
SHARED = Path("/usr/share/rime-data")
SCHEMA = "luna_pinyin_simp"
ENV = {"PATH": "/usr/bin:/bin", "LC_ALL": "C.UTF-8"}


def check(ok, msg):
    if not ok:
        raise ValueError(msg)


def parse(stdout, keys):
    lines = stdout.splitlines()
    check(len(lines) == len(keys)+1, "missing or extra record")
    what, version = lines[0].split("\t")
    check(what == "version" and version and version != "(null)", "missing library version")
    steps = []
    for i, line in enumerate(lines[1:], 1):
        index, count, exact, either, key_ns, read_ns = map(int, line.split("\t"))
        check(index == i and min(key_ns, read_ns, count) >= 0, "invalid index or time")
        check(0 <= exact <= min(count, 5) and 0 <= either <= min(count, 5), "invalid rank")
        check(not exact or 0 < either <= exact, "inconsistent rank")
        steps.append(dict(prefix=keys[:i], firstPageCount=count, exactSimplified=exact or None,
                          sameWordEitherScript=either or None, keyNs=key_ns, contextNs=read_ns))
    check(steps and steps[-1]["firstPageCount"] > 0, "empty final page")
    return version, steps


def require_file(path):
    check(path.is_file() and path.stat().st_size > 0, f"missing/empty: {path}")


def installed(path):
    require_file(path)
    check(path.resolve(strict=True) == path, f"indirect package path: {path}")
    for node in (path, *path.parents):
        info = node.stat()
        check(info.st_uid == 0 and not info.st_mode & 0o022,
              f"unsafe package path {node}: uid={info.st_uid}, mode={info.st_mode & 0o7777:o}")
    owner = subprocess.check_output(["/usr/bin/dpkg-query", "-S", str(path)], env=ENV,
                                    text=True, timeout=10).split(":")[0]
    check(owner.startswith(("rime-", "librime", "libopencc")), f"unexpected package: {owner}")
    pkg = subprocess.check_output(["/usr/bin/dpkg-query", "-W", "-f=${Package}=${Version}", owner],
                                  env=ENV, text=True, timeout=10)
    return dict(package=pkg, sha256=hashlib.sha256(path.read_bytes()).hexdigest())


def isolated(path):
    return dict(ENV, HOME=str(path), TMPDIR=str(path), XDG_CONFIG_HOME=str(path),
                XDG_DATA_HOME=str(path), XDG_CACHE_HOME=str(path))


def verify_simplified(steps):
    last = steps[-1]
    check(last["exactSimplified"] and last["exactSimplified"] == last["sameWordEitherScript"],
          "simplified control failed: check OpenCC and zh_simp")


def run():
    check(sys.platform == "linux" and os.getenv("GITHUB_ACTIONS") == "true"
          and os.getenv("RUNNER_ENVIRONMENT") == "github-hosted"
          and os.getenv("RUNNER_OS") == "Linux", "requires GitHub-hosted Linux")
    osinfo = platform.freedesktop_os_release()
    check((osinfo["ID"], osinfo["VERSION_ID"]) == ("ubuntu", "24.04"), "requires Noble")
    check(os.geteuid() != 0, "run as an unprivileged user")
    files = [SHARED / name for name in (
        "default.yaml", "essay.txt", "luna_pinyin.schema.yaml", "luna_pinyin_simp.schema.yaml",
        "build/luna_pinyin_simp.schema.yaml",
        "build/luna_pinyin_simp.prism.bin", "build/luna_pinyin.table.bin",
        "build/stroke.schema.yaml", "build/stroke.reverse.bin")]
    files += [Path("/usr/include/rime_api.h"), Path("/usr/bin/rime_deployer"),
              Path("/usr/share/opencc/t2s.json")]
    inputs = {str(p): installed(p) for p in files}
    check("zh_simp" in (SHARED/"luna_pinyin_simp.schema.yaml").read_text(encoding="utf8"),
          "unexpected switch mapping")
    rows = (ROOT/"examples.tsv").read_text(encoding="utf8").splitlines()
    check(len(rows) == 6, "unexpected sample count")
    samples = {}
    with tempfile.TemporaryDirectory(prefix="la-luna-", dir="/tmp") as folder:
        d = Path(folder)
        env = isolated(d)
        subprocess.run(["/usr/bin/cc", "-O2", "-std=c11", "-Wall", "-Wextra", "-Werror",
                        str(ROOT/"probe.c"), "-lrime", "-o", "probe"], cwd=d, env=env,
                       check=True, timeout=30)
        # Shared packages are read-only. Never require a system build/default.yaml.
        seed, stage = d/"seed", d/"stage"
        seed.mkdir()
        stage.mkdir()
        (seed/"default.custom.yaml").write_text(
            f"patch:\n  schema_list:\n    - schema: {SCHEMA}\n", encoding="utf8")
        subprocess.run(["/usr/bin/rime_deployer", "--build", str(seed), str(SHARED), str(stage)],
                       cwd=d, env=env, check=True, timeout=90, stdout=sys.stderr)
        require_file(stage/"default.yaml")
        check(SCHEMA in (stage/"default.yaml").read_text(encoding="utf8"), "missing schema list")

        def capture(name, keys, simp, trad):
            sub = d/name
            sub.mkdir()
            (sub/"clean").mkdir()
            (sub/"logs").mkdir()
            proc = subprocess.run([str(d/"probe"), keys, simp, trad], cwd=sub, env=isolated(sub),
                                  timeout=15, stdout=subprocess.PIPE, text=True)
            check(proc.returncode == 0, f"probe {name}: code {proc.returncode}")
            return parse(proc.stdout, keys)

        version, control = capture("control", "zhongguo", "中国", "中國")
        verify_simplified(control)
        for i, row in enumerate(rows):
            name, keys, simp, trad, left, tail = row.split("\t")
            check(name and name not in samples and simp and trad and left and tail and
                  (left+tail).endswith(simp) and keys.isascii() and keys.isalpha() and
                  keys.islower() and len(keys) <= 16, "invalid fixture")
            actual, steps = capture(str(i), keys, simp, trad)
            check(actual == version, "runtime changed")
            samples[name] = dict(keys=keys, target=simp, traditional=trad, steps=steps)
    print(json.dumps(dict(layer="pinyin decoding only; top 5 of first page; no UI",
                          architecture=platform.machine(), schema=SCHEMA, switch="zh_simp",
                          control=dict(keys="zhongguo", target="中国", result=control[-1]),
                          librime=version, inputs=inputs, samples=samples),
                     ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        run()
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        print("NOT MEASURED:", error, file=sys.stderr)
        sys.exit(2)
