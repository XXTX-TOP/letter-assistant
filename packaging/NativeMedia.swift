import Cocoa
import WebKit
import CryptoKit
import Compression
import zlib
import ImageIO
import CoreImage
import Metal
import Vision
import UniformTypeIdentifiers
import Darwin

// ImageIO limits decode size first, including EXIF orientation. The GPU is
// optional and only used for the preview. Never modify the source photograph.
actor PhotoRenderer {
    private let allowGPU:Bool
    private var context:CIContext?
    private func metal()->CIContext? {
        if let context=context {return context}
        guard allowGPU,let device=MTLCreateSystemDefaultDevice() else {return nil}
        context=CIContext(mtlDevice:device,options:[.cacheIntermediates:false])
        return context
    }
    func trim(){context?.clearCaches();context=nil}
    init(allowGPU:Bool=true){ self.allowGPU=allowGPU }
    func thumbnail(_ encoded:String,png:Bool,compact:Bool=false) -> (String,String)? {
        guard encoded.utf8.count<=28_000_000,let raw=Data(base64Encoded:encoded),
              let (small,path)=thumbnail(raw,png:png,compact:compact) else {return nil}
        return (small.base64EncodedString(),path)
    }
    func thumbnail(_ raw:Data,png:Bool,compact:Bool=false) -> (Data,String)? {
        autoreleasepool {
            guard !Task.isCancelled,!raw.isEmpty,raw.count<=21_000_000,
                  let src=CGImageSourceCreateWithData(raw as CFData,[kCGImageSourceShouldCache:false] as CFDictionary),
                  let type=CGImageSourceGetType(src) as String?,type == (png ? "public.png" : "public.jpeg"),
                  let p=CGImageSourceCopyPropertiesAtIndex(src,0,nil) as? [CFString:Any],
                  let w=p[kCGImagePropertyPixelWidth] as? Int,let h=p[kCGImagePropertyPixelHeight] as? Int,
                  w>0,h>0,w<=60000,h<=60000,w*h<=120_000_000,
                  !compact || (!png && raw.count<=4*1024*1024 && w*h<=13_000_000) else {return nil}
            let side=1152
            func scaled(_ size:Int)->CGImage? {
                let options:[CFString:Any]=[kCGImageSourceThumbnailMaxPixelSize:size,
                    kCGImageSourceCreateThumbnailWithTransform:true,kCGImageSourceCreateThumbnailFromImageAlways:true,
                    kCGImageSourceShouldCacheImmediately:true]
                return CGImageSourceCreateThumbnailAtIndex(src,0,options as CFDictionary)
            }
            var result:CGImage?
            var path="ImageIO"
            if max(w,h)>side*2,let ci=metal(),let bounded=scaled(side*2) {
                let factor=CGFloat(side)/CGFloat(max(bounded.width,bounded.height))
                let image=CIImage(cgImage:bounded).applyingFilter("CILanczosScaleTransform",
                    parameters:[kCIInputScaleKey:factor,kCIInputAspectRatioKey:1])
                result=ci.createCGImage(image,from:image.extent.integral)
                if result != nil {path="Metal"}
            }
            let output=NSMutableData()
            guard !Task.isCancelled,let rendered=result ?? scaled(side),
                  let dst=CGImageDestinationCreateWithData(output,type as CFString,1,nil) else {return nil}
            CGImageDestinationAddImage(dst,rendered,[kCGImageDestinationLossyCompressionQuality:0.84] as CFDictionary)
            guard CGImageDestinationFinalize(dst) else {return nil}
            return (output as Data,path)
        }
    }
}

// Only retain work until its last decoder call finishes. Never put private
// photos in the persistent font cache. Each decoder owns its own lazy context.
actor PhotoQueue {
    typealias Job=Task<(Data,String)?,Never>
    private var slots:[(input:Data,png:Bool,paired:Bool,job:Job)?]=[nil,nil]
    private let first=PhotoRenderer()
    private var second:PhotoRenderer?
    private let hardware=ProcessInfo.processInfo
    static func supportsPairs(cores:Int,memory:UInt64)->Bool {
        cores>=4 && memory>=16*1024*1024*1024
    }
    func request(_ input:String,png:Bool,compact:Bool)->Job? {
        guard input.utf8.count<=28_000_000,let bytes=Data(base64Encoded:input) else {return nil}
        return request(bytes,png:png,compact:compact)
    }
    func trim()async {
        for case let item? in slots {item.job.cancel()}
        await first.trim()
        await second?.trim()
    }
    func request(_ input:Data,png:Bool,compact:Bool)->Job? {
        guard !input.isEmpty,input.count<=21_000_000 else {return nil}
        for case let item? in slots where item.png==png && item.input==input {return item.job}
        guard let index=slots.firstIndex(where:{$0==nil}) else {return nil}
        let paired=compact && !png && input.count<=4*1024*1024 &&
            Self.supportsPairs(cores:hardware.activeProcessorCount,memory:hardware.physicalMemory) &&
            hardware.thermalState == .nominal
        let previous=slots[1-index]
        let wait=paired && previous?.paired==true ? nil : previous?.job
        if paired && index==1 && second==nil {second=PhotoRenderer()}
        let decoder=paired && index==1 ? second ?? first:first
        let job=Job {
            defer {slots[index]=nil}
            if let wait {_=await wait.value}
            guard !Task.isCancelled else {return nil}
            return await decoder.thumbnail(input,png:png,compact:paired)
        }
        slots[index]=(input,png,paired,job)
        return job
    }
}

