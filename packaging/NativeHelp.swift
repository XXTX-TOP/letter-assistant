import AppKit
#if MAC_APP_STORE

// Render signed local text without loading subresources. Only the two explicit
// links in signed metadata can open the browser, on a click in the native view.
@MainActor final class StoreInformation {
    enum Topic:String,CaseIterable {
        case privacy,support,notices
        var title:String {
            switch self {
            case .privacy:return "隐私政策"
            case .support:return "使用与支持"
            case .notices:return "第三方声明"
            }
        }
        var resource:String {
            switch self {
            case .privacy:return "Privacy"
            case .support:return "Support"
            case .notices:return "Notices"
            }
        }
    }
    private var panel:NSWindow?
    private let scroll=NSTextView.scrollableTextView()

    func show(_ topic:Topic) {
        let ext=topic == .notices ? "txt":"html"
        guard let url=Bundle.main.url(forResource:topic.resource,withExtension:ext),
              let source=try? String(contentsOf:url,encoding:.utf8),
              !source.isEmpty,let view=scroll.documentView as? NSTextView else {
            let alert=NSAlert()
            alert.messageText="无法打开《"+topic.title+"》"
            alert.informativeText="本机帮助文件缺失或无法读取。请重新安装应用后再试。"
            alert.runModal()
            return
        }
        if panel == nil {
            let window=NSWindow(contentRect:NSRect(x:0,y:0,width:690,height:590),
                styleMask:[.titled,.closable,.resizable,.miniaturizable],backing:.buffered,defer:false)
            window.isReleasedWhenClosed=false
            window.contentMinSize=NSSize(width:360,height:280)
            window.contentView=scroll
            window.center()
            scroll.hasVerticalScroller=true
            view.isEditable=false
            view.isSelectable=true
            view.isAutomaticLinkDetectionEnabled=false
            view.textContainerInset=NSSize(width:26,height:22)
            panel=window
        }
        panel?.title=topic.title
        view.setAccessibilityLabel(topic.title)
        let content=NSMutableAttributedString(attributedString:Self.contents(source,html:ext=="html"))
        if topic != .notices,
           let address=Bundle.main.object(forInfoDictionaryKey:"Letter"+topic.resource+"URL") as? String,
           let url=URL(string:address),url.scheme=="https",url.host=="github.com",url.user==nil,url.password==nil {
            content.append(NSAttributedString(string:"在浏览器查看"+topic.title+"（需联网）",attributes:[
                .font:NSFont.systemFont(ofSize:14),.link:url,.underlineStyle:NSUnderlineStyle.single.rawValue]))
        }
        view.textStorage?.setAttributedString(content)
        view.setSelectedRange(NSRange(location:0,length:0))
        view.scrollToBeginningOfDocument(nil)
        panel?.makeKeyAndOrderFront(nil)
        panel?.makeFirstResponder(view)
    }

