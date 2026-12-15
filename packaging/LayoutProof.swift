import Foundation
import AppKit
import PDFKit
import CryptoKit
#if !MAC_APP_STORE
import Security
#endif
import Darwin
import ImageIO
import UniformTypeIdentifiers

// A disposable, native-only path. The web page can supply neither a filename
// nor an executable. Never open an imported document or a user's active window.
final class LayoutProof:Sendable {
    enum Engine:String, Sendable {
#if MAC_APP_STORE
        case pdf
        var microsoft:Bool {false}
#else
        case word, wordCount, wps, pdf
        var microsoft:Bool {self == .word || self == .wordCount}
#endif
    }
    enum Failure:String,Error {
        case cancelled="已取消本次校验。"
        case cleanup="临时副本未能完全清理，请检查临时目录的权限。"
#if !MAC_APP_STORE
        case unavailable="没有找到受支持的本机办公软件。可改用该软件导出的 PDF 进行核对。"
#endif
        case changed="临时稿发生变化，本次结果已舍弃。"
#if !MAC_APP_STORE
        case timeout="本次排版超时。请检查办公软件的对话框，或手动导出 PDF 校验。"
        case word="Word 未返回可核对的页数。可在 Word 中完成首次启动，或直接核对已有 PDF。"
        case wps="WPS 转换未完成。请确认本机 WPS 支持命令行导出，或手动选择 PDF。"
        case denied="Word 自动化未获授权。可以在系统设置的隐私与安全性中管理，或改用 PDF。"
#endif
        case invalid="无法读取完整页。请使用未加密的标准 PDF 或重新生成当前稿件。"
        case large="单次支持 250 页、50 万个字符、128 MiB 以内的成品。请分段核对。"
#if !MAC_APP_STORE
        case count="办公软件报告的页数和输出 PDF 不一致，请检查打印布局。"
#endif
    }
    struct Line:Codable {
        let text:String, x:Double, y:Double, width:Double, height:Double
        let fonts:[String]
    }
    struct Page:Codable {
        let number:Int, width:Double, height:Double
        let text:String, lines:[Line]
    }
    struct Report:Codable {
        let format:String, engine:String, source:String, platform:String
        let pageCount:Int, pages:[Page], version:String?, inputSHA256:String, pdfSHA256:String
        let includesText:Bool
    }
    struct Result:Sendable {
        let report:String, bytes:Data, generated:Bool
        var pdf:Data? { generated ? bytes:nil }
    }
    // Only stage names and counts cross back to WebKit. The worker consults
    // the same flag between Office calls and between pages on the PDF path.
    final class Activity:@unchecked Sendable {
        enum Phase:String {
            case upload, preparing, reading, verifying
#if !MAC_APP_STORE
            case office
#endif
        }
        private let lock=NSLock()
        private var phase:Phase = .upload
        private var done=0,total=0,stopped=false
        func advance(_ phase:Phase,_ done:Int=0,_ total:Int=0) {
            lock.lock();defer{lock.unlock()}
            self.phase=phase;self.done=done;self.total=total
        }
        func snapshot()->[String:Any] {
            lock.lock();defer{lock.unlock()}
            return ["phase":phase.rawValue,"done":done,"total":total,"cancelled":stopped]
        }
        func cancel() {lock.lock();stopped=true;lock.unlock()}
        var cancelled:Bool {lock.lock();defer{lock.unlock()};return stopped}
        func check()throws {if cancelled {throw Failure.cancelled}}
    }
    let activity:Activity
    static let limit=128*1024*1024
    let engine:Engine
    let input:URL
    private let folder:URL
    private let device:dev_t,inode:ino_t
    init(_ engine:Engine,workingRoot:URL?=nil,activity:Activity=Activity())throws{
        self.engine=engine
        self.activity=activity
#if MAC_APP_STORE
        guard workingRoot==nil else {throw Failure.invalid}
        let root=FileManager.default.temporaryDirectory
#else
        let root=workingRoot ?? FileManager.default.temporaryDirectory
#endif
        let dir=root.resolvingSymlinksInPath()
            .appendingPathComponent("letter-proof-"+UUID().uuidString+".noindex",isDirectory:true)
        try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        var info=stat()
        guard lstat(dir.path,&info)==0,info.st_mode & S_IFMT == S_IFDIR else {throw Failure.cleanup}
        device=info.st_dev;inode=info.st_ino
        folder=dir
        input=dir.appendingPathComponent("LA-"+UUID().uuidString+(engine == .pdf ? ".pdf":".docx"))
    }
    deinit {try? discard()}
    func discard()throws {
        var info=stat()
        if lstat(folder.path,&info) != 0 {
            if errno==ENOENT {return}
            throw Failure.cleanup
        }
        guard info.st_dev==device,info.st_ino==inode,info.st_mode & S_IFMT == S_IFDIR else {throw Failure.cleanup}
        do {try FileManager.default.removeItem(at:folder)}
        catch let error as CocoaError where error.code == .fileNoSuchFile {}
        catch {throw Failure.cleanup}
    }
    private static func digest(_ bytes:Data)->String {
        SHA256.hash(data:bytes).map{String(format:"%02x",$0)}.joined()
    }
    private static func bytes(_ url:URL)throws->Data {
        // NSURL resource values may cache a previous lookup for this path.
        let fresh=URL(fileURLWithPath:url.path)
        let v=try fresh.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey])
        guard v.isRegularFile==true,v.isSymbolicLink != true,let size=v.fileSize,size>0 else {throw Failure.invalid}
        guard size<=limit else {throw Failure.large}
        let bytes=try Data(contentsOf:fresh)
        guard bytes.count==size else {throw Failure.changed}
        return bytes
    }
