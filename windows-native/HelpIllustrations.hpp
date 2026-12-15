#pragma once
#include "Controls.hpp"

// Query only the two exact GDI families. Do not accept a font mapper substitution
// (e.g. FangSong), enumerate unrelated faces, or read system font files.
struct OriginalFonts {
    bool song=false,fang=false;
    struct Family {
        const wchar_t *local,*english;
        bool found=false;
        bool matches(const wchar_t* name) const {
            return !_wcsicmp(name,local)||!_wcsicmp(name,english);
        }
        static int CALLBACK inspect(const LOGFONTW* face,const TEXTMETRICW*,DWORD,LPARAM data){
            auto& query=*reinterpret_cast<Family*>(data);
            query.found=query.matches(face->lfFaceName);
            return query.found?0:1;
        }
        bool available(HDC dc){
            for(auto name:{local,english}){
                LOGFONTW request{};
                request.lfCharSet=DEFAULT_CHARSET;
                wcscpy_s(request.lfFaceName,name);
                EnumFontFamiliesExW(dc,&request,inspect,reinterpret_cast<LPARAM>(this),0);
                if(found)return true;
            }
            return false;
        }
    };
    static Family songFamily(){return {L"宋体",L"SimSun"};}
    static Family fangFamily(){return {L"仿宋_GB2312",L"FangSong_GB2312"};}
    static OriginalFonts check(){
        DeviceContext dc;
        if(!dc.dc)return {};
        return {songFamily().available(dc.dc),fangFamily().available(dc.dc)};
    }
    Text summary() const {
        if(song&&fang)return L"本机已检测到宋体和仿宋_GB2312";
        Text missing=song?L"":L"宋体 SimSun";
        if(!fang)missing+=song?L"仿宋_GB2312":L"、仿宋_GB2312";
        return L"本机未检测到"+missing;
    }
};

enum class HelpFigure { Templates, Fill, Format, Preview, Export, Fonts, Changes, Share, Empty };

