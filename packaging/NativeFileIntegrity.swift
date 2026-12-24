import Cocoa
import CryptoKit
import Darwin

// A local-file checksum, not an electronic signature or identity check.
// No update-signing key, update manifest, network request or persistent
// history is involved; nothing is written to the selected file.
enum LocalFileIntegrity {
    static let maximum:Int64=2*1024*1024*1024
    private static let dataless:UInt32=0x40000000 // Darwin SF_DATALESS
    enum Failure:Error,Equatable {case invalid,tooLarge,changed,io,invalidExpected}
    enum Comparison:Equatable {case unverified,matched,mismatch}
    struct Result:Sendable {
        let name:String, bytes:Int64, digest:String
        func compare(_ expected:String?) -> Comparison {
            guard let expected else{return .unverified}
            return expected==digest ? .matched:.mismatch
        }
        func report(_ expected:String?) -> String {
            var rows=["本机文件 SHA-256 校验","文件："+name,"字节数：\(bytes)","计算值："+digest]
            if let expected{rows.append("预期值："+expected)}
            switch compare(expected){
            case .matched:rows.append("结果：一致")
            case .mismatch:rows.append("结果：不一致（请勿使用作已核验版本）")
            case .unverified:rows.append("结果：已计算，未提供预期值")
            }
            rows.append("仅为文件内容完整性比对，不证明签署者身份、来源可信或电子签章有效。")
            return rows.joined(separator:"\n")
        }
    }
    static func expected(_ input:String)throws->String?{
        let value=input.trimmingCharacters(in:.whitespacesAndNewlines)
        if value.isEmpty{return nil}
        guard value.utf8.count==64,value.utf8.allSatisfy({(48...57).contains($0)||(65...70).contains($0)||(97...102).contains($0)})
        else{throw Failure.invalidExpected}
        return value.lowercased()
    }
    static func safeName(_ url:URL)->String{
        let clean=url.lastPathComponent.unicodeScalars.map{CharacterSet.controlCharacters.contains($0) ? "�":String($0)}.joined()
        return String(clean.prefix(256))
    }
    private static func same(_ a:stat,_ b:stat)->Bool{
        a.st_dev==b.st_dev && a.st_ino==b.st_ino && a.st_size==b.st_size &&
        a.st_mtimespec.tv_sec==b.st_mtimespec.tv_sec && a.st_mtimespec.tv_nsec==b.st_mtimespec.tv_nsec &&
        a.st_ctimespec.tv_sec==b.st_ctimespec.tv_sec && a.st_ctimespec.tv_nsec==b.st_ctimespec.tv_nsec
    }
    private static func local(_ url:URL)throws->stat {
        guard url.isFileURL,(url.host ?? "").isEmpty || url.host=="localhost" else{throw Failure.invalid}
        let components=url.standardizedFileURL.resolvingSymlinksInPath().path.split(separator:"/").map(String.init)
        if let index=components.firstIndex(of:"Library"),index+1<components.count,
           ["CloudStorage","Mobile Documents"].contains(components[index+1]){throw Failure.invalid}
        let resource=try url.resourceValues(forKeys:[.volumeIsLocalKey,.isAliasFileKey,.isSymbolicLinkKey,.isUbiquitousItemKey])
        guard resource.volumeIsLocal==true,resource.isAliasFile != true,resource.isSymbolicLink != true,
              resource.isUbiquitousItem != true else{throw Failure.invalid}
        var state=stat()
        guard lstat(url.path,&state)==0,(state.st_mode & S_IFMT)==S_IFREG,state.st_flags & dataless==0 else{throw Failure.invalid}
        return state
    }
    static func calculate(_ url:URL,limit:Int64=maximum)throws->Result {
        try Task.checkCancellation()
        guard limit>=0,limit<=maximum else{throw Failure.invalid}
        let first=try local(url)
        guard first.st_size>=0,first.st_size<=limit else{throw Failure.tooLarge}
        let fd=open(url.path,O_RDONLY|O_NOFOLLOW|O_NONBLOCK|O_CLOEXEC)
        guard fd>=0 else{throw Failure.io}
        let handle=FileHandle(fileDescriptor:fd,closeOnDealloc:true)
        defer{try? handle.close()}
        var before=stat()
        guard fstat(fd,&before)==0,(before.st_mode & S_IFMT)==S_IFREG,before.st_flags & dataless==0,same(first,before) else{throw Failure.changed}
        var hash=SHA256(),total:Int64=0
        while let chunk=try handle.read(upToCount:1024*1024),!chunk.isEmpty{
            try Task.checkCancellation()
            total+=Int64(chunk.count)
            guard total<=limit,total<=before.st_size else{throw Failure.changed}
            hash.update(data:chunk)
        }
        try Task.checkCancellation()
        var after=stat(),now=stat()
        guard fstat(fd,&after)==0,lstat(url.path,&now)==0,(now.st_mode & S_IFMT)==S_IFREG,
              same(before,after),same(before,now),total==before.st_size else{throw Failure.changed}
        let digest=hash.finalize().map{String(format:"%02x",$0)}.joined()
        return Result(name:safeName(url),bytes:total,digest:digest)
    }
}