// Only a main-frame message can create this short-lived, write-only ticket.
// Its final POST carries the thumbnail back to that request. Nothing is ever
// addressable by GET and neither the original nor the preview touches disk.
@MainActor
final class PhotoUpload {
    static let chunk=384*1024,maximum=9*1024*1024
    static let prefix="letterfont://local/thumbnail/"
    let id=UUID().uuidString
    let size:Int,png:Bool,compact:Bool
    weak var owner:WKWebView?
    private var bytes=Data()
    private(set) var index=0
    var expiry:Task<Void,Never>?
    init?(size:Int,png:Bool,compact:Bool,owner:WKWebView) {
        guard size>0,size<=Self.maximum else {return nil}
        self.size=size;self.png=png;self.owner=owner
        self.compact=compact && !png && size<=4*1024*1024
    }
    func append(_ request:URLRequest,from view:WKWebView)throws->Data? {
        guard owner===view,request.httpMethod=="POST",
              request.url?.absoluteString==Self.prefix+id+"/"+String(index),
              let part=request.httpBody,part.count==min(Self.chunk,size-bytes.count),!part.isEmpty
        else {throw URLError(.badURL)}
        if index==0 && size>Self.chunk {bytes.reserveCapacity(size)}
        if size==part.count {bytes=part} else {bytes.append(part)}
        index+=1
        return bytes.count==size ? bytes:nil
    }
}

