#if LETTER_BODY_PROOF && LETTER_TEST_FIXTURES && PREVIEW_TEXTKIT
import AppKit
import WebKit

/// Exercise the real sheet and NSMenu routing on the disposable GUI host.
/// No production tool runs. Menu actions only record fixture identifiers.
@MainActor final class NativeReviewProof: NSObject {
    typealias Tool = DocumentReviewCenter.Tool
    private let center = DocumentReviewCenter()
    private let menu = NSMenu(title:"本机工具")
    private var items: [Tool:NSMenuItem] = [:]
    private var received = [String]()

    @objc private func record(_ sender: NSMenuItem) {
        received.append(sender.identifier?.rawValue ?? "unexpected")
    }
    @objc private func unexpected(_ sender: NSMenuItem) { received.append("replacement") }

    private func buttons(in view: NSView) -> [NSButton] {
        if let button = view as? NSButton { return [button] }
        return view.subviews.flatMap { buttons(in:$0) }
    }

    func exercise(_ op: String, web: WKWebView, owner: NSWindow) -> Bool {
        if items.isEmpty {
            guard let page = web.url else { return false }
            menu.autoenablesItems = false
            for tool in Tool.allCases {
                let item = menu.addItem(withTitle:tool.rawValue, action:#selector(record(_:)), keyEquivalent:"")
                item.target = self
                item.identifier = .init(tool.rawValue)
                item.isEnabled = tool != .speech
                items[tool] = item
            }
            center.install(in:menu, owner:owner, web:web, page:page, items:items)
        }
        guard let entry = menu.items.first, entry.target === center, entry.title == "文档审阅中心…" else { return false }
        switch op {
        case "review-open", "review-modal":
            guard center.validateMenuItem(entry), owner.attachedSheet == nil else { return false }
            menu.performActionForItem(at:0)
            return !center.validateMenuItem(entry)
        case "review-closed": return owner.attachedSheet == nil
        case "review-settled": return center.validateMenuItem(entry)
        case "review-no-action": return received.isEmpty
        case "review-once": return received == ["pdf"]
        case "review-restored":
            guard let view = owner.firstResponder as? NSView else { return false }
            return view === web || view.isDescendant(of:web)
        default: break
        }
        guard let sheet = owner.attachedSheet, sheet.title == "文档审阅中心",
              sheet.isVisible, let root = sheet.contentView, !center.validateMenuItem(entry) else { return false }
        root.layoutSubtreeIfNeeded()
        let controls = buttons(in:root)
        func button(_ tool: Tool) -> NSButton? {
            controls.first { $0.identifier?.rawValue == tool.rawValue }
        }
        switch op {
        case "review-visible":
            return controls.count == Tool.allCases.count + 1
        case "review-layout":
            var regions = [NSRect]()
            for tool in Tool.allCases {
                guard let control = button(tool), !control.isHiddenOrHasHiddenAncestor,
                      control.isEnabled == (tool != .speech) else { return false }
                let box = control.convert(control.bounds, to:root)
                guard box.width >= 86, box.height >= 20, root.bounds.contains(box),
                      !regions.contains(where: { $0.intersects(box) }) else {
                    print("Review geometry failure", tool.rawValue, box, root.bounds)
                    return false
                }
                regions.append(box)
            }
            return regions.count == 12 && received.isEmpty
        case "review-cancel":
            guard let close = controls.first(where: { $0.keyEquivalent == "\u{1b}" }) else { return false }
            close.performClick(nil)
        case "review-stale":
            guard let target = button(.ocr), target.isEnabled else { return false }
            target.performClick(nil)
            // AppKit is still dismissing the sheet. Swap the command before
            // the next run-loop turn and require revalidation to reject it.
            items[.ocr]?.action = #selector(unexpected(_:))
        case "review-disabled":
            guard let target = button(.kind), target.isEnabled else { return false }
            target.performClick(nil)
            items[.kind]?.isEnabled = false
        case "review-cleared":
            guard let target = button(.ai), target.isEnabled else { return false }
            target.performClick(nil)
        case "review-invalidated":
            guard let target = button(.pdf), target.isEnabled else { return false }
            target.performClick(nil)
            // Invalidate during dismissal, without closing the fixture window.
            center.invalidate()
        case "review-pdf":
            guard let target = button(.pdf), target.isEnabled else { return false }
            target.performClick(nil)
            // Deliver a duplicate event for the same control, even if detached.
            guard let action = target.action else { return false }
            _ = target.sendAction(action, to:target.target)
        default: return false
        }
        return true
    }
}
#endif