#if !MAC_APP_STORE
    // No script interpolation. Restrict open, read and close to the exact
    // POSIX alias we created, even if a different window comes to the front.
    private static let script="""
    on checkStop(marker)
      try
        set stopFile to POSIX file marker as alias
      on error
        return
      end try
      error "Cancelled" number -128
    end checkStop
    on run args
      set baseName to item 2 of args
      set inputRef to POSIX file ((item 1 of args) & "/" & baseName) as alias
      set originalPath to inputRef as text
      set marker to (item 1 of args) & "/cancel"
      my checkStop(marker)
      set ours to false
      tell application id "com.microsoft.Word"
        with timeout of 55 seconds
          if exists document baseName then error "Duplicate"
          try
            my checkStop(marker)
            open inputRef read only true add to recent files false confirm conversions false repair false
            -- Some Word builds return from open before registering the
            -- document. Retry only lookup, never the open.
            repeat 50 times
              try
                set d to document baseName
                if (full name of d) as text is not originalPath then error "Unexpected path"
                set ours to true
                exit repeat
              on error number -1728
                delay 0.1
              end try
            end repeat
            if not ours then error "Document unavailable" number -1728
            -- Word's open command has no visibility argument. Some versions
            -- allow hiding the new document's own window after it registers.
            try
              set trialWindow to window 1 of d
              if ((full name of document of trialWindow) as text) is originalPath then set visible of trialWindow to false
            end try
            my checkStop(marker)
            repaginate d
            my checkStop(marker)
            set n to compute statistics d statistic statistic pages
            my checkStop(marker)
            -- Open a single file alias, never request an output folder. Use
            -- document ranges only, without touching selection or front document.
            set replyText to n as text
            if item 3 of args is "word" and n > 0 and n ≤ 250 then
              try
                set textEnd to end of content of text object of d
                if textEnd > 500000 then error "Size"
                set offsetA to 0
                set pieces to {replyText}
                repeat with pageIndex from 1 to n
                  my checkStop(marker)
                  set posRange to create range d start offsetA end offsetA
                  set actualIndex to (get range information posRange information type active end page number) as integer
                  if actualIndex is not (pageIndex as integer) then error "Range"
                  if pageIndex < n then
                    set nextRange to go to next posRange what goto a page item
                    set offsetB to start of content of nextRange
                  else
                    set offsetB to textEnd
                  end if
                  if offsetB ≤ offsetA or offsetB > textEnd then error "Boundary"
                  set actualRange to create range d start offsetA end offsetB
                  set bodyPart to content of actualRange as text
                  -- Word can return "/" for inline artwork. Skip only ranges
                  -- identified by Word as shapes, never a literal slash in text.
                  if bodyPart contains "/" then
                    set artList to inline shapes of actualRange
                    if (count artList) > 0 then
                      set cursorAt to offsetA
                      set joinedBody to ""
                      repeat with art in artList
                        my checkStop(marker)
                        set artRange to text object of art
                        set leftPos to start of content of artRange
                        set rightPos to end of content of artRange
                        if leftPos < cursorAt or rightPos > offsetB or rightPos is not leftPos + 1 then error "Graphic"
                        if leftPos > cursorAt then
                          set fragmentRange to create range d start cursorAt end leftPos
                          set joinedBody to joinedBody & (content of fragmentRange as text)
                        end if
                        set cursorAt to rightPos
                      end repeat
                      if cursorAt < offsetB then
                        set lastFragment to create range d start cursorAt end offsetB
                        set joinedBody to joinedBody & (content of lastFragment as text)
                      end if
                      set bodyPart to joinedBody
                    end if
                  end if
                  if bodyPart contains baseName then error "Delimiter"
                  set end of pieces to bodyPart
                  set offsetA to offsetB
                end repeat
                set end of pieces to "end"
                set AppleScript's text item delimiters to baseName
                set replyText to pieces as text
                set AppleScript's text item delimiters to ""
              on error m number why
                -- No partial page reports. Older hosts may only support counts.
                if why is -128 then error "Cancelled" number -128
                set replyText to n as text
              end try
            end if
            my checkStop(marker)
            if exists document baseName then
              if ((full name of document baseName) as text) is originalPath then close document baseName saving no
            end if
            return replyText
          on error messageText number errCode
            if ours then
              try
                if ((full name of document baseName) as text) is originalPath then close document baseName saving no
              end try
            end if
            error "Render failed" number errCode
          end try
        end timeout
      end tell
    end run
    """
    private static func signed(_ url:URL,team:String,identifier:String)->Bool {
        var code:SecStaticCode?,requirement:SecRequirement?
        // Store-signed binaries can carry Apple's issuing identity in the leaf.
        // Read the verified TeamIdentifier from the signed CodeDirectory.
        let rule="anchor apple generic and identifier \""+identifier+"\""
        let flags=SecCSFlags(rawValue:0)
        guard SecStaticCodeCreateWithPath(url as CFURL,flags,&code)==errSecSuccess,let code,
              SecRequirementCreateWithString(rule as CFString,flags,&requirement)==errSecSuccess,let requirement else {return false}
        var info:CFDictionary?
        guard SecStaticCodeCheckValidity(code,SecCSFlags(rawValue:kSecCSDoNotValidateResources),requirement)==errSecSuccess,
              SecCodeCopySigningInformation(code,SecCSFlags(rawValue:kSecCSSigningInformation),&info)==errSecSuccess,
              let entry=info as? [String:Any] else {return false}
        return entry[kSecCodeInfoTeamIdentifier as String] as? String == team
    }
    private func render(_ output:URL)throws->(Int?,String?,[String]?) {
        let app=URL(fileURLWithPath:engine.microsoft ? "/Applications/Microsoft Word.app":"/Applications/wpsoffice.app")
        let proc=Process()
        let failure:Failure=engine.microsoft ? .word:.wps
        guard let bundle=Bundle(url:app) else {throw Failure.unavailable}
        if engine.microsoft {
            guard bundle.bundleIdentifier=="com.microsoft.Word",
                  Self.signed(app,team:"UBF8T346G9",identifier:"com.microsoft.Word") else {throw Failure.unavailable}
            proc.executableURL=URL(fileURLWithPath:"/usr/bin/osascript")
            proc.arguments=["-e",Self.script,folder.path,input.lastPathComponent,engine.rawValue]
        }else {
            let exe=app.appendingPathComponent("Contents/MacOS/wpscli")
            guard bundle.bundleIdentifier=="com.kingsoft.wpsoffice.mac",
                  Self.signed(exe,team:"YK4WKE5WAM",identifier:"wpscli") else {throw Failure.unavailable}
            proc.executableURL=exe
            proc.arguments=["word2pdf",input.path,"-o",output.path]
        }
        // Never emit paths, document names or Office diagnostics to a log.
        let log=folder.appendingPathComponent("reply")
        guard FileManager.default.createFile(atPath:log.path,contents:nil,attributes:[.posixPermissions:0o600]) else {throw failure}
        let handle=try FileHandle(forUpdating:log)
        defer {try? handle.close()}
        // Unlink before launch. Only this anonymous descriptor holds the
        // bounded response, and Word is never passed a destination to write.
        try FileManager.default.removeItem(at:log)
        proc.standardInput=FileHandle.nullDevice
        proc.standardOutput=handle
        proc.standardError=handle
        let done=DispatchSemaphore(value:0)
        proc.terminationHandler={_ in done.signal()}
        try activity.check()
        activity.advance(.office)
        do {try proc.run()}catch{throw failure}
        let deadline=DispatchTime.now()+70
        var signalled=false
        while done.wait(timeout:.now()+0.2) == .timedOut {
            if activity.cancelled && !signalled {
                signalled=true
                // Allow the AppleScript error handler to close its own document.
                // The WPS helper is our child, never the user's WPS application.
                if engine.microsoft {
                    _=FileManager.default.createFile(atPath:folder.appendingPathComponent("cancel").path,contents:Data(),
                                                    attributes:[.posixPermissions:0o600])
                } else if proc.isRunning {proc.terminate()}
            }
            if DispatchTime.now()>=deadline {
                if proc.isRunning {proc.terminate()}
                _=done.wait(timeout:.now()+1)
                throw Failure.timeout
            }
        }
        try activity.check()
        guard try handle.seekToEnd()<=4*1024*1024 else {throw Failure.large}
        try handle.seek(toOffset:0)
        let report=String(decoding:try handle.readToEnd() ?? Data(),as:UTF8.self)
        guard proc.terminationStatus==0 else {
            if engine.microsoft && report.contains("-1743"){throw Failure.denied}
            throw failure
        }
        let version=bundle.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String
        guard engine.microsoft else {return (nil,version,nil)}
        let parts=report.trimmingCharacters(in:.whitespacesAndNewlines).components(separatedBy:input.lastPathComponent)
        guard let n=Int(parts[0]) else {throw Failure.word}
        guard (1...250).contains(n) else {throw Failure.large}
        if parts.count==1 {return (n,version,nil)}
        guard engine == .word,parts.count==n+2,parts.last=="end" else {throw Failure.word}
        let body=Array(parts.dropFirst().dropLast())
        guard body.reduce(0,{$0+$1.utf16.count})<=500000 else {throw Failure.large}
        return (n,version,body)
    }
