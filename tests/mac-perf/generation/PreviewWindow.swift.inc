// Test-only appendage to the actual application entry on the isolated guest.
// All keyboard events go to our application. It never reads the clipboard,
// posts global keyboard events, opens a file from the user or uploads text.
@MainActor private final class PreviewProof {
    private let host: LetterApp
    private let app = NSApplication.shared
    private let directory = Bundle.main.bundleURL.deletingLastPathComponent()
    private var window: NSWindow!
    private var web: WKWebView { host.web }
    private var editor: NSTextView!
    private var lines = [String]()
    private var failure: String?
    private var clock: UInt64 { clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW) }
    private let pollNS: UInt64 = 1_000_000
    private var request = 0, terminal = 0
    private var times = [Int]()
    private var mode = ""
    private var focusRole = "body"
    private var marked: Bool { editor.hasMarkedText() || control?.isComposing == true }
    private var control: NativeFormControl? { web.subviews.compactMap { $0 as? NativeFormControl }.first }
    private var focused: Bool {
        guard let window, let editor else { return false }
        return app.isActive && app.keyWindow === window && window.isKeyWindow && window.isVisible
          && window.firstResponder === editor && window.attachedSheet == nil && web.url == host.page
    }
    private var tail: FormTail? {
        guard let window else { return nil }
        let target = window === host.window ? web : window.contentView
        return target?.subviews.compactMap { $0 as? FormTail }.first
    }
    private var visible: FormOffer? {
        guard let tail, focused, !marked, tail.painted, tail.visibleRect.contains(tail.bounds) else { return nil }
        return tail.offer
    }

    init(_ owner: LetterApp) { host=owner }

    // @LOCAL_EVENT_HELPERS@

    private func menu(_ name: String, _ parent: NSMenu?=nil) -> NSMenuItem? {
        guard let group = parent ?? app.mainMenu else { return nil }
        for item in group.items {
            if item.title.hasPrefix(name) { return item }
            if let sub=item.submenu,let result=menu(name,sub) { return result }
        }
        return nil
    }
    private func action(_ title: String) throws {
        guard let item=menu(title),let action=item.action,app.sendAction(action,to:item.target,from:item) else {
            throw Refusal("missing action "+title)
        }
    }
    private func button(_ root: NSView?,_ title: String) -> NSButton? {
        guard let root else{return nil}
        if let b=root as? NSButton, b.title==title {return b}
        for item in root.subviews { if let b=button(item,title) {return b} }
        return nil
    }
    private func waitPage(_ label: String, _ expression: String, _ args: [String:Any] = [:]) async throws {
        for _ in 0..<120 {
            if let ok = try await js(expression,args) as? Bool,ok { return }
            try await Task.sleep(nanoseconds:25_000_000)
        }
        throw Refusal(label)
    }

    private func grant() async throws {
        try require(!host.semanticCompletion.isAuthorized && request == 0,"default off")
        log("ENTRY registered page ready")
        guard let toolbar=host.window.toolbar,
              let toggle=toolbar.items.first(where:{$0.itemIdentifier.rawValue=="localPrediction"}),
              toggle.isEnabled,toggle.label=="逐字续写",let selector=toggle.action else{throw Refusal("missing toolbar control")}
        if CommandLine.arguments[1]=="sequence" {
            try require(app.sendAction(selector,to:toggle.target,from:toggle),"toolbar request")
            try await wait("cancel sheet"){self.button(self.host.window.attachedSheet?.contentView,"取消") != nil}
            button(host.window.attachedSheet?.contentView,"取消")?.performClick(nil)
            try await wait("cancelled consent"){self.host.window.attachedSheet==nil && self.host.window.isKeyWindow}
            try require(!host.semanticCompletion.isAuthorized && !host.semanticCompletion.isBusyForDiagnostic && request==0,"cancelled grant enabled model")
            try require(app.sendAction(selector,to:toggle.target,from:toggle),"toolbar activation")
            log("PASS native toolbar request, cancelled consent and second request")
        } else { try action("启用 Qwen3") }
        try await wait("consent sheet") { self.button(self.host.window.attachedSheet?.contentView,"本次启用") != nil }
        button(host.window.attachedSheet?.contentView,"本次启用")?.performClick(nil)
        try await wait("worker did not become ready",seconds:16) {
            self.menu("关闭 Qwen3")?.title.contains("就绪") == true || self.host.window.attachedSheet.map {
                self.button($0.contentView,"知道了") != nil
            } == true
        }
        try require(host.semanticCompletion.isAuthorized && toggle.label=="续写已开" && toggle.isEnabled,"verified model configuration unavailable")
        try require(try await js("return !!letterSemanticCompletion.predictor()") as? Bool == true,"missing grant")
        log("PASS signed preview menu consent + verified resident MLX worker")
    }

    private func open(_ name:String) async throws {
        mode=name
        window=host.window
        focusRole=name=="title" ? "subject":"body"
        if name=="sheet" || name=="split" {
            try action(name=="split" ? "分栏编辑正文":"独立编辑正文")
            try await wait("body panel") { self.host.window.attachedSheet?.firstResponder is NativeBodyInput }
            window=host.window.attachedSheet
            editor=window.firstResponder as? NSTextView
        }else{
            try await waitPage("body missing","""
                const e=document.getElementById(field);
                if(!e || !e.getClientRects().length || e.disabled || e.readOnly)return false;
                e.scrollIntoView({block:'center',behavior:'instant'}); return true
                """,["field":focusRole])
            try await Task.sleep(nanoseconds:300_000_000)
            guard let point=try await js("""
                const el=document.getElementById(field),r=el.getBoundingClientRect(),x=r.left+22,y=r.top+Math.min(r.height*0.5,20);
                return document.elementFromPoint(x,y)===el?[x,y,innerWidth,innerHeight]:[];
                """,["field":focusRole]) as? [NSNumber], point.count==4 else{throw Refusal("field obscured")}
            // @LOCAL_CLICK@
            try await wait("native inline control") {
                guard let control=self.control,let responder=self.window.firstResponder as? NSTextView,
                      responder.isDescendant(of:control) else{return false}
                self.editor=responder
                return self.focused && control.ownsInputFocus
            }
        }
        try await wait("editing focus"){self.focused}
        log("PASS focused \(mode)")
    }

    private func verify(_ expected:String,stable:Bool=false) async throws {
        try require(focused && editor.string==expected && !marked,"committed native value "+mode)
        try await waitPage("document or preview mismatch "+mode,"""
            const el=document.getElementById(field);
            if(el.value!==value||getDraft()[field]!==value)return false;
            if(!stable)return true;
            if(field==='subject')return document.querySelector('#sheets .subject')?.textContent==='主题：'+value &&
                JSON.parse(localStorage.getItem(KEY)||'null')?.subject===value;
            const rendered=[...document.getElementById('sheets').querySelectorAll('[data-offset]:not(.dim)')].map(e=>e.textContent).join('');
            return rendered===value.replaceAll('\\n','') && JSON.parse(localStorage.getItem(KEY)||'null')?.body===value;
            """,["field":focusRole,"value":expected,"stable":stable])
    }

    // The seed is a local NSTextInputClient commit. The measured letters below
    // are sent to Apple's Pinyin input source, never injected as Han characters.
    private func consecutive() async throws {
        let edits = ["","我","我们","我们将","我们将继续","我们将继续核对"].map { "关于本次检修，"+$0 }
        let strokes: [[(String,UInt16)]] = [
            [("w",13),("o",31)], [("m",46),("e",14),("n",45)],
            [("j",38),("i",34),("a",0),("n",45),("g",5)],
            [("j",38),("i",34),("x",7),("u",32)],
            [("h",4),("e",14),("d",2),("u",32),("i",34)]
        ]
        try await commitText(edits[0],replace:true)
        try await verify(edits[0],stable:true)
        try await Task.sleep(nanoseconds:130_000_000)
        var painted=0,kept=0
        for (step,keys) in strokes.enumerated() {
            let previous=terminal,oldFirst=request
            for (letter,code) in keys {
                try await key(letter,code,ime:true)
                try await Task.sleep(nanoseconds:55_000_000)
                try require(marked && tail==nil && request==oldFirst && terminal==previous,"preedit leaked \(step)")
                let ok=try await js("return document.getElementById('body').value===original&&getDraft().body===original",["original":edits[step]]) as? Bool
                try require(ok==true,"preedit changed draft")
            }
            let start=clock
            // Select the candidate on this guest's SCIM profile only with
            // actual keyboard events. A different input must fail the proof.
            let pick=CommandLine.arguments.last
            if step==1 && pick=="--men-2" {try await key("2",19,ime:true)}
            else if step==1 && pick=="--men-3" {try await key("3",20,ime:true)}
            else {try await key(" ",49,ime:true)}
            try await wait("pinyin did not commit \(step)"){!self.marked}
            let seen=clock
            if editor.string != edits[step+1] {
                let type = editor.string.hasSuffix("门") ? "gate":editor.string.hasSuffix("闷") ? "dull":"other"
                throw Refusal("Pinyin profile differs \(step) "+type)
            }
            var first:UInt64?,ai:UInt64?
            while clock-seen<2_000_000_000 {
                if let offer=visible {
                    if first==nil {first=clock}
                    if !offer.generated.isEmpty && tail?.showsGeneratedWord==true {ai=clock;break}
                }
                if terminal>previous && clock-seen>450_000_000 {break}
                try await Task.sleep(nanoseconds:pollNS)
            }
            try await wait("model end \(step)"){self.terminal>previous}
            try await verify(edits[step+1],stable:true)
            try require(terminal==previous+1 && request<=oldFirst+1,"duplicate generation \(step)")
            if ai != nil {painted+=1}
            if times[1]>0 {kept+=1}
            log("PINYIN step=\(step) keyToCommitUs=\((seen-start)/1000) firstHintUs=\(first.map{Int(($0-seen)/1000)} ?? -1) firstAIUs=\(ai.map{Int(($0-seen)/1000)} ?? -1) choices=\(visible?.alternatives.count ?? 0) generated=\(visible?.generated.count ?? 0)")
            if step==4 {try snapshot("consecutive")}
        }
        try require(painted==strokes.count && kept==strokes.count,"missing AI paint or prefix reuse in frozen Pinyin sequence")
        log("PASS five real Pinyin commits, paintedAI=\(painted), reused=\(kept)")
        try await dismissAndMove(edits.last!)
        try await referenceAndBurst()
        try await commitText("我",replace:true)
        try await wait("offer before revoke"){self.tail?.showsGeneratedWord==true}
        try await verify("我",stable:true)
        try action("关闭 Qwen3")
        try await wait("grant did not stop"){!self.host.semanticCompletion.isBusyForDiagnostic && self.tail==nil}
        try require(try await js("return !letterSemanticCompletion.predictor()") as? Bool == true,"stale grant")
        let count=terminal
        try await commitText("们",replace:false)
        try await verify("我们",stable:true)
        try require(terminal==count && (tail?.offer.generated.isEmpty ?? true),"model after revoke")
        log("PASS explicit opt out, display removed, input intact, no later request")
    }

    private func dismissAndMove(_ original:String) async throws {
        let before=terminal
        if tail==nil {
            try await commitText("我",replace:true)
            try await wait("populate for escape"){self.visible?.generated.isEmpty==false}
        }
        let value=editor.string
        try await key("\u{1b}",53)
        try await wait("Escape withdraw"){self.tail==nil}
        try await Task.sleep(nanoseconds:140_000_000)
        try await verify(value,stable:true)
        try require(tail==nil && terminal<=before+1,"late repaint on escape")
        try await commitText(original+"现场",replace:true)
        try await key("\u{f702}",123)
        try await wait("move caret"){self.editor.selectedRange().location==original.utf16.count+1}
        try await Task.sleep(nanoseconds:250_000_000)
        try require(tail==nil,"late repaint after caret move")
        try await verify(original+"现场",stable:true)
        log("PASS Esc and cursor move reject obsolete hints")
    }

    private func referenceAndBurst() async throws {
        let base="档案中有消防水泵运行记录。\n请先调取消"
        try await commitText(base,replace:true)
        try await wait("reference start"){self.visible?.prefix=="防水泵运行记录"}
        try await verify(base,stable:true)
        try await key("\u{1b}",53)
        try await Task.sleep(nanoseconds:170_000_000)
        try require(tail==nil,"reappeared after cancel")
        try await verify(base,stable:true)
        let next=base+"防水泵"
        try await commitText("防水泵",replace:false)
        try await wait("reference tail"){self.visible?.prefix=="运行记录"}
        try await verify(next,stable:true)
        try snapshot("reference")
        try await key("\t",48)
        try await wait("reference application"){self.editor.string==next+"运行记录"}
        try await verify(next+"运行记录",stable:true)
        try await key("z",6,command:true)
        try await wait("reference undo"){self.editor.string==next}
        try await verify(next,stable:true)
        log("PASS local cross-paragraph reference, cancel, Tab, undo and draft")
        let parts=["关于","本次","检修","，我","们","将","继续","核对"]
        var final=""
        let old=terminal
        for (i,part) in parts.enumerated() {
            final+=part
            try await commitText(part,replace:i==0)
            try require(editor.string==final,"burst insertion")
            try await Task.sleep(nanoseconds:3_000_000)
        }
        try await verify(final,stable:true)
        try await Task.sleep(nanoseconds:400_000_000)
        try require(host.semanticCompletion.isAuthorized && terminal>old,"burst stalled or session failed")
        log("PASS native commit burst 8, deliveredEnd=\(terminal-old)")
    }

    // Set up the previous paragraph and start of the current one separately.
    // The two words following them must come from SCIM, never a fallback.
    private func referencePinyin() async throws {
        let history="档案中有消防水泵运行记录。\n", lead="请先调取"
        guard let original=FormPrediction.send else{throw Refusal("no native predictor")}
        var next:String?, sent=0
        FormPrediction.send={ [weak self] owner,info,reply in
            guard let self,let prefix=next,!self.marked,self.focused,
                  info["field"]=="body",info["prefix"]==prefix,
                  self.editor.string==history+prefix else {
                self?.failure="unexpected request before commit or outside current line"
                return nil
            }
            next=nil
            sent+=1
            return original(owner,info,reply)
        }
        defer {FormPrediction.send=original}

        func atEnd() -> Bool {
            editor.selectedRanges.count==1 &&
                editor.selectedRange()==NSRange(location:editor.string.utf16.count,length:0)
        }
        func painted(_ line:String,_ suffix:String,_ count:Int) async throws -> UInt64 {
            try await wait("reference not drawn "+mode) {
                self.visible?.prefix==suffix && self.visible?.generated.contains(suffix)==false
            }
            // The current-line model can still be running after the local
            // reference is visible. Check its receipt independently.
            let drawn=clock
            try await wait("model did not finish "+mode){self.terminal>=count}
            try await verify(history+line,stable:true)
            try require(self.visible?.prefix==suffix && self.visible?.generated.contains(suffix)==false,
                        "reference lost or attributed to model")
            try require(atEnd() && sent==count && next==nil && terminal==count,"selection or prediction count")
            return drawn
        }
        func spell(_ keys:[(String,UInt16)],_ prior:String) async throws {
            let before=sent,first=request
            for (letter,code) in keys {
                try await key(letter,code,ime:true)
                try await Task.sleep(nanoseconds:55_000_000)
                try require(marked && tail==nil && request==first && terminal==before &&
                            sent==before && next==nil,"marked text requested prediction")
                let intact=try await js("""
                    const sheet=[...document.querySelectorAll('#sheets [data-offset]:not(.dim)')].map(n=>n.textContent).join('');
                    return document.getElementById('body').value===base && getDraft().body===base &&
                      JSON.parse(localStorage.getItem(KEY)||'null')?.body===base &&
                      sheet===base.replaceAll('\\n','')
                    """,["base":history+prior]) as? Bool
                try require(intact==true,"marked text entered draft or preview")
            }
        }
        let fire:[(String,UInt16)]=[("x",7),("i",34),("a",0),("o",31),("f",3),("a",0),("n",45),("g",5)]
        let pump:[(String,UInt16)]=[("s",1),("h",4),("u",32),("i",34),("b",11),("e",14),("n",45),("g",5)]
        // An independent editor deliberately suppresses offers for a
        // multi-line paste. Start typing only after that edit is visible.
        try await commitText(history,replace:true)
        try await verify(history)
        try require(atEnd() && sent==0,"unexpected generation for empty line")
        next=lead
        try await commitText(lead,replace:false)
        _ = try await painted(lead,"消防水泵运行记录",1)

        try await spell(Array(fire.prefix(4)),lead)
        try await key("\u{1b}",53,ime:true)
        try await wait("reference preedit cancel"){!self.marked}
        try await verify(history+lead,stable:true)
        try require(atEnd() && sent==1 && tail==nil && terminal==1,"cancelled spelling changed prediction")
        log("PASS \(mode) partial Pinyin cancelled, original draft and preview")

        var line=lead
        for (word,keys,suffix,count) in [("消防",fire,"水泵运行记录",2),("水泵",pump,"运行记录",3)] {
            try await spell(keys,line)
            line+=word
            next=line
            let started=clock
            try await key(" ",49,ime:true)
            try await wait("reference Pinyin still marked"){!self.marked}
            let confirmed=clock
            try require(editor.string==history+line,"different Pinyin candidate \(count-1)")
            let drawn=try await painted(line,suffix,count)
            log("REFERENCE \(mode) commit=\(count-1) keyToCommitUs=\((confirmed-started)/1000) observedCommitToLocalUs=\((drawn-confirmed)/1000)")
            try snapshot("reference-\(mode)-\(count-1)")
            if count==2 {
                try await key("\u{1b}",53)
                try await wait("reference Esc"){self.tail==nil}
                try await verify(history+line,stable:true)
            }
        }
        try await key("\t",48)
        try await wait("reference Tab"){self.editor.string==history+line+"运行记录"}
        try await verify(history+line+"运行记录",stable:true)
        try require(atEnd() && sent==3 && terminal==3 && tail==nil,"completed document name")
        FormPrediction.send=original
        try await key("z",6,command:true)
        try await wait("reference one undo"){self.editor.string==history+line}
        try await verify(history+line,stable:true)
        try require(atEnd(),"caret moved after reference undo")
        log("PASS \(mode) SCIM 2 commits, 3 current-line requests including seed, reference Esc Tab undo")
    }

    private func pinyinTest(reference:Bool=false) async throws {
        guard let context=editor.inputContext,context===NSTextInputContext.current,
              let original=context.selectedKeyboardInputSource,
              let pinyin=context.keyboardInputSources?.first(where:{$0.hasSuffix("SCIM.ITABC")}) else{
            throw Refusal("existing Simplified Pinyin input source required")
        }
        var error:Error?
        do {
            if original != pinyin {context.selectedKeyboardInputSource=pinyin}
            try await wait("pinyin unavailable"){context.selectedKeyboardInputSource==pinyin}
            try await Task.sleep(nanoseconds:350_000_000)
            try require(editor.string.isEmpty,"empty synthetic field")
            if reference {
                try await referencePinyin()
            } else if mode=="sequence" {
                try await consecutive()
            } else {
            // A two-Han first commit cannot use the one-character lookahead.
            // Send only physical Pinyin keys and verify what the IME committed.
            let opening = mode=="opening"
            let target = opening ? "关于":"我"
            let spelling:[(String,UInt16)] = opening
                ? [("g",5),("u",32),("a",0),("n",45),("y",16),("u",32)]
                : [("w",13),("o",31)]
            for cancel in [true,false] {
                for (keyChar,k) in spelling {
                    try await key(keyChar,k,ime:true)
                    try await Task.sleep(nanoseconds:55_000_000)
                    try require(self.marked && self.request==0 && self.terminal==0 && tail==nil,"marked prediction")
                }
                if cancel {
                    try await key("\u{1b}",53,ime:true)
                    try await wait("cancel preedit"){!self.marked}
                    try await verify("")
                    try require(request==0 && tail==nil,"cancelled pinyin requested model")
                    log("PASS system SCIM cancellation without request or draft edit")
                }
            }
            let keyTime=clock
            try await key(" ",49,ime:true)
            try await wait("pinyin commit"){!self.marked && self.editor.string==target}
            let seen=clock
            try await wait("painted first prediction") { self.visible?.generated.isEmpty == false && self.tail?.showsGeneratedWord==true }
            let drawn=clock
            try await wait("model end"){self.terminal>=1}
            try await Task.sleep(nanoseconds:100_000_000)
            try snapshot("first-"+mode)
            try await verify(target,stable:true)
            log("PASS system SCIM \(mode) keyToAIus=\((drawn-keyTime)/1000) observedCommitToAIus=\((drawn-seen)/1000)")
            try await acceptAndUndo(target)
            try await key("a",0,command:true)
            try await key("\u{7f}",51)
            try await wait("empty again"){self.editor.string.isEmpty && self.tail==nil}
            }
        } catch let problem {error=problem}
        if original != pinyin {context.selectedKeyboardInputSource=original}
        try await wait("input source not restored"){context.selectedKeyboardInputSource==original}
        log("PASS previous input source restored")
        if let error {throw error}
    }

    private func acceptAndUndo(_ base:String) async throws {
        guard let offer=visible,!offer.generated.isEmpty else{throw Refusal("missing generated option")}
        if !offer.generated.contains(offer.prefix) {
            guard let row=offer.alternatives.firstIndex(where:{offer.generated.contains($0)}) else {throw Refusal("missing AI row")}
            try await key("\u{f701}",125,option:true)
            try await wait("expand"){self.visible?.expanded==true}
            let words=visible?.alternatives
            for index in 0...row {
                try await key("\u{f701}",125)
                try await wait("next row"){self.visible?.index==index}
            }
            try require(visible?.alternatives==words,"reordered list")
        }
        guard let current=visible,let text=current.insertion,current.generated.contains(text) else{throw Refusal("selection must be model text")}
        try await key("\t",48)
        try await wait("Tab did not apply"){self.editor.string==base+text}
        try await verify(base+text,stable:true)
        try await key("z",6,command:true)
        try await wait("one undo failed"){self.editor.string==base}
        try await verify(base,stable:true)
        log("PASS \(mode) Tab AI only + one undo + draft and preview")
    }

    // Native committed edits on the model-off route. Keep these separate
    // from both system Pinyin samples and the measured model response times.
    private func committedCompounds() async throws {
        try require(!host.semanticCompletion.isAuthorized,"unexpected model authorization")
        for (id,base,expected) in [
            ("compare","针对各方意见仍不一致","的事项"),
            ("contact","测试前请通知消防","控制室"),
            ("document","请将备案材料","一并提交")
        ] {
            try await commitText(base,replace:true)
            try await wait("local offer "+id) {
                self.visible?.prefix==expected && self.visible?.generated.isEmpty==true
            }
            try await verify(base,stable:true)
            if id=="contact" {
                try snapshot("contact-"+mode)
                try await key("\u{1b}",53)
                try await wait("Esc "+id){self.tail==nil}
                try await verify(base,stable:true)
                try await commitText("控",replace:false)
                try await wait("narrowed "+id){self.visible?.prefix=="制室"}
                try await verify(base+"控")
            }
            let before=id=="contact" ? base+"控":base
            try await key("\t",48)
            try await wait("Tab "+id){self.editor.string==base+expected}
            try await verify(base+expected,stable:true)
            try await key("z",6,command:true)
            try await wait("undo "+id){self.editor.string==before}
            try await verify(before,stable:true)
            log("PASS "+id+" painted rule, confirmed only, one undo, preview and draft")
        }
        try require(request==0 && terminal==0,"unexpected model request")
    }

    private func start() async throws {
        try await wait("application launch",seconds:20) {
            self.host.window != nil && self.host.web != nil && self.web.url==self.host.page && !self.web.isLoading
        }
        window=host.window
        try await Task.sleep(nanoseconds:550_000_000)
        try require(web.configuration.websiteDataStore.isPersistent==false,"isolated page storage")
        try await waitPage("empty preview fixture","return !!window.letterSemanticCompletion && !!window.letterFormFields && !document.getElementById('body').value")
        host.semanticCompletion.onPredictionTiming={ [weak self] end,v in
            guard let self else{return}
            if end {self.terminal+=1}else{self.request+=1}
            self.times=v
            self.log("STAGE \(self.mode) terminal=\(end) tokens=\(v[0]) kept=\(v[1]) firstUs=\(v[2]) elapsedUs=\(v[3]) metal=\(v[4]) maxrss=\(v[5])")
        }
        let name=CommandLine.arguments[1]
        if name.hasPrefix("phrases-") {
            try await open(String(name.dropFirst("phrases-".count)))
            try await committedCompounds()
            return
        }
        try await grant()
        let reference=name.hasPrefix("reference-")
        try await open(reference ? String(name.dropFirst("reference-".count)) : name)
        try await pinyinTest(reference:reference)
    }

    func run() async {
        do {
            try await start()
            host.semanticCompletion.stop()
            let topic=CommandLine.arguments[1]
            log("PASS private preview \(topic.hasPrefix("reference-") ? topic : mode)")
            Darwin.exit(0)
        }catch{
            host.semanticCompletion.stop()
            log("FAIL \(error is Refusal ? String(describing:error):"unexpected fixture error \((error as NSError).domain) code=\((error as NSError).code)")")
            Darwin.exit(1)
        }
    }
}
