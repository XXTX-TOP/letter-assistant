"""Offline package policy. Reads scripts and uses temporary synthetic files only."""
import argparse
from pathlib import Path, PureWindowsPath
import re
from runpy import run_path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
DATA = run_path(str(ROOT / "tests/windows-user-files.py"))
ID = "{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"


def text(file):
    return (ROOT / file).read_text(encoding="utf-8")


def require(condition, label):
    if not condition:
        raise ValueError(label)


def reject(action, label):
    try:
        action()
    except ValueError:
        return
    raise AssertionError(label)


def inspect_guards(source):
    lines = [line.strip() for line in source.splitlines() if line.strip() and not line.strip().startswith(';')]
    require(lines.count('Delete "${target}"') == 1, "expected one guarded file removal")
    require([x for x in lines if re.match(r'(?i)^(delete\w*|rmdir)\b', x)] == ['Delete "${target}"'],
            "extra deletion in shared macros")
    for phase in ('CheckDestination','RecordFile','RemoveOwned'):
        require(lines.count('!insertmacro OwnedFiles '+phase) == 1, "inventory coverage "+phase)
    for condition in ('${AndIf} $6 = 1','IntOp $4 $4 & 0x410','${OrIf} $R8 != $R2',
                      'Call un.CheckRegistration','${OrIf} $R2 != "1"'):
        require(condition in lines, "missing installer guard "+condition)
    require("MsiGetFileHashW" in source and "GetFileInformationByHandle" in source,
            "missing content or identity check")
    preflight = lines.index("Function CheckTargets")
    require(lines[preflight+1:preflight+3] == ["Call CheckInstall","!insertmacro OwnedFiles CheckDestination"],
            "directory and ownership must be rechecked before extraction")
    guarded = lines[lines.index("!macro RemoveOwned target"):]
    next_steps = ['Call un.FileStamp','ClearErrors','ReadRegStr $R2 HKCU "${FILE_KEY}\\Files" "${target}"',
                  '${If} ${Errors}', '${OrIf} $R2 == ""', '${OrIf} $R8 == ""', 'Call un.RemovalBlocked',
                  '${ElseIf} $R8 == $R2','ClearErrors','Delete "${target}"','${If} ${Errors}',
                  '${OrIf} ${FileExists} "${target}"','Call un.RemovalBlocked']
    require(guarded[3:3+len(next_steps)] == next_steps, "unchecked changed or unverifiable file")
    stamp = lines[lines.index("!macro RecordFile target"):lines.index("!macro RemoveOwned target")]
    require(stamp[3:14] == [
        '${If} $R8 == ""', 'StrCpy $R4 "${target}"', '${Else}', 'ClearErrors',
        'WriteRegStr HKCU "${FILE_KEY}\\Files" "${target}" "$R8"', '${If} ${Errors}',
        'StrCpy $R4 "${target}"', '${Else}', 'ReadRegStr $R2 HKCU "${FILE_KEY}\\Files" "${target}"',
        '${If} ${Errors}', '${OrIf} $R2 != $R8'], "unchecked installation receipt")
    require(lines.index('WriteRegStr HKCU "${key}" "FileRecords" "pending"') <
            lines.index('!insertmacro OwnedFiles RecordFile') <
            lines.index('StrCmp $R4 "" 0 incomplete') <
            lines.index('WriteRegStr HKCU "${key}" "FileRecords" "1"') <
            lines.index('StrCmp $R2 "1" 0 incomplete'), "premature completion marker")
    require('SetErrorLevel 6' in lines and 'SetErrorLevel 7' in lines, "silent incomplete operation")


