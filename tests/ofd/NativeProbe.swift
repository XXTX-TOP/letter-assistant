import Cocoa
import WebKit

@main
struct OFDProbe {
    @MainActor static func main() {
        let app=NSApplication.shared
        app.setActivationPolicy(.accessory)
        app.finishLaunching()
        let view=OfflineOFDReader()
        view.show()
        guard let win=app.windows.first(where:{$0.title.contains("OFD 本地阅读器")}),let web=win.contentView as? WKWebView else {fatalError("OFD reader window not opened")}
        let cutoff=Date().addingTimeInterval(30)
        while web.isLoading || web.url==nil {
            if Date()>cutoff {fatalError("Local viewer did not load")}
            RunLoop.current.run(until:Date().addingTimeInterval(0.05))
        }
        func eval(_ script:String)->Any? {
            var finished=false
            var value:Any?
            var problem:Error?
            web.evaluateJavaScript(script){v,e in value=v;problem=e;finished=true}
            let end=Date().addingTimeInterval(20)
            while !finished && Date()<end {RunLoop.current.run(until:Date().addingTimeInterval(0.05))}
            guard finished,problem==nil else {fatalError("WebKit evaluation failed: \(String(describing:problem))")}
            return value
        }
        guard (eval("typeof OFDRWViewer === 'object' && !!document.querySelector('#file')") as? Bool)==true else {fatalError("Offline engine did not initialize")}
        let fixture=URL(fileURLWithPath:CommandLine.arguments[1])
        let encoded=try! Data(contentsOf:fixture).base64EncodedString()
        _=eval("""
        (()=>{const f=new File([Uint8Array.from(atob('\(encoded)'),c=>c.charCodeAt(0))],'fixture.ofd',{type:'application/ofd'});const d=new DataTransfer();d.items.add(f);const input=document.querySelector('#file');input.files=d.files;input.dispatchEvent(new Event('change'));return true})()
        """)
        let end=Date().addingTimeInterval(45)
        while Date()<end {
            let success=eval("document.querySelector('#page').textContent==='1 / 2'&&!document.querySelector('#paper').hidden&&!document.querySelector('#file').disabled") as? Bool
            if success==true {print("PASS native Mac WKWebView actual OFD two-page rendering");win.close();return}
            if let status=eval("document.querySelector('#status').textContent") as? String,status.contains("无法阅读") {fatalError(status)}
            RunLoop.current.run(until:Date().addingTimeInterval(0.2))
        }
        fatalError("OFD rendering timed out")
    }
}
