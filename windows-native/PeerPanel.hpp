#pragma once
#include "PeerChannel.hpp"
#include "Controls.hpp"

namespace peers {
enum {ALIAS=301,SHARE,BROWSE,NOTE,LIST,DETAILS,PRIMARY,SECONDARY,HISTORY,REFRESH,STATS,STOP,OVERLAY,INVITE,DIRECT,
      BUILTIN,CODEOUT,COPYCODE,LOCALMODE,NETNOTE,SENDLABEL,INPUTLABEL};
class Panel {
    HWND h=nullptr;
    Commands people,log,shown;
    Text hint;
    bool logging=false,publishing=false;
    void selectMode(bool internet,bool overlay){
        for(int id:{LOCALMODE,BUILTIN,OVERLAY})
            CheckDlgButton(h,id,id==(internet?BUILTIN:overlay?OVERLAY:LOCALMODE)?BST_CHECKED:BST_UNCHECKED);
    }
    void shareCode(const Text& value={},const Text& label={}){
        if(contents(el(CODEOUT))!=value){
            caption(CODEOUT,value);
            caption(INVITE,L"");
        }
        caption(COPYCODE,label);
        for(int id:{SENDLABEL,CODEOUT,COPYCODE})ShowWindow(el(id),value.empty()?SW_HIDE:SW_SHOWNA);
        ShowWindow(el(NETNOTE),value.empty()?SW_SHOWNA:SW_HIDE);
    }
    void setupMode(){
        if(usesInternet()){
            caption(BROWSE,L"粘贴直连邀请");
            caption(NOTE,L"跨网直连，无需额外安装。部分网络无法直连。");
            caption(NETNOTE,L"生成邀请或回码时，将向 Cloudflare STUN 查询公网地址。文稿不经过该服务。");
            hint=L"发起人复制邀请，加入者粘贴后生成回码发给对方。连接码包含公网地址，请单独发送。双方核对数字后才传输文稿。";
            choose();return;
        }
        caption(NETNOTE,L"双方核对数字后才可共同编辑。其他参与者可在本机保存副本。");
        caption(BROWSE,usesOverlay()?L"粘贴跨网邀请":L"查找同网邀请");
        caption(NOTE,usesOverlay()?L"须已接入获准的 Tailscale 网络。":L"默认局域网，可查找或粘贴邀请。");
        hint=usesOverlay()?L"双方须连接获准的 Tailscale 网络。发起人复制邀请，加入者点击“粘贴跨网邀请”，粘贴后申请加入。双方核对后才会传输文稿。":
            L"仅共享指定文稿。请先核对设备与数字，再允许加入。若没有自动发现房间，也可粘贴发起人的邀请。";
        choose();
    }
    std::function<void(int,const Text&)> invoke;
    HWND el(int id)const{return GetDlgItem(h,id);}
    void caption(int id,const Text& label){SetWindowTextW(el(id),label.c_str());}
    int selected()const{return int(SendMessageW(el(LIST),LB_GETCURSEL,0,0));}
    const Command* row()const{
        int i=selected();return i<0||i>=int(shown.size())?nullptr:&shown[i];
    }
    void choose(){
        auto item=row();
        if(item)caption(DETAILS,windowsLines(item->at(3)));
        else caption(DETAILS,logging?L"还没有已确认的修改。连续输入会合并为一条记录。":
          !hint.empty()?hint:L"先填写显示名，选择共享当前文稿或查找同网邀请。\r\n仅支持文字和表格，其他参与者可在本机保存副本。\r\n找不到邀请时请核对网络和本机权限。");
        for(int id:{PRIMARY,SECONDARY}){
            auto label=item?item->at(id==PRIMARY?4:6):Text{};
            caption(id,label);EnableWindow(el(id),!label.empty());
        }
    }
    void render(Text focus={}){
        const auto& rows=logging?log:people;
        if(rows==shown){if(!row())choose();return;}
        Text keep;
        auto old=row();
        if(!focus.empty())keep=focus;
        else if(old)keep=old->at(1);
        shown=rows;
        int next=0,top=int(SendMessageW(el(LIST),LB_GETTOPINDEX,0,0));
        SendMessageW(el(LIST),WM_SETREDRAW,FALSE,0);
        SendMessageW(el(LIST),LB_RESETCONTENT,0,0);
        for(size_t i=0;i<rows.size();i++){
            if(rows[i][1]==keep)next=int(i);
            auto at=SendMessageW(el(LIST),LB_ADDSTRING,0,(LPARAM)rows[i][2].c_str());
            if(at!=LRESULT(i)){shown.clear();SendMessageW(el(LIST),LB_RESETCONTENT,0,0);break;}
        }
        SendMessageW(el(LIST),LB_SETCURSEL,next,0);
        if(top>0&&top<=next)SendMessageW(el(LIST),LB_SETTOPINDEX,top,0);
        SendMessageW(el(LIST),WM_SETREDRAW,TRUE,0);
        InvalidateRect(el(LIST),nullptr,TRUE);
        choose();
    }
    void event(int id,int code){
        if(id==IDCANCEL){ShowWindow(h,SW_HIDE);return;}
        if(id==LIST&&code==LBN_SELCHANGE){choose();return;}
        if(code!=BN_CLICKED)return;
        if(id==OVERLAY||id==BUILTIN||id==LOCALMODE){setupMode();return;}
        if(id==COPYCODE){
            if(contents(el(CODEOUT)).empty())return;
            SetFocus(el(CODEOUT));SendMessageW(el(CODEOUT),EM_SETSEL,0,-1);
            SendMessageW(el(CODEOUT),WM_COPY,0,0);
            caption(NOTE,L"连接码含公网地址，请立即私发给对方。");return;
        }
        if(id==DIRECT){
            if(!IsWindowEnabled(el(DIRECT)))return;
            if(publishing){
                SetFocus(el(INVITE));
                SendMessageW(el(INVITE),EM_SETSEL,0,-1);
                SendMessageW(el(INVITE),WM_COPY,0,0);
                caption(NOTE,L"仅向要加入的同事发送此邀请。");
            }else{
                auto text=contents(el(INVITE));
                if(text.empty()){SetFocus(el(INVITE));caption(NOTE,usesInternet()?L"请粘贴完整的直连邀请或回码。":L"请粘贴发起人的完整邀请。");return;}
                invoke(DIRECT,text);
            }
            return;
        }
        if(id==HISTORY){
            logging=!logging;
            caption(HISTORY,logging?L"返回参与者":L"修改记录");
            render();
            if(logging)invoke(HISTORY,L"");
        }else if(id==PRIMARY||id==SECONDARY){
            auto item=row();if(!item)return;
            const auto key=item->at(1);
            const Text command=item->at(id==PRIMARY?5:7);
            if(command.empty())return;
            if(key.starts_with(L"room")||key.starts_with(L"issue")||key.starts_with(L"member")||key.starts_with(L"edit")||key.starts_with(L"pair")){
                const Text prompt=item->at(id==PRIMARY?4:6)+L"？\n\n"+item->at(2)+L"\n"+item->at(3);
                if(MessageBoxW(h,prompt.c_str(),L"同网协作",MB_ICONQUESTION|MB_YESNO|MB_DEFBUTTON2)!=IDYES)return;
                auto now=row();
                if(!now||now->at(1)!=key||now->at(id==PRIMARY?5:7)!=command)return;
            }
            invoke(id,command);
        }else if(id==SHARE||id==BROWSE)invoke(id,contents(el(ALIAS)));
        else if(id==REFRESH||id==STOP)invoke(id,L"");
    }
    static INT_PTR CALLBACK window(HWND w,UINT m,WPARAM a,LPARAM b){
        auto p=reinterpret_cast<Panel*>(GetWindowLongPtrW(w,DWLP_USER));
        if(m==WM_INITDIALOG){
            p=reinterpret_cast<Panel*>(b);p->h=w;
            SetWindowLongPtrW(w,DWLP_USER,b);
            SendDlgItemMessageW(w,ALIAS,EM_SETLIMITTEXT,24,0);
            SendDlgItemMessageW(w,INVITE,EM_SETLIMITTEXT,160,0);
            p->offline();return TRUE;
        }
        if(!p)return FALSE;
        try{
            if(m==WM_COMMAND){p->event(LOWORD(a),HIWORD(a));return TRUE;}
            if(m==WM_CLOSE){ShowWindow(w,SW_HIDE);return TRUE;}
            if(m==WM_NCDESTROY)p->h=nullptr;
        }catch(const std::exception& e){
            MessageBoxW(w,wide(e.what()).c_str(),L"同网协作",MB_OK|MB_ICONWARNING);
        }
        return FALSE;
    }
public:
    bool usesInternet()const{return h&&IsDlgButtonChecked(h,BUILTIN)==BST_CHECKED;}
    bool usesOverlay()const{return h&&IsDlgButtonChecked(h,OVERLAY)==BST_CHECKED;}
    bool handle(MSG& msg)const{return h&&IsWindowVisible(h)&&IsDialogMessageW(h,&msg);}
    bool historyVisible()const{return h&&IsWindowVisible(h)&&logging;}
    void hide(){if(h)ShowWindow(h,SW_HIDE);}
    bool visible()const{return h&&IsWindowVisible(h);}
    void open(HWND parent,std::function<void(int,const Text&)> cb){
        if(!h){
            invoke=std::move(cb);
            if(!CreateDialogParamW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(200),parent,window,(LPARAM)this))
                throw std::runtime_error("无法打开同网协作。");
        }
        ShowWindow(h,SW_SHOW);SetForegroundWindow(h);
        if(logging)invoke(HISTORY,L"");
    }
    void offline(){
        people.clear();log.clear();logging=false;hint.clear();
        if(!h)return;
        selectMode(false,false);shareCode();
        for(int id:{INPUTLABEL,INVITE,DIRECT,REFRESH})ShowWindow(el(id),SW_SHOWNA);
        caption(REFRESH,L"刷新网络");caption(INPUTLABEL,L"邀请");
        SendMessageW(el(INVITE),EM_SETLIMITTEXT,160,0);
        publishing=false;caption(INVITE,L"");caption(DIRECT,L"申请加入");caption(STATS,L"");
        SendMessageW(el(INVITE),EM_SETREADONLY,FALSE,0);
        caption(STOP,L"退出协作");caption(HISTORY,L"修改记录");
        for(int id:{ALIAS,SHARE,BROWSE,OVERLAY,BUILTIN,LOCALMODE})EnableWindow(el(id),TRUE);
        for(int id:{STOP,HISTORY,REFRESH,INVITE,DIRECT})EnableWindow(el(id),FALSE);
        render();setupMode();
    }
    void connecting(){
        caption(NOTE,L"正在连接…");
        for(int id:{ALIAS,SHARE,BROWSE,OVERLAY,BUILTIN,LOCALMODE})EnableWindow(el(id),FALSE);
        EnableWindow(el(STOP),TRUE);
    }
    void joining(){
        if(usesInternet()){
            caption(NOTE,L"正在核对连接信息…");
            for(int id:{REFRESH,INVITE,DIRECT})EnableWindow(el(id),FALSE);
            return;
        }
        people.clear();hint=L"正在申请加入。连接后请与发起人核对双方显示的数字。";
        caption(NOTE,L"正在申请加入");caption(STOP,L"取消申请");
        for(int id:{REFRESH,INVITE,DIRECT})EnableWindow(el(id),FALSE);
        render();
    }
    bool update(const Commands& data,bool joined){
        const auto& s=data.at(0);
        hint.clear();
        const bool overlay=s.at(10)==L"1";
        const bool browse=s.at(2)==L"browse",dialing=s.at(3)==L"connecting";
        const bool resume=joined&&s.at(2)==L"guest"&&(s.at(3)==L"offline"||dialing);
        const bool internet=s.size()>=18&&s.at(11)==L"1";
        publishing=!internet&&s.at(2)==L"host"&&!s.at(9).empty();
        selectMode(internet,overlay);
        SendMessageW(el(INVITE),EM_SETREADONLY,publishing,0);
        if(internet){
            const bool input=!s.at(14).empty();
            shareCode(s.at(12),s.at(13));
            hint=s.at(16);caption(NETNOTE,hint);
            caption(INPUTLABEL,input?(s.at(2)==L"host"?L"对方回码":L"直连邀请"):L"");
            SendMessageW(el(INVITE),EM_SETLIMITTEXT,256,0);
            if(!input)caption(INVITE,L"");
            for(int id:{INPUTLABEL,INVITE,DIRECT})ShowWindow(el(id),input?SW_SHOWNA:SW_HIDE);
            caption(DIRECT,s.at(15));
            EnableWindow(el(INVITE),input);EnableWindow(el(DIRECT),input);
            caption(REFRESH,s.at(17));
            ShowWindow(el(REFRESH),s.at(17).empty()?SW_HIDE:SW_SHOWNA);
            EnableWindow(el(REFRESH),!s.at(17).empty());
        }else{
            if(!browse&&!resume&&contents(el(INVITE))!=s.at(9))caption(INVITE,s.at(9));
            caption(DIRECT,publishing?L"复制邀请":resume?L"重新连接":L"申请加入");
            EnableWindow(el(INVITE),publishing||browse||resume);
            EnableWindow(el(DIRECT),publishing||browse||(resume&&!dialing));
            if(browse)hint=overlay?L"请粘贴同事提供的跨网邀请，再申请加入。不会向局域网广播。":
                L"请让同事共享文稿。未发现房间时，粘贴发起人的邀请后申请加入。";
            if(s.at(2)==L"guest"&&!joined)hint=s.at(3)==L"waiting"?L"本机已确认，请等待对方确认。":s.at(1);
            EnableWindow(el(REFRESH),TRUE);
        }
        Text focus;
        bool urgent=false;
        for(size_t i=1;i<data.size();i++){
            const auto& key=data[i].at(1);
            if((key.starts_with(L"issue")||key.starts_with(L"pair"))&&
               std::none_of(people.begin(),people.end(),[&](const auto& before){return before.at(1)==key;}))
                {urgent=true;focus=key;break;}
        }
        if(urgent){logging=false;caption(HISTORY,L"修改记录");}
        caption(NOTE,(s.at(4).empty()?Text{}:L"房间 "+s.at(4)+L"    ")+s.at(1));
        caption(STATS,s.at(7));
        if(internet&&!s.at(12).empty())caption(NOTE,s.at(2)==L"host"?
            L"邀请含公网地址，2 分钟内私发并粘贴对方的回码。":L"请立即私发回码，等待最长 60 秒，邀请过期即失效。");
        caption(STOP,s.at(2)==L"host"?L"结束共享":s.at(2)==L"browse"?(internet?L"取消":L"停止查找"):L"退出协作");
        EnableWindow(el(HISTORY),joined);
        people.assign(data.begin()+1,data.end());render(focus);
        if(urgent&&!visible())ShowWindow(h,SW_SHOWNOACTIVATE);
        return urgent;
    }
    void setHistory(Commands&& data){
        if(data.empty())return;
        data.erase(data.begin());log=std::move(data);if(logging)render();
    }
};
}
