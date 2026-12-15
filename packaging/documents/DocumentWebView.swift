import AppKit
import WebKit
import UniformTypeIdentifiers

/// Responder scoped to the user's attachment menu, never the general
/// pasteboard. AppKit alone decides whether a compatible device exists.
@MainActor final class DocumentWebView: WKWebView {
    typealias Received = (Data, Bool) -> Void
    private var receiver: CameraReceiver?
    private var contextOpen = false

    func captureMenu(_ menu:NSMenu,event:NSEvent,receive:@escaping Received) {
        disableCapture()
        receiver=CameraReceiver(receive)
        contextOpen=true
        defer { contextOpen=false }
        NSMenu.popUpContextMenu(menu,with:event,for:self)
    }
    func disableCapture() {
        receiver?.receive=nil
        receiver=nil;contextOpen=false
    }
    override func validRequestor(forSendType sendType:NSPasteboard.PasteboardType?,
                                 returnType:NSPasteboard.PasteboardType?) -> Any? {
        if contextOpen,let receiver,sendType==nil,let returnType, CameraReceiver.types.contains(returnType) {
            return receiver
        }
        return super.validRequestor(forSendType:sendType,returnType:returnType)
    }
}
@MainActor private final class CameraReceiver: NSObject, @preconcurrency NSServicesMenuRequestor {
    static let types:[NSPasteboard.PasteboardType] = [.pdf,.init(UTType.jpeg.identifier),.png,
        .init(UTType.heic.identifier),.init(UTType.heif.identifier),.tiff]
    var receive: DocumentWebView.Received?
    init(_ receive:@escaping DocumentWebView.Received){self.receive=receive}

    func readSelection(from pasteboard:NSPasteboard) -> Bool {
        guard let callback=receive, let type=pasteboard.availableType(from:Self.types),
              let bytes=pasteboard.data(forType:type), !bytes.isEmpty else {return false}
        receive=nil
        callback(bytes,type == .pdf)
        return true
    }
}
