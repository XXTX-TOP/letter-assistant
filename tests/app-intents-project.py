"""Static generated-Xcode-project contract, not an Xcode build."""
from pathlib import Path
import importlib.util
import runpy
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
    assert "LETTER_APP_INTENTS_PREVIEW" in source
    assert "com.xxtx.letter-assistant.intents-preview" in source
    assert 'MACOSX_DEPLOYMENT_TARGET = "13.0"' in source
    assert "ENABLE_APP_INTENTS_METADATA_EXTRACTION" in source
    assert "-parse-as-library" in source
    expected = tuple(runpy.run_path(str(root / 'packaging/swift_build.py'))['SOURCES']) + ('packaging/NativeIntents.swift',)
    assert build.SOURCES == expected and len(set(expected)) == len(expected)
    for path in build.SOURCES + build.RESOURCES:
        assert str(root / path) in source, path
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
