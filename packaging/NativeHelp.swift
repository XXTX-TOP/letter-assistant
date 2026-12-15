import AppKit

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
    @MainActor private var registered=false
    init?(bundle:Bundle = .main) {
        guard let name=bundle.object(forInfoDictionaryKey:"CFBundleHelpBookName") as? String,
              let path=bundle.url(forResource:"HelpTopics",withExtension:"json"),
              let data=try? Data(contentsOf:path,options:.mappedIfSafe),
              let rows=try? JSONDecoder().decode([Topic].self,from:data),
              Set(["home","copyright","updates"]).isSubset(of:Set(rows.map(\.anchor))) else {return nil}
        book=name
        topics=rows
        super.init()
    }
    @MainActor @discardableResult func open(_ anchor:String)->Bool {
        guard topics.contains(where:{$0.anchor==anchor}) else {return false}
        if !registered {registered=NSHelpManager.shared.registerBooks(in:.main)}
        guard registered else {return false}
        NSHelpManager.shared.openHelpAnchor(.init(anchor),inBook:.init(book))
        return true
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
