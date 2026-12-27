import Foundation

@main struct ChoiceBoundary {
 static func main() throws {
    let d=try Data(contentsOf:URL(fileURLWithPath:CommandLine.arguments[1]))
    let input=try JSONSerialization.jsonObject(with:d) as! [String:Any]
    let id="E04F0000-0000-4000-8000-000000000004"
    func cursor(_ text:String,_ seq:Int,_ token:String=id)->FormSuggestion{
        FormSuggestion(session:token,seq:seq,value:text,start:text.utf16.count)
    }
    func listed(_ request:FormSuggestion,_ json:Any?) -> FormOffer {
        var object=json as! [String:Any]
        object["session"]=request.session;object["seq"]=request.seq;object["start"]=request.start
        return request.offer(object,limit:50000)!
    }
    let left=input["left"] as! String
    let before=cursor(left,1)
    let raw=listed(before,input["menu"])
    let list=raw.moving(down:true,option:true)!
    let chosen=list.moving(down:false,option:false)!
    let selected=chosen.insertion!
    precondition(selected==input["accept"] as! String && chosen.clickedSuffix(at:chosen.index!)==selected)
    let after=cursor(left+selected,2)
    var preference=FormChoiceHistory()
    preference.track(id)
    preference.stage(chosen,row:chosen.index!,before:before,after:after)
    print("selected",selected,"base",raw.alternatives,"via OptionDown then Up then Tab")
    var fails=0
    for r in input["rows"] as! [[String:Any]] {
        let label=r["id"] as! String
        let text=r["value"] as! String
        let next=cursor(text,3)
        let fresh=listed(next,r["result"])
        var h=preference
        h.editing(from:after.start)
        h.track(id)
        let reordered=h.order(fresh,for:next)
        let opened=reordered.moving(down:true,option:true)!
        let down=opened.moving(down:true,option:false)!
        let ok=reordered.sourceAlternatives==fresh.alternatives && reordered.insertion==fresh.insertion && opened.insertion==nil && down.insertion==reordered.alternatives.first
        print(label,"raw",fresh.alternatives,"shown",reordered.alternatives,"Tab",reordered.insertion ?? "-","opened/Down/Tab",down.insertion ?? "-","key_contract",ok)
        precondition(ok)
        if ["pivot","withdrawn","adjacent"].contains(label) && reordered != fresh { print("FAIL",label);fails+=1 }
        if label=="withdrawn" {
            var retired=preference
            retired.reset()
            let undone=retired.order(fresh,for:next)
            let newID="E04F0000-0000-4000-8000-000000000005"
            var h2=h;h2.track(newID)
            let swapped=h2.order(fresh,for:cursor(text,1,newID))
            precondition(undone==fresh && swapped==fresh)
            print("history-only controls: reset",undone.alternatives,"new session",swapped.alternatives)
        }
    }
    print("unrelated menu promotions:",fails)
    if fails>0 {exit(1)}
 }
}
