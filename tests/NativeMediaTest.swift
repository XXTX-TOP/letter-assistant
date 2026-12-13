import Foundation
import ImageIO
import CoreGraphics
@main struct MediaChecks {
    static func main() async throws {
        let page=URL(fileURLWithPath:FileManager.default.currentDirectoryPath).appendingPathComponent("fonts/test")
        for (face,key) in [("LetterFang","1E66E4F02C5743A5BFEC6071388A3391"),("Song","AC0D6E3042BC4016BCBA39401825992E")] {
            let start=Date()
            let raw=try NativeMedia.load(URL(string:"letterfont://local/"+face)!,page:page).0
            let url=URL(string:"letterfont://local/word-"+key+"-"+face)!
            let packed=try NativeMedia.load(url,page:page).0
            let elapsed=Int(-start.timeIntervalSinceNow*1000)
            if CommandLine.arguments.count==2 {
                // Verify via the same independent ZIP decoder and approved
                // font digests used when building the Windows resources.
                let dir=URL(fileURLWithPath:CommandLine.arguments[1],isDirectory:true)
                try packed.write(to:dir.appendingPathComponent(face+".deflate"))
            }
            let check=Date()
            let warm=try NativeMedia.load(url,page:page).0
            let cached=Int(-check.timeIntervalSinceNow*1000)
            precondition(warm==packed && packed.count<raw.count && packed.starts(with:Data("FDF1".utf8)))
            print("Native Word payload \(face) \(packed.count)/\(raw.count) bytes, first \(elapsed) ms, cached \(cached) ms")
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
