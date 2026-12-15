    // Only mac-probe.py inserts this into a disposable build of LetterApp.
#if LETTER_TEST_FIXTURES
    private enum ProbeError:Error {case invalid}
    private var probeStarted=false
    private var probeFontPrompt=false
    private var probePDFResult:(ok:Bool,end:UInt64)?
    private static func probeURL(_ ext:String)->URL {
        Bundle.main.bundleURL.deletingLastPathComponent()
            .appendingPathComponent("sample."+ext)
    }
    private func probeJS(_ code:String,_ args:[String:Any]=[:])async throws->[String:Any] {
        try await withCheckedThrowingContinuation { continuation in
            web.callAsyncJavaScript(code,arguments:args,in:nil,in:.page) { result in
                guard case .success(let value)=result,let object=value as? [String:Any] else {
                    continuation.resume(throwing:ProbeError.invalid);return
                }
                continuation.resume(returning:object)
            }
        }
    }
    private func probeMemory()throws->[String:UInt64] {
        var info=task_vm_info_data_t()
        let words=MemoryLayout.size(ofValue:info)/MemoryLayout<integer_t>.size
        var count=mach_msg_type_number_t(words)
        let result=withUnsafeMutablePointer(to:&info) { ptr in
            ptr.withMemoryRebound(to:integer_t.self,capacity:words) {
                task_info(mach_task_self_,task_flavor_t(TASK_VM_INFO),$0,&count)
            }
        }
        guard result==KERN_SUCCESS,info.resident_size>0,info.phys_footprint>0 else {throw ProbeError.invalid}
        return ["rss_bytes":info.resident_size,"physical_footprint_bytes":info.phys_footprint]
    }
    private func probeWidth()throws->Double {
        guard let url=Bundle.main.url(forResource:"LetterFang",withExtension:"ttf"),
              let provider=CGDataProvider(url:url as CFURL),let font=CGFont(provider) else {throw ProbeError.invalid}
        let face=CTFontCreateWithGraphicsFont(font,14,nil,nil)
        let line=NSAttributedString(string:"0001项请核实现场情况。",
            attributes:[NSAttributedString.Key(kCTFontAttributeName as String):face])
        return CTLineGetTypographicBounds(CTLineCreateWithAttributedString(line),nil,nil,nil)
    }
    // Inspect the page font dictionaries, including the CID descendants.
    // The count is references per page, not the number of unique font files.
    private func probePDF()throws->[String:Any] {
        let url=Self.probeURL("pdf")
        guard let pdf=CGPDFDocument(url as CFURL),let text=PDFDocument(url:url),
              pdf.numberOfPages==10,text.pageCount==10 else {throw ProbeError.invalid}
        var refs=0,embedded=0,pagesWithFonts=0,searchable=0
        var families=Set<String>(),body=""
        for number in 1...pdf.numberOfPages {
            guard let page=pdf.page(at:number) else {throw ProbeError.invalid}
            let size=page.getBoxRect(.mediaBox).size
            guard abs(size.width-595)<1.1,abs(size.height-842)<1.1 else {throw ProbeError.invalid}
            let words=(text.page(at:number-1)?.string ?? "").filter{!$0.isWhitespace}
            if !words.isEmpty {searchable+=1}
            body+=words
            var resources:CGPDFDictionaryRef?,fonts:CGPDFDictionaryRef?
            guard let pageInfo=page.dictionary,CGPDFDictionaryGetDictionary(pageInfo,"Resources",&resources),let resources,
                  CGPDFDictionaryGetDictionary(resources,"Font",&fonts),let fonts else {continue}
            pagesWithFonts+=1
            CGPDFDictionaryApplyBlock(fonts,{ _,object,_ in
                refs+=1
                var dict:CGPDFDictionaryRef?,descriptor:CGPDFDictionaryRef?,descendants:CGPDFArrayRef?
                guard CGPDFObjectGetValue(object,.dictionary,&dict),var font=dict else {return true}
                var base:UnsafePointer<CChar>?
                if CGPDFDictionaryGetName(font,"BaseFont",&base),let base {
                    let raw=String(cString:base).lowercased().filter{$0.isLetter}
                    let approved=["letterfang","lettersong","simsun","fangsong","calibri","pingfang","helvetica"]
                    families.insert(approved.first{raw.contains($0)} ?? "other")
                }
                if CGPDFDictionaryGetArray(font,"DescendantFonts",&descendants),let descendants {
                    guard CGPDFArrayGetDictionary(descendants,0,&dict),let child=dict else {return true}
                    font=child
                }
                if CGPDFDictionaryGetDictionary(font,"FontDescriptor",&descriptor),let descriptor,
                   ["FontFile","FontFile2","FontFile3"].contains(where:{ key in
                       key.withCString { CGPDFDictionaryGetStream(descriptor,$0,nil) }
                   }) {
                    embedded+=1
                }
                return true
            },nil)
        }
        let markers=(1...250).filter{body.contains(String(format:"%04d",$0)+"项请核实现场情况。")}.count
        return ["pages":pdf.numberOfPages,"size_points":[595,842],"searchable_pages":searchable,
                "extracted_body_rows":markers,"page_font_references":refs,"pages_with_font_resources":pagesWithFonts,
                "page_font_references_with_font_file":embedded,"font_families":families.sorted()]
    }
    func webView(_ view:WKWebView,didFinish navigation:WKNavigation!) {
        guard !probeStarted,view===web,transfers.acceptsPage(view.url) else {exit(10)}
        probeStarted=true
        Task { @MainActor in
            var step="startup"
            do {
                while self.startup != nil {try await Task.sleep(nanoseconds:10_000_000)}
                let fonts=try await self.probeJS(#"""
                    await songReady;await document.fonts.ready;
                    if(projectUI.active||pending||!webkit.messageHandlers.fileStream)throw Error();
                    return {original_fang:personalFonts.hasOriginalFang(),native_song_bytes:!!nativeSong,
                            original_song_preview:!!originalFace};
                    """#)
                try await Task.sleep(nanoseconds:500_000_000)
                let idle=try self.probeMemory()
                step="preview"
                let fixture=try await self.probeJS(#"""
                    const rows=Array.from({length:250},(_,i)=>String(i+1).padStart(4,'0')+'项请核实现场情况。');
                    const d={...defaults(),version:1,template:'legacy',level:'普通',sync:true,embed:true,blocks:[],
                        subject:'关于开展现场复核的函（性能测试）',body:rows.join('\n'),seq:'001',
                        to:'示例项目管理中心',org:'示例物业管理有限公司',branch:'示例分公司',
                        stem:'TEST/QA',date:'2026-01-21',signDate:'2026-01-21'};
                    restore(d);revision++;remember();
                    await document.fonts.ready;render('body');
                    const pages=$('sheets').querySelectorAll('.paper').length;
                    const shown=[...$('sheets').querySelectorAll('[data-offset]')].map(p=>p.textContent).join('');
                    if(pages!==10||shown!==rows.join('')||reviewLayout(model()).length||
                       !model().embed||!$('entry').checkValidity())throw Error();
                    const canvas=document.createElement('canvas').getContext('2d');
                    canvas.font='14pt "Letter Fang"';
                    return {preview_pages:pages,paragraphs:rows.length,webkit_width_pt:canvas.measureText(rows[0]).width*72/96};
                    """#)
                step="word"
                let word=try await self.probeJS(#"""
                    const saved=wordSession.saved,send=saveInChunks;
                    let text=0,resumes=0,done,worker=false;
                    const receipt=new Promise((resolve,reject)=>done=ok=>ok?resolve(performance.now()):reject(Error()));
                    wordSession.saved=(id,ok,result)=>{worker=exportThread.running;saved(id,ok,result);done(ok)};
                    saveInChunks=(bridge,...args)=>send({postMessage:packet=>{
                        if(packet.op==='part')text++;
                        if(packet.op==='resumeText')resumes++;
                        return bridge.postMessage(packet);
                    }},...args);
                    try {
                        const start=performance.now();
                        $('export').click();
                        const committed=await receipt;
                        await filing.flush();
                        if(filing.failures.size||filing.pending)throw Error();
                        return {click_to_save_ms:committed-start,click_to_archive_ms:performance.now()-start,
                                text_chunks:text,resume_count:resumes,worker_active_at_save:worker};
                    } finally {wordSession.saved=saved;saveInChunks=send}
                    """#)
                step="pdf"
                let start=DispatchTime.now().uptimeNanoseconds
                _=try await self.probeJS(#"""
                    window.probePDFParts=0;
                    const append=filing.pdfData;
                    filing.pdfData=(...p)=>{window.probePDFParts++;return append(...p)};
                    $('printPdf').click();return {};
                    """#)
                while self.probePDFResult==nil {try await Task.sleep(nanoseconds:10_000_000)}
                guard let end=self.probePDFResult,end.ok else {throw ProbeError.invalid}
                try await Task.sleep(nanoseconds:500_000_000)
                let after=try self.probeMemory()
                step="archive"
                var files=[[String:Any]]()
                for (format,ext) in [("Word","docx"),("PDF","pdf")] {
                    let bytes=try Data(contentsOf:Self.probeURL(ext),options:.mappedIfSafe)
                    let sha=SHA256.hash(data:bytes).map{String(format:"%02x",$0)}.joined()
                    files.append(["format":format,"sha":sha,"size":bytes.count])
                }
                let archive=try await self.probeJS(#"""
                    await filing.flush();
                    const rows=await filing.summary();
                    if(rows.length!==2||!rows[0].family||rows[0].family!==rows[1].family||
                       filing.failures.size||filing.printing||pdfPosition)throw Error();
                    for(const file of files){
                        const item=rows.find(r=>r.output===file.format&&r.mode==='saved'&&r.sha===file.sha);
                        if(!item||item.bytes!==file.size||(await filing.checked(item.sha)).size!==item.bytes||
                           (await filing.draft(item)).body!==$('body').value)throw Error();
                    }
                    return {verified_outputs:rows.length,pdf_text_chunks:window.probePDFParts};
                    """#,["files":files])
                step="validation"
                var pdf=try self.probePDF()
                pdf["request_to_restored_ms"]=Double(end.end-start)/1_000_000
                let engine=Bundle(for:WKWebView.self)
                let report:[String:Any]=["fixture":fixture,"word":word,"pdf":pdf,"archive":archive,
                    "idle_before_input":idle,"idle_after_exports":after,"font_sources":fonts,
                    "confirmed_letter_song_fallback":self.probeFontPrompt,"core_text_width_pt":try self.probeWidth(),
                    "webkit_build":engine.object(forInfoDictionaryKey:"CFBundleVersion") as? String ?? "unknown",
                    "backing_scale":self.window.backingScaleFactor,"thermal_state":ProcessInfo.processInfo.thermalState.rawValue]
                let json=try JSONSerialization.data(withJSONObject:report,options:[.sortedKeys])
                print("LETTER_PROBE",String(decoding:json,as:UTF8.self))
                fflush(stdout);exit(0)
            } catch {
                print("LETTER_PROBE_FAILED",step)
                fflush(stdout);exit(11)
            }
        }
    }
#endif