def inspect_nsis(source, product, shortcut, key):
    directory, owned = DATA["PRODUCTS"][product]
    inside = {'"$INSTDIR\\' + n + '"' for n in owned}
    links = {'"$' + location + '\\$' + '{' + shortcut + '}.lnk"'
             for location in ("DESKTOP", "SMPROGRAMS")}
    lines = [line.strip() for line in source.splitlines() if line.strip() and not line.strip().startswith(';')]
    require("RequestExecutionLevel user" in lines, "installer must be per-user")
    require('InstallDir "$LOCALAPPDATA\\Programs\\' + directory + '"' in lines, "unexpected destination")
    init = lines[lines.index("Function .onInit"):lines.index("FunctionEnd")]
    require("!insertmacro RequireWindows10" in init, "missing OS check")
    prefix = "!insertmacro ${operation} "
    checked = [line.removeprefix(prefix) for line in lines if line.startswith(prefix)]
    require(sorted(checked) == sorted(inside | links), "incomplete installation inventory")
    require(checked[-1] == '"$INSTDIR\\Uninstall.exe"', "uninstaller must be removed last")
    require("Call CheckInstall" in init and lines.count("Call CheckTargets") == 1, "incomplete preflight")
    require('!insertmacro InstallationPolicy "${'+key+'}"' in source, "missing uninstall location guard")
    require(lines[lines.index('SetOutPath "$INSTDIR"')-1] == 'Call CheckTargets', "missing final preflight")
    require(lines.count('Call RecordPayload') == 1 and
            max(i for i,line in enumerate(lines) if line.lower().startswith(('createshortcut ','file ','writeuninstaller '))) <
            lines.index('Call RecordPayload') < next(i for i,line in enumerate(lines) if line.startswith('WriteRegStr ')),
            "file receipts must follow extraction and precede registration")
    require(lines.count('Call RecordInstall') == 1 and
            lines.index('WriteUninstaller "$INSTDIR\\Uninstall.exe"') < lines.index('Call RecordInstall') <
            lines.index('Section "Uninstall"') < lines.index('!insertmacro RemoveInstallation'),
            "incomplete receipt or guarded cleanup")
    require('SetOutPath "$INSTDIR"' in lines, "unexpected output directory")
    written = []
    for line in lines:
        if line.lower().startswith('file '):
            match = re.fullmatch(r'File (?:/oname=([A-Za-z.]+) )?"([^"*?]+)"', line)
            require(match, "unexpected extraction mode")
            written.append(match[1] or PureWindowsPath(match[2]).name)
    require(sorted(written) == sorted(owned - {"Uninstall.exe"}), "unexpected installed files")
    allowed = {'DeleteRegKey HKCU "$' + '{' + key + '}"', 'RMDir "$INSTDIR"'}
    removal = [line for line in lines if re.match(r"(?i)^(delete\w*|rmdir)\b",line)]
    require(sorted(allowed) == sorted(removal), "unrecognized removal script")
    require('Section "Uninstall"' in lines, "uninstaller required")
    require(all(lines.index(x)>lines.index('Section "Uninstall"') for x in removal), "deletion during install")


def inspect_msi(xml):
    root = ElementTree.fromstring(xml)
    files = {PureWindowsPath(item.attrib["Source"]).name for item in root.findall(".//{*}File")}
    require(files == DATA["PRODUCTS"]["arm64"][1], "MSI writes unexpected payload")
    cleanup = [(element.get("Directory"),element.get("On")) for element in root.findall(".//{*}RemoveFolder")]
    require(cleanup == [("INSTALLDIR","uninstall")], "MSI folder cleanup changed")
    for action in ("RemoveFile","RemoveFolderEx","CustomAction"):
        require(root.find(".//{*}"+action) is None, "unexpected MSI action " + action)


def simulate_monitor():
    # This exercises only the test observer, not Windows Installer or NSIS.
    with TemporaryDirectory() as tmp:
        root = Path(tmp)
        local = root / "synthetic"
        folder, examples = DATA["samples"](local, "native")
        monitor = DATA["check"]
        monitor(local, root, "native", "seed")
        reject(lambda:monitor(local, root, "native", "seed"), "fixture overwrite")
        before = {p:p.read_bytes() for p in examples}
        for name in DATA["PRODUCTS"]["native"][1]:
            (folder / name).write_bytes(b"program fixture")
        monitor(local, root, "native", "installed")
        reject(lambda:monitor(local, root, "native", "removed"), "leftover binaries")
        for name in DATA["PRODUCTS"]["native"][1]:
            (folder / name).unlink()
        monitor(local, root, "native", "removed")
        require(before == {p:p.read_bytes() for p in examples}, "fixture changed")
        next(iter(examples)).write_bytes(b"changed")
        reject(lambda:monitor(local, root, "native", "removed"), "missing draft safety")



