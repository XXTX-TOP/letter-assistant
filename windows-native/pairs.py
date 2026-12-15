"""Alternating runs of the native engine on synthetic documents, no desktop input."""
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import statistics
import subprocess
import time
import zipfile

if os.getenv('GITHUB_ACTIONS') != 'true' or os.getenv('RUNNER_ENVIRONMENT') != 'github-hosted':
    raise SystemExit('Requires GitHub-hosted runners')

folder = Path('pair').resolve()
variants = ['baseline', 'candidate']
cases = ('letter', 'daily', 'lift')
ref = {}
results = []


def timing(output):
    # F0 and F1 can finish on separate threads, in either order. They overlap.
    # Only top-level intervals are summed to obtain the end-to-end PDF cost.
    stages, fonts, pdf = {}, {}, {}
    for name, details in re.findall(r'^STAGES (\w+) ([^\r\n]+)', output, re.M):
        fields = {key: float(v) for key, v in re.findall(r'(\w+)=([\d.]+)', details)}
        if name in ('F0', 'F1'):
            fonts[name] = fields
        elif name == 'PDF':
            pdf = fields
        elif name in cases:
            assert all(k in fields for k in ('model', 'layout', 'pdf', 'save'))
            stages[name] = {**fields, 'toDisk': round(sum(fields[k] for k in ('model', 'layout', 'pdf', 'save')), 2),
                            'fonts': fonts, 'pdfBreakdown': pdf}
            fonts, pdf = {}, {}
    assert set(stages) == set(cases), output[-240:]
    # Both revisions already report high-resolution encoding and write intervals.
    # Native DOCX lines use a coarse timer and include the separate JSON draft.
    docx = re.findall(r'^STAGES DOCX (\w+) build=([\d.]+) save=([\d.]+) ms\r?$', output, re.M)
    assert len(docx) == len(cases) and {x[0] for x in docx} == set(cases), docx
    for case, build, save in docx:
        stages[case].update(docxBuild=float(build), docxSave=float(save),
                            docxToDisk=round(float(build) + float(save), 2))
    return stages


for turn in range(7):
    for name in variants[::1 if turn % 2 == 0 else -1]:
        run = folder / (name + str(turn))
        run.mkdir()
        binary = folder / (name + '.exe')
        start = time.perf_counter()
        process = subprocess.run([binary], cwd=run, capture_output=True, check=True, timeout=60)
        ms = round((time.perf_counter()-start)*1000, 2)
        output = process.stdout.decode('utf8')
        assert 'Archive integrity and changed-destination checks passed' in output
        row = {'turn': turn, 'variant': name, 'suiteWallMs': ms, 'exeBytes': binary.stat().st_size}
        for typ, case, size, elapsed in re.findall(r'Native (PDF|DOCX) (\w+): (\d+) bytes, (?:\d+ pages, )?(\d+) ms', output):
            row[case+typ] = int(elapsed)
            row[case+typ+'Bytes'] = int(size)
        assert all(c+t in row for c in cases for t in ('DOCX', 'PDF'))
        row['stages'] = timing(output)
        for k in cases:
            stage = row['stages'][k]
            if name == 'candidate':
                assert set(stage['pdfBreakdown']) == {'collect', 'embed', 'pages'}
                assert stage['fonts'] and all('compress' in v for v in stage['fonts'].values())
            for metric in ('model', 'layout', 'pdf', 'save', 'toDisk', 'docxBuild', 'docxSave', 'docxToDisk'):
                row[k+'.'+metric] = stage[metric]
            with zipfile.ZipFile(run/(k+'.docx')) as z:
                items = {part: hashlib.sha256(z.read(part)).hexdigest() for part in z.namelist()}
                before = ref.setdefault(k, items)
                changed = sorted(p for p in set(before) | set(items) if before.get(p) != items.get(p))
                assert not changed, (k, 'changed Word part', name, turn, changed)
        # Only sum disjoint intervals from the three common synthetic exports.
        # Wall time also covers startup, archive locks and other changing tests.
        row['exportsMs'] = round(sum(row[c+'.toDisk'] + row[c+'.docxToDisk'] for c in cases), 2)
        print(row, flush=True)
        if turn:
            results.append(row)

keys = [k+'.'+m for k in cases for m in ('model', 'layout', 'pdf', 'save', 'toDisk',
                                      'docxBuild', 'docxSave', 'docxToDisk')]
keys.extend(['exportsMs', 'letterPDFBytes', 'dailyPDFBytes', 'liftPDFBytes',
             'letterDOCXBytes', 'exeBytes'])
stats, changes = {}, {}
for k in keys:
    old, new = [round(statistics.median(item[k] for item in results if item['variant'] == v), 3)
                for v in variants]
    stats[k] = [old, new]
    changes[k] = None if not old else round(100*(new-old)/old, 2)
    if (k.endswith(('.toDisk', '.docxToDisk')) or k == 'exportsMs') and old and new > old*1.05 and new-old > 2:
        print(f'::warning::{k} median grew from {old} to {new} ms. Inspect the paired stage timings.')
    print('MEDIAN', k, old, new, flush=True)

report = {'schema': 2, 'platform': platform.platform(), 'runner': os.getenv('RUNNER_ARCH'), 'commit': os.getenv('GITHUB_SHA'),
          'baseline': os.environ['PAIR_BASE'], 'samples': results, 'median': stats, 'changePercent': changes}
Path('measurements.json').write_text(json.dumps(report, indent=2))
with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf-8') as out:
    print('6 alternating pairs after 1 warm-up pair. Every extracted DOCX part matched.', file=out)
    print('PDF toDisk includes model, layout, PDF generation and save. Font worker times overlap.', file=out)
    print('DOCX toDisk = encode + write, excluding draft JSON and review. Times in ms, sizes in bytes.', file=out)
    print('exportsMs sums three PDF and three DOCX intervals per run, before taking the median.', file=out)
    print('suiteWallMs appears only in the raw samples. Additional regression checks affect its duration.\n', file=out)
    print('|Metric|Baseline|Candidate|Change|\n|---|---:|---:|---:|', file=out)
    for k, (before, after) in stats.items():
        delta = '—' if changes[k] is None else f'{changes[k]:+.2f}%'
        print(f'|{k}|{before}|{after}|{delta}|', file=out)
