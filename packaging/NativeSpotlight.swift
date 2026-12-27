import AppKit
import Foundation
import CoreSpotlight
import UniformTypeIdentifiers

enum LocalSpotlightError: Error {case invalidFile, invalidTitle, unsafeRegistry, capacity, unavailable}
// Device capability and the result of a protected write are separate signals.
// Keep the authorization journal on failure. Never echo NSError payloads.
enum SpotlightFeedback {
    // A failed protected write must not leave a different, previously selected
    // title as the target of "Remove". Never infer identity from the alias.
    static func unconfirmed(_ attempted:SpotlightRecord, error:Error, rows:[SpotlightRecord])->(index:Int?,message:String) {
        guard let i=rows.firstIndex(where:{
            $0.id==attempted.id && $0.title==attempted.title && $0.bookmark==attempted.bookmark &&
            !$0.submitted && $0.removalPending != true
        }) else {return (nil,"未收到本次添加的确认。登记已变化，请重新核对后再操作。")}
        let e=error as NSError
        if e.domain==CSIndexErrorDomain && e.code==CSIndexError.Code.indexUnavailableError.rawValue {
            return (i,"Spotlight 未确认受保护的写入（-1000）。已选中本次未确认项。请勿重复添加，如需撤销请点“移除本项”。原文件未改动。")
        }
        return (i,failure(error))
    }

