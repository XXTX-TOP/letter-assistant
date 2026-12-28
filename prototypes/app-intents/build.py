"""Independent Xcode target for App Intents metadata, never a release build.

Xcode generates and embeds the App Intents metadata; the ordinary swiftc
packaging/cache and signing/release pipeline are intentionally unchanged.
"""
import argparse
import json
import os
from pathlib import Path
import platform
import plistlib
import runpy
import subprocess

ROOT = Path(__file__).resolve().parents[2]
# Keep the preview's native source list identical to the canonical shipping
# compiler input list, plus exactly this opt-in App Intents implementation.
SOURCES = tuple(runpy.run_path(str(ROOT / "packaging/swift_build.py"))["SOURCES"]) + (
    "packaging/NativeIntents.swift",
)
RESOURCES = (
    "dist/macos/LetterAssistant.html", "dist/macos/OFDReader.html",
    "packaging/ofd/THIRD-PARTY-NOTICES.txt", "LICENSE", "packaging/DocKindModel.json",
    "local_ai/qwen.py", "local_ai/qwen_manifest.json", "local_ai/qwen_runtime.json",
    "local_ai/model_manager.py", "local_ai/requirements-macos-arm64-py312.txt",
    "fonts/LetterFang.ttf", "fonts/Song.ttf",
    "fonts/Font-notice.txt", "fonts/Noto-OFL.txt", "fonts/Zhuque-OFL.txt", "packaging/Letter.icns",
)
if "packaging/NativeSemanticCompletion.swift" in SOURCES:
    RESOURCES += ("local_ai/completion.py", "local_ai/completion_candidates.json", "local_ai/completion_grammar.json")
TARGET = "LetterIntentsPreview"
BUNDLE_ID = "com.xxtx.letter-assistant.intents-preview"


def q(s):
    return json.dumps(str(s), ensure_ascii=False)


def plist(value):
    if isinstance(value, dict):
        return "{ " + " ".join(f"{key} = {plist(item)};" for key, item in value.items()) + " }"
    if isinstance(value, (list, tuple)):
        return "(" + ",".join(plist(item) for item in value) + ")"
    return q(value)


def verify_preview(app, root=ROOT):
    info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    if info.get("CFBundleIdentifier") != BUNDLE_ID:
        raise SystemExit("Unexpected preview bundle identifier")
    resources = app / "Contents/Resources"
    for name in RESOURCES:
        packed = resources / Path(name).name
        if not packed.is_file() or packed.is_symlink() or packed.read_bytes() != (root / name).read_bytes():
            raise SystemExit(f"Missing or altered preview resource: {name}")


def verify_metadata(app, log):
    # A diagnostic mentioning a skipped step, a helper bundle or a link to
    # unrelated files is not evidence for this preview application.
    if not any(line.strip().split(maxsplit=1)[:1] == ["ExtractAppIntentsMetadata"]
               and f"(in target '{TARGET}'" in line for line in log.splitlines()):
        raise SystemExit("Xcode did not prove metadata extraction for the preview target.")
    contents = app / "Contents"
    for parent in (contents / "Resources", contents):
        folder = parent / "Metadata.appintents"
        if contents.is_symlink() or parent.is_symlink() or folder.is_symlink() or not folder.is_dir():
            continue
        count = sum(1 for path in folder.rglob("*")
                    if not any(part.startswith(".") for part in path.relative_to(folder).parts)
                    and not path.is_symlink() and path.is_file() and path.stat().st_size > 0)
        if count:
            return count
    raise SystemExit("Preview metadata files missing or empty. No production package is created.")


