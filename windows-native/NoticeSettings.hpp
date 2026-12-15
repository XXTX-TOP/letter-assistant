#pragma once
#include "Controls.hpp"

namespace notice {
class Settings {
    enum {VISIBLE=501,LEFT_KIND,RIGHT_KIND,PICK_LEFT,PICK_RIGHT,LEFT_SAMPLE,RIGHT_SAMPLE,INFO,RESET_MARKS};
    enum Option {NORTH,KEY,HIDDEN_MARK,CUSTOM};
    HWND h=nullptr;
    Command initial;
    bool sharing=false;
    std::map<int,Bytes> images;
    std::string selected[2]={"\"retain\"","\"retain\""};
    std::unique_ptr<Illustration> cache[2];
    int selection(int side)const{return int(SendDlgItemMessageW(h,LEFT_KIND+side,CB_GETCURSEL,0,0));}
    void refresh(int side){
        cache[side].reset();
        InvalidateRect(GetDlgItem(h,LEFT_SAMPLE+side),nullptr,TRUE);
    }
    void choose(int side,int option){
        if(option==CUSTOM&&SendDlgItemMessageW(h,LEFT_KIND+side,CB_GETCOUNT,0,0)==CUSTOM)
            SendDlgItemMessageW(h,LEFT_KIND+side,CB_ADDSTRING,0,(LPARAM)L"自定义图片");
        SendDlgItemMessageW(h,LEFT_KIND+side,CB_SETCURSEL,option,0);
        refresh(side);
    }
    void init(){
        CheckDlgButton(h,VISIBLE,initial.at(1)==L"1"?BST_CHECKED:BST_UNCHECKED);
        for(int i=0;i<2;++i){
            for(auto item:{L"北方物业",L"金钥匙",L"不显示"})
                SendDlgItemMessageW(h,LEFT_KIND+i,CB_ADDSTRING,0,(LPARAM)item);
            const auto& name=initial.at(2+i);
            if(name==L"custom")images[leftImage+i]=decode(utf8(initial.at(4+i)));
            choose(i,name==L"north"?NORTH:name==L"key"?KEY:name==L"custom"?CUSTOM:HIDDEN_MARK);
            EnableWindow(GetDlgItem(h,PICK_LEFT+i),!sharing);
        }
        SetDlgItemTextW(h,INFO,sharing?L"同网协作仅支持内置标识。停止共享后可导入自己的图片。":
            L"请选择有权使用的 PNG 或 JPEG，每张不超过 180 KiB，宽高均不超过 1600 像素。图片按原比例显示，转为 PNG 后随草稿保存。含自定义图片的文稿不能在原生版同网共享。");
    }
    void sample(int side,const DRAWITEMSTRUCT& item){
        const auto r=item.rcItem;
        fillRect(item.hDC,r,RGB(255,255,255));
        const int option=selection(side);
        if(IsDlgButtonChecked(h,VISIBLE)!=BST_CHECKED||option==HIDDEN_MARK||option==CB_ERR)return;
        const int id=option==NORTH?106:option==KEY?107:leftImage+side;
        auto& art=cache[side];
        if(!art)art=std::make_unique<Illustration>(id,images);
        const int w=art->image->GetWidth(),height=art->image->GetHeight();
        const double scale=std::min((r.right-r.left-16.)/w,(r.bottom-r.top-16.)/height);
        const int width=std::max(1,integer(w*scale)),drawn=std::max(1,integer(height*scale));
        Gdiplus::Graphics graphics(item.hDC);
        art->paint(graphics,(r.left+r.right-width)/2,(r.top+r.bottom-drawn)/2,width,drawn);
    }
    void pick(int side){
        if(sharing)return;
        const auto file=storage::choose(h,false,L"",L"",L"标识图片 (*.png, *.jpg, *.jpeg)\0*.png;*.jpg;*.jpeg\0\0");
        if(file.empty())return;
        if(std::filesystem::file_size(file)>limit)require(false);
        const auto raw=storage::read(file,limit);
        auto clean=importImage(Bytes(raw.begin(),raw.end()));
        selected[side]=clean.json();
        images[leftImage+side]=std::move(clean.png);
        CheckDlgButton(h,VISIBLE,BST_CHECKED);choose(side,CUSTOM);refresh(1-side);
    }
    std::string value(int side)const{
        switch(selection(side)){
        case NORTH:return "\"north\"";
        case KEY:return "\"key\"";
        case HIDDEN_MARK:return "\"none\"";
        case CUSTOM:if(!sharing&&images.count(leftImage+side))return selected[side];break;
        }
        throw std::runtime_error("请重新选择标识。");
    }
    static INT_PTR CALLBACK dialog(HWND window,UINT msg,WPARAM a,LPARAM b){
        auto self=reinterpret_cast<Settings*>(GetWindowLongPtrW(window,DWLP_USER));
        try{
            if(msg==WM_INITDIALOG){
                self=reinterpret_cast<Settings*>(b);
                self->h=window;SetWindowLongPtrW(window,DWLP_USER,b);
                self->init();return TRUE;
            }
            if(!self)return FALSE;
            if(msg==WM_DRAWITEM&&(a==LEFT_SAMPLE||a==RIGHT_SAMPLE)){
                self->sample(int(a)-LEFT_SAMPLE,*reinterpret_cast<DRAWITEMSTRUCT*>(b));return TRUE;
            }
            if(msg==WM_CLOSE||(msg==WM_COMMAND&&LOWORD(a)==IDCANCEL)){EndDialog(window,IDCANCEL);return TRUE;}
            if(msg!=WM_COMMAND)return FALSE;
            switch(LOWORD(a)){
            case VISIBLE:self->refresh(0);self->refresh(1);break;
            case LEFT_KIND:case RIGHT_KIND:
                if(HIWORD(a)==CBN_SELCHANGE)self->refresh(LOWORD(a)-LEFT_KIND);
                break;
            case PICK_LEFT:case PICK_RIGHT:self->pick(LOWORD(a)-PICK_LEFT);break;
            case RESET_MARKS:
                CheckDlgButton(window,VISIBLE,BST_CHECKED);self->choose(0,NORTH);self->choose(1,KEY);break;
            case IDOK:{
                const std::string enabled=IsDlgButtonChecked(window,VISIBLE)==BST_CHECKED?"true":"false";
                self->result="{\"branding\":"+enabled+",\"left\":"+self->value(0)+",\"right\":"+self->value(1)+"}";
                EndDialog(window,IDOK);break;
            }
            default:return FALSE;
            }
            return TRUE;
        }catch(const std::exception& e){
            if(msg==WM_INITDIALOG||msg==WM_DRAWITEM)EndDialog(window,-1);
            else SetDlgItemTextW(window,INFO,wide(e.what()).c_str());
            return TRUE;
        }
    }
    std::string result;
public:
    // Exercise the real controls without showing a dialog or opening a file picker.
    bool checkControls(HWND owner,const Command& settings,bool shared){
        initial=settings;sharing=shared;
        auto window=CreateDialogParamW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(202),owner,dialog,reinterpret_cast<LPARAM>(this));
        if(!window)return false;
        const bool ok=!IsWindowVisible(window)&&IsDlgButtonChecked(window,VISIBLE)==BST_CHECKED&&
            selection(0)==NORTH&&selection(1)==KEY&&
            !!IsWindowEnabled(GetDlgItem(window,PICK_LEFT))==!shared&&!!IsWindowEnabled(GetDlgItem(window,PICK_RIGHT))==!shared;
        choose(0,HIDDEN_MARK);choose(1,NORTH);
        SendMessageW(window,WM_COMMAND,RESET_MARKS,0);
        const bool reset=selection(0)==NORTH&&selection(1)==KEY;
        DestroyWindow(window);
        return ok&&reset;
    }
    std::string open(HWND owner,const Command& settings,bool active){
        initial=settings;sharing=active;
        auto code=DialogBoxParamW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(202),owner,dialog,reinterpret_cast<LPARAM>(this));
        if(code==-1)throw std::runtime_error("无法打开页眉标识设置。");
        return code==IDOK?result:"";
    }
};
}
