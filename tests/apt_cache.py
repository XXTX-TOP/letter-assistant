"""Hosted APT cache: original authenticated .deb archives, not installed state.

Always refresh the signed metadata. Resolve the exact APT installation plan
before restoring any cache; verify every stored byte against package SHA-256
from that plan. APT remains the only package installer.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import tempfile
import time
from urllib.parse import unquote

AUTH = [
    "-o", "APT::Get::AllowUnauthenticated=false",
    "-o", "Acquire::AllowInsecureRepositories=false",
    "-o", "Acquire::AllowDowngradeToInsecureRepositories=false",
    "-o", "Acquire::Retries=2",
]
PKG = re.compile(r"[a-z0-9][a-z0-9+.-]*")
HEX = re.compile(r"[0-9a-f]{64}")
FILE = re.compile(r"[a-zA-Z0-9.+%:_~\-]+\.deb")
ENV = {**os.environ, "LC_ALL": "C", "DEBIAN_FRONTEND": "noninteractive"}


def run(*args, capture=False):
    return subprocess.run(list(args), check=True, env=ENV, text=True,
                          stdout=subprocess.PIPE if capture else None).stdout


def sha(path):
    digest = hashlib.sha256()
    with path.open("rb") as src:
        for part in iter(lambda: src.read(1024 * 1024), b""):
            digest.update(part)
    return digest.hexdigest()


def compact(data):
    return json.dumps(data, sort_keys=True, separators=(",", ":")).encode()


def requested(text):
    packages = sorted(set(text.split()))
    if not packages or not all(PKG.fullmatch(p) for p in packages):
        raise ValueError("Expected a list of explicit APT package names")
    return packages


def paragraphs(control):
    for block in control.split("\n\n"):
        row = {}
        for line in block.splitlines():
            if ": " in line and not line.startswith((" ", "\t")):
                key, value = line.split(": ", 1)
                row[key] = value
        if row:
            yield row


def print_plan(stage, packages):
    # Empty isolated archive directory: do not accidentally omit archives that
    # a runner happened to leave in /var/cache/apt/archives.
    command = ["sudo", "apt-get", *AUTH, "-o", f"Dir::Cache::archives={stage}",
               "--print-uris", "--download-only", "--no-install-recommends",
               "-y", "install", *packages]
    output = run(*command, capture=True)
    rows = []
    names = set()
    for line in output.splitlines():
        if not line.startswith("'"):
            continue
        fields = shlex.split(line)
        if len(fields) not in (3, 4):
            raise RuntimeError(f"Unexpected APT archive record: {line!r}")
        uri, filename, length = fields[:3]
        if not FILE.fullmatch(filename) or filename in names:
            raise ValueError("Unsafe or duplicate APT archive filename")
        names.add(filename)
        package, version, arch = filename[:-4].rsplit("_", 2)
        if not PKG.fullmatch(package) or not re.fullmatch(r"[a-z0-9]+", arch):
            raise ValueError("Unsafe APT package identity")
        size = int(length)
        if size <= 0:
            raise ValueError("Invalid APT archive size")
        rows.append(dict(name=package, version=unquote(version), arch=arch,
                         file=filename, size=size, uri=uri,
                         apt_hash=fields[3] if len(fields) == 4 else ""))
    return rows


def sha_from_index(rows):
    if not rows:
        return []
    specs = [
        f"{row['name']}{':' + row['arch'] if row['arch'] != 'all' else ''}={row['version']}"
        for row in rows
    ]
    # One apt-cache invocation rather than reparsing the index for each package.
    control = run("apt-cache", "show", *specs, capture=True)
    stanzas = {}
    for record in paragraphs(control):
        # Ubuntu 25.10+ architecture variants preserve the ABI in the
        # Architecture field and declare the optimized archive separately.
        # Never conflate an amd64v3 archive with generic amd64 bytes.
        effective_arch = record.get("Architecture-Variant") or record.get("Architecture")
        key = record.get("Package"), record.get("Version"), effective_arch
        stanzas.setdefault(key, []).append(record)
    results = []
    for row in rows:
        key = row["name"], row["version"], row["arch"]
        candidates = set()
        printed = row["apt_hash"]
        for record in stanzas.get(key, []):
            hash256 = record.get("SHA256", "").lower()
            if not HEX.fullmatch(hash256) or record.get("Size") != str(row["size"]):
                continue
            if printed and ":" in printed:
                algorithm, value = printed.split(":", 1)
                # apt-get usually prints MD5Sum; matching it identifies the
                # signed index record, but authenticity always uses SHA-256.
                if value and {k.lower(): v for k, v in record.items()}.get(algorithm.lower(), "").lower() != value.lower():
                    continue
            candidates.add(hash256)
        if len(candidates) != 1:
            observed = [(k[2], r.get("Architecture"), r.get("Architecture-Variant"), r.get("Size"),
                         r.get("SHA256", "")[:12])
                        for k, records in stanzas.items() if k[:2] == key[:2] for r in records]
            raise RuntimeError(f"Missing or ambiguous authenticated SHA-256: {key}, "
                               f"size {row['size']}, index records {observed}")
        row = dict(row, sha256=candidates.pop())
        results.append(row)
    return sorted(results, key=lambda row: row["file"])


def prepare(args):
    started = time.monotonic()
    packages = requested(args.packages)
    if os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
        raise RuntimeError("APT cache is restricted to hosted test runners")
    distro = {}
    for line in Path("/etc/os-release").read_text().splitlines():
        if "=" in line and not line.startswith("#"):
            key, value = line.split("=", 1)
            distro[key] = value.strip('"')
    identity = {k: distro.get(k, "") for k in ("ID", "VERSION_ID", "VERSION_CODENAME")}
    identity["architecture"] = run("dpkg", "--print-architecture", capture=True).strip()
    if not identity["VERSION_CODENAME"] or not identity["architecture"]:
        raise RuntimeError("Missing distribution identity")
    # Refresh and verify repository metadata on every run; no cached index/key.
    run("sudo", "apt-get", *AUTH, "-o", "APT::Update::Error-Mode=any", "update", "-qq")
    stage = Path(tempfile.mkdtemp(prefix="letter-apt-stage-", dir=Path(os.environ["RUNNER_TEMP"]).resolve()))
    stage.chmod(0o755)
    rows = sha_from_index(print_plan(stage, packages))
    # URI is not needed in the cached plan. SHA-256 is from the signed index,
    # not supplied by a cache object. Include the selected URL in the key via
    # its hash so distinct mirror/resolution plans cannot be silently mixed.
    plan_identity = dict(host=identity, packages=packages, archives=rows)
    key = hashlib.sha256(compact(plan_identity)).hexdigest()
    plan = dict(identity=identity, key=key, packages=packages, stage=str(stage),
                archives=[{k: row[k] for k in ("name", "version", "arch", "file", "size", "sha256")}
                          for row in rows], started=started)
    args.plan.write_text(json.dumps(plan, sort_keys=True))
    with open(os.environ["GITHUB_OUTPUT"], "a") as out:
        out.write(f"key={key}\ncount={len(rows)}\n")
    print(f"APT authenticated plan {key[:12]}: {len(rows)} archives, {sum(x['size'] for x in rows)} bytes")


def archive_ok(path, row):
    return (not path.is_symlink() and path.is_file() and
            path.stat().st_size == row["size"] and sha(path) == row["sha256"])


def install(args):
    plan = json.loads(args.plan.read_text())
    if os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
        raise RuntimeError("APT cache is restricted to hosted test runners")
    stage = Path(plan["stage"])
    if stage.parent != Path(os.environ["RUNNER_TEMP"]).resolve() or stage.is_symlink():
        raise ValueError("Unexpected APT staging path")
    if args.cache.is_symlink():
        raise ValueError("APT cache is not a real directory")
    args.cache.mkdir(parents=True, exist_ok=True)
    rows = {row["file"]: row for row in plan["archives"]}
    # Only authenticated current-plan files may enter the cache or privileged apt.
    for file in args.cache.iterdir():
        if file.name not in rows or not archive_ok(file, rows[file.name]):
            if file.is_dir() and not file.is_symlink():
                raise RuntimeError("Unexpected directory in APT archive cache")
            file.unlink()
    restored = 0
    restored_bytes = 0
    for name, row in rows.items():
        source = args.cache / name
        if source.is_file() and archive_ok(source, row):
            shutil.copyfile(source, stage / name)
            if not archive_ok(stage / name, row):
                raise RuntimeError("Archive changed during staging")
            restored += 1
            restored_bytes += row["size"]
    missing = len(rows) - restored
    if args.require_hit and (args.cache_hit != "true" or missing or not rows):
        raise RuntimeError(f"Expected exact warm archive restore, got {restored}/{len(rows)}")
    apt = ["sudo", "apt-get", *AUTH, "-o", f"Dir::Cache::archives={stage}",
           "--no-install-recommends", "-y"]
    downloaded_at = time.monotonic()
    if missing:
        run(*apt, "--download-only", "install", *plan["packages"])
    download_seconds = time.monotonic() - downloaded_at if missing else 0.0
    # Recheck all downloaded/restored bytes against the freshly resolved signed
    # metadata, before either saving them or invoking the package installer.
    for name, row in rows.items():
        archive = stage / name
        if not archive_ok(archive, row):
            raise RuntimeError(f"Authenticated APT archive verification failed: {name}")
        if not archive_ok(args.cache / name, row):
            shutil.copyfile(archive, args.cache / name)
    actual = set(p.name for p in stage.glob("*.deb"))
    if actual != set(rows):
        raise RuntimeError("APT archive selection changed since resolution")
    installed_at = time.monotonic()
    # No network fallback here: if a dependency changed, fail and re-resolve
    # on the next bounded CI run rather than downloading an unplanned archive.
    run(*apt, "--no-download", "install", *plan["packages"])
    metrics = dict(identity=plan["identity"], key=plan["key"],
                   action_cache_hit=args.cache_hit == "true", archives=len(rows),
                   restored=restored, downloaded=missing,
                   restored_bytes=restored_bytes,
                   resolved_bytes=sum(r["size"] for r in rows.values()),
                   download_seconds=round(download_seconds, 3),
                   install_seconds=round(time.monotonic() - installed_at, 3),
                   total_seconds=round(time.monotonic() - plan["started"], 3))
    args.metrics.write_text(json.dumps(metrics, sort_keys=True) + "\n")
    print("APT cache evidence:", json.dumps(metrics, sort_keys=True))
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as out:
        out.write(f"\nAPT archive cache: validated {restored}/{len(rows)} restored archives; "
                  f"{missing} downloaded; download {metrics['download_seconds']}s, "
                  f"install {metrics['install_seconds']}s, full setup {metrics['total_seconds']}s.\n")


def self_test():
    assert requested("fontconfig libreoffice-writer fontconfig") == ["fontconfig", "libreoffice-writer"]
    try:
        requested("--allow-unauthenticated")
    except ValueError:
        pass
    else:
        raise AssertionError("accepted option as package")
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "one.deb"
        path.write_bytes(b"123")
        row = dict(size=3, sha256=hashlib.sha256(b"123").hexdigest())
        assert archive_ok(path, row)
        path.write_bytes(b"124")
        assert not archive_ok(path, row)
        path.unlink()
        target = Path(directory) / "target"
        target.write_bytes(b"123")
        path.symlink_to(target)
        assert not archive_ok(path, row)
    print("APT cache input and malicious archive checks passed")


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("prepare")
    p.add_argument("--packages", required=True)
    p.add_argument("--plan", type=Path, required=True)
    i = sub.add_parser("install")
    i.add_argument("--plan", type=Path, required=True)
    i.add_argument("--cache", type=Path, required=True)
    i.add_argument("--metrics", type=Path, required=True)
    i.add_argument("--cache-hit", default="false")
    i.add_argument("--require-hit", action="store_true")
    sub.add_parser("self-test")
    args = parser.parse_args()
    {"prepare": prepare, "install": install, "self-test": lambda _: self_test()}[args.command](args)


if __name__ == "__main__":
    main()
