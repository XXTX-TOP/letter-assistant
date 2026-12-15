"""Replay only LA-02's expanded NSIS ownership instructions. No Windows APIs or files are changed."""
import argparse
import copy
import hashlib
import json
from pathlib import Path, PureWindowsPath
import re
import subprocess

UN = r'$INSTDIR\Uninstall.exe'
USER = {r'$INSTDIR\本地.草稿.json':'draft',r'$INSTDIR\档案\附件.bin':'attachment',
        r'$INSTDIR\原稿.docx':'original',r'$DESKTOP\台账.csv':'register'}
def require(value, why):
    if not value:
        raise ValueError(why)

def code(lines):
    tokens = []
    labels = {}
    for line in lines.strip().splitlines():
        if not line.strip() or line.startswith(('!',';')):
            continue
        if line.strip().endswith(':'):
            labels[line.strip()[:-1]] = len(tokens)
            continue
        row = re.findall(r"""'[^']*'|"[^"]*"|`[^`]*`|[^\s]+""", line.split('  ;')[0])
        tokens.append([t[1:-1] if t[0] in ('"', "'",chr(96)) else t for t in row])
    return tokens,labels

def program(raw):
    data = raw.decode('utf-8-sig').replace('\r','')
    data = re.sub(r'(?ms)^MessageBox (\S+) "[^"]*" /SD (.*?)$',r'MessageBox \1 \2',data)
    funcs = {m[1]:code(m[2]) for m in re.finditer(r'(?ms)^Function (\S+)\n(.*?)^FunctionEnd$',data)}
    for key,head in [('setup','Section'),('uninstall','Section "Uninstall"')]:
        block, = re.findall('(?ms)^'+head+r'\n(.*?)^SectionEnd$',data)
        funcs[key] = code(block)
    return funcs

class Stop(Exception):
    pass

class Model:
    def __init__(self, prog, target):
        self.prog = prog
        self.target = target
        self.files = dict(USER)
        self.registry = {}
        self.counter = 0

    def execute(self, phase='setup', fault='', approval='silent'):
        self.reg = {}
        self.err = False
        self.rc = 0
        self.events = []
        self.fault = fault
        self.approval = approval
        try:
            self.call(phase)
        except Stop:
            require(self.rc != 0, 'Abort without explicit code')
        require(USER.items() <= self.files.items(), 'unrelated file changed')
        return self.rc

    def call(self, fn):
        statements, labels = self.prog[fn]
        pc = 0
        steps = 0
        while pc < len(statements):
            steps += 1
            require(steps <= 2 * len(statements), 'loop in '+fn)
            op,*args = statements[pc]
            val = lambda s: self.reg.get(s,'') if s.startswith(('$R','$Upgrade')) else s
            branch = ''
            if op == 'StrCpy':
                self.reg[args[0]] = val(args[1])
            elif op == 'StrCmp':
                branch = args[2] if val(args[0]) == val(args[1]) else (args[3] if len(args)>3 else '')
            elif op == 'IfFileExists':
                branch = args[1] if args[0] in self.files else args[2]
            elif op == 'ClearErrors':
                self.err = False
            elif op == 'IfErrors':
                branch = args[0] if self.err else (args[1] if len(args)>1 else '')
                self.err = False
            elif op == 'Goto':
                branch = args[0]
            elif op == 'Call' and args[0] in ('FileStamp','un.FileStamp'):
                name = self.reg['$R9']
                fault = {'RecordPayload':'stamp','uninstall':'unreadable'}.get(fn,'-')
                self.reg['$R8'] = '' if name==self.target and self.fault==fault else self.files.get(name,'')
            elif op == 'Call':
                self.call(args[0])
            elif op in ('WriteRegStr','WriteRegDWORD'):
                hive,key,name,datum = args
                datum = val(datum)
                if ((self.fault=='write' and name==self.target) or
                    (self.fault=='pending' and name=='FileRecords' and datum=='pending') or
                    (self.fault=='complete' and name=='FileRecords' and datum=='1') or
                    (self.fault=='register' and name=='DisplayVersion') or
                    (self.fault=='uninstallEntry' and name=='UninstallString')):
                    self.err = True
                else:
                    self.registry[name] = datum
                self.events.append(['write',name,datum])
            elif op == 'ReadRegStr':
                dest,_,_,name = args
                self.err |= name not in self.registry
                self.reg[dest] = self.registry.get(name,'')
                if fn=='RecordPayload' and name==self.target and self.fault=='readback':
                    self.reg[dest] = 'mismatch'
                if fn=='RecordPayload' and name==self.target and self.fault=='readError':
                    self.err = True
                if fn=='CheckTargets' and name=='FileRecords' and self.fault=='pendingRead':
                    self.err = True
                if fn=='RecordInstall' and name=='FileRecords' and self.fault=='readMarker':
                    self.err = True
                self.events.append(['read',name,self.reg[dest]])
            elif op == 'EnumRegValue':
                self.reg[args[0]] = next((k for k in self.registry if k.startswith('$')),'')
            elif op in ('File','WriteUninstaller','CreateShortcut','CreateShortCut'):
                name = args[0]
                if op=='File':
                    name = '$INSTDIR\\'+(name.split('=',1)[-1] if name.startswith('/oname=') else PureWindowsPath(name).name)
                if self.fault=='payload' and name==self.target:
                    self.err = True
                    pc += 1
                    continue
                self.counter += 1
                self.files[name] = 'identity-and-hash-'+str(self.counter)
                self.events.append(['install',name])
            elif op == 'Delete':
                if args[0]==self.target and self.fault in ('lock','stillPresent'):
                    self.err = self.fault == 'lock'
                else:
                    self.files.pop(args[0],None)
            elif op == 'DeleteRegKey':
                self.registry.clear()
            elif op == 'MessageBox':
                self.events.append(['message',args[0]])
                if 'MB_YESNO' in args[0]:
                    require('MB_DEFBUTTON2' in args[0] and args[1:3]==['IDNO','IDYES'],'unsafe default')
                    if self.approval == 'yes':
                        branch = args[3]
            elif op == 'SetErrorLevel':
                self.rc = int(args[0])
            elif op == 'Abort':
                raise Stop()
            elif op == 'Return':
                return
            elif op not in ('SetShellVarContext','SetOutPath','SetOverwrite','DetailPrint','RMDir'):
                raise ValueError('Unsupported statement '+op)
            if branch in ('','0'):
                pc += 1
            elif branch.startswith('+'):
                pc += int(branch)
            else:
                pc = labels[branch]

