"""Sign checksums of the version's verified Mac components. No key belongs in the repository."""
from base64 import b64encode, b64decode
from hashlib import sha256
import argparse
import json
import os
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
KEY = Path.home() / ".config/letter-assistant/update-ed25519.key"
PUB = ROOT / "packaging/update-ed25519.pub"
MANIFEST = "LetterAssistant-Updates.json"
MAC26_MANIFEST = "LetterAssistant-Mac26-Updates.json"
LEGACY_SHA = "8eee77ba3808c6a4eb8f2f49ba9c26a52be153e5b9b4d75d924744171e247a21"
FIRST_ARM_ONLY_MAC = (1, 6, 19)
APP = "com.xxtx.letter-assistant"


def encode(value):
    return b64encode(value).decode("ascii")


def initialize():
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

    if PUB.exists() or KEY.exists() or KEY.is_symlink() or PUB.is_symlink():
        raise SystemExit("已有签名密钥或公钥。初始化不会覆盖或轮换它们。")
    KEY.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    if KEY.parent.resolve() != KEY.parent or KEY.parent.stat().st_mode & 0o077:
        raise SystemExit("请使用仅当前用户可读写的签名目录。")
    key = Ed25519PrivateKey.generate()
    with KEY.open("xb") as f:
        f.write(key.private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw,
                                  serialization.NoEncryption()))
    with PUB.open("x", encoding="ascii") as f:
        f.write(encode(key.public_key().public_bytes(serialization.Encoding.Raw,
                                                     serialization.PublicFormat.Raw)) + "\n")
    print("已在本机创建独立发布密钥。源码中仅保存校验公钥。")


def mac_arches(version):
    # Keep the standalone signer independent of imports from the checkout.
    if not isinstance(version, str) or not re.fullmatch(r"(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}", version, re.ASCII):
        raise ValueError("请用三段正式版号")
    if tuple(map(int, version.split("."))) < FIRST_ARM_ONLY_MAC:
        return ("arm64", "x86_64")
    return ("arm64",)


def payload(version, dist):
    files = {}
    arches = mac_arches(version)
    modern = arches == ("arm64",)
    suffix = "-Setup.pkg" if modern else ".pkg"
    for arch in arches:
        path = dist / f"LetterAssistant-{version}-macOS-{arch}{suffix}"
        if path.is_symlink() or not path.is_file() or not 1_000_000 <= path.stat().st_size <= 100_000_000:
            raise ValueError("安装包不存在或长度异常")
        files[arch] = {"bytes": path.stat().st_size, "sha256": sha256(path.read_bytes()).hexdigest()}
    info = {"app": APP, "schema": 1, "version": version, "files": files}
    if modern:
        info.update(schema=2, minimumSystemVersion="26.0")
    return json.dumps(info, separators=(",", ":"), sort_keys=True).encode("ascii")


def pinned_legacy(path, public):
    if path.is_symlink() or not path.is_file() or path.stat().st_size != 494:
        raise ValueError("缺少历史更新原件")
    raw = path.read_bytes()
    if sha256(raw).hexdigest() != LEGACY_SHA:
        raise ValueError("旧版更新清单已改变")
    envelope = json.loads(raw)
    contents = b64decode(envelope["payload"], validate=True)
    public.verify(b64decode(envelope["signature"], validate=True), contents)
    index = json.loads(contents)
    if (index["app"], index["schema"], index["version"], set(index["files"])) != (APP, 1, "1.6.18", {"arm64", "x86_64"}):
        raise ValueError("历史更新清单身份错误")
    return raw


def main():
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--initialize", action="store_true")
    modes.add_argument("--verify", action="store_true")
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--version", help="仅配合 --verify 核验历史版本的更新签名")
    args = parser.parse_args()
    if args.version is not None and not args.verify:
        parser.error("签名时必须使用当前项目版本")
    if args.initialize:
        initialize()
        return
    public = Ed25519PublicKey.from_public_bytes(b64decode(PUB.read_text().strip(), validate=True))
    version = json.loads((ROOT / ".codex-plugin/plugin.json").read_text(encoding="utf-8"))["version"]
    if args.version is not None:
        version = args.version
    data = payload(version, args.dist)
    modern = mac_arches(version) == ("arm64",)
    file = args.dist / (MAC26_MANIFEST if modern else MANIFEST)
    if modern:
        legacy = args.dist / MANIFEST
        if not args.verify and not legacy.exists():
            raw = pinned_legacy(ROOT / "packaging/legacy-updates-1.6.18.json", public)
            with legacy.open("xb") as output:
                output.write(raw)
        pinned_legacy(legacy, public)
        if file.is_symlink():
            raise ValueError("新版更新清单不能是链接")
    if not args.verify:
        if KEY.resolve() != KEY or KEY.stat().st_uid != os.getuid() or KEY.stat().st_mode & 0o077:
            raise SystemExit("请核对本机签名密钥的所有者和访问权限。")
        signing = Ed25519PrivateKey.from_private_bytes(KEY.read_bytes())
        signature = signing.sign(data)
        public.verify(signature, data)
        staging = file.with_suffix(".tmp")
        with staging.open("x", encoding="ascii") as f:
            json.dump({"payload": encode(data), "signature": encode(signature)}, f, separators=(",", ":"))
            f.write("\n")
        staging.replace(file)
    envelope = json.loads(file.read_text(encoding="ascii"))
    if b64decode(envelope["payload"], validate=True) != data:
        raise ValueError("描述文件与本次安装包不一致")
    public.verify(b64decode(envelope["signature"], validate=True), data)
    print(f"Verified macOS update {version} for", ", ".join(mac_arches(version)))


if __name__ == "__main__":
    main()
