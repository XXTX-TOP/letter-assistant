"""Trusted, fixed local QA worker. Invoked only by the reviewed sandbox launcher."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import time
import types

PROFILES = {
    "doc-kind-core": ("be30897795030578053de922e3fe3c0519a16720","36610b30a5d236e5e6ba67d5f9ba513c887d7b369cc7aace3845d0d05ae17557",("packaging/DocKindModel.json","packaging/NativeDocKind.swift","packaging/doc_kind_model.py","tests/NativeDocKindTest.swift","tests/doc-kind-model.py"),"letter-coreml-reviewed."),
    "ocr-core": ("9ac29075d5dda3fce13a1d41799ff4ce4e32c9c0","9c0a23048e02e59526bbaac2793cb2f163e845bb52a684ef9ac18c65e90a943e",("packaging/NativeMedia.swift","packaging/Updates.swift","tests/NativeOCRTest.swift"),"letter-ocr-reviewed."),
    "pdf-core": ("34a9298c3d3bef173c8e1affa0273bf4e5e1765f","a200bd095cb7b22bf7ed0c5e70333db1a77b725d530a10e5ef39d5fbae2a2e00",("packaging/NativePDFReview.swift","tests/NativePDFReviewTest.swift"),"letter-pdf-reviewed."),
}

def mark(value): print(value,flush=True)
def fail(stage,category): mark("UNVERIFIED: "+stage+" "+category);raise SystemExit(1)

def isolation(base):
    # No enumeration or real data: open directory handles only to confirm denial.
    for name in ("/Users","/Volumes","/Library/Keychains","/private/var/folders","/private/var/db/Keychains","/private/var/Keychains"):
        try: fd=os.open(name,os.O_RDONLY|os.O_DIRECTORY)
        except OSError: continue
        os.close(fd);fail("isolation","private-directory-not-denied")
    outside=Path(os.environ.get("NEGATIVE_OUTSIDE","/nonexistent"))
    if outside.name!="sentinel" or outside.parent.parent!=Path("/private/tmp").resolve() or not re.fullmatch(r"letter-reviewed-negative\.[A-Za-z0-9_\-]+",outside.parent.name):
        fail("isolation","negative-probe-identity")
    for access in (os.O_RDONLY,os.O_WRONLY):
        try: fd=os.open(outside,access)
        except OSError: continue
        os.close(fd);fail("isolation","outside-scratch-access")
    try:
        with socket.socket(socket.AF_INET,socket.SOCK_STREAM) as sock:
            sock.bind(("127.0.0.1",0))
    except OSError: pass
    else: fail("isolation","network-bind-not-denied")
    if Path(os.environ.get("HOME","/")).resolve()!=base/"home" or Path(os.environ.get("TMPDIR","/")).resolve()!=base/"tmp":
        fail("isolation","temporary-environment")
    mark("PASS isolation")

def stage(base,name,argv,seconds,marker=None):
    # All argv are constructed from constants below; no shell or user input.
    start=time.monotonic()
    target=base/(name+".log")
    with target.open("wb") as output:
        try: p=subprocess.Popen(argv,stdout=output,stderr=subprocess.STDOUT)
        except OSError: fail(name,"tool-or-permission")
        try:
            while p.poll() is None:
                if time.monotonic()-start>seconds or target.stat().st_size>128*1024:
                    p.kill();p.wait();fail(name,"timeout-or-output-limit")
                time.sleep(.05)
        finally:
            if p.poll() is None: p.kill();p.wait()
    if target.stat().st_size>128*1024: fail(name,"output-limit")
    data=target.read_bytes()
    if p.returncode:
        low=data.lower()
        category="permission" if any(x in low for x in (b"permission denied",b"operation not permitted",b"sandbox",b"denied")) else "assertion" if any(x in low for x in (b"precondition failed",b"assertion failed",b"fatal error")) else "system-tool-or-runtime"
        fail(name,category)
    if marker is not None and marker not in data.splitlines(): fail(name,"missing-real-pass-marker")
    mark("PASS "+name+" "+str(round(time.monotonic()-start,2))+"s")
    return data

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("profile",choices=tuple(PROFILES))
    args=parser.parse_args();profile=args.profile
    base=Path.cwd().resolve()
    commit,anchor,paths,prefix=PROFILES[profile]
    if base.parent!=Path("/private/tmp").resolve() or not base.name.startswith(prefix):fail("isolation","scratch-identity")
    isolation(base)
    try:
        raw=(base/"verifier.py").read_bytes()
        assert hashlib.sha256(raw).hexdigest()=="93112f7697be143c6b164727138e946c1fcc1d62e0bc18b225f67dd09692975f"
        verifier=types.ModuleType("reviewed_manifest")
        exec(compile(raw,"reviewed_manifest","exec"),verifier.__dict__)
        verifier.PROFILES[profile]=paths
        receipt=verifier.verify((base/"manifest.json").read_bytes(),anchor,commit,profile,base/"src")
        assert receipt["verified_files"]==len(paths) and not receipt["execution_verified"]
    except Exception: fail("manifest","integrity")
    # The exact previously validated non-GUI extraction is separately pinned.
    expected={"doc-kind-core":"e75ae6510795e1b078f672bf5b857e907ce162ea6e3d5560612dd67b83ba1c58","ocr-core":"9bca5d58dd5d47feb912d2f1f9a1b1e08fab1cd1d8207e5bcebab6ac70da0342","pdf-core":"5e5b11ebfc8c320587194509e32abb3f769628c8c05eb886c1a4450c2befcd8c"}[profile]
    if hashlib.sha256((base/"Fixture.swift").read_bytes()).hexdigest()!=expected:fail("manifest","integrity")
    mark("PASS manifest")
    common=["/usr/bin/xcrun","swiftc","-parse-as-library","-target","arm64-apple-macos11.0","-module-cache-path",str(base/"modules")]
    if profile=="doc-kind-core":
        stage(base,"wire",["/usr/bin/python3","-I","-B","src/tests/doc-kind-model.py"],30,b"Core ML model wire 418 bytes, 76 reviewed weights and 8 synthetic scoring cases passed; native inference not executed here")
        stage(base,"model-generate",["/usr/bin/python3","-I","-B","src/packaging/doc_kind_model.py","DocKindModel.mlmodel"],30)
        data=(base/"DocKindModel.mlmodel").read_bytes()
        if len(data)!=418 or hashlib.sha256(data).hexdigest()!="1a3b8786726d7c6a313231bc17e11d458eca85e1684595b2d8870a840947ee13": fail("model-generate","wire-identity")
        stage(base,"model-compile",["/usr/bin/xcrun","coremlcompiler","compile","DocKindModel.mlmodel","."],120)
        if not (base/"DocKindModel.mlmodelc").is_dir(): fail("model-compile","missing-model")
        stage(base,"fixture-compile",common+["-D","LETTER_TEST_FIXTURES","-framework","Cocoa","-framework","CoreML","-framework","Accelerate","src/packaging/NativeDocKind.swift","Fixture.swift","-o","Fixture"],120)
        stage(base,"mach-o",["/usr/bin/lipo","-archs","Fixture"],10,b"arm64")
        stage(base,"actual-coreml",["./Fixture",str(base/"src/packaging/DocKindModel.json"),str(base/"DocKindModel.mlmodelc")],90,b"PASS actual Core ML CPU/default inference, Accelerate/scalar parity, abstention, bounds; non-GUI core fixture")
    elif profile=="ocr-core":
        stage(base,"fixture-compile",common+["-O","-D","LETTER_TEST_FIXTURES","-framework","Cocoa","-framework","WebKit","-framework","Vision","src/packaging/Updates.swift","src/packaging/NativeMedia.swift","Fixture.swift","-o","Fixture"],150)
        stage(base,"mach-o",["/usr/bin/lipo","-archs","Fixture"],10,b"arm64")
        data=stage(base,"actual-vision",["./Fixture"],150,b"PASS native Vision synthetic bilingual image, bounds, language fallback and cancellation; non-GUI")
        if b"Synthetic Chinese model available: true" in data.splitlines():mark("PASS chinese-recognized")
        elif b"Synthetic Chinese model available: false" in data.splitlines():mark("UNVERIFIED: chinese-model unavailable")
        else: fail("actual-vision","language-marker")
    else:
        stage(base,"fixture-compile",common+["-framework","Cocoa","-framework","PDFKit","src/packaging/NativePDFReview.swift","Fixture.swift","-o","Fixture"],120)
        stage(base,"mach-o",["/usr/bin/lipo","-archs","Fixture"],10,b"arm64")
        stage(base,"actual-pdfkit",["./Fixture"],90,b"PASS native PDFKit generated two-page import, annotation stripping, text search, source bytes and invalid/remote rejection; non-GUI")
    mark("PASS local-supplemental")
if __name__=="__main__": main()