@MainActor
final class NativeMedia:NSObject,WKURLSchemeHandler,WKScriptMessageHandlerWithReply {
    let page:URL
    private var active=[ObjectIdentifier:Task<Void,Never>]()
    private let renderer=PhotoQueue()
    private var uploads=[String:PhotoUpload]()
    private var decoding=0
    private var paused=false
#if LETTER_PERSONAL_PREVIEW
    var onMemoryPressure:((Bool)->Void)?
#endif
    private let pressure=DispatchSource.makeMemoryPressureSource(eventMask:[.normal,.warning,.critical],queue:.main)
    init(_ page:URL){
        self.page=page.resolvingSymlinksInPath()
        super.init()
        pressure.setEventHandler { [weak self] in
            guard let self=self else {return}
            self.memoryPressure(!self.pressure.data.intersection([.warning,.critical]).isEmpty)
        }
        pressure.resume()
    }
    deinit {pressure.cancel()}
    func memoryPressure(_ raised:Bool) {
        paused=raised
#if LETTER_PERSONAL_PREVIEW
        onMemoryPressure?(raised)
#endif
        guard raised else {return}
        for item in uploads.values {item.expiry?.cancel()}
        uploads.removeAll()
        Self.faces.values.removeAllObjects()
        Task {await renderer.trim()}
    }
    private func accepts(_ view:WKWebView)->Bool {
        guard let url=view.url,url.isFileURL else {return false}
        return url.resolvingSymlinksInPath()==page
    }
    private func retire(_ id:String) {
        uploads.removeValue(forKey:id)?.expiry?.cancel()
    }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,
                               replyHandler:@escaping @MainActor @Sendable (Any?,String?)->Void) {
        guard message.frameInfo.isMainFrame,let view=message.webView,accepts(view),
              let args=message.body as? [String:Any] else {
            replyHandler(nil,"Invalid thumbnail");return
        }
        if args["op"] as? String=="cancel",let id=args["id"] as? String {
            if uploads[id]?.owner===view {retire(id)}
            replyHandler(true,nil);return
        }
        if paused {replyHandler(["paused":true],nil);return}
        guard uploads.count+decoding<2,let png=args["png"] as? Bool else {
            replyHandler(nil,"Thumbnail unavailable");return
        }
        let compact=args["compact"] as? Bool ?? false
        if args["op"] as? String=="begin" {
            guard let size=args["size"] as? Int,
                  let item=PhotoUpload(size:size,png:png,compact:compact,owner:view) else {
                replyHandler(nil,"Invalid thumbnail size");return
            }
            let id=item.id
            uploads[id]=item
            item.expiry=Task { [weak self] in
                try? await Task.sleep(nanoseconds:30_000_000_000)
                if !Task.isCancelled {self?.retire(id)}
            }
            replyHandler(["id":id,"chunk":PhotoUpload.chunk],nil)
            return
        }
        guard args["op"]==nil,let raw=args["content"] as? String else {
            replyHandler(nil,"Invalid thumbnail");return
        }
        decoding+=1
        Task {
            defer {decoding-=1}
            if let job=await renderer.request(raw,png:png,compact:compact),
               let (preview,backend)=await job.value {
                let text=await Task.detached(priority:.userInitiated){preview.base64EncodedString()}.value
                guard accepts(view),!paused else {replyHandler(nil,"Thumbnail cancelled");return}
                replyHandler(["content":text,"backend":backend],nil)
            } else {replyHandler(nil,"No thumbnail")}
        }
    }
    private func receivePhoto(_ view:WKWebView,_ task:WKURLSchemeTask,_ url:URL) {
        let id=url.deletingLastPathComponent().lastPathComponent
        guard accepts(view),!paused,let item=uploads[id],item.owner===view else {
            task.didFailWithError(URLError(.badURL));return
        }
        func send(_ data:Data,_ mime:String,_ backend:String="") {
            let headers=["Access-Control-Allow-Origin":"null","Cache-Control":"no-store","Content-Type":mime,
                         "Content-Length":String(data.count),"Access-Control-Expose-Headers":"X-Photo-Backend",
                         "X-Photo-Backend":backend]
            task.didReceive(HTTPURLResponse(url:url,statusCode:200,httpVersion:nil,headerFields:headers)!)
            task.didReceive(data)
            task.didFinish()
        }
        do {
            guard let data=try item.append(task.request,from:view) else {
                send(Data(String(item.index*PhotoUpload.chunk).utf8),"text/plain")
                return
            }
            // Retire before suspending, so a lost final reply cannot be replayed.
            retire(id)
            decoding+=1
            let key=ObjectIdentifier(task as AnyObject)
            active[key]=Task { @MainActor in
                defer {decoding-=1}
                let job=await renderer.request(data,png:item.png,compact:item.compact)
                let result=await job?.value
                guard !Task.isCancelled,active.removeValue(forKey:key) != nil else {return}
                guard accepts(view),!paused,let (preview,backend)=result else {
                    task.didFailWithError(URLError(.cannotDecodeContentData));return
                }
                send(preview,item.png ? "image/png":"image/jpeg",backend)
            }
        }catch{
            retire(id);task.didFailWithError(error)
        }
    }
    func webView(_ webView:WKWebView,start task:WKURLSchemeTask) {
        guard accepts(webView),let url=task.request.url else {task.didFailWithError(URLError(.badURL));return}
        if url.absoluteString.hasPrefix(PhotoUpload.prefix) {
            receivePhoto(webView,task,url);return
        }
        let key=ObjectIdentifier(task as AnyObject),page=self.page
        active[key]=Task { @MainActor [weak self] in
            let result=await Task.detached(priority:.userInitiated) {
                try NativeMedia.load(url,page:page)
            }.result
            guard !Task.isCancelled,self?.active.removeValue(forKey:key) != nil else {return}
            switch result {
            case .success(let (data,type)):
                let headers=["Access-Control-Allow-Origin":"null","Content-Type":type,"Cache-Control":"no-store"]
                task.didReceive(HTTPURLResponse(url:url,statusCode:200,httpVersion:nil,headerFields:headers)!)
                task.didReceive(data)
                task.didFinish()
            case .failure(let error): task.didFailWithError(error)
            }
        }
    }
    func webView(_ webView:WKWebView,stop task:WKURLSchemeTask) {
        active.removeValue(forKey:ObjectIdentifier(task as AnyObject))?.cancel()
    }
    // Keep the original resource names for the 1.6.0 updater. Prepare ZIP
    // members off the main actor. Cache public fonts only, never private ones.
    private final class FontCache: @unchecked Sendable {
        let values=NSCache<NSString,NSData>()
        init(){values.countLimit=2;values.totalCostLimit=16*1024*1024}
    }
    nonisolated private static let faces=FontCache()
    nonisolated static func wordFace(_ data:Data,key:String)throws->Data {
        guard data.count>=32,data.count<20_000_000,key.count==32,key.allSatisfy(\.isHexDigit) else {
            throw URLError(.cannotDecodeContentData)
        }
        // DOCX obfuscates only the first 32 bytes. Never touch the remainder of
        // the mapped font or make a second writable copy of the entire face.
        var prefix=Array(data.prefix(32))
        let keyBytes=try stride(from:30,through:0,by:-2).map { n -> UInt8 in
            let start=key.index(key.startIndex,offsetBy:n)
            guard let byte=UInt8(key[start..<key.index(start,offsetBy:2)],radix:16) else {throw URLError(.badURL)}
            return byte
        }
        for i in prefix.indices {prefix[i] ^= keyBytes[i%16]}
        let stream=UnsafeMutablePointer<compression_stream>.allocate(capacity:1)
        defer {stream.deallocate()}
        guard compression_stream_init(stream,COMPRESSION_STREAM_ENCODE,COMPRESSION_ZLIB)==COMPRESSION_STATUS_OK
        else {throw URLError(.cannotDecodeContentData)}
        defer {compression_stream_destroy(stream)}
        let capacity=128*1024
        let chunk=UnsafeMutablePointer<UInt8>.allocate(capacity:capacity)
        defer {chunk.deallocate()}
        var output=Data(count:32)
        output.reserveCapacity(max(1024,data.count*3/4))
        var sourceCRC:uLong=0,packedCRC:uLong=0
        func write(_ ptr:UnsafePointer<UInt8>,_ count:Int,final:Bool)throws {
            sourceCRC=crc32(sourceCRC,ptr,UInt32(count))
            stream.pointee.src_ptr=ptr;stream.pointee.src_size=count
            let flags=final ? Int32(COMPRESSION_STREAM_FINALIZE.rawValue) : 0
            while true {
                let remaining=stream.pointee.src_size
                stream.pointee.dst_ptr=chunk;stream.pointee.dst_size=capacity
                let status=compression_stream_process(stream,flags)
                let used=capacity-stream.pointee.dst_size
                guard status != COMPRESSION_STATUS_ERROR,used>=0,
                      output.count+used<=data.count+data.count/16+1056 else {throw URLError(.cannotDecodeContentData)}
                if used>0 {
                    packedCRC=crc32(packedCRC,chunk,UInt32(used))
                    output.append(chunk,count:used)
                }
                if status==COMPRESSION_STATUS_END {
                    guard final && stream.pointee.src_size==0 else {throw URLError(.cannotDecodeContentData)}
                    return
                }
                if !final && stream.pointee.src_size==0 {return}
                guard used>0 || remaining>stream.pointee.src_size else {throw URLError(.cannotDecodeContentData)}
            }
        }
        try prefix.withUnsafeBufferPointer {try write($0.baseAddress!,32,final:data.count==32)}
        if data.count>32 {
            try data.withUnsafeBytes { (raw:UnsafeRawBufferPointer) in
                try write(raw.bindMemory(to:UInt8.self).baseAddress!.advanced(by:32),raw.count-32,final:true)
            }
        }
        var header=Data("FDF1".utf8)
        for value in [UInt32(data.count),UInt32(sourceCRC),UInt32(packedCRC)] {
            withUnsafeBytes(of:value.littleEndian){header.append(contentsOf:$0)}
        }
        header.append(contentsOf:keyBytes)
        output.replaceSubrange(0..<32,with:header)
        return output
    }
    // Only these local resources are exposed. Never interpret a request as a file path.
    nonisolated static func load(_ url:URL,page:URL)throws->(Data,String) {
        #if LETTER_TEST_FIXTURES
        // Make fallback tests deterministic even if the operator has private fonts.
        if url.absoluteString=="letterfont://local/catalog" {return (Data(),"text/plain")}
        if ["simsun","calibri"].contains(url.lastPathComponent) {throw URLError(.fileDoesNotExist)}
        #endif
        let personal=FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/com.xxtx.letter-assistant/Fonts.noindex")
        let resources="/Applications/Microsoft Word.app/Contents/Resources/DFonts/"
        if url.absoluteString == "letterfont://local/catalog" {
            let list=(try? FileManager.default.contentsOfDirectory(atPath:personal.path)) ?? []
            let ids=list.filter { $0.utf8.count==64 && $0.allSatisfy(\.isHexDigit) }.prefix(100)
            return (Data(ids.joined(separator:"\n").utf8),"text/plain")
        }
        let key=url.lastPathComponent
        if key.hasPrefix("word-"),url.absoluteString=="letterfont://local/"+key {
            let parts=key.split(separator:"-",omittingEmptySubsequences:false)
            guard parts.count==3,parts[1].utf8.count==32,parts[1].allSatisfy(\.isHexDigit) else {throw URLError(.badURL)}
            let name=String(parts[2]),tag=String(parts[1])
            let approved=["LetterFang":"1E66E4F02C5743A5BFEC6071388A3391","Song":"AC0D6E3042BC4016BCBA39401825992E"]
            let bundled=approved[name]==tag
            guard bundled || name.utf8.count==64 && name.allSatisfy(\.isHexDigit),
                  let source=URL(string:"letterfont://local/"+name) else {throw URLError(.badURL)}
            if bundled,let cached=faces.values.object(forKey:key as NSString) {return (cached as Data,"application/octet-stream")}
            let result=try wordFace(load(source,page:page).0,key:tag)
            if bundled {faces.values.setObject(result as NSData,forKey:key as NSString,cost:result.count)}
            return (result,"application/octet-stream")
        }
        if key.utf8.count==64 && key.allSatisfy(\.isHexDigit) && url.absoluteString=="letterfont://local/"+key {
            let file=personal.appendingPathComponent(key)
            guard personal.standardizedFileURL.path==personal.resolvingSymlinksInPath().path,
                  let data=try? MacRelease.data(file, maximum: 20_000_000),
                  SHA256.hash(data:data).map({String(format:"%02x",$0)}).joined()==key else {
                throw URLError(.cannotDecodeContentData)
            }
            return (data,"application/octet-stream")
        }
        let paths:[String],limit:Int
        switch url.absoluteString {
        case "letterfont://local/LetterFang", "letterfont://local/Song":
            let face = url.path == "/LetterFang" ? "LetterFang" : "Song"
            paths=[page.deletingLastPathComponent().appendingPathComponent(face+".ttf").path]
            limit=50000000
        case "letterfont://local/simsun":
            paths=[resources+"Simsun.ttc",NSHomeDirectory()+"/Library/Fonts/simsun.ttc","/Library/Fonts/simsun.ttc"]
            limit=50000000
        case "letterfont://local/calibri":
            paths=[resources+"Calibri.ttf"]
            limit=5000000
        default: throw URLError(.unsupportedURL)
        }
        for path in paths {
            let file=URL(fileURLWithPath:path)
            guard let size=try? file.resourceValues(forKeys:[.fileSizeKey]).fileSize, size<limit,
                  let data=try? Data(contentsOf:file,options:.mappedIfSafe),data.count<limit else {continue}
            return (data,"application/octet-stream")
        }
        throw URLError(.fileDoesNotExist)
    }
}


