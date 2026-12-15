"""Receipt checks use only synthetic data and the repository public verifier."""
from base64 import b64encode
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from cryptography.exceptions import InvalidSignature

from update_receipt import ARCHES, UPDATES, compare, digest, unpack


class UpdateTests(unittest.TestCase):
    def setUp(self):
        self.envelope = b"test correlation only"
        self.signed = {"app": "com.xxtx.letter-assistant", "version": "7.0.1",
                       "schema": 1, "files": {}}
        self.metadata = {"tagName": "v7.0.1", "assets": [
            {"name": UPDATES, "size": len(self.envelope), "digest": "sha256:" + digest(self.envelope)}
        ]}
        for arch in ARCHES:
            self.signed["files"][arch] = {"bytes": 1000000, "sha256": digest(arch.encode())}
            self.metadata["assets"].append({"name": f"LetterAssistant-7.0.1-macOS-{arch}.pkg",
                                            "size": 1000000, "digest": "sha256:" + digest(arch.encode())})

    def test_metadata_is_not_an_install(self):
        result = compare(self.metadata, self.envelope, self.signed)
        self.assertFalse(result["component_bytes_checked"])
        self.assertFalse(result["platform_signature_checked"])
        with TemporaryDirectory() as tmp:
            first = self.metadata["assets"][1]
            (Path(tmp) / first["name"]).write_bytes(b"wrong content")
            with self.assertRaisesRegex(ValueError, "Downloaded component"):
                compare(self.metadata, self.envelope, self.signed, Path(tmp))

    def test_duplicate_or_ambiguous(self):
        self.metadata["assets"].append(self.metadata["assets"][1])
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            compare(self.metadata, self.envelope, self.signed)
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            unpack(b'{"payload":"A","payload":"B"}')

    def test_untrusted_signature(self):
        invalid = {"payload": b64encode(b"sample").decode(), "signature": b64encode(bytes(64)).decode()}
        with self.assertRaises(InvalidSignature):
            unpack(json.dumps(invalid).encode())

    def test_substituted_size(self):
        self.signed["files"][ARCHES[0]]["bytes"] += 1
        with self.assertRaisesRegex(ValueError, "metadata mismatch"):
            compare(self.metadata, self.envelope, self.signed)


if __name__ == "__main__":
    unittest.main()
