"""One-shot, approved sources only. No checkout, PR commands, keys or raw logs."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import tempfile

# Same technical isolation as tools/apple-reviewed-local.py, with an outside-file probe.

def profile_text(base):
    assert base.parent==Path("/private/tmp") and re.fullmatch(r"letter-[a-z0-9]+-reviewed[.][A-Za-z0-9_-]+",base.name)
    return f'''(version 1)
(allow default)
(deny network*)
(deny file-read* (subpath "/Users") (subpath "/Volumes") (subpath "/Library/Keychains") (subpath "/private/var/Keychains") (subpath "/private/var/db/Keychains") (subpath "/private/var/db/SystemKey") (subpath "/private/var/db/dslocal") (subpath "/private/var/folders"))
(deny file-read-data (require-all (subpath "/private/tmp") (require-not (subpath "{base}"))))
(deny file-write* (require-not (require-any (subpath "{base}") (literal "/dev/null"))))
(deny mach-lookup (global-name "com.apple.securityd") (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc"))
(deny process-exec (literal "/usr/bin/security") (literal "/usr/bin/codesign") (literal "/usr/bin/productsign") (literal "/usr/bin/productbuild"))
'''

def mark(phase):
    print(phase, flush=True)


def fetch(item):
    path, (sha, size, expected) = item
    assert re.fullmatch(r"[a-f0-9]{40}", sha)
    assert path in ("tests/fixtures/paragraph-cache-alternate/completion_grammar.json", "tests/paragraph_report_check.sh") or re.fullmatch(r"(packaging|tests|local_ai|tools/apple-reviewed-fixtures)/[A-Za-z0-9_-]+[.](swift|py|json)",path)
    assert 0 < size < 500000
    url = f"https://raw.githubusercontent.com/XXTX-TOP/letter-assistant/{sha}/{path}"
    # A failed HTTP response must never be concatenated with a successful retry.
    for trial in range(3):
        request = subprocess.run(
            ["/usr/bin/curl", "-q", "--proto", "=https", "-fsS", "--connect-timeout", "10",
             "--max-time", "35", "--max-filesize", str(size), "--header","Accept-Encoding: identity",
             "--write-out", "%{response_code}", url],
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=45)
        data, status = request.stdout[:-3], request.stdout[-3:]
        if request.returncode==0 and status==b"200" and len(data)==size:
            break
        mark(f"Retry {path} transfer {trial+1}: code={request.returncode} bytes={len(data)}/{size} status={int(status) if status.isdigit() else 0}")
    else:
        raise RuntimeError("source transfer")
    if hashlib.sha256(data).hexdigest()!=expected:
        mark("REJECTED source digest: "+path)
        raise ValueError("source integrity")
    target = Path(path)
    target.parent.mkdir(exist_ok=True, parents=True)
    with target.open("xb") as stream:
        stream.write(data)


def stage(label, *cmd, seconds=130, marker=None, extra=None):
    mark("START "+label)
    with open("private.log", "wb") as log, open("errors.log","wb") as errors:
        process = subprocess.Popen(
            ["/usr/bin/sandbox-exec", "-f", "review.sb", *cmd],
            stdout=log, stderr=log, start_new_session=True, env={**env, **(extra or {})})
        try:
            code = process.wait(timeout=seconds)
        finally:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
    data = Path("private.log").read_bytes()
    if code or marker is not None and marker.encode() not in data.splitlines():
        reasons = [s for s in ("permission denied", "operation not permitted", "sandbox",
                               "precondition failed", "assertion failed", "error:", "fatal error")
                   if s.encode() in (data+Path("errors.log").read_bytes()).lower()]
        for domain,num in re.findall(rb"domain=(NS[A-Za-z]+ErrorDomain|CSIndexErrorDomain|other) code=(-?[0-9]{1,10})\b",data):
            mark("STATUS "+domain.decode()+" "+num.decode())
        for source,line in re.findall(rb"(Native(?:AI|Spotlight)Test[.]swift):([0-9]{1,5})",data)[:1]:
            mark("TEST LOCATION "+source.decode()+" line "+line.decode())
        mark(f"FAIL {label} exit={code} reason={','.join(reasons) or 'result'}")
        sys.exit(1)
    mark("PASS "+label)
    return data


def checks(case):
    py = ["/usr/bin/python3", "-I", "-B"]
    stage("isolation", *py, "-c", """import os,socket,sys