@MainActor
final class NativeFileIntegrity:NSObject,NSWindowDelegate,NSTextFieldDelegate {
    typealias Selection = @MainActor (NSWindow,@escaping (URL?)->Void)->Void
    private let select:Selection
    private weak var owner:NSWindow?
    private var window:NSWindow?
    private var selected:URL?
    private var selecting=false
    private var job:Task<LocalFileIntegrity.Result,Error>?
    private var token=UUID()
    private var report:String?
    private var fileLabel:NSTextField?
    private var expectedField:NSTextField?
    private var output:NSTextField?
    private var chooseButton:NSButton?
    private var startButton:NSButton?
    private var stopButton:NSButton?
    private var copyButton:NSButton?
    init(select:Selection?=nil){self.select=select ?? Self.choose}
    static func choose(_ owner:NSWindow,completion:@escaping (URL?)->Void){
        let panel=NSOpenPanel()
        panel.canChooseFiles=true;panel.canChooseDirectories=false;panel.allowsMultipleSelection=false;panel.resolvesAliases=false
        panel.title="选择本机文件进行完整性校验"
        panel.message="只计算一个本机文件的 SHA-256（最多 2 GiB；不修改原件）。"
        panel.beginSheetModal(for:owner){response in completion(response == .OK ? panel.url:nil)}
    }
    @discardableResult
    func add(to menu:NSMenu,owner:NSWindow)->NSMenuItem{
        self.owner=owner
        let top=NSMenuItem(),submenu=NSMenu(title:"校验")
        let command=submenu.addItem(withTitle:"本机文件完整性校验…",action:#selector(openTool(_:)),keyEquivalent:"")
        command.target=self;top.submenu=submenu;menu.addItem(top)
        return command
    }
    @objc private func openTool(_ sender:Any?){
        guard let owner,owner.attachedSheet==nil else{return}
        if let window{window.makeKeyAndOrderFront(nil);return}
        let frame=NSRect(x:0,y:0,width:650,height:455)
        let dialog=NSWindow(contentRect:frame,styleMask:[.titled,.closable,.resizable],backing:.buffered,defer:false)
        dialog.isReleasedWhenClosed=false;dialog.title="本机文件完整性校验 · SHA-256"
        dialog.minSize=NSSize(width:600,height:430);dialog.delegate=self
        let root=NSView();dialog.contentView=root
        let stack=NSStackView();stack.orientation = .vertical;stack.alignment = .leading;stack.spacing=12
        stack.translatesAutoresizingMaskIntoConstraints=false
        let headline=NSTextField(labelWithString:"检查电子文档、附件或安装包是否与预期哈希一致")
        headline.font=NSFont.systemFont(ofSize:17,weight:.semibold)
        let note=NSTextField(wrappingLabelWithString:"只读、离线，最多 2 GiB。此处不作电子签名验证或来源可信判断。")
        note.textColor = .secondaryLabelColor
        let name=NSTextField(labelWithString:"尚未选择文件")
        name.lineBreakMode = .byTruncatingMiddle
        let choose=NSButton(title:"选择文件…",target:self,action:#selector(pick(_:)))
        let fileRow=NSStackView(views:[choose,name]);fileRow.orientation = .horizontal
        fileRow.spacing=10;fileRow.alignment = .centerY
        let expectedLabel=NSTextField(labelWithString:"预期 SHA-256（可选，64 位十六进制；必须来自可信渠道）")
        let expected=NSTextField();expected.placeholderString="例如官方提供的 SHA-256";expected.delegate=self
        expected.font=NSFont.monospacedSystemFont(ofSize:12,weight:.regular)
        let start=NSButton(title:"计算并校验",target:self,action:#selector(calculate(_:)))
        let stop=NSButton(title:"取消计算",target:self,action:#selector(cancel(_:)))
        let copy=NSButton(title:"复制校验报告",target:self,action:#selector(copyReport(_:)))
        let controls=NSStackView(views:[start,stop,copy]);controls.orientation = .horizontal;controls.spacing=8
        let text=NSTextField(wrappingLabelWithString:"请先选择本机文件。")
        text.isSelectable=true;text.font=NSFont.monospacedSystemFont(ofSize:12,weight:.regular)
        let views:[NSView]=[headline,note,fileRow,expectedLabel,expected,controls,text]
        for item in views{stack.addArrangedSubview(item)}
        root.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo:root.leadingAnchor,constant:20),
            stack.trailingAnchor.constraint(equalTo:root.trailingAnchor,constant:-20),
            stack.topAnchor.constraint(equalTo:root.topAnchor,constant:20),
            stack.bottomAnchor.constraint(lessThanOrEqualTo:root.bottomAnchor,constant:-18),
            expected.widthAnchor.constraint(equalTo:stack.widthAnchor),
            text.widthAnchor.constraint(equalTo:stack.widthAnchor),
            note.widthAnchor.constraint(equalTo:stack.widthAnchor),
            fileRow.widthAnchor.constraint(equalTo:stack.widthAnchor)
        ])
        window=dialog;fileLabel=name;expectedField=expected;output=text
        chooseButton=choose;startButton=start;stopButton=stop;copyButton=copy
        updateControls()
        dialog.center();dialog.makeKeyAndOrderFront(nil)
    }
    @objc private func pick(_ sender:Any?){
        guard let window,!selecting,job==nil,window.attachedSheet==nil else{return}
        selecting=true
        select(window){[weak self] url in
            guard let self,self.selecting else{return};self.selecting=false
            guard let url else{return}
            self.selected=url;self.fileLabel?.stringValue=LocalFileIntegrity.safeName(url);self.expectedField?.stringValue=""
            self.report=nil;self.output?.stringValue="已选择文件。可输入预期 SHA-256，或只计算哈希。"
            self.updateControls()
        }
    }
    func controlTextDidChange(_ obj:Notification){
        guard job==nil else{return}
        report=nil;output?.stringValue="预期值已修改，请重新计算并校验。";updateControls()
    }
    @objc private func calculate(_ sender:Any?){
        guard let selected,job==nil,!selecting else{return}
        report=nil
        let expected:String?
        do{expected=try LocalFileIntegrity.expected(expectedField?.stringValue ?? "")}
        catch{output?.stringValue="预期值格式不正确：请输入连续 64 位十六进制字符（0–9、a–f）。";updateControls();return}
        output?.stringValue="正在本机流式计算 SHA-256…"
        let current=UUID();token=current
        let work=Task.detached(priority:.userInitiated){try LocalFileIntegrity.calculate(selected)}
        job=work;updateControls()
        Task{@MainActor [weak self] in
            do{
                let result=try await work.value
                guard let self,self.token==current else{return}
                let report=result.report(expected)
                self.job=nil;self.report=report;self.output?.stringValue=report
                self.updateControls()
            }catch{
                guard let self,self.token==current else{return}
                self.job=nil;self.report=nil
                if error is CancellationError{self.output?.stringValue="已取消计算。"}
                else if let error=error as? LocalFileIntegrity.Failure,error == .changed{self.output?.stringValue="计算期间文件发生变化，请重新选择或重试。"}
                else{self.output?.stringValue="无法计算：仅支持可读取的本机常规文件（不超过 2 GiB，不含云占位文件、别名和链接）。"}
                self.updateControls()
            }
        }
    }
    @objc private func cancel(_ sender:Any?){
        invalidate();output?.stringValue="已取消计算。";updateControls()
    }
    @objc private func copyReport(_ sender:Any?){
        guard let report,job==nil else{return}
        NSPasteboard.general.clearContents()
        if NSPasteboard.general.setString(report,forType:.string){output?.stringValue=report+"\n（已复制校验报告）"}
    }
    private func updateControls(){
        let busy=job != nil
        chooseButton?.isEnabled = !busy
        expectedField?.isEnabled = !busy
        startButton?.isEnabled = !busy && selected != nil
        stopButton?.isEnabled = busy
        copyButton?.isEnabled = !busy && report != nil
    }
    private func invalidate(){token=UUID();job?.cancel();job=nil;report=nil}
    func windowWillClose(_ notification:Notification){
        guard let closing=notification.object as? NSWindow,closing===window else{return}
        clear()
    }
    private func clear(){
        invalidate();selected=nil;selecting=false;window=nil;fileLabel=nil;expectedField=nil
        output=nil;chooseButton=nil;startButton=nil;stopButton=nil;copyButton=nil
    }
    func stop(){if let window{window.close()};clear()}
#if LETTER_TEST_FIXTURES
    var isPresenting:Bool{window?.isVisible==true}
    var fixtureChoose:NSButton?{chooseButton}
    var fixtureStart:NSButton?{startButton}
    var fixtureCancel:NSButton?{stopButton}
    var fixtureExpected:NSTextField?{expectedField}
    var fixtureCopyEnabled:Bool{copyButton?.isEnabled==true}
    var fixtureReport:String?{report}
#endif
}
