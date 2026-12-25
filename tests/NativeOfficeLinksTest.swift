import Cocoa
import UniformTypeIdentifiers
import PDFKit
@main @MainActor struct NativeOfficeLinksTest {
    static func main(){
        let app=NSApplication.shared;app.setActivationPolicy(.accessory)
        Task{@MainActor in
            do{try await verify();print("PASS office link menu routing, scan pasteboard and non-overwrite synthetic fixture");exit(0)}
            catch{print("FAIL office link synthetic fixture");exit(1)}
        }
        DispatchQueue.main.asyncAfter(deadline:.now()+45){print("FAIL office link timeout");exit(2)}
        app.run()
    }
    static func verify() async throws {
        let dir=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString,isDirectory:true)
        try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true)
        defer{try? FileManager.default.removeItem(at:dir)}
        let doc=dir.appendingPathComponent("测试.docx"),csv=dir.appendingPathComponent("台账.csv"),pdf=dir.appendingPathComponent("成品.pdf")
        let marker=Data("synthetic explicitly chosen fixture".utf8)
        try marker.write(to:doc);try marker.write(to:csv);try marker.write(to:pdf)
        let draft=dir.appendingPathComponent("草稿.json");try marker.write(to:draft)
        precondition(NativeOfficeLinks.allowed(doc,for:.pages) && !NativeOfficeLinks.allowed(csv,for:.pages))
        precondition(NativeOfficeLinks.allowed(csv,for:.numbers) && !NativeOfficeLinks.allowed(doc,for:.numbers))
        precondition(NativeOfficeLinks.allowed(pdf,for:.preview) && !NativeOfficeLinks.allowed(doc,for:.preview))
        precondition(NativeOfficeLinks.allowed(pdf,for:.share) && !NativeOfficeLinks.allowed(draft,for:.share))
        precondition(!NativeOfficeLinks.allowed(URL(string:"https://example.invalid/a.docx")!,for:.pages))
        let alias=dir.appendingPathComponent("symlink.docx")
        try FileManager.default.createSymbolicLink(at:alias,withDestinationURL:doc)
        precondition(!NativeOfficeLinks.allowed(alias,for:.pages))
        var selected:URL?=doc, chosen=[NativeOfficeLinks.Action](), ids=[String](), launched=[URL](), shared=[URL]()
        let owner=NSWindow(contentRect:NSRect(x:0,y:0,width:500,height:300),styleMask:[.titled],backing:.buffered,defer:false)
        owner.isReleasedWhenClosed=false;owner.contentView=NSView(frame:owner.frame);owner.makeKeyAndOrderFront(nil)
        let helper=NativeOfficeLinks(choose:{a,_,done in chosen.append(a);done(selected)},
            locate:{id in ids.append(id);return dir.appendingPathComponent("fixture.app")},
            launch:{file,_,done in launched.append(file);done(true)},
            presentShare:{file,_ in shared.append(file)})
        let menu=NSMenu();helper.add(to:menu,owner:owner)
        guard let sub=menu.items.first?.submenu else{preconditionFailure()}
        precondition(sub.items.contains{$0.identifier==NSMenuItem.importFromDeviceIdentifier})
        func invoke(_ a:NativeOfficeLinks.Action) async throws {
            guard let item=sub.item(withTitle:a.title),let action=item.action else{preconditionFailure()}
            precondition(NSApp.sendAction(action,to:item.target,from:item))
            try await Task.sleep(nanoseconds:100_000_000)
        }
        try await invoke(.pages)
        selected=csv;try await invoke(.numbers)
        selected=pdf;try await invoke(.preview);try await invoke(.share)
        selected=nil;try await invoke(.share)
        precondition(chosen==[.pages,.numbers,.preview,.share,.share])
        precondition(ids==["com.apple.iWork.Pages","com.apple.iWork.Numbers","com.apple.Preview"])
        precondition(launched==[doc,csv,pdf]&&shared==[pdf])
        let docOut=try Data(contentsOf:doc),csvOut=try Data(contentsOf:csv),pdfOut=try Data(contentsOf:pdf)
        precondition(docOut==marker && csvOut==marker && pdfOut==marker)
        helper.stop();owner.orderOut(nil)
        // Use a unique disposable service pasteboard, never the general clipboard.
        let paste=NSPasteboard(name:NSPasteboard.Name("letter-office-fixture-"+UUID().uuidString))
        defer{paste.releaseGlobally()}
        let bitmap=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:4,pixelsHigh:4,bitsPerSample:8,samplesPerPixel:3,hasAlpha:false,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
        bitmap.setColor(.red,atX:0,y:0)
        let png=bitmap.representation(using:.png,properties:[:])!
        let image=NSImage(size:NSSize(width:32,height:32))
        image.addRepresentation(bitmap)
        let document=PDFDocument()
        document.insert(PDFPage(image:image)!,at:0);document.insert(PDFPage(image:image)!,at:1)
        let pdfBytes=document.dataRepresentation()!
        func put(_ type:NSPasteboard.PasteboardType,_ bytes:Data){
            paste.clearContents();let item=NSPasteboardItem();precondition(item.setData(bytes,forType:type));precondition(paste.writeObjects([item]))
        }
        put(.png,png);precondition(NativeScanPayload.from(paste)?.bytes==png)
        put(.pdf,pdfBytes);precondition(NativeScanPayload.from(paste)?.bytes==pdfBytes)
        put(.png,Data("not png".utf8));precondition(NativeScanPayload.from(paste)==nil)
        put(.string,Data("not a scan".utf8));precondition(NativeScanPayload.from(paste)==nil)
        precondition(NativeScanPayload.payload(Data(count:NativeScanPayload.maximum+1),type:.png,suffix:"png")==nil)
        precondition(NativeScanPayload.payload(png,type:.pdf,suffix:"pdf")==nil)
        let view=NativeScanReceiver(frame:NSRect(x:0,y:0,width:200,height:100))
        let scanWindow=NSWindow(contentRect:view.frame,styleMask:[.titled],backing:.buffered,defer:false)
        scanWindow.isReleasedWhenClosed=false;scanWindow.contentView=view;scanWindow.makeKeyAndOrderFront(nil);scanWindow.makeFirstResponder(view)
        var received:NativeScanPayload?
        view.received={received=$0}
        put(.pdf,pdfBytes)
        precondition(!view.readSelection(from:paste));view.accepting=true
        precondition(view.readSelection(from:paste));precondition(received?.bytes==pdfBytes && !view.accepting)
        precondition(!view.readSelection(from:paste));scanWindow.orderOut(nil)
        view.accepting=true;precondition(!view.readSelection(from:paste))
        let dest=dir.appendingPathComponent("接收附件.pdf"),writer=NativeWriter()
        _=try await writer.save(dest,bytes:pdfBytes,expecting:"new")
        let before=try Data(contentsOf:dest);precondition(before==pdfBytes)
        do{_=try await writer.save(dest,bytes:marker,expecting:"new");preconditionFailure()}catch{}
        let after=try Data(contentsOf:dest);precondition(after==pdfBytes)
    }
}
