import AppKit
import Quartz
import UniformTypeIdentifiers
import ImageIO
import Darwin

// The system receives only a bounded, private temporary presentation of the
// file explicitly chosen by the user: never HTML, active Office/PDF resources,
// an editor state, a remote URL, or the original document itself.
enum LocalQuickLook {
    enum Failure: Error { case unsupported, invalid, tooLarge, io }
    final class Prepared: @unchecked Sendable {
        let directory: URL
        let url: URL
        let title: String
        init(directory: URL, url: URL, title: String) {
            self.directory=directory;self.url=url;self.title=title
        }
        func remove() { try? FileManager.default.removeItem(at:directory) }
        deinit { remove() }
    }
    private static let draftLimit=24*1024*1024
    private static let imageLimit=21*1024*1024
    private static let textLimit=1024*1024

    private static func read(_ url:URL,limit:Int) throws -> Data {
        guard url.isFileURL,(url.host ?? "").isEmpty || url.host=="localhost" else {throw Failure.invalid}
        let values=try url.resourceValues(forKeys:[.volumeIsLocalKey,.isAliasFileKey,.isSymbolicLinkKey,.isUbiquitousItemKey])
        guard values.volumeIsLocal==true,values.isAliasFile != true,values.isSymbolicLink != true,
              values.isUbiquitousItem != true else {throw Failure.invalid}
        let fd=open(url.path,O_RDONLY|O_NOFOLLOW|O_NONBLOCK|O_CLOEXEC)
        guard fd>=0 else {throw Failure.io}
        let handle=FileHandle(fileDescriptor:fd,closeOnDealloc:true)
        defer {try? handle.close()}
        var before=stat()
        guard fstat(fd,&before)==0,(before.st_mode & S_IFMT)==S_IFREG,before.st_size>0 else {throw Failure.invalid}
        guard before.st_size<=limit else {throw Failure.tooLarge}
        var bytes=Data()
        while let part=try handle.read(upToCount:128*1024),!part.isEmpty {
            try Task.checkCancellation()
            guard bytes.count+part.count<=limit else {throw Failure.tooLarge}
            bytes.append(part)
        }
        var after=stat()
        guard fstat(fd,&after)==0,after.st_size==before.st_size,bytes.count==before.st_size,
              after.st_mtimespec.tv_sec==before.st_mtimespec.tv_sec,
              after.st_mtimespec.tv_nsec==before.st_mtimespec.tv_nsec else {throw Failure.invalid}
        return bytes
    }
    // Keep an ordinary text representation, not a second HTML/JS renderer. The
    // draft format may contain image payloads, personal fonts or unknown keys.
    // Never display arbitrary JSON, decode data URLs, or traverse those keys.
    private static func plain(_ value:String,limit:Int)->String {
        let normalized=value.replacingOccurrences(of:"\r\n",with:"\n").replacingOccurrences(of:"\r",with:"\n")
        let clipped=String(normalized.prefix(limit))
        let cleaned=String(clipped.unicodeScalars.filter {
            $0.value==9 || $0.value==10 || !CharacterSet.controlCharacters.contains($0)
        }.map { String($0) }.joined())
        return cleaned + (normalized.count>limit ? "\n【内容超过快览上限，已截断】":"")
    }
    static func summary(_ bytes:Data)throws->Data {
        guard let draft=try JSONSerialization.jsonObject(with:bytes) as? [String:Any] else {throw Failure.invalid}
        let project=draft["format"] as? String=="project-document/v1"
        let letter=(draft["format"] as? String=="letter-assistant/v1" ||
                   (draft["format"]==nil && (draft["version"] as? NSNumber)?.intValue==1)) &&
                   draft["subject"] is String
        guard project || letter else {throw Failure.invalid}
        if project {
            guard let kind=draft["kind"] as? String,!kind.isEmpty,
                  draft["title"] is String else {throw Failure.invalid}
        }
        let fields:[(String,String,Int)]=project ? [
            ("文种","kind",120),("标题","title",220),("文号","number",100),
            ("收文单位","to",180),("发文单位","issuer",120),("日期","date",40),
            ("正文","body",24000),("附件清单","attachments",2000)
        ] : [
            ("主题","subject",220),("收文单位","to",180),("发文单位","org",120),
            ("日期","date",40),("正文","body",24000),("附件清单","attachment",2000)
        ]
        var sections=["工作联系函助手 · 草稿快览",
                      "仅显示保存的部分文字字段，不代表实际版式；表格、图片及其他字段请在编辑器打开核对。"]
        for (label,key,limit) in fields {
            if let value=draft[key] as? String,!value.isEmpty {sections.append(label+"：\n"+plain(value,limit:limit))}
        }
        if let groups=draft["blocks"] as? [Any] {sections.append("材料组数：\(groups.count)（未展开）")}
        return Data(sections.joined(separator:"\n\n").utf8)
    }
    private static func image(_ bytes:Data,suffix name:String)throws->Data {
        guard let source=CGImageSourceCreateWithData(bytes as CFData,[kCGImageSourceShouldCache:false] as CFDictionary),
              let type=CGImageSourceGetType(source) as String?,
              type==(name=="png" ? "public.png":"public.jpeg"),CGImageSourceGetCount(source)==1,
              let properties=CGImageSourceCopyPropertiesAtIndex(source,0,nil) as? [CFString:Any],
              let width=properties[kCGImagePropertyPixelWidth] as? Int,
              let height=properties[kCGImagePropertyPixelHeight] as? Int,
              width>0,height>0,width<=16000,height<=16000,width*height<=80_000_000 else {throw Failure.invalid}
        try Task.checkCancellation()
        guard let thumbnail=CGImageSourceCreateThumbnailAtIndex(source,0,[
            kCGImageSourceCreateThumbnailFromImageAlways:true,
            kCGImageSourceCreateThumbnailWithTransform:true,kCGImageSourceThumbnailMaxPixelSize:2400,
            kCGImageSourceShouldCacheImmediately:true
        ] as CFDictionary) else {throw Failure.invalid}
        // Fresh raster PNG strips source metadata and ancillary payloads and
        // cannot carry a remote document reference.
        let output=NSMutableData()
        guard let encoder=CGImageDestinationCreateWithData(output,"public.png" as CFString,1,nil) else {throw Failure.invalid}
        CGImageDestinationAddImage(encoder,thumbnail,nil)
        guard CGImageDestinationFinalize(encoder),output.length<=32*1024*1024 else {throw Failure.tooLarge}
        return output as Data
    }
    static func prepare(_ source:URL)throws->Prepared {
        let ext=source.pathExtension.lowercased()
        let name=source.lastPathComponent
        let presentation:Data,suffix:String,title:String
        switch ext {
        case "json" where name.hasSuffix(".草稿.json"):
            presentation=try summary(read(source,limit:draftLimit))
            suffix="txt";title="本机草稿摘要"
        case "txt":
            let data=try read(source,limit:textLimit)
            guard let value=String(data:data,encoding:.utf8),!value.contains("\0") else {throw Failure.invalid}
            presentation=Data(plain(value,limit:50000).utf8);suffix="txt";title="本机文本快览"
        case "jpg","jpeg","png":
            presentation=try image(read(source,limit:imageLimit),suffix:ext)
            suffix="png";title="本机图片快览（缩放预览）"
        default:throw Failure.unsupported
        }
        try Task.checkCancellation()
        let folder=FileManager.default.temporaryDirectory.appendingPathComponent("letter-quicklook-"+UUID().uuidString,isDirectory:true)
        try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        let file=folder.appendingPathComponent("Preview."+suffix)
        do {
            try presentation.write(to:file,options:.withoutOverwriting)
            try FileManager.default.setAttributes([.posixPermissions:0o400],ofItemAtPath:file.path)
            try Task.checkCancellation()
            return Prepared(directory:folder,url:file,title:title)
        } catch {try? FileManager.default.removeItem(at:folder);throw error}
    }
}