for flags in (os.O_RDONLY,os.O_WRONLY):
    try: os.close(os.open(sys.argv[1], flags))
    except PermissionError: pass
    else: raise SystemExit(2)
try: socket.socket().bind(('127.0.0.1',0))
except PermissionError: pass
else: raise SystemExit(3)""", negative.name)
    stage("ARM64", "/usr/bin/uname", "-m", marker="arm64")
    sdk = stage("SDK", "/usr/bin/xcrun","--sdk","macosx","--show-sdk-version")
    versions = re.findall(r"(?m)^([0-9]+[.][0-9]+(?:[.][0-9]+)?)\s*$",sdk.decode())
    if len(versions)!=1:
        mark(f"SDK response lines={len(sdk.splitlines())} numericVersions={len(versions)}")
        raise RuntimeError("SDK detection")
    version=versions[0]
    assert re.fullmatch(r"[0-9.]+",version) and int(version.split('.')[0])>=26
    mark("SDK "+version)
    if case == "timingreceipt":
        stage("five synthetic timing and late failure cases", "/bin/bash", "tests/paragraph_report_check.sh",
              extra={"CLANG_MODULE_CACHE_PATH": str(base/"modules"), "SWIFT_MODULE_CACHE_PATH": str(base/"modules")},
              marker="Verified timing, count and late-failure diagnostics on five synthetic cases")
        return
    if case == "parityguard":
        # No production model, IPC, corpus or timing benchmark. Only rejected tiny fixtures.
        stage("optimized paragraph proof", "/usr/bin/xcrun", "swiftc", "-O", "-parse-as-library",
              "-D", "LETTER_DISABLE_FOUNDATION_MODELS", "-target", "arm64-apple-macos11.0",
              "-framework", "Cocoa", "-framework", "WebKit", "-module-cache-path", str(base/"modules"),
              "packaging/NativeAI.swift", "packaging/NativeSemanticCompletion.swift",
              "tests/NativeParagraphContextTest.swift", "tests/NativeParagraphCacheTest.swift",
              "tests/NativeParagraphReport.swift", "-o", "guard-proof")
        stage("proof architecture", "/usr/bin/lipo", "-archs", "guard-proof", marker="arm64")
        stage("bad fixture rejection and redaction", *py, "-c", """from pathlib import Path
import subprocess
Path("empty").write_bytes(b"")
Path("invalid").write_bytes(b'{"id":"SYNTHETIC_VALUE_MUST_NOT_APPEAR"}')
for source,expected in (("empty","fixture-count"),("invalid","fixture-decode sample=1")):
    p=subprocess.run(["./guard-proof","local_ai",source,"empty","empty"],
                     stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=15)
    if (p.returncode!=1 or "PASS" in p.stdout or "SYNTHETIC_VALUE_MUST_NOT_APPEAR" in p.stdout
        or p.stdout.splitlines()[-1]!="FAIL native/worker stage="+expected):
        raise SystemExit(2)
