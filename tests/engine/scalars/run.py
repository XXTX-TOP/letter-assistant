"""Compare the existing scalar count, native prototypes and Wasm on synthetic strings.
Sizes represent text payloads, not measured page counts or rendered documents.
"""
import ctypes
import json
import os
import platform
import resource
import subprocess
import sys
import time
from pathlib import Path

assert os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted' and os.environ.get('GITHUB_ACTIONS') == 'true'
folder = Path(__file__).resolve().parent
out = Path(sys.argv[1]).resolve()


def native(method):
    start = time.perf_counter_ns()
    call = ctypes.CDLL(str(out / (method + '.dylib'))).count_units
    call.argtypes = ctypes.c_void_p, ctypes.c_uint32
    call.restype = ctypes.c_uint32
    load = (time.perf_counter_ns() - start) / 1e6
    report = []
    for item in json.loads((out / 'sizes.json').read_text()):
        raw = (out / item['name']).read_bytes()
        buf = ctypes.create_string_buffer(raw)
        size = len(raw) // 2
        times = []
        cpu = time.process_time_ns()
        for _ in range(101):
            start = time.perf_counter_ns()
            result = call(buf, size)
            times.append((time.perf_counter_ns() - start) / 1000)
            assert result == item['count'], (method, item['name'], result, item['count'])
        cpu = (time.process_time_ns() - cpu) / 1000
        times.sort()
        report.append(dict(name=item['name'], compute=dict(p50=times[50], p95=times[95], p99=times[99], cpuUs=cpu)))
    print(json.dumps(dict(method=method, loadMs=load, report=report,
                          maxRssBytes=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)))


if len(sys.argv) > 2:
    native(sys.argv[2])
    sys.exit()

assert platform.system() == 'Darwin' and platform.machine() == 'arm64'
sizes = []
for pattern, fragment in [('zh', '请核对入户门'), ('mixed', ' 楼栋1-A，𠮷🌿\t。\n重复段落\u3000中'),
                          ('boundary', 'x\ud800中\udc00\udbff\udfff\u00a0\u1680\u2006\u2028\u2029\u202f\u205f\ufeff\u0085')]:
    for pages in ([1] if pattern == 'boundary' else [1, 10, 100, 500, 1000]):
        s = (fragment * (pages * 784 // len(fragment) + 1))[:pages * 784]
        data = s.encode('utf-16le', 'surrogatepass')
        s = data.decode('utf-16le', 'surrogatepass')
        name = f'{pattern}-{pages}'
        (out / name).write_bytes(data)
        count = sum(not (ch.isspace() and ord(ch) not in (0x85, 28, 29, 30, 31) or ch == '\ufeff') for ch in s)
        sizes.append(dict(name=name, count=count, bytes=len(data)))
(out / 'sizes.json').write_text(json.dumps(sizes))
print('### UTF-16 字符计数 · Apple Silicon，单位为微秒')
print('每个样本 101 次，页数只表示等效载荷。宿主和跨语言调用方式不同，不能用内核耗时替代输入延迟。')
print('| 实现 | 中文 100 P95 | 混排 100 P95 | 混排 1000 P95 | 编译产物字节 |')
print('|---|---:|---:|---:|---:|')
cpp = ['clang++', '-std=c++17', '-O3', '-dynamiclib', str(folder / 'scalars.cpp')]
swift = ['swiftc', '-parse-as-library', '-O', '-emit-library', str(folder / 'scalars.swift')]
rust = ['rustc', '--edition=2021', '--crate-type=cdylib', '-Copt-level=3', str(folder / 'scalars.rs')]
wasm = rust + ['--target=wasm32-unknown-unknown', '-Cstrip=symbols']
records = []
for method, args in [('js', []), ('js-fast', []), ('cpp', cpp), ('neon', cpp+['-DCJK_NEON']),
                     ('swift', swift), ('wmo', swift+['-whole-module-optimization']),
                     ('rust', rust), ('wasm', wasm), ('wasm-simd', wasm+['-Ctarget-feature=+simd128'])]:
    lib = out / (method+('.wasm' if method.startswith('wasm') else '.dylib'))
    if args:
        subprocess.run(args+['-o', str(lib)], check=True)
    cmd = ['node', str(folder/'js.cjs')] if not args or method.startswith('wasm') else [sys.executable, __file__]
    t = time.perf_counter()
    record = json.loads(subprocess.check_output(cmd+[str(out), method], text=True))
    record['totalProcessMs'] = (time.perf_counter() - t)*1000
    record['bytes'] = lib.stat().st_size if args else None
    records.append(record)
    values = {x['name']: x['compute']['p95'] for x in record['report']}
    assert len(values) == len(sizes)
    print(f"| {method} | {values['zh-100']:.2f} | {values['mixed-100']:.2f} | {values['mixed-1000']:.2f} | {record['bytes'] or '—'} |")
(out / 'kernel.json').write_text(json.dumps(dict(records=records, sizes=sizes), indent=2))
