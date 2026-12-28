"""Recompute the public, fixed-position experiment. No acceptance inference."""
from collections import defaultdict
import hashlib
import json
import math
from pathlib import Path
import sys


def require(ok, label):
    if not ok:
        raise ValueError(label)


def combine(local, model):
    """Keep the editor's first choices, fill unused *character* positions."""
    # This is an offline simulation, not the multi-word UI ordering.
    seen = dict.fromkeys(c for c in local['next'] + model['next'] if c)
    return list(seen)[:3]


def measure(args):
    data = Path(__file__).with_name('fixed12.json').read_bytes()
    require(hashlib.sha256(data).hexdigest() ==
            '6c77894206848340f85b87f1ea001bfa4e29fe873599fdb03faadcd64e0a89eb',
            'corpus mismatch')
    sentences = json.loads(data)
    universe = {(i,p): s[p] for i,s in enumerate(sentences) for p in (5,6,7,8)}
    modes = defaultdict(dict)
    for path in args:
        for line in Path(path).read_text().splitlines():
            r = json.loads(line)
            require(isinstance(r, dict) and type(r.get('case')) is int and
                    type(r.get('pos')) is int, 'invalid position')
            key = r['case'], r['pos']
            mode = r['mode']
            require(mode in ('standard', 'experimental', 'full', 'kv', 'framed'), 'unknown mode')
            require(key in universe and universe[key] == r['expected'], 'wrong target')
            require(key not in modes[mode], 'duplicate row')
            choices = r['next']
            require(isinstance(choices, list) and len(choices) <= 3 and
                    all(isinstance(c,str) and (not c or len(c) == 1 and '\u3400' <= c <= '\u9fff')
                        for c in choices), 'bad choices')
            if mode in ('full','kv','framed'):
                require(set(r) == {'case', 'pos', 'mode', 'expected', 'next', 'ids', 'tokens',
                                   'reused', 'extra', 'tokenUs', 'decodedUs'}, 'invalid model row')
                require(all(type(r[k]) is int for k in ('reused', 'tokens', 'extra', 'tokenUs', 'decodedUs'))
                        and 0 <= r['extra'] <= 2, 'invalid model counters')
                require(isinstance(r['ids'], list), 'expected token list')
                require(len(choices) == len(r['ids']) == 3, 'missing raw token')
                require(len(set(r['ids'])) == 3 and all(type(i) is int and 0 <= i < 151936
                                                       for i in r['ids']), 'bad token IDs')
                require(0 <= r['reused'] < r['tokens'] <= 120 and 0 < r['tokenUs'] <= r['decodedUs'],
                        'invalid timing or cache')
                if mode == 'full' or key[1] == 5:
                    require(not r['reused'], 'stale KV')
            else:
                require(set(r) == {'case', 'pos', 'mode', 'expected', 'next', 'primary'} and
                        all(choices), 'invalid rule row')
                require(r['primary'] == '' or choices and r['primary'] == choices[0], 'bad primary')
            modes[mode][key] = r
    require(set(modes)-{'framed'} == {'standard','experimental','full','kv'}, 'need both rule and model arms')
    for (index, pos), row in modes['kv'].items():
        require((index, pos) in modes['full'] and
                modes['full'][index, pos]['tokens'] == row['tokens'], 'prefix length mismatch')
    result = {}
    for mode, series in modes.items():
        require(series.keys() == universe.keys(), 'incomplete comparison')
        if mode in ('kv', 'framed'):
            for (case, pos), sample in series.items():
                if pos > 5:
                    require(sample['reused'] <= series[case, pos-1]['tokens'], 'impossible reuse')
        rows = list(series.values())
        primary = [r['primary'] if 'primary' in r else r['next'][0] for r in rows]
        stats = dict(positions=len(series), anyHan=sum(any(r['next']) for r in rows),
                     hasPrimary=sum(map(bool,primary)),
                     first=sum(p == r['expected'] for p,r in zip(primary,rows)),
                     top3=sum(r['expected'] in r['next'] for r in rows))
        if mode in ('full','kv','framed'):
            stats['reusedPositions'] = sum(r['reused'] > 0 for r in rows)
            for group, data in [('all',rows), ('shared',[r for r in rows if r['reused']])]:
                if not data:
                    continue
                ms = sorted(r['decodedUs']/1000 for r in data)
                stats[group+'DecodedMs'] = {f'p{p}': ms[math.ceil(p*len(ms)/100)-1] for p in [50,95,99]}
        result[mode] = stats
    result['modelNextDiffs'] = sum(modes['kv'][k]['next'] != modes['full'][k]['next'] for k in universe)
    result['modelTokenDiffs'] = sum(modes['kv'][k]['ids'] != modes['full'][k]['ids'] for k in universe)
    result['distinctPrimaryFromModel'] = sum(
        not modes['experimental'][k]['primary'] and modes['kv'][k]['next'][0] == target
        for k,target in universe.items())
    for mode in ('kv','framed'):
        if mode in modes:
            combined = {k:combine(modes['experimental'][k], modes[mode][k]) for k in universe}
            result['simulated_'+mode] = dict(positions=len(universe),
                anyHan=sum(bool(v) for v in combined.values()),
                top3=sum(universe[k] in v for k,v in combined.items()))
    return result


if __name__ == '__main__':
    print(json.dumps(measure(sys.argv[1:]), indent=2))