// Local OCR is deliberately separate from the WebKit/document bridge. It
// reads only the image the user opened, never stores or logs recognized text,
// and cannot write a document. Copy is an explicit, later user action.
enum NativeOCRLanguage:Int,Sendable {
    case simplified, traditional, english
    static let titles=["简体中文 / 英文","繁体中文 / 英文","仅英文"]

    func selection(from available:[String]) throws -> (codes:[String], fallback:Bool, description:String) {
        let english=available.first(where:{$0=="en-US"}) ?? available.first(where:{$0.lowercased().hasPrefix("en-")})
        if self != .english {
            let chinese=self == .simplified ? "zh-Hans" : "zh-Hant"
            if available.contains(chinese) {
                let codes=[chinese]+(english.map {[$0]} ?? [])
                return (codes,false,english == nil ? (self == .simplified ? "简体中文":"繁体中文"):Self.titles[rawValue])
            }
        }
        guard let english else {throw NativeOCRError.language}
        return ([english],self != .english,self == .english ? "英文":"当前系统不支持所选中文模型，已仅使用英文识别")
    }
}

enum NativeOCRError:Error, Equatable {
    case unreadable, tooLarge, image, dimensions, language, recognition, tooMuchText, cancelled

    var explanation:String {
        switch self {
        case .unreadable: return "无法读取所选的本机普通文件。请重新选择已下载的图片。"
        case .tooLarge: return "图片文件超过 20 MB 或为空，请压缩后重试。"
        case .image: return "仅支持单张 JPEG、PNG、TIFF、HEIC/HEIF 图片；图片损坏或格式不支持。"
        case .dimensions: return "图片尺寸超过安全上限（6000 万像素），请缩小后重试。"
        case .language: return "此系统未提供所选语种的可用 OCR 模型。"
        case .recognition: return "本机文字识别未能完成，请确认图片清晰并重试。"
        case .tooMuchText: return "识别结果超过 60,000 字节，请将图片分段后再识别。"
        case .cancelled: return "识别已取消。"
        }
    }
}

