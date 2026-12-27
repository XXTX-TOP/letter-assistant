import Cocoa

@main @MainActor struct IntegrityChecks {
    static let expectedABC="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    static func main(){
        let app=NSApplication.shared;app.setActivationPolicy(.accessory)
        Task{@MainActor in
            do{try await verify();print("Local CryptoKit SHA-256 vectors, mismatch, menu, cancellation, and path-free report passed");exit(0)}
            catch{print("File integrity fixture failed:",error);exit(1)}
        }
        DispatchQueue.main.asyncAfter(deadline:.now()+30){print("Integrity fixture timeout");exit(2)}
        app.run()
    }
    static func verify()async throws{
        let fm=FileManager.default
        let root=fm.temporaryDirectory.appendingPathComponent("letter-integrity-test-"+UUID().uuidString,isDirectory:true)
        try fm.createDirectory(at:root,withIntermediateDirectories:false)
        defer{try? fm.removeItem(at:root)}
        func write(_ name:String,_ data:Data)throws->URL{
            let file=root.appendingPathComponent(name);try data.write(to:file);return file
        }
        let empty=try write("空文件.txt",Data()),abc=try write("示例.txt",Data("abc".utf8))
        let million=try write("大样本.bin",Data(repeating:97,count:1_000_000))
        let first=try LocalFileIntegrity.calculate(empty)
        precondition(first.digest=="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855" && first.bytes==0)
        let result=try LocalFileIntegrity.calculate(abc)
        precondition(result.digest==expectedABC && result.bytes==3 && result.compare(expectedABC) == .matched)
        precondition(result.compare(nil) == .unverified)
        let upper=try LocalFileIntegrity.expected(" "+expectedABC.uppercased()+"\n")
        precondition(upper==expectedABC)
        let largeResult=try LocalFileIntegrity.calculate(million)
        precondition(largeResult.digest=="cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0")
        for invalid in ["SHA256: "+expectedABC,String(repeating:"g",count:64),"0123"]{
            do{_=try LocalFileIntegrity.expected(invalid);fatalError("invalid expected accepted")}
            catch{/* expected */}
        }
        let report=result.report(expectedABC)
        precondition(report.contains("结果：一致") && !report.contains(root.path) && report.contains("不证明签署者身份"))
        try Data("abd".utf8).write(to:abc)
        let changed=try LocalFileIntegrity.calculate(abc)
        precondition(changed.compare(expectedABC) == .mismatch && changed.digest != result.digest)
        do{_=try LocalFileIntegrity.calculate(abc,limit:2);fatalError("oversize accepted")}
        catch{/* expected */}
        let link=root.appendingPathComponent("跳转.txt");try fm.createSymbolicLink(at:link,withDestinationURL:abc)
        for invalid in [root,link,URL(string:"https://example.invalid/report.txt")!]{
            do{_=try LocalFileIntegrity.calculate(invalid);fatalError("invalid file accepted")}
            catch{/* expected */}
        }
        let preCancelled=Task.detached{
            while !Task.isCancelled{await Task.yield()}
            return try LocalFileIntegrity.calculate(million)
        }
        preCancelled.cancel()
        do{_=try await preCancelled.value;fatalError("cancelled task completed")}
        catch is CancellationError{}
        try Data("abc".utf8).write(to:abc)
        let owner=NSWindow(contentRect:NSRect(x:0,y:0,width:800,height:620),styleMask:[.titled,.closable],backing:.buffered,defer:false)
        owner.isReleasedWhenClosed=false;owner.orderFront(nil)
        var pick:URL?=nil
        let tool=NativeFileIntegrity(select:{_,done in done(pick)})
        let menu=NSMenu(),command=tool.add(to:menu,owner:owner)
        precondition(command.title=="本机文件完整性校验…" && NSApp.sendAction(command.action!,to:command.target,from:command))
        precondition(tool.isPresenting && owner.isVisible)
        tool.fixtureChoose?.performClick(nil)
        precondition(tool.fixtureStart?.isEnabled==false)
        pick=abc;tool.fixtureChoose?.performClick(nil)
        tool.fixtureExpected?.stringValue=expectedABC
        tool.fixtureStart?.performClick(nil)
        for _ in 0..<100 where tool.fixtureReport==nil{try await Task.sleep(nanoseconds:50_000_000)}
        let verified=tool.fixtureReport ?? ""
        precondition(verified.contains("结果：一致") && tool.fixtureCopyEnabled && !verified.contains(root.path))
        tool.fixtureExpected?.stringValue=String(repeating:"0",count:64)
        tool.fixtureStart?.performClick(nil)
        for _ in 0..<100 where tool.fixtureReport==nil{try await Task.sleep(nanoseconds:50_000_000)}
        precondition(tool.fixtureReport?.contains("结果：不一致")==true && tool.fixtureCopyEnabled)
        pick=million;tool.fixtureChoose?.performClick(nil)
        let start=tool.fixtureStart!,cancel=tool.fixtureCancel!
        precondition(NSApp.sendAction(start.action!,to:start.target,from:start))
        precondition(NSApp.sendAction(cancel.action!,to:cancel.target,from:cancel))
        try await Task.sleep(nanoseconds:300_000_000)
        precondition(tool.fixtureReport==nil && !tool.fixtureCopyEnabled)
        tool.stop();precondition(!tool.isPresenting)
        let unchanged=try Data(contentsOf:abc);precondition(unchanged==Data("abc".utf8))
        owner.close()
    }
}