def simulate_receipts():
    # These are plain test bytes. The model exercises the hosted observer's
    # requirements and does not claim to execute any Windows API.
    with TemporaryDirectory(prefix="LA02-receipts-") as tmp:
        runner = Path(tmp)
        for defect in ("none", "ignore-content", "ignore-identity", "remove-everything"):
            local = runner/defect
            local.mkdir()
            product = "native"
            DATA["check"](local, local, product, "seed")
            root,_ = DATA["samples"](local, product)
            setup = local/"model-only"
            receipts = {}

            def fingerprint(file):
                identity = file.stat().st_ino if defect != "ignore-identity" else None
                content = file.read_bytes() if defect != "ignore-content" else None
                return identity,content

            def model(tool, expected):
                changed = {path for path, value in receipts.items() if fingerprint(path) != value}
                if tool == setup:
                    if changed:
                        require(expected == 5, "incorrect model refusal")
                        return
                    require(expected == 0, "accepted a changed destination")
                    for name in DATA["PRODUCTS"][product][1]:
                        path = root/name
                        path.write_bytes(b"stand-in program file")
                        receipts[path] = fingerprint(path)
                else:
                    require(tool == root/"Uninstall.exe" and expected == 0, "unknown model command")
                    if defect == "remove-everything":
                        changed = set()
                    for path in receipts.keys()-changed:
                        path.unlink()

            def run():
                DATA["replacements"](local,local,product,setup,model)
            if defect == "none":
                run()
            else:
                reject(run, defect)
    print("Synthetic observer rejected missing content, identity or removal checks. No Windows code ran.")


def inspect_expanded(base, script, product, flags):
    # Check the actual resolved key, file paths and comparisons in each
    # generated installer, independently of the source macro declarations.
    output = subprocess.check_output(["makensis","-SAFEPPO",*flags,script],
                                    cwd=base,timeout=20).decode("utf-8-sig")
    name = "XXTXLetterAssistant" if product=="editor" else "XXTXLetterNative"
    subkey = "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\"+name+"\\Files"
    key = re.escape(subkey)
    records = re.findall(r'^WriteRegStr HKCU "'+key+r'" "([^"]+)" "\$R8"\s*$',output,re.M)
    checks = re.findall(r'^ReadRegStr \$R2 HKCU "'+key+r'" "([^"]+)"\s*$',output,re.M)
    removed = re.findall(r'^Delete "([^"]+)"\s*$',output,re.M)
    expected = DATA["PRODUCTS"][product][1]
    require(records == removed and checks == records*3 and len(set(records))==len(expected)+2,
            "expanded inventory does not match all sets of checks")
    require({PureWindowsPath(path).name for path in records if path.startswith("$INSTDIR\\")} == expected,
            "unexpected expanded program component")
    require(output.count("Call un.FileStamp")==len(records) and
            output.count("Call FileStamp")==2*len(records),"missing expanded identity checks")
    print(product,len(records),"expanded program and shortcut paths match preflight, recording, readback and removal")