@MainActor
final class NativeQuickLook:NSObject,NSWindowDelegate {
    typealias Selection = @MainActor (NSWindow,@escaping (URL?)->Void)->Void
    private let select:Selection
    private weak var owner:NSWindow?
    private var selecting=false
    private var pending:Task<LocalQuickLook.Prepared,Error>?
    private var request=UUID()
    private var previewWindow:NSWindow?
    private var view:QLPreviewView?
    private var item:LocalQuickLook.Prepared?
    init(select:Selection?=nil) {self.select=select ?? Self.chooseFile}
    static func chooseFile(_ owner:NSWindow,completion:@escaping (URL?)->Void) {
        let panel=NSOpenPanel()
        panel.canChooseFiles=true;panel.canChooseDirectories=false;panel.allowsMultipleSelection=false
        panel.resolvesAliases=false
        panel.allowedContentTypes=[.json,.plainText,.jpeg,.png]
        panel.title="选择本机文件快览"
        panel.message="支持 .草稿.json（文字摘要）、UTF-8 文本、JPEG、PNG；不会打开或改写原稿。只向系统快览提供临时只读预览。"
        panel.beginSheetModal(for:owner){response in completion(response == .OK ? panel.url:nil)}
    }
    @discardableResult
    func add(to menu:NSMenu,owner:NSWindow)->NSMenuItem {
        self.owner=owner
        let top=NSMenuItem()
        let submenu=NSMenu(title:"快览")
        let command=submenu.addItem(withTitle:"打开本机文件快览…",action:#selector(openPreview(_:)),keyEquivalent:"")
        command.target=self
        top.submenu=submenu;menu.addItem(top)
        return command
    }
    @objc private func openPreview(_ sender:Any?) {
        guard !selecting,pending==nil,let owner,owner.attachedSheet==nil else {return}
        selecting=true
        select(owner){[weak self] source in
            guard let self,self.selecting else {return}
            self.selecting=false
            guard let source else {return}
            self.prepare(source)
        }
    }
    private func prepare(_ source:URL) {
        let token=UUID();request=token
        let job=Task.detached(priority:.userInitiated){try LocalQuickLook.prepare(source)}
        pending=job
        Task { @MainActor [weak self] in
            do {
                let result=try await job.value
                guard let self,self.request==token else {result.remove();return}
                self.pending=nil
                self.show(result)
            } catch {
                guard let self,self.request==token else {return}
                self.pending=nil
                if error is CancellationError {return}
                self.alert("无法快览此文件。请选择本机可读取、未超限的草稿、UTF-8 文本或 JPEG/PNG 图片。")
            }
        }
    }
    private func alert(_ message:String) {
        guard let owner else {return}
        let alert=NSAlert();alert.messageText="文件快览";alert.informativeText=message
        alert.addButton(withTitle:"好");alert.beginSheetModal(for:owner){_ in }
    }
    private func show(_ prepared:LocalQuickLook.Prepared) {
        dismiss()
        let frame=NSRect(x:0,y:0,width:740,height:600)
        guard let preview=QLPreviewView(frame:frame,style:.normal) else {
            prepared.remove();alert("系统快览暂不可用。");return
        }
        let window=NSWindow(contentRect:frame,styleMask:[.titled,.closable,.resizable,.miniaturizable],backing:.buffered,defer:false)
        window.isReleasedWhenClosed=false;window.title=prepared.title
        preview.autostarts=false;preview.shouldCloseWithWindow=false
        window.contentView=preview;window.delegate=self
        item=prepared;view=preview;previewWindow=window
        preview.previewItem=prepared.url as NSURL
        window.center();window.makeKeyAndOrderFront(nil)
    }
    // The app has no persistent preview history. Release the native service
    // before deleting the local presentation; a crash may leave OS temp data.
    func windowWillClose(_ notification:Notification) {
        guard let closing=notification.object as? NSWindow,closing===previewWindow else {return}
        releasePreview()
    }
    private func releasePreview() {
        view?.previewItem=nil;view?.close()
        view=nil;previewWindow=nil
        item?.remove();item=nil
    }
    func dismiss() {
        if let window=previewWindow {window.close()}
        if item != nil {releasePreview()}
    }
    func stop() {
        selecting=false;request=UUID();pending?.cancel();pending=nil;dismiss()
    }
    // Non-mutating state used by the hosted fixture as well as menu lifecycle.
    var presentedURL:URL? {item?.url}
    var isPresenting:Bool {previewWindow?.isVisible==true && view?.previewItem != nil}
}