def generate_project(folder, root=ROOT, sources=SOURCES):
    objects = {}

    def obj(isa, **fields):
        key = f"{len(objects)+1:024X}"
        objects[key] = {"isa": isa, **fields}
        return key

    source_refs, source_builds = [], []
    resource_refs, resource_builds = [], []
    for name in sources:
        ref = obj("PBXFileReference", lastKnownFileType="sourcecode.swift", path=str(root / name), sourceTree="<absolute>")
        source_refs.append(ref)
        source_builds.append(obj("PBXBuildFile", fileRef=ref))
    for name in RESOURCES:
        ref = obj("PBXFileReference", lastKnownFileType="file", path=str(root / name), sourceTree="<absolute>")
        resource_refs.append(ref)
        resource_builds.append(obj("PBXBuildFile", fileRef=ref))
    product = obj("PBXFileReference", explicitFileType="wrapper.application", path=TARGET + ".app",
                  includeInIndex="0", sourceTree="BUILT_PRODUCTS_DIR")
    products = obj("PBXGroup", children=[product], name="Products", sourceTree="<group>")
    group = obj("PBXGroup", children=source_refs + resource_refs + [products], sourceTree="<group>")
    source_phase = obj("PBXSourcesBuildPhase", buildActionMask="2147483647", files=source_builds, runOnlyForDeploymentPostprocessing="0")
    frameworks = obj("PBXFrameworksBuildPhase", buildActionMask="2147483647", files=[], runOnlyForDeploymentPostprocessing="0")
    resources = obj("PBXResourcesBuildPhase", buildActionMask="2147483647", files=resource_builds, runOnlyForDeploymentPostprocessing="0")
    common = {
        "ARCHS": "arm64", "SDKROOT": "macosx", "MACOSX_DEPLOYMENT_TARGET": "26.0", "SWIFT_VERSION": "5.0",
        "SWIFT_OPTIMIZATION_LEVEL": "-Onone", "CODE_SIGNING_ALLOWED": "NO",
        "CODE_SIGNING_REQUIRED": "NO", "ENABLE_APP_INTENTS_METADATA_EXTRACTION": "YES",
    }
    project_config = obj("XCBuildConfiguration", buildSettings=common, name="Debug")
    project_configs = obj("XCConfigurationList", buildConfigurations=[project_config], defaultConfigurationIsVisible="0", defaultConfigurationName="Debug")
    target_config = obj("XCBuildConfiguration", buildSettings={
        **common, "PRODUCT_NAME": TARGET, "PRODUCT_BUNDLE_IDENTIFIER": BUNDLE_ID,
        "PRODUCT_MODULE_NAME": TARGET, "GENERATE_INFOPLIST_FILE": "YES",
        "INFOPLIST_KEY_CFBundleDisplayName": "工作联系函助手快捷指令预览",
        "INFOPLIST_KEY_CFBundleName": "工作联系函助手快捷指令预览",
        "INFOPLIST_KEY_CFBundleDevelopmentRegion": "zh_CN",
        "MARKETING_VERSION": "1.0", "CURRENT_PROJECT_VERSION": "1",
        "SWIFT_ACTIVE_COMPILATION_CONDITIONS": "LETTER_APP_INTENTS_PREVIEW",
        # The existing @main entry is in main.swift; preserve the shipping
        # swiftc parse-as-library compilation mode in the Xcode target.
        "OTHER_SWIFT_FLAGS": ["-parse-as-library"],
        "OTHER_LDFLAGS": ["-framework", "Cocoa", "-framework", "WebKit"] +
                          (["-lsqlite3"] if "packaging/NativeFilingSQLite.swift" in sources else []),
        "INFOPLIST_KEY_NSSpeechRecognitionUsageDescription": "仅在您选定本机录音并开始识别时，使用本地语音模型转写，不启动麦克风或上传录音。",
        "INFOPLIST_KEY_NSAppleEventsUsageDescription": "预览仅供文种切换验证，用户主动选择核对时方可打开本机 Word 副本。",
        "INFOPLIST_KEY_NSLocalNetworkUsageDescription": "仅在用户选择同网协作时使用。",
    }, name="Debug")
    target_configs = obj("XCConfigurationList", buildConfigurations=[target_config], defaultConfigurationIsVisible="0", defaultConfigurationName="Debug")
    target = obj("PBXNativeTarget", buildConfigurationList=target_configs, buildPhases=[source_phase, frameworks, resources],
                 buildRules=[], dependencies=[], name=TARGET, productName=TARGET, productReference=product,
                 productType="com.apple.product-type.application")
    project = obj("PBXProject", attributes={"LastUpgradeCheck":"2600"}, buildConfigurationList=project_configs,
                  compatibilityVersion="Xcode 14.0", developmentRegion="zh_CN", hasScannedForEncodings="0",
                  knownRegions=["zh_CN", "en", "Base"], mainGroup=group, productRefGroup=products,
                  projectDirPath="", projectRoot="", targets=[target])
    folder.mkdir(parents=True, exist_ok=False)
    (folder / "project.pbxproj").write_text("// !$*UTF8*$!\n" + plist({
        "archiveVersion": "1", "classes": {}, "objectVersion": "56", "objects": objects, "rootObject": project,
    }) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True, help="Dedicated non-existing preview build directory")
    parser.add_argument("--metadata-only", action="store_true", help="Do not sign or launch the synthetic preview app")
    args = parser.parse_args()
    if (platform.system(), platform.machine()) != ("Darwin", "arm64"):
        raise SystemExit("App Intents metadata proof requires native Apple Silicon and Xcode.")
    if os.getenv("CI") or os.getenv("GITHUB_ACTIONS"):
        subprocess.run(["/bin/bash", ROOT / "tests/mac-ci-runtime.sh"], check=True)
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=False)
    project = output / (TARGET + ".xcodeproj")
    generate_project(project)
    subprocess.run(["python3", "build.py", "--macos"], cwd=ROOT, check=True)
    subprocess.run(["python3", "-B", "packaging/ofd/build.py"], cwd=ROOT, check=True)
    for name in list(SOURCES) + list(RESOURCES):
        if not (ROOT / name).is_file():
            raise SystemExit(f"Required preview input missing: {name}")
    command = ["xcodebuild", "-project", str(project), "-target", TARGET, "-configuration", "Debug",
               "-sdk", "macosx", "-arch", "arm64", f"CONFIGURATION_BUILD_DIR={output / 'Build'}",
               f"OBJROOT={output / 'Obj'}", f"SYMROOT={output / 'Sym'}", "build"]
    with (output / "build.log").open("w") as log:
        result = subprocess.run(command, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT)
    if result.returncode:
        # The isolated VM uses source-only synthetic data. Keep build errors visible.
        print((output / "build.log").read_text()[-16000:])
        raise SystemExit(result.returncode)
    app = output / "Build" / (TARGET + ".app")
    if subprocess.check_output(["/usr/bin/lipo", "-archs", app / "Contents/MacOS" / TARGET], text=True).strip() != "arm64":
        raise SystemExit("Unexpected App Intents preview architecture.")
    verify_preview(app)
    count = verify_metadata(app, (output / "build.log").read_text())
    if args.metadata_only:
        print(f"Xcode App Intents metadata extraction: {count} nonempty files; metadata-only proof, no signing or launch.")
        return
    subprocess.run(["codesign", "--force", "--sign", "-", "--identifier", BUNDLE_ID, str(app)], check=True)
    subprocess.run(["codesign", "--verify", "--strict", "--deep", str(app)], check=True)
    print(f"Xcode App Intents metadata extraction: {count} nonempty files; preview app ad-hoc signed.")
    print(app)


if __name__ == "__main__":
    main()
