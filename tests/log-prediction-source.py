"""Lightweight source-level checks. No UI is opened. Draw events here are simulated."""
from pathlib import Path
import platform,subprocess,tempfile

source=Path('packaging/NativeFormControl.swift').read_text(encoding='utf-8')
def section(start, end):
    a=source.index(start)
    return source[a:source.index(end,a)]

if platform.system()!='Darwin' or platform.machine()!='arm64':
    raise SystemExit('Only the authorized Mac ARM environment can check this source')
swift=r'''
import Foundation
import CoreFoundation
struct FormOffer {
 var prefix="本地"
 var alternatives=["本地","模型"]
 var generated:Set<String>=["模型"]
 var expanded=false
}
final class Storage { var length=0 }
final class NSTextView { var textStorage:Storage?=Storage() }
enum FormSuggestion {
 static func insertAsOneEdit(_ text:String,into editor:NSTextView) { editor.textStorage?.length+=text.utf16.count }
}
final class FormTail {
 struct Row {var index:Int?}
 var firstPaint:(()->Void)?
 var rows=[Row(index:0),Row(index:1)]
 var offer=FormOffer()
 var examples=[String]()
 var painted=true
 var badgeHasPrediction=false
''' + section('    var drawnSources:', '    private let rows:') + '}\n' + section(
    '@MainActor final class SuggestionEvidence','// The same overlay can belong') + r'''
@main struct Test{
 @MainActor static func main(){
  let e=SuggestionEvidence(),t=FormTail(),v=NSTextView()
  var labels=[Int](),stats=[[Int]]()
  e.report={seq,act,data in precondition(seq==8);labels.append(act.rawValue);stats.append(data)}
  func start(_ flag:Any){e.start(["measure":flag],seq:8);e.attach(t)}
  start(false);t.firstPaint?();precondition(e.meter()==nil && labels.isEmpty)
  start(1);t.firstPaint?();precondition(e.meter()==nil && labels.isEmpty)
  start(true);let observe=e.observer()!,measure=e.meter()!
  t.painted=false;t.firstPaint?();precondition(labels.isEmpty)
  t.painted=true;t.firstPaint?();precondition(labels==[1])
  precondition(e.ticket(for:"模型",in:t.offer)==nil)
  observe(.modelSent);observe(.modelSent)
  measure(false,[30,15,1200,5700,1,999999]);measure(true,[30,15,1200,8700,1,999999])
  observe(.modelTimeout)
  precondition(stats==[[],[],[1,5700],[1,8700]])
  t.badgeHasPrediction=true;e.attach(t);t.firstPaint?();t.firstPaint?()
  precondition(labels==[1,12,10,11,6])
  let choice=e.ticket(for:"模型",in:t.offer);e.discard();e.insert("模型",into:v,ticket:choice)
  e.replay(Notification(name:.NSUndoManagerDidUndoChange),length:0)
  e.replay(Notification(name:.NSUndoManagerDidUndoChange),length:0)
  precondition(labels==[1,12,10,11,6,7,9])
  let lost=t.firstPaint;t.badgeHasPrediction=false;t.offer.expanded=true
  t.rows=[.init(index:nil),.init(index:0)];labels=[]
  start(true);observe(.modelCancelled);measure(false,[30,15,1,3,1,0]);lost?();precondition(labels.isEmpty)
  t.firstPaint?();precondition(labels==[1])
  t.rows=[.init(index:nil),.init(index:1)];e.attach(t);t.firstPaint?();e.reject(t)
  precondition(labels==[1,6,8])
  labels=[];t.offer.prefix="模型";t.offer.expanded=false
  start(true);t.firstPaint?();precondition(labels==[6])
  t.examples=["本地"];e.attach(t);t.firstPaint?();precondition(labels==[6,1])
  let local=e.ticket(for:"本地",in:t.offer);e.discard()
  e.insert("本地",into:v,ticket:local)
  precondition(labels==[6,1,2])
  labels=[];t.offer.prefix="";t.examples=[]
  start(true);t.firstPaint?();e.discard()
  precondition(labels==[5])
  for action in [SuggestionEvidence.Action.modelFailed,.modelUnavailable,.modelTimeout,.modelCancelled]{
    labels=[];start(true)
    let status=e.observer()!
    status(action);status(.modelSent);e.discard()
    precondition(labels==[action.rawValue,5])
  }
  labels=[];start(true);let signal=e.observer()!
  signal(.modelSent);e.discard();signal(.modelTimeout)
  precondition(labels==[12,13,5])
  print("PASS simulated source attribution, compact and expanded, paging, hidden, reuse, stale owner, privacy, explicit take and undo")
 }
}
'''
with tempfile.TemporaryDirectory(prefix='suggestion-receipts-') as folder:
    root=Path(folder)
    p=root/'evidence.swift';p.write_text(swift,encoding='utf-8')
    subprocess.run(['swiftc','-parse-as-library','-module-cache-path',str(root/'modules'),str(p),'-o',str(root/'probe')],check=True)
    subprocess.run([str(root/'probe')],check=True)
