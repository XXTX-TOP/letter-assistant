import Foundation
import CoreText

// Measure on demand, outside AppKit's main actor. Report actual Core Text runs
// separately from the name requested by the document. Do not log or cache text.
actor DocumentFonts {
    static let shared = DocumentFonts()
    struct Request: Sendable {
        let text: String, family: String, alternate: String
        let points: Double, width: Double, indent: Double
        let selection: Bool, partial: Bool
        init?(_ args: [String:Any]) {
            guard let text=args["text"] as? String, let family=args["family"] as? String,
                  let alternate=args["alternate"] as? String, let points=args["points"] as? Double,
                  let width=args["width"] as? Double, let indent=args["indent"] as? Double,
                  text.utf16.count<=8192, (1...100).contains(family.count),alternate.count<=100,
                  (4...200).contains(points),(10...2000).contains(width),indent.isFinite else {return nil}
            self.text=text;self.family=family;self.alternate=alternate;self.points=points;self.width=width
            self.indent=max(0,min(indent,width-1))
            selection=args["selection"] as? Bool == true
            partial=args["partial"] as? Bool == true
        }
    }
    struct Result {
        let face: String,matched: Bool,lines: Int,breaks: [Int],widest: Double
        let ascent: CGFloat,descent: CGFloat,leading: CGFloat,missing: Int,used: [String]
    }
    private func select(_ names:[String], points:Double)->(CTFont,Bool) {
        for name in names where !name.isEmpty {
            let font=CTFontCreateWithName(name as CFString,points,nil)
            let aliases=[CTFontCopyFamilyName(font),CTFontCopyFullName(font),CTFontCopyPostScriptName(font),
                         CTFontCopyDisplayName(font)] as [String]
            if aliases.contains(where:{$0.caseInsensitiveCompare(name) == .orderedSame}) {return (font,true)}
        }
        return (CTFontCreateWithName("Songti SC" as CFString,points,nil),false)
    }
    func measure(_ request:Request, substitute:String?=nil) -> Result {
        let names=substitute.map{[$0]} ?? [request.family,request.alternate]
        let (font,matched)=select(names,points:request.points)
        var breaks=[Int](),used=Set<String>(),missing=0,offset=0
        var widest=0.0,ascent:CGFloat=0,descent:CGFloat=0,leading:CGFloat=0
        // Split physical paragraphs before line measurement. First-line indent
        // is re-applied once per paragraph. All ranges are in UTF-16 units.
        for paragraph in request.text.components(separatedBy:"\n") {
            let attributed=NSAttributedString(string:paragraph,attributes:[.init(kCTFontAttributeName as String):font])
            let layout=CTTypesetterCreateWithAttributedString(attributed)
            var start=0
            if attributed.length==0 {breaks.append(offset)}
            while start<attributed.length {
                let available=request.width-(start==0 ? request.indent:0)
                let length=CTTypesetterSuggestLineBreak(layout,start,available)
                guard length>0 else { break }
                let line=CTTypesetterCreateLine(layout,CFRange(location:start,length:length))
                var up:CGFloat=0,down:CGFloat=0,pad:CGFloat=0
                let width=CTLineGetTypographicBounds(line,&up,&down,&pad)
                widest=max(widest,width);ascent=max(ascent,up);descent=max(descent,down);leading=max(leading,pad)
                for run in CTLineGetGlyphRuns(line) as! [CTRun] {
                    let attrs=CTRunGetAttributes(run) as NSDictionary
                    if let actual=attrs[kCTFontAttributeName] {
                        used.insert(CTFontCopyPostScriptName(actual as! CTFont) as String)
                    }
                    let count=CTRunGetGlyphCount(run)
                    var glyphs=[CGGlyph](repeating:0,count:count)
                    CTRunGetGlyphs(run,CFRange(location:0,length:0),&glyphs)
                    missing += glyphs.filter{$0==0}.count
                }
                start+=length;breaks.append(start+offset)
            }
            offset+=attributed.length+1
        }
        return Result(face:CTFontCopyPostScriptName(font) as String,matched:matched,lines:breaks.count,
                      breaks:breaks,widest:widest,ascent:ascent,descent:descent,leading:leading,
                      missing:missing,used:used.sorted())
    }
    func summary(_ request:Request) -> String {
        guard !request.text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else {return "请先输入正文或选择文字。"}
        let first=measure(request)
        let alternative=first.face.lowercased().contains("pingfang") ? "Songti SC":"PingFang SC"
        let comparison=measure(request,substitute:alternative)
        var rows=[request.family+"  ·  "+String(format:"%.1f 磅",request.points)]
        rows.append(first.matched ? "匹配字体  "+first.face:"未精确匹配，按 "+first.face+" 试排")
        rows.append("实际字形来自 "+first.used.prefix(5).joined(separator:"、"))
        if first.missing>0 {rows.append("有 \(first.missing) 个缺失字形，请核对原文。")}
        rows.append(String(format:"正文宽 %.1f 磅，最宽行 %.1f 磅，共 %d 行",request.width,first.widest,first.lines))
        rows.append(String(format:"上升 %.1f，下降 %.1f，行间隙 %.1f 磅",first.ascent,first.descent,first.leading))
        if comparison.matched {
            let effect=first.breaks==comparison.breaks ? "断行不变":"断行有变化"
            rows.append("换用 \(alternative) 预计 \(comparison.lines) 行，\(effect)。")
        }
        if request.partial {rows.append("仅测量前 8192 个 UTF-16 单位。")}
        rows.append("按正文字体和版心宽度本机试排。混排、表格及 Word 实际分页请另行核对。")
        return rows.joined(separator:"\n\n")
    }
}