    static func failure(_ error:Error)->String {
        let e=error as NSError
        let code=e.domain==CSIndexErrorDomain ? CSIndexError.Code(rawValue:e.code):nil
        if (error as? LocalSpotlightError) == .unavailable || code == .indexUnavailableError {
            return "Spotlight 索引服务暂不可用，操作未获确认。本机登记已保留，原文件未改动。请稍后核对登记，避免重复添加。"
        }
        if code == .indexingUnsupported {
            return "此设备不支持 Spotlight 索引。本机登记已保留，原文件未改动。"
        }
        return "操作未完成。已保留可能尚需移除的登记，请核对系统索引和本机目录。"
    }
}
struct SpotlightRecord: Codable {
    let id: UUID
    let title: String
    let bookmark: Data
    var submitted: Bool
    var removalPending: Bool? // absent in v1 registries
    var state:String { removalPending == true ? "待移除" : (submitted ? "已提交" : "未确认") }
}
struct SpotlightRegistry {
    let root: URL
    private var file:URL {root.appendingPathComponent("titles-v1.json")}
    static let maximum=100
    static func validTitle(_ title:String)->Bool {
        !title.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty && title.utf16.count<=120 &&
        !title.contains("/") && !title.contains("\\") &&
        !title.unicodeScalars.contains{CharacterSet.controlCharacters.contains($0)}
    }
    static func eligible(_ url:URL)->Bool {
        guard url.isFileURL else {return false}
        let name=url.lastPathComponent.lowercased()
        guard [".docx",".dotx",".草稿.json",".模板.json"].contains(where:{name.hasSuffix($0)}) else {return false}
        guard let values=try? url.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.volumeIsLocalKey,.isUbiquitousItemKey]),
              values.isRegularFile==true,values.isSymbolicLink==false,values.volumeIsLocal==true,
              values.isUbiquitousItem != true else {return false}
        return true
    }
    static func make(_ url:URL,title:String)throws->SpotlightRecord {
        guard eligible(url) else {throw LocalSpotlightError.invalidFile}
        guard validTitle(title) else {throw LocalSpotlightError.invalidTitle}
        let data=try url.bookmarkData(options:[.minimalBookmark],includingResourceValuesForKeys:nil,relativeTo:nil)
        guard !data.isEmpty,data.count<=64*1024 else {throw LocalSpotlightError.invalidFile}
        return SpotlightRecord(id:UUID(),title:title,bookmark:data,submitted:false)
    }
    static func resolve(_ record:SpotlightRecord)throws->URL {
        var stale=false
        let url=try URL(resolvingBookmarkData:record.bookmark,options:[.withoutUI,.withoutMounting],relativeTo:nil,bookmarkDataIsStale:&stale)
        guard !stale,eligible(url) else {throw LocalSpotlightError.invalidFile}
        return url
    }
    private func checkRoot(create:Bool)throws {
        let manager=FileManager.default
        if create && !manager.fileExists(atPath:root.path) {
            try manager.createDirectory(at:root,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        }
        guard manager.fileExists(atPath:root.path) else {return}
        let values=try root.resourceValues(forKeys:[.isDirectoryKey,.isSymbolicLinkKey])
        let attrs=try manager.attributesOfItem(atPath:root.path)
        guard values.isDirectory==true,values.isSymbolicLink==false,
              root.standardizedFileURL.path==root.resolvingSymlinksInPath().path,
              let mode=attrs[.posixPermissions] as? NSNumber,mode.intValue & 0o077 == 0 else {throw LocalSpotlightError.unsafeRegistry}
    }
    private func checkFile()throws {
        let values=try file.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey])
        let attrs=try FileManager.default.attributesOfItem(atPath:file.path)
        guard values.isRegularFile==true,values.isSymbolicLink==false,
              let size=values.fileSize,size<=12*1024*1024,
              let mode=attrs[.posixPermissions] as? NSNumber,mode.intValue & 0o077 == 0 else {throw LocalSpotlightError.unsafeRegistry}
    }
    private func valid(_ records:[SpotlightRecord])->Bool {
        records.count<=Self.maximum && Set(records.map(\.id)).count==records.count &&
        records.allSatisfy{Self.validTitle($0.title) && !$0.bookmark.isEmpty && $0.bookmark.count<=64*1024}
    }
    func load()throws->[SpotlightRecord] {
        try checkRoot(create:false)
        guard FileManager.default.fileExists(atPath:file.path) else {return []}
        try checkFile()
        let data=try Data(contentsOf:file)
        guard data.count<=12*1024*1024 else {throw LocalSpotlightError.unsafeRegistry}
        let records=try JSONDecoder().decode([SpotlightRecord].self,from:data)
        guard valid(records) else {throw LocalSpotlightError.unsafeRegistry}
        return records
    }
    func save(_ records:[SpotlightRecord])throws {
        guard valid(records) else {throw LocalSpotlightError.unsafeRegistry}
        try checkRoot(create:true)
        if FileManager.default.fileExists(atPath:file.path) {try checkFile()}
        let data=try JSONEncoder().encode(records)
        guard data.count<=12*1024*1024 else {throw LocalSpotlightError.capacity}
        try data.write(to:file,options:.atomic)
        try FileManager.default.setAttributes([.posixPermissions:0o600],ofItemAtPath:file.path)
    }
    // Persist revocation before the system callback. Retain the row so a failed removal can be retried.
    func markRemoval(_ id:UUID?)throws {
        var rows=try load()
        if let id,!rows.contains(where:{$0.id==id}) {throw LocalSpotlightError.unsafeRegistry}
        for i in rows.indices where id == nil || rows[i].id == id {
            rows[i].removalPending=true
        }
        if !rows.isEmpty {try save(rows)}
    }
    func clear()throws {
        try checkRoot(create:false)
        if FileManager.default.fileExists(atPath:file.path) {
            // Do not dereference a symlink or remove any user document.
            try checkFile()
            try FileManager.default.removeItem(at:file)
        }
    }
}

