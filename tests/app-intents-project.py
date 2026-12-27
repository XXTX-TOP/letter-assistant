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
    assert 'MACOSX_DEPLOYMENT_TARGET = "13.0"' in source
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
print("PASS isolated Xcode preview project contract (not compiled on Linux)")
