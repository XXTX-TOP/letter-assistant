"""Synthetic proof that an original image cache rejects wrong content."""
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('image_cache', Path(__file__).with_name('cache-image.py'))
image = importlib.util.module_from_spec(spec)
spec.loader.exec_module(image)


def descriptor(data, path):
    sha = hashlib.sha256(data).hexdigest()
    (path/sha).write_bytes(data)
    return {'digest': 'sha256:'+sha, 'size': len(data)}


class CacheTests(unittest.TestCase):
    def test_verification(self):
        with tempfile.TemporaryDirectory() as temp:
            p = Path(temp)
            (p/'version').write_text('Directory Transport Version: 1.1\n')
            layer = descriptor(b'synthetic compressed layer', p)
            config = descriptor(json.dumps({'os':'linux', 'architecture':'arm64',
                'rootfs':{'diff_ids':['sha256:'+'0'*64]}}).encode(), p)
            data = json.dumps({'schemaVersion':2, 'mediaType':'application/vnd.docker.distribution.manifest.v2+json',
                'config':config, 'layers':[layer]}).encode()
            (p/'manifest.json').write_bytes(data)
            digest = hashlib.sha256(data).hexdigest()
            self.assertEqual(image.verify(p, digest, 'arm64'), config['digest'])
            with self.assertRaisesRegex(ValueError, 'platform mismatch'):
                image.verify(p, digest, 'amd64')
            with self.assertRaisesRegex(ValueError, 'SHA-256 mismatch'):
                image.verify(p, '1'*64, 'arm64')
            blob = p/layer['digest'].split(':')[1]
            blob.write_bytes(b'X' * layer['size'])
            with self.assertRaisesRegex(ValueError, 'SHA-256 mismatch'):
                image.verify(p, digest, 'arm64')
            blob.write_bytes(b'synthetic compressed layer')
            (p/'test-profile').mkdir()
            with self.assertRaisesRegex(ValueError, 'Unexpected registry cache entry'):
                image.verify(p, digest, 'arm64')
            (p/'test-profile').rmdir()
            blob.unlink()
            blob.symlink_to(p/'manifest.json')
            with self.assertRaisesRegex(ValueError, 'Missing or unsafe'):
                image.verify(p, digest, 'arm64')


if __name__ == '__main__':
    unittest.main()
