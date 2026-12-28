#pragma once
#include "PeerPanel.hpp"

namespace peers {
constexpr UINT_PTR EDIT_TIMER=73,LOG_TIMER=74,FIELD_TIMER=75,STOP_TIMER=76,PHOTO_TIMER=77;
// A clean local copy is not evidence that a guest has the host's latest draft.
// Browsing alone leaves the local document available for export.
struct Progress {
    Text mode,phase;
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
    std::string deferred,pendingImages;
    bool seeding=false;
    std::function<void()> collect,show;
    std::function<void(bool)> preserve;
    std::function<bool(const Text&,const std::string&,bool)> load;
    uint64_t sent=0,ack=0,lastDelivery=0;
    bool joined=false,dirty=false,pending=false,closing=false,receiving=false;
    bool composing=false,confirming=false;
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
        for(UINT_PTR id:{EDIT_TIMER,LOG_TIMER,FIELD_TIMER,STOP_TIMER,PHOTO_TIMER})KillTimer(owner,id);
        wire.reset();joined=dirty=pending=closing=false;sent=ack=lastDelivery=0;
        progress={};seeding=false;pendingImages.clear();model.call("peerReset");
        name.clear();seen.clear();summary.clear();latest.clear();field.clear();lastField.clear();deferred.clear();
        panel.offline();
        if(show)show();
        if(save)preserve(false);
    }
    void stop(bool ask){
        if(!wire||closing)return;
        if(ask&&joined&&!confirm(busy()?L"仍有未同步的修改或冲突。退出后内容仅保留在本机，仍要继续吗？":
            L"结束本次协作？各自保留本机草稿，本次修改记录将关闭。"))return;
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
            // This client does not advertise support for other kinds of photo forms.
            start+=",\"dispatch\":true,\"dispatchPhotos\":true,\"name\":"+quote(text);
            model.call("peerReset");
            bool photos=false;
            try{
                if(id==SHARE){
                    collect();
                    const auto before=model.snapshot();
                    start+=",\"draft\":"+model.call("peerWire");
                    photos=!model.commands.empty()&&model.commands.front().at(0)==L"photos";
                    Text scope=L"将当前文稿的文字和表格";
                    if(photos)scope+=L"、"+model.commands.front().at(1)+L" 处附图与图注（原图可能包含位置、拍摄时间等信息）";
                    if(!confirm(scope+L"共享给你确认过的同事？其他参与者可以保存副本。共享前的版本将保留在历史草稿文件夹。")){
                        model.call("peerReset");return;
                    }
                    collect();
                    if(before!=model.snapshot())throw std::runtime_error("文稿已变化，请重新核对共享内容。");
                    preserve(true);
                }
                start+="}";
                auto c=std::make_unique<Channel>(owner,home);
                c->send(std::move(start));wire=std::move(c);
                joined=id==SHARE;progress.mode=joined?L"host":L"browse";
                seeding=photos;
                if(seeding&&!SetTimer(owner,PHOTO_TIMER,16,nullptr))throw std::runtime_error("无法准备附图。");
                summary=photos?L"正在准备共享附图":L"正在连接";panel.connecting();show();
            }catch(...){clear();throw;}
            return;
        }
        if(!wire||closing)return;
        if(id==STOP)stop(true);
        else if(seeding||!pendingImages.empty())return;
        else if(id==REFRESH)wire->send("{\"cmd\":\"refresh\"}");
        else if(id==HISTORY)wire->send("{\"cmd\":\"history\"}");
        else if(id==PRIMARY||id==SECONDARY){
            const bool restore=text.starts_with(L"{\"cmd\":\"restore\"");
            if(restore||text.starts_with(L"{\"cmd\":\"resolve\"")){
                if(dirty||sent!=ack||composing||!deferred.empty()||(restore&&pending))
                    throw std::runtime_error("请先等本机输入同步或处理现有冲突后再操作。");
                if(progress.disconnected())throw std::runtime_error("请先重连并核对最新内容。");
                if(restore||text.find(L"\"choice\":\"remote\"")!=Text::npos)preserve(true);
            }
            wire->send(utf8(text));
        }
    }
    void upload(){
        try{
            for(int i=0;i<4&&wire->canSeed();i++){
                auto piece=model.call("peerSeed");
                if(piece.empty()){
                    KillTimer(owner,PHOTO_TIMER);seeding=false;
                    summary=L"正在等待共享确认";show();return;
                }
                wire->send(std::move(piece));
            }
        }catch(...){clear();throw;}
    }
    void fetch(bool consent=false){
        if(pendingImages.empty()||closing)return;
        auto request=model.call("peerFetch",consent?"accept":"");
        if(!request.empty())wire->send(std::move(request));
    }
    void receive(const std::string& line){
        auto draft=model.call("peerEvent",line);
        const auto first=model.commands.at(0);
        auto& tag=first.at(0);
        if(tag==L"offerPhotos"){
            if(joined||!pendingImages.empty())throw std::runtime_error("共享附图已变化，请保留原稿后重新加入。");
            if(!confirm(L"此稿含 "+first.at(1)+L" 处附图和图注，共 "+first.at(2)+L" 张原图。接收并校验后再确认打开？")){
                stop(false);return;
            }
            pendingImages=line;summary=L"正在接收附图";fetch(true);
        }else if(tag==L"photoProgress"){
            summary=L"正在接收附图 "+first.at(1)+L"%";
            if(!draft.empty())wire->send(std::move(draft));
        }else if(tag==L"photoIdle")return;
        else if(tag==L"photosReady"){
            if(pendingImages.empty())throw std::runtime_error("附图缺少对应的共享稿。");
            auto ready=std::move(pendingImages);pendingImages.clear();receive(ready);return;
        }else if(tag==L"draft"){
            if(!pendingImages.empty())throw std::runtime_error("附图尚未核验，已保留原稿。");
            if(std::stoull(first.at(1))!=sent)return;
            const auto delivery=std::stoull(first.at(4));
            if(delivery?delivery<=lastDelivery:lastDelivery||first.at(2)==seen)return;
            if(dirty||composing){deferred=line;return;}
            if(joined&&!name.empty()&&name!=first.at(3))throw std::runtime_error("共享的文种已改变，请保留本机草稿。");
            if(!joined&&!confirm(L"打开对方共享的“"+first.at(3)+L"”？将保留被替换草稿的历史版本。当前文稿不会发送。")){
                stop(false);return;
            }
            if(!load(first.at(3),draft,!joined)){stop(false);return;}
            joined=true;name=first.at(3);seen=first.at(2);lastDelivery=delivery;
            wire->send("{\"cmd\":\"seen\",\"seen\":"+quote(seen)+",\"serial\":"+std::to_string(sent)+"}");
        }else if(tag==L"status"){
            summary=first.at(1);ack=std::stoull(first.at(5));pending=first.at(6)==L"1";
            progress={first.at(2),first.at(3)};
            panel.update(model.commands,joined);
            if(!pendingImages.empty()){
                if(progress.phase==L"ended"){stop(false);return;}
                summary=progress.disconnected()?L"附图接收暂停，等待重连":L"正在接收附图";
                fetch();
            }
        }else if(tag==L"history")panel.setHistory(std::move(model.commands));
        else if(tag==L"change"){
            if(!first.at(1).empty())latest=first.at(1);
            if(panel.historyVisible())SetTimer(owner,LOG_TIMER,200,nullptr);
        }else if(tag==L"error"){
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
    bool busy()const{return seeding||!pendingImages.empty()||joined&&(composing||pending||dirty||sent!=ack||!deferred.empty());}
    void checkExport()const{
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
        if(id!=EDIT_TIMER&&id!=FIELD_TIMER&&id!=LOG_TIMER&&id!=PHOTO_TIMER)return false;
        if(confirming||receiving)return true;
        if(id==PHOTO_TIMER){
            if(wire&&seeding&&!closing)upload();else KillTimer(owner,id);
            return true;
        }
        // All attach frames must precede edits, presence and history requests.
        if(seeding&&!closing)return true;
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
        if(!closing&&!confirm(L"退出同网协作并关闭窗口？未同步的修改将仅保留在本机。"))return false;
        clear();return true;
    }
};
}
