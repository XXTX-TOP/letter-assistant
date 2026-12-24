import Cocoa
import QuickLookThumbnailing
import UniformTypeIdentifiers
import ImageIO
import Darwin

// User-selected local attachment pictures only. Never hand an original file,
// a private folder, an active document, or a cloud URL to Quick Look.
enum LocalThumbnailInput {
    static let maximumFiles=12,maximumBytes=21_000_000
    static let side:CGFloat=160
    enum Failure:Error {case invalid,tooLarge,io}
    final class Prepared:@unchecked Sendable {
        let directory:URL,url:URL
        init(_ directory:URL,_ url:URL){self.directory=directory;self.url=url}
        func remove(){try? FileManager.default.removeItem(at:directory)}
        deinit{remove()}
    }
    // SF_DATALESS is the Darwin file flag for a non-materialized File Provider
    // object. Reject before open so a document is never fetched on purpose.
    private static let dataless:UInt32=0x40000000
    private static func local(_ url:URL)throws {
        guard url.isFileURL,(url.host ?? "").isEmpty || url.host=="localhost" else {throw Failure.invalid}
        let path=url.standardizedFileURL.resolvingSymlinksInPath().path
        let components=path.split(separator:"/").map(String.init)
        if let index=components.firstIndex(of:"Library"),index+1<components.count,
           ["CloudStorage","Mobile Documents"].contains(components[index+1]) {throw Failure.invalid}
        let values=try url.resourceValues(forKeys:[.volumeIsLocalKey,.isAliasFileKey,.isSymbolicLinkKey,.isUbiquitousItemKey])
        guard values.volumeIsLocal==true,values.isAliasFile != true,values.isSymbolicLink != true,
              values.isUbiquitousItem != true else {throw Failure.invalid}
        var state=stat()
        guard lstat(url.path,&state)==0,(state.st_mode & S_IFMT)==S_IFREG,state.st_flags & dataless==0 else {throw Failure.invalid}
    }
    private static func read(_ url:URL)throws->Data {
        try local(url)
        let fd=open(url.path,O_RDONLY|O_NOFOLLOW|O_NONBLOCK|O_CLOEXEC)
        guard fd>=0 else {throw Failure.io}
        let handle=FileHandle(fileDescriptor:fd,closeOnDealloc:true)
        defer {try? handle.close()}
        var before=stat()
        guard fstat(fd,&before)==0,(before.st_mode & S_IFMT)==S_IFREG,
              before.st_flags & dataless==0,before.st_size>0 else {throw Failure.invalid}
        guard before.st_size<=maximumBytes else {throw Failure.tooLarge}
        var bytes=Data()
        while let part=try handle.read(upToCount:128*1024),!part.isEmpty {
            try Task.checkCancellation()
            guard bytes.count+part.count<=maximumBytes else {throw Failure.tooLarge}
            bytes.append(part)
        }
        var after=stat()
        guard fstat(fd,&after)==0,after.st_size==before.st_size,bytes.count==before.st_size,
              after.st_mtimespec.tv_sec==before.st_mtimespec.tv_sec,
              after.st_mtimespec.tv_nsec==before.st_mtimespec.tv_nsec else {throw Failure.invalid}
        return bytes
    }
    // Fallback only from the already bounded, normalized and privately
    // staged JPEG/PNG. Never open the source again or return a generic icon.
    static func rasterThumbnail(_ prepared:Prepared,scale:CGFloat)->CGImage?{
        let maximumPixels=Int(side*min(2,max(1,scale)))
        let ext=prepared.url.pathExtension.lowercased()
        guard ["png","jpg"].contains(ext),
              let input=CGImageSourceCreateWithURL(prepared.url as CFURL,[kCGImageSourceShouldCache:false] as CFDictionary),
              CGImageSourceGetCount(input)==1,
              let kind=CGImageSourceGetType(input) as String?,
              kind==(ext=="png" ? "public.png":"public.jpeg") else{return nil}
        let options:[CFString:Any]=[
            kCGImageSourceCreateThumbnailFromImageAlways:true,
            kCGImageSourceCreateThumbnailWithTransform:true,
            kCGImageSourceThumbnailMaxPixelSize:maximumPixels,
            kCGImageSourceShouldCacheImmediately:true
        ]
        guard let picture=CGImageSourceCreateThumbnailAtIndex(input,0,options as CFDictionary),
              picture.width>0,picture.height>0,
              picture.width<=maximumPixels,picture.height<=maximumPixels else{return nil}
        return picture
    }
    static func prepare(_ source:URL,renderer:PhotoRenderer)async throws->Prepared {
        let ext=source.pathExtension.lowercased()
        guard ["jpg","jpeg","png"].contains(ext) else {throw Failure.invalid}
        let raw=try read(source)
        // Reuse the existing attachment decoder and image limits. Reject
        // multi-frame images rather than quietly choosing an arbitrary frame.
        guard let input=CGImageSourceCreateWithData(raw as CFData,[kCGImageSourceShouldCache:false] as CFDictionary),
              CGImageSourceGetCount(input)==1 else {throw Failure.invalid}
        guard let (sanitized,_)=await renderer.thumbnail(raw,png:ext=="png") else {throw Failure.invalid}
        try Task.checkCancellation()
        let folder=FileManager.default.temporaryDirectory.resolvingSymlinksInPath().appendingPathComponent("letter-thumbnails-"+UUID().uuidString,isDirectory:true)
        try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        let file=folder.appendingPathComponent(ext=="png" ? "Image.png":"Image.jpg")
        do {
            try sanitized.write(to:file,options:.withoutOverwriting)
            try FileManager.default.setAttributes([.posixPermissions:0o400],ofItemAtPath:file.path)
            try Task.checkCancellation()
            return Prepared(folder,file)
        }catch{try? FileManager.default.removeItem(at:folder);throw error}
    }
}

