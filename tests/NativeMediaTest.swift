import Foundation
import ImageIO
import CoreGraphics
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
        // Exercise the same detached jobs used for simultaneous DOCX font requests.
        // The two measurements intentionally bypass the warm cache. Byte equality
        // is required. Scheduling and CPU consumption vary with the host.
        let fang=try Data(contentsOf:page.deletingLastPathComponent().appendingPathComponent("LetterFang.ttf"))
        let song=try Data(contentsOf:page.deletingLastPathComponent().appendingPathComponent("Song.ttf"))
        let fk="1E66E4F02C5743A5BFEC6071388A3391",sk="AC0D6E3042BC4016BCBA39401825992E"
        let start=DispatchTime.now().uptimeNanoseconds
        let first=try NativeMedia.wordFace(fang,key:fk)
        let second=try NativeMedia.wordFace(song,key:sk)
        let split=DispatchTime.now().uptimeNanoseconds
        let cpu=clock()
        let a=Task.detached(priority:.userInitiated){ try NativeMedia.wordFace(fang,key:fk) }
        let b=Task.detached(priority:.userInitiated){ try NativeMedia.wordFace(song,key:sk) }
        let results=try await (a.value,b.value)
        let end=DispatchTime.now().uptimeNanoseconds
        let used=Double(clock()-cpu)*1000/Double(CLOCKS_PER_SEC)
        precondition(first==results.0 && second==results.1)
        print("Font pair identical, serial ms",Double(split-start)/1e6,"parallel ms",Double(end-split)/1e6,"parallel CPU ms",used)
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
            print("Optional Metal:",allowGPU,"Active path:",backend,image.width,image.height)
        }
    }
}
