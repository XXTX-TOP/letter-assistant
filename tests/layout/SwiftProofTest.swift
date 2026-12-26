import AppKit
import CryptoKit
import PDFKit
import WebKit

// The hosted test needs neither a document from disk nor an Office installation.
// Use a standard PDF font and deterministic page geometry. Comments span two
// full binary chunks so the replacement text channel has only a short tail.
private func fixture(pages:Int=2,rotation:Int=0,padded:Bool=false)->Data {
    let pad=padded ? String(repeating:"%"+String(repeating:"x",count:62)+"\n",count:2*NativeWriter.maxChunk/64):""
    let left="BT /F1 16 Tf 65 740 Td (ProofAlpha) Tj 0 -48 Td (ProofBeta) Tj ET\n"+pad
    let right="BT /F1 16 Tf 78 680 Td (ProofGamma) Tj ET\n"
    func stream(_ body:String)->String {"<< /Length \(body.utf8.count) >>\nstream\n\(body)endstream"}
    let ids=(0..<pages).map{"\($0+6) 0 R"}.joined(separator:" ")
    var objects=["<< /Type /Catalog /Pages 2 0 R >>",
                 "<< /Type /Pages /Kids [\(ids)] /Count \(pages) >>",
                 "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
                 stream(left),stream(right)]
    for i in 0..<pages {
        let box=i==0 ? "/MediaBox [0 0 595 842]":"/MediaBox [0 0 600 800] /CropBox [30 40 530 740]"
        objects.append("<< /Type /Page /Parent 2 0 R \(box) /Rotate \(rotation) /Resources << /Font << /F1 3 0 R >> >> /Contents \(i==0 ? 4:5) 0 R >>")
    }
    var data=Data("%PDF-1.4\n".utf8),table="xref\n0 \(objects.count+1)\n0000000000 65535 f \n"
    for (i,object) in objects.enumerated() {
        table+=String(format:"%010d 00000 n \n",data.count)
        data.append(Data("\(i+1) 0 obj\n\(object)\nendobj\n".utf8))
    }
    let trailer="trailer\n<< /Root 1 0 R /Size \(objects.count+1) >>\nstartxref\n\(data.count)\n%%EOF\n"
    data.append(Data((table+trailer).utf8))
    return data
}

private enum Check:Error {case invalid,layout,staging,report}
private func digest(_ bytes:Data)->String {
    SHA256.hash(data:bytes).map{String(format:"%02x",$0)}.joined()
}
private func reject(_ failure:LayoutProof.Failure,_ operation:()throws->Void)throws {
    do {try operation();throw Check.invalid}
    catch let error as LayoutProof.Failure where error==failure {}
}

