"""Synthetic protocol checks. Never use a machine's input method."""
from pathlib import Path
from tempfile import TemporaryDirectory
from linux import parse, require_file, verify_simplified


def rejects(fn, *args):
    try:
        fn(*args)
    except ValueError:
        return
    raise AssertionError(f"{fn.__name__} accepted invalid input")


good = 'version\tfixture\n1\t2\t0\t0\t11\t22\n2\t3\t0\t1\t10\t12\n'
_, samples = parse(good, 'ab')
if samples[-1]['exactSimplified'] is not None or samples[-1]['sameWordEitherScript'] != 1:
    raise AssertionError("traditional rank counted as simplified")
rejects(verify_simplified, samples)
verify_simplified(parse(good.replace('3\t0\t1', '3\t1\t1'), 'ab')[1])
for broken in (good[:15], good+good, good.replace('fixture', ''), good.replace('2\t3', '3\t3'),
               good.replace('3\t0\t1', '3\t2\t0'), good.replace('3\t0\t1', '0\t0\t0'),
               good.replace('3\t0\t1', '3\t0\t4'), good.replace('11', '-1')):
    rejects(parse, broken, 'ab')
with TemporaryDirectory() as d:
    path = Path(d)/'example.bin'
    rejects(require_file, path)
    path.touch()
    rejects(require_file, path)
print('PASS synthetic ranks, simplified control, 11 negative cases. No engine invoked.')
