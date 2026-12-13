import Foundation
import ImageIO
import CoreGraphics
@main struct MediaChecks {
    static func main() async throws {
        let page=URL(fileURLWithPath:FileManager.default.currentDirectoryPath).appendingPathComponent("dist/macos/LetterAssistant.html")
        for face in ["LetterFang","Song"] {
            let start=Date()
            let raw=try NativeMedia.bundledFace(face,page:page,word:false)
            let ms=Int(-start.timeIntervalSinceNow*1000)
            let packed=try NativeMedia.bundledFace(face,page:page,word:true)
            let expected=try Data(contentsOf:URL(fileURLWithPath:"fonts/"+face+".ttf"))
            precondition(raw==expected && packed.count<raw.count && packed.starts(with:Data("FDF1".utf8)))
            print("Verified \(face) for layout and ZIP, \(packed.count) vs \(raw.count) bytes; decode \(ms) ms")
        }
        let surface=CGContext(data:nil,width:3000,height:1000,bitsPerComponent:8,bytesPerRow:0,
            space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
        surface.setFillColor(red:0.32,green:0.76,blue:0.12,alpha:1)
        surface.fill(CGRect(x:0,y:0,width:3000,height:1000))
        let bytes=NSMutableData()
        let target=CGImageDestinationCreateWithData(bytes,"public.jpeg" as CFString,1,nil)!
        CGImageDestinationAddImage(target,surface.makeImage()!,nil)
        precondition(CGImageDestinationFinalize(target))
        let input=(bytes as Data).base64EncodedString()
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
            print("Optional Metal:",allowGPU,"Active path:",backend,image.width,image.height)
        }
    }
}