private func boundaries(_ folder:URL)throws {
    print("Check invalid, rotated and large PDFs")
    try reject(.invalid){_=try LayoutProof.extract(Data("not a document".utf8))}
    try reject(.invalid){_=try LayoutProof.extract(fixture(rotation:90))}
    try reject(.large){_=try LayoutProof.extract(fixture(pages:251))}
    print("Check actual page bitmap bounds")
    let sample=fixture()
    // A valid PNG with a tiny page floating in the center isn't usable.
    // At x=65/595, ProofAlpha should draw inside the first 20% of the page.
    let view=try LayoutProof.thumbnail(sample,number:1)
    guard let source=CGImageSourceCreateWithData(view as CFData,nil),
          let raster=CGImageSourceCreateImageAtIndex(source,0,nil),
          raster.height==1800 else {throw Check.layout}
    var gray=[UInt8](repeating:255,count:595*842)
    let inPlace=gray.withUnsafeMutableBytes{ pixels->Bool in
        guard let ctx=CGContext(data:pixels.baseAddress,width:595,height:842,bitsPerComponent:8,bytesPerRow:595,
                               space:CGColorSpaceCreateDeviceGray(),bitmapInfo:CGImageAlphaInfo.none.rawValue) else {return false}
        ctx.draw(raster,in:CGRect(x:0,y:0,width:595,height:842))
        return true
    }
    guard inPlace, (0..<842).contains(where:{ y in gray[(y*595+60)..<(y*595+118)].contains{$0<150} }) else {throw Check.layout}
    try reject(.invalid){_=try LayoutProof.thumbnail(fixture(rotation:90),number:1)}
    print("Check locked PDF")
    guard let locked=PDFDocument(data:sample)?.dataRepresentation(options:[
        PDFDocumentWriteOption.userPasswordOption:"fixture-open",PDFDocumentWriteOption.ownerPasswordOption:"fixture-owner"
    ]),PDFDocument(data:locked)?.isLocked==true else {throw Check.invalid}
    try reject(.invalid){_=try LayoutProof.extract(locked)}
    // A document can open without a password and still be encrypted.
    print("Check encrypted PDF without an opening password")
    guard let restricted=PDFDocument(data:sample)?.dataRepresentation(options:[
        PDFDocumentWriteOption.userPasswordOption:"",PDFDocumentWriteOption.ownerPasswordOption:"fixture-owner"
    ]),PDFDocument(data:restricted)?.isEncrypted==true else {throw Check.invalid}
    try reject(.invalid){_=try LayoutProof.extract(restricted)}
    let fm=FileManager.default
    print("Check scratch folder")
    let outside=folder.appendingPathComponent("untouched.pdf")
    try sample.write(to:outside,options:.withoutOverwriting)
    let cancelled=try LayoutProof(.pdf,workingRoot:folder)
    try sample.write(to:cancelled.input,options:.withoutOverwriting)
    cancelled.activity.advance(.reading,1,2)
    let status=cancelled.activity.snapshot()
    guard Set(status.keys)==["phase","done","total","cancelled"],status["phase"] as? String=="reading",
          status["done"] as? Int==1,status["total"] as? Int==2 else {throw Check.report}
    cancelled.activity.cancel()
    try reject(.cancelled){_=try cancelled.run(expected:digest(sample))}
    try reject(.cancelled){_=try LayoutProof.extract(sample,activity:cancelled.activity)}
    let owned=cancelled.input.deletingLastPathComponent(),moved=folder.appendingPathComponent("moved-synthetic")
    try fm.moveItem(at:owned,to:moved)
    try fm.createDirectory(at:owned,withIntermediateDirectories:false)
    try reject(.cleanup){try cancelled.discard()}
    guard fm.fileExists(atPath:owned.path) else {throw Check.staging}
    try fm.removeItem(at:owned)
    try fm.moveItem(at:moved,to:owned)
    try cancelled.discard()
    guard !fm.fileExists(atPath:cancelled.input.deletingLastPathComponent().path) else {throw Check.staging}
    let temporary=try autoreleasepool { ()throws->URL in
        let trial=try LayoutProof(.pdf,workingRoot:folder)
        let path=trial.input.deletingLastPathComponent()
        let permissions=try fm.attributesOfItem(atPath:path.path)[.posixPermissions] as? NSNumber
        guard path.deletingLastPathComponent().path==folder.path,permissions?.intValue==0o700,
              path.pathExtension=="noindex",trial.input.pathExtension=="pdf" else {throw Check.staging}
        try sample.write(to:trial.input,options:.withoutOverwriting)
        try reject(.changed){_=try trial.run(expected:String(repeating:"0",count:64))}
        try fm.removeItem(at:trial.input)
        print("Check replaced input")
        try fm.createSymbolicLink(at:trial.input,withDestinationURL:outside)
        try reject(.invalid){_=try trial.run(expected:digest(sample))}
        return path
    }
    print("Check scratch cleanup")
    guard !fm.fileExists(atPath:temporary.path),try Data(contentsOf:outside)==sample else {throw Check.staging}
}

// Verify the report returned by the live bridge. Do not print document text,
// temporary filenames, transfer handles, JavaScript errors or hashes.
private func verify(_ json:String,source:Data)throws {
    let report=try JSONDecoder().decode(LayoutProof.Report.self,from:Data(json.utf8))
    let hash=digest(source)
    guard report.format=="letter-layout/v1",report.engine=="PDF",report.platform=="macOS",
          report.source=="PDFKit",report.includesText,report.inputSHA256==hash,report.pdfSHA256==hash,
          report.version==nil,report.pageCount==2,report.pages.map(\.number)==[1,2] else {throw Check.report}
    let first=report.pages[0],second=report.pages[1]
    guard first.width==595,first.height==842,second.width==500,second.height==700,
          first.text.contains("ProofAlpha"),first.text.contains("ProofBeta"),second.text.contains("ProofGamma"),
          let a=first.lines.first(where:{$0.text.contains("ProofAlpha")}),
          let b=first.lines.first(where:{$0.text.contains("ProofBeta")}),
          let c=second.lines.first(where:{$0.text.contains("ProofGamma")}),
          a.y<b.y,abs(a.x-65)<4,abs(c.x-48)<4,c.y>15,c.y<75,
          [a,b,c].allSatisfy({$0.width>0 && $0.height>0 && !$0.fonts.isEmpty && $0.fonts==Set($0.fonts).sorted()})
          else {throw Check.layout}
}

