#pragma once
#include "PeerPanel.hpp"

namespace peers {
constexpr UINT_PTR EDIT_TIMER=73,LOG_TIMER=74,FIELD_TIMER=75,STOP_TIMER=76;
// A clean local copy is not evidence that a guest has the host's latest draft.
// Browsing alone leaves the local document available for export.
struct Progress {
    Text mode,phase;
    bool unconfirmed=false;
    Text exitPrompt(bool busy,bool quit)const{
        Text question=quit?L"退出协作并关闭窗口？":mode==L"host"?L"结束本次共享？":L"退出本次协作？";
        if(mode==L"host"&&(unconfirmed||busy))
            return question+L"\n最新修改尚未全部确认，其他设备可能缺少内容。\n选“否”继续等待，选“是”保留本机草稿并退出。";
        if(busy)return question+L"\n仍有未同步的修改或冲突，退出后仅保留本机草稿。";
        return question+L"\n本次修改记录将关闭。对方是否保存请另行确认。";
    }
    bool disconnected()const{
        return phase==L"offline"||phase==L"ended"||(mode==L"guest"&&phase!=L"online");
    }
    const char* exportIssue(bool joined,bool busy,bool closing)const{
        if(closing)return "正在退出协作，请稍后再导出。";
        if(joined&&phase.empty())return "正在建立共享，请等待连接完成。";
        if(!joined&&mode==L"guest")return "共享文稿尚未打开。当前显示的仍是本机草稿。";
        if(joined&&disconnected())return "协作已断开，请先重连核对，或退出协作后导出本机草稿。";
        if(busy)return "请等待同步完成或先解决冲突。仍可另存本机草稿。";
        return nullptr;
    }
};
class Room {
    HWND owner=nullptr;
    Engine& model;
    Panel panel;
    std::unique_ptr<Channel> wire;
    Path home;
    Text name,seen,lastField,field,summary,latest;
    Progress progress;
    std::string deferred;
    std::function<void()> collect,show;
    std::function<void(bool)> preserve;
    std::function<bool(const Text&,const std::string&,bool)> load;
    uint64_t sent=0,ack=0;
    bool joined=false,dirty=false,pending=false,closing=false,receiving=false;
    bool composing=false,confirming=false,joining=false;
    bool confirm(const Text& message){
        // The dialog pumps READY messages. Defer delivery until the answer,
        // including EOF from a helper that stopped while the question was open.
        confirming=true;
        bool yes=MessageBoxW(owner,message.c_str(),L"同网协作",MB_ICONQUESTION|MB_YESNO|MB_DEFBUTTON2)==IDYES;
        confirming=false;
        if(wire&&!receiving)PostMessageW(owner,READY,0,0);
        return yes;
    }
    void clear(){
        const bool save=joined;
        for(UINT_PTR id:{EDIT_TIMER,LOG_TIMER,FIELD_TIMER,STOP_TIMER})KillTimer(owner,id);
        wire.reset();joining=joined=dirty=pending=closing=false;sent=ack=0;
        progress={};
        name.clear();seen.clear();summary.clear();latest.clear();field.clear();lastField.clear();deferred.clear();
        panel.offline();
        if(show)show();
        if(save)preserve(false);
    }
    void stop(bool ask){
        if(!wire||closing)return;
        if(ask&&joined&&!confirm(progress.exitPrompt(busy(),false)))return;
        closing=true;summary=L"正在退出协作";show();
        try{wire->send("{\"cmd\":\"stop\"}");}
        catch(...){clear();throw;}
        // A blocked helper must not keep the invitation alive indefinitely.
        if(!SetTimer(owner,STOP_TIMER,2000,nullptr))clear();
        else if(joined)preserve(false);
    }
    void action(int id,Text text){
        if(confirming||receiving)return;
        if(id==SHARE||id==BROWSE){
            if(wire||composing)return;
            auto i=text.find_first_not_of(L" \t");
            if(i==Text::npos)throw std::runtime_error("请先填写显示名。");
            text=text.substr(i,text.find_last_not_of(L" \t")-i+1);
            std::string start=id==SHARE?"{\"cmd\":\"host\"":"{\"cmd\":\"browse\"";
            if(panel.usesInternet())start+=",\"internet\":true,\"directName\":"+quote(text);
            else{
                start+=",\"name\":"+quote(text);
                if(panel.usesOverlay())start+=",\"overlay\":true";
            }
            if(id==SHARE){
                collect();
                start+=",\"draft\":"+model.call("peerWire");
                if(!confirm(L"将当前文稿的全部文字和表格共享给你确认过的同事？其他参与者可以保存副本。共享前的版本将保留在历史草稿文件夹。"))return;
                preserve(true);
            }
            start+="}";
            auto c=std::make_unique<Channel>(owner,home);
            c->send(std::move(start));wire=std::move(c);
            joined=id==SHARE;progress.mode=joined?L"host":L"browse";
            summary=L"正在连接";panel.connecting();show();return;
        }
        if(!wire||closing)return;
        if(id==STOP)stop(true);
        else if(id==REFRESH)wire->send("{\"cmd\":\"refresh\"}");
        else if(id==HISTORY)wire->send("{\"cmd\":\"history\"}");
        else if(id==DIRECT){
            const bool reply=progress.mode==L"host"&&panel.usesInternet();
            if(joining||(!reply&&progress.mode!=L"browse"&&!(joined&&progress.mode==L"guest"&&progress.phase==L"offline")))return;
            wire->send("{\"cmd\":\"direct\",\"code\":"+quote(text)+"}");
            joining=true;
            summary=reply?L"正在核对回码":L"正在申请加入";panel.joining();show();
        }
        else if(id==PRIMARY||id==SECONDARY){
            const bool restore=text.starts_with(L"{\"cmd\":\"restore\"");
            if(restore||text.starts_with(L"{\"cmd\":\"resolve\"")){
                if(dirty||sent!=ack||composing||!deferred.empty()||(restore&&pending))
                    throw std::runtime_error("请先等本机输入同步或处理现有冲突后再操作。");
                if(progress.disconnected())throw std::runtime_error("请先重连并核对最新内容。");
                if(restore||text.find(L"\"choice\":\"remote\"")!=Text::npos)preserve(true);
            }
            if(text.starts_with(L"{\"cmd\":\"join\"")){
                if(joining||progress.mode!=L"browse")return;
                wire->send(utf8(text));
                joining=true;
                summary=L"正在申请加入";panel.joining();show();
            }else wire->send(utf8(text));
        }
    }
    void receive(const std::string& line){
        auto draft=model.call("peerEvent",line);
        const auto first=model.commands.at(0);
        auto& tag=first.at(0);
        if(tag==L"draft"){
            if(std::stoull(first.at(1))!=sent)return;
            if(dirty||composing){deferred=line;return;}
            if(joined&&!name.empty()&&name!=first.at(3))throw std::runtime_error("共享的文种已改变，请保留本机草稿。");
            if(!joined&&!confirm(L"打开对方共享的“"+first.at(3)+L"”？将保留被替换草稿的历史版本。当前文稿不会发送。")){
                stop(false);return;
            }
            if(!load(first.at(3),draft,!joined)){stop(false);return;}
            joined=true;name=first.at(3);seen=first.at(2);
            wire->send("{\"cmd\":\"seen\",\"seen\":"+quote(seen)+",\"serial\":"+std::to_string(sent)+"}");
        }else if(tag==L"status"){
            // A discovery update queued before the join cannot reopen the room list.
            if(joining&&first.at(2)==L"browse")return;
            joining=false;
            summary=first.at(1);ack=std::stoull(first.at(5));pending=first.at(6)==L"1";
            progress={first.at(2),first.at(3),first.at(8)==L"1"};
            panel.update(model.commands,joined);
        }else if(tag==L"history")panel.setHistory(std::move(model.commands));
        else if(tag==L"change"){
            if(!first.at(1).empty())latest=first.at(1);
            if(panel.historyVisible())SetTimer(owner,LOG_TIMER,200,nullptr);
        }else if(tag==L"error"){
            if(joining){joining=false;wire->send("{\"cmd\":\"status\"}");}
            const auto& error=first.at(1);
            MessageBoxW(owner,error.c_str(),L"同网协作",MB_ICONWARNING|MB_OK);
        }else if(tag==L"closed"){closing=true;summary=L"已退出协作";}
        show();
    }
    void pump(){
        // A modal confirmation runs its own message loop. Never reenter the
        // editor with a partially applied draft or persist an unconfirmed one.
        if(!wire||receiving||confirming)return;
        receiving=true;
        struct Reset{bool& flag;~Reset(){flag=false;}} reset{receiving};
        try{
            if(!deferred.empty()&&!dirty&&!composing&&!closing){
                auto last=std::move(deferred);deferred.clear();receive(last);
            }
            std::string line;
            for(int i=0;wire&&i<8;i++){
                if(!wire->take(line))break;
                if(line.empty()){
                    bool unexpected=!closing;
                    clear();
                    if(unexpected)MessageBoxW(owner,L"协作连接已结束，请保留本机草稿。",L"同网协作",MB_OK|MB_ICONWARNING);
                    break;
                }
                if(!closing)receive(line);
                if(i==7)PostMessageW(owner,READY,0,0);
            }
        }catch(...){if(wire)clear();throw;}
    }
public:
    explicit Room(Engine& engine):model(engine){}
    void setup(HWND parent,const Path& path,std::function<void()> read,std::function<void()> update,
               std::function<void(bool)> save,
               std::function<bool(const Text&,const std::string&,bool)> acceptDraft){
        owner=parent;home=path;collect=std::move(read);show=std::move(update);
        preserve=std::move(save);load=std::move(acceptDraft);
    }
    bool active()const{return !!wire;}
    bool sharing()const{return joined&&!closing&&progress.phase!=L"ended";}
    bool busy()const{return joined&&(composing||pending||dirty||sent!=ack||!deferred.empty());}
    void checkExport()const{
        if(joining)throw std::runtime_error("正在申请加入，当前显示的仍是本机草稿。");
        if(auto error=progress.exportIssue(joined,busy(),closing))throw std::runtime_error(error);
    }
    Text status()const{
        if(closing)return summary;
        if(joined&&progress.disconnected()&&(dirty||sent!=ack)&&summary.find(L"未同步")==Text::npos)
            return summary+L"  ·  本机修改未同步";
        if(joined&&progress.disconnected())return summary;
        return ((dirty||sent!=ack)&&!summary.starts_with(L"暂停同步")?L"正在同步":summary)+(latest.empty()?Text{}:L"  ·  "+latest);
    }
    void open(){
        if(!IsWindows10OrGreater())throw std::runtime_error("同网协作支持 Windows 10/11，当前系统可继续离线编辑。");
        panel.open(owner,[this](int id,const Text& s){action(id,s);});
    }
    void inspectPanel(){
        open();
        if(wire||!panel.visible())throw std::runtime_error("Opening the collaboration panel must be offline");
        panel.hide();
    }
    void changed(){
        if(!joined||closing)return;
        dirty=true;if(!composing)SetTimer(owner,EDIT_TIMER,110,nullptr);
    }
    void composition(bool value){
        composing=value;
        if(!value&&wire){
            if(dirty)changed();
            else if(!deferred.empty())PostMessageW(owner,READY,0,0);
        }
    }
    void focused(const Text& label){
        if(!joined||closing)return;
        field=label;SetTimer(owner,FIELD_TIMER,85,nullptr);
    }
    bool handle(MSG& m){return panel.handle(m);}
    bool timer(UINT_PTR id){
        if(id==STOP_TIMER){if(wire&&closing)clear();return true;}
        if(id!=EDIT_TIMER&&id!=FIELD_TIMER&&id!=LOG_TIMER)return false;
        if(confirming)return true; // Leave the timer armed until the user answers.
        KillTimer(owner,id);
        if(!wire||closing)return true;
        if(id==LOG_TIMER){
            if(panel.historyVisible())action(HISTORY,L"");
        }else if(id==FIELD_TIMER){
            if(lastField!=field){wire->send("{\"cmd\":\"focus\",\"field\":"+quote(field)+"}");lastField=field;}
        }else if(dirty&&!composing){
            std::string doc;
            try{
                collect();
                doc=model.call("peerEdit","["+quote(seen)+","+std::to_string(sent+1)+","+std::to_string(ack)+"]");
            }
            catch(const std::exception& e){
                summary=L"暂停同步，请核对填写内容  ·  "+wide(e.what());show();return true;
            }
            wire->send(std::move(doc));
            ++sent;dirty=false;deferred.clear();show();
        }
        return true;
    }
    void ready(){pump();}
    bool leave(){
        if(receiving||confirming)return false;
        if(!wire)return true;
        if(!closing&&!confirm(progress.exitPrompt(busy(),true)))return false;
        clear();return true;
    }
};
}
