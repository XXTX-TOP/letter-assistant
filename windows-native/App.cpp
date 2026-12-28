#include "Controls.hpp"
#include "WorkspaceLayout.hpp"
#include "PeerRoom.hpp"
#include "Help.hpp"
#include "NoticeSettings.hpp"
#include "Records.hpp"
#include "CompletionHistory.hpp"
#include <unordered_map>
#include <chrono>
#include <imm.h>

namespace {
enum Action {
    NEW_DOC=101,OPEN_DOC,SAVE_DOC,WORD_DOC,PDF_DOC,ARCHIVE,ABOUT,EXIT_APP,CHOOSER,APPEND_ROW,
    EMBED,BOLD_MARK,LINE_MARK,RED_MARK,CLEAR_MARK,CHECK_DOC,ZOOM_OUT,ZOOM_IN,ZOOM_FIT,
    PRINT_VIEW,OPEN_HISTORY,COLLABORATE,RECENT_DOC,UNDO_EDIT,PASTE_EDIT,CUT_EDIT,COPY_EDIT,SELECT_ALL,SAVE_TEMPLATE,
    SHOW_LOG,FONT_GUIDE,DISMISS_NOTE,NOTICE_SETUP,OPEN_STAGING,OPEN_REGISTER,WORD_COMPLETION,LEARN_TOGGLE,LEARN_CLEAR,
    FORM_PANEL=201,PREVIEW,BRAND,FORM_INFO,PROOF,STATUS,AUTHOR,NOTE_TEXT,FIELD_START=1000
};
constexpr UINT_PTR LAYOUT_TIMER=71,DRAFT_TIMER=72,GHOST_TIMER=91,LEARN_TIMER=92;
constexpr UINT GHOST_IDLE_MS=75;
constexpr unsigned GHOST_REARM_LIMIT=32;
using GhostClock=std::chrono::steady_clock;
// Round only the remaining time up; the real deadline is never rounded/moved.
UINT ghostRemaining(GhostClock::duration remaining,UINT idle){
    const auto ms=std::chrono::ceil<std::chrono::milliseconds>(remaining).count();
    return static_cast<UINT>(std::clamp<long long>(ms,1,idle));
}
constexpr UINT FOCUS_MOVE=WM_APP+3,SELF_CHECK=WM_APP+4;
constexpr wchar_t CLASS_NAME[]=L"XXTX.Letter.Windows";
constexpr wchar_t DRAFT_TYPE[]=L"可编辑文稿 (*.json)\0*.json\0\0";
constexpr wchar_t TEMPLATE_TYPE[]=L"文书模板 (*.模板.json)\0*.模板.json\0\0";
constexpr wchar_t WORD_TYPE[]=L"可编辑 Word 文档 (*.docx)\0*.docx\0\0";
constexpr wchar_t PDF_TYPE[]=L"PDF 文档 (*.pdf)\0*.pdf\0\0";
struct Field {
    HWND label=nullptr,edit=nullptr;
    Text path,append,value,caption;
    std::vector<Text> choices;
    int top=0,height=0,rows=0;
    bool changed=false;
};
class Workspace {
    HWND win=nullptr,panel=nullptr,view=nullptr,combo=nullptr,active=nullptr;
    Theme ui;
    Canvas canvas;
    Engine model;
    peers::Room room{model};
    Text lastPeerStatus;
    LayoutWorker layout;
    DraftWriter drafts;
    using Target=std::shared_ptr<storage::DraftTarget>;
    Target draftTarget;
    Text parallelHint;
    Text lastKind;
    Exports exports;
    Path root;
    CompletionHistory history;
    std::vector<Text> kinds;
    Text kind;
    std::vector<Field> fields;
    std::unordered_map<HWND,size_t> lookup;
    Scroll form;
    bool restoring=false,unsaved=false,checkMode=false,fullPage=false,ending=false;
    int flushedEmbed=-1;
    bool inComposition=false,showNotice=false,imeCommitted=false;
    struct Completion {
        HWND field=nullptr;
        Text kind,value,source,primary;
        size_t pos=0;
        std::vector<Text> choices,learningIds;
    };
    struct LearningProof {
        HWND field=nullptr;Text id,suffix;size_t pos=0,length=0;ULONGLONG due=0;bool confirmed=false;
    };
    std::optional<LearningProof> learned;
    unsigned rollbackDepth=0;
    HWND ghostView=nullptr;
    std::optional<Completion> ghost;
    bool ghostPainted=false;
    HWND ghostPending=nullptr;
    GhostClock::time_point ghostDeadline{};
    unsigned ghostRearms=0;
    UINT ghostIdleMs=GHOST_IDLE_MS; // Only the private synthetic self-check overrides this interval.
    const char* ghostPhase="initial";
    UINT ghostCancelMessage=0;