#endif
    static func extract(_ bytes:Data,activity:Activity?=nil)throws->[Page]{
        try activity?.check()
        guard bytes.count<=limit,bytes.starts(with:Data("%PDF-".utf8)),
              let pdf=PDFDocument(data:bytes),!pdf.isEncrypted,!pdf.isLocked,pdf.pageCount>0 else {throw Failure.invalid}
        guard pdf.pageCount<=250 else {throw Failure.large}
        var pages=[Page](),total=0,lineCount=0
        for i in 0..<pdf.pageCount{
            try activity?.check()
            activity?.advance(.reading,i+1,pdf.pageCount)
            let page:Page=try autoreleasepool {
                guard let page=pdf.page(at:i),page.rotation==0 else {throw Failure.invalid}
                let bounds=page.bounds(for:.cropBox)
                guard bounds.width>0,bounds.height>0 else {throw Failure.invalid}
                let n=page.numberOfCharacters
                total+=n
                guard total<=500000 else {throw Failure.large}
                var rows=[Line]()
                if n>0,let selection=page.selection(for:NSRange(location:0,length:n)){
                    // Ask PDFKit for one attributed backing string per page. Slicing
                    // by the line's ranges avoids allocating another rich string for
                    // every visual fragment of a table.
                    let rich=page.attributedString
                    for row in selection.selectionsByLine(){
                        if lineCount%128==0 {try activity?.check()}
                        guard let s=row.string,!s.isEmpty else {continue}
                        lineCount+=1
                        guard lineCount<=30000 else {throw Failure.large}
                        let r=row.bounds(for:page)
                        guard !r.isNull,!r.isInfinite else {continue}
                        var names=Set<String>()
                        if let rich {
                            for j in 0..<row.numberOfTextRanges(on:page) {
                                let span=row.range(at:j,on:page)
                                guard span.location>=0,span.location<=rich.length,
                                      span.length<=rich.length-span.location else {continue}
                                rich.enumerateAttribute(.font,in:span,options:[]){font,_,_ in
                                    if let name=(font as? NSFont)?.fontName{names.insert(name)}
                                }
                            }
                        }
                        rows.append(Line(text:s,x:r.minX-bounds.minX,y:bounds.maxY-r.maxY,width:r.width,height:r.height,fonts:names.sorted()))
                    }
                }
                return Page(number:i+1,width:bounds.width,height:bounds.height,text:page.string ?? "",lines:rows)
            }
            pages.append(page)
        }
        return pages
    }
    // Rasterize only the page explicitly requested. No PDF links, scripts
    // or attachments reach the web view. Bound the bitmap even on large paper.
    static func thumbnail(_ bytes:Data, number:Int)throws->Data {
        guard let provider=CGDataProvider(data:bytes as CFData),let document=CGPDFDocument(provider),
              number>0,number<=document.numberOfPages,let page=document.page(at:number) else {throw Failure.invalid}
        let box=page.getBoxRect(.cropBox)
        guard page.rotationAngle==0,!box.isEmpty,!box.isInfinite,
              [box.origin.x,box.origin.y,box.width,box.height].allSatisfy(\.isFinite),
              box.width>0,box.height>0 else {throw Failure.invalid}
        let scale=min(2.5,1800/max(box.width,box.height))
        let w=Int((box.width*scale).rounded()),h=Int((box.height*scale).rounded())
        guard w>0,h>0,w<=1800,h<=1800,let canvas=CGContext(data:nil,width:w,height:h,bitsPerComponent:8,
               bytesPerRow:0,space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue)
              else {throw Failure.invalid}
        let area=CGRect(x:0,y:0,width:w,height:h)
        canvas.setFillColor(gray:1,alpha:1);canvas.fill(area)
        // getDrawingTransform may leave a small sheet at 1:1 in a larger
        // bitmap. Use the same unrotated crop coordinates as the report.
        let ratio=min(area.width/box.width,area.height/box.height)
        canvas.translateBy(x:area.midX-ratio*box.midX,y:area.midY-ratio*box.midY)
        canvas.scaleBy(x:ratio,y:ratio)
        canvas.drawPDFPage(page)
        let pixels=NSMutableData()
        guard let image=canvas.makeImage(),let destination=CGImageDestinationCreateWithData(pixels,UTType.png.identifier as CFString,1,nil)
             else {throw Failure.invalid}
        CGImageDestinationAddImage(destination,image,nil)
        guard CGImageDestinationFinalize(destination) else {throw Failure.invalid}
        return pixels as Data
    }
    // Called on a detached task only. An input change or page-count mismatch
    // invalidates the whole result. Nothing is ever registered as an outgoing file.
    func run(expected:String)throws->Result {
        try activity.check()
        activity.advance(.preparing)
        let initial=try Self.bytes(input)
        guard Self.digest(initial)==expected else {throw Failure.changed}
#if MAC_APP_STORE
        let data=initial
        let version:String?=nil
#else
        let output=engine == .pdf ? input:folder.appendingPathComponent("proof.pdf")
        var count:Int?,version:String?,ranges:[String]?
        if engine != .pdf {
            try activity.check()
            guard initial.starts(with:[0x50,0x4b,0x03,0x04]) else {throw Failure.invalid}
            (count,version,ranges)=try render(output)
            guard Self.digest(try Self.bytes(input))==expected else {throw Failure.changed}
        }
        try activity.check()
        if engine.microsoft {
            guard let count,(1...250).contains(count) else {throw Failure.large}
            activity.advance(.verifying)
            var info:[String:Any]=["format":"letter-word-count/v1","engine":"Microsoft Word",
                "source":"local-statistics","pageCount":count,"inputSHA256":expected,"version":version ?? ""]
            if let ranges {
                info["format"]="letter-layout/v1";info["source"]="local-ranges"
                info["platform"]="macOS";info["pagination"]="physical-pages"
                info["scope"]="body";info["includesText"]=true
                info["pages"]=ranges.enumerated().map{["number":$0.offset+1,"text":$0.element] as [String:Any]}
            }
            let json=try JSONSerialization.data(withJSONObject:info,options:[])
            return Result(report:String(decoding:json,as:UTF8.self),bytes:Data(),generated:false)
        }
        let data=engine == .pdf ? initial:try Self.bytes(output)
#endif
        let pages=try Self.extract(data,activity:activity)
        try activity.check()
        activity.advance(.verifying)
        let pdfDigest=Self.digest(data)
        if engine == .pdf {
            guard pdfDigest==expected,Self.digest(try Self.bytes(input))==expected else {throw Failure.changed}
        }
#if MAC_APP_STORE
        let label="PDF"
#else
        if let count,count != pages.count{throw Failure.count}
        let label=engine == .wps ? "WPS":"PDF"
#endif
        let result=Report(format:"letter-layout/v1",engine:label,source:engine == .pdf ? "PDFKit":"local-pdf",
                          platform:"macOS",pageCount:pages.count,pages:pages,version:version,
                          inputSHA256:expected,pdfSHA256:pdfDigest,includesText:true)
        let json=try JSONEncoder().encode(result)
        try activity.check()
        guard json.count<=24*1024*1024,let report=String(data:json,encoding:.utf8) else {throw Failure.large}
        return Result(report:report,bytes:data,generated:engine != .pdf)
    }
}
