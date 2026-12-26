#pragma once
#include "Workers.hpp"
#include <commctrl.h>
#include <windowsx.h>

inline Text contents(HWND h){
    int n=GetWindowTextLengthW(h);
    Text s(n+1,L'\0');int used=GetWindowTextW(h,s.data(),n+1);
    s.resize(used);return s;
}
inline Text windowsLines(const Text& text){
    Text out;out.reserve(text.size()+16);
    for(auto ch:text){
        if(ch==L'\r')continue;
        if(ch==L'\n')out+=L'\r';
        out+=ch;
    }
    return out;
}
inline void moveControl(HWND h,int left,int top,int w,int height){
    if(h)SetWindowPos(h,nullptr,left,top,std::max(1,w),std::max(1,height),SWP_NOZORDER|SWP_NOACTIVATE);
}
inline RECT client(HWND h){RECT r{};GetClientRect(h,&r);return r;}
inline HWND control(HWND parent,const wchar_t* klass,const Text& label,int id,DWORD style=0,DWORD extra=0){
    HWND h=CreateWindowExW(extra,klass,label.c_str(),WS_VISIBLE|WS_CHILD|style,0,0,1,1,parent,
        (HMENU)(INT_PTR)id,GetModuleHandleW(nullptr),nullptr);
    if(!h)throw std::runtime_error("无法创建原生控件。");
    return h;
}
struct Theme {
    int dpi=96;
    HFONT normal=nullptr,strong=nullptr,heading=nullptr,caption=nullptr;
    HBRUSH paper=CreateSolidBrush(RGB(255,255,255));
    HBRUSH toolbar=CreateSolidBrush(RGB(246,248,251));
    HBRUSH entry=CreateSolidBrush(RGB(248,250,252));
    static constexpr COLORREF ink=RGB(30,46,67),blue=RGB(13,85,167),muted=RGB(79,97,119),sky=RGB(232,237,244);
    int px(int logical)const{return MulDiv(logical,dpi,96);}
    static int CALLBACK detect(const LOGFONTW*,const TEXTMETRICW*,DWORD,LPARAM item){
        *(bool*)item=true;return 0;
    }
    explicit Theme(int requested=0){
        DeviceContext measure;
        dpi=requested?requested:GetDeviceCaps(measure.dc,LOGPIXELSY);
        if(dpi<72||dpi>768)dpi=96;
        LOGFONTW f{};f.lfCharSet=DEFAULT_CHARSET;wcscpy_s(f.lfFaceName,L"Microsoft YaHei UI");
        bool found=false;
        EnumFontFamiliesExW(measure.dc,&f,detect,(LPARAM)&found,0);
        auto face=[&](int size,int weight){
            return CreateFontW(-px(size),0,0,0,weight,FALSE,FALSE,FALSE,DEFAULT_CHARSET,OUT_DEFAULT_PRECIS,
                CLIP_DEFAULT_PRECIS,CLEARTYPE_QUALITY,DEFAULT_PITCH,found?L"Microsoft YaHei UI":L"Letter Song");
        };
        normal=face(15,FW_NORMAL);strong=face(14,FW_SEMIBOLD);
        heading=face(18,FW_BOLD);caption=face(13,FW_NORMAL);
    }
    void changeDpi(HWND parent,int next){
        if(dpi==next||next<72||next>768)return;
        Theme fresh(next);
        if(!fresh.normal||!fresh.strong||!fresh.heading||!fresh.caption)
            throw std::runtime_error("无法调整窗口字体，请重试。");
        // Keep class brushes alive. Rebind every live child before releasing the old fonts.
        struct FontPair{HFONT before,after;};
        const FontPair fonts[]={{normal,fresh.normal},{strong,fresh.strong},
                                {heading,fresh.heading},{caption,fresh.caption}};
        struct Bind {
            static BOOL CALLBACK apply(HWND h,LPARAM p){
                auto current=(HFONT)SendMessageW(h,WM_GETFONT,0,0);
                auto pairs=reinterpret_cast<const FontPair*>(p);
                for(int i=0;i<4;++i)if(current==pairs[i].before){
                    SendMessageW(h,WM_SETFONT,(WPARAM)pairs[i].after,FALSE);break;
                }
                return TRUE;
            }
        };
        EnumChildWindows(parent,Bind::apply,(LPARAM)fonts);
        std::swap(normal,fresh.normal);std::swap(strong,fresh.strong);
        std::swap(heading,fresh.heading);std::swap(caption,fresh.caption);dpi=next;
    }
    ~Theme(){
        for(auto f:{normal,strong,heading,caption})DeleteObject(f);
        for(auto brush:{paper,toolbar,entry})DeleteObject(brush);
    }
    HWND add(HWND parent,const wchar_t* cls,const Text& name,int id,DWORD style=0,HFONT font=nullptr,DWORD extra=0){
        HWND h=control(parent,cls,name,id,style,extra);
        SendMessageW(h,WM_SETFONT,(WPARAM)(font?font:normal),TRUE);return h;
    }
    void button(DRAWITEMSTRUCT& b,bool main=false){
        bool selected=(b.itemState&ODS_SELECTED)!=0,disabled=(b.itemState&ODS_DISABLED)!=0;
        COLORREF line=main?blue:RGB(202,211,223),bg=main?(selected?RGB(9,64,126):blue):(selected?RGB(218,230,247):RGB(255,255,255));
        if(disabled){bg=RGB(231,235,240);line=RGB(209,215,221);}
        auto dc=b.hDC;
        int saved=SaveDC(dc);auto pen=CreatePen(PS_SOLID,1,line);auto brush=CreateSolidBrush(bg);
        SelectObject(dc,pen);SelectObject(dc,brush);auto r=b.rcItem;
        RoundRect(dc,r.left,r.top,r.right,r.bottom,px(10),px(10));
        SelectObject(dc,strong);SetTextColor(dc,disabled?muted:main?RGB(255,255,255):ink);SetBkMode(dc,TRANSPARENT);
        Text title=contents(b.hwndItem);
        DrawTextW(dc,title.c_str(),int(title.size()),&r,DT_CENTER|DT_VCENTER|DT_SINGLELINE|DT_NOPREFIX);
        if(b.itemState&ODS_FOCUS){InflateRect(&r,-3,-3);DrawFocusRect(dc,&r);}
        RestoreDC(dc,saved);DeleteObject(pen);DeleteObject(brush);
    }
};
struct Scroll {
    int offset=0,extent=0,height=0;
    int limit()const{return std::max(0,extent-height);}
    void adjust(HWND h,int total,int visible,int pos,int bar=SB_VERT,bool reserve=false){
        extent=total;height=std::max(1,visible);offset=std::clamp(pos,0,limit());
        SCROLLINFO s{sizeof(s),SIF_PAGE|SIF_RANGE|SIF_POS,0,std::max(total-1,0),UINT(height),offset,0};
        if(reserve)s.fMask|=SIF_DISABLENOSCROLL;
        SetScrollInfo(h,bar,&s,TRUE);
    }
    int to(HWND h,int code,int unit,int bar=SB_VERT)const{
        switch(code){
        case SB_TOP:return 0;
        case SB_BOTTOM:return limit();
        case SB_LINEUP:return offset-unit;
        case SB_LINEDOWN:return offset+unit;
        case SB_PAGEUP:return offset-height;
        case SB_PAGEDOWN:return offset+height;
        case SB_THUMBTRACK:
        case SB_THUMBPOSITION:{
            SCROLLINFO s{sizeof(s),SIF_TRACKPOS};
            GetScrollInfo(h,bar,&s);return s.nTrackPos;
        }}
        return offset;
    }
};
// Cache only the screen-sized viewport. Scrolling reuses overlapping
// pixels. No per-page bitmap pool grows with the number of pages.
struct Viewport {
    HDC dc=nullptr;
    HBITMAP surface=nullptr;
    HGDIOBJ prior=nullptr;
    int width=0,height=0,offset=-1;
    Viewport()=default;
    Viewport(const Viewport&)=delete;
    void release(){
        if(prior&&prior!=HGDI_ERROR)SelectObject(dc,prior);
        if(surface)DeleteObject(surface);
        if(dc)DeleteDC(dc);
        prior=nullptr;surface=nullptr;dc=nullptr;offset=-1;
    }
    ~Viewport(){release();}
    bool size(HDC target,int w,int h){
        if(dc&&width==w&&height==h)return true;
        release();
        if(w<=0||h<=0||int64_t(w)*h>6*1024*1024)return false;
        dc=CreateCompatibleDC(target);
        if(dc)surface=CreateCompatibleBitmap(target,w,h);
        if(!surface||!(prior=SelectObject(dc,surface))||prior==HGDI_ERROR){release();return false;}
        width=w;height=h;return true;
    }
};
struct Canvas {
    Viewport frame;
    PaperPainter painter;
    Book book;
    Scroll scroll,horizontal;
    int zoom=100;
    bool fit=true;
    double scale=1;
    int w=1,h=1,gap=1;
    void resetPosition(){
        scroll.offset=horizontal.offset=0;
        frame.offset=-1;
    }
    void replace(HWND hwnd,const Theme& ui,Book next){
        bool reuse=frame.offset>=0&&next.width==book.width&&next.height==book.height;
        if(book.noticeImages!=next.noticeImages){
            // Two PNGs can share dimensions and side. Neither the viewport nor
            // the decoded image cache may be reused across a content change.
            reuse=false;
            painter.art.erase(notice::leftImage);painter.art.erase(notice::rightImage);
            for(int i=0;i<notice::figureCount;++i)painter.art.erase(notice::firstFigure+i);
        }
        const int stride=h+gap;
        if(reuse){
            int first=std::max(0,(frame.offset-3)/stride);
            const int end=(frame.offset+frame.height)/stride+1;
            for(int i=first;i<end;i++){
                if(i>=int(next.pages.size())&&i>=int(book.pages.size()))break;
                if(i>=int(next.pages.size())||i>=int(book.pages.size())||next.pages[i]!=book.pages[i]){reuse=false;break;}
            }
        }
        // Bounded redraw cache is local to this Book, not a store of old drafts.
        painter.clearPlans();
        book=std::move(next);
        arrange(hwnd,ui,-1,reuse);
    }
    void arrange(HWND hwnd,const Theme& ui,int anchor=-1,bool reuse=false){
        if(!reuse)frame.offset=-1;
        auto r=client(hwnd);
        if(!r.right||!r.bottom||book.pages.empty())return;
        const int prev=h+gap,oldTop=scroll.offset,oldLeft=horizontal.offset;
        const double oldScale=scale;
        gap=ui.px(22);
        // A scrollbar appearing on one axis can change the other client dimension.
        // Keep a stable vertical gutter if an exact fit would toggle it on every pass.
        for(int pass=0;pass<4;++pass){
            const double available=std::max(1,int(r.right)-2*gap);
            scale=fit?std::min(available/book.width,ui.dpi/1440.*1.4):ui.dpi/1440.*zoom/100.;
            w=integer(scale*book.width);h=integer(scale*book.height);
            const int position=anchor>=0?anchor:integer(oldTop*double(h+gap)/prev);
            horizontal.adjust(hwnd,fit?0:w+2*gap,r.right,integer(oldLeft*scale/oldScale),SB_HORZ);
            scroll.adjust(hwnd,gap+int(book.pages.size())*(h+gap),r.bottom,position,SB_VERT,fit&&pass>=2);
            const RECT after=client(hwnd);
            if(after.right==r.right&&after.bottom==r.bottom)break;
            r=after;
        }
        if(scale!=oldScale||horizontal.offset!=oldLeft)frame.offset=-1;
        InvalidateRect(hwnd,nullptr,FALSE);
    }
    void pan(HWND hwnd,int pos){
        if(horizontal.offset==std::clamp(pos,0,horizontal.limit()))return;
        horizontal.adjust(hwnd,horizontal.extent,horizontal.height,pos,SB_HORZ);
        frame.offset=-1;InvalidateRect(hwnd,nullptr,FALSE);
    }
    void render(HDC dc,const RECT& r){
        fillRect(dc,r,Theme::sky);
        const int x=horizontal.limit()?gap-horizontal.offset:(r.right-w)/2;
        for(int i=std::max(0,(scroll.offset+int(r.top)-3)/(h+gap));i<int(book.pages.size());i++){
            int y=gap+i*(h+gap)-scroll.offset;
            if(y>=r.bottom)break;
            if(y+h+3<=r.top)continue;
            fillRect(dc,{x+1,y+2,x+w+2,y+h+3},RGB(197,204,213));
            fillRect(dc,{x,y,x+w,y+h},RGB(255,255,255));
            int saved=SaveDC(dc);
            if(!saved)throw std::runtime_error("预览资源不足，请缩小窗口。");
            IntersectClipRect(dc,x,y,x+w,y+h);
            try{painter.draw(dc,book.pages[i],x,y,scale,book.noticeImages);}
            catch(...){RestoreDC(dc,saved);throw;}
            RestoreDC(dc,saved);
        }
    }
    void paint(HWND hwnd,HDC target){
        const RECT r=client(hwnd);
        if(!r.right||!r.bottom)return;
        if(!frame.size(target,r.right,r.bottom)){render(target,r);return;}
        const int dy=scroll.offset-frame.offset;
        auto dc=frame.dc;
        RECT strip=r;
        if(frame.offset!=scroll.offset){
            if(frame.offset>=0&&std::abs(dy)<r.bottom){
                const int overlap=r.bottom-std::abs(dy);
                if(BitBlt(dc,0,std::max(0,-dy),r.right,overlap,dc,0,std::max(0,dy),SRCCOPY)){
                    if(dy>0)strip.top=overlap;
                    else strip.bottom=-dy;
                }
            }
            frame.offset=-1;
            const int saved=SaveDC(dc);
            if(!saved){frame.release();render(target,r);return;}
            IntersectClipRect(dc,0,strip.top,r.right,strip.bottom);
            try{render(dc,strip);}
            catch(...){RestoreDC(dc,saved);frame.release();throw;}
            RestoreDC(dc,saved);frame.offset=scroll.offset;
        }
        if(!BitBlt(target,0,0,r.right,r.bottom,dc,0,0,SRCCOPY)){
            frame.release();render(target,r);
        }
    }
};
