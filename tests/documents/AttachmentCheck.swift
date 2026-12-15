import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

// No NSApplication, file picker, photo library, system camera or device access.
// Everything in this check lives in a new temporary directory owned by the test.
@main struct AttachmentCheck {
    private static let reader=AttachmentImages.shared

    static func image(_ type: UTType) -> Data {
        let ctx=CGContext(data:nil,width:12,height:8,bitsPerComponent:8,bytesPerRow:0,
                          space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue)!
        ctx.setFillColor(red:0.2,green:0.6,blue:0.8,alpha:1)
        ctx.fill(CGRect(x:0,y:0,width:12,height:8))
        let data=NSMutableData()
        let destination=CGImageDestinationCreateWithData(data,type.identifier as CFString,1,nil)!
        CGImageDestinationAddImage(destination,ctx.makeImage()!,nil)
        precondition(CGImageDestinationFinalize(destination))
        return data as Data
    }
    static func scan() -> Data {
        let bytes=NSMutableData()
        var box=CGRect(x:0,y:0,width:30,height:24)
        let context=CGContext(consumer:CGDataConsumer(data:bytes)!,mediaBox:&box,nil)!
        for grey:CGFloat in [0.2,0.8] {
            context.beginPDFPage(nil)
            context.setFillColor(gray:grey,alpha:1)
            context.fill(box)
            context.endPDFPage()
        }
        context.closePDF()
        return bytes as Data
    }
    static func main() async throws {
        let fm=FileManager.default
        let folder=fm.temporaryDirectory.appendingPathComponent("LA06-attachments-"+UUID().uuidString)
        try fm.createDirectory(at:folder,withIntermediateDirectories:false)
        defer {try? fm.removeItem(at:folder)}
        let png=folder.appendingPathComponent("模拟现场.png")
        let jpeg=folder.appendingPathComponent("复查照片.jpg")
        let empty=folder.appendingPathComponent("空图.jpg")
        let damaged=folder.appendingPathComponent("损坏.png")
        let absent=folder.appendingPathComponent("已移走.png")
        let link=folder.appendingPathComponent("链接.png")
        let badName=folder.appendingPathComponent("分成\n两行.txt")
        let pngData=image(.png),jpegData=image(.jpeg)
        try pngData.write(to:png);try jpegData.write(to:jpeg)
        try Data().write(to:empty)
        try Data("无效".utf8).write(to:damaged)
        try Data("测试".utf8).write(to:badName)
        try fm.createSymbolicLink(at:link,withDestinationURL:png)

        let one=try await reader.original(png), two=try await reader.original(jpeg)
        precondition(one.bytes==pngData && one.mime=="png" && two.bytes==jpegData && two.mime=="jpeg")
        let names=try await reader.names([png,jpeg])
        precondition(names==["模拟现场.png","复查照片.jpg"])
        do { _=try await reader.names([png,absent]); fatalError("listed a missing file") }
        catch BodyAttachmentError.unavailable {}
        do { _=try await reader.names([png,badName]); fatalError("split a file label") }
        catch BodyAttachmentError.invalidName {}
        for url in [link,absent,folder] {
            do { _=try await reader.original(url); fatalError("accepted a nonregular input") }
            catch BodyAttachmentError.unavailable {}
        }
        for url in [empty,damaged] {
            do { _=try await reader.original(url); fatalError("accepted damaged data") }
            catch BodyAttachmentError.invalid {}
        }
        let pdf=scan()
        let pages=try await reader.camera(pdf,isPDF:true)
        precondition(pages.count==2 && pages[0].bytes != pages[1].bytes)
        for page in pages {
            precondition(page.mime=="jpeg")
            let source=CGImageSourceCreateWithData(page.bytes as CFData,nil)!
            precondition(CGImageSourceCreateImageAtIndex(source,0,nil) != nil)
        }
        do { _=try await reader.camera(Data(),isPDF:true); fatalError("empty scan") }
        catch BodyAttachmentError.invalid {}
        print("PASS PNG/JPEG identity, names only, absent file, symlink, folder, empty/malformed input and two synthetic PDF pages")
    }
}
