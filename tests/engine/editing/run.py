"""Independent processes. CPU and peak RSS include startup, untimed reference and snapshot checks."""
import json
import os
import platform
import subprocess
import sys
from pathlib import Path

assert os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted' and platform.machine() == 'arm64'
here = Path(__file__).resolve().parent
out = Path(sys.argv[1])
binary = out.parent / 'editing'
subprocess.run(['swiftc', '-O', str(here / 'runner.swift'), '-o', str(binary)], check=True)
records = []
print('### JavaScriptCore 段落编辑实验')
print('合成文字量按每页 24 段折算。每组预热 32 次、采样 120 次，快照时间包含全文比对。CPU 与内存含校验。')
print('| 文字量 | 位置 | 结构 | 编辑 P50 / P95 / P99 µs | 时钟 P50 µs | 快照 P95 µs | 进程 CPU ms | 峰值 MiB |')
print('|---:|---|---|---:|---:|---:|---:|---:|')
for scale in ('1', '10', '100', '500', '1000'):
    for mode in ('local', 'dispersed'):
        for engine in ('flat', 'gap', 'pieces', 'rope', 'offsets', 'fenwick'):
            args = [engine, scale, mode]
            r = json.loads(subprocess.check_output([str(binary), str(here / 'index.js'), *args], timeout=25))
            assert [r['engine'], r['payload'], r['mode']] == args and r['verified'] == 38
            a = r['editUs']
            assert a['n'] == 120 and r['snapshotPlusCompareUs']['n'] == 30
            print(f"| {scale} | {mode} | {engine} | {a['p50']:.2f} / {a['p95']:.2f} / {a['p99']:.2f} | "
                  f"{r['clockPairUs']['p50']:.2f} | {r['snapshotPlusCompareUs']['p95']:.2f} | "
                  f"{r['processCpuMs']:.1f} | {r['processRssBytes'] / 2**20:.1f} |")
            records.append(r)
out.write_text(json.dumps(records, indent=2, allow_nan=False), encoding='utf-8')