struct NativeOCRResult:@unchecked Sendable {
    let image:CGImage
    let text:String
    let languageDescription:String
    let languageFallback:Bool
}

final class NativeOCRWork:@unchecked Sendable {
    static let maxFileBytes=20_000_000
    static let maxPixels=60_000_000
    static let maxDimension=16_000
    static let maxPreviewDimension=4_200
    static let maxTextBytes=60_000
    private let lock=NSLock()
    private var cancelled=false
    private var request:VNRecognizeTextRequest?

    static func allowedDimensions(_ width:Int,_ height:Int)->Bool {
        width>0 && height>0 && width<=maxDimension && height<=maxDimension && width<=maxPixels/height
    }

    private func checkCancelled() throws {
        lock.lock()
        let stopped=cancelled
        lock.unlock()
        if stopped || Task.isCancelled {throw NativeOCRError.cancelled}
    }

    func cancel() {
        lock.lock()
        cancelled=true
        let active=request
        lock.unlock()
        active?.cancel()
    }

    private func register(_ next:VNRecognizeTextRequest) throws {
        lock.lock()
        defer {lock.unlock()}
        guard !cancelled,!Task.isCancelled else {throw NativeOCRError.cancelled}
        request=next
    }

    private func clearRequest() {
        lock.lock()
        request=nil
        lock.unlock()
    }

