"""Standalone hosted negative check. Use only a reviewed patched proof and its synthetic fixtures."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile

def main(exe, grammar, fixtures):
    inputs = (fixtures / 'native-contexts.jsonl').read_bytes().splitlines()
    expected = (fixtures / 'native-results.jsonl').read_bytes().splitlines()
    fixed = fixtures / 'fixed-expected.jsonl'
    assert len(inputs) == len(expected) == 17842 and fixed.is_file()
    with tempfile.TemporaryDirectory() as d:
        paths = [Path(d) / k for k in ('in.jsonl', 'expected.jsonl')]
        def reject(stage, left, right, include_fixed=True):
            for p, rows in zip(paths, (left, right)):
                p.write_bytes(b'\n'.join(rows)+b'\n')
            args = [exe, grammar, *paths] + ([fixed] if include_fixed else [])
            r = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                               text=True, timeout=30)
            if (r.returncode != 1 or 'PASS native/worker' in r.stdout or
                ('FAIL native/worker stage=' + stage) not in r.stdout.splitlines()):
                raise RuntimeError((stage, r.returncode, r.stdout[-300:]))
            print('rejected', stage)
        reject('fixture-arguments', [], [], False)
        reject('fixture-coverage', inputs[:-128], expected[:-128])
        reject('fixture-coverage', inputs[:-1]+inputs[:1], expected[:-1]+expected[:1])
        nil = dict(actual=None, used=[], hints=[], ranked=[], shortlist=[], fallback=[])
        def encode(row):
            return json.dumps(row, separators=(',', ':')).encode()
        empty=[encode(dict(nil,id=json.loads(row)['id'])) for row in inputs]
        reject('fixture-coverage', inputs, empty)
        first = dict(id=json.loads(inputs[0])['id'], kind='函', prefix='仅用合成样本', recent=None, admitted=False)
        for key in ('used','hints'):
            wrong = dict(nil, id=first['id'])
            wrong[key]=['错误线索']
            reject('cues sample=1', [encode(first)]+inputs[1:], [encode(wrong)]+expected[1:])

if __name__ == '__main__':
    main(*(Path(x).resolve(strict=True) for x in sys.argv[1:]))