def test(raw,target):
    prog = program(raw)
    original = Model(prog,target)
    require(original.execute()==0,'ordinary setup')
    targets = sorted(original.files.keys()-USER.keys())
    require(UN in targets and target in targets and all(original.registry.get(p)==original.files[p] for p in targets),'inventory mismatch')
    marker = original.events.index(['write','FileRecords','1'])
    for p in targets:
        require(original.events.index(['read',p,original.files[p]]) < marker,'premature complete marker')
    ok = copy.deepcopy(original)
    require(ok.execute()==0 and ok.execute('uninstall')==0 and ok.files==USER and not ok.registry,'clean reinstall or removal')
    result={'paths':len(targets),'fresh':0,'reinstall':0,'normalRemoval':0,'readbacksBeforeComplete':len(targets)}
    for approval in ('silent','default','yes'):
        m=copy.deepcopy(original)
        m.registry={k:v for k,v in m.registry.items() if k not in targets and k!='FileRecords'}
        prior=m.files.copy()
        rc=m.execute(approval=approval)
        require((rc==0 if approval=='yes' else rc==4 and m.files==prior),'legacy '+approval)
        result['legacy-'+approval]=rc
    m=copy.deepcopy(original)
    m.registry.pop('FileRecords')
    require(m.execute(approval='yes')==4 and m.files==original.files,'missing marker mistaken for legacy')
    result['missingMarkerWithReceipts']=4
    m=copy.deepcopy(original)
    m.files[target]='modified-by-user'
    require(m.execute()==5 and m.files[target]=='modified-by-user','replace on upgrade')
    require(m.execute('uninstall')==0 and m.files=={**USER,target:'modified-by-user'},'delete replacement')
    require(m.execute()==4,'unsafe overwrite after uninstall')
    result['changed']={'upgrade':5,'kept':True,'newCollision':4}
    for fault in ('write','stamp','readback','complete','readMarker','pending','register','uninstallEntry','payload','readError','pendingRead'):
        for stage in ('new','upgrade'):
            m=copy.deepcopy(original) if stage=='upgrade' else Model(prog,target)
            before=copy.deepcopy((m.files,m.registry))
            rc=m.execute(fault=fault)
            require(rc==6 and any(event[0]=='message' for event in m.events),stage+' missed '+fault)
            marker=m.registry.get('FileRecords')
            row={'rc':rc,'marker':marker}
            if fault=='pending':
                require((m.files,m.registry)==before,'pending failure changed installation')
                row['unchanged']=True
            else:
                require(marker=='pending','false completion on '+fault)
                if fault=='pendingRead':
                    require(m.files==before[0] and not any(event[0]=='install' for event in m.events),'copied despite unverified pending marker')
                    row['payloadUnchanged']=True
                if fault in ('stamp','write','readback','register','uninstallEntry','payload','readError','pendingRead'):
                    require(['write','FileRecords','1'] not in m.events,'premature marker after '+fault)
                if fault in ('stamp','write','readback','payload','readError','pendingRead'):
                    require(not any(event[:2]==['write','DisplayVersion'] for event in m.events),'registered incomplete payload')
                    row['heldVersion']=True
                if fault=='stamp':
                    require(not any(event[:2]==['write',target] for event in m.events),'empty stamp')
                files=m.files.copy()
                require(m.execute('uninstall')==4 and files==m.files,'unsafe incomplete uninstall')
                row['blockedUninstall']=4
            if fault in ('stamp','write'):
                before=m.files.copy()
                require(m.execute(approval='yes')==5 and before==m.files,'unverified overwrite')
                row['unverifiedReinstall']=5
                kept=m.files.pop(target)
                m.files['$DESKTOP\\preserved']=kept  # user moved the unverifiable file, installer did not
                require(m.execute()==0 and m.files['$DESKTOP\\preserved']==kept,'retry after separate save')
                row['retryAfterUserMove']=0
            elif fault=='payload':
                before=m.files.copy()
                require(m.execute(approval='yes')==5 and before==m.files,'partial install overwritten')
                row['unverifiedReinstall']=5
            else:
                require(m.execute()==0,'failed safe receipt retry')
                row['retry']=0
            result[stage+'-'+fault]=row
    for fault in ('lock','unreadable','stillPresent','lostReceipt'):
        m=copy.deepcopy(original)
        if fault=='lostReceipt':
            m.registry.pop(target)
        saved=m.registry.copy()
        require(m.execute('uninstall',fault)==7 and m.registry==saved and m.files.get(UN)==original.files[UN]
                and m.files.get(target)==original.files[target], 'lost retry path '+fault)
        row={'rc':7,'targetKept':True,'uninstallerKept':True,'registrationKept':True}
        if fault!='lostReceipt':
            require(m.execute('uninstall')==0 and m.files==USER and not m.registry, 'retry '+fault)
            row['retryAfterUnlock']=0
        else:
            kept=m.files.pop(target)
            m.files['$DESKTOP\\preserved']=kept
            require(m.execute('uninstall')==0 and m.files=={**USER,'$DESKTOP\\preserved':kept} and not m.registry,
                    'removal after explicit user move')
            row['retryAfterUserMove']=0
        result[fault]=row
    m=copy.deepcopy(original)
    m.registry.pop('UninstallString')
    m.registry['FileRecords']='pending'
    m.files[target]='unexpected'
    before=m.files.copy()
    require(m.execute(approval='yes')==5 and before==m.files,'missing uninstall entry bypassed file check')
    result['incompleteEntryUnknownFile']=5
    for special in (UN, next(s for s in targets if s.startswith('$DESKTOP'))):
        m=copy.deepcopy(original)
        m.target=special
        require(m.execute('uninstall','lock')==7 and m.registry==original.registry and m.files.get(UN)==original.files[UN],
                'lost retry path for '+special)
        require(m.execute('uninstall')==0 and m.files==USER and not m.registry,'retry after unlocking '+special)
    result['shortcutAndUninstallerLock']={'locked':7,'retryAfterUnlock':0}
    result['unrelatedSentinels']=len(USER)
    return result

def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('checkout',type=Path)
    root=cli.parse_args().checkout.resolve()
    report={'scope':'Lightweight in-memory replay. FileStamp, registry, delete, dialogs and extraction simulated. No Windows process, UI or OS result.', 'version':'1.6.12 fixture only'}
    for title,spec,exe in [('editor',['-DVER=1.6.12','packaging/windows.nsi'],'LetterAssistant.exe'),
                           ('native',['-DARCH=x64','-DRELEASE=1.6.12','windows-native/installer.nsi'],'LetterNative.exe')]:
        raw=subprocess.check_output(['makensis','-V2','-SAFEPPO',*spec],cwd=root,timeout=12)
        report[title]={'sha256':hashlib.sha256(raw).hexdigest(),'trace':test(raw,'$INSTDIR\\'+exe)}
    print(json.dumps(report,indent=2,ensure_ascii=False))
if __name__=='__main__':
    main()