print("two bounded failures verified")""", marker="two bounded failures verified")
        return
    if case in ("applanguage", "appspeech"):
        # Run the original deployment-target build and the complete control
        # assertions. No bundle signing, model, audio or displayed window.
        stage("Xcode version", "/usr/bin/xcodebuild", "-version")
        stage("complete app", *py, "packaging/swift_build.py", "arm64",
              "--module-cache", str(base/"modules"), "--output", str(base/"one"), seconds=360)
        stage("application architecture", "/usr/bin/lipo", "-archs", "one", marker="arm64")
        case = case[3:]
    if case=="compileintents":
        # Match the preview-specific condition and deployment target. No signing,
        # metadata extraction, shortcut invocation or launching an app here.
        names = sorted(json.loads((control/"lock.json").read_bytes())[case])
        assert all(name.endswith(".swift") for name in names)
        stage("preview variant", "/usr/bin/xcrun","swiftc","-parse-as-library",
              "-target","arm64-apple-macos13.0","-module-name","LetterIntentsPreview",
              "-D","LETTER_APP_INTENTS_PREVIEW","-module-cache-path",str(base/"modules"),
              "-framework","Cocoa","-framework","WebKit",
              *(["-lsqlite3"] if "packaging/NativeFilingSQLite.swift" in names else []),
              *names,"-o","one",seconds=360)
        stage("preview architecture","/usr/bin/lipo","-archs","one",marker="arm64")
        return
    if case.startswith("compile"):
        pinned = json.loads((control/"lock.json").read_bytes())[case]
        build = [*py,"packaging/swift_build.py","arm64","--module-cache",str(base/"modules")]
        cached=case not in {"compile112","compilecombo"}
        options = {"LETTER_SWIFT_OBJECT_CACHE":str(base/"objects")} if cached else {}
        result = stage(case, *build,"--output",str(base/"one"), extra=options,seconds=360)
        stage("application architecture","/usr/bin/lipo","-archs","one",marker="arm64")
        if cached:
            assert b"Swift object cache MISS:" in result
            relink = stage("repeat from isolated cache",*build,"--output",str(base/"two"),extra=options)
            count = len(pinned)-1
            assert f"Swift object cache HIT: {count} objects".encode() in relink and b"Swift object cache MISS" not in relink
            stage("relinked architecture","/usr/bin/lipo","-archs","two",marker="arm64")
            if case in ("compilemain", "compiletextkit"):
                for binary in ("one", "two"):
                    linked = stage("SQLite linkage " + binary, "/usr/bin/otool", "-L", binary)
                    assert b"libsqlite3" in linked
            mark(f"PASS fresh link and {count} object cache hit (no install)")
        elif case in ("compile112","compilecombo"):
            libs = stage("linked frameworks","/usr/bin/otool","-L","one")
            assert b"/Vision.framework/" in libs and b"libsqlite3" in libs
            mark("PASS Vision and SQLite present")
        return
    args = ["/usr/bin/xcrun","swiftc","-parse-as-library","-target","arm64-apple-macos11.0",
            "-D","LETTER_TEST_FIXTURES","-module-cache-path",str(base/"modules")]
    inputs = []
    if case == "palette":
        args += ["-framework","Cocoa","-framework","WebKit","packaging/MacWorkspace.swift",
                 "packaging/MacInspector.swift","tests/MacWorkspacePaletteTest.swift"]
        token="PASS macOS palette allowlist, mode, disabled items and literal search"
    elif case in ("consent70","consent105","consentcombo"):
        args+=["-D","LETTER_DISABLE_FOUNDATION_MODELS","-framework","Cocoa","-framework","WebKit",
               "packaging/NativeAI.swift","packaging/NativeModelManager.swift","tests/ModelRuntimeConsentTest.swift"]
        token="PASS 6 runtime decisions, 1 stub preparation, no network or model"
    elif case == "kimi70":
        args = ["/usr/bin/xcrun","swiftc","-parse-as-library","-D","LETTER_DISABLE_FOUNDATION_MODELS",
                "-target","arm64-apple-macos11.0","-module-cache-path",str(base/"modules"),
                "-framework","Cocoa","-framework","WebKit","packaging/NativeAI.swift",
                "packaging/NativeModelManager.swift","tests/NativeAITest.swift"]
        token="Local AI input bounds, output validation, cancellation and availability checks passed; no inference performed"
    elif case == "intent":
        args[args.index("arm64-apple-macos11.0")]="arm64-apple-macos13.0"
        args += ["-D","LETTER_APP_INTENTS_PREVIEW","packaging/NativeIntents.swift","tests/AppIntentsPreviewTest.swift"]
        token="App Intent typed dispatch, latest/expired startup, busy and direct perform fixture passed; no system Shortcut invoked"
    elif case == "metadata":
        args += ["packaging/NativeSpotlight.swift","tests/NativeSpotlightTest.swift"]
        # Deliberately no --real argument. Test only the synthetic bookmark / whitelist.
        token="Registry, explicit title privacy, UUID bookmark and UI list PASS"
    elif case == "pdf":
        args += ["-framework","Cocoa","-framework","PDFKit","packaging/NativePDFReview.swift","tools/apple-reviewed-fixtures/pdf-core.swift"]
        token="PASS native PDFKit generated two-page import, annotation stripping, text search, source bytes and invalid/remote rejection; non-GUI"
    elif case in ("policy","policy74","policycombo","policy46live","policytextkit"):
        args += ["-O","-D","LETTER_DISABLE_FOUNDATION_MODELS","-framework","Cocoa","-framework","WebKit",
                 "packaging/NativeAI.swift","tests/NativeFunctionPolicyTest.swift"]
        inputs = ["tests/route-policy-90.json"]
        token=None
    elif case == "semantic" or case.startswith("context"):
        args += ["-framework","Cocoa","-framework","WebKit","packaging/NativeAI.swift",
                 "packaging/NativeSemanticCompletion.swift","tests/NativeSemanticCompletionTest.swift"]
        inputs = ["local_ai"]
        token="PASS native semantic candidate and contextual policy, privacy and repetition rejection; no inference"
    elif case == "rankcache":
        # The full timed corpus stays on hosted runners. Share all cache invariants
        # with that test, including the unrelated grammar and concurrency cases.
        Path("CacheMain.swift").write_text("""import Foundation
