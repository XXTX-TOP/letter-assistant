"""Static generated-Xcode-project contract, not an Xcode build."""
from pathlib import Path
import importlib.util
import runpy
import plistlib
import tempfile

root = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("intent_preview", root / "prototypes/app-intents/build.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)
with tempfile.TemporaryDirectory() as tmp:
    folder = Path(tmp) / "Preview.xcodeproj"
    build.generate_project(folder, root=root)
    source = (folder / "project.pbxproj").read_text()
    assert "PBXNativeTarget" in source and "com.apple.product-type.application" in source
    assert 'SWIFT_ACTIVE_COMPILATION_CONDITIONS = "LETTER_APP_INTENTS_PREVIEW";' in source
    assert "com.xxtx.letter-assistant.intents-preview" in source
    assert 'MACOSX_DEPLOYMENT_TARGET = "26.0"' in source
    assert 'ENABLE_APP_INTENTS_METADATA_EXTRACTION = "YES";' in source
    assert "-parse-as-library" in source
    expected = tuple(runpy.run_path(str(root / 'packaging/swift_build.py'))['SOURCES']) + ('packaging/NativeIntents.swift',)
    assert build.SOURCES == expected and len(set(expected)) == len(expected)
    for path in build.SOURCES + build.RESOURCES:
        assert str(root / path) in source, path
    assert {"dist/macos/OFDReader.html", "packaging/ofd/THIRD-PARTY-NOTICES.txt"} <= set(build.RESOURCES)
    assert len({Path(name).name for name in build.RESOURCES}) == len(build.RESOURCES)
    for name in build.RESOURCES:
        if not name.startswith("dist/"):
            assert (root / name).is_file(), name
    sqlite = "packaging/NativeFilingSQLite.swift"
    without = tuple(s for s in expected if s != sqlite)
    for include in [False, True]:
        variant = Path(tmp) / f"SQLite-{include}.xcodeproj"
        build.generate_project(variant, root=root, sources=without + ((sqlite,) if include else ()))
        generated = (variant / "project.pbxproj").read_text()
        assert generated.count('"-lsqlite3"') == generated.count(sqlite) == int(include)
    # Fake directories and bytes only. No system services or application launch.
    fake = Path(tmp) / "fixture"
    app = fake / "Preview.app"
    packed = app / "Contents/Resources"
    packed.mkdir(parents=True)
    info = app / "Contents/Info.plist"
    for name in build.RESOURCES:
        (fake / name).parent.mkdir(parents=True, exist_ok=True)
        (fake / name).write_text(name)
        (packed / Path(name).name).write_text(name)
    def rejected():
        try:
            build.verify_preview(app, fake)
        except SystemExit:
            return
        raise AssertionError("unsafe app fixture accepted")
    info.write_bytes(plistlib.dumps({"CFBundleIdentifier": "com.xxtx.letter-assistant"}))
    rejected()
    info.write_bytes(plistlib.dumps({"CFBundleIdentifier": build.BUNDLE_ID}))
    build.verify_preview(app, fake)
    (packed / "OFDReader.html").write_text("stale")
    rejected()
    (packed / "OFDReader.html").unlink()
    rejected()
    # Proof must belong to this target and bundle. Synthetic bytes only.
    log = f"ExtractAppIntentsMetadata (in target '{build.TARGET}' from project 'Preview')"
    def reject_metadata(text=log):
        try:
            build.verify_metadata(app, text)
        except SystemExit:
            return
        raise AssertionError("invalid metadata proof accepted")
    nested = packed / "Helper.app/Contents/Resources/Metadata.appintents"
    nested.mkdir(parents=True)
    (nested / "fixture").write_bytes(b"helper")
    reject_metadata()
    metadata = packed / "Metadata.appintents"
    metadata.mkdir()
    (metadata / ".DS_Store").write_bytes(b"hidden")
    (metadata / "empty").touch()
    reject_metadata()
    (metadata / "linked").symlink_to(info)
    reject_metadata()
    (metadata / "fixture").write_bytes(b"synthetic")
    reject_metadata("note: ExtractAppIntentsMetadata skipped")
    reject_metadata(log.replace(build.TARGET, "Helper"))
    assert build.verify_metadata(app, log) == 1
    # The proof does not replace shipping compiler input or update identity.
    shipping = (root / "packaging/swift_build.py").read_text()
    packaging = (root / "packaging/macos.sh").read_text()
    import re
    speech_usage = re.search(r"<key>NSSpeechRecognitionUsageDescription</key><string>([^<]+)</string>", packaging).group(1)
    assert ('INFOPLIST_KEY_NSSpeechRecognitionUsageDescription = "' + speech_usage + '";') in source
    assert "INFOPLIST_KEY_NSMicrophoneUsageDescription" not in source
    assert "packaging/NativeSpeech.swift" in build.SOURCES
    assert "NativeIntents.swift" not in shipping and "LETTER_APP_INTENTS_PREVIEW" not in packaging

# Exercise only the preview launcher's rejection and handoff contract. Never
# start an app, enumerate shortcuts, compile Swift or consult a real session.
from unittest.mock import patch

def launch_checks(app, temp, reject=False, arch="arm64"):
    launcher = root / "prototypes/app-intents/check_system.py"
    with patch("sys.argv", [str(launcher), "--app", str(app)]), \
         patch("os.environ", {"RUNNER_TEMP": str(temp)}), \
         patch("platform.system", return_value="Darwin"), patch("platform.machine", return_value="arm64"), \
         patch("subprocess.Popen", side_effect=AssertionError("No real commands in this fixture")), \
         patch("subprocess.check_output", return_value=arch), patch("subprocess.run") as run:
        try:
            runpy.run_path(str(launcher))
        except SystemExit as error:
            assert reject and error.code and run.call_count == 1, "unsafe launch or unexpected abort"
        else:
            assert not reject, "untrusted preview accepted"
    calls = [list(map(str, call.args[0])) for call in run.call_args_list]
    assert calls[0] == ["/bin/bash", str(root / "tests/mac-ci-runtime.sh")]
    assert all(call.kwargs.get("check") is True for call in run.call_args_list)
    return calls


with tempfile.TemporaryDirectory() as tmp:
    temp = Path(tmp).resolve()
    preview = temp / "letter-intents-proof/Build/LetterIntentsPreview.app"
    info = preview / "Contents/Info.plist"
    info.parent.mkdir(parents=True)
    executable = preview / "Contents/MacOS" / build.TARGET
    executable.parent.mkdir()
    executable.write_bytes(b"synthetic")
    metadata = {"CFBundleIdentifier": build.BUNDLE_ID, "CFBundleExecutable": build.TARGET}
    info.write_bytes(plistlib.dumps(dict(metadata, CFBundleIdentifier="com.xxtx.letter-assistant")))
    launch_checks(preview, temp, reject=True)
    info.write_bytes(plistlib.dumps(dict(metadata, CFBundleExecutable="OtherApp")))
    launch_checks(preview, temp, reject=True)
    info.write_bytes(plistlib.dumps(metadata))
    executable.unlink()
    executable.symlink_to(info)
    launch_checks(preview, temp, reject=True)
    executable.unlink()
    executable.write_bytes(b"synthetic")
    launch_checks(preview, temp, reject=True, arch="arm64 other")
    other = temp / preview.name
    preview.rename(other)
    launch_checks(other, temp, reject=True)
    other.rename(preview)
    runtime, verify, compile_driver, launch = launch_checks(preview, temp)
    assert verify == ["/usr/bin/codesign", "--verify", "--strict", "--deep", str(preview)]
    assert "arm64-apple-macos26.0" in compile_driver and str(root / "prototypes/app-intents/LaunchPreview.swift") in compile_driver
    assert launch == [compile_driver[compile_driver.index("-o") + 1], str(preview)]

print("PASS isolated Xcode preview project contract (not compiled on Linux)")
