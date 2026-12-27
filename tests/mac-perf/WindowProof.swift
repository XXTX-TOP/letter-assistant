// Companion to PreviewProbe.swift, compiled only for the hosted GUI check.
import Cocoa
import WebKit

// Hosted test only. WKWebView's synchronous hasMarkedText forwards to
// WebViewImpl::hasMarkedText(), a stub returning NO. Its asynchronous
// selector asks the web process. Probe availability; never infer from JS.
@objc private protocol HostedWebKitQuery {
    @objc(hasMarkedTextWithCompletionHandler:)
    func probeHasMarkedText(_ completion: @escaping @MainActor @Sendable (Bool) -> Void)
}

@MainActor final class WindowProof: NSObject, WKScriptMessageHandlerWithReply {
    let normal: NSRect = {
        guard let screen = NSScreen.main else { exit(6) }
        let size = screen.visibleFrame.size
        guard size.width >= 980, size.height >= 635 else { exit(6) }
        return NSRect(x: 0, y: 0, width: min(1280, floor(size.width)-20),
                      height: min(820, floor(size.height)-65))
    }()
    private let stages = ["normal", "narrow", "marked", "committed", "restored"]
    private var index = 0

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let web = message.webView, let win = web.window,
              win.contentView === web, let request = message.body as? [String: Any],
              let action = request["action"] as? String, index < stages.count else {
            replyHandler(nil, "unexpected window request"); return
        }
        let width: CGFloat = (1...3).contains(index) ? 840 : normal.width
        let size = NSSize(width: width, height: normal.height)
        if action == "resize", index == 1 || index == 4 {
            win.setContentSize(size)
            replyHandler(Int(width), nil)
            return
        }
        guard action == stages[index], web.bounds.size == size,
              let view = win.firstResponder as? NSView, view === web || view.isDescendant(of: web),
              view is NSTextInputClient,
              let boxes = request["boxes"] as? [[Double]], boxes.count == (index >= 3 ? 3 : 2),
              boxes.allSatisfy({ $0.count == 4 && $0.allSatisfy(\.isFinite) }) else {
            replyHandler(nil, "wrong size, stage or responder"); return
        }
        guard let query = (view as AnyObject).probeHasMarkedText else {
            // Keep recording the other checks. null fails the strict boolean check.
            snapshot(web, win, view, size, boxes, action, nil, replyHandler)
            return
        }
        query { [self] marked in
            guard win.firstResponder === view, win.contentView === web, web.bounds.size == size else {
                replyHandler(nil, "responder changed during marked query"); return
            }
            snapshot(web, win, view, size, boxes, action, marked, replyHandler)
        }
    }

    private func snapshot(_ web: WKWebView, _ win: NSWindow, _ view: NSView, _ size: NSSize,
                          _ boxes: [[Double]], _ action: String, _ marked: Bool?,
                          _ replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        let width = size.width
        let config = WKSnapshotConfiguration()
        config.rect = web.bounds
        config.afterScreenUpdates = true
        let name = action + ".png"
        web.takeSnapshot(with: config) { image, error in
            guard let image, error == nil, let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil),
                  min(cg.width, cg.height) > 0 else {
                replyHandler(nil, "WebView snapshot unavailable"); return
            }
            let bitmap = NSBitmapImageRep(cgImage: cg)
            let url = URL(fileURLWithPath: CommandLine.arguments[3]).deletingLastPathComponent().appendingPathComponent(name)
            do {
                guard let png = bitmap.representation(using: .png, properties: [:]) else {
                    replyHandler(nil, "PNG unavailable"); return
                }
                try png.write(to: url, options: .atomic)
            } catch { replyHandler(nil, "PNG write failed"); return }
            let ink = boxes.map { Self.ink(cg, size, $0) }
            let visible = win.isVisible && !win.isMiniaturized && win.occlusionState.contains(.visible)
                && win.screen?.visibleFrame.contains(win.frame) == true && web.bounds.size == size
                && web.visibleRect.contains(web.bounds) && win.firstResponder === view
                && cg.width >= Int(width) && cg.height >= Int(size.height)
                && abs(Double(cg.width) * size.height / width - Double(cg.height)) < 2
                && ink.prefix(2).allSatisfy { $0 >= 10 } && ink.dropFirst(2).allSatisfy { $0 >= 3 }
            self.index += 1
            replyHandler(["png": name, "pixels": [cg.width, cg.height], "ink": ink,
                          "marked": marked as Any? ?? NSNull(),
                          "markedRead": marked == nil ? "unavailable" : "WebKit.async",
                          "visible": visible, "width": Int(width),
                          "height": Int(size.height)] as [String: Any], nil)
        }
    }

    // Inspect only the DOM text regions and final committed glyph, in top-left WebKit coordinates.
    // A bright or transparent placeholder, a border or a lone caret is not proof.
    private static func ink(_ image: CGImage, _ size: CGSize, _ box: [Double]) -> Int {
        let rect = CGRect(x: box[0], y: box[1], width: box[2], height: box[3])
        guard rect.width >= 4, rect.height >= 4, CGRect(origin: .zero, size: size).contains(rect),
              let crop = image.cropping(to: rect.applying(CGAffineTransform(
                scaleX: CGFloat(image.width)/size.width, y: CGFloat(image.height)/size.height)).integral)
        else { return 0 }
        let w = crop.width, h = crop.height
        var bytes = [UInt8](repeating: 255, count: w*h)
        return bytes.withUnsafeMutableBytes { raw in
            guard let ctx = CGContext(data: raw.baseAddress, width: w, height: h, bitsPerComponent: 8,
                bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
            else { return 0 }
            ctx.draw(crop, in: CGRect(x: 0, y: 0, width: w, height: h))
            var columns = 0
            for x in 0..<w {
                var low = 255, high = 0
                for y in 0..<h {
                    let pixel = Int(raw[y*w+x])
                    low = min(low, pixel)
                    high = max(high, pixel)
                }
                if high - low > 45 { columns += 1 }
            }
            return columns
        }
    }
}
