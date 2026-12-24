import Cocoa
import ImageIO

@main @MainActor struct ThumbnailChecks {
    static func main(){
        let app=NSApplication.shared;app.setActivationPolicy(.accessory)
        Task{@MainActor in
            do{try await verify();print("Native Quick Look thumbnail attachment gallery, actual generator and cleanup passed");exit(0)}
            catch{print("Thumbnail fixture failed:",error);exit(1)}
        }
        DispatchQueue.main.asyncAfter(deadline:.now()+70){print("Thumbnail fixture timeout");exit(2)}
        app.run()
    }
    static func verify()async throws{
        let fm=FileManager.default
        let folder=fm.temporaryDirectory.appendingPathComponent("letter-thumb-test-"+UUID().uuidString,isDirectory:true)
        try fm.createDirectory(at:folder,withIntermediateDirectories:false)
        defer {try? fm.removeItem(at:folder)}
        func write(_ name:String,_ png:Bool)throws->URL{
            let canvas=CGContext(data:nil,width:400,height:240,bitsPerComponent:8,bytesPerRow:0,
                space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue)!
            // Distinct colors let the fixture prove picture content rather
            // than merely a non-nil icon or the same cached image twice.
            canvas.setFillColor(red:png ? 0.8:0.2,green:0.4,blue:png ? 0.2:0.8,alpha:1);canvas.fill(CGRect(x:0,y:0,width:400,height:240))
            let bytes=NSMutableData()
            let writer=CGImageDestinationCreateWithData(bytes,(png ? "public.png":"public.jpeg") as CFString,1,nil)!
            CGImageDestinationAddImage(writer,canvas.makeImage()!,nil)
            precondition(CGImageDestinationFinalize(writer))
            let url=folder.appendingPathComponent(name);try (bytes as Data).write(to:url)
            return url
        }
        func matchesColor(_ image:CGImage,orange:Bool)->Bool{
            guard let center=image.cropping(to:CGRect(x:CGFloat(image.width/2),y:CGFloat(image.height/2),width:1,height:1)),
                  let color=NSBitmapImageRep(cgImage:center).colorAt(x:0,y:0)?.usingColorSpace(.deviceRGB) else{return false}
            return orange ? color.redComponent>color.blueComponent+0.15:color.blueComponent>color.redComponent+0.15
        }
        func matchesImage(_ image:NSImage?,orange:Bool)->Bool{
            guard let raster=image?.cgImage(forProposedRect:nil,context:nil,hints:nil) else{return false}
            return matchesColor(raster,orange:orange)
        }
        let png=try write("附件一.png",true),jpg=try write("附件二.jpg",false)
        let original=try Data(contentsOf:png),originalJPEG=try Data(contentsOf:jpg)
        let invalid=folder.appendingPathComponent("无效.jpg");try Data([1,2,3]).write(to:invalid)
        let link=folder.appendingPathComponent("跳转.png");try fm.createSymbolicLink(at:link,withDestinationURL:png)
        let oversize=folder.appendingPathComponent("超限.png");try Data([1]).write(to:oversize)
        let handle=try FileHandle(forWritingTo:oversize);try handle.truncate(atOffset:UInt64(LocalThumbnailInput.maximumBytes+1));try handle.close()
        let renderer=PhotoRenderer(allowGPU:false)
        let prepared=try await LocalThumbnailInput.prepare(png,renderer:renderer)
        precondition(prepared.url != png)
        let privateMode=(try fm.attributesOfItem(atPath:prepared.directory.path)[.posixPermissions] as! NSNumber).intValue
        let fileMode=(try fm.attributesOfItem(atPath:prepared.url.path)[.posixPermissions] as! NSNumber).intValue
        precondition(privateMode & 0o777==0o700 && fileMode & 0o777==0o400)
        let directPNG=LocalThumbnailInput.rasterThumbnail(prepared,scale:2)
        precondition(directPNG.map{matchesColor($0,orange:true)}==true,"Fallback must produce actual PNG image pixels")
        prepared.remove();precondition(!fm.fileExists(atPath:prepared.directory.path))
        let preparedJPEG=try await LocalThumbnailInput.prepare(jpg,renderer:renderer)
        let directJPEG=LocalThumbnailInput.rasterThumbnail(preparedJPEG,scale:2)
        precondition(directJPEG.map{matchesColor($0,orange:false)}==true,"Fallback must produce actual JPEG image pixels")
        preparedJPEG.remove();precondition(!fm.fileExists(atPath:preparedJPEG.directory.path))
        for input in [link,oversize,invalid,folder,URL(string:"https://example.invalid/test.png")!] {
            do{let bad=try await LocalThumbnailInput.prepare(input,renderer:renderer);bad.remove();fatalError("invalid selection accepted")}
            catch{/* expected */}
        }
        let owner=NSWindow(contentRect:NSRect(x:0,y:0,width:800,height:620),styleMask:[.titled,.closable],backing:.buffered,defer:false)
        owner.isReleasedWhenClosed=false;owner.orderFront(nil)
        var selection:[URL]=[]
        let gallery=NativeThumbnails(select:{_,done in done(selection)})
        let menu=NSMenu()
        let command=gallery.add(to:menu,owner:owner)
        precondition(command.title=="浏览本机图片缩略图…" && NSApp.sendAction(command.action!,to:command.target,from:command))
        precondition(!gallery.isPresenting)
        selection=[png,jpg,invalid]
        precondition(NSApp.sendAction(command.action!,to:command.target,from:command))
        var staged=Set<URL>()
        for _ in 0..<500 where gallery.successes+gallery.failures<3 {
            if let url=gallery.preparedURL{staged.insert(url)}
            try await Task.sleep(nanoseconds:100_000_000)
        }
        let outcome="Quick Look actual fixture: gallery=\(gallery.isPresenting) owner=\(owner.isVisible) generated=\(gallery.successes) failed=\(gallery.failures) displayed=\(gallery.displayedImages) outcomes=\(gallery.fixtureOutcomes)\n"
        FileHandle.standardError.write(Data(outcome.utf8))
        precondition(gallery.isPresenting && owner.isVisible,"Native gallery or editor owner is not visible")
        precondition(gallery.successes==2 && gallery.failures==1 && gallery.displayedImages==2,"Both valid files must produce actual native content thumbnails, invalid file must fail")
        let outputs=gallery.fixtureOutcomes
        precondition(outputs.count==3 && outputs[0].hasPrefix("QuickLook type=") &&
                     (outputs[1].hasPrefix("QuickLook type=") || outputs[1].hasPrefix("ImageIO pixels=")) &&
                     outputs[2].hasPrefix("prepare error="),"Require genuine Quick Look PNG, genuine JPEG content (Quick Look or explicit ImageIO fallback), and invalid-source rejection")
        let images=gallery.fixtureImages
        precondition(images.count==3 && matchesImage(images[0],orange:true) && matchesImage(images[1],orange:false) &&
                     images[2]==nil,"Two distinct source image pixel colors must match; no icons or fabricated thumbnails")
        for url in staged{precondition(!fm.fileExists(atPath:url.path))}
        gallery.dismiss();precondition(!gallery.isPresenting && gallery.displayedImages==0 && gallery.preparedURL==nil)
        // Cancellation never opens a stale gallery or changes the source.
        selection=[png,jpg];precondition(NSApp.sendAction(command.action!,to:command.target,from:command))
        gallery.stop();try await Task.sleep(nanoseconds:500_000_000)
        precondition(!gallery.isPresenting && gallery.preparedURL==nil && gallery.displayedImages==0)
        let after=try Data(contentsOf:png),afterJPEG=try Data(contentsOf:jpg)
        precondition(after==original && afterJPEG==originalJPEG)
        owner.close()
    }
}
