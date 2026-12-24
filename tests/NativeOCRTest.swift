import Cocoa
import CoreGraphics
import ImageIO
import Vision

@main @MainActor struct NativeOCRChecks {
    static func main() {
        let app=NSApplication.shared
        app.setActivationPolicy(.accessory)
        Task {
            do {
                try await exercise()
                print("PASS: native OCR synthetic image, bounds, fallback, preview, explicit copy and cancellation")
                exit(0)
            } catch {
                // Only synthetic fixtures are used. Do not print image text,
                // paths or system error descriptions, even in test logs.
                print("Native OCR checks did not complete")
                exit(1)
            }
        }
        DispatchQueue.main.asyncAfter(deadline:.now()+180) {
            print("Native OCR check timed out")
            exit(3)
        }
        app.run()
    }

    private static func fixture()->CGImage {
        let surface=CGContext(data:nil,width:1500,height:640,bitsPerComponent:8,bytesPerRow:0,
                              space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
        surface.setFillColor(CGColor(red:1,green:1,blue:1,alpha:1))
        surface.fill(CGRect(x:0,y:0,width:1500,height:640))
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current=NSGraphicsContext(cgContext:surface,flipped:false)
        let latin=NSFont(name:"Helvetica",size:92) ?? .systemFont(ofSize:92)
        let chinese=NSFont(name:"PingFangSC-Regular",size:100) ?? .systemFont(ofSize:100)
        NSAttributedString(string:"LOCAL OCR 4826",attributes:[.font:latin,.foregroundColor:NSColor.black])
            .draw(at:NSPoint(x:100,y:410))
        NSAttributedString(string:"工作联系函",attributes:[.font:chinese,.foregroundColor:NSColor.black])
            .draw(at:NSPoint(x:100,y:170))
        NSGraphicsContext.restoreGraphicsState()
        return surface.makeImage()!
    }

    private static func writeImage(_ image:CGImage,as type:String,count:Int,to url:URL)throws {
        let bytes=NSMutableData()
        guard let dest=CGImageDestinationCreateWithData(bytes,type as CFString,count,nil) else {
            throw NativeOCRError.image
        }
        for _ in 0..<count {CGImageDestinationAddImage(dest,image,nil)}
        guard CGImageDestinationFinalize(dest) else {throw NativeOCRError.image}
        try (bytes as Data).write(to:url)
    }

    private static func expect(_ error:NativeOCRError,_ action:() throws -> Void) {
        do {
            try action()
            fatalError("Expected rejection")
        } catch let actual as NativeOCRError {
            precondition(actual==error,"Incorrect rejection category")
        } catch {fatalError("Unexpected exception")}
    }

    private static func normalized(_ value:String)->String {
        value.components(separatedBy:.whitespacesAndNewlines).joined()
    }

    private static func until(_ condition:()->Bool)async throws {
        for _ in 0..<2400 {
            if condition() {return}
            try await Task.sleep(nanoseconds:50_000_000)
        }
        throw NativeOCRError.recognition
    }

    private static func exercise()async throws {
        let root=FileManager.default.temporaryDirectory.appendingPathComponent("letter-ocr-fixture-"+UUID().uuidString,isDirectory:true)
        try FileManager.default.createDirectory(at:root,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        defer {try? FileManager.default.removeItem(at:root)}
        let image=fixture()
        let png=root.appendingPathComponent("synthetic.png")
        try writeImage(image,as:"public.png",count:1,to:png)
        let tiff=root.appendingPathComponent("multi.tiff")
        try writeImage(image,as:"public.tiff",count:2,to:tiff)
        let invalid=root.appendingPathComponent("invalid.png")
        try Data("not an image".utf8).write(to:invalid)
        let huge=root.appendingPathComponent("too-large.png")
        precondition(FileManager.default.createFile(atPath:huge.path,contents:Data()))
        let handle=try FileHandle(forWritingTo:huge)
        try handle.truncate(atOffset:UInt64(NativeOCRWork.maxFileBytes)+1)
        try handle.close()
        let link=root.appendingPathComponent("symlink.png")
        try FileManager.default.createSymbolicLink(at:link,withDestinationURL:png)
        let known=try NativeOCRLanguage.simplified.selection(from:["zh-Hans","en-US","zh-Hant"])
        precondition(known.codes==["zh-Hans","en-US"] && !known.fallback)
        let traditional=try NativeOCRLanguage.traditional.selection(from:["zh-Hans","en-US","zh-Hant"])
        precondition(traditional.codes==["zh-Hant","en-US"] && !traditional.fallback)
        let fallback=try NativeOCRLanguage.simplified.selection(from:["en-US"])
        precondition(fallback.codes==["en-US"] && fallback.fallback)
        expect(.language) {_=try NativeOCRLanguage.simplified.selection(from:["fr-FR"])}
        precondition(NativeOCRWork.allowedDimensions(2500,3500))
        precondition(!NativeOCRWork.allowedDimensions(0,3500))
        precondition(!NativeOCRWork.allowedDimensions(10000,10000))
        precondition(!NativeOCRWork.allowedDimensions(100000,1))
        expect(.image) {_=try NativeOCRWork().run(invalid,language:.english)}
        expect(.image) {_=try NativeOCRWork().run(tiff,language:.english)}
        expect(.tooLarge) {_=try NativeOCRWork().run(huge,language:.english)}
        expect(.unreadable) {_=try NativeOCRWork().run(link,language:.english)}
        let cancelled=NativeOCRWork()
        cancelled.cancel()
        expect(.cancelled) {_=try cancelled.run(png,language:.english)}

        // Exercise the actual Vision engine, not a stub or mocked provider.
        let work=NativeOCRWork()
        let result=try await Task.detached { try work.run(png,language:.simplified) }.value
        let expected=normalized(result.text)
        precondition(expected.contains("LOCALOCR4826"),"Latin text and digits must be recognized")
        if !result.languageFallback {
            precondition(expected.contains("工作联系函"),"Available Chinese model must recognize the synthetic Chinese line")
        } else {
            precondition(result.languageDescription.contains("不支持"))
        }
        print("Synthetic Chinese model available:",!result.languageFallback)

        // Use the same AppKit sheet entry point after file selection. Clipboard
        // remains unchanged until explicit copy to the test-only pasteboard.
        let window=NSWindow(contentRect:NSRect(x:0,y:0,width:700,height:600),
                            styleMask:[.titled,.closable],backing:.buffered,defer:false)
        window.isReleasedWhenClosed=false
        window.orderFront(nil)
        let ui=NativeOCRPanel()
        let clipboardBefore=NSPasteboard.general.changeCount
        ui.fixtureShow(png,language:.simplified,in:window)
        precondition(!ui.fixtureCopyEnabled)
        try await until {ui.fixtureDone}
        precondition(ui.fixtureCopyEnabled && normalized(ui.fixtureResult ?? "").contains("LOCALOCR4826"))
        precondition(NSPasteboard.general.changeCount==clipboardBefore,"Must never copy implicitly")
        let board=NSPasteboard.withUniqueName()
        defer {board.releaseGlobally()}
        precondition(ui.fixtureCopy(to:board) && board.string(forType:.string)==ui.fixtureResult)
        precondition(NSPasteboard.general.changeCount==clipboardBefore,"Fixture copy must use isolated board")
        ui.fixtureClose()
        try await until {window.attachedSheet==nil}
        precondition(ui.fixtureResult==nil && !ui.fixtureCopyEnabled)

        // Cancel while starting; no stale completion may repopulate the UI or
        // change the clipboard. A subsequent sheet can still be used.
        ui.fixtureShow(png,language:.english,in:window)
        ui.fixtureClose()
        try await until {window.attachedSheet==nil}
        try await Task.sleep(nanoseconds:250_000_000)
        precondition(ui.fixtureResult==nil && !ui.fixtureCopyEnabled)
        ui.fixtureShow(invalid,language:.english,in:window)
        try await until {ui.fixtureDone}
        precondition(!ui.fixtureCopyEnabled && ui.fixtureStatus==NativeOCRError.image.explanation)
        precondition(!ui.fixtureCopy(to:board) && NSPasteboard.general.changeCount==clipboardBefore)
        ui.fixtureClose()
        window.orderOut(nil)
    }
}