// Vector diagrams in a 500 x 150 design grid. All text is also described in
// the searchable, selectable article. The figures never sample the desktop.
inline void drawHelpFigure(const DRAWITEMSTRUCT& item,const Theme& ui,HelpFigure figure,OriginalFonts fonts){
    const auto dc=item.hDC;
    const auto r=item.rcItem;
    const int saved=SaveDC(dc);
    if(!saved)return;
    SelectObject(dc,GetStockObject(DC_PEN));
    SelectObject(dc,GetStockObject(DC_BRUSH));
    SetBkMode(dc,TRANSPARENT);
    constexpr COLORREF white=RGB(255,255,255),blue=Theme::blue,ink=Theme::ink,
        slate=RGB(118,140,166),border=RGB(185,202,222),pale=RGB(220,236,254),red=RGB(171,34,44);
    auto x=[&](int v){return r.left+MulDiv(v,r.right-r.left,500);};
    auto y=[&](int v){return r.top+MulDiv(v,r.bottom-r.top,150);};
    auto box=[&](int l,int t,int w,int h,COLORREF bg,COLORREF edge){
        SetDCBrushColor(dc,bg);SetDCPenColor(dc,edge);
        Rectangle(dc,x(l),y(t),x(l+w),y(t+h));
    };
    auto text=[&](int l,int t,int w,int h,const wchar_t* str,COLORREF color=Theme::ink,bool strong=false){
        RECT area{x(l),y(t),x(l+w),y(t+h)};
        SelectObject(dc,strong?ui.strong:ui.caption);SetTextColor(dc,color);
        DrawTextW(dc,str,-1,&area,DT_CENTER|DT_VCENTER|DT_SINGLELINE|DT_NOPREFIX|DT_END_ELLIPSIS);
    };
    auto arrow=[&](int l,int t,int w){
        box(l,t-1,w-7,3,blue,blue);
        POINT tip[]={{x(l+w-10),y(t-6)},{x(l+w),y(t)},{x(l+w-10),y(t+6)}};
        Polygon(dc,tip,3);
    };
    auto page=[&](int l){
        box(l+4,14,90,126,border,border);box(l,10,90,126,white,slate);
        box(l+20,25,50,5,ink,ink);
        for(int i=0;i<5;++i)box(l+10,43+i*9,i==4?44:70,2,slate,slate);
        box(l+31,95,51,28,pale,blue);
        box(l+36,102,40,3,blue,blue);box(l+45,112,31,3,blue,blue);
    };
    box(0,0,500,150,RGB(242,247,253),border);
    switch(figure){
    case HelpFigure::Templates:
        box(15,13,188,124,white,border);
        text(20,16,173,25,L"选择文种",ink,true);
        box(20,44,178,29,blue,blue);text(20,44,178,29,L"工作联系函",white,true);
        text(20,75,178,27,L"通知");text(20,103,178,27,L"户内整改日报");
        arrow(213,75,40);
        box(264,13,221,124,white,border);text(265,18,219,25,L"填写联系函",ink,true);
        text(265,49,61,28,L"函件主题");box(326,49,144,28,pale,blue);
        text(326,49,144,28,L"关于现场复查的函",blue);
        text(265,90,61,28,L"收文单位");box(326,90,144,28,white,border);
        text(326,90,144,28,L"示例项目管理中心");
        break;
    case HelpFigure::Fill:
        box(12,10,220,130,white,border);text(12,15,220,27,L"左侧填写",ink,true);
        box(26,45,192,35,pale,blue);text(26,45,192,35,L"点选填写项",blue,true);
        box(26,89,192,35,white,border);text(26,89,192,35,L"输入文字或数字");
        arrow(245,75,46);page(307);
        text(402,33,94,34,L"右侧预览",ink,true);text(402,77,94,34,L"逐项核对");
        break;
    case HelpFigure::Format:
        box(14,12,268,126,white,border);
        for(int i=0;i<3;++i){
            const bool active=i==2;
            box(24+86*i,24,75,30,active?blue:white,active?blue:border);
            text(24+86*i,24,75,30,i==0?L"加粗":i==1?L"下划线":L"标红",active?white:ink,true);
        }
        text(24,67,248,26,L"在正文输入框内选中文字");
        box(72,97,152,27,pale,blue);text(72,97,152,27,L"现场复查",blue,true);
        arrow(294,75,38);
        box(342,12,144,126,white,border);text(342,21,144,27,L"实时预览",ink,true);
        box(357,54,114,2,slate,slate);text(342,61,144,30,L"现场复查",red,true);
        box(357,100,114,2,slate,slate);box(357,111,75,2,slate,slate);
        break;
    case HelpFigure::Preview:
        box(17,23,86,40,white,slate);text(17,23,86,40,L"F6",blue,true);
        box(17,86,86,40,white,slate);text(17,86,86,40,L"Ctrl+0",blue,true);
        text(112,23,90,40,L"整页预览");text(112,86,90,40,L"适合宽度");
        page(215);arrow(315,111,32);
        text(351,37,141,27,L"核对末页",ink,true);
        text(351,71,141,27,L"结语与落款");
        text(351,98,141,27,L"署名与日期",blue,true);
        break;
    case HelpFigure::Export:
        page(16);arrow(118,75,36);
        box(165,20,155,46,white,blue);text(165,20,155,46,L"导出 Word",blue,true);
        box(165,84,155,46,white,red);text(165,84,155,46,L"导出 PDF",red,true);
        arrow(330,75,35);
        box(376,43,49,13,pale,blue);box(376,53,110,64,pale,blue);
        text(376,53,110,64,L"导出存档",blue,true);
        break;
    case HelpFigure::Fonts:
        for(int i=0;i<2;++i){
            const bool found=i?fonts.fang:fonts.song;
            const int top=19+62*i;
            box(12,top,242,48,white,border);
            text(16,top,129,48,i?L"仿宋_GB2312":L"宋体 SimSun",ink,true);
            text(146,top,104,48,found?L"本机可用":L"未检测到",found?RGB(12,101,63):red,true);
        }
        text(259,21,135,31,L"原生版排版");
        text(259,53,135,31,LA_OFL_TEST?L"开源测试字体":L"系统字体",blue,true);
        arrow(302,103,52);page(396);
        break;
    case HelpFigure::Changes:
        box(52,19,3,111,blue,blue);
        for(int i=0;i<3;++i){
            int top=11+45*i;
            SetDCBrushColor(dc,i?white:blue);SetDCPenColor(dc,blue);
            Ellipse(dc,x(45),y(top+10),x(62),y(top+27));
            box(83,top,397,36,i?white:pale,i?border:blue);
            text(83,top,397,36,i==0?L"当前版本  v" LA_VERSION:i==1?L"帮助菜单  ·  更新日志":L"按 F1 打开使用手册",i?ink:blue,!i);
        }
        break;
    case HelpFigure::Share:
        for(int i=0;i<2;++i){
            int left=16+312*i;
            box(left,22,156,88,white,slate);
            box(left+71,110,14,12,slate,slate);box(left+44,122,68,4,slate,slate);
            text(left,30,156,32,i?L"加入方":L"发起方",ink,true);
            text(left,64,156,32,i?L"查找同网邀请":L"共享当前文稿",blue,true);
        }
        text(174,30,152,32,L"双方确认");arrow(208,75,84);text(174,90,152,32,L"文字和表格");
        break;
    case HelpFigure::Empty:
        text(0,0,500,150,L"换个关键词再试试",ink,true);break;
    }
    RestoreDC(dc,saved);
}
