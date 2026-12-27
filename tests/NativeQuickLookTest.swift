import AppKit
import ImageIO
import Foundation

// All fixtures are synthetic. Exercise the real native menu selector, actual
// QLPreviewView presentation, typed file handling and local cleanup; replace
// only the user's Open-panel response so a runner never reads another file.
@main @MainActor struct QuickLookChecks {
    static func main() {
        let app=NSApplication.shared
        app.setActivationPolicy(.accessory)
        Task { @MainActor in
            do {try await verify();print("Native Quick Look menu, item, file limits and cleanup passed");exit(0)}
            catch {print("Native Quick Look fixture failed:",error);exit(1)}
        }
        DispatchQueue.main.asyncAfter(deadline:.now()+45) {print("Quick Look fixture timeout");exit(2)}
        app.run()
    }
    static func rejected(_ path:URL) {
        do {let item=try LocalQuickLook.prepare(path);item.remove();fatalError("unsupported preview accepted")}
        catch { /* expected */ }
    }
    static func verify() async throws {
        let fm=FileManager.default
        let root=fm.temporaryDirectory.appendingPathComponent("letter-quicklook-test-"+UUID().uuidString,isDirectory:true)
        try fm.createDirectory(at:root,withIntermediateDirectories:false)
        defer {try? fm.removeItem(at:root)}
        func write(_ name:String,_ data:Data)throws->URL {
            let url=root.appendingPathComponent(name)
            try data.write(to:url)
            return url
        }
        let draft=try write("示例.草稿.json",Data("""
           {"version":1,"subject":"例行复查","to":"示范部门","org":"示例单位","date":"2026-01-02",
            "body":"复查现场。","blocks":[{"pics":[{"url":"data:image/png;base64,NEVER_PREVIEW"}]}],
            "privateFixture":"DO_NOT_PREVIEW"}
           """.utf8))
        let original=try Data(contentsOf:draft)
        let summary=try LocalQuickLook.prepare(draft)
        let summaryText=try String(contentsOf:summary.url,encoding:.utf8)
        precondition(summaryText.contains("例行复查") && summaryText.contains("复查现场") && summaryText.contains("材料组数：1"))
        precondition(!summaryText.contains("NEVER_PREVIEW") && !summaryText.contains("DO_NOT_PREVIEW"))
        precondition(summary.url.pathExtension=="txt" && summary.url != draft)
        let directoryMode=(try fm.attributesOfItem(atPath:summary.directory.path)[.posixPermissions] as! NSNumber).intValue
        let previewMode=(try fm.attributesOfItem(atPath:summary.url.path)[.posixPermissions] as! NSNumber).intValue
        precondition(directoryMode & 0o777==0o700 && previewMode & 0o777==0o400)
        summary.remove();precondition(!fm.fileExists(atPath:summary.directory.path))
        let project=try write("通知.草稿.json",Data(#"{"format":"project-document/v1","kind":"通知","title":"示例通知","body":"文本"}"#.utf8))
        let second=try LocalQuickLook.prepare(project)
        let secondText=try String(contentsOf:second.url,encoding:.utf8)
        precondition(secondText.contains("示例通知"))
        second.remove()
        rejected(try write("其他.草稿.json",Data(#"{"secret":"unrelated input"}"#.utf8)))
        rejected(try write("普通.json",original))
        rejected(try write("链接.html",Data("<iframe src='https://example.invalid'></iframe>".utf8)))
        rejected(try write("外链.docx",Data("ZIP placeholder".utf8)))
        rejected(try write("外链.pdf",Data("%PDF-1.7".utf8)))
        rejected(try write("乱码.txt",Data([0,255,17])))
        rejected(root)
        let link=root.appendingPathComponent("跳转.txt")
        try fm.createSymbolicLink(at:link,withDestinationURL:draft);rejected(link)
        let large=try write("超限.txt",Data([1]))
        let handle=try FileHandle(forWritingTo:large)
        try handle.truncate(atOffset:1024*1024+1);try handle.close();rejected(large)
        let text=try write("示例.txt",Data("普通文字".utf8))
        let bitmap=CGContext(data:nil,width:40,height:20,bitsPerComponent:8,bytesPerRow:0,
            space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
        bitmap.setFillColor(red:0.25,green:0.5,blue:0.75,alpha:1)
        bitmap.fill(CGRect(x:0,y:0,width:40,height:20))
        let encoded=NSMutableData()
        let encoder=CGImageDestinationCreateWithData(encoded,"public.png" as CFString,1,nil)!
        CGImageDestinationAddImage(encoder,bitmap.makeImage()!,nil)
        precondition(CGImageDestinationFinalize(encoder))
        let png=try write("示例.png",encoded as Data)
        let picture=try LocalQuickLook.prepare(png)
        let rendered=CGImageSourceCreateWithURL(picture.url as CFURL,nil)!
        let renderedImage=CGImageSourceCreateImageAtIndex(rendered,0,nil)!
        precondition(renderedImage.width==40 && renderedImage.height==20)
        picture.remove()
        rejected(try write("伪装.jpg",encoded as Data))

        let frame=NSRect(x:0,y:0,width:800,height:620)
        let owner=NSWindow(contentRect:frame,styleMask:[.titled,.closable],backing:.buffered,defer:false)
        owner.isReleasedWhenClosed=false
        owner.orderFront(nil)
        var selection:URL?
        let menu=NSMenu()
        let controller=NativeQuickLook(select:{_,done in done(selection)})
        let command=controller.add(to:menu,owner:owner)
        precondition(command.title=="打开本机文件快览…" && menu.items.count==1 && menu.items.first===command && command.submenu==nil && command.target===controller)
        // Cancel is a normal user outcome, not a preview.
        precondition(NSApp.sendAction(command.action!,to:command.target,from:command))
        precondition(controller.presentedURL==nil)
        for selected in [draft,png,text] {
            selection=selected
            precondition(NSApp.sendAction(command.action!,to:command.target,from:command))
            for _ in 0..<100 where !controller.isPresenting {
                try await Task.sleep(nanoseconds:50_000_000)
            }
            guard controller.isPresenting,let shown=controller.presentedURL else {fatalError("Quick Look window not presented")}
            precondition(fm.fileExists(atPath:shown.path))
            // The original editor is not the preview's document owner.
            precondition(shown != selected && owner.isVisible)
            controller.dismiss()
            precondition(!controller.isPresenting && controller.presentedURL==nil)
            precondition(!fm.fileExists(atPath:shown.path))
        }
        let finalSource=try Data(contentsOf:draft)
        precondition(finalSource==original)
        controller.stop();owner.close()
    }
}