@MainActor
final class LocalSpotlightIndex {
    let domain:String
    private let index:CSSearchableIndex
    init(name:String="letter-assistant-opt-in-titles-v1",domain:String="letter-assistant-opt-in-titles-v1") {
        self.domain=domain
        // A dedicated protected index; never fall back to the default index,
        // and never publish publicly eligible NSUserActivity.
        index=CSSearchableIndex(name:name,protectionClass:.complete)
    }
    static func item(_ record:SpotlightRecord,domain:String)->CSSearchableItem {
        let attrs=CSSearchableItemAttributeSet(contentType:.data)
        attrs.title=record.title;attrs.displayName=record.title
        // Deliberately no body, path, contentURL, thumbnail, author, keywords,
        // content descriptions, or bookmark data in system search.
        let item=CSSearchableItem(uniqueIdentifier:record.id.uuidString,domainIdentifier:domain,attributeSet:attrs)
        item.expirationDate=Date.distantFuture
        return item
    }
    func submit(_ record:SpotlightRecord)async throws {
        guard CSSearchableIndex.isIndexingAvailable() else {throw LocalSpotlightError.unavailable}
        try await withCheckedThrowingContinuation { (continuation:CheckedContinuation<Void,Error>) in
            index.indexSearchableItems([Self.item(record,domain:domain)]) { error in
                if let error {continuation.resume(throwing:error)} else {continuation.resume()}
            }
        }
    }
    func remove(_ id:UUID)async throws {
        try await withCheckedThrowingContinuation { (continuation:CheckedContinuation<Void,Error>) in
            index.deleteSearchableItems(withIdentifiers:[id.uuidString]) { error in
                if let error {continuation.resume(throwing:error)} else {continuation.resume()}
            }
        }
    }
    func clear()async throws {
        // Only this feature's domain, never all app/system indexed items.
        try await withCheckedThrowingContinuation { (continuation:CheckedContinuation<Void,Error>) in
            index.deleteSearchableItems(withDomainIdentifiers:[domain]) { error in
                if let error {continuation.resume(throwing:error)} else {continuation.resume()}
            }
        }
    }
}

@MainActor
final class NativeSpotlightTool {
    private var sheet:SpotlightSheet?
    // Never map test tools, App Intents or an unknown bundle to the shipping registry.
    static func registryID(_ bundleID:String?)->String? {
        guard let bundleID,
              bundleID=="com.xxtx.letter-assistant" || bundleID=="com.xxtx.letter-assistant.preview" else {return nil}
        return bundleID
    }
    private func registry()->SpotlightRegistry? {
        guard let id=Self.registryID(Bundle.main.bundleIdentifier),
              let base=FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask).first else {return nil}
        let root=base.appendingPathComponent(id,isDirectory:true).appendingPathComponent("PrivateSpotlightTitles",isDirectory:true)
        return SpotlightRegistry(root:root)
    }
    @discardableResult
    func open(for parent:NSWindow,focusID:UUID?=nil)->Bool {
        if let sheet {
            guard sheet.isAttached(to:parent) else {return false}
            guard let focusID else {return true}
            return sheet.focus(focusID)
        }
        guard parent.attachedSheet==nil,NSApp.modalWindow==nil,let registry=registry() else {return false}
        let next=SpotlightSheet(registry:registry,index:LocalSpotlightIndex())
        if let focusID,!next.focus(focusID) {
            let alert=NSAlert();alert.messageText="索引记录不可用"
            alert.informativeText="该标题未确认、待移除或已失效，请在本机索引管理中核对。"
            alert.beginSheetModal(for:parent,completionHandler:nil)
            return false
        }
        sheet=next
        next.present(for:parent){[weak self] in self?.sheet=nil}
        return true
    }
    func continueActivity(_ activity:NSUserActivity,for window:NSWindow)->Bool {
        guard activity.activityType==CSSearchableItemActionType,
              let raw=activity.userInfo?[CSSearchableItemActivityIdentifier] as? String,
              let id=UUID(uuidString:raw),raw==id.uuidString else {return false}
        // No path from the activity is trusted; select only a locally
        // authorized UUID, and never open/modify a document automatically.
        return open(for:window,focusID:id)
    }
}