@MainActor
final class NativeThumbnails:NSObject,NSWindowDelegate {
    typealias Selection = @MainActor (NSWindow,@escaping ([URL])->Void)->Void
    private let select:Selection
    private weak var owner:NSWindow?
    private var selecting=false
    private var token=UUID()
    private let renderer=PhotoRenderer(allowGPU:false)
    private var stage:Task<LocalThumbnailInput.Prepared,Error>?
    private var request:QLThumbnailGenerator.Request?
    private var prepared:LocalThumbnailInput.Prepared?
    private var window:NSWindow?
    private var files:[URL]=[]
    private var cells:[(image:NSImageView,status:NSTextField)]=[]
    private var index=0
    private enum Backend:Equatable {case quickLook,imageIO}
    private(set) var successes=0
    private(set) var failures=0
#if LETTER_TEST_FIXTURES
    // Synthetic fixture diagnostics only; no user filenames or file content.
    private(set) var fixtureOutcomes=[String]()
    var fixtureImages:[NSImage?] {cells.map{$0.image.image}}
#endif
    init(select:Selection?=nil){self.select=select ?? Self.choose}
    static func choose(_ owner:NSWindow,completion:@escaping ([URL])->Void){
        let panel=NSOpenPanel()
        panel.canChooseFiles=true;panel.canChooseDirectories=false
        panel.allowsMultipleSelection=true;panel.resolvesAliases=false
        panel.allowedContentTypes=[.jpeg,.png]
        panel.title="选择本机附件图片"
        panel.message="一次选择最多 12 张本机 JPEG／PNG，会生成只读缩略图；不会导入文稿、修改原图或访问其他文件。"
        panel.beginSheetModal(for:owner){response in completion(response == .OK ? panel.urls:[])}
    }
    @discardableResult
    func add(to menu:NSMenu,owner:NSWindow)->NSMenuItem {
        self.owner=owner
        let top=NSMenuItem()
        let submenu=NSMenu(title:"附件")
        let command=submenu.addItem(withTitle:"浏览本机图片缩略图…",action:#selector(open(_:)),keyEquivalent:"")
        command.target=self;top.submenu=submenu;menu.addItem(top)
        return command
    }
    @objc private func open(_ sender:Any?){
        guard !selecting,let owner,owner.attachedSheet==nil else{return}
        selecting=true
        select(owner){[weak self] urls in
            guard let self,self.selecting else{return};self.selecting=false
            guard !urls.isEmpty else{return}
            guard urls.count<=LocalThumbnailInput.maximumFiles else{
                self.alert("一次最多选择 12 张图片。请减少选择数量。");return
            }
            self.show(urls)
        }
    }
    private func alert(_ message:String){
        guard let owner else{return}
        let alert=NSAlert();alert.messageText="附件缩略图";alert.informativeText=message
        alert.addButton(withTitle:"好");alert.beginSheetModal(for:owner){_ in }
    }
    private func label(_ text:String)->NSTextField{
        let value=NSTextField(labelWithString:text);value.alignment = .center
        value.lineBreakMode = .byTruncatingMiddle
        return value
    }
    private func show(_ urls:[URL]){
        dismiss()
        files=urls
        let frame=NSRect(x:0,y:0,width:720,height:620)
        let gallery=NSWindow(contentRect:frame,styleMask:[.titled,.closable,.resizable,.miniaturizable],backing:.buffered,defer:false)
        gallery.isReleasedWhenClosed=false;gallery.title="本机图片缩略图 · 只读"
        gallery.minSize=NSSize(width:670,height:440);gallery.delegate=self
        let root=NSView()
        gallery.contentView=root
        let info=label("附件图片浏览 · 本次选中 \(urls.count) 张 · 未导入文稿")
        info.font=NSFont.systemFont(ofSize:14,weight:.medium)
        let scroll=NSScrollView();scroll.hasVerticalScroller=true
        let stack=NSStackView();stack.orientation = .vertical;stack.spacing=16
        stack.alignment = .centerX
        scroll.documentView=stack
        for first in stride(from:0,to:urls.count,by:3){
            let row=NSStackView();row.orientation = .horizontal;row.spacing=12
            row.alignment = .top
            for url in urls[first..<min(first+3,urls.count)] {
                let tile=NSStackView();tile.orientation = .vertical;tile.spacing=6;tile.alignment = .centerX
                let image=NSImageView();image.imageScaling = .scaleProportionallyUpOrDown
                image.widthAnchor.constraint(equalToConstant:LocalThumbnailInput.side).isActive=true
                image.heightAnchor.constraint(equalToConstant:LocalThumbnailInput.side).isActive=true
                let name=label(String(url.lastPathComponent.prefix(140)))
                let status=label("等待生成…")
                for item in [name,status]{item.widthAnchor.constraint(equalToConstant:196).isActive=true}
                status.textColor = .secondaryLabelColor
                tile.addArrangedSubview(image);tile.addArrangedSubview(name);tile.addArrangedSubview(status)
                row.addArrangedSubview(tile);cells.append((image,status))
            }
            stack.addArrangedSubview(row)
        }
        info.translatesAutoresizingMaskIntoConstraints=false;scroll.translatesAutoresizingMaskIntoConstraints=false
        stack.translatesAutoresizingMaskIntoConstraints=false
        root.addSubview(info);root.addSubview(scroll)
        NSLayoutConstraint.activate([
            info.topAnchor.constraint(equalTo:root.topAnchor,constant:14),
            info.leadingAnchor.constraint(equalTo:root.leadingAnchor,constant:16),info.trailingAnchor.constraint(equalTo:root.trailingAnchor,constant:-16),
            scroll.topAnchor.constraint(equalTo:info.bottomAnchor,constant:12),
            scroll.leadingAnchor.constraint(equalTo:root.leadingAnchor,constant:12),scroll.trailingAnchor.constraint(equalTo:root.trailingAnchor,constant:-12),
            scroll.bottomAnchor.constraint(equalTo:root.bottomAnchor,constant:-14),
            stack.topAnchor.constraint(equalTo:scroll.contentView.topAnchor),stack.leadingAnchor.constraint(equalTo:scroll.contentView.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo:scroll.contentView.trailingAnchor),stack.widthAnchor.constraint(equalTo:scroll.contentView.widthAnchor)
        ])
        window=gallery;gallery.center();gallery.makeKeyAndOrderFront(nil)
        next()
    }
    private func next(){
        guard index<files.count,window != nil else{return}
        let current=index,session=token,url=files[current],renderer=self.renderer
        cells[current].status.stringValue="正在生成…"
        let job=Task.detached(priority:.userInitiated){try await LocalThumbnailInput.prepare(url,renderer:renderer)}
        stage=job
        Task{@MainActor [weak self] in
            do{
                let input=try await job.value
                guard let self,self.token==session else{input.remove();return}
                self.stage=nil;self.prepared=input
                let size=CGSize(width:LocalThumbnailInput.side,height:LocalThumbnailInput.side)
                let scale=min(2,max(1,self.window?.backingScaleFactor ?? 1))
                // Ask for image-content representations, never a generic icon.
                // Explicit UTI avoids provider selection relying on filename metadata.
                let request=QLThumbnailGenerator.Request(fileAt:input.url,size:size,scale:scale,representationTypes:[.thumbnail,.lowQualityThumbnail])
                request.iconMode=false
                if #available(macOS 15,*) {request.contentType=input.url.pathExtension=="png" ? .png:.jpeg}
                self.request=request
                QLThumbnailGenerator.shared.generateBestRepresentation(for:request){[weak self] representation,error in
                    DispatchQueue.main.async{
                        guard let self,self.token==session,self.index==current else{return}
                        self.request=nil
                        // Keep the read-only staging file alive until the returned
                        // representation has been materialized into an NSImage.
                        var backend:Backend?=nil
                        var detail:String
                        if error==nil,let representation,
                           representation.type == .thumbnail || representation.type == .lowQualityThumbnail {
                            let picture=representation.cgImage
                            if picture.width>0 && picture.height>0 && picture.width<=640 && picture.height<=640 {
                                self.cells[current].image.image=NSImage(cgImage:picture,size:.zero)
                                backend = .quickLook
                            }
                            detail="QuickLook type=\(representation.type.rawValue) pixels=\(picture.width)x\(picture.height)"
                        }else{
                            let failure=error as NSError?
                            detail="QuickLook error=\(failure?.domain ?? "no-image"):\(failure?.code ?? -1) type=\(String(describing:representation?.type))"
                        }
                        // Some installed macOS providers reject a healthy JPEG.
                        // Recover only from our private validated raster; never
                        // label an ImageIO thumbnail as a Quick Look success.
                        if backend==nil,let prepared=self.prepared,
                           let picture=LocalThumbnailInput.rasterThumbnail(prepared,scale:scale){
                            self.cells[current].image.image=NSImage(cgImage:picture,size:.zero)
                            backend = .imageIO
                            detail="ImageIO pixels=\(picture.width)x\(picture.height) after "+detail
                        }
                        self.prepared?.remove();self.prepared=nil
                        self.finish(backend,detail:detail)
                    }
                }
            }catch{
                guard let self,self.token==session else{return}
                self.stage=nil
                let failure=error as NSError
                self.finish(nil,detail:"prepare error=\(failure.domain):\(failure.code)")
            }
        }
    }
    private func finish(_ backend:Backend?,detail:String){
#if LETTER_TEST_FIXTURES
        fixtureOutcomes.append(detail)
#endif
        switch backend{
        case .quickLook:
            successes+=1;cells[index].status.stringValue="Quick Look 缩略图就绪"
        case .imageIO:
            successes+=1;cells[index].status.stringValue="本机图片缩略图（ImageIO）"
        case nil:
            failures+=1;cells[index].status.stringValue="无法生成（不支持或超限）"
        }
        index+=1;next()
    }
    func windowWillClose(_ notification:Notification){
        guard let closing=notification.object as? NSWindow,closing===window else{return}
        clear()
    }
    private func clear(){
        token=UUID();stage?.cancel();stage=nil
        if let request{QLThumbnailGenerator.shared.cancel(request)}
        request=nil;prepared?.remove();prepared=nil
        window=nil;files=[];cells=[];index=0;successes=0;failures=0
#if LETTER_TEST_FIXTURES
        fixtureOutcomes=[]
#endif
    }
    func dismiss(){if let window{window.close()};clear()}
    func stop(){selecting=false;dismiss()}
    var isPresenting:Bool {window?.isVisible==true}
    var preparedURL:URL? {prepared?.url}
    var displayedImages:Int {cells.filter{$0.image.image != nil}.count}
}