@main @MainActor final class SwiftProofTest:NSObject,WKNavigationDelegate {
    private var web:WKWebView!
    private var window:NSWindow!
    private let sample=fixture(padded:true)
    private let folder=FileManager.default.temporaryDirectory.resolvingSymlinksInPath()
    private func start()throws {
        guard sample.count>2*NativeWriter.maxChunk,sample.count<3*NativeWriter.maxChunk else {throw Check.invalid}
        try boundaries(folder)
        print("Check bridge ownership")
        let source=try String(contentsOfFile:"src/save-client.js",encoding:.utf8)
        let html="""
        <!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"
        content="default-src 'none'; script-src 'unsafe-inline'; connect-src letterfile:;">
        <script>\(source)</script>
        """
        let page=folder.appendingPathComponent("fixture.html")
        try Data(html.utf8).write(to:page,options:.withoutOverwriting)
        let files=NativeFiles(page,choose:{_,_ in exit(12)})
        guard files.acceptsPage(page),!files.acceptsPage(nil),
              !files.acceptsPage(folder.appendingPathComponent("other.html")),
              !files.acceptsPage(URL(string:"https://example.invalid/fixture.html")) else {throw Check.staging}
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.setURLSchemeHandler(files,forURLScheme:"letterfile")
        for name in ["layoutProof","fileStream"] {
            config.userContentController.addScriptMessageHandler(files,contentWorld:.page,name:name)
        }
        web=WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate=self
        window=NSWindow(contentRect:NSRect(x:0,y:0,width:320,height:160),styleMask:[],backing:.buffered,defer:false)
        window.contentView=web
        web.loadFileURL(page,allowingReadAccessTo:page)
    }
    func webView(_ view:WKWebView,didFinish navigation:WKNavigation!) {
        web.callAsyncJavaScript(#"""
            const wire=webkit.messageHandlers.layoutProof,save=webkit.messageHandlers.fileStream;
            async function reject(action) {
                try { await action() } catch (_) { return }
                throw Error('accepted');
            }
            const begin=size=>wire.postMessage({op:'begin',engine:'pdf',size});
            await reject(()=>begin(4));
            await reject(()=>begin(limit+1));
            await reject(()=>wire.postMessage({op:'begin',engine:'other',size:50}));
            const {id,progress}=await begin(50);
            if(!progress)throw Error('progress not available');
            const state=await wire.postMessage({op:'progress',id});
            if(state.phase!=='upload'||state.done!==0||state.total!==50||state.cancelled)throw Error('wrong stage');
            await reject(()=>save.postMessage({op:'progress',id}));
            await reject(()=>wire.postMessage({op:'progress',id:'wrong'}));
            await wire.postMessage({op:'part',id,index:0,data:'YQ=='});
            if((await wire.postMessage({op:'progress',id})).done!==1)throw Error('upload count');
            await reject(()=>begin(50));
            await reject(()=>save.postMessage({op:'cancel',id}));
            await reject(()=>wire.postMessage({op:'cancel',id:'wrong'}));
            if(!await wire.postMessage({op:'cancel',id}))throw Error();
            await reject(()=>wire.postMessage({op:'progress',id}));
            await reject(()=>wire.postMessage({op:'commit',id}));
            await reject(()=>fetch('letterfile://local/write/'+id+'/0',{method:'POST',body:new Uint8Array([0])}));
            const next=await begin(50);
            await reject(()=>wire.postMessage({op:'part',id:next.id,index:1,data:'YQ=='}));
            await reject(()=>wire.postMessage({op:'resumeText',id:next.id}));
            await reject(()=>streamNative(wire,new Blob(['not a PDF']),{engine:'pdf'}));
            const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
            const send=window.fetch.bind(window);
            // Queue both messages in the same turn. The stop request is valid
            // only for this proof, even after commit retires the upload token.
            const interrupted=await begin(bytes.length);
            for(let pos=0,i=0;pos<bytes.length;pos+=interrupted.chunk,i++){
                const packet=bytes.subarray(pos,pos+interrupted.chunk);
                const r=await send('letterfile://local/write/'+interrupted.id+'/'+i,{method:'POST',body:packet});
                if(!r.ok||Number(await r.text())!==pos+packet.length)throw Error('write failure');
            }
            const commit=wire.postMessage({op:'commit',id:interrupted.id}).then(()=>false,()=>true);
            if(!await wire.postMessage({op:'cancel',id:interrupted.id})||!await commit)throw Error('commit stop failure');
            await reject(()=>wire.postMessage({op:'progress',id:interrupted.id}));
            let direct=0,resume=0,tail=0,commits=0;
            window.fetch=async (...args)=>{
                const response=await send(...args);
                if(++direct===2){await response.text();throw Error('lost receipt')}
                return response;
            };
            const bridge={postMessage:packet=>{
                if(packet.op==='resumeText')resume++;
                if(packet.op==='part')tail++;
                if(packet.op==='commit')commits++;
                return wire.postMessage(packet);
            }};
            const result=await streamNative(bridge,new Blob([bytes],{type:'application/pdf'}),{engine:'pdf'});
            if(direct!==2||resume!==1||tail!==1||commits!==1||typeof result.report!=='string'||result.token)throw Error();
            if(!result.viewID)throw Error('no temporary page viewer');
            await reject(()=>wire.postMessage({op:'page',id:'not-current',number:1}));
            await reject(()=>wire.postMessage({op:'page',id:result.viewID,number:3}));
            const receipt=await wire.postMessage({op:'page',id:result.viewID,number:2});
            const position='letterfile://local/preview/'+receipt.token;
            const page=await send(position);
            const image=new Uint8Array(await page.arrayBuffer());
            if(!page.ok||image[0]!==137||image[1]!==80||image[2]!==78||image[3]!==71)throw Error('bad PNG');
            await reject(()=>send(position));
            await wire.postMessage({op:'release',id:result.viewID});
            await reject(()=>wire.postMessage({op:'page',id:result.viewID,number:1}));
            return result.report;
            """#,arguments:["encoded":sample.base64EncodedString(),"limit":LayoutProof.limit],in:nil,in:.page){ result in
            do {
                guard let report=try result.get() as? String else {throw Check.report}
                try verify(report,source:self.sample)
                let files=try FileManager.default.contentsOfDirectory(atPath:self.folder.path)
                guard !files.contains(where:{$0.hasPrefix("letter-proof-")||$0.hasSuffix(".partial")}) else {throw Check.staging}
                print("PDFKit layout, isolated input, bridge ownership, cancellation and binary recovery passed")
                exit(0)
            }catch let error as Check {print("Proof check failed",error);exit(5)}
             catch {print("Proof bridge or report failed");exit(6)}
        }
    }
    static func main(){
        let env=ProcessInfo.processInfo.environment
        guard env["GITHUB_ACTIONS"]=="true",((env["RUNNER_ENVIRONMENT"]=="github-hosted" && ["X64", "ARM64"].contains(env["RUNNER_ARCH"] ?? "")) ||
             (env["RUNNER_ENVIRONMENT"]=="self-hosted" && env["RUNNER_ARCH"]=="ARM64" &&
              env["LETTER_MAC_ISOLATED"]=="1" && env["GITHUB_REPOSITORY_ID"]=="1494600358")) else {exit(2)}
        let app=NSApplication.shared
        app.setActivationPolicy(.prohibited)
        let probe=SwiftProofTest()
        do {try probe.start()}
        catch let error as Check {print("Proof fixture failed",error);exit(4)}
        catch let error as LayoutProof.Failure {print("Proof safeguard",error.rawValue);exit(4)}
        catch {print("Proof fixture error",(error as NSError).domain,(error as NSError).code);exit(4)}
        DispatchQueue.main.asyncAfter(deadline:.now()+45){exit(3)}
        withExtendedLifetime(probe){app.run()}
    }
}
