import Foundation
import ImageIO
import UniformTypeIdentifiers
import CoreGraphics

/// Only native camera returns may be converted. Regular attachment images
/// must already be archive-compatible, and keep their original bytes.
enum BodyAttachmentError: Error, LocalizedError {
    case stale, unsupported, tooLarge, invalid, count, unavailable, invalidName, caption
    var errorDescription: String? {
        switch self {
        case .stale: return "文稿或选区已改变，请重新选择插入位置。"
        case .unsupported: return "无法插入此图片。请选取 JPG 或 PNG 格式的照片。"
        case .tooLarge: return "图片过大。单张最多 20 MB，整份联系函的图片合计最多 75 MB。"
        case .invalid: return "未能读取完整图片。请检查文件，原有图片和图注已保留。"
        case .count: return "本次附件超出容量或当前组已变化。请检查附件组，再分批添加。"
        case .unavailable: return "所选文件已移走、尚未下载或当前无法读取。本次没有添加附件，请在本机确认文件后重新选择。"
        case .invalidName: return "附件名称为空、过长或含有换行符。请检查文件名，原附件清单已保留。"
        case .caption: return "图注限一行，最多 150 个字符。原图注已保留。"
        }
    }
}
struct BodyPicture: Sendable {
    let bytes: Data
    let mime: String
}
actor AttachmentImages {
    static let shared = AttachmentImages()
    static let one = 20 * 1024 * 1024
    static let total = 75 * 1024 * 1024

    // Inspect only explicit panel selections. Do not follow aliases, download
    // missing material or retain a path / grant after the operation.
    private func withFile<T>(_ file: URL, _ consume: (Int) throws -> T) throws -> T {
        guard file.isFileURL, file.host == nil || file.host == "" || file.host == "localhost"
        else { throw BodyAttachmentError.unavailable }
        try Task.checkCancellation()
        let access = file.startAccessingSecurityScopedResource()
        defer { if access { file.stopAccessingSecurityScopedResource() } }
        do {
            var fresh=file
            fresh.removeAllCachedResourceValues()
            let info=try fresh.resourceValues(forKeys:[.fileSizeKey,.isRegularFileKey,.isSymbolicLinkKey,
                .isAliasFileKey,.isReadableKey,.ubiquitousItemDownloadingStatusKey])
            guard info.isRegularFile == true, info.isSymbolicLink != true, info.isAliasFile != true,
                  info.isReadable != false, info.ubiquitousItemDownloadingStatus != .notDownloaded,
                  let size=info.fileSize else { throw BodyAttachmentError.unavailable }
            return try consume(size)
        } catch let error as BodyAttachmentError { throw error }
        catch { throw BodyAttachmentError.unavailable }
    }
    func names(_ files: [URL]) throws -> [String] {
        guard (1...80).contains(files.count) else { throw BodyAttachmentError.count }
        return try files.map { file in
            try withFile(file) { _ in
                let name = file.lastPathComponent
                guard !name.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,
                      name.rangeOfCharacter(from:.newlines.union(.controlCharacters)) == nil,
                      !name.contains("\\") else { throw BodyAttachmentError.invalidName }
                return name
            }
        }
    }
    func original(_ file: URL) throws -> BodyPicture {
        try withFile(file) { size in
            guard size>0 else { throw BodyAttachmentError.invalid }
            guard size<=Self.one else {throw BodyAttachmentError.tooLarge}
            let reader=try FileHandle(forReadingFrom:file)
            defer {try? reader.close()}
            guard let data=try reader.read(upToCount:Self.one+1),data.count==size else {throw BodyAttachmentError.invalid}
            return try picture(data,camera:false)
        }
    }

    private func picture(_ data:Data,camera:Bool) throws -> BodyPicture {
        guard !data.isEmpty else {throw BodyAttachmentError.invalid}
        guard data.count <= Self.one else {throw BodyAttachmentError.tooLarge}
        guard let source=CGImageSourceCreateWithData(data as CFData,[kCGImageSourceShouldCache:false] as CFDictionary),
              CGImageSourceGetStatus(source) == .statusComplete, CGImageSourceGetCount(source)==1,
              let type=CGImageSourceGetType(source) as String?,
              let info=CGImageSourceCopyPropertiesAtIndex(source,0,nil) as? [CFString:Any],
              let w=info[kCGImagePropertyPixelWidth] as? Int, let h=info[kCGImagePropertyPixelHeight] as? Int,
              (1...60000).contains(w),(1...60000).contains(h),w*h<=64_000_000 else {
            throw BodyAttachmentError.invalid
        }
        if type==UTType.jpeg.identifier || type==UTType.png.identifier {
            return BodyPicture(bytes:data,mime:type==UTType.png.identifier ? "png":"jpeg")
        }
        guard camera, [UTType.heic.identifier, UTType.tiff.identifier, UTType.heif.identifier].contains(type) else {
            throw BodyAttachmentError.unsupported
        }
        let options:[CFString:Any]=[kCGImageSourceCreateThumbnailFromImageAlways:true,
            kCGImageSourceCreateThumbnailWithTransform:true,kCGImageSourceThumbnailMaxPixelSize:4096]
        guard let image=CGImageSourceCreateThumbnailAtIndex(source,0,options as CFDictionary) else {
            throw BodyAttachmentError.invalid
        }
        return try encode(image)
    }

    private func encode(_ image: CGImage) throws -> BodyPicture {
        let out=NSMutableData()
        guard let dest=CGImageDestinationCreateWithData(out,UTType.jpeg.identifier as CFString,1,nil)
        else {throw BodyAttachmentError.invalid}
        CGImageDestinationAddImage(dest,image,[kCGImageDestinationLossyCompressionQuality:0.91] as CFDictionary)
        guard CGImageDestinationFinalize(dest),out.length>0 else {throw BodyAttachmentError.invalid}
        guard out.length<=Self.one else {throw BodyAttachmentError.tooLarge}
        return BodyPicture(bytes:out as Data,mime:"jpeg")
    }

    func camera(_ data:Data, isPDF:Bool) throws -> [BodyPicture] {
        guard isPDF else {return [try picture(data,camera:true)]}
        guard data.count <= Self.total,let provider=CGDataProvider(data:data as CFData),
              let pdf=CGPDFDocument(provider), !pdf.isEncrypted, pdf.allowsCopying,
              (1...80).contains(pdf.numberOfPages) else {throw BodyAttachmentError.invalid}
        var converted:[BodyPicture]=[],size=0
        for index in 1...pdf.numberOfPages {
            try Task.checkCancellation()
            let output:BodyPicture=try autoreleasepool {
                guard let page=pdf.page(at:index) else {throw BodyAttachmentError.invalid}
                let box=page.getBoxRect(.cropBox)
                let sideways=page.rotationAngle % 180 != 0
                let w=sideways ? box.height:box.width,h=sideways ? box.width:box.height
                guard w.isFinite,h.isFinite,w>0,h>0,max(w,h)<100000 else {throw BodyAttachmentError.invalid}
                let scale=min(3.0,2400/max(w,h))
                let width=max(1,Int((w*scale).rounded())),height=max(1,Int((h*scale).rounded()))
                guard let context=CGContext(data:nil,width:width,height:height,bitsPerComponent:8,bytesPerRow:0,
                    space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue)
                else {throw BodyAttachmentError.invalid}
                let target=CGRect(x:0,y:0,width:width,height:height)
                context.setFillColor(gray:1,alpha:1);context.fill(target)
                context.concatenate(page.getDrawingTransform(.cropBox,rect:target,rotate:0,preserveAspectRatio:true))
                context.drawPDFPage(page)
                guard let image=context.makeImage() else {throw BodyAttachmentError.invalid}
                return try encode(image)
            }
            size+=output.bytes.count
            guard size<=Self.total else { throw BodyAttachmentError.tooLarge }
            converted.append(output)
        }
        return converted
    }
}
