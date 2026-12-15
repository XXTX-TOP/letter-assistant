#pragma once
#include "PeerChannel.hpp"
#include "Controls.hpp"

namespace peers {
enum {ALIAS=301,SHARE,BROWSE,NOTE,LIST,DETAILS,PRIMARY,SECONDARY,HISTORY,REFRESH,STATS,STOP,OVERLAY,INVITE,DIRECT};
class Panel {
    HWND h=nullptr;
    Commands people,log,shown;
    Text hint;
    bool logging=false,publishing=false;
    void setupMode(){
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
        if(id==OVERLAY){setupMode();return;}
        if(id==DIRECT){
            if(!IsWindowEnabled(el(DIRECT)))return;
            if(publishing){
                SetFocus(el(INVITE));
                SendMessageW(el(INVITE),EM_SETSEL,0,-1);
                SendMessageW(el(INVITE),WM_COPY,0,0);
                caption(NOTE,L"仅向要加入的同事发送此邀请。");
            }else{
                auto text=contents(el(INVITE));
                if(text.empty()){SetFocus(el(INVITE));caption(NOTE,L"请粘贴发起人的完整邀请。");return;}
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
        CheckDlgButton(h,OVERLAY,BST_UNCHECKED);
        publishing=false;caption(INVITE,L"");caption(DIRECT,L"申请加入");caption(STATS,L"");
        SendMessageW(el(INVITE),EM_SETREADONLY,FALSE,0);
        caption(STOP,L"退出协作");caption(HISTORY,L"修改记录");
        for(int id:{ALIAS,SHARE,BROWSE,OVERLAY})EnableWindow(el(id),TRUE);
        for(int id:{STOP,HISTORY,REFRESH,INVITE,DIRECT})EnableWindow(el(id),FALSE);
        render();setupMode();
    }
    void connecting(){
        caption(NOTE,L"正在连接…");
        for(int id:{ALIAS,SHARE,BROWSE,OVERLAY})EnableWindow(el(id),FALSE);
        EnableWindow(el(STOP),TRUE);
    }
    void joining(){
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
        publishing=s.at(2)==L"host"&&!s.at(9).empty();
        CheckDlgButton(h,OVERLAY,overlay?BST_CHECKED:BST_UNCHECKED);
        if(!browse&&!resume&&contents(el(INVITE))!=s.at(9))caption(INVITE,s.at(9));
        SendMessageW(el(INVITE),EM_SETREADONLY,publishing,0);
        caption(DIRECT,publishing?L"复制邀请":resume?L"重新连接":L"申请加入");
        EnableWindow(el(INVITE),publishing||browse||resume);
        EnableWindow(el(DIRECT),publishing||browse||(resume&&!dialing));
        if(browse)hint=overlay?L"请粘贴同事提供的跨网邀请，再申请加入。不会向局域网广播。":
            L"请让同事共享文稿。未发现房间时，粘贴发起人的邀请后申请加入。";
        if(s.at(2)==L"guest"&&!joined)hint=s.at(3)==L"waiting"?L"本机已确认，请等待对方确认。":s.at(1);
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
        caption(STOP,s.at(2)==L"host"?L"结束共享":s.at(2)==L"browse"?L"停止查找":L"退出协作");
        EnableWindow(el(REFRESH),TRUE);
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