@MainActor
final class SpotlightSheet:NSObject {
    private let registry:SpotlightRegistry
    private let index:LocalSpotlightIndex
    private let panel=NSPanel(contentRect:NSRect(x:0,y:0,width:650,height:270),styleMask:[.titled],backing:.buffered,defer:false)
    private let items=NSPopUpButton(frame:.zero,pullsDown:false)
    private let status=NSTextField(wrappingLabelWithString:"")
    private let addButton=NSButton(title:"选择文件并添加…",target:nil,action:nil)
    private let revealButton=NSButton(title:"在 Finder 中定位",target:nil,action:nil)
    private let removeButton=NSButton(title:"移除本项",target:nil,action:nil)
    private let clearButton=NSButton(title:"清空本工具索引…",target:nil,action:nil)
    private let closeButton=NSButton(title:"关闭",target:nil,action:nil)
    private var rows=[SpotlightRecord]()
    private var readFailed=false
    private var busy=false
    private weak var parent:NSWindow?
    private var done:(()->Void)?
    init(registry:SpotlightRegistry,index:LocalSpotlightIndex) {
        self.registry=registry;self.index=index;super.init()
        panel.title="本机 Spotlight 标题索引";panel.isReleasedWhenClosed=false
        let stack=NSStackView();stack.orientation = .vertical;stack.alignment = .leading;stack.spacing=12
        stack.edgeInsets=NSEdgeInsets(top:18,left:20,bottom:18,right:20)
        let hint=NSTextField(wrappingLabelWithString:"默认不索引任何文书。只有您明确添加的搜索标题会进入本机系统 Spotlight；标题可能显示在系统搜索中。请使用不含姓名、项目、编号等机密信息的别名，不输入正文或路径。")
        let actions=NSStackView(views:[addButton,revealButton,removeButton])
        let bottom=NSStackView(views:[clearButton,closeButton])
        for view in [hint,items,actions,status,bottom] {stack.addArrangedSubview(view)}
        panel.contentView=stack
        for view in [hint,items,status] {view.widthAnchor.constraint(equalTo:stack.widthAnchor,constant:-40).isActive=true}
        items.setAccessibilityLabel("已选择的索引标题")
        items.target=self;items.action=#selector(changed)
        connect(addButton,#selector(add));connect(revealButton,#selector(reveal));connect(removeButton,#selector(remove))
        connect(clearButton,#selector(clear));connect(closeButton,#selector(close))
        reload()
    }
    private func connect(_ button:NSButton,_ action:Selector){button.target=self;button.action=action}
    func present(for window:NSWindow,completion:@escaping ()->Void) {
        parent=window;done=completion
        window.beginSheet(panel){[weak self] _ in self?.done?()}
    }
    func isAttached(to window:NSWindow)->Bool {
        parent === window && window.attachedSheet === panel && panel.attachedSheet==nil &&
        (NSApp.modalWindow==nil || NSApp.modalWindow === panel)
    }
    // A removal receipt may lag behind the user’s decision. Never route a
    // stale search result to a different selection or revive a pending removal.
    private func active(_ row:SpotlightRecord)->Bool {
        guard !busy,!readFailed,row.submitted,row.removalPending != true,
              let current=try? registry.load() else {return false}
        return current.contains {
            $0.id==row.id && $0.title==row.title && $0.bookmark==row.bookmark &&
            $0.submitted && $0.removalPending != true
        }
    }
    func focus(_ id:UUID)->Bool {
        guard let i=rows.firstIndex(where:{$0.id==id}),active(rows[i]) else {return false}
        items.selectItem(at:i);changed()
        return selected?.id==id
    }
    private var selected:SpotlightRecord? {
        let i=items.indexOfSelectedItem
        return rows.indices.contains(i) ? rows[i]:nil
    }
    private func reload() {
        let id=selected?.id
        do {rows=try registry.load();readFailed=false} catch {rows=[];readFailed=true}
        items.removeAllItems()
        // NSPopUpButton removes duplicate titles. Keep the same positions as the registry.
        items.addItems(withTitles:rows.enumerated().map{"\($0.offset+1). \($0.element.title) · \($0.element.state)"})
        if let id,let i=rows.firstIndex(where:{$0.id==id}) {items.selectItem(at:i)}
        let hint=CSSearchableIndex.isIndexingAvailable() ? "系统搜索可能延迟更新。":"系统暂不支持添加索引。"
        status.stringValue=readFailed ? "本地登记无法核实。请检查受保护的目录或清空本工具的索引。":
            "本机登记 \(rows.count) 项，未确认 \(rows.filter{!$0.submitted && $0.removalPending != true}.count) 项，待移除 \(rows.filter{$0.removalPending == true}.count) 项。"+hint
        update()
    }
    private func update() {
        addButton.isEnabled = !busy && !readFailed && rows.count<SpotlightRegistry.maximum && CSSearchableIndex.isIndexingAvailable()
        removeButton.isEnabled = !busy && selected != nil
        revealButton.isEnabled = !busy && selected?.submitted == true && selected?.removalPending != true
        clearButton.isEnabled = !busy;closeButton.isEnabled = !busy;items.isEnabled = !busy
    }
    @objc private func changed(){update()}
    private func showFailedSubmission(_ record:SpotlightRecord, error:Error) {
        reload()
        guard !readFailed else {return}
        let result=SpotlightFeedback.unconfirmed(record,error:error,rows:rows)
        if let i=result.index {items.selectItem(at:i)} else {items.select(nil)}
        update()
        status.stringValue=result.message
    }
    private struct SubmissionFailure:Error {
        let record:SpotlightRecord
        let cause:Error
    }
    private func perform(_ operation:@escaping @MainActor ()async throws->String) {
        guard !busy else {return};busy=true;update();status.stringValue="正在处理本机索引…"
        Task{[weak self] in
            guard let self else {return}
            let message:String
            do {message=try await operation()}
            catch let e as SubmissionFailure {
                busy=false;showFailedSubmission(e.record,error:e.cause);return
            } catch {message=SpotlightFeedback.failure(error)}
            busy=false;reload();status.stringValue=message
        }
    }
    @objc private func add() {
        guard !busy,!readFailed,rows.count<SpotlightRegistry.maximum else {return}
        let picker=NSOpenPanel();picker.canChooseFiles=true;picker.canChooseDirectories=false;picker.allowsMultipleSelection=false
        picker.allowedContentTypes=[UTType(filenameExtension:"docx"),UTType(filenameExtension:"dotx"),.json].compactMap{$0}
        picker.message="选择现有的本机 Word、模板或工作联系函助手草稿。不会读取正文。"
        guard picker.runModal() == .OK,let url=picker.url else {return}
        guard SpotlightRegistry.eligible(url) else {status.stringValue="所选文件不是受支持的本机普通文书或草稿。";return}
        let alert=NSAlert();alert.messageText="确认向本机系统 Spotlight 添加一个标题"
        alert.informativeText="所选文件："+url.lastPathComponent+"。请输入不敏感的搜索别名（最多120个 UTF-16 单元），下方文字将成为系统搜索标题。文件位置仅保存在本助手的本机登记内。"
        let alias=NSTextField(frame:NSRect(x:0,y:0,width:360,height:24));alias.placeholderString="例如：资料移交协调（不填真实姓名或路径）"
        alert.accessoryView=alias;alert.addButton(withTitle:"确认添加");alert.addButton(withTitle:"取消")
        guard alert.runModal() == .alertFirstButtonReturn else {return}
        let title=alias.stringValue.trimmingCharacters(in:.whitespacesAndNewlines)
        guard SpotlightRegistry.validTitle(title) else {status.stringValue="搜索标题为空、过长或含路径符号。";return}
        perform{[self] in
            var entries=try registry.load()
            guard entries.count<SpotlightRegistry.maximum else {throw LocalSpotlightError.capacity}
            let record=try SpotlightRegistry.make(url,title:title)
            guard !entries.contains(where: {
                $0.removalPending == true && $0.title==title && ($0.bookmark==record.bookmark ||
                    (try? SpotlightRegistry.resolve($0).standardizedFileURL)==url.standardizedFileURL)
            }) else {return "该项待移除，请先完成移除。"}
            // Journal authorization before requesting index; if the system
            // or app fails, the pending row remains available for removal.
            entries.append(record);try registry.save(entries)
            do {try await index.submit(record)}
            catch {throw SubmissionFailure(record:record,cause:error)}
            entries=try registry.load()
            guard let i=entries.firstIndex(where:{$0.id==record.id && $0.title==title &&
                $0.bookmark==record.bookmark && $0.removalPending != true}) else {
                try await index.remove(record.id)
                throw LocalSpotlightError.unsafeRegistry
            }
            entries[i].submitted=true
            try registry.save(entries)
            return "已向系统提交此标题，等待系统搜索刷新。"
        }
    }
    private func revealURL()throws->URL {
        guard let selected,active(selected) else {throw LocalSpotlightError.unsafeRegistry}
        return try SpotlightRegistry.resolve(selected)
    }
    @objc private func reveal() {
        guard !busy else {return}
        do {
            let url=try revealURL()
            // Finder reveal only, never launch an arbitrary URL or bypass
            // the normal draft-import confirmation in the editor.
            NSWorkspace.shared.activateFileViewerSelecting([url])
        } catch LocalSpotlightError.unsafeRegistry {
            reload()
            status.stringValue="该标题登记尚未确认、已变更或待移除，未定位文件。"
        } catch {status.stringValue="原文件已移动、不可用或不再符合本机限制；请移除此索引并重新选择。"}
    }
    @objc private func remove() {
        guard let record=selected else {return}
        let alert=NSAlert();alert.messageText="移除该 Spotlight 标题？";alert.informativeText="所选标题："+(items.titleOfSelectedItem ?? record.title)+"。仅移除索引及定位登记，不删除原始文书。";alert.addButton(withTitle:"移除");alert.addButton(withTitle:"取消")
        guard alert.runModal() == .alertFirstButtonReturn else {return}
        perform{[self] in
            try registry.markRemoval(record.id)
            try await index.remove(record.id)
            try registry.save(try registry.load().filter{$0.id != record.id})
            return "已请求移除该标题及本机定位登记。"
        }
    }
    @objc private func clear() {
        let alert=NSAlert();alert.messageText="清空本工具全部 Spotlight 标题？";alert.informativeText="不影响其他系统搜索内容或原始文书。系统搜索结果可能延迟更新。";alert.addButton(withTitle:"清空");alert.addButton(withTitle:"取消")
        guard alert.runModal() == .alertFirstButtonReturn else {return}
        perform{[self] in
            // Clearing this domain remains available even if the local journal is unreadable.
            if (try? registry.load()) != nil {try registry.markRemoval(nil)}
            try await index.clear()
            if let rows=try? registry.load(),rows.contains(where:{$0.removalPending != true}) {
                try registry.save(rows.filter{$0.removalPending != true})
                return "清空期间登记发生变化，请核对新增项。"
            }
            try registry.clear()
            return "已请求清空本工具索引及本机定位登记。"
        }
    }
    @objc private func close() {guard !busy else {return};parent?.endSheet(panel);panel.orderOut(nil)}
#if LETTER_TEST_FIXTURES
    func fixtureFailedSubmission(_ record:SpotlightRecord,error:Error){showFailedSubmission(record,error:error)}
    var fixtureCount:Int {items.numberOfItems}
    var fixtureSelectedID:UUID? {selected?.id}
    var fixtureRevealURL:URL? {try? revealURL()}
    var fixtureCanReveal:Bool {revealButton.isEnabled}
    var fixtureCanRemove:Bool {removeButton.isEnabled}
#endif
}
