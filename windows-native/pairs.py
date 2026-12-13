"""Paired, offline runs. Never open a real letter or invoke the desktop app."""
import hashlib,json,os,platform,re,statistics,subprocess,time,zipfile
from pathlib import Path

if os.getenv('GITHUB_ACTIONS')!='true' or os.getenv('RUNNER_ENVIRONMENT')!='github-hosted':
    raise SystemExit('Requires GitHub-hosted runners')
folder=Path('pair').resolve()
variants=['baseline','candidate']
ref={}
results=[]
for turn in range(7):
    for name in variants[::1 if turn%2==0 else -1]:
        run=folder/(name+str(turn))
        run.mkdir()
        binary=folder/(name+'.exe')
        start=time.perf_counter()
        process=subprocess.run([binary],cwd=run,capture_output=True,check=True,timeout=60)
        ms=round((time.perf_counter()-start)*1000,1)
        output=process.stdout.decode('utf8')
        assert 'Archive integrity and changed-destination checks passed' in output
        row={'turn':turn,'variant':name,'endToEnd':ms,'exeBytes':binary.stat().st_size}
        for typ,case,size,elapsed in re.findall(r'Native (PDF|DOCX) (\w+): (\d+) bytes, (?:\d+ pages, )?(\d+) ms',output):
            row[case+typ]=int(elapsed)
            row[case+typ+'Bytes']=int(size)
        assert all(c+t in row for c in ('daily','letter','lift') for t in ('DOCX','PDF'))
        for k in ['letter','lift','daily']:
            with zipfile.ZipFile(run/(k+'.docx')) as z:
                items={part:hashlib.sha256(z.read(part)).hexdigest() for part in z.namelist()}
                assert ref.setdefault(k,items)==items,(k,'changed Word part',name,turn)
        print(row,flush=True)
        if turn:results.append(row)
stats={}
for k in ['letterDOCX','letterPDF','endToEnd','letterDOCXBytes','exeBytes']:
    stats[k]=[statistics.median(item[k] for item in results if item['variant']==v) for v in variants]
    print("MEDIAN",k,*stats[k],flush=True)
report={'platform':platform.platform(),'runner':os.getenv('RUNNER_ARCH'),'commit':os.getenv('GITHUB_SHA'),
        'baseline':'8e9310727b8b7d75f5a0d78b5c255072557699ab','samples':results,'median':stats}
Path('measurements.json').write_text(json.dumps(report,indent=2))
with open(os.environ['GITHUB_STEP_SUMMARY'],'a',encoding='utf-8') as out:
    print('6 pairs after 1 warm-up. Every DOCX part is byte-identical after extraction. Times are milliseconds.\n',file=out)
    print('|Metric|Baseline|Candidate|\n|---|---:|---:|',file=out)
    for key,(before,after) in stats.items():print(f'|{key}|{before}|{after}|',file=out)