    private static func contents(_ source:String,html:Bool)->NSAttributedString {
        let paragraph=NSMutableParagraphStyle()
        paragraph.lineSpacing=4
        paragraph.paragraphSpacing=10
        let body:[NSAttributedString.Key:Any]=[.font:NSFont.systemFont(ofSize:14),
            .foregroundColor:NSColor.labelColor,.paragraphStyle:paragraph]
        if !html {return NSAttributedString(string:source,attributes:body)}
        // Only the simple headings, paragraphs and lists authored for the
        // two local information pages are formatted. Other tags are inert.
        var text=source
        for (pattern,replacement) in [
            (#"(?is)<(head|script|style)\b[^>]*>.*?</\1\s*>"#,""),
            (#"\s+"#," "),
            (#"(?i)<h1\b[^>]*>"#,"\n# "),
            (#"(?i)<h[2-6]\b[^>]*>"#,"\n## "),
            (#"(?i)<li\b[^>]*>"#,"\n• "),
            (#"(?i)<(?:br|p|div|/h[1-6]|/li|/p|/div)\b[^>]*>"#,"\n"),
            (#"<[^>]*>"#,"")
        ] {text=text.replacingOccurrences(of:pattern,with:replacement,options:.regularExpression)}
        for (entity,value) in [("&nbsp;"," "),("&lt;","<"),("&gt;",">"),("&quot;","\""),("&#39;","'"),("&amp;","&")] {
            text=text.replacingOccurrences(of:entity,with:value)
        }
        let result=NSMutableAttributedString(string:"")
        for line in text.split(separator:"\n") {
            var value=line.trimmingCharacters(in:.whitespaces)
            guard !value.isEmpty else {continue}
            var attributes=body
            if value.hasPrefix("# ") || value.hasPrefix("## ") {
                let main=value.hasPrefix("# ")
                value.removeFirst(main ? 2:3)
                attributes[.font]=NSFont.systemFont(ofSize:main ? 22:17,weight:.semibold)
            }
            result.append(NSAttributedString(string:value+"\n",attributes:attributes))
        }
        return result
    }
}
#else
import Carbon

// AppKit can call the search protocol on a background thread. The small
// immutable index belongs to the signed help bundle and contains no user data.
final class NativeHelp: NSObject, NSUserInterfaceItemSearching {
    struct Topic: Decodable {
        let title:String
        let anchor:String
        let keywords:String
    }
    private let topics:[Topic]
    private let book:String
    private let bookURL:URL
    @MainActor private var registered=false
    init?(bundle:Bundle = .main) {
        guard let name=bundle.object(forInfoDictionaryKey:"CFBundleHelpBookName") as? String,
              let url=bundle.url(forResource:"LetterAssistant",withExtension:"help"),
              let path=bundle.url(forResource:"HelpTopics",withExtension:"json"),
              let data=try? Data(contentsOf:path,options:.mappedIfSafe),
              let rows=try? JSONDecoder().decode([Topic].self,from:data),
              Set(["home","copyright","updates"]).isSubset(of:Set(rows.map(\.anchor))) else {return nil}
        book=name
        bookURL=url
        topics=rows
        super.init()
    }
    @MainActor @discardableResult func open(_ anchor:String)->Bool {
        guard topics.contains(where:{$0.anchor==anchor}) else {return false}
        // A successful registration of the outer app can still open an unavailable
        // page in Tips. Hand the system the actual signed book and its relative page.
        if !registered {registered=AHRegisterHelpBookWithURL(bookURL as CFURL)==noErr}
        guard registered else {return false}
        let page=(anchor=="home" ? "index" : anchor)+".html"
        return AHGotoPage(book as CFString,page as CFString,nil)==noErr
    }
    func matches(_ query:String,limit:Int)->[String] {
        let words=query.prefix(160).lowercased().split(whereSeparator:{$0.isWhitespace}).prefix(10)
        guard limit>0,!words.isEmpty else {return []}
        var headings=[String](),details=[String]()
        for item in topics {
            let title=item.title.lowercased()
            if words.allSatisfy({ title.contains($0) }) {headings.append(item.anchor)}
            else {
                let content=title+" "+item.keywords.lowercased()
                if words.allSatisfy({ content.contains($0) }) {details.append(item.anchor)}
            }
            if headings.count==limit {break}
        }
        return Array((headings+details).prefix(limit))
    }
    func searchForItems(withSearch searchString:String, resultLimit:Int,
                        matchedItemHandler: @escaping ([Any])->Void) {
        matchedItemHandler(matches(searchString,limit:resultLimit))
    }
    func localizedTitles(forItem item:Any)->[String] {
        guard let key=item as? String,let result=topics.first(where:{$0.anchor==key}) else {return []}
        return [result.title]
    }
    func performAction(forItem item:Any) {
        guard let key=item as? String else {return}
        DispatchQueue.main.async { [weak self] in self?.open(key) }
    }
}
#endif
