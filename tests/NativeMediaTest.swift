import Foundation
import CryptoKit
import ImageIO
import CoreGraphics
import AppKit
import WebKit
// Submit twice in one actor turn. The decoder cannot retire either request
// during this check, even on a hosted runner with a single available core.
private extension PhotoQueue {
    func duplicate(_ input:String)->Job {
        let original=request(input,png:false,compact:true)!
        let repeated=request(input,png:false,compact:true)!
        precondition(original==repeated)
        return original
    }
}

@main @MainActor struct MediaChecks {
    static func main() {
        let app=NSApplication.shared
        app.setActivationPolicy(.prohibited)
        let probe=ThumbnailPage()
        Task {
            do {try await checkRenderer();try probe.start()}
            catch {print(error);exit(4)}
        }
        DispatchQueue.main.asyncAfter(deadline:.now()+60){print("Thumbnail bridge timeout");exit(3)}
        withExtendedLifetime(probe){app.run()}
    }
    static func checkRenderer() async throws {
        let root=FileManager.default.temporaryDirectory.resolvingSymlinksInPath().appendingPathComponent(UUID().uuidString)
        let library=root.appendingPathComponent("Fonts.noindex")
        try FileManager.default.createDirectory(at:library,withIntermediateDirectories:true)
        defer {try? FileManager.default.removeItem(at:root)}
        let page=root.appendingPathComponent("LetterAssistant.html")
        let fk="1E66E4F02C5743A5BFEC6071388A3391",sk="AC0D6E3042BC4016BCBA39401825992E"
        for route in ["LetterFang","Song","simsun","calibri","word-"+fk+"-LetterFang","word-"+sk+"-Song"] {
            do {
                _ = try NativeMedia.load(URL(string:"letterfont://local/"+route)!,page:page)
                preconditionFailure("Unexpected bundled font response")
            } catch let error as URLError {
                precondition(error.code == .unsupportedURL || error.code == .badURL)
            }
        }
        #if LETTER_TEST_FIXTURES
        let catalog=try NativeMedia.load(URL(string:"letterfont://local/catalog")!,page:page)
        precondition(catalog.0.isEmpty && catalog.1=="text/plain")
        #endif
        // Exercise concurrent DOCX compression using deterministic non-font bytes.
        // No system fonts or private faces are opened, stored or uploaded.
        let fang=Data((0..<262145).map{UInt8($0 % 251)})
        let song=Data((0..<131073).map{UInt8($0 % 239)})
        let first=try NativeMedia.wordFace(fang,key:fk)
        let second=try NativeMedia.wordFace(song,key:sk)
        #if LETTER_TEST_FIXTURES
        let sha=SHA256.hash(data:fang).map{String(format:"%02x",$0)}.joined()
        let file=library.appendingPathComponent(sha)
        try fang.write(to:file)
        let listed=try NativeMedia.load(URL(string:"letterfont://local/catalog")!,page:page).0
        let named=URL(string:"letterfont://local/word-"+fk+"-"+sha)!
        let result=try NativeMedia.load(named,page:page).0
        precondition(listed==Data(sha.utf8) && result==first)
        try song.write(to:file)
        do {
            _ = try NativeMedia.load(named,page:page)
            preconditionFailure("Changed private font returned from cache")
        } catch let error as URLError {
            precondition(error.code == .cannotDecodeContentData)
        }
        #endif
        let a=Task.detached(priority:.userInitiated){ try NativeMedia.wordFace(fang,key:fk) }
        let b=Task.detached(priority:.userInitiated){ try NativeMedia.wordFace(song,key:sk) }
        let results=try await (a.value,b.value)
        precondition(first==results.0 && second==results.1)
        if CommandLine.arguments.count==2 {
            let dir=URL(fileURLWithPath:CommandLine.arguments[1],isDirectory:true)
            try first.write(to:dir.appendingPathComponent("synthetic-a.deflate"))
            try second.write(to:dir.appendingPathComponent("synthetic-b.deflate"))
        }
        print("Synthetic DOCX payloads matched across serial and concurrent requests")
        let surface=CGContext(data:nil,width:3000,height:1000,bitsPerComponent:8,bytesPerRow:0,
            space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
        surface.setFillColor(red:0.32,green:0.76,blue:0.12,alpha:1)
        surface.fill(CGRect(x:0,y:0,width:3000,height:1000))
        let bytes=NSMutableData()
        let target=CGImageDestinationCreateWithData(bytes,"public.jpeg" as CFString,1,nil)!
        CGImageDestinationAddImage(target,surface.makeImage()!,nil)
        precondition(CGImageDestinationFinalize(target))
        let input=(bytes as Data).base64EncodedString()
        let gib:UInt64=1024*1024*1024
        precondition(!PhotoQueue.supportsPairs(cores:2,memory:32*gib))
        precondition(!PhotoQueue.supportsPairs(cores:8,memory:8*gib))
        precondition(PhotoQueue.supportsPairs(cores:8,memory:16*gib))
        let queue=PhotoQueue()
        let shared=await queue.duplicate(input)
        let preview=await shared.value
        precondition(preview != nil)
        let next=await queue.request(input,png:false,compact:true)
        precondition(next != nil && next != shared)
        _=await next?.value
        print("Duplicate JPEG requests shared one native decoder task, released after completion")
        for allowGPU in [false,true] {
            let renderer=PhotoRenderer(allowGPU:allowGPU)
            guard let (small,backend)=await renderer.thumbnail(input,png:false),
                  let raw=Data(base64Encoded:small),
                  let src=CGImageSourceCreateWithData(raw as CFData,nil),
                  let image=CGImageSourceCreateImageAtIndex(src,0,nil) else {fatalError("thumbnail")}
            precondition(allowGPU || backend=="ImageIO")
            precondition(image.width==1152 && image.height==384)
            let wrong=await renderer.thumbnail(input,png:true)
            precondition(wrong==nil)
            if !allowGPU {
                let binary=await renderer.thumbnail(bytes as Data,png:false)
                precondition(binary?.0==raw && binary?.1==backend)
                await renderer.trim()
                let png=NSMutableData()
                let dest=CGImageDestinationCreateWithData(png,"public.png" as CFString,1,nil)!
                CGImageDestinationAddImage(dest,surface.makeImage()!,nil)
                precondition(CGImageDestinationFinalize(dest))
                let smallPNG=await renderer.thumbnail(png as Data,png:true)
                precondition(smallPNG?.0.starts(with:[137,80,78,71])==true)
            }
            print("Optional Metal:",allowGPU,"Active path:",backend,image.width,image.height)
        }
    }
}

// Exercise the actual JS queue, WKURLSchemeHandler and native decoder in one
// ephemeral page. No local documents, saved drafts, fonts or photos are used.
@MainActor private final class ThumbnailPage:NSObject,WKNavigationDelegate {
    private var web:WKWebView!
    private var window:NSWindow!
    private var media:NativeMedia!
    private let folder=FileManager.default.temporaryDirectory.appendingPathComponent("thumbnail-"+UUID().uuidString)
    func start()throws {
        try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        let page=folder.appendingPathComponent("index.html")
        let preview=try String(contentsOfFile:"src/preview.js",encoding:.utf8)
        let zip=try String(contentsOfFile:"src/docx.js",encoding:.utf8)
        let photoJS=preview[preview.range(of:"const photoURLs=")!.lowerBound..<preview.range(of:"function previewBlock(")!.lowerBound]
        let from64=zip[zip.range(of:"function from64(")!.lowerBound..<zip.range(of:"// The table is decoded")!.lowerBound]
        let html="""
        <!doctype html><meta http-equiv="Content-Security-Policy"
        content="default-src 'none'; script-src 'unsafe-inline'; img-src blob: data:; connect-src letterfont:;">
        <div id="sheets"></div>
        <script>
        const blocks=[],$=id=>document.getElementById(id);
        \(from64)
        \(photoJS)
        </script>
        """
        try Data(html.utf8).write(to:page)
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        media=NativeMedia(page)
        config.setURLSchemeHandler(media,forURLScheme:"letterfont")
        config.userContentController.addScriptMessageHandler(media,contentWorld:.page,name:"photoThumbnail")
        web=WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate=self
        window=NSWindow(contentRect:NSRect(x:0,y:0,width:300,height:200),styleMask:[],backing:.buffered,defer:false)
        window.contentView=web
        precondition(PhotoUpload(size:PhotoUpload.maximum+1,png:false,compact:true,owner:web)==nil)
        let ticket=PhotoUpload(size:1,png:false,compact:true,owner:web)!
        var wrong=URLRequest(url:URL(string:PhotoUpload.prefix+ticket.id+"/0")!)
        wrong.httpMethod="POST";wrong.httpBody=Data([1])
        let other=WKWebView(frame:.zero,configuration:config)
        do {_=try ticket.append(wrong,from:other);fatalError("foreign view admitted")}catch{}
        wrong.url=URL(string:PhotoUpload.prefix+ticket.id+"/1")
        do {_=try ticket.append(wrong,from:web);fatalError("wrong sequence admitted")}catch{}
        precondition(ticket.index==0)
        web.loadFileURL(page,allowingReadAccessTo:page)
    }
    func webView(_ browser:WKWebView,didFinish navigation:WKNavigation!) {
        media.memoryPressure(true)
        browser.callAsyncJavaScript("""
            const reply=await webkit.messageHandlers.photoThumbnail.postMessage({op:'begin',size:1,png:false});
            return reply.paused===true&&!reply.id;
            """,arguments:[:],in:nil,in:.page){ result in
            guard (try? result.get() as? Bool)==true else {fatalError("memory pressure admission")}
            self.media.memoryPressure(false)
            self.transfer()
        }
    }
    private func transfer(){
        web.callAsyncJavaScript("""
            const check=(v,s)=>{if(!v)throw Error(s)};
            const canvas=document.createElement('canvas');canvas.width=3000;canvas.height=1000;
            const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(3000,1000);
            let seed=3;
            for(let i=0;i<pixels.data.length;i+=4){
              seed=(Math.imul(seed,1664525)+1013904223)>>>0;
              pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=seed>>>24;pixels.data[i+3]=255;
            }
            ctx.putImageData(pixels,0,0);
            const url=canvas.toDataURL('image/jpeg',.78),pic={url,w:3000,h:1000};
            const bridge=webkit.messageHandlers.photoThumbnail,transport=window.fetch.bind(window);
            let calls=0,received=0,sent=0,plain=0,oldBytes=0,last='',cancelled=0;
            const wire={postMessage:async payload=>{
              if(payload.content){plain++;oldBytes+=payload.content.length}
              if(payload.op==='cancel')cancelled++;
              const result=await bridge.postMessage(payload);
              if(result.content)oldBytes+=result.content.length;
              return result;
            }};
            window.fetch=async (path,opts)=>{
              check(path.startsWith('letterfont://local/thumbnail/')&&opts.method==='POST','wrong route');
              check(opts.body.byteLength<=384*1024&&opts.credentials==='omit','unbounded POST');
              last=path;sent+=opts.body.byteLength;calls++;
              const result=await transport(path,opts);
              received+=(await result.clone().arrayBuffer()).byteLength;
              return result;
            };
            const img=new Image();$('sheets').append(img);
            img.src=photoURL(pic);thumbnailJobs.get(url).bridge=wire;
            await thumbnails;
            const entry=photoURLs.get(pic);
            check(!plain&&calls>1&&sent===entry.source.size&&entry.small&&img.src===entry.small,'binary transfer');
            await img.decode();check(img.naturalWidth===1152,'resized thumbnail');
            printPhotos(true);await img.decode();
            check(img.src===entry.original&&img.naturalWidth===3000&&pic.url===url,'print original');
            printPhotos(false);releasePhotos();
            let replay=false;
            try{await transport(last,{method:'POST',body:new Uint8Array([1])});replay=true}catch(_){}
            check(!replay,'retired ticket');
            window.fetch=async()=>{throw Error('missing WebKit POST body')};
            img.src=photoURL(pic);thumbnailJobs.get(url).bridge=wire;
            await thumbnails;await img.decode();
            check(plain===1&&cancelled===1&&img.naturalWidth===1152&&sent+received<oldBytes,'legacy fallback');
            releasePhotos();
            check(!photoURLs.size&&!photoSources.size&&!thumbnailJobs.size,'retained photos');
            return JSON.stringify({calls,sent,received,oldBytes});
            """,arguments:[:],in:nil,in:.page){ result in
            try? FileManager.default.removeItem(at:self.folder)
            switch result {
            case .success(let metrics):print("WKWebView thumbnail payload bytes",metrics);exit(0)
            case .failure(let error):print(error,(error as NSError).userInfo);exit(4)
            }
        }
    }
}