@main struct CacheOnly {
    static func main() throws {
        try NativeParagraphCacheTest.run(URL(fileURLWithPath: "local_ai"))
    }
}
""")
        args += ["-O","-D","LETTER_DISABLE_FOUNDATION_MODELS","-framework","Cocoa","-framework","WebKit",
                 "packaging/NativeAI.swift","packaging/NativeSemanticCompletion.swift",
                 "tests/NativeParagraphCacheTest.swift","CacheMain.swift"]
        token="PASS immutable grammar index, direct decode, uncached and cross-owner ranking, repeat and concurrent semantic cache invariants"
    elif case == "language":
        args += ["packaging/NativeLanguage.swift","tests/NativeLanguageTest.swift"]
        token="NaturalLanguage actual Chinese/English segments, supported tag schemes, safe UTF16/emoji ranges, bounds and native UI PASS"
    elif case == "speech":
        assert not os.path.lexists("/this-test-audio-does-not-exist.wav")
        args += ["packaging/NativeSpeech.swift","tests/NativeSpeechTest.swift"]
        token="Limits and native sheet state PASS (mock transcription only; no audio inference)"
    elif case == "sqlite":
        args += ["-framework","WebKit","-lsqlite3","packaging/NativeFilingSQLite.swift","tests/NativeFilingSQLiteTest.swift"]
        token="PASS actual in-memory SQLite literal Han, exact number/date isolation, rollback, stale generation, privacy schema, deletion/rebuild; stop epoch, clear barrier, queue and failure state"
    elif case == "vision":
        args += ["-O","-framework","Cocoa","-framework","WebKit","-framework","Vision",
                 "packaging/Updates.swift","packaging/NativeMedia.swift","tools/apple-reviewed-fixtures/ocr-core.swift"]
        token="PASS native Vision synthetic bilingual image, bounds, language fallback and cancellation; non-GUI"
    else:
        raise ValueError("unknown case")
    if case in ("metadata", "kimi70"):
        # Foundation can resolve NSTemporaryDirectory outside the assigned
        # folder under seatbelt. Do not grant access to the user's temp dir.
        # Relocate only the test fixture; assertions and product sources stay intact.
        fixture = Path(args[-1])
        source = fixture.read_text()
        root = "fm.temporaryDirectory" if case == "kimi70" else "FileManager.default.temporaryDirectory"
        assert source.count(root)==1
        changed = source.replace(root, 'URL(fileURLWithPath:ProcessInfo.processInfo.environment["TMPDIR"]!,isDirectory:true)')
        assert changed.count("precondition(") == source.count("precondition(")
        fixture.write_text(changed)
        mark("Scope: temporary fixture root inside private case folder; no product edits")
    stage("fixture build",*args,"-o","Test")
    stage("test architecture","/usr/bin/lipo","-archs","Test",marker="arm64")
    evidence=stage(case,"./Test",*inputs,marker=token,seconds=160)
    if case=="kimi70":
        assert b"Qwen OS-sandboxed synthetic subprocess, byte limit and cancellation checks passed" in evidence.splitlines()
        mark("PASS PR 70 arm64 native card, limits and cancellation; synthetic only, no inference")
    if case in ("policy","policy74","policycombo","policy46live","policytextkit"):
        report=json.loads(evidence)
        assert report["failures"]==[] and report["wrongly_allowed"]==0 and len(report["rows"])==90
        assert report["real_model_calls"]==0 and report["actual_tools_executed"]==0
        assert (report["strong"],report["weak_model_gate"],report["negative_rejected"])==(42,4,44)
        if case=="policytextkit":
            mark("PASS 90 routes plus ledger guard cases; no model or tool calls")
        mark("PASS 90 routes, 44 rejected, no model or tool invocation")
    if case in ("semantic","context87","context92","context98","contextcombo"):
        assert b"PASS actual cancelled manual task drained before one-time continuation" in evidence.splitlines()
        mark("PASS cancelled task, context and privacy checks without model calls")
    if case=="speech":
        assert b"Native speech asset explicit confirmation, progress, language switch, cancellation/stale completion and error UI PASS (synthetic asset state only; no asset download or audio inference)" in evidence.splitlines()
    if case=="vision":
        if b"Synthetic Chinese model available: true" in evidence.splitlines():
            mark("PASS Chinese recognition")
        elif b"Synthetic Chinese model available: false" in evidence.splitlines():
            mark("UNVERIFIED Chinese model not present")
        else:
            raise ValueError("missing language state")


def launch():
    global negative, base, env, control
    control = Path.cwd()
    os.umask(0o077)
    case=sys.argv[1]
    lock=json.loads(Path("lock.json").read_bytes())
    if case in ("applanguage", "appspeech"):
        if len(sys.argv) != 3 or not re.fullmatch("[a-f0-9]{40}",sys.argv[2]):
            raise ValueError("exact candidate commit required")
        # Read the requested commit, never a branch name or the review copy.
        # Sizes and hashes stay those of the independently reviewed inputs.
        for record in lock[case].values():
            record[0] = sys.argv[2]
        mark("Exact input commit " + sys.argv[2])
    assert case in ('compiletextkit', 'palette', 'policytextkit', 'timingreceipt', 'parityguard', 'compilemain', 'compile46live', 'policy46live', 'applanguage', 'appspeech', 'compile105', 'compile112', 'compile37', 'compile39', 'compile43', 'compile44', 'compile45', 'compile46', 'compile49', 'compile53', 'compile61', 'compile66', 'compile70', 'compile72', 'compile74', 'compile87', 'compile92', 'compile98', 'compilecombo', 'compileintents', 'consent105', 'consent70', 'consentcombo', 'context56', 'context66', 'context72', 'context87', 'context92', 'context98', 'contextcombo', 'intent', 'kimi70', 'language', 'metadata', 'pdf', 'policy', 'policy74', 'policycombo', 'rankcache', 'semantic', 'speech', 'sqlite', 'vision') and case in lock
    if case.startswith("compile") or case in ("palette", "policytextkit", "timingreceipt", "parityguard"):
        commits = {v[0] for v in lock[case].values()}
        if len(commits) != 1 or not re.fullmatch("[0-9a-f]{40}", next(iter(commits))):
            raise ValueError("mixed or missing compiler commit")
        mark("Exact compiler input " + next(iter(commits)))
    prefix="letter-"+("ocr" if case=="vision" else case)+"-reviewed."
    with tempfile.TemporaryDirectory(dir="/private/tmp",prefix=prefix) as root, \
         tempfile.NamedTemporaryFile(dir="/private/tmp",prefix="letter-deny-") as negative:
        base=Path(root)
        os.chdir(base)
        for child in ("tmp","home","modules"):
            Path(child).mkdir(mode=0o700)
        env=dict(PATH="/usr/bin:/bin:/usr/sbin:/sbin",HOME=str(base/"home"),
                 CFFIXED_USER_HOME=str(base/"home"),TMPDIR=str(base/"tmp")+"/",LANG="en_US.UTF-8")
        Path("review.sb").write_text(profile_text(base))
        mark(f"START {case} pinned files")
        for target_sha in sorted({item[0] for item in lock[case].values()}):
            mark("INPUT " + target_sha)
        with ThreadPoolExecutor(3) as pool:
            list(pool.map(fetch,lock[case].items()))
        mark(f"PASS {len(lock[case])} SHA256 checks")
        checks(case)
        mark("COMPLETE "+case)


if __name__ == "__main__":
    try:
        launch()
    except Exception as error:
        import traceback
        trace = traceback.extract_tb(error.__traceback__)
        mark("STOP "+type(error).__name__+" at "+",".join(str(row.lineno) for row in trace if row.filename.endswith("proof.py")))
        sys.exit(1)