    private func readFile(_ url:URL)throws->Data {
        try checkCancelled()
        guard url.isFileURL else {throw NativeOCRError.unreadable}
        let scoped=url.startAccessingSecurityScopedResource()
        defer {if scoped {url.stopAccessingSecurityScopedResource()}}
        // Open the selected path once, reject links and special files, and
        // enforce the byte bound again while reading (including growing files).
        let descriptor=url.withUnsafeFileSystemRepresentation { path -> Int32 in
            guard let path else {return -1}
            return Darwin.open(path,O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
        }
        guard descriptor>=0 else {throw NativeOCRError.unreadable}
        let handle=FileHandle(fileDescriptor:descriptor,closeOnDealloc:true)
        defer {try? handle.close()}
        var metadata=stat()
        guard fstat(descriptor,&metadata)==0,
              (metadata.st_mode & mode_t(S_IFMT))==mode_t(S_IFREG) else {throw NativeOCRError.unreadable}
        guard metadata.st_size>0,metadata.st_size<=Int64(Self.maxFileBytes) else {throw NativeOCRError.tooLarge}
        var data=Data()
        do {
            while true {
                try checkCancelled()
                let allowance=Self.maxFileBytes+1-data.count
                guard allowance>0 else {throw NativeOCRError.tooLarge}
                guard let bytes=try handle.read(upToCount:min(262_144,allowance)),!bytes.isEmpty else {break}
                data.append(bytes)
                guard data.count<=Self.maxFileBytes else {throw NativeOCRError.tooLarge}
            }
        } catch let error as NativeOCRError {throw error}
        catch {throw NativeOCRError.unreadable}
        guard !data.isEmpty else {throw NativeOCRError.tooLarge}
        return data
    }

    private func decode(_ url:URL)throws->CGImage {
        let raw=try readFile(url)
        try checkCancelled()
        let sourceOptions=[kCGImageSourceShouldCache:false] as CFDictionary
        guard let source=CGImageSourceCreateWithData(raw as CFData,sourceOptions),
              let type=CGImageSourceGetType(source),
              ["public.jpeg","public.png","public.tiff","public.heic","public.heif"].contains(type as String),
              CGImageSourceGetCount(source)==1,
              let properties=CGImageSourceCopyPropertiesAtIndex(source,0,sourceOptions) as? [CFString:Any],
              let width=(properties[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue,
              let height=(properties[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue else {throw NativeOCRError.image}
        guard Self.allowedDimensions(width,height) else {throw NativeOCRError.dimensions}
        let options=[kCGImageSourceCreateThumbnailFromImageAlways:true,
                     kCGImageSourceCreateThumbnailWithTransform:true,
                     kCGImageSourceShouldCacheImmediately:true,
                     kCGImageSourceThumbnailMaxPixelSize:Self.maxPreviewDimension] as CFDictionary
        guard let image=CGImageSourceCreateThumbnailAtIndex(source,0,options),
              image.width<=Self.maxPreviewDimension,image.height<=Self.maxPreviewDimension else {throw NativeOCRError.image}
        try checkCancelled()
        return image
    }

    func run(_ url:URL,language:NativeOCRLanguage)throws->NativeOCRResult {
        try autoreleasepool {
            let image=try decode(url)
            let vision=VNRecognizeTextRequest()
            vision.recognitionLevel = .accurate
            // Avoid language correction rewriting literal codes and amounts.
            vision.usesLanguageCorrection=false
            let available:[String]
            do {
                if #available(macOS 12.0, *) {
                    available=try vision.supportedRecognitionLanguages()
                } else {
                    available=try VNRecognizeTextRequest.supportedRecognitionLanguages(for:.accurate,revision:vision.revision)
                }
            } catch {throw NativeOCRError.language}
            let selection=try language.selection(from:available)
            vision.recognitionLanguages=selection.codes
            try register(vision)
            defer {clearRequest()}
            do {
                try checkCancelled()
                try VNImageRequestHandler(cgImage:image,orientation:.up,options:[:]).perform([vision])
            } catch {
                try checkCancelled()
                throw NativeOCRError.recognition
            }
            try checkCancelled()
            // Preserve Vision's recognized lines. This is plain text, not a
            // reconstruction of the scanned document's columns or tables.
            var lines=[String]()
            var bytes=0
            for observation in vision.results ?? [] {
                try checkCancelled()
                guard let line=observation.topCandidates(1).first?.string,!line.isEmpty else {continue}
                bytes+=line.utf8.count+1
                guard bytes<=Self.maxTextBytes else {throw NativeOCRError.tooMuchText}
                lines.append(line)
            }
            try checkCancelled()
            return NativeOCRResult(image:image,text:lines.joined(separator:"\n"),
                                   languageDescription:selection.description,languageFallback:selection.fallback)
        }
    }
}

@MainActor
final class NativeOCRPanel:NSObject {
    var diagnostic: ((StaticString)->Void)?
    private var panel:NSPanel?
    private weak var parent:NSWindow?
    private var current:NativeOCRWork?
    private var task:Task<Result<NativeOCRResult,NativeOCRError>,Never>?
    private var imageView:NSImageView?
    private var output:NSTextView?
    private var status:NSTextField?
    private var copyButton:NSButton?
    private var closeButton:NSButton?

    func open(in window:NSWindow) {
        guard panel==nil,window.attachedSheet==nil else {return}
        guard task==nil else {
            diagnostic?("start");diagnostic?("busy")
            let notice=NSAlert()
            notice.messageText="上次识别正在取消"
            notice.informativeText="请稍候再选择图片，避免多份识别任务同时占用本机资源。"
            notice.addButton(withTitle:"确定")
            notice.beginSheetModal(for:window,completionHandler:nil)
            return
        }
        let picker=NSOpenPanel()
        picker.title="选择需要本机识别的图片"
        picker.message="请选择单页扫描件或清晰照片（最大 20 MB），不会上传或自动写入文稿。"
        picker.prompt="识别"
        picker.canChooseDirectories=false
        picker.canChooseFiles=true
        picker.allowsMultipleSelection=false
        picker.allowedContentTypes=[.jpeg,.png,.tiff,.heic,.heif]
        let language=NSPopUpButton(frame:NSRect(x:0,y:0,width:230,height:28),pullsDown:false)
        language.addItems(withTitles:NativeOCRLanguage.titles)
        let accessory=NSStackView(views:[NSTextField(labelWithString:"识别语种："),language])
        accessory.orientation = .horizontal
        accessory.alignment = .centerY
        accessory.frame=NSRect(x:0,y:0,width:350,height:36)
        picker.accessoryView=accessory
        guard picker.runModal() == .OK,let url=picker.url else {diagnostic?("picker");return}
        let selected=NativeOCRLanguage(rawValue:language.indexOfSelectedItem) ?? .simplified
        present(url,language:selected,in:window)
    }

    private func present(_ url:URL,language:NativeOCRLanguage,in window:NSWindow) {
        guard panel==nil,task==nil,window.attachedSheet==nil else {return}
        let screen=window.screen?.visibleFrame.size ?? NSSize(width:1100,height:740)
        let size=NSSize(width:max(540,min(760,screen.width-60)),height:max(380,min(600,screen.height-120)))
        let sheet=NSPanel(contentRect:NSRect(origin:.zero,size:size),styleMask:[.titled],backing:.buffered,defer:false)
        sheet.title="本机图片文字识别"
        sheet.isReleasedWhenClosed=false
        let content=NSView(frame:NSRect(origin:.zero,size:size))
        sheet.contentView=content
        let note=NSTextField(wrappingLabelWithString:"请核对原图与识别文字，特别是姓名、日期、数字和标点。此结果仅为纯文本，不会自动修改当前文稿，也不会还原原稿的标题样式、表格或页面布局。")
        note.font = .systemFont(ofSize:12)
        note.textColor = .secondaryLabelColor
        let left=NSImageView()
        left.imageScaling = .scaleProportionallyUpOrDown
        left.imageFrameStyle = .grayBezel
        let right=NSTextView(frame:.zero)
        right.isEditable=false
        right.isSelectable=true
        right.isRichText=false
        right.font = .systemFont(ofSize:15)
        right.isVerticallyResizable=true
        right.isHorizontallyResizable=false
        right.minSize=NSSize(width:0,height:0)
        right.maxSize=NSSize(width:CGFloat.greatestFiniteMagnitude,height:CGFloat.greatestFiniteMagnitude)
        right.autoresizingMask=[.width]
        right.textContainer?.containerSize=NSSize(width:0,height:CGFloat.greatestFiniteMagnitude)
        right.textContainer?.widthTracksTextView=true
        right.textContainerInset=NSSize(width:8,height:8)
        let scroll=NSScrollView()
        scroll.borderType = .bezelBorder
        scroll.hasVerticalScroller=true
        scroll.documentView=right
        let state=NSTextField(wrappingLabelWithString:"本机正在识别，请稍候……")
        state.font = .systemFont(ofSize:12)
        let copy=NSButton(title:"复制识别文字",target:self,action:#selector(copyText(_:)))
        copy.bezelStyle = .rounded
        copy.isEnabled=false
        let close=NSButton(title:"取消",target:self,action:#selector(closeSheet(_:)))
        close.bezelStyle = .rounded
        close.keyEquivalent="\u{1b}"
        let views:[NSView]=[note,left,scroll,state,copy,close]
        for view in views {
            view.translatesAutoresizingMaskIntoConstraints=false
            content.addSubview(view)
        }
        NSLayoutConstraint.activate([
            note.topAnchor.constraint(equalTo:content.topAnchor,constant:16),
            note.leadingAnchor.constraint(equalTo:content.leadingAnchor,constant:16),
            note.trailingAnchor.constraint(equalTo:content.trailingAnchor,constant:-16),
            left.topAnchor.constraint(equalTo:note.bottomAnchor,constant:12),
            left.leadingAnchor.constraint(equalTo:note.leadingAnchor),
            left.trailingAnchor.constraint(equalTo:scroll.leadingAnchor,constant:-12),
            left.widthAnchor.constraint(equalTo:scroll.widthAnchor,multiplier:0.85),
            left.bottomAnchor.constraint(equalTo:state.topAnchor,constant:-12),
            scroll.topAnchor.constraint(equalTo:left.topAnchor),
            scroll.bottomAnchor.constraint(equalTo:left.bottomAnchor),
            scroll.trailingAnchor.constraint(equalTo:note.trailingAnchor),
            state.leadingAnchor.constraint(equalTo:note.leadingAnchor),
            state.trailingAnchor.constraint(equalTo:note.trailingAnchor),
            state.bottomAnchor.constraint(equalTo:copy.topAnchor,constant:-12),
            copy.trailingAnchor.constraint(equalTo:note.trailingAnchor),
            copy.bottomAnchor.constraint(equalTo:content.bottomAnchor,constant:-16),
            close.trailingAnchor.constraint(equalTo:copy.leadingAnchor,constant:-12),
            close.centerYAnchor.constraint(equalTo:copy.centerYAnchor)
        ])
        panel=sheet
        parent=window
        imageView=left
        output=right
        status=state
        copyButton=copy
        closeButton=close
        let work=NativeOCRWork()
        current=work
        diagnostic?("start")
        window.beginSheet(sheet) { [weak self] _ in
            // Also cancel if the parent dismisses the sheet externally.
            if self?.panel===sheet {self?.reset()}
        }
        let running=Task.detached(priority:.userInitiated) { ()->Result<NativeOCRResult,NativeOCRError> in
            do {return .success(try work.run(url,language:language))}
            catch let error as NativeOCRError {return .failure(error)}
            catch {return .failure(.recognition)}
        }
        task=running
        Task { [weak self] in
            let result=await running.value
            guard let self,self.current===work else {return}
            self.task=nil
            self.current=nil
            guard self.panel != nil else {return}
            self.closeButton?.title="关闭"
            switch result {
            case .success(let value):
                self.imageView?.image=NSImage(cgImage:value.image,size:.zero)
                self.output?.string=value.text
                self.copyButton?.isEnabled = !value.text.isEmpty
                let summary=value.text.isEmpty ? "未识别到文字，请换用更清晰的图片。" : "识别完成，请核对后选择复制。"
                self.status?.stringValue=summary+" "+value.languageDescription
                self.diagnostic?(value.text.isEmpty ? "empty":"ok")
            case .failure(let error):
                switch error {
                case .cancelled: self.diagnostic?("cancel")
                case .unreadable: self.diagnostic?("read")
                case .tooLarge,.dimensions,.tooMuchText: self.diagnostic?("limit")
                case .image: self.diagnostic?("decode")
                case .language: self.diagnostic?("unavailable")
                case .recognition: self.diagnostic?("recognize")
                }
                self.status?.stringValue=error.explanation
            }
        }
    }

    private func copyResult(to board:NSPasteboard)->Bool {
        guard copyButton?.isEnabled==true,let text=output?.string,!text.isEmpty else {return false}
        board.clearContents()
        guard board.setString(text,forType:.string) else {return false}
        status?.stringValue="已复制。请自行粘贴到需要的位置。剪贴板内容由系统管理。"
        return true
    }
    @objc private func copyText(_ sender:Any?) {_=copyResult(to:.general)}
    @objc private func closeSheet(_ sender:Any?) {
        let sheet=panel
        let owner=parent
        reset()
        if let sheet {
            if let owner,owner.attachedSheet===sheet {owner.endSheet(sheet)}
            sheet.orderOut(nil)
        }
    }
    private func reset() {
        if task != nil,panel != nil {diagnostic?("cancel")}
        current?.cancel()
        task?.cancel()
        // Keep a cancelled worker registered until Vision actually returns.
        // Reopening does not accumulate several still-running OCR requests.
        if task==nil {current=nil}
        imageView?.image=nil
        output?.string=""
        imageView=nil
        output=nil
        status=nil
        copyButton=nil
        closeButton=nil
        panel=nil
        parent=nil
    }
#if LETTER_TEST_FIXTURES
    // The same sheet path used by the picker, with a generated fixture URL.
    func fixtureShow(_ url:URL,language:NativeOCRLanguage,in window:NSWindow) {present(url,language:language,in:window)}
    var fixtureResult:String? {output?.string}
    var fixtureDone:Bool {panel != nil && task==nil}
    var fixtureIdle:Bool {panel==nil && task==nil}
    var fixtureCopyEnabled:Bool {copyButton?.isEnabled==true}
    var fixtureStatus:String? {status?.stringValue}
    func fixtureCopy(to board:NSPasteboard)->Bool {copyResult(to:board)}
    func fixtureClose() {closeSheet(nil)}
#endif
}
