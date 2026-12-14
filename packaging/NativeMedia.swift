import Cocoa
import WebKit
import CryptoKit
import Compression
import zlib
import ImageIO
import CoreImage
import Metal

// ImageIO limits decode size first, including EXIF orientation. The GPU is
// optional and only used for the preview. Never modify the source photograph.
actor PhotoRenderer {
    private let allowGPU:Bool
    private lazy var context:CIContext? = {
        guard allowGPU,let device=MTLCreateSystemDefaultDevice() else {return nil}
        return CIContext(mtlDevice:device,options:[.cacheIntermediates:false])
    }()
    init(allowGPU:Bool=true){ self.allowGPU=allowGPU }
    func thumbnail(_ encoded:String,png:Bool,compact:Bool=false) -> (String,String)? {
        autoreleasepool {
            guard encoded.utf8.count<=28_000_000,let raw=Data(base64Encoded:encoded),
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
            if max(w,h)>side*2,let ci=context,let bounded=scaled(side*2) {
                let factor=CGFloat(side)/CGFloat(max(bounded.width,bounded.height))
                let image=CIImage(cgImage:bounded).applyingFilter("CILanczosScaleTransform",
                    parameters:[kCIInputScaleKey:factor,kCIInputAspectRatioKey:1])
                result=ci.createCGImage(image,from:image.extent.integral)
                if result != nil {path="Metal"}
            }
            let output=NSMutableData()
            guard let rendered=result ?? scaled(side),
                  let dst=CGImageDestinationCreateWithData(output,type as CFString,1,nil) else {return nil}
            CGImageDestinationAddImage(dst,rendered,[kCGImageDestinationLossyCompressionQuality:0.84] as CFDictionary)
            guard CGImageDestinationFinalize(dst) else {return nil}
            return ((output as Data).base64EncodedString(),path)
        }
    }
}

// Only retain work until its last decoder call finishes. Never put private
// photos in the persistent font cache. Each decoder owns its own lazy context.
actor PhotoQueue {
    typealias Job=Task<(String,String)?,Never>
    private var slots:[(input:String,png:Bool,paired:Bool,job:Job)?]=[nil,nil]
    private let first=PhotoRenderer()
    private lazy var second=PhotoRenderer()
    private let hardware=ProcessInfo.processInfo
    static func supportsPairs(cores:Int,memory:UInt64)->Bool {
        cores>=4 && memory>=16*1024*1024*1024
    }
    func request(_ input:String,png:Bool,compact:Bool)->Job? {
        guard input.utf8.count<=28_000_000 else {return nil}
        for case let item? in slots where item.png==png && item.input==input {return item.job}
        guard let index=slots.firstIndex(where:{$0==nil}) else {return nil}
        let paired=compact && !png && input.utf8.count<=5_592_408 &&
            Self.supportsPairs(cores:hardware.activeProcessorCount,memory:hardware.physicalMemory) &&
            hardware.thermalState == .nominal
        let previous=slots[1-index]
        let wait=paired && previous?.paired==true ? nil : previous?.job
        let decoder=paired && index==1 ? second:first
        let job=Job {
            defer {slots[index]=nil}
            if let wait {_=await wait.value}
            return await decoder.thumbnail(input,png:png,compact:paired)
        }
        slots[index]=(input,png,paired,job)
        return job
    }
}

@MainActor
final class NativeMedia:NSObject,WKURLSchemeHandler,WKScriptMessageHandlerWithReply {
    let page:URL
    private var active=[ObjectIdentifier:Task<Void,Never>]()
    private let renderer=PhotoQueue()
    init(_ page:URL){ self.page=page }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,
                               replyHandler:@escaping @MainActor @Sendable (Any?,String?)->Void) {
        guard message.frameInfo.isMainFrame,message.webView?.url?.resolvingSymlinksInPath()==page.resolvingSymlinksInPath(),
              let args=message.body as? [String:Any],let raw=args["content"] as? String,let png=args["png"] as? Bool else {
            replyHandler(nil,"Invalid thumbnail");return
        }
        let compact=args["compact"] as? Bool ?? false
        Task {
            if let job=await renderer.request(raw,png:png,compact:compact),
               let (preview,backend)=await job.value {
                replyHandler(["content":preview,"backend":backend],nil)
            } else {replyHandler(nil,"No thumbnail")}
        }
    }
    func webView(_ webView:WKWebView,start task:WKURLSchemeTask) {
        guard let url=task.request.url else {task.didFailWithError(URLError(.badURL));return}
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