    size_t revision=0;
    int hot=-1,formWidth=450;
    int px(int x)const{return ui.px(x);}
    HWND get(int id)const{return GetDlgItem(win,id);}
    void status(const Text& label){SetWindowTextW(get(STATUS),(parallelHint+label).c_str());}
    void alert(const Text& msg){
        if(checkMode){storage::put(root/L"failure.txt",utf8(msg));PostQuitMessage(2);}
        else MessageBoxW(win,msg.c_str(),L"项目文书助手",MB_ICONWARNING|MB_OK);
    }
    void menu(){
        auto bar=CreateMenu();
        auto group=[&](const wchar_t* title,std::initializer_list<std::pair<int,const wchar_t*>> entries){
            auto m=CreatePopupMenu();
            for(auto [key,name]:entries)AppendMenuW(m,key?MF_STRING:MF_SEPARATOR,key,name);
            AppendMenuW(bar,MF_POPUP,(UINT_PTR)m,title);
        };
        group(L"文件(&F)",{{NEW_DOC,L"新建当前文种\tCtrl+N"},{OPEN_DOC,L"打开草稿或模板…\tCtrl+O"},
          {SAVE_DOC,L"另存草稿…\tCtrl+S"},{SAVE_TEMPLATE,L"另存当前文种为模板…"},{RECENT_DOC,L"本机草稿文件夹"},{OPEN_HISTORY,L"历史草稿文件夹"},{0,L""},{CHECK_DOC,L"检查填写"},
          {WORD_DOC,L"导出 Word…\tCtrl+Shift+S"},{PDF_DOC,L"导出 PDF…\tCtrl+P"},{OPEN_REGISTER,L"发文台账(&R)…"},{ARCHIVE,L"导出存档"},{OPEN_STAGING,L"查看暂存副本"},
          {0,L""},{EXIT_APP,L"退出\tAlt+F4"}});
        group(L"编辑(&E)",{{UNDO_EDIT,L"撤销输入\tCtrl+Z"},{CUT_EDIT,L"剪切\tCtrl+X"},{COPY_EDIT,L"复制\tCtrl+C"},
          {PASTE_EDIT,L"粘贴\tCtrl+V"},{SELECT_ALL,L"全选\tCtrl+A"},{0,L""},{BOLD_MARK,L"加粗\tCtrl+B"},
          {LINE_MARK,L"下划线\tCtrl+U"},{RED_MARK,L"标红"},{CLEAR_MARK,L"清除格式"},{0,L""},{WORD_COMPLETION,L"本地文字联想…\tF8"},{LEARN_TOGGLE,L"启用或停用本机备选词学习…"},{LEARN_CLEAR,L"清空本机备选词学习…"},{APPEND_ROW,L"添加明细"}});
        group(L"视图(&V)",{{ZOOM_FIT,L"适合宽度\tCtrl+0"},{ZOOM_OUT,L"缩小"},{ZOOM_IN,L"放大"},
          {PRINT_VIEW,L"切换整页预览\tF6"}});
        group(L"协作(&C)",{{COLLABORATE,L"同网协作…\tCtrl+J"}});
        group(L"帮助(&H)",{{ABOUT,L"使用手册\tF1"},{SHOW_LOG,L"更新日志"},{FONT_GUIDE,L"字体说明"}});
        SetMenu(win,bar);
    }
    HWND label(int id,const Text& title,HFONT f){
        return ui.add(win,L"STATIC",title,id,SS_LEFT|SS_CENTERIMAGE|SS_ENDELLIPSIS|SS_NOPREFIX,f);
    }
    HWND button(int id,const Text& title){
        return ui.add(win,L"BUTTON",title,id,BS_OWNERDRAW|WS_TABSTOP,ui.strong);
    }
    static LRESULT CALLBACK pane(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR data){
        Workspace& app=*(Workspace*)data;
        try{
            if(msg==WM_VSCROLL){
                const Scroll& s=id==FORM_PANEL?app.form:app.canvas.scroll;
                app.scroll(id,s.to(h,LOWORD(w),app.px(40)));return 0;
            }
            if(id==PREVIEW&&msg==WM_HSCROLL){
                app.canvas.pan(h,app.canvas.horizontal.to(h,LOWORD(w),app.px(40),SB_HORZ));return 0;
            }
            if(msg==WM_MOUSEWHEEL||msg==WM_MOUSEHWHEEL)return SendMessageW(app.win,msg,w,l);
            if(id==FORM_PANEL){
                if(msg==WM_COMMAND||msg==WM_CTLCOLOREDIT||msg==WM_CTLCOLORSTATIC||msg==WM_DRAWITEM)
                    return SendMessageW(app.win,msg,w,l);
                if(msg==WM_ERASEBKGND){
                    auto r=client(h);FillRect((HDC)w,&r,app.ui.paper);return 1;
                }
                if(msg==WM_PRINTCLIENT){
                    auto r=client(h);FillRect((HDC)w,&r,app.ui.paper);return 0;
                }
                if(msg==WM_PAINT){
                    PAINTSTRUCT ps{};auto dc=BeginPaint(h,&ps);FillRect(dc,&ps.rcPaint,app.ui.paper);EndPaint(h,&ps);return 0;
                }
            }else{
                if(msg==WM_ERASEBKGND)return 1;
                if(msg==WM_PAINT){
                    PAINTSTRUCT ps{};auto dc=BeginPaint(h,&ps);
                    try{app.canvas.paint(h,dc);}catch(...){EndPaint(h,&ps);throw;}
                    EndPaint(h,&ps);return 0;
                }
                if(msg==WM_PRINTCLIENT){app.canvas.paint(h,(HDC)w);return 0;}
            }
            if(msg==WM_NCDESTROY)RemoveWindowSubclass(h,pane,id);
        }catch(const std::exception& e){app.alert(wide(e.what()));return 0;}
        return DefSubclassProc(h,msg,w,l);
    }
    static LRESULT CALLBACK writing(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR data){
        Workspace& app=*(Workspace*)data;
        // Track only the immediately prior confirmed public insertion.
        // Native Undo/backspace may synchronously re-enter this subclass
        // and EN_CHANGE. Observe the outer transaction once.
        const bool outer=app.rollbackDepth==0;
        bool retract=false;
        if(app.learned&&outer){
            const bool same=app.learned->field==h;
            const bool undo=msg==EM_UNDO||msg==WM_UNDO||
                (msg==WM_KEYDOWN&&w=='Z'&&GetKeyState(VK_CONTROL)<0)||
                (msg==WM_CHAR&&w==26);
            const bool back=(msg==WM_CHAR&&w==VK_BACK)||
                (msg==WM_KEYDOWN&&w==VK_BACK);
            if(same&&(undo||back)&&app.learned->confirmed&&app.learningIntact()){
                retract=true;++app.rollbackDepth;
            }else if(app.learningCancels(msg,w)){
                app.clearLearning();
            }
        }else if(app.learned&&!outer&&(msg==WM_SETTEXT||msg==WM_KILLFOCUS||msg==WM_IME_STARTCOMPOSITION||msg==WM_NCDESTROY)){
            app.clearLearning();
        }
        // Cancel before changes to content, caret, selection or geometry.
        switch(msg){
        case WM_SETTEXT:case EM_REPLACESEL:case EM_UNDO:case WM_UNDO:
        case WM_PASTE:case WM_CUT:case WM_CLEAR:case EM_SETSEL:
        case WM_CHAR:case WM_KEYDOWN:case WM_SYSKEYDOWN:
        case WM_LBUTTONDOWN:case WM_LBUTTONDBLCLK:case WM_RBUTTONDOWN:
        case WM_KILLFOCUS:case WM_SETFOCUS:case WM_CANCELMODE:
        case WM_MOUSEWHEEL:case WM_VSCROLL:case WM_HSCROLL:case EM_LINESCROLL:
        case EM_SETRECT:case EM_SETRECTNP:case EM_SCROLL:case EM_SCROLLCARET:
        case WM_SHOWWINDOW:case WM_ENABLE:case WM_CONTEXTMENU:
        case WM_WINDOWPOSCHANGING:case WM_SETFONT:
        case WM_IME_STARTCOMPOSITION:case WM_IME_COMPOSITION:case WM_IME_ENDCOMPOSITION:
        case WM_NCDESTROY:if(app.ghostPending||app.ghost)app.ghostCancelMessage=msg;app.clearGhost();break;
        }
        // Multiline EDIT does not send EN_CHANGE for WM_SETTEXT. Mark it
        // explicitly for programmatic replacements and assistive input.
        if(msg==WM_SETTEXT&&!app.restoring&&app.lookup.count(h)){
            auto ok=DefSubclassProc(h,msg,w,l);
            if(ok){app.fields[app.lookup.at(h)].changed=true;app.unsaved=true;app.schedule();}
            return ok;
        }
        if(msg==WM_IME_STARTCOMPOSITION){app.imeCommitted=false;app.inComposition=true;app.room.composition(true);}
        if(msg==WM_IME_COMPOSITION&&(l&GCS_RESULTSTR))app.imeCommitted=true;
        const bool committedIME=msg==WM_IME_ENDCOMPOSITION&&app.imeCommitted;
        if(msg==WM_IME_ENDCOMPOSITION){
            app.imeCommitted=false;app.inComposition=false;app.room.composition(false);
            if(app.unsaved)app.schedule();
        }
        if(msg==WM_MOUSEWHEEL){
            SCROLLINFO info{sizeof(info),SIF_ALL};
            if(!GetScrollInfo(h,SB_VERT,&info)||info.nMax+1<=int(info.nPage)||
               (GET_WHEEL_DELTA_WPARAM(w)>0&&info.nPos<=0)||
               (GET_WHEEL_DELTA_WPARAM(w)<0&&info.nPos+int(info.nPage)>info.nMax))
                return SendMessageW(app.win,msg,w,l);
        }
        if(msg==WM_NCDESTROY)RemoveWindowSubclass(h,writing,id);
        auto result=DefSubclassProc(h,msg,w,l);
        if(retract){--app.rollbackDepth;app.finishLearningUndo();}
        // Only real committed typing / IME completion triggers automatically.
        // Programmatic text replacement, Undo, selection and navigation do not.
        if((msg==WM_CHAR&&w>=0x20&&w!=0x7f&&GetKeyState(VK_CONTROL)>=0&&GetKeyState(VK_MENU)>=0)
           ||committedIME)app.queueGhost(h);
        return result;
    }
    void updateRoom(){
        bool online=room.active();
        if(online){clearGhost();clearLearning();}
        EnableWindow(combo,!online);
        EnableWindow(get(NEW_DOC),!online);EnableWindow(get(OPEN_DOC),!online);
        SetWindowTextW(get(COLLABORATE),online?L"协作中":L"同网协作");
        auto next=room.status();
        if(next!=lastPeerStatus){
            lastPeerStatus=next;
            SetWindowTextW(win,(kind+L"  —  项目文书助手"+(next.empty()?Text{}:L"    ·    "+next)).c_str());
        }
    }
    static DWORD offsetFor(const Text& prior,const Text& next,DWORD x){
        size_t n=std::min(prior.size(),next.size()),p=0,t=0;
        while(p<n&&prior[p]==next[p])p++;
        while(t<n-p&&prior[prior.size()-1-t]==next[next.size()-1-t])t++;
        if(x<=p)return x;
        if(x>=prior.size()-t)return DWORD(next.size()-std::min<size_t>(t,prior.size()-std::min(prior.size(),size_t(x))));
        return DWORD(std::min<size_t>(x,next.size()-t));
    }
    void patchForm(){
        // Shape changes may add a row. For ordinary edits keep the HWNDs
        // (and the user's undo stack for all unchanged fields) intact.
        HWND focused=GetFocus();
        const bool hasFocus=lookup.count(focused)!=0;
        const auto key=hasFocus?fields[lookup.at(focused)].path:Text{};
        DWORD start=0,end=0;
        Text prior;
        if(hasFocus&&fields[lookup.at(focused)].choices.empty()){
            SendMessageW(focused,EM_GETSEL,(WPARAM)&start,(LPARAM)&end);
            prior=contents(focused);
        }
        const auto& items=model.commands;
        bool same=items.size()==fields.size()+1;
        for(size_t i=0;same&&i<fields.size();++i){
            const auto& item=items.at(i+1);
            const auto& field=fields[i];
            if(item[0]==L"field"){
                same=field.path==item.at(1)&&field.rows==std::clamp(number(item.at(4)),1,20)&&
                     field.choices.empty()==(item.size()<=7)&&field.caption==item.at(2);
            }else if(item[0]==L"section")same=field.label&&!field.edit&&field.caption==item.at(1);
            else same=item[0]==L"repeat"&&field.edit&&!field.label&&field.caption==item.at(1)&&field.append==(item.size()>2?item[2]:L"");
        }
        if(!same)populate(form.offset);
        else{
            restoring=true;
            try{
                flushedEmbed=-1;CheckDlgButton(win,EMBED,items.at(0).at(2)==L"1"?BST_CHECKED:BST_UNCHECKED);
                for(size_t i=0;i<fields.size();i++){
                    auto& f=fields[i];if(f.path.empty())continue;
                    const auto& value=items.at(i+1).at(3);
                    if(f.value==value)continue;
                    if(f.choices.empty())SetWindowTextW(f.edit,windowsLines(value).c_str());
                    else{
                        auto found=std::find(f.choices.begin(),f.choices.end(),value);
                        SendMessageW(f.edit,CB_SETCURSEL,found==f.choices.end()?-1:int(found-f.choices.begin()),0);
                    }
                    f.value=value;
                }
            }catch(...){restoring=false;throw;}
            restoring=false;
        }
        if(hasFocus){
            for(auto& f:fields)if(f.path==key){
                if(!same)SetFocus(f.edit);
                if(f.choices.empty()){
                    auto value=windowsLines(f.value);
                    if(!same||value!=prior){
                        SendMessageW(f.edit,EM_SETSEL,offsetFor(prior,value,start),offsetFor(prior,value,end));
                        SendMessageW(f.edit,EM_SCROLLCARET,0,0);
                    }
                }
                break;
            }
        }
    }
    bool takePeerDraft(const Text& dest,const std::string& draft,bool first){
        Target next;
        if(first){saveLast();next=targetFor(dest);keepPrevious(dest);}
        else if(dest!=kind)throw std::runtime_error("文种不符，请重新加入。");
        KillTimer(win,LAYOUT_TIMER);
        model.call("peerLoad",draft);
        if(first){useTarget(std::move(next));populate();canvas.resetPosition();}
        else patchForm();
        unsaved=true;SetTimer(win,DRAFT_TIMER,850,nullptr);
        try{preview();}
        catch(const std::exception& e){status(L"收到修改，预览暂缓    "+wide(e.what()));}
        return true;
    }
    Path preservePeerDraft(bool history){
        // A child can exit between a keystroke and the normal autosave.
        // The IME end handler will schedule the committed text separately.
        if(inComposition&&!history)return {};
        saveLast();
        if(!history)return {};
        const auto file=historyPath(kind);
        storage::put(file,*model.snapshot());
        return file;
    }
    void create(){
        room.setup(win,root,[this]{flush();},[this]{updateRoom();},
                   [this](bool history){preservePeerDraft(history);},
                   [this](const Text& k,const std::string& s,bool first){return takePeerDraft(k,s,first);});
        menu();
        label(BRAND,L"项目文书助手",ui.heading);
        combo=ui.add(win,L"COMBOBOX",L"",CHOOSER,CBS_DROPDOWNLIST|CBS_HASSTRINGS|WS_VSCROLL|WS_TABSTOP,ui.strong);
        model.call("list");
        for(const auto& a:model.commands){
            kinds.push_back(a.at(1));SendMessageW(combo,CB_ADDSTRING,0,(LPARAM)a[1].c_str());
        }
        SendMessageW(combo,CB_SETDROPPEDWIDTH,px(350),0);
        for(auto [key,title]:std::initializer_list<std::pair<int,const wchar_t*>>{
               {NEW_DOC,L"新建"},{OPEN_DOC,L"打开"},{SAVE_DOC,L"存草稿"},{ARCHIVE,L"存档"},{WORD_DOC,L"导出 Word"},
               {PDF_DOC,L"导出 PDF"},{BOLD_MARK,L"加粗"},{LINE_MARK,L"下划线"},{RED_MARK,L"标红"},
               {CLEAR_MARK,L"清除格式"},{CHECK_DOC,L"检查"},{COLLABORATE,L"同网协作"},{ZOOM_OUT,L"−"},{ZOOM_IN,L"＋"},{ZOOM_FIT,L"适宽"}})
            button(key,title);
        ui.add(win,L"BUTTON",L"嵌入字体",EMBED,WS_TABSTOP|BS_AUTOCHECKBOX,ui.caption);
        label(PROOF,L"实时预览",ui.strong);
        label(STATUS,L"就绪",ui.caption);
        label(AUTHOR,L"作者  熊世洁    反馈 xiongshijie@dotmail.com    v" LA_VERSION,ui.caption);
        label(NOTE_TEXT,L"",ui.caption);
        button(SHOW_LOG,L"更新日志");button(FONT_GUIDE,L"字体说明");button(DISMISS_NOTE,L"知道了");
        panel=control(win,L"STATIC",L"",FORM_PANEL,WS_CLIPCHILDREN|WS_VSCROLL,WS_EX_CONTROLPARENT);
        view=control(win,L"STATIC",L"",PREVIEW,WS_VSCROLL|WS_HSCROLL);
        SetWindowSubclass(panel,pane,FORM_PANEL,(DWORD_PTR)this);
        SetWindowSubclass(view,pane,PREVIEW,(DWORD_PTR)this);
        std::filesystem::create_directories(root/L"Drafts");
        std::filesystem::create_directories(root/L"Records");
        std::filesystem::create_directories(root/L"History");
        try{
            model.call("completionLearningIds","{}");
            history.initialize(model.commands);
        }catch(...){ /* Optional history never blocks the editor. */ }
        resize();
        Text last=kinds.front();
        const Path lastPath=root/L"active.txt";
        if(std::filesystem::exists(lastPath)){
            try{
                auto k=wide(storage::read(lastPath,512));
                if(std::find(kinds.begin(),kinds.end(),k)!=kinds.end())last=lastKind=k;
            }catch(...){}
        }
        chooseKind(last,false);
    }
    void announce(){
        // Only remember the displayed version. Font availability is rechecked
        // when the user opens the manual and never persisted.
        const Path seen=root/L"handbook-version.txt";
        const auto version=utf8(LA_VERSION);
        try{if(storage::read(seen,64)==version)return;}catch(...){}
        const auto fonts=OriginalFonts::check();
        const Text notice=L"v" LA_VERSION L"    "+fonts.summary()+L"。原生版使用内置备用字体。";
        SetWindowTextW(get(NOTE_TEXT),notice.c_str());
        showNotice=true;
        resize();
        try{storage::put(seen,version);}catch(...){} // Read-only profiles can still use the app.
    }
    void paintBars(bool flush=false){
        const auto r=client(win);
        const int bottom=std::max(0,int(r.bottom)-px(38));
        RECT topBar{0,0,r.right,px(101)+(showNotice?px(40):0)};
        RECT footBar{0,bottom,r.right,r.bottom};
        // WS_CLIPCHILDREN excludes the buttons from a parent-only InvalidateRect.
        // Paint both old gaps and new controls, without repainting the document.
        const UINT flags=RDW_INVALIDATE|RDW_ERASE|RDW_ALLCHILDREN|(flush?RDW_UPDATENOW:0);
        RedrawWindow(win,&topBar,nullptr,flags);
        RedrawWindow(win,&footBar,nullptr,flags);
    }
    void resize(){
        if(!panel||IsIconic(win))return;
        const auto r=client(win);if(!r.right||!r.bottom)return;
        const int width=r.right,height=r.bottom;
        const bool compactBar=width<px(920);
        const int gutter=px(compactBar?10:16),step=px(compactBar?5:7);
        int left=gutter,top=px(11),h=px(34);
        WorkspacePositions batch;
        auto place=[&](int id,int logical,bool visible=true){
            batch.add(get(id),left,top,px(logical),h,visible);
            left+=px(logical)+step;
        };
        const int shortAction=compactBar?50:68,save=compactBar?66:80,output=compactBar?86:105;
        const int actions=width-gutter-3*px(shortAction)-px(save)-2*px(output)-5*step;
        const bool brand=actions-gutter>=px(compactBar?240:265)+2*step;
        if(brand)place(BRAND,compactBar?118:134);
        else batch.add(get(BRAND),0,0,0,0,false);
        batch.add(combo,left,top+px(4),std::min(px(width<px(1110)?187:256),actions-left-step),px(480));
        left=actions;
        place(NEW_DOC,shortAction);place(OPEN_DOC,shortAction);place(SAVE_DOC,save);
        place(ARCHIVE,shortAction);place(PDF_DOC,output);place(WORD_DOC,output);

        formWidth=fullPage?0:(compactBar?std::clamp(integer(width*.47),px(344),px(416)):
                                    std::clamp(integer(width*.39),px(424),px(624)));
        top=px(62);left=gutter;h=px(29);
        place(BOLD_MARK,compactBar?44:56,!fullPage);place(LINE_MARK,compactBar?56:70,!fullPage);
        place(RED_MARK,compactBar?44:56,!fullPage);place(CLEAR_MARK,compactBar?66:82,!fullPage);
        place(EMBED,compactBar?86:92,!fullPage);
        left=formWidth+gutter;
        place(CHECK_DOC,compactBar?48:66);place(COLLABORATE,compactBar?72:87);
        const int delta=compactBar?30:36,fit=compactBar?48:60;
        const int zoomLeft=width-gutter-2*px(delta)-px(fit)-2*step;
        const int proofWidth=zoomLeft-left-step;
        batch.add(get(PROOF),left,top,proofWidth,h,proofWidth>=px(40));
        left=zoomLeft;place(ZOOM_OUT,delta);place(ZOOM_IN,delta);place(ZOOM_FIT,fit);

        int y=px(101);
        top=y+px(5);left=width-gutter-2*px(84)-px(72)-2*step;
        batch.add(get(NOTE_TEXT),gutter,top,left-gutter-step,h,showNotice);
        place(SHOW_LOG,84,showNotice);place(FONT_GUIDE,84,showNotice);place(DISMISS_NOTE,72,showNotice);
        if(showNotice)y+=px(40);
        int body=height-y-px(37);
        batch.add(panel,0,y,formWidth-1,body,!fullPage);
        batch.add(view,formWidth,y,width-formWidth,body);
        batch.add(get(STATUS),gutter,height-px(34),width-px(441),px(30));
        batch.add(get(AUTHOR),width-px(390),height-px(34),px(380),px(30));
        batch.apply();
        if(!fullPage)arrangeFields(form.offset);
        canvas.arrange(view,ui);
        updateProof();
        paintBars();
    }
    void updateProof(){
        auto& b=canvas.book;
        Text sheet=std::abs(std::min(b.width,b.height)-11906)<10?L"A4":L"原稿";
        HWND proof=get(PROOF);
        Text label=b.warning;
        if(label.empty()){
            // Fixed width thresholds truncate "120%" on machines using a fallback
            // font. Drop spacing and optional details before dropping the zoom.
            const auto pages=std::to_wstring(b.pages.size());
            const auto percent=std::to_wstring(integer(canvas.scale*144000./ui.dpi))+L"%";
            const auto summary=sheet+L" · "+pages+L" 页  "+percent;
            const Text choices[]={L"实时预览    "+summary,summary,
                                  sheet+L"·"+pages+L"页 "+percent,pages+L"页 "+percent};
            const int width=client(proof).right-px(4);
            const Text* best=&percent;
            if(auto dc=GetDC(proof)){
                auto old=SelectObject(dc,ui.strong);
                for(const auto& choice:choices){
                    SIZE extent{};
                    if(GetTextExtentPoint32W(dc,choice.c_str(),int(choice.size()),&extent)&&extent.cx<=width){
                        best=&choice;break;
                    }
                }
                SelectObject(dc,old);ReleaseDC(proof,dc);
            }
            label=*best;
        }
        if(contents(proof)!=label)SetWindowTextW(proof,label.c_str());
    }
    void arrangeFields(int pos){
        clearGhost();
        if(!panel||fullPage)return;
        auto bounds=client(panel);
        int top=px(18);
        for(auto& f:fields){
            bool button=!f.label;
            f.top=top;f.height=button?px(38):f.edit?px(27+12+f.rows*23):px(32);
            top+=f.height+px(button?20:14);
        }
        form.adjust(panel,top+px(16),bounds.bottom,pos);
        int w=client(panel).right-2*px(19);
        WorkspacePositions batch;
        for(auto& f:fields){
            const int y=f.top-form.offset;
            auto set=[&](HWND h,int start,int height){
                const bool visible=start+height>=-px(60)&&start<bounds.bottom+px(60);
                batch.add(h,px(19),std::clamp(start,-20000,20000),w,height,visible);
            };
            if(f.label)set(f.label,y,px(24));
            if(f.edit){
                int before=f.label?px(27):0;
                set(f.edit,y+before,f.choices.empty()?f.height-before:px(350));
            }
        }
        batch.apply();
        InvalidateRect(panel,nullptr,TRUE);
    }
    void scroll(int id,int pos){
        if(id==FORM_PANEL)arrangeFields(pos);
        else{
            auto& s=canvas.scroll;
            if(s.offset!=std::clamp(pos,0,s.limit())){
                s.adjust(view,s.extent,s.height,pos);InvalidateRect(view,nullptr,FALSE);
            }
        }
    }
    void populate(int at=0){
        clearGhost();clearLearning();
        restoring=true;active=nullptr;inComposition=false;imeCommitted=false;room.composition(false);
        SendMessageW(panel,WM_SETREDRAW,FALSE,0);
        lookup.clear();
        for(auto& f:fields){
            if(f.edit)DestroyWindow(f.edit);
            if(f.label)DestroyWindow(f.label);
        }
        fields.clear();
        for(const auto& a:model.commands){
            if(a[0]==L"kind"){
                kind=a.at(1);
                int i=int(std::find(kinds.begin(),kinds.end(),kind)-kinds.begin());
                SendMessageW(combo,CB_SETCURSEL,i,0);
                flushedEmbed=-1;CheckDlgButton(win,EMBED,a.at(2)==L"1"?BST_CHECKED:BST_UNCHECKED);
                lastPeerStatus.clear();
                if(room.active())updateRoom();
                else SetWindowTextW(win,(kind+L"  —  项目文书助手").c_str());
                continue;
            }
            Field f;
            if(a[0]==L"field"||a[0]==L"section"){
                bool header=a[0]==L"section";
                f.caption=a.at(header?1:2);
                f.label=ui.add(panel,L"STATIC",f.caption,-1,SS_LEFT|SS_NOPREFIX|SS_CENTERIMAGE|SS_ENDELLIPSIS,
                               header?ui.heading:ui.strong);
                if(!header){
                    f.path=a.at(1);f.value=a.at(3);f.rows=std::clamp(number(a.at(4)),1,20);
                    if(a.size()>7){
                        f.edit=ui.add(panel,L"COMBOBOX",L"",FIELD_START+int(fields.size()),
                             CBS_DROPDOWNLIST|CBS_HASSTRINGS|WS_TABSTOP|WS_VSCROLL,ui.normal);
                        std::wistringstream keys(a.at(6)),labels(a.at(7));Text key,title;
                        int initial=-1;
                        while(std::getline(keys,key,L'\n')&&std::getline(labels,title,L'\n')){
                            if(key==a.at(3))initial=int(f.choices.size());
                            SendMessageW(f.edit,CB_ADDSTRING,0,(LPARAM)title.c_str());
                            f.choices.push_back(key);
                        }
                        SendMessageW(f.edit,CB_SETCURSEL,initial,0);
                    }else{
                    auto flags=WS_TABSTOP|ES_NOHIDESEL|(f.rows>1?(ES_MULTILINE|ES_WANTRETURN|ES_AUTOVSCROLL|WS_VSCROLL):ES_AUTOHSCROLL);
                    f.edit=ui.add(panel,L"EDIT",windowsLines(a.at(3)),FIELD_START+int(fields.size()),flags,ui.normal,WS_EX_CLIENTEDGE);
                    auto maxChars=number(a.at(5));
                    SendMessageW(f.edit,EM_SETLIMITTEXT,maxChars?maxChars*(f.rows>1?2:1):50000,0);
                    SendMessageW(f.edit,EM_SETMARGINS,EC_LEFTMARGIN|EC_RIGHTMARGIN,MAKELPARAM(px(8),px(8)));
                    SetWindowSubclass(f.edit,writing,1,(DWORD_PTR)this);
                    }
                    lookup[f.edit]=fields.size();
                }
            }else if(a[0]==L"repeat"){
                f.caption=a.at(1);f.append=a.size()>2?a.at(2):L"";
                const bool add=f.append.rfind(L"remove:",0)!=0&&f.append.rfind(L"paste:",0)!=0&&f.append!=L"noUnits"&&f.append!=L"noticeLogos"&&f.append!=L"handover:nextDay"&&!f.append.starts_with(L"figure:up:")&&!f.append.starts_with(L"figure:remove:");
                f.edit=ui.add(panel,L"BUTTON",add?L"＋ "+a.at(1):a.at(1),f.append==L"noticeLogos"?NOTICE_SETUP:APPEND_ROW,WS_TABSTOP|BS_OWNERDRAW,ui.strong);
            }else continue;
            fields.push_back(std::move(f));
        }
        SendMessageW(panel,WM_SETREDRAW,TRUE,0);
        if(fullPage)ShowWindow(panel,SW_HIDE);
        arrangeFields(at);
        restoring=false;
    }
    Path autoPath(const Text& name)const{return root/L"Drafts"/(storage::safeName(name)+L".json");}
    Target targetFor(const Text& name)const{
        return std::make_shared<storage::DraftTarget>(autoPath(name),root/L"History");
    }
    void useTarget(Target next){
        draftTarget=std::move(next);parallelHint.clear();
    }
    void flush(){
        const int embed=IsDlgButtonChecked(win,EMBED);
        if(flushedEmbed==embed&&std::none_of(fields.begin(),fields.end(),[](const Field& f){return f.changed;}))return;
        std::string changed="{\"embed\":\"";
        changed+=embed==BST_CHECKED?"1\"":"0\"";
        for(auto& f:fields)if(f.changed){
            const Text value=f.choices.empty()?contents(f.edit):f.choices.at(SendMessageW(f.edit,CB_GETCURSEL,0,0));
            f.value=value;
            f.value.erase(std::remove(f.value.begin(),f.value.end(),L'\r'),f.value.end());
            changed+=","+quote(f.path)+":"+quote(value);
        }
        model.call("set",changed+"}");flushedEmbed=embed;
        for(auto& f:fields)f.changed=false;
    }
    void rememberKind(){
        if(kind==lastKind)return;
        storage::put(root/L"active.txt",utf8(kind));
        lastKind=kind;
    }
    void saved(){
        rememberKind();unsaved=false;
        const auto& copy=draftTarget->copy();
        if(!copy.empty()){
            parallelHint=L"主稿已变化，本窗口另存到“历史草稿文件夹”    ";
            status(copy.filename().wstring());
        }else if(!exports.busy())status(L"草稿已自动保存    "+canvas.book.status);
    }
    void onDraft(){
        auto done=drafts.take(false);
        if(!done||!unsaved)return;
        if(!done->error.empty()){
            status(L"草稿未保存，请另存    "+done->error);return;
        }
        // An old save can finish between a keystroke and the next preview.
        if(inComposition||flushedEmbed!=int(IsDlgButtonChecked(win,EMBED))||
           std::any_of(fields.begin(),fields.end(),[](const Field& f){return f.changed;}))return;
        if(done->draft==model.snapshot())saved();
    }
    void saveLast(bool background=false){
        KillTimer(win,DRAFT_TIMER);
        if(!unsaved||kind.empty())return;
        flush();
        auto snapshot=model.snapshot();
        if(!draftTarget)throw std::runtime_error("未确定本机草稿位置，请另存副本。");
        if(background){drafts.submit(win,draftTarget,std::move(snapshot));return;}
        // Drain once before the UI can load another document or exit. Retry
        // a failed autosave synchronously and surface any error to the user.
        auto prior=drafts.take(true);
        if(!prior||prior->draft!=snapshot||!prior->error.empty())draftTarget->save(*snapshot);
        saved();
    }
    Path historyPath(const Text& docKind)const{
        return root/L"History"/(storage::stamp()+L" "+storage::safeName(docKind)+L" "+storage::id()+L".json");
    }
    void keepPrevious(const Text& docKind){
        Path path=autoPath(docKind);
        if(!std::filesystem::exists(path))return;
        auto other=historyPath(docKind);
        if(!CopyFileW(path.c_str(),other.c_str(),TRUE))throw std::runtime_error("无法保留原草稿，请检查磁盘空间。");
    }
    void chooseKind(const Text& choice,bool fresh){
        clearLearning();
        if(room.active())throw std::runtime_error("请先结束协作，再切换文稿。");
        KillTimer(win,LAYOUT_TIMER);saveLast();
        auto next=targetFor(choice);
        if(fresh)keepPrevious(choice);
        auto file=autoPath(choice);
        bool existed=!fresh&&std::filesystem::exists(file);
        Text info;
        if(existed){
            try{
                model.call("load",storage::read(file));
                if(model.commands.at(0).at(1)!=choice)throw std::runtime_error("自动草稿文种不符。");
            }
            catch(const std::exception&){
                keepPrevious(choice);
                info=L"上份草稿无法打开，原件已保留在 History 文件夹。";
                existed=false;
            }
        }
        if(!existed)model.call("init",utf8(choice));
        useTarget(std::move(next));populate();unsaved=fresh;
        rememberKind();
        if(fresh)saveLast();
        canvas.resetPosition();
        preview();
        if(!info.empty())alert(info);
        status((existed?L"已恢复    ":L"已新建    ")+kind);
    }
    void loadDraft(const Path& file){
        saveLast();
        std::optional<storage::State> original;
        std::error_code error;
        if(std::filesystem::equivalent(file.parent_path(),root/L"Drafts",error))original.emplace(file);
        const bool namedTemplate=storage::isTemplateFile(file);
        std::string raw=namedTemplate?storage::read(file,2*1024*1024):storage::read(file);
        Engine verify;
        const bool fromTemplate=verify.call(namedTemplate?"loadTemplate":"load",raw)=="preset";
        const Text dest=verify.commands.at(0).at(1);
        auto next=targetFor(dest);
        if(original&&!original->same(storage::State(file)))throw std::runtime_error("草稿在打开时发生变化，请重新选择。");
        if(autoPath(dest)!=file)keepPrevious(dest);
        model.call("load",raw);
        useTarget(std::move(next));populate();unsaved=true;saveLast();
        canvas.resetPosition();
        preview();
        status(fromTemplate?L"已从模板新建草稿。原模板保持不变，请核对项目和落款。":
                            L"已打开草稿。后续自动保存到本机，原文件保持不变。");
    }
    void schedule(){
        room.changed();
        ++revision;
        if(!inComposition){
            SetTimer(win,LAYOUT_TIMER,55,nullptr);
            SetTimer(win,DRAFT_TIMER,950,nullptr);
        }
    }
    void preview(){
        KillTimer(win,LAYOUT_TIMER);
        ++revision;
        flush();layout.submit(win,revision,model.snapshot());
    }
    void onLayout(){
        auto done=layout.take();
        if(!done||done->revision!=revision)return;
        if(!done->error.empty()){status(L"预览暂停    "+done->error);return;}
        canvas.replace(view,ui,std::move(done->book));updateProof();
        if(!exports.busy())status(canvas.book.status+(unsaved?L"    正在编辑":L""));
    }
    void exportDocument(bool pdf){
        if(exports.busy())return;
        room.checkExport();
        flush();
        const auto label=wide(model.call("reviewName"));
        auto draft=model.snapshot();
        const auto ext=pdf?L"pdf":L"docx";
        auto title=storage::safeName(label.empty()?kind:label)+L"."+ext;
        auto file=storage::choose(win,true,title,ext,pdf?PDF_TYPE:WORD_TYPE);
        if(file.empty())return;
        // A modal file dialog can dispatch a peer draft, conflict or disconnect.
        room.checkExport();
        if(draft!=model.snapshot())throw std::runtime_error("选择保存位置时文稿已更新，请核对后重新导出。");
        if(_wcsicmp(file.extension().c_str(),(Text(L".")+ext).c_str())!=0)
            throw std::runtime_error("扩展名与导出类型不一致。");
        exports.begin(win,root,file,std::move(draft),pdf);
        EnableWindow(get(WORD_DOC),FALSE);EnableWindow(get(PDF_DOC),FALSE);
        status(L"正在后台导出当前版本，可继续编辑…");
    }
    void format(int mode){
        if(!active||!lookup.count(active))throw std::runtime_error("请在填写区选中文字。");
        flush();
        DWORD a=0,b=0;SendMessageW(active,EM_GETSEL,(WPARAM)&a,(LPARAM)&b);
        Text s=contents(active);
        if(a>=b||b>s.size())throw std::runtime_error("请先选择需要设置格式的文字。");
        auto off=[&](DWORD where){return size_t(where)-std::count(s.begin(),s.begin()+where,L'\r');};
        std::string action=mode==LINE_MARK?"underline":mode==RED_MARK?"color":mode==BOLD_MARK?"bold":"clear";
        model.call("mark","["+quote(fields[lookup.at(active)].path)+","+std::to_string(off(a))+","+std::to_string(off(b))+
            ",\""+action+"\"]");
        unsaved=true;room.changed();SetFocus(active);
        SendMessageW(active,EM_SETSEL,a,b);
        preview();SetTimer(win,DRAFT_TIMER,750,nullptr);
        status(L"格式已应用到右侧预览和导出文稿");
    }
    Text reportClipboard(bool ledger=false){
        if(!OpenClipboard(win))throw std::runtime_error("剪贴板正忙，请重试。");
        struct Close { ~Close(){ CloseClipboard(); } } close;
        HANDLE data=GetClipboardData(CF_UNICODETEXT);
        if(!data)throw std::runtime_error("请先复制要追加的文字明细，每行一项。");
        const auto n=GlobalSize(data)/sizeof(wchar_t);
        auto begin=static_cast<const wchar_t*>(GlobalLock(data));
        if(!begin)throw std::runtime_error("无法读取剪贴板文字。");
        struct Unlock { HANDLE data; ~Unlock(){ GlobalUnlock(data); } } unlock{data};
        auto end=begin+std::min<size_t>(n,ledger?4000001:50001);
        const auto stop=std::find(begin,end,L'\0');
        if(stop==end)throw std::runtime_error(ledger?"完整台账最多 400 万字，请只复制需要的列。":"请分批复制，每次最多 50000 个字。");
        return Text(begin,stop);
    }
    void focusField(size_t index){
        if(index>=fields.size()||fullPage)return;
        auto& f=fields[index];
        if(!f.edit)return;
        int y=f.top-form.offset;
        if(y<0)arrangeFields(f.top-px(16));
        else if(y+f.height>form.height)arrangeFields(f.top+f.height-form.height+px(15));
        SetFocus(f.edit);
    }
    // A transient read-only local candidate. Never stored, logged, sent to
    // peers or inserted before a fresh explicit choice in the same field.
    static bool safeSuffix(const Text& text){
        if(text.empty()||text.size()>64)return false;
        const Text punctuation=L"，。；：！？、（）《》“”‘’…—";
        return std::all_of(text.begin(),text.end(),[&](wchar_t c){
            return (c>=0x3400&&c<=0x9fff)||punctuation.find(c)!=Text::npos;
        });
    }
    static bool caretVisible(HWND field,HWND panel,POINT& point){
        RECT edit{},clip{};
        if(!GetCaretPos(&point)||!ClientToScreen(field,&point)||
           !GetWindowRect(field,&edit)||!GetWindowRect(panel,&clip))return false;
        return PtInRect(&edit,point)&&PtInRect(&clip,point);
    }
    bool completionField(HWND field) const{
        auto i=lookup.find(field);
        return field&&IsWindow(field)&&GetFocus()==field&&IsWindowVisible(field)&&IsWindowEnabled(field)&&
            !(GetWindowLongPtrW(field,GWL_STYLE)&ES_READONLY)&&!restoring&&!fullPage&&!ending&&!inComposition&&
            !room.active()&&i!=lookup.end()&&fields.at(i->second).path==L"body"&&fields.at(i->second).choices.empty();
    }
    std::optional<Completion> completionFor(){
        HWND field=GetFocus();
        POINT caret{};
        if(!completionField(field)||!caretVisible(field,panel,caret))return {};
        DWORD a=0,b=0;SendMessageW(field,EM_GETSEL,(WPARAM)&a,(LPARAM)&b);
        auto value=contents(field);
        if(a!=b||a==0||a>value.size()||(a<value.size()&&value[a]!=L'\r'&&value[a]!=L'\n'))return {};
        size_t start=a>120?a-120:0;
        auto mark=value.find_last_of(L"\r\n",a-1);
        if(mark!=Text::npos)start=std::max(start,mark+1);
        if(start<a&&value[start]>=0xdc00&&value[start]<=0xdfff)++start;
        if(start>=a)return {};
        // Only the current committed line tail crosses to the existing
        // typed QuickJS request. No arbitrary eval or raw model text.
        model.call("completion",std::string("{\"prefix\":")+quote(value.substr(start,a-start))+"}");
        if(model.commands.size()!=1)return {};
        const auto& row=model.commands.front();
        if(row.size()<5||row.size()>9||row[0]!=L"completion")return {};
        const auto& source=row[1];const auto& primary=row[2];
        const bool noDefault=source==L"general-choices";
        if(source!=L"dictionary"&&source!=L"word"&&source!=L"general"&&source!=L"general-shared"&&!noDefault)return {};
        if((noDefault&&!primary.empty())||(!noDefault&&!safeSuffix(primary)))return {};
        int count=number(row[3]);
        if(count<1||count>10000||size_t(count)<row.size()-4)return {};
        Completion result{field,kind,std::move(value),source,primary,size_t(a),{}, {}};
        size_t limit=size_t(SendMessageW(field,EM_GETLIMITTEXT,0,0));
        auto add=[&](const Text& text){
            if(!safeSuffix(text)||result.value.size()>limit||text.size()>limit-result.value.size())return;
            if(std::find(result.choices.begin(),result.choices.end(),text)==result.choices.end())result.choices.push_back(text);
        };
        if(!primary.empty())add(primary);
        for(size_t i=4;i<row.size();++i){
            if(!safeSuffix(row[i])||(source==L"general-shared"&&row[i].rfind(primary,0)!=0))return {};
            add(row[i]);
        }
        // The secondary fixed request only returns public IDs for exactly
        // the same admitted choices. No broad dictionary or model learning.
        if(result.source==L"word"&&history.fresh()){
          try{
            model.call("completionLearningRows",std::string("{\"prefix\":")+quote(result.value.substr(start,a-start))+"}");
            if(model.commands.size()==result.choices.size()){
                std::vector<Text> ids;
                for(size_t i=0;i<result.choices.size();++i){
                    const auto& row=model.commands[i];
                    if(row.size()!=3||row[0]!=L"learning-row"||row[1]!=result.choices[i]||
                       !history.known(row[2])||std::find(ids.begin(),ids.end(),row[2])!=ids.end()){ids.clear();break;}
                    ids.push_back(row[2]);
                }
                if(ids.size()==result.choices.size()){
                    // Preserve the primary. At most one adjacent move among
                    // neutral alternatives, never a semantic override.
                    for(size_t i=2;i<ids.size();++i){
                        const int next=history.count(ids[i]),prev=history.count(ids[i-1]);
                        if(next>=3&&next>=prev+2){std::swap(ids[i],ids[i-1]);std::swap(result.choices[i],result.choices[i-1]);break;}
                    }
                    result.learningIds=std::move(ids);
                }
            }
        }catch(...){result.learningIds.clear();} // Existing candidate remains usable.
        }
        return result.choices.empty()?std::optional<Completion>{}:std::optional<Completion>{std::move(result)};
    }
    bool learningIntact()const{
        if(!learned||!history.on()||!completionField(learned->field))return false;
        const auto& t=*learned;const auto value=contents(t.field);
        if(value.size()!=t.length||t.pos>value.size()||value.compare(t.pos,t.suffix.size(),t.suffix)!=0)return false;
        DWORD a=0,b=0;SendMessageW(t.field,EM_GETSEL,(WPARAM)&a,(LPARAM)&b);
        return a==b&&a==t.pos+t.suffix.size();
    }
    void clearLearning(){
        if(win)KillTimer(win,LEARN_TIMER);
        learned.reset();
    }
    bool learningCancels(UINT msg,WPARAM w)const{
        switch(msg){
        case WM_KEYDOWN:
            // Modifiers alone do not edit. Native backspace/Undo keydown
            // may be followed by WM_CHAR; observe either real removal.
            return w!=VK_SHIFT&&w!=VK_CONTROL&&w!=VK_MENU;
        case WM_SETTEXT:case EM_REPLACESEL:case EM_UNDO:case WM_UNDO:
        case WM_PASTE:case WM_CUT:case WM_CLEAR:case EM_SETSEL:
        case WM_CHAR:case WM_SYSKEYDOWN:
        case WM_LBUTTONDOWN:case WM_LBUTTONDBLCLK:case WM_RBUTTONDOWN:
        case WM_KILLFOCUS:case WM_SETFOCUS:case WM_CANCELMODE:
        case WM_MOUSEWHEEL:case WM_VSCROLL:case WM_HSCROLL:case EM_LINESCROLL:
        case WM_SHOWWINDOW:case WM_ENABLE:case WM_CONTEXTMENU:
        case WM_WINDOWPOSCHANGING:case WM_SETFONT:
        case WM_IME_STARTCOMPOSITION:case WM_IME_COMPOSITION:case WM_IME_ENDCOMPOSITION:
        case WM_NCDESTROY:return true;
        default:return false;
        }
    }
    void finishLearningUndo(){
        if(!learned)return;
        auto& t=*learned;
        const auto value=contents(t.field);
        DWORD a=0,b=0;SendMessageW(t.field,EM_GETSEL,(WPARAM)&a,(LPARAM)&b);
        if(t.confirmed&&t.length>=t.suffix.size()&&value.size()==t.length-t.suffix.size()&&
           a==b&&a==t.pos&&(a==value.size()||value[a]==L'\r'||value[a]==L'\n')){
            const auto delta=history.change(t.id,-1);clearLearning();
            if(delta!=-1)status(L"本机偏好撤计未保存，当前窗口已停止学习。");
        }
        // Some EDIT implementations perform the removal on the following
        // WM_CHAR, not WM_KEYDOWN. Keep only an otherwise intact proof.
        else if(!learningIntact())clearLearning();
    }
    void confirmLearning(){
        if(!learned||learned->confirmed)return;
        if(GetTickCount64()<learned->due)return; // Ignore cancelled/queued old timer.
        KillTimer(win,LEARN_TIMER);
        if(!learningIntact()||history.change(learned->id,1)!=1){clearLearning();return;}
        learned->confirmed=true;
    }
    void learningSettings(bool clear){
        clearGhost();clearLearning();
        if(clear){
            if(!history.canClear()){status(L"本机备选词偏好不可用，请重新打开软件。");return;}
            if(MessageBoxW(win,L"仅清空本机已学习的公开候选词次数，不影响文稿。确定清空？",L"本机备选词学习",MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2)!=IDYES)return;
            status(history.clear()?L"已清空本机备选词偏好。":L"清空未成功，请重新打开软件后重试。");return;
        }
        if(!history.available()){status(L"本机备选词偏好不可用，可尝试清空或重新打开软件。");return;}
        const bool enable=!history.on();
        const wchar_t* message=enable?L"默认关闭。启用后仅记录明确采纳的公开专业备选词编号及次数，不记录原文或键盘输入，不联网。首选、专业语境和隐私规则不变。是否启用？":L"是否停用本机备选词学习？已有次数可另行清空。";
        if(MessageBoxW(win,message,L"本机备选词学习",MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2)!=IDYES)return;
        status(history.setEnabled(enable)?(enable?L"已启用本机备选词学习（实验）。":L"已停用本机备选词学习。"):L"设置未保存，当前窗口已停用，请重新打开软件。");
    }
    bool acceptCompletion(const Completion& choice,size_t index){
        HWND field=choice.field;
        POINT caret{};
        if(index>=choice.choices.size()||!completionField(field)||!caretVisible(field,panel,caret)||kind!=choice.kind||contents(field)!=choice.value)return false;
        DWORD a=0,b=0;SendMessageW(field,EM_GETSEL,(WPARAM)&a,(LPARAM)&b);
        if(a!=b||size_t(a)!=choice.pos||a>choice.value.size())return false;
        const auto& suffix=choice.choices[index];
        size_t limit=size_t(SendMessageW(field,EM_GETLIMITTEXT,0,0));
        if(!safeSuffix(suffix)||choice.value.size()>limit||suffix.size()>limit-choice.value.size())return false;
        Text expected=choice.value;expected.insert(choice.pos,suffix);
        // The standard edit transaction retains native Undo and EN_CHANGE.
        // Do not replace the whole field or bypass the editor if it fails.
        clearLearning();
        SendMessageW(field,EM_REPLACESEL,TRUE,(LPARAM)suffix.c_str());
        if(contents(field)!=expected)return false;
        if(choice.learningIds.size()==choice.choices.size()&&history.fresh()){
            learned=LearningProof{field,choice.learningIds[index],suffix,choice.pos,expected.size(),GetTickCount64()+2000,false};
            if(!learningIntact()||!SetTimer(win,LEARN_TIMER,2000,nullptr))clearLearning();
        }
        return true;
    }
    void clearGhost(){
        if(win)KillTimer(win,GHOST_TIMER);
        if(ghostPending)ghostPhase="cancelled-pending";
        ghostPending=nullptr;ghostDeadline={};ghostRearms=0;ghost.reset();ghostPainted=false;
        if(ghostView&&IsWindow(ghostView)&&IsWindowVisible(ghostView))ShowWindow(ghostView,SW_HIDE);
    }
    void queueGhost(HWND edit){
        clearGhost();
        ghostPhase="queue-ineligible";ghostCancelMessage=0;
        if(completionField(edit)&&SetTimer(win,GHOST_TIMER,ghostIdleMs,nullptr)){
            ghostPending=edit;ghostDeadline=GhostClock::now()+std::chrono::milliseconds(ghostIdleMs);ghostPhase="armed";
        }
    }
    // A read-only one-line annotation, never part of EDIT text or layout.
    // The whole measured glyph rectangle must fit the real formatting area,
    // EDIT viewport and enclosing scroll pane; otherwise F8 remains available.
    bool ghostRect(const Completion& choice,RECT& destination,const char** reason=nullptr) const{
        auto reject=[&](const char* why){if(reason)*reason=why;return false;};
        HWND field=choice.field;
        if(choice.primary.empty()||choice.choices.empty()||choice.choices.front()!=choice.primary||
           !completionField(field)||kind!=choice.kind||contents(field)!=choice.value)return reject("candidate-ineligible");
        DWORD a=0,b=0;SendMessageW(field,EM_GETSEL,(WPARAM)&a,(LPARAM)&b);
        if(a!=b||size_t(a)!=choice.pos)return reject("caret-selection");
        POINT point{};
        if(!GetCaretPos(&point))return reject("caret-unavailable");
        RECT format{},bounds=client(field);
        SendMessageW(field,EM_GETRECT,0,(LPARAM)&format);
        RECT region{};
        if(!IntersectRect(&region,&format,&bounds))return reject("format-empty");
        HFONT font=(HFONT)SendMessageW(field,WM_GETFONT,0,0);
        HDC dc=GetDC(field);if(!dc||!font){if(dc)ReleaseDC(field,dc);return reject("font-unavailable");}
        auto prior=SelectObject(dc,font);SIZE measured{};TEXTMETRICW metrics{};
        bool valid=prior&&prior!=HGDI_ERROR&&GetTextExtentPoint32W(dc,choice.primary.c_str(),int(choice.primary.size()),&measured)&&GetTextMetricsW(dc,&metrics);
        if(prior&&prior!=HGDI_ERROR)SelectObject(dc,prior);ReleaseDC(field,dc);
        if(!valid||measured.cx<=0||metrics.tmHeight<=0)return reject("font-metrics");
        // Leave the real caret unobscured. Never wrap the annotation.
        RECT local{point.x+1,point.y,point.x+1+measured.cx,point.y+metrics.tmHeight};
        if(local.left<region.left||local.top<region.top||local.right>region.right||local.bottom>region.bottom)return reject("edit-clipped");
        POINT points[2]{{local.left,local.top},{local.right,local.bottom}};
        if(!ClientToScreen(field,&points[0])||!ClientToScreen(field,&points[1])||
           !ScreenToClient(panel,&points[0])||!ScreenToClient(panel,&points[1]))return reject("coordinate-map");
        destination={points[0].x,points[0].y,points[1].x,points[1].y};
        auto paneBounds=client(panel);
        if(destination.left<0||destination.top<0||destination.right>paneBounds.right||destination.bottom>paneBounds.bottom)return reject("panel-clipped");
        return true;
    }
    static LRESULT CALLBACK ghostWindow(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR data){
        auto& app=*(Workspace*)data;
        if(msg==WM_NCHITTEST)return HTTRANSPARENT;
        if(msg==WM_MOUSEACTIVATE)return MA_NOACTIVATE;
        if(msg==WM_ERASEBKGND)return 1;
        if(msg==WM_PAINT){
            PAINTSTRUCT ps{};auto dc=BeginPaint(h,&ps);
            auto r=client(h);if(dc)FillRect(dc,&r,app.ui.entry);
            app.ghostPainted=false;
            if(app.ghost&&dc){
                HFONT font=(HFONT)SendMessageW(app.ghost->field,WM_GETFONT,0,0);
                auto prior=font?SelectObject(dc,font):nullptr;
                if(prior&&prior!=HGDI_ERROR){
                    SetTextColor(dc,RGB(125,137,152));SetBkMode(dc,TRANSPARENT);
                    const auto& text=app.ghost->primary;
                    app.ghostPainted=TextOutW(dc,0,0,text.c_str(),int(text.size()))!=FALSE;
                    SelectObject(dc,prior);
                }
            }
            EndPaint(h,&ps);
            if(app.ghost){
                if(app.ghostPainted)app.ghostPhase="painted";
                else{app.ghostPhase="paint-failed";app.clearGhost();}
            }
            return 0;
        }
        if(msg==WM_NCDESTROY)RemoveWindowSubclass(h,ghostWindow,id);
        return DefSubclassProc(h,msg,w,l);
    }
    void refreshGhost(){
        // KillTimer does not remove already queued messages. An old message
        // after Esc/navigation cannot resurrect a dismissed suggestion.
        if(!ghostPending)return;
        const auto now=GhostClock::now();
        if(now<ghostDeadline){
            // WM_TIMER is low priority and can be stale/early. Preserve the
            // one monotonic deadline and request only the remaining interval.
            // A native timer wake is required: no polling, spin or resolution change.
            if(++ghostRearms>GHOST_REARM_LIMIT||
               !SetTimer(win,GHOST_TIMER,ghostRemaining(ghostDeadline-now,ghostIdleMs),nullptr))
                clearGhost();
            return;
        }
        HWND edit=ghostPending;
        clearGhost();
        if(!completionField(edit)){ghostPhase="refresh-ineligible";return;}
        auto next=completionFor();RECT r{};
        if(!next){ghostPhase="no-candidate";return;}
        if(!ghostRect(*next,r,&ghostPhase))return;
        ghostPhase="geometry-valid";
        if(!ghostView){
            // WS_EX_TRANSPARENT delays paint behind siblings; hit-testing
            // transparency is provided by the subclass instead.
            ghostView=CreateWindowExW(0,L"STATIC",L"",WS_CHILD|WS_CLIPSIBLINGS,
                0,0,1,1,panel,nullptr,GetModuleHandleW(nullptr),nullptr);
            if(!ghostView){ghostPhase="window-create";return;}
            if(!SetWindowSubclass(ghostView,ghostWindow,1,(DWORD_PTR)this)){
                DestroyWindow(ghostView);ghostView=nullptr;ghostPhase="subclass-create";return;
            }
        }
        ghost=std::move(next);
        if(!SetWindowPos(ghostView,HWND_TOP,r.left,r.top,r.right-r.left,r.bottom-r.top,SWP_NOACTIVATE|SWP_SHOWWINDOW)){
            ghostPhase="window-position";clearGhost();return;
        }
        if(!ghost){ghostPhase="cancelled-during-position";return;}
        // A normal WM_PAINT may arrive on the next message-loop iteration.
        // Do not discard an eligible candidate merely because it was not
        // painted synchronously; Tab remains forbidden until genuine paint.
        ghostPhase=ghostPainted?"painted":"paint-pending";
        if(!RedrawWindow(ghostView,nullptr,nullptr,RDW_INVALIDATE|RDW_UPDATENOW|RDW_NOERASE)){
            ghostPhase="redraw-failed";clearGhost();
        }
    }
    bool takeGhost(){
        RECT expected{},current{};
        if(!ghost||!ghostView||!IsWindowVisible(ghostView)||!ghostPainted||
            !ghostRect(*ghost,expected)||!GetWindowRect(ghostView,&current)){
            clearGhost();return false;
        }
        POINT points[2]{{current.left,current.top},{current.right,current.bottom}};
        if(!ScreenToClient(panel,&points[0])||!ScreenToClient(panel,&points[1])){
            clearGhost();return false;
        }
        current={points[0].x,points[0].y,points[1].x,points[1].y};
        if(!EqualRect(&expected,&current)){clearGhost();return false;}
        auto candidate=std::move(*ghost);
        clearGhost();
        return acceptCompletion(candidate,0);
    }
    void completionMenu(){
        clearGhost();
        auto candidate=completionFor();
        if(!candidate){status(L"当前正文没有可以安全联想的文字。");return;}
        POINT caret{};
        if(!caretVisible(candidate->field,panel,caret))return;
        caret.y+=px(22);
        HMENU popup=CreatePopupMenu();
        if(!popup)return;
        for(size_t i=0;i<candidate->choices.size();++i){
            const auto& suffix=candidate->choices[i];
            Text label=(candidate->source==L"general-shared"&&suffix==candidate->primary?L"采纳共同字：":L"采纳：")+suffix;
            if(!AppendMenuW(popup,MF_STRING,UINT_PTR(i+1),label.c_str())){DestroyMenu(popup);return;}
        }
        // No auto-selection/default acceptance: the user must choose a row.
        UINT selected=TrackPopupMenuEx(popup,TPM_RETURNCMD|TPM_NONOTIFY|TPM_LEFTALIGN|TPM_TOPALIGN,caret.x,caret.y,win,nullptr);
        DestroyMenu(popup);
        if(selected&&!acceptCompletion(*candidate,size_t(selected-1)))status(L"正文或光标已变化，未采纳联想。");
    }
    void action(int id,int code,HWND from){
        if(restoring)return;
        if(!from||code==EN_KILLFOCUS||code==EN_CHANGE)clearGhost();
        if((!from&&id!=UNDO_EDIT)||(from&&code==EN_KILLFOCUS)||(from&&code==EN_CHANGE&&(!rollbackDepth||!learned||from!=learned->field)))clearLearning();
        if(from&&lookup.count(from)){
            const auto& current=fields[lookup.at(from)];
            if((code==EN_SETFOCUS&&current.choices.empty())||(code==CBN_SETFOCUS&&!current.choices.empty()))
                room.focused(current.caption);
            if((code==EN_KILLFOCUS&&current.choices.empty())||(code==CBN_KILLFOCUS&&!current.choices.empty()))
                room.focused(Text{});
            if(code==EN_SETFOCUS&&current.choices.empty())active=from;
            if(!current.choices.empty()&&code==CBN_SELCHANGE){fields[lookup.at(from)].changed=true;unsaved=true;schedule();return;}
            if(code==EN_CHANGE){
                fields[lookup[from]].changed=true;unsaved=true;schedule();
            }
            return;
        }
        switch(id){
        case WORD_COMPLETION:completionMenu();break;
        case LEARN_TOGGLE:learningSettings(false);break;
        case LEARN_CLEAR:learningSettings(true);break;
        case COLLABORATE:room.open();break;
        case CHOOSER:
            if(code==CBN_SELCHANGE){
                int i=int(SendMessageW(combo,CB_GETCURSEL,0,0));
                if(i>=0&&i<int(kinds.size())){
                    try{chooseKind(kinds[i],false);}
                    catch(...){
                        SendMessageW(combo,CB_SETCURSEL,std::find(kinds.begin(),kinds.end(),kind)-kinds.begin(),0);
                        throw;
                    }
                }
            }
            break;
        case NEW_DOC:chooseKind(kind,true);break;
        case OPEN_DOC:{
            if(room.active())throw std::runtime_error("请先退出协作。");
            auto f=storage::choose(win,false,L"",L"json",DRAFT_TYPE);
            if(!f.empty()&&!room.active())loadDraft(f);break;
        }
        case SAVE_TEMPLATE:{
            flush();
            // The Windows save dialog pumps messages, including incoming peer edits.
            const auto source=model.snapshot();
            int answer=MessageBoxW(win,L"是否保留项目、主送、署名单位和常用地点？\n"
                L"版式和适用的空白行会保留，旧正文、员工信息、金额、签批和图片不带入。",
                L"另存模板",MB_YESNOCANCEL|MB_DEFBUTTON2|MB_ICONQUESTION);
            if(answer!=IDYES&&answer!=IDNO)break;
            const auto chosen=storage::choose(win,true,storage::safeName(kind)+storage::templateSuffix,L"json",TEMPLATE_TYPE,{},false);
            if(chosen.empty())break;
            if(source!=model.snapshot())throw std::runtime_error("协作文稿已更新，请核对项目与署名后重新另存模板。");
            const auto path=storage::templateFile(chosen);
            storage::checkUserPath(root,path);
            const auto data=model.call("preset",storage::templateOptions(path,answer==IDYES));
            if(data.size()>2*1024*1024)throw std::runtime_error("模板超过 2 MB，请减少空白行或缩短文字。");
            // Confirm the normalized destination, never a different dialog-proposed name.
            const storage::State before(path);
            if(before.exists&&MessageBoxW(win,(L"确认替换已存在的模板？\n"+path.wstring()).c_str(),
                L"另存模板",MB_YESNO|MB_DEFBUTTON2|MB_ICONWARNING)!=IDYES)break;
            storage::atomic(path,data.data(),data.size(),before);
            status(L"模板已另存    "+path.filename().wstring());
            break;
        }
        case SAVE_DOC:{
            flush();
            const auto source=model.snapshot();
            auto path=storage::choose(win,true,storage::safeName(kind)+L" 草稿.json",L"json",DRAFT_TYPE,{},false);
            if(!path.empty()){
                if(_wcsicmp(path.extension().c_str(),L".json")!=0)throw std::runtime_error("请保存为 .json 草稿。");
                if(storage::isTemplateFile(path))throw std::runtime_error("草稿不能覆盖模板，请另选 .json 文件名。");
                storage::checkUserPath(root,path);
                // The confirmation can dispatch peer edits. Bind the decision
                // to this exact file and never replace it with a stale draft.
                const storage::State before(path);
                if(before.exists&&MessageBoxW(win,(L"确认替换已存在的草稿？\n"+path.wstring()).c_str(),
                    L"另存草稿",MB_YESNO|MB_DEFBUTTON2|MB_ICONWARNING)!=IDYES)break;
                const bool changed=source!=model.snapshot();
                if(changed&&before.exists)
                    throw std::runtime_error("当前文稿已有更新，未覆盖原草稿。请核对后重新另存。");
                storage::atomic(path,source->data(),source->size(),before);
                status((changed?L"已另存打开对话框时的版本，当前文稿有更新    ":L"草稿已另存    ")+path.filename().wstring());
            }
            break;
        }
        case WORD_DOC:case PDF_DOC:exportDocument(id==PDF_DOC);break;
        case EXIT_APP:PostMessageW(win,WM_CLOSE,0,0);break;
        case OPEN_REGISTER:records::Panel(root).open(win);break;
        case RECENT_DOC:case ARCHIVE:case OPEN_HISTORY:case OPEN_STAGING:{
            auto p=root/(id==RECENT_DOC?L"Drafts":id==ARCHIVE?L"Records":id==OPEN_STAGING?L"Staging":L"History");
            if(id==OPEN_STAGING){
                if(exports.busy()){status(L"正在导出，请在写入结束后查看暂存副本。");break;}
                if(!std::filesystem::exists(p)||(std::filesystem::is_directory(p)&&std::filesystem::is_empty(p))){
                    status(L"没有暂存副本。已完成的文件请在“导出存档”查看。");break;
                }
                status(L"暂存文件可能不完整。请保留整个子目录并核对实际保存的成品。");
            }
            if(!std::filesystem::is_directory(p))throw std::runtime_error("找不到本机资料目录。");
            if((INT_PTR)ShellExecuteW(win,L"open",p.c_str(),nullptr,nullptr,SW_SHOW)<33)
                throw std::runtime_error("无法打开本地目录。");
            break;
        }
        case EMBED:unsaved=true;schedule();break;
        case NOTICE_SETUP:{
            flush();
            const auto reviewed=model.snapshot();
            const bool sharing=room.active();
            model.call("logoSettings");
            const auto next=notice::Settings{}.open(win,model.commands.at(0),sharing);
            if(next.empty())break;
            flush();
            if(reviewed!=model.snapshot()||sharing!=room.active())
                throw std::runtime_error("文稿或协作状态已变化，请重新选择页眉标识。");
            model.call("applyLogos",next);
            populate(form.offset);unsaved=true;schedule();
            break;
        }
        case APPEND_ROW:{
            if(!GetDlgItem(panel,APPEND_ROW))break;
            flush();size_t n=fields.size();
            const auto source=from?from:GetDlgItem(panel,APPEND_ROW);
            Text cmd;size_t before=n;
            for(size_t i=0;i<n;i++)if(fields[i].edit==source){cmd=fields[i].append;before=i;break;}
            if(cmd.starts_with(L"figure:")){
                if(room.active())throw std::runtime_error("协作中可修改图注。增删或移动附图请先结束共享。");
                const auto reviewed=model.snapshot();
                std::string value=utf8(cmd);
                if(cmd==L"figure:add"){
                    const auto file=storage::choose(win,false,L"",L"",L"附图 (*.png, *.jpg, *.jpeg)\0*.png;*.jpg;*.jpeg\0\0");
                    if(file.empty())break;
                    const auto raw=storage::read(file,notice::sourceLimit);
                    const Bytes bytes(raw.begin(),raw.end());
                    notice::inspect(bytes,true);
                    value=notice::encode(bytes,notice::png(bytes)?notice::prefix:notice::jpegPrefix);
                }else if(cmd.starts_with(L"figure:remove:")&&
                    MessageBoxW(win,L"移除这张附图及其图注？",L"印发通知",MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION)!=IDYES)break;
                flush();
                if(room.active()||reviewed!=model.snapshot())throw std::runtime_error("文稿已变化，请重新核对。");
                model.call("figure",value);populate(form.offset);unsaved=true;schedule();break;
            }
            if(cmd==L"handover:nextDay"){
                if(room.active())throw std::runtime_error("请先结束协作，再沿用至次日。");
                const auto reviewed=model.snapshot();
                if(MessageBoxW(win,L"将当前稿存入历史草稿并另起次日汇报？保留项目、累计数和分组名称，当日数据、各组数量、进展与计划将清空。",
                    L"承接查验汇报",MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION)!=IDYES)break;
                flush();
                if(room.active()||reviewed!=model.snapshot())throw std::runtime_error("文稿已更新，请重新核对。");
                saveLast();
                storage::put(historyPath(kind),*reviewed);
                model.call("append",utf8(cmd));
                populate(0);canvas.resetPosition();unsaved=true;schedule();
                break;
            }
            if(cmd.rfind(L"remove:",0)==0){
                const auto reviewed=model.snapshot();
                const bool interview=cmd.rfind(L"remove:interview:",0)==0;
                if(MessageBoxW(win,interview?L"是否移除这条约谈事项及其说明、整改要求和时限？":L"是否移除这条明细？累计数量保持不变。",
                    interview?L"约谈记录表":cmd.rfind(L"remove:handover:",0)==0?L"承接查验汇报":L"户内整改日报",MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION)!=IDYES)break;
                if(reviewed!=model.snapshot())throw std::runtime_error("文稿已更新，请重新核对要移除的明细。");
            }
            if(cmd==L"paste:issueLedger"){
                Text note=wide(model.call("ledgerReview",utf8(reportClipboard(true))));
                if(room.sharing())note+=L"\n汇总数据将同步给协作者。粘贴的原始问题台账仅在本机处理。";
                note+=L"\n\n请确认这是本项目包含已销项和未销项的完整台账。保留原草稿并写入日报？";
                if(MessageBoxW(win,note.c_str(),L"从问题台账汇总",MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION)!=IDYES){
                    model.call("ledgerCancel");break;
                }
                // The original draft is durable before the reviewed totals replace it.
                saveLast();
                if(draftTarget->copy().empty())keepPrevious(kind);
                else storage::put(historyPath(kind),*model.snapshot());
                model.call("ledgerApply");
            }else{
                if(cmd.rfind(L"paste:",0)==0)cmd+=L"\n"+reportClipboard();
                model.call("append",utf8(cmd));
            }
            populate(form.offset);
            n=std::max<size_t>(before+1,1);
            unsaved=true;schedule();
            for(size_t i=n-1;i<fields.size();i++)if(fields[i].edit){focusField(i);break;}
            break;
        }
        case UNDO_EDIT:case PASTE_EDIT:case COPY_EDIT:case CUT_EDIT:case SELECT_ALL:{
            if(active){
                SetFocus(active);
                if(id==SELECT_ALL)SendMessageW(active,EM_SETSEL,0,-1);
                else SendMessageW(active,id==UNDO_EDIT?EM_UNDO:id==PASTE_EDIT?WM_PASTE:id==CUT_EDIT?WM_CUT:WM_COPY,0,0);
            }break;
        }
        case BOLD_MARK:case RED_MARK:case LINE_MARK:case CLEAR_MARK:format(id);break;
        case CHECK_DOC:{
            flush();model.call("print");
            auto book=PaperLayout().build(model.commands);
            if(!book.warning.empty())alert(book.warning);
            else status(L"字段与页面检查通过    "+std::to_wstring(book.pages.size())+L" 页    发出前请核对事实、日期和收件人。");
            break;
        }
        case PRINT_VIEW:fullPage=!fullPage;resize();break;
        case ZOOM_FIT:case ZOOM_OUT:case ZOOM_IN:{
            int z=integer(canvas.scale*144000./ui.dpi);
            canvas.fit=id==ZOOM_FIT;
            if(!canvas.fit)canvas.zoom=std::clamp(z+(id==ZOOM_IN?10:-10),25,200);
            canvas.arrange(view,ui);updateProof();break;
        }
        case ABOUT:Handbook(ui).open(win);break;
        case SHOW_LOG:Handbook(ui).open(win,HelpFigure::Changes);break;
        case FONT_GUIDE:Handbook(ui).open(win,HelpFigure::Fonts);break;
        case DISMISS_NOTE:
            showNotice=false;resize();
            SetFocus(!fullPage&&active&&IsWindow(active)?active:combo);
            break;
        }
    }
    LRESULT dispatch(UINT msg,WPARAM w,LPARAM l){
        switch(msg){
        case WM_CREATE:{
            using QueryDpi=UINT (WINAPI*)(HWND);
            auto query=reinterpret_cast<QueryDpi>(GetProcAddress(GetModuleHandleW(L"user32.dll"),"GetDpiForWindow"));
            if(query)ui.changeDpi(win,int(query(win)));
            create();return 0;
        }
        case WM_GETMINMAXINFO:{
            auto mm=(MINMAXINFO*)l;mm->ptMinTrackSize={px(710),px(480)};return 0;
        }
        case WM_INITMENUPOPUP:
            CheckMenuItem((HMENU)w,LEARN_TOGGLE,MF_BYCOMMAND|(history.on()?MF_CHECKED:MF_UNCHECKED));
            break;
        case WM_ACTIVATE:
            if(LOWORD(w)==WA_INACTIVE){clearGhost();clearLearning();}
            break;
        case WM_CANCELMODE:clearGhost();clearLearning();break;
        case WM_SIZE:
            clearGhost();clearLearning();
            if(w==SIZE_MINIMIZED)canvas.frame.release();else resize();
            return 0;
        case WM_EXITSIZEMOVE:paintBars(true);return 0;
        case WM_DPICHANGED:{
            clearGhost();clearLearning();
            const int prior=ui.dpi;
            ui.changeDpi(win,HIWORD(w));
            form.offset=MulDiv(form.offset,ui.dpi,prior);
            SendMessageW(combo,CB_SETDROPPEDWIDTH,px(350),0);
            for(const auto& f:fields)if(f.label&&f.edit&&f.choices.empty())
                SendMessageW(f.edit,EM_SETMARGINS,EC_LEFTMARGIN|EC_RIGHTMARGIN,MAKELPARAM(px(8),px(8)));
            const auto& next=*reinterpret_cast<RECT*>(l);
            SetWindowPos(win,nullptr,next.left,next.top,next.right-next.left,next.bottom-next.top,
                         SWP_NOZORDER|SWP_NOACTIVATE|SWP_NOCOPYBITS);
            resize();return 0;
        }
        case WM_DISPLAYCHANGE:canvas.frame.release();resize();return 0;
        case WM_COMMAND:action(LOWORD(w),HIWORD(w),(HWND)l);return 0;
        case WM_DRAWITEM:{
            auto& b=*(DRAWITEMSTRUCT*)l;
            // RoundRect leaves the four corners untouched, including old blue pixels.
            FillRect(b.hDC,&b.rcItem,GetParent(b.hwndItem)==panel?ui.paper:ui.toolbar);
            ui.button(b,b.CtlID==WORD_DOC);return TRUE;
        }
        case WM_CTLCOLOREDIT:
            SetBkColor((HDC)w,RGB(248,250,252));SetTextColor((HDC)w,Theme::ink);return (LRESULT)ui.entry;
        case WM_CTLCOLORBTN:case WM_CTLCOLORSTATIC:{
            bool field=GetParent((HWND)l)==panel;
            int id=GetDlgCtrlID((HWND)l);
            SetTextColor((HDC)w,id==BRAND?Theme::blue:id==AUTHOR||id==STATUS?Theme::muted:Theme::ink);
            SetBkMode((HDC)w,TRANSPARENT);
            return (LRESULT)(field?ui.paper:ui.toolbar);
        }
        case WM_ERASEBKGND:{
            auto r=client(win);FillRect((HDC)w,&r,ui.toolbar);
            for(int top:{px(54),px(100),int(r.bottom)-px(38)})
                fillRect((HDC)w,{0,top,r.right,top+1},RGB(209,217,228));
            return 1;
        }
        case WM_MOUSEHWHEEL:{
            POINT point{GET_X_LPARAM(l),GET_Y_LPARAM(l)};ScreenToClient(view,&point);
            auto area=client(view);
            if(PtInRect(&area,point))
                canvas.pan(view,canvas.horizontal.offset+MulDiv(px(72),GET_WHEEL_DELTA_WPARAM(w),WHEEL_DELTA));
            return 0;
        }
        case WM_MOUSEWHEEL:{
            POINT location{GET_X_LPARAM(l),GET_Y_LPARAM(l)};ScreenToClient(win,&location);
            int notches=GET_WHEEL_DELTA_WPARAM(w);
            if(LOWORD(w)&MK_CONTROL)action(notches>0?ZOOM_IN:ZOOM_OUT,0,nullptr);
            else if((LOWORD(w)&MK_SHIFT)&&location.x>=formWidth)
                canvas.pan(view,canvas.horizontal.offset-MulDiv(px(72),notches,WHEEL_DELTA));
            else if(location.x<formWidth)scroll(FORM_PANEL,form.offset-MulDiv(px(88),notches,WHEEL_DELTA));
            else scroll(PREVIEW,canvas.scroll.offset-MulDiv(px(100),notches,WHEEL_DELTA));
            return 0;
        }
        case peers::READY:room.ready();return 0;
        case WM_TIMER:
            if(w==LEARN_TIMER){confirmLearning();return 0;}
            if(w==GHOST_TIMER){try{refreshGhost();}catch(const std::exception&){clearGhost();ghostPhase="refresh-error";}return 0;}
            if(room.timer(w))return 0;
            if(w==LAYOUT_TIMER||w==DRAFT_TIMER){
                KillTimer(win,w);
                if(!inComposition){
                    if(w==LAYOUT_TIMER)preview();
                    else saveLast(true);
                }
                return 0;
            }
            break;
        case LAYOUT_DONE:onLayout();return 0;
        case DRAFT_DONE:onDraft();return 0;
        case EXPORT_DONE:{
            auto result=exports.finish();
            EnableWindow(get(WORD_DOC),TRUE);EnableWindow(get(PDF_DOC),TRUE);
            if(!result.error.empty()){status(L"导出遇到问题");alert(result.error);}
            else status(L"已保存并存档    "+result.file.filename().wstring());
            return 0;
        }
        case SELF_CHECK:selfCheck();return 0;
        case WM_QUERYENDSESSION:
            saveLast();
            if(exports.busy()){
                status(L"正在写入成品和存档，完成后再退出系统。");return FALSE;
            }
            return TRUE;
        case WM_CLOSE:
            clearLearning();
            if(exports.busy()){
                status(L"正在写入成品和存档，完成后即可退出。");return 0;
            }
            saveLast();if(!room.leave())return 0;
            saveLast();ending=true;DestroyWindow(win);return 0;
        case WM_DESTROY:PostQuitMessage(0);return 0;
        }
        return DefWindowProcW(win,msg,w,l);
    }
    static LRESULT CALLBACK window(HWND h,UINT msg,WPARAM w,LPARAM l){
        auto self=(Workspace*)GetWindowLongPtrW(h,GWLP_USERDATA);
        if(msg==WM_NCCREATE){
            self=(Workspace*)((CREATESTRUCTW*)l)->lpCreateParams;
            self->win=h;SetWindowLongPtrW(h,GWLP_USERDATA,(LONG_PTR)self);
        }
        if(!self)return DefWindowProcW(h,msg,w,l);
        try{return self->dispatch(msg,w,l);}
        catch(const std::exception& e){
            if(msg==WM_TIMER&&w==LAYOUT_TIMER){self->status(L"预览暂停    "+wide(e.what()));return 0;}
            self->alert(wide(e.what()));
            return msg==WM_CREATE?-1:0;
        }
    }
    bool shortcut(MSG& msg){
        if(msg.message!=WM_KEYDOWN||inComposition)return false;
        if(learned&&msg.wParam!=VK_SHIFT&&msg.wParam!=VK_CONTROL&&msg.wParam!=VK_MENU&&
           msg.wParam!=VK_BACK&&!(msg.wParam=='Z'&&GetKeyState(VK_CONTROL)<0))clearLearning();
        if(msg.wParam==VK_ESCAPE&&ghost&&ghostPainted){clearGhost();return true;}
        if(msg.wParam==VK_TAB&&GetKeyState(VK_SHIFT)>=0&&GetKeyState(VK_CONTROL)>=0&&GetKeyState(VK_MENU)>=0&&takeGhost())return true;
        if(msg.wParam!=VK_SHIFT&&msg.wParam!=VK_CONTROL&&msg.wParam!=VK_MENU)clearGhost();
        int command=0;
        bool shift=GetKeyState(VK_SHIFT)<0;
        if(GetKeyState(VK_CONTROL)<0){
            switch(msg.wParam){
            case 'S':command=shift?WORD_DOC:SAVE_DOC;break;
            case 'O':command=OPEN_DOC;break;
            case 'N':command=NEW_DOC;break;
            case 'P':command=PDF_DOC;break;
            case 'J':command=COLLABORATE;break;
            case '0':command=ZOOM_FIT;break;
            case 'B':command=BOLD_MARK;break;
            case 'U':command=LINE_MARK;break;
            case 'A':command=SELECT_ALL;break;
            }
        }else if(msg.wParam==VK_F1)command=ABOUT;
        else if(msg.wParam==VK_F6)command=PRINT_VIEW;
        else if(msg.wParam==VK_F8&&!shift&&GetKeyState(VK_MENU)>=0)command=WORD_COMPLETION;
        else if(msg.wParam==VK_TAB&&lookup.count(msg.hwnd)){
            int step=shift?-1:1;
            for(int i=int(lookup[msg.hwnd])+step;i>=0&&i<int(fields.size());i+=step){
                if(fields[i].edit){focusField(i);return true;}
            }
        }
        if(command){SendMessageW(win,WM_COMMAND,command,0);return true;}
        return false;
    }
    void screenshot(const Path& dest,bool manual=false,bool toolbarOnly=false){
        RECT r=manual?RECT{0,0,Handbook::width,Handbook::band*Handbook::count}:client(win);
        if(toolbarOnly)r.bottom=px(101)+(showNotice?px(40):0);
        HDC screen=GetDC(win);
        DeviceContext pixels;
        auto image=CreateCompatibleBitmap(screen,r.right,r.bottom);
        ReleaseDC(win,screen);
        if(!image||!pixels.dc)throw std::runtime_error("Cannot allocate screenshot");
        auto old=SelectObject(pixels.dc,image);
        bool ok=true;
        if(manual){
            ok=Handbook(ui,{true,false}).proof(win,pixels.dc);
        }else{
            // Render only our client area. A single window-origin offset also
            // shifts the background by the title/menu height and lets form rows
            // outside their pane print into the footer. Do not force a repaint.
            auto dc=pixels.dc;
            SendMessageW(win,WM_ERASEBKGND,(WPARAM)dc,0);
            for(HWND child=GetWindow(win,GW_CHILD);child;child=GetWindow(child,GW_HWNDNEXT)){
                if(!IsWindowVisible(child))continue;
                RECT box{},visible{};
                GetWindowRect(child,&box);MapWindowPoints(nullptr,win,(POINT*)&box,2);
                if(!IntersectRect(&visible,&box,&r))continue;
                const int saved=SaveDC(dc);
                if(!saved){ok=false;break;}
                IntersectClipRect(dc,visible.left,visible.top,visible.right,visible.bottom);
                SetMetaRgn(dc);
                SetViewportOrgEx(dc,box.left,box.top,nullptr);
                SendMessageW(child,WM_PRINT,(WPARAM)dc,PRF_NONCLIENT|PRF_CLIENT|PRF_ERASEBKGND|PRF_CHILDREN);
                RestoreDC(dc,saved);
            }
            LOGBRUSH bg{};GetObjectW(ui.toolbar,sizeof(bg),&bg);
            ok=ok&&GetPixel(dc,r.right-1,px(28))==bg.lbColor&&GetPixel(dc,2,r.bottom-1)==bg.lbColor;
            for(int line:{px(54),px(100)})ok=ok&&GetPixel(dc,2,line)==RGB(209,217,228);
        }
        SelectObject(pixels.dc,old);
        if(!ok){DeleteObject(image);throw std::runtime_error(manual?
            "Handbook topics, buttons or illustration failed":"Client proof has a shifted divider or edge");}
        const CLSID png={0x557cf406,0x1a04,0x11d3,{0x9a,0x73,0x00,0x00,0xf8,0x1e,0xf3,0x2e}};
        {
            Gdiplus::Bitmap picture(image,nullptr);
            ok=picture.Save(dest.c_str(),&png,nullptr)==Gdiplus::Ok;
        }
        DeleteObject(image);
        if(!ok)throw std::runtime_error("Screenshot error");
    }
    void checkResize(HWND editor);
    void selfCheck(){
        if(!checkMode)return;
        if(showNotice||IsWindowVisible(get(NOTE_TEXT))||std::filesystem::exists(root/L"handbook-version.txt"))
            throw std::runtime_error("Startup notice appeared in self-check");
        const auto song=OriginalFonts::songFamily(),fang=OriginalFonts::fangFamily();
        if(!song.matches(L"宋体")||!song.matches(L"SimSun")||song.matches(L"NSimSun")||
           !fang.matches(L"仿宋_GB2312")||!fang.matches(L"FangSong_GB2312")||
           fang.matches(L"仿宋")||fang.matches(L"FangSong")||fang.matches(L"Letter Fang"))
            throw std::runtime_error("Incorrect original font aliases");
        screenshot(root/L"handbook.png",true);
        auto field=[&](const wchar_t* key){
            for(auto& f:fields)if(f.path==key)return f.edit;
            throw std::runtime_error("Missing edit control: "+utf8(key));
        };
        auto fill=[&](const wchar_t* key,const wchar_t* text){SetWindowTextW(field(key),text);};
        auto sync=[&]{
            KillTimer(win,LAYOUT_TIMER);
            flush();model.call("preview");
            canvas.book=PaperLayout().build(model.commands);
            canvas.arrange(view,ui);updateProof();
            status(canvas.book.status);
        };
        chooseKind(L"工作联系函",true);
        auto completionBody=field(L"body");
        auto committed=[&](const Text& value){
            SetWindowTextW(completionBody,value.c_str());focusField(lookup.at(completionBody));
            SendMessageW(completionBody,EM_SETSEL,value.size(),value.size());
        };
        committed(L"消");
        const auto beforeCandidate=model.snapshot();
        auto word=completionFor();
        if(!word||word->primary!=L"防"||contents(completionBody)!=L"消"||beforeCandidate!=model.snapshot())
            throw std::runtime_error("Native candidate changed source");
        if(!acceptCompletion(*word,0)||contents(completionBody)!=L"消防"||
           !SendMessageW(completionBody,EM_UNDO,0,0)||contents(completionBody)!=L"消")
            throw std::runtime_error("Native acceptance/undo failed");
        committed(L"系统管");
        auto common=completionFor();
        if(!common||common->source!=L"general-shared"||common->primary!=L"理"||
           !acceptCompletion(*common,0)||contents(completionBody)!=L"系统管理")
            throw std::runtime_error("Native shared suffix failed");
        committed(L"中央控制");
        auto menuOnly=completionFor();
        if(!menuOnly||menuOnly->source!=L"general-choices"||!menuOnly->primary.empty()||
           menuOnly->choices!=std::vector<Text>{L"室",L"盘"}||contents(completionBody)!=L"中央控制")
            throw std::runtime_error("Native ambiguous default not rejected");
        if(!acceptCompletion(*menuOnly,1)||contents(completionBody)!=L"中央控制盘")
            throw std::runtime_error("Native explicit alternative failed");
        committed(L"姓名系统管");if(completionFor())throw std::runtime_error("Native privacy guard failed");
        committed(L"渗漏");inComposition=true;
        const bool duringIME=bool(completionFor());inComposition=false;
        if(duringIME)throw std::runtime_error("Native IME candidate accepted");
        auto stale=completionFor();committed(L"另一正文");
        if(!stale||acceptCompletion(*stale,0)||contents(completionBody)!=L"另一正文")
            throw std::runtime_error("Native stale candidate changed source");
        committed(L"渗漏");SendMessageW(completionBody,EM_SETSEL,0,1);
        if(completionFor())throw std::runtime_error("Native selection guard failed");
        focusField(lookup.at(field(L"closing")));if(completionFor())throw std::runtime_error("Native non-body guard failed");
        storage::put(root/L"completion.txt","PASS native edit candidate, shared/explicit choices, undo, IME, privacy and stale guards.");
        // Drive real EDIT typing, the real debounced timer, and the real
        // annotation HWND. No fixture-only text insertion or fake paint.
        auto key=[&](UINT vk){MSG m{};m.hwnd=completionBody;m.message=WM_KEYDOWN;m.wParam=vk;return shortcut(m);};
        auto show=[&](const Text& prior,wchar_t last){
            committed(prior);
            SendMessageW(completionBody,WM_CHAR,last,1);
            auto deadline=GetTickCount64()+800;
            while((ghostPending||(ghost&&!ghostPainted))&&GetTickCount64()<deadline){
                MSG event{};
                if(PeekMessageW(&event,win,WM_TIMER,WM_TIMER,PM_REMOVE)||
                   PeekMessageW(&event,nullptr,WM_PAINT,WM_PAINT,PM_REMOVE)){
                    DispatchMessageW(&event);
                }else Sleep(10);
            }
            if(ghostPending)throw std::runtime_error("Native completion debounce did not settle");
            if(ghost&&!ghostPainted)throw std::runtime_error(std::string("Native annotation WM_PAINT did not settle: ")+ghostPhase);
        };
        show(L"",L'消');
        if(!ghost||!ghostPainted||!IsWindowVisible(ghostView)||ghost->primary!=L"防"||contents(completionBody)!=L"消")
            throw std::runtime_error(std::string("Native visible ghost did not paint: ")+ghostPhase+
                ", cancel="+std::to_string(ghostCancelMessage)+", typed="+std::to_string(contents(completionBody)==L"消")+", candidate="+std::to_string(bool(ghost))+", drawn="+std::to_string(ghostPainted)+", visible="+std::to_string(ghostView&&IsWindowVisible(ghostView)));
        if(GetFocus()!=completionBody||(GetWindowLongPtrW(ghostView,GWL_STYLE)&WS_TABSTOP)||
            SendMessageW(ghostView,WM_NCHITTEST,0,0)!=HTTRANSPARENT)
            throw std::runtime_error("Native ghost captured focus or hit testing");
        RECT shown=client(ghostView);HDC drawn=GetDC(ghostView);int paintedPixels=0;
        if(drawn){
            for(int y=0;y<shown.bottom;++y)for(int x=0;x<shown.right;++x){
                auto color=GetPixel(drawn,x,y);
                if(color!=CLR_INVALID&&std::abs(int(GetRValue(color))-125)<=40&&
                   std::abs(int(GetGValue(color))-137)<=40&&std::abs(int(GetBValue(color))-152)<=40)++paintedPixels;
            }
            ReleaseDC(ghostView,drawn);
        }
        if(paintedPixels<3)throw std::runtime_error("Native ghost pixels were not rendered");
        if(!key(VK_TAB)||ghost||contents(completionBody)!=L"消防"||
            !SendMessageW(completionBody,EM_UNDO,0,0)||contents(completionBody)!=L"消")
            throw std::runtime_error("Native ghost Tab/Undo failed");
        show(L"系统",L'管');
        if(!ghost||ghost->primary!=L"理"||!key(VK_ESCAPE)||ghost||contents(completionBody)!=L"系统管")
            throw std::runtime_error("Native ghost Esc/common suffix failed");
        show(L"中央控",L'制');
        if(ghost||contents(completionBody)!=L"中央控制")throw std::runtime_error("Native ambiguous ghost not rejected");
        show(L"",L'消');SendMessageW(completionBody,EM_SETSEL,0,1);
        if(ghost||IsWindowVisible(ghostView))throw std::runtime_error("Native selected ghost remained");
        show(L"",L'消');SendMessageW(completionBody,WM_IME_STARTCOMPOSITION,0,0);
        if(ghost||IsWindowVisible(ghostView)||takeGhost())throw std::runtime_error("Native IME ghost remained");
        SendMessageW(completionBody,WM_IME_ENDCOMPOSITION,0,0);
        if(ghostPending)throw std::runtime_error("Native cancelled IME armed ghost");
        clearGhost();
        show(L"",L'消');scroll(FORM_PANEL,form.offset);
        if(ghost||IsWindowVisible(ghostView))throw std::runtime_error("Native scrolled ghost remained");
        show(L"",L'消');SendMessageW(completionBody,WM_SETTEXT,0,(LPARAM)L"另一正文");
        if(ghost||takeGhost()||contents(completionBody)!=L"另一正文")throw std::runtime_error("Native stale ghost changed text");
        // Windows EDIT normalizes extremely small EM_SETRECTNP values.
        // Resize the actual HWND instead and verify its client rectangle
        // really shrinks before exercising the unchanged geometry guard.
        show(L"",L'消');if(!ghost||!ghostPainted)throw std::runtime_error("Native ghost geometry setup failed");
        auto candidate=*ghost;RECT old{},destination{};
        if(!GetWindowRect(completionBody,&old))throw std::runtime_error("Native resize setup failed");
        auto originalClient=client(completionBody);
        POINT caret{};if(!GetCaretPos(&caret))throw std::runtime_error("Native resize caret failed");
        int border=(old.right-old.left)-originalClient.right;
        int narrow=std::max(1,std::min(int(old.right-old.left)-1,int(caret.x)+border+1));
        if(!SetWindowPos(completionBody,nullptr,0,0,narrow,old.bottom-old.top,SWP_NOMOVE|SWP_NOZORDER|SWP_NOACTIVATE))
            throw std::runtime_error("Native actual EDIT resize failed");
        auto reduced=client(completionBody);RECT actualFormat{},intersection{};
        SendMessageW(completionBody,EM_GETRECT,0,(LPARAM)&actualFormat);
        bool hasFormat=IntersectRect(&intersection,&actualFormat,&reduced)!=FALSE;
        if(reduced.right>=originalClient.right||reduced.right>caret.x+1||
            (hasFormat&&intersection.right>caret.x+1))
            throw std::runtime_error("Native fixture did not really narrow EDIT");
        if(ghostRect(candidate,destination)||takeGhost()||ghost||ghostPending||IsWindowVisible(ghostView)||contents(completionBody)!=L"消")
            throw std::runtime_error("Native clipped ghost accepted");
        if(!SetWindowPos(completionBody,nullptr,0,0,old.right-old.left,old.bottom-old.top,SWP_NOMOVE|SWP_NOZORDER|SWP_NOACTIVATE))
            throw std::runtime_error("Native restore EDIT size failed");
        clearGhost();
        show(L"第一行\r\n",L'消');
        if(!ghost||ghost->primary!=L"防"||contents(completionBody)!=L"第一行\r\n消")
            throw std::runtime_error("Native second visible line ghost failed");
        SendMessageW(completionBody,EM_LINESCROLL,0,1);
        if(ghost||takeGhost())throw std::runtime_error("Native EDIT scroll ghost remained");
        committed(L"");SendMessageW(completionBody,WM_CHAR,L'消',1);clearGhost();
        SendMessageW(win,WM_TIMER,GHOST_TIMER,0);
        if(ghost||ghostPending)throw std::runtime_error("Native cancelled timer resurrected ghost");
        show(L"止",L'回');
        if(!ghost||ghost->primary!=L"阀"||!ghostPainted||contents(completionBody)!=L"止回"||
            !key(VK_TAB)||contents(completionBody)!=L"止回阀"||
            !SendMessageW(completionBody,EM_UNDO,0,0)||contents(completionBody)!=L"止回")
            throw std::runtime_error("New original word ghost Tab/Undo failed");
        show(L"底坑积水，需电",L'梯');
        if(!ghost||ghost->primary!=L"底坑"||contents(completionBody)!=L"底坑积水，需电梯")
            throw std::runtime_error("Qualified engineering context did not rank the shared ghost");
        show(L"",L'馈');
        if(ghost||contents(completionBody)!=L"馈")throw std::runtime_error("New ambiguous word guessed a default");
        show(L"账号，止",L'回');
        if(ghost||contents(completionBody)!=L"账号，止回")throw std::runtime_error("New protected context exposed a ghost");
        storage::put(root/L"latest-completion.txt","PASS native original ghost Tab/Undo, qualified engineering order, ambiguity and protected context.");
        storage::put(root/L"ghost.txt","PASS native painted caret ghost, real EDIT Tab/Undo, Esc, ambiguity, selection, IME, scroll, stale and clipping.");
        // Actual native UI proof. Preference store starts absent and off,
        // regardless of legacy fixture typing. All files are under ui-proof.
        if(history.on()||!history.available()||std::filesystem::exists(root/L"completion-preferences.v1.txt"))
            throw std::runtime_error("Native history default-off failed");
        if(!history.setEnabled(true))throw std::runtime_error("Native history opt-in failed");
        auto settleLearning=[&]{
            const auto limit=GetTickCount64()+2700;
            while(learned&&!learned->confirmed&&GetTickCount64()<limit){
                MSG event{};
                if(PeekMessageW(&event,win,WM_TIMER,WM_TIMER,PM_REMOVE)||
                   PeekMessageW(&event,win,WM_PAINT,WM_PAINT,PM_REMOVE))DispatchMessageW(&event);
                else Sleep(5);
            }
        };
        auto trial=[&](size_t index)->Text{
            committed(L"水");
            auto proposal=completionFor();
            if(!proposal||proposal->choices.size()!=5||proposal->learningIds.size()!=5||proposal->choices[0]!=L"表"||
               index>=proposal->choices.size())throw std::runtime_error("Native history public admission failed");
            Text id=proposal->learningIds[index];
            if(!acceptCompletion(*proposal,index)||!learned||learned->confirmed)
                throw std::runtime_error("Native history needs actual insertion");
            return id;
        };
        Text id=trial(2);
        if(history.count(id)!=0||!SendMessageW(completionBody,EM_UNDO,0,0)||learned||history.count(id)!=0)
            throw std::runtime_error("Native history premature Undo counted");
        id=trial(2);settleLearning();
        if(!learned||!learned->confirmed||history.count(id)!=1)
            throw std::runtime_error("Native history stable 2s count failed");
        if(!SendMessageW(completionBody,EM_UNDO,0,0)||learned||history.count(id)!=0||contents(completionBody)!=L"水")
            throw std::runtime_error("Native history real Undo retract failed");
        id=trial(2);settleLearning();
        if(history.count(id)!=1)throw std::runtime_error("Native history second stable count failed");
        SendMessageW(completionBody,WM_CHAR,VK_BACK,1);
        if(learned||history.count(id)!=0||contents(completionBody)!=L"水")
            throw std::runtime_error("Native history real Backspace retract failed");
        id=trial(2);SendMessageW(completionBody,WM_IME_STARTCOMPOSITION,0,0);
        SendMessageW(completionBody,WM_IME_ENDCOMPOSITION,0,0);
        if(learned||history.count(id)!=0)throw std::runtime_error("Native history IME cancellation failed");
        id=trial(2);focusField(lookup.at(field(L"closing")));
        if(learned||history.count(id)!=0)throw std::runtime_error("Native history focus cancellation failed");
        id=trial(2);SendMessageW(completionBody,WM_CHAR,L'新',1);
        if(learned||history.count(id)!=0)throw std::runtime_error("Native history intervening typing cancellation failed");
        Text later=trial(1);settleLearning();
        if(history.count(later)!=1||!learned||!learned->confirmed)throw std::runtime_error("Native history prior proof failed");
        SendMessageW(completionBody,WM_CHAR,L'新',1);
        if(learned||!SendMessageW(completionBody,EM_UNDO,0,0)||history.count(later)!=1)
            throw std::runtime_error("Native history misattributed later Undo");
        if(!history.clear())throw std::runtime_error("Native history clean test count failed");
        for(int n=1;n<=3;++n){
            id=trial(2);settleLearning();
            if(!learned||!learned->confirmed||history.count(id)!=n)
                throw std::runtime_error("Native history repeated actual explicit choice failed");
        }
        committed(L"水");auto ordered=completionFor();
        if(!ordered||ordered->choices!=std::vector<Text>{L"表",L"管",L"泵",L"井",L"位"})
            throw std::runtime_error("Native history changed primary or failed adjacent preference");
        committed(L"底坑积水，需电梯");
        auto contextual=completionFor();
        if(!contextual||contextual->primary!=L"底坑"||!contextual->learningIds.empty())
            throw std::runtime_error("Native history touched semantic ranking");
        committed(L"账号，需水");if(completionFor())throw std::runtime_error("Native history protected context");
        // Independent actual process-style file handles: stale snapshots and
        // a held exclusive Win32 lock cannot overwrite a saved preference.
        model.call("completionLearningIds","{}");Commands registry=model.commands;
        CompletionHistory stalePrefs(root);stalePrefs.initialize(registry);
        if(!stalePrefs.on()||stalePrefs.count(id)!=3||history.change(id,1)!=1||
           stalePrefs.change(id,1)!=0||history.count(id)!=4)
            throw std::runtime_error("Native history stale write guard failed");
        CompletionHistory blockedPrefs(root);blockedPrefs.initialize(registry);
        HANDLE lock=CreateFileW((root/L"completion-preferences.lock").c_str(),GENERIC_READ|GENERIC_WRITE,
            0,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr);
        if(lock==INVALID_HANDLE_VALUE)throw std::runtime_error("Native history lock fixture failed");
        const int blocked=blockedPrefs.change(id,1);CloseHandle(lock);
        if(blocked!=0||history.count(id)!=4)throw std::runtime_error("Native history lock contention changed counts");
        for(int n=5;n<=31;++n)if(history.change(id,1)!=1||history.count(id)!=n)
            throw std::runtime_error("Native history bounded counter failed");
        if(history.change(id,1)!=0||history.count(id)!=31)throw std::runtime_error("Native history quota failed");
        if(!history.setEnabled(false)||history.on()||history.change(id,1)!=0||!history.clear())
            throw std::runtime_error("Native history off/clear failed");
        CompletionHistory reopened(root);reopened.initialize(registry);
        if(!reopened.available()||reopened.on()||reopened.count(id)!=0)
            throw std::runtime_error("Native history persistence failed");
        const auto corrupt=root/L"prefs-corrupt";
        if(!std::filesystem::create_directory(corrupt))throw std::runtime_error("Native history corrupt fixture path");
        storage::put(corrupt/L"completion-preferences.v1.txt","v1\n1\nw00000000=99\n");
        CompletionHistory malformed(corrupt);malformed.initialize(registry);
        if(malformed.on()||malformed.available()||!malformed.canClear()||!malformed.clear()||
           malformed.on()||storage::read(corrupt/L"completion-preferences.v1.txt")!="v1\n0\n")
            throw std::runtime_error("Native history malformed recovery failed");
        const auto linked=root/L"prefs-linked";
        if(!std::filesystem::create_directory(linked))throw std::runtime_error("Native history linked fixture path");
        const auto sentinel=root/L"synthetic-peer.txt";
        storage::put(sentinel,"v1\n0\n");
        if(!CreateHardLinkW((linked/L"completion-preferences.v1.txt").c_str(),sentinel.c_str(),nullptr))
            throw std::runtime_error("Native history hardlink fixture unavailable");
        CompletionHistory linkedPrefs(linked);linkedPrefs.initialize(registry);
        if(linkedPrefs.available()||linkedPrefs.on()||linkedPrefs.canClear()||
           storage::read(sentinel)!="v1\n0\n")
            throw std::runtime_error("Native history linked file admitted");
        storage::put(root/L"history-learning.txt","PASS native public candidate history, actual stable timer, Undo, Backspace, IME/focus, primary, context, stale lock and off/clear.");
        // Installed self-check only: actual 24 alternating 100/75ms pairs on
        // the same production steady-clock path. No hot-path instrumentation.
        {
            if(ghostIdleMs!=GHOST_IDLE_MS||GHOST_IDLE_MS!=75)
                throw std::runtime_error("Production idle default changed");
            struct TestIdleReset {UINT& value;~TestIdleReset(){value=GHOST_IDLE_MS;}} restoreIdle{ghostIdleMs};
            if(ghostRemaining(std::chrono::nanoseconds(1),75)!=1||
               ghostRemaining(std::chrono::microseconds(10001),75)!=11||
               ghostRemaining(std::chrono::milliseconds(76),75)!=75)
                throw std::runtime_error("Bounded ceil remaining failed");
            struct IdleCase {Text prior;wchar_t last;Text suffix;};
            const std::array<IdleCase,6> idleCases{{
                {L"",L'消',L"防"},{L"系统",L'管',L"理"},{L"止",L'回',L"阀"},
                {L"底坑积水，需电",L'梯',L"底坑"},
                {L"现场核查，电能计量",L'回',L"路"},{L"第一行\r\n",L'消',L"防"}
            }};
            std::string pairedCsv="pair,case,mode,microseconds,start_ns,deadline_ns,completed_ns,early_rearms\n";
            std::string guardCsv="mode,guard,first_deadline_ns,last_deadline_ns,before_ns,after_ns,rearms,passed\n";
            auto ns=[](GhostClock::time_point t){
                return std::chrono::duration_cast<std::chrono::nanoseconds>(t.time_since_epoch()).count();
            };
            auto saveIdleEvidence=[&]{
                storage::put(root/L"ghost-production-paired.csv",pairedCsv);
                storage::put(root/L"ghost-production-guards.csv",guardCsv);
            };
            auto guard=[&](UINT mode,const char* name,GhostClock::time_point first,GhostClock::time_point last,
                           GhostClock::time_point before,GhostClock::time_point after,unsigned rearms,bool pass){
                guardCsv+=std::to_string(mode)+","+name+","+std::to_string(ns(first))+","+std::to_string(ns(last))+","+
                    std::to_string(ns(before))+","+std::to_string(ns(after))+","+std::to_string(rearms)+","+
                    (pass?"1\n":"0\n");
                if(!pass)throw std::runtime_error(std::string("Production idle guard: ")+name);
            };
            unsigned observedRearms=0;
            auto pumpGhost=[&]{
                MSG event{};
                if(PeekMessageW(&event,win,WM_TIMER,WM_TIMER,PM_REMOVE)||
                   PeekMessageW(&event,nullptr,WM_PAINT,WM_PAINT,PM_REMOVE)){
                    const auto priorDeadline=ghostDeadline;const bool pending=bool(ghostPending);
                    const unsigned previous=ghostRearms;
                    DispatchMessageW(&event);
                    if(event.message==WM_TIMER&&event.hwnd==win&&event.wParam==GHOST_TIMER&&pending){
                        if(ghostPending){
                            if(ghostDeadline!=priorDeadline||ghostRearms!=previous+1||ghostRearms>GHOST_REARM_LIMIT)
                                throw std::runtime_error("Actual timer rearm moved deadline or exceeded bound");
                            ++observedRearms;
                        }else if(GhostClock::now()<priorDeadline&&(ghost||ghostPainted))
                            throw std::runtime_error("Actual timer exposed ghost before steady deadline");
                    }
                    return true;
                }
                return false;
            };
            auto settleGhost=[&]{
                const auto deadline=GhostClock::now()+std::chrono::milliseconds(900);
                while((ghostPending||(ghost&&!ghostPainted))&&GhostClock::now()<deadline)
                    if(!pumpGhost())Sleep(1);
                if(ghostPending||(ghost&&!ghostPainted))
                    throw std::runtime_error("Production idle real timer/paint did not settle");
            };
            auto verifyGhost=[&](const Text& expected,const Text& suffix){
                if(!ghost||!ghostPainted||!IsWindowVisible(ghostView)||ghost->primary!=suffix||
                   contents(completionBody)!=expected||GetFocus()!=completionBody||
                   SendMessageW(ghostView,WM_NCHITTEST,0,0)!=HTTRANSPARENT)
                    throw std::runtime_error("Production idle candidate, text, or focus changed");
                RECT shown=client(ghostView);HDC drawn=GetDC(ghostView);unsigned pixels=0;
                if(drawn){
                    for(int y=0;y<shown.bottom;++y)for(int x=0;x<shown.right;++x){
                        auto color=GetPixel(drawn,x,y);
                        if(color!=CLR_INVALID&&std::abs(int(GetRValue(color))-125)<=40&&
                           std::abs(int(GetGValue(color))-137)<=40&&std::abs(int(GetBValue(color))-152)<=40)++pixels;
                    }
                    ReleaseDC(ghostView,drawn);
                }
                if(pixels<3)throw std::runtime_error("Production idle actual colored pixels absent");
            };
            auto noGhost=[&]{
                if(ghost||ghostPainted||(ghostView&&IsWindowVisible(ghostView)))
                    throw std::runtime_error("Production idle stale or premature annotation");
            };
            auto waitNoGhost=[&](unsigned ms){
                const auto until=GhostClock::now()+std::chrono::milliseconds(ms);
                while(GhostClock::now()<until){if(!pumpGhost())Sleep(1);noGhost();}
            };
            auto timedGhost=[&](const IdleCase& c,UINT mode,int pair,unsigned index){
                clearGhost();ghostIdleMs=mode;committed(c.prior);observedRearms=0;
                const auto start=GhostClock::now();
                SendMessageW(completionBody,WM_CHAR,c.last,1);
                const auto due=ghostDeadline;
                if(!ghostPending||ghost||ghostPainted||due<=start||(ghostView&&IsWindowVisible(ghostView)))
                    throw std::runtime_error("Production idle input failed to arm clean timer");
                settleGhost();
                const auto end=GhostClock::now();
                const auto elapsed=std::chrono::duration_cast<std::chrono::microseconds>(end-start).count();
                if(pair>=0)pairedCsv+=std::to_string(pair)+","+std::to_string(index)+","+std::to_string(mode)+","+
                    std::to_string(elapsed)+","+std::to_string(ns(start))+","+std::to_string(ns(due))+","+
                    std::to_string(ns(end))+","+std::to_string(observedRearms)+"\n";
                if(end<due)throw std::runtime_error("Production paint observed before exact steady deadline");
                verifyGhost(c.prior+Text(1,c.last),c.suffix);
                clearGhost();
            };
            try{
                saveIdleEvidence();
                timedGhost(idleCases[0],100,-1,0);timedGhost(idleCases[0],75,-1,0);
                for(unsigned n=0;n<24;++n){
                    unsigned index=n%unsigned(idleCases.size());
                    for(UINT mode:n%2==0?std::array<UINT,2>{100,75}:std::array<UINT,2>{75,100})
                        timedGhost(idleCases[index],mode,int(n),index);
                    saveIdleEvidence(); // outside all timing intervals
                }
                for(UINT mode:{100u,75u}){
                    ghostIdleMs=mode;committed(L"");
                    const auto burstStart=GhostClock::now();
                    SendMessageW(completionBody,WM_CHAR,L'消',1);
                    const auto first=ghostDeadline;
                    if(first<=GhostClock::now())throw std::runtime_error("Production first burst deadline absent");
                    waitNoGhost(20);
                    if(std::chrono::duration_cast<std::chrono::milliseconds>(GhostClock::now()-burstStart).count()>=mode)
                        throw std::runtime_error("Production short-burst fixture exceeded actual interval");
                    SendMessageW(completionBody,WM_CHAR,L'防',1);
                    const auto restarted=ghostDeadline,beforeEarly=GhostClock::now();const auto priorRearms=ghostRearms;
                    if(!ghostPending||restarted<=first||beforeEarly>=restarted)
                        throw std::runtime_error("Production burst did not restart future deadline");
                    SendMessageW(win,WM_TIMER,GHOST_TIMER,0);const auto afterEarly=GhostClock::now();noGhost();
                    guard(mode,"burst-early",first,restarted,beforeEarly,afterEarly,ghostRearms-priorRearms,
                          ghostPending&&ghostDeadline==restarted&&ghostRearms==priorRearms+1&&afterEarly<restarted);
                    settleGhost();verifyGhost(L"消防",L"系统");
                    guard(mode,"burst-paint",first,restarted,beforeEarly,GhostClock::now(),0,
                          GhostClock::now()>=restarted&&key(VK_TAB)&&contents(completionBody)==L"消防系统"&&
                          SendMessageW(completionBody,EM_UNDO,0,0)&&contents(completionBody)==L"消防");
                    committed(L"");
                    SendMessageW(completionBody,WM_IME_STARTCOMPOSITION,0,0);
                    const Text multi=L"现场核查，电能计量回";
                    SendMessageW(completionBody,EM_REPLACESEL,TRUE,(LPARAM)multi.c_str());
                    SendMessageW(completionBody,WM_IME_COMPOSITION,0,GCS_RESULTSTR);
                    if(!inComposition||!imeCommitted||contents(completionBody)!=multi||ghostPending||ghostDeadline!=GhostClock::time_point{})
                        throw std::runtime_error("Production synthetic multi-Han IME setup failed");
                    waitNoGhost(mode+20);
                    SendMessageW(completionBody,WM_IME_ENDCOMPOSITION,0,0);
                    const auto imeDue=ghostDeadline,imeCommit=GhostClock::now();
                    if(inComposition||!ghostPending||imeDue<=imeCommit||ghostRearms)
                        throw std::runtime_error("Production synthetic IME commit lacked clean deadline");
                    settleGhost();verifyGhost(multi,L"路");
                    guard(mode,"ime-paint",{},imeDue,imeCommit,GhostClock::now(),0,
                          GhostClock::now()>=imeDue&&key(VK_TAB)&&contents(completionBody)==multi+L"路"&&
                          SendMessageW(completionBody,EM_UNDO,0,0)&&contents(completionBody)==multi);
                    constexpr std::array<const char*,4> cancellations={"esc","focus","select","replace"};
                    for(int cancel=0;cancel<4;++cancel){
                        committed(L"");SendMessageW(completionBody,WM_CHAR,L'消',1);
                        const auto due=ghostDeadline,before=GhostClock::now();
                        if(!ghostPending||due<=before)throw std::runtime_error("Production cancellation did not arm");
                        if(cancel==0)key(VK_ESCAPE);
                        else if(cancel==1)focusField(lookup.at(field(L"closing")));
                        else if(cancel==2)SendMessageW(completionBody,EM_SETSEL,0,1);
                        else SendMessageW(completionBody,WM_SETTEXT,0,(LPARAM)L"另一正文");
                        SendMessageW(win,WM_TIMER,GHOST_TIMER,0);waitNoGhost(mode+20);
                        guard(mode,cancellations[cancel],due,ghostDeadline,before,GhostClock::now(),ghostRearms,
                              !ghostPending&&ghostDeadline==GhostClock::time_point{}&&!takeGhost()&&
                              contents(completionBody)==(cancel==3?L"另一正文":L"消"));
                    }
                    show(L"中央控",L'制');noGhost();
                    guard(mode,"ambiguity",{},{},{},{},0,contents(completionBody)==L"中央控制");
                    show(L"账号，止",L'回');noGhost();
                    guard(mode,"privacy",{},{},{},{},0,contents(completionBody)==L"账号，止回");
                    saveIdleEvidence();
                }
            }catch(...){try{saveIdleEvidence();}catch(...){}throw;}
            clearGhost();storage::put(root/L"ghost-production-guards.txt","PASS native production steady 75 default; paired steady 100 reference, 24 alternating real pairs, exact future deadline, early rearm, cancellation, real paint, synthetic IME and Tab/Undo.");
        }
        if(ghostIdleMs!=75||ghostPending||ghostDeadline!=GhostClock::time_point{})
            throw std::runtime_error("Native timing self-check failed to restore actual production default");
        fill(L"subject",L"关于示例花园公共区域复查的函");
        fill(L"to",L"示例项目管理中心");fill(L"date",L"2026-12-01");fill(L"seq",L"016");
        fill(L"body",L"请安排现场复查，并于本周内反馈。\r\n一、复查范围\r\n请核对一号楼大堂照明及门窗情况。");
        HWND closeField=field(L"closing");
        SendMessageW(closeField,EM_SETSEL,0,-1);
        SendMessageW(closeField,EM_REPLACESEL,TRUE,(LPARAM)L"特此函告。");
        flush();
        auto initial=model.call("draft");
        if(initial.find("现场复查")==std::string::npos||initial.find("特此函告")==std::string::npos)
            throw std::runtime_error("Control text missing from model");
        // Synthetic desktop delivery without opening a socket. Include the
        // native panel resource, wire shape, selection and stable field HWNDs.
        room.inspectPanel();
        const auto base=model.call("peerWire");
        const auto priorToSharing=preservePeerDraft(true);
        auto changed=base;
        const std::string before="示例项目管理中心",after="合成收文部门";
        auto pos=changed.find(before);
        if(pos==std::string::npos)throw std::runtime_error("Missing peer fixture");
        changed.replace(pos,before.size(),after);
        const auto body=field(L"body");SetFocus(body);SendMessageW(body,EM_SETSEL,2,5);
        auto incoming=model.call("peerEvent","{\"event\":\"draft\",\"serial\":0,\"seen\":\"test\",\"draft\":"+changed+"}");
        if(model.commands.at(0).at(3)!=kind)throw std::runtime_error("Wrong incoming kind");
        if(*model.snapshot()!=initial||storage::read(autoPath(kind))!=initial)
            throw std::runtime_error("Unaccepted peer draft replaced the local document");
        takePeerDraft(kind,incoming,false);
        DWORD a=0,b=0;SendMessageW(body,EM_GETSEL,(WPARAM)&a,(LPARAM)&b);
        if(field(L"body")!=body||a!=2||b!=5||contents(field(L"to"))!=wide(after))
            throw std::runtime_error("Remote field disturbed active input");
        preservePeerDraft(false);
        if(storage::read(autoPath(kind)).find(after)==std::string::npos)
            throw std::runtime_error("The last remote update was not saved at exit");
        if(storage::read(priorToSharing)!=initial)throw std::runtime_error("No restorable pre-share draft");
        takePeerDraft(kind,base,false);
        CheckDlgButton(win,EMBED,BST_UNCHECKED);
        active=field(L"body");
        SendMessageW(active,EM_SETSEL,3,7);
        for(auto id:{BOLD_MARK,RED_MARK,LINE_MARK})format(id);
        saveLast();sync();
        bool red=false;
        for(const auto& s:canvas.book.pages.at(0))
            if(s.type==Content::TextLine&&s.text==L"现场复查"&&s.color==RGB(192,0,0)&&s.bold)red=true;
        if(!red)throw std::runtime_error("No marked text in preview");
        checkResize(active);
        screenshot(root/L"editor.png");
        for(bool pdf:{false,true}){
            exports.begin(win,root,root/(pdf?L"marked.pdf":L"marked.docx"),model.snapshot(),pdf);
            if(dispatch(WM_QUERYENDSESSION,0,0)!=FALSE)
                throw std::runtime_error("Shutdown allowed while export was outstanding");
            auto result=exports.finish();
            if(!result.error.empty())throw std::runtime_error(utf8(result.error));
        }
        records::Panel(root).inspect(win);
        chooseKind(L"户内整改日报",true);
        fill(L"daily.total",L"12331");fill(L"daily.closed",L"123");fill(L"daily.project",L"示例花园");
        sync();
        if(canvas.book.status.find(L"12208")==Text::npos)throw std::runtime_error("Outstanding total missing");
        screenshot(root/L"daily.png");
        chooseKind(L"工作联系函",false);sync();
        if(contents(field(L"seq"))!=L"016"||model.call("draft").find("C00000")==std::string::npos)
            throw std::runtime_error("Draft restore failure");
        // Simulate a different window publishing after this one restored.
        // Background autosave and exit drain must agree on one conflict copy.
        const auto primaryFile=autoPath(kind);
        auto other=targetFor(kind);
        other->save(initial);
        fill(L"subject",L"并行窗口第一版");saveLast(true);saveLast();
        const auto branch=draftTarget->copy();
        if(branch.empty()||parallelHint.empty()||storage::read(primaryFile)!=initial||
           storage::read(branch).find("并行窗口第一版")==std::string::npos)
            throw std::runtime_error("Another editor's draft was overwritten");
        fill(L"subject",L"并行窗口最终版");saveLast();
        if(draftTarget->copy()!=branch||storage::read(branch).find("并行窗口最终版")==std::string::npos)
            throw std::runtime_error("Conflict copy did not track the latest edit");
        chooseKind(L"工作联系函",false);
        if(!parallelHint.empty()||storage::read(primaryFile)!=initial||contents(field(L"seq"))!=L"016")
            throw std::runtime_error("An alternate save leaked into the main draft");
        storage::put(root/L"success.txt","Native UI, peer controls, stable remote updates, marks, worker export, archive, daily, switch and restore verified.");
        PostQuitMessage(0);
    }
public:
    Workspace(Path base,bool testing):root(std::move(base)),history(root),checkMode(testing){}
    int run(HINSTANCE instance,int how,bool externalProbe){
        WNDCLASSEXW wc{sizeof(wc)};
        wc.hInstance=instance;wc.lpfnWndProc=window;wc.lpszClassName=CLASS_NAME;
        wc.hIcon=LoadIconW(instance,MAKEINTRESOURCEW(1));wc.hIconSm=wc.hIcon;
        wc.hCursor=LoadCursorW(nullptr,IDC_ARROW);
        wc.hbrBackground=ui.toolbar;
        if(!RegisterClassExW(&wc))throw std::runtime_error("无法注册窗口。");
        const int w=checkMode?1280:std::min(px(1420),GetSystemMetrics(SM_CXSCREEN)-px(40));
        const int h=checkMode?896:std::min(px(960),GetSystemMetrics(SM_CYSCREEN)-px(88));
        win=CreateWindowExW(WS_EX_CONTROLPARENT,CLASS_NAME,L"项目文书助手",WS_OVERLAPPEDWINDOW|WS_CLIPCHILDREN,
            CW_USEDEFAULT,CW_USEDEFAULT,w,h,nullptr,nullptr,instance,this);
        if(!win)return 2;
        ShowWindow(win,checkMode?SW_SHOWNOACTIVATE:how);
        if(!checkMode&&how!=SW_HIDE&&IsWindowVisible(win))announce();
        UpdateWindow(win);
        if(checkMode&&!externalProbe)PostMessageW(win,SELF_CHECK,0,0);
        MSG msg{};
        while(GetMessageW(&msg,nullptr,0,0)>0){
            if(room.handle(msg)||shortcut(msg)||IsDialogMessageW(win,&msg))continue;
            TranslateMessage(&msg);DispatchMessageW(&msg);
        }
        if(IsWindow(win))DestroyWindow(win);
        UnregisterClassW(CLASS_NAME,instance);
        return int(msg.wParam);
    }
};
#include "ResizeTest.hpp"
}
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,PWSTR cmd,int show){
    // Hosted dialog probe uses the real message loop, with the same fresh,
    // working-directory-only profile as --self-check. Never fall back to AppData.
    const bool externalProbe=cmd&&Text(cmd)==L"--self-check-docx";
    if(externalProbe){
        constexpr std::wstring_view hosted=L"github-hosted";
        wchar_t runner[32]{};
        if(GetEnvironmentVariableW(L"RUNNER_ENVIRONMENT",runner,32)!=hosted.size()||
           std::wstring_view(runner)!=hosted)return 3;
    }
    const bool testing=externalProbe||(cmd&&Text(cmd)==L"--self-check");
    Path base;
    try{
        INITCOMMONCONTROLSEX common{sizeof(common),ICC_STANDARD_CLASSES|ICC_WIN95_CLASSES};
        InitCommonControlsEx(&common);
        base=testing?std::filesystem::current_path()/L"ui-proof":storage::folder();
        if(testing&&!std::filesystem::create_directory(base))return 3;
        Imaging imaging;
        Fonts fonts;
        Workspace app(base,testing);
        return app.run(instance,show,externalProbe);
    }catch(const std::exception& e){
        if(testing){try{storage::put(base/L"failure.txt",e.what());}catch(...){}}
        else MessageBoxW(nullptr,wide(e.what()).c_str(),L"项目文书助手",MB_OK|MB_ICONERROR);
        return 1;
    }
}
