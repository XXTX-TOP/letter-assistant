"""Trusted review-only launcher for exactly three previously reviewed ARM64 proofs.

Default is verification only. A real local supplemental fixture needs an explicit
flag, independent approved manifest digest, fixed source commit, and staging ID.
Never run this controller from an untrusted PR checkout. No Actions integration.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import signal
import stat
import subprocess
import sys
import tempfile
import time
import types

VERIFIER_SHA="93112f7697be143c6b164727138e946c1fcc1d62e0bc18b225f67dd09692975f"
WORKER_SHA="d14fb93803e8882d9c7737a9a450f73b4e6ca23a8adbdbd40be27b38da170e87"
PROFILES={
    "doc-kind-core":("be30897795030578053de922e3fe3c0519a16720","36610b30a5d236e5e6ba67d5f9ba513c887d7b369cc7aace3845d0d05ae17557",("packaging/DocKindModel.json","packaging/NativeDocKind.swift","packaging/doc_kind_model.py","tests/NativeDocKindTest.swift","tests/doc-kind-model.py"),"letter-coreml-reviewed.","e75ae6510795e1b078f672bf5b857e907ce162ea6e3d5560612dd67b83ba1c58"),
    "ocr-core":("9ac29075d5dda3fce13a1d41799ff4ce4e32c9c0","9c0a23048e02e59526bbaac2793cb2f163e845bb52a684ef9ac18c65e90a943e",("packaging/NativeMedia.swift","packaging/Updates.swift","tests/NativeOCRTest.swift"),"letter-ocr-reviewed.","9bca5d58dd5d47feb912d2f1f9a1b1e08fab1cd1d8207e5bcebab6ac70da0342"),
    "pdf-core":("34a9298c3d3bef173c8e1affa0273bf4e5e1765f","a200bd095cb7b22bf7ed0c5e70333db1a77b725d530a10e5ef39d5fbae2a2e00",("packaging/NativePDFReview.swift","tests/NativePDFReviewTest.swift"),"letter-pdf-reviewed.","5e5b11ebfc8c320587194509e32abb3f769628c8c05eb886c1a4450c2befcd8c"),
}
ROOT=Path(__file__).resolve().parent
MAX_OUTPUT=64*1024
TEMP=Path("/private/tmp")

class Rejected(ValueError): pass
def require(value,category):
    if not value: raise Rejected(category)
def sha(data): return hashlib.sha256(data).hexdigest()
def selected(profile,approved):
    require(profile in PROFILES,"unapproved-profile")
    spec=PROFILES[profile]
    require(approved==spec[1],"unapproved-external-digest")
    return spec
def stage_path(identity):
    require(re.fullmatch(r"[A-Za-z0-9]{8}",identity) is not None,"invalid-staging-id")
    return TEMP/("letter-reviewed-input."+identity)
def private_dir(path):
    info=path.lstat()
    require(stat.S_ISDIR(info.st_mode) and info.st_uid==os.getuid() and stat.S_IMODE(info.st_mode)&0o077==0,"not-private-directory")
def bounded_file(path,limit):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        st=os.fstat(fd)
        require(stat.S_ISREG(st.st_mode) and st.st_nlink==1 and 0<=st.st_size<=limit,"unsafe-file")
        chunks=[];count=0
        while count<=limit:
            data=os.read(fd,min(65536,limit+1-count))
            if not data:break
            count+=len(data);chunks.append(data)
        require(count==st.st_size and count<=limit,"changed-or-oversize-file")
        return b"".join(chunks)
    finally: os.close(fd)
def matching(raw,expected):
    require(sha(raw)==expected,"trusted-helper-mismatch")
    return raw
def verifier(raw,profile,paths):
    # Execute only the externally reviewed verifier bytes, never candidate code.
    matching(raw,VERIFIER_SHA)
    module=types.ModuleType("reviewed_manifest")
    exec(compile(raw,"reviewed_manifest","exec"),module.__dict__)
    module.PROFILES[profile]=paths
    return module
def profile_text(base):
    # Fixed previously tested technical profile; randomized scratch only.
    require(base.parent==TEMP.resolve() and any(base.name.startswith(v[3]) for v in PROFILES.values()) and
            re.fullmatch(r"[A-Za-z0-9_.-]+",base.name) is not None,"unsafe-sandbox-root")
    return f'''(version 1)
(allow default)
(deny network*)
(deny file-read* (subpath "/Users") (subpath "/Volumes") (subpath "/Library/Keychains") (subpath "/private/var/Keychains") (subpath "/private/var/db/Keychains") (subpath "/private/var/db/SystemKey") (subpath "/private/var/db/dslocal") (subpath "/private/var/folders"))
(deny file-read-data (require-all (subpath "/private/tmp") (require-not (subpath "{base}"))))
(deny file-write* (require-not (require-any (subpath "{base}") (literal "/dev/null"))))
(deny mach-lookup (global-name "com.apple.securityd") (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc"))
(deny process-exec (literal "/usr/bin/security") (literal "/usr/bin/codesign") (literal "/usr/bin/productsign") (literal "/usr/bin/productbuild"))
'''
def copy_bundle(input_root,base,v,profile,spec,manifest):
    commit,anchor,paths,_,_=spec
    receipt=v.verify(manifest,anchor,commit,profile,input_root/"src")
    base_src=base/"src";base_src.mkdir(mode=0o700)
    for folder in ("packaging","tests"):(base_src/folder).mkdir(mode=0o700)
    fd=os.open(input_root/"src",v.DIRECTORY_FLAGS)
    try:
        for path in paths:
            raw=v.source_bytes(fd,path)
            target=base_src/path
            with target.open("xb") as handle:handle.write(raw)
    finally:os.close(fd)
    # Recheck actual copied bytes, so a stage replacement between operations
    # cannot silently change approved source. Same-UID adversaries are outside
    # this scratch-account trust boundary; never run with untrusted peers.
    v.verify(manifest,anchor,commit,profile,base_src)
    return receipt

def bounded_run(argv,env,cwd,output,seconds,limit=MAX_OUTPUT):
    # Internal helper only. The CLI exposes no command, env, or path argument.
    with output.open("wb") as stream:
        p=subprocess.Popen(argv,cwd=cwd,env=env,stdout=stream,stderr=subprocess.STDOUT,start_new_session=True)
        deadline=time.monotonic()+seconds
        try:
            while p.poll() is None:
                if time.monotonic()>=deadline:return "timeout",-1
                if output.stat().st_size>limit:return "output-limit",-1
                time.sleep(.05)
            return ("output-limit",-1) if output.stat().st_size>limit else ("exit",p.returncode)
        finally:
            # The fixed worker and its descendants stay in this new process
            # group. On timeout/interrupt or exit remove any residual children.
            try:os.killpg(p.pid,signal.SIGKILL)
            except ProcessLookupError:pass
            p.wait()

STAGE=r"(?:wire|model-generate|model-compile|fixture-compile|mach-o|actual-coreml|actual-vision|actual-pdfkit)"
FAIL_STAGE=r"(?:isolation|manifest|wire|model-generate|model-compile|fixture-compile|mach-o|actual-coreml|actual-vision|actual-pdfkit)"
FAIL_CATEGORY=r"(?:private-directory-not-denied|negative-probe-identity|outside-scratch-access|network-bind-not-denied|temporary-environment|scratch-identity|integrity|tool-or-permission|timeout-or-output-limit|output-limit|permission|assertion|system-tool-or-runtime|missing-real-pass-marker|wire-identity|missing-model|language-marker)"
def safe_lines(raw):
    lines=[]
    for line in raw.decode("utf-8","replace").splitlines():
        if (line in ("PASS isolation","PASS manifest","PASS chinese-recognized","PASS local-supplemental","UNVERIFIED: chinese-model unavailable") or
            re.fullmatch(r"PASS "+STAGE+r" [0-9]{1,4}(?:\.[0-9]{1,2})?s",line) or
            re.fullmatch(r"UNVERIFIED: "+FAIL_STAGE+" "+FAIL_CATEGORY,line)):
            lines.append(line)
    return lines

def real_pass(lines,code,profile):
    if code!=0 or any(x.startswith("UNVERIFIED:") and x!="UNVERIFIED: chinese-model unavailable" for x in lines):
        return False
    actual={"doc-kind-core":"actual-coreml","ocr-core":"actual-vision","pdf-core":"actual-pdfkit"}[profile]
    expected=["isolation","manifest"]
    if profile=="doc-kind-core":expected+=["wire","model-generate","model-compile"]
    expected+=["fixture-compile","mach-o",actual]
    if profile=="ocr-core":
        available="PASS chinese-recognized" in lines
        unavailable="UNVERIFIED: chinese-model unavailable" in lines
        if available==unavailable:return False
        if available:expected.append("chinese-recognized")
    expected.append("local-supplemental")
    return [x.split()[1] for x in lines if x.startswith("PASS ")]==expected

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile",choices=tuple(PROFILES),required=True)
    parser.add_argument("--staging-id",required=True,help="eight-character suffix of a private letter-reviewed-input.XXXXXXXX directory; not a path")
    parser.add_argument("--approved-sha",required=True,help="independent reviewer-provided manifest digest")
    parser.add_argument("--run-reviewed-fixture",action="store_true",help="explicitly run the fixed synthetic fixture; default is verification only")
    args=parser.parse_args()
    try:
        require(sys.flags.isolated and sys.flags.dont_write_bytecode,"use-python-isolated-no-bytecode")
        os.umask(0o077)
        spec=selected(args.profile,args.approved_sha)
        commit,anchor,paths,prefix,fixture_sha=spec
        require(platform.system()=="Darwin" and platform.machine()=="arm64","apple-arm64-required")
        source=stage_path(args.staging_id)
        private_dir(source);require(source.resolve()==source,"staging-symlink")
        require(set(os.listdir(source))=={"manifest.json","src"},"unexpected-staging-entry")
        raw=matching(bounded_file(ROOT/"apple-review-manifest.py",64*1024),VERIFIER_SHA)
        worker=matching(bounded_file(ROOT/"apple-reviewed-local-worker.py",64*1024),WORKER_SHA)
        fixture=matching(bounded_file(ROOT/"apple-reviewed-fixtures"/(args.profile+".swift"),64*1024),fixture_sha)
        v=verifier(raw,args.profile,paths)
        manifest_info=(source/"manifest.json").lstat()
        require(stat.S_ISREG(manifest_info.st_mode) and manifest_info.st_uid==os.getuid() and
            stat.S_IMODE(manifest_info.st_mode)&0o077==0,"manifest-not-private")
        manifest=bounded_file(source/"manifest.json",v.MAX_MANIFEST)
        require(sha(manifest)==anchor,"unapproved-manifest")
        receipt=v.verify(manifest,anchor,commit,args.profile,source/"src")
        print(json.dumps(receipt,sort_keys=True),flush=True)
        if not args.run_reviewed_fixture:return 0
        require(Path("/Applications/Xcode.app/Contents/Developer").is_dir(),"fixed-xcode-unavailable")
        with tempfile.TemporaryDirectory(prefix=prefix,dir=TEMP) as path, tempfile.TemporaryDirectory(prefix="letter-reviewed-negative.",dir=TEMP) as out:
            base=Path(path).resolve();outside=Path(out).resolve()
            private_dir(base);private_dir(outside)
            copy_bundle(source,base,v,args.profile,spec,manifest)
            for name in ("home","tmp","modules"):(base/name).mkdir(mode=0o700)
            for name,data in (("verifier.py",raw),("worker.py",worker),("Fixture.swift",fixture),("manifest.json",manifest),("proof.sb",profile_text(base).encode("utf-8"))):
                with (base/name).open("xb") as f:f.write(data)
            (outside/"sentinel").write_bytes(b"synthetic-only")
            env={"HOME":str(base/"home"),"CFFIXED_USER_HOME":str(base/"home"),"TMPDIR":str(base/"tmp")+"/","PATH":"/usr/bin:/bin:/usr/sbin:/sbin","LANG":"C","LC_ALL":"C","PYTHONNOUSERSITE":"1","NEGATIVE_OUTSIDE":str(outside/"sentinel"),"DEVELOPER_DIR":"/Applications/Xcode.app/Contents/Developer","CLANG_MODULE_CACHE_PATH":str(base/"modules")}
            argv=["/usr/bin/sandbox-exec","-f",str(base/"proof.sb"),"/usr/bin/env","-i"]+[f"{k}={v}" for k,v in env.items()]+["/usr/bin/python3","-I","-B",str(base/"worker.py"),args.profile]
            output=base/"controller.log"
            status,code=bounded_run(argv,env,base,output,450)
            if status!="exit": raise Rejected(status)
            lines=safe_lines(bounded_file(output,MAX_OUTPUT))
            for line in lines:print(line,flush=True)
            require((outside/"sentinel").read_bytes()==b"synthetic-only","outside-probe-changed")
            require(real_pass(lines,code,args.profile),"supplemental-fixture-unverified")
            result={"kind":"local-supplemental-only","commit":commit,"profile":args.profile,"manifest_sha256":anchor,"execution_verified":True,"hosted_gate_replaced":False}
            if args.profile=="ocr-core":result["chinese_ocr_verified"]="PASS chinese-recognized" in lines
            print(json.dumps(result,sort_keys=True))
            return 0
    except Rejected as e:
        print("UNVERIFIED:",e);return 1
    except (OSError,ValueError,TypeError,RuntimeError,KeyboardInterrupt):
        print("UNVERIFIED: invalid-input-or-interrupted");return 1
if __name__=="__main__": raise SystemExit(main())
