import Cocoa
import WebKit
import CryptoKit
import Compression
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
    func thumbnail(_ encoded:String,png:Bool) -> (String,String)? {
        autoreleasepool {
            guard encoded.utf8.count<=28_000_000,let raw=Data(base64Encoded:encoded),
                  let src=CGImageSourceCreateWithData(raw as CFData,[kCGImageSourceShouldCache:false] as CFDictionary),
                  let type=CGImageSourceGetType(src) as String?,type == (png ? "public.png" : "public.jpeg"),
                  let p=CGImageSourceCopyPropertiesAtIndex(src,0,nil) as? [CFString:Any],
                  let w=p[kCGImagePropertyPixelWidth] as? Int,let h=p[kCGImagePropertyPixelHeight] as? Int,
                  w>0,h>0,w<=60000,h<=60000,w*h<=120_000_000 else {return nil}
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

@MainActor
final class NativeMedia:NSObject,WKURLSchemeHandler,WKScriptMessageHandlerWithReply {
    let page:URL
    private var active=[ObjectIdentifier:Task<Void,Never>]()
    private let renderer=PhotoRenderer()
    init(_ page:URL){ self.page=page }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,
                               replyHandler:@escaping @MainActor @Sendable (Any?,String?)->Void) {
        guard message.frameInfo.isMainFrame,message.webView?.url?.resolvingSymlinksInPath()==page.resolvingSymlinksInPath(),
              let args=message.body as? [String:Any],let raw=args["content"] as? String,let png=args["png"] as? Bool else {
            replyHandler(nil,"Invalid thumbnail");return
        }
        Task {
            if let (preview,backend)=await renderer.thumbnail(raw,png:png) {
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
    // Desktop installers carry one copy of each approved face, already
    // encoded for Word. Preview requests reconstruct the original TTF on a
    // background task. A Word request skips the decode/encode round-trip.
    nonisolated static func bundledFace(_ name:String,page:URL,word:Bool)throws->Data {
        let digest:String
        switch name {
        case "LetterFang": digest="f65fc45e6ac03f1bb846f5b11ddb2c6b5c5d4f3ccbeefe9e60eef11c5b58d39e"
        case "Song": digest="bcbe047f44c0b3bce2a129e4f515072e1e91e563d3a84e3c6b208a1ac54beaef"
        default: throw URLError(.unsupportedURL)
        }
        let f=page.deletingLastPathComponent().appendingPathComponent(name+".deflate")
        let data=try MacRelease.data(f,maximum:20_000_000)
        guard data.count>32,data.starts(with:Data("FDF1".utf8)) else {throw URLError(.cannotDecodeContentData)}
        let n=(4...7).reduce(0) { $0 | (Int(data[$1]) << (8*($1-4))) }
        guard n>=32,n<=20_000_000 else {throw URLError(.cannotDecodeContentData)}
        if word {return data}
        var result=Data(count:n+1)
        let count=result.withUnsafeMutableBytes { (target:UnsafeMutableRawBufferPointer) in
            data.withUnsafeBytes { (source:UnsafeRawBufferPointer) in
                compression_decode_buffer(target.bindMemory(to:UInt8.self).baseAddress!,n+1,
                    source.bindMemory(to:UInt8.self).baseAddress!.advanced(by:32),source.count-32,nil,COMPRESSION_ZLIB)
            }
        }
        guard count==n else {throw URLError(.cannotDecodeContentData)}
        result.count=n
        for i in 0..<32 {result[i] ^= data[16+i%16]}
        let hash=SHA256.hash(data:result).map { String(format:"%02x",$0) }.joined()
        guard hash==digest else {throw URLError(.cannotDecodeContentData)}
        return result
    }
    // Only these local resources are exposed. Never interpret a request as a file path.
    nonisolated static func load(_ url:URL,page:URL)throws->(Data,String) {
        let personal=FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/com.xxtx.letter-assistant/Fonts.noindex")
        let resources="/Applications/Microsoft Word.app/Contents/Resources/DFonts/"
        if url.absoluteString == "letterfont://local/catalog" {
            let list=(try? FileManager.default.contentsOfDirectory(atPath:personal.path)) ?? []
            let ids=list.filter { $0.utf8.count==64 && $0.allSatisfy(\.isHexDigit) }.prefix(100)
            return (Data(ids.joined(separator:"\n").utf8),"text/plain")
        }
        let key=url.lastPathComponent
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
        case "letterfont://local/LetterFang", "letterfont://local/Song",
             "letterfont://local/word-LetterFang", "letterfont://local/word-Song":
            let word=key.hasPrefix("word-")
            return (try bundledFace(word ? String(key.dropFirst(5)) : key,page:page,word:word),
                    "application/octet-stream")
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