def compile_sample(icon):
    """Compile a launcher, editor installer and one x64 installer shell, never run them."""
    with TemporaryDirectory(prefix="LA02-win-") as tmp:
        base = Path(tmp)
        for folder in ("packaging","fonts","dist/windows-native",".codex-plugin","windows-native"):
            (base/folder).mkdir(parents=True)
        for file in ("packaging/windows-scope.nsh", "packaging/windows.sh",
                     "packaging/windows.nsi", "windows-native/installer.nsi"):
            shutil.copyfile(ROOT/file,base/file)
        shutil.copyfile(icon,base/"packaging/Letter.ico")
        (base/".codex-plugin/plugin.json").write_text('{"version":"1.6.12"}',encoding="utf8")
        (base/"build.py").write_text(
            "from pathlib import Path\nPath('dist/LetterAssistant.html').write_bytes(b'<title>fixture</title>')\n",
            encoding="utf8")
        for name in ("Noto-OFL.txt","Zhuque-OFL.txt","Font-notice.txt"):
            (base/"fonts"/name).write_text("fixture",encoding="utf8")
        for name in DATA["PRODUCTS"]["native"][1] - {"Uninstall.exe"}:
            (base/"dist/windows-native"/name).write_text("fixture",encoding="utf8")
        subprocess.run(["sh","packaging/windows.sh"],cwd=base,check=True,timeout=30)
        subprocess.run(["makensis","-WX","-V2","-DARCH=x64","-DRELEASE=1.6.12",
                        "windows-native/installer.nsi"],cwd=base,check=True,timeout=30)
        inspect_expanded(base,"packaging/windows.nsi","editor",["-DVER=1.6.12"])
        inspect_expanded(base,"windows-native/installer.nsi","native",["-DARCH=x64","-DRELEASE=1.6.12"])
        outputs = {"Launch-Win10-11.exe", "LetterAssistant-1.6.12-Win10-11-Setup.exe",
                   "windows-native/LetterAssistant-1.6.12-Native-Windows-x64-Setup.exe"}
        actual = {p.relative_to(base/"dist").as_posix() for p in (base/"dist").rglob("*.exe")
                  if p.read_bytes().startswith(b"MZ")}
        require(outputs == actual, "unexpected NSIS output")
        for name in sorted(actual):
            pe = (base/"dist"/name).read_bytes()
            ids = re.findall(rb'<(?:\w+:)?supportedOS\b[^>]*\bId="([^"]+)"',pe)
            require(ids == [ID.encode("ascii")], "compatibility manifest " + name)
            print("Compiled shell", name, "supports only", ID)
        print("Temporary fixture, no installer was launched or kept.")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--nsis-fixture", type=Path, metavar="ICON",
                        help="Compile disposable NSIS shells with a stock .ico on macOS or Linux")
    args = parser.parse_args()
    scripts = ["packaging/windows.nsi","packaging/windows.sh","packaging/windows-scope.nsh",
               "windows-native/installer.nsi","windows-native/build.cmd",".github/workflows/windows.yml"]
    source = "\n".join(map(text,scripts))
    require(not re.search(r"Win7-8|AtLeastWin7|windows 7|DLEGACY|ifdef LEGACY|0x0601",source,re.I),
            "retired target in an active installer or check")
    require("AtLeastWin10" in source and "ManifestSupportedOS " + ID in source, "missing modern Windows guard")
    require("/D_WIN32_WINNT=0x0A00" in source, "unexpected native target")
    require("Win10-11-Setup.exe" in text("packaging/windows.sh"), "wrong build target")
    guards = text("packaging/windows-scope.nsh")
    inspect_guards(guards)
    for guard in ('${ElseIf} $R8 == $R2','${OrIf} $R8 == ""','MsiGetFileHashW',
                  'GetFileInformationByHandle','!insertmacro OwnedFiles RecordFile',
                  '${OrIf} $R2 != $R8', 'StrCmp $R4 "" 0 incomplete', 'SetErrorLevel 7'):
        reject(lambda:inspect_guards(guards.replace(guard,'disconnected')), guard)
    print("Guarded removal, 8 missing proof cases rejected")
    workflow = text(".github/workflows/windows.yml")
    require("Win10-11-Setup.exe" in workflow and "Win*-Setup" not in workflow, "ambiguous CI selection")
    manifest = ElementTree.parse(ROOT / "windows-native/application.manifest")
    require([item.get("Id") for item in manifest.findall(".//{*}supportedOS")] == [ID], "OS declaration")
    for file, product, label, key in (("packaging/windows.nsi","editor","APP","KEY"),
                                      ("windows-native/installer.nsi","native","PRODUCT","REMOVEKEY")):
        src = text(file)
        inspect_nsis(src,product,label,key)
        reject(lambda:inspect_nsis(src.replace("RMDir ", "RMDir /r "),product,label,key),"recursive removal")
        reject(lambda:inspect_nsis(src+'\nDelete "$INSTDIR\\*"\n',product,label,key),"wildcard removal")
        reject(lambda:inspect_nsis(src.replace('Call CheckInstall',''),product,label,key), "preflight")
        reject(lambda:inspect_nsis(src.replace('Call RecordPayload',''),product,label,key), "receipt capture")
        reject(lambda:inspect_nsis(src.replace('${operation} "$INSTDIR\\Uninstall.exe"',
                                           '${operation} "$INSTDIR\\test.txt"'),product,label,key), "wrong inventory")
        print(product, "explicit install and uninstall paths, negative cleanup cases OK")
    msi = text("packaging/windows-arm64/package.wxs")
    inspect_msi(msi)
    reject(lambda:inspect_msi(msi.replace("</Package>",'<RemoveFile Name="*" /></Package>')), "MSI wildcard")
    print("ARM64 MSI declared payload and single directory cleanup checked")
    simulate_monitor()
    print("Synthetic observer caught duplicate seeding, modified draft and remaining binaries. No installation.")
    simulate_receipts()
    if args.nsis_fixture:
        compile_sample(args.nsis_fixture)
