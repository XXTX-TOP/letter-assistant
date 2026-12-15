#pragma once
#include "HelpIllustrations.hpp"

// The article text is compiled for this platform. Neither the figures nor the
// searchable text require a browser, network access or files on disk.
class Handbook {
    enum {TOPICS=401,QUERY,ARTICLE,AUTHOR_LABEL,FIGURE,GO_PREVIEW,GO_FONTS,GO_LOG};
    struct Chapter {Text title,body,key;HelpFigure figure;};
    std::vector<Chapter> chapters;
    HWND h=nullptr;
    const Theme& ui;
    OriginalFonts fonts;
    HelpFigure initial=HelpFigure::Templates,current=HelpFigure::Empty;
    static Text fold(Text s){
        for(auto& c:s)if(c>=L'A'&&c<=L'Z')c+=L'a'-L'A';
        return s;
    }
    void append(const Text& title,const Text& body,HelpFigure figure){
        chapters.push_back({title,body,fold(title+L"\n"+body),figure});
    }
    void load(){
        const Resource file(113);
        std::wistringstream in(wide({reinterpret_cast<const char*>(file.data),file.size}));
        for(Text topic;std::getline(in,topic,L'\f');){
            auto i=topic.find(L'\n');
            if(i==Text::npos)continue;
            auto title=topic.substr(0,i),body=topic.substr(i+1);
            auto figure=HelpFigure::Fill;
            if(title==L"更新日志")figure=HelpFigure::Changes;
            else if(title==L"Word 文件大小和字体"){
                figure=HelpFigure::Fonts;
                body=fonts.summary()+L"。\r\n\r\n";
                if(LA_OFL_TEST)body+=L"开发测试版在进程中加载已核验的开源字体，可选嵌入 Word。";
                else body+=L"预览使用系统字体。安装包、导出的 Word 和 PDF 均不带字库。"
                    L"Word 保留字体名称，在收件人的电脑上可能重新分页。PDF 保留文字和页面位置，需用支持中文的阅读器查看。"
                    L"如遇缺字，请先保存草稿，导出 Word，在有权使用相应字体的电脑上核对后再转 PDF。";
                body+=L"\r\n\r\n核对原稿时请检查宋体（SimSun）和仿宋_GB2312。普通仿宋与仿宋_GB2312 不同。"
                    L"更换本机字体后请重启软件，选择“帮助 → 字体说明”复查。打印前核对字形及分页。";
            }else if(title.starts_with(L"同网协作"))figure=HelpFigure::Share;
            else if(title.starts_with(L"导出"))figure=HelpFigure::Export;
            else if(title.starts_with(L"标红"))figure=HelpFigure::Format;
            else if(title==L"从模板开始"||title.starts_with(L"我的模板"))figure=HelpFigure::Templates;
            append(title,body,figure);
            if(title==L"从模板开始"){
                append(L"预览与核对",L"左侧填写后，在右侧检查标题、行距和分页。按 F6 隐藏填写区，再按一次恢复。"
                        L"按 Ctrl+0 可按窗口宽度显示页面。\r\n\r\n"
                        L"点工具栏的“检查”，按提示补齐填写项。翻到末页，核对结语、署名和日期是否分开，确认没有孤立落款或多余空白页。\r\n\r\n"
                        L"导出后，用收件人使用的 Word 或 WPS 打开成品，再核对分页、表格和签名。PDF 也请逐页检查。",
                        HelpFigure::Preview);
            }
        }
        if(chapters.empty())throw std::runtime_error("找不到本机使用手册。");
    }
    LRESULT list(UINT message,WPARAM w=0,LPARAM l=0) const {
        return SendDlgItemMessageW(h,TOPICS,message,w,l);
    }
    void display(){
        auto row=list(LB_GETCURSEL);
        auto id=row==LB_ERR?LB_ERR:list(LB_GETITEMDATA,row);
        const auto i=static_cast<size_t>(id);
        current=i<chapters.size()?chapters[i].figure:HelpFigure::Empty;
        auto detail=i<chapters.size()?chapters[i].title+L"\r\n\r\n"+chapters[i].body:
          Text(L"没有找到相关内容，请尝试“编号”“标红”“存档”等关键词。");
        SetDlgItemTextW(h,ARTICLE,detail.c_str());
        SendDlgItemMessageW(h,ARTICLE,EM_SETSEL,0,0);
        SendDlgItemMessageW(h,ARTICLE,EM_SCROLLCARET,0,0);
        InvalidateRect(GetDlgItem(h,FIGURE),nullptr,TRUE);
    }
    void search(HelpFigure target=HelpFigure::Empty){
        std::wistringstream input(fold(contents(GetDlgItem(h,QUERY))));
        std::vector<Text> words;
        for(Text word;input>>word;)words.push_back(word);
        list(LB_RESETCONTENT);
        LRESULT chosen=LB_ERR;
        for(size_t i=0;i<chapters.size();++i){
            const auto& c=chapters[i];
            if(!std::all_of(words.begin(),words.end(),[&](const Text& s){return c.key.find(s)!=Text::npos;}))continue;
            auto n=list(LB_ADDSTRING,0,reinterpret_cast<LPARAM>(c.title.c_str()));
            if(n<0)continue;
            list(LB_SETITEMDATA,n,LPARAM(i));
            if(chosen==LB_ERR&&c.figure==target)chosen=n;
        }
        list(LB_SETCURSEL,chosen==LB_ERR?0:chosen);display();
    }
    void jump(HelpFigure target){
        if(GetWindowTextLengthW(GetDlgItem(h,QUERY)))SetDlgItemTextW(h,QUERY,L"");
        search(target);
    }
    static INT_PTR CALLBACK dialog(HWND w,UINT msg,WPARAM a,LPARAM b){
        auto self=reinterpret_cast<Handbook*>(GetWindowLongPtrW(w,DWLP_USER));
        try{
            if(msg==WM_INITDIALOG){
                self=reinterpret_cast<Handbook*>(b);self->h=w;
                SetWindowLongPtrW(w,DWLP_USER,b);
                SetWindowTextW(w,L"项目文书助手   v" LA_VERSION L"   ·   使用手册");
                SendDlgItemMessageW(w,QUERY,EM_SETLIMITTEXT,80,0);
                self->jump(self->initial);return TRUE;
            }
            if(!self)return FALSE;
            if(msg==WM_DRAWITEM&&a==FIGURE){
                drawHelpFigure(*reinterpret_cast<DRAWITEMSTRUCT*>(b),self->ui,self->current,self->fonts);
                return TRUE;
            }
            if(msg==WM_CLOSE||(msg==WM_COMMAND&&LOWORD(a)==IDCANCEL)){EndDialog(w,IDCANCEL);return TRUE;}
            if(msg==WM_COMMAND){
                switch(LOWORD(a)){
                case QUERY:if(HIWORD(a)==EN_CHANGE)self->search();return TRUE;
                case TOPICS:if(HIWORD(a)==LBN_SELCHANGE)self->display();return TRUE;
                case GO_PREVIEW:self->jump(HelpFigure::Preview);return TRUE;
                case GO_LOG:self->jump(HelpFigure::Changes);return TRUE;
                case GO_FONTS:self->jump(HelpFigure::Fonts);return TRUE;
                case IDOK:SetFocus(GetDlgItem(w,TOPICS));return TRUE;
                }
            }
        }catch(...){EndDialog(w,-1);return TRUE;}
        return FALSE;
    }
public:
    explicit Handbook(const Theme& theme,OriginalFonts available=OriginalFonts::check()):ui(theme),fonts(available){load();}
    void open(HWND owner,HelpFigure target=HelpFigure::Templates){
        initial=target;
        if(DialogBoxParamW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(201),owner,
           dialog,reinterpret_cast<LPARAM>(this))==-1)throw std::runtime_error("无法打开使用手册。");
    }
    // Exercise the real resource and WM_DRAWITEM path in a hidden dialog.
    // The test passes a synthetic font pair. No local font inventory is saved.
    static constexpr int width=640,band=192,count=8;
    bool proof(HWND owner,HDC dc){
        auto w=CreateDialogParamW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(201),owner,
                                  dialog,reinterpret_cast<LPARAM>(this));
        if(!w)return false;
        bool ok=!IsWindowVisible(w)&&current==HelpFigure::Templates&&GetDlgItem(w,FIGURE);
        SetDlgItemTextW(w,QUERY,L"本机 SimSun GB2312");
        ok=ok&&current==HelpFigure::Fonts;
        SendMessageW(w,WM_COMMAND,GO_LOG,0);
        ok=ok&&current==HelpFigure::Changes&&contents(GetDlgItem(w,ARTICLE)).starts_with(L"更新日志\r\n");
        SendMessageW(w,WM_COMMAND,GO_PREVIEW,0);
        ok=ok&&current==HelpFigure::Preview;
        SendMessageW(w,WM_COMMAND,GO_FONTS,0);
        ok=ok&&current==HelpFigure::Fonts&&contents(GetDlgItem(w,ARTICLE)).find(fonts.summary())!=Text::npos;
        int i=0;
        for(auto figure:{HelpFigure::Templates,HelpFigure::Fill,HelpFigure::Format,HelpFigure::Preview,
                         HelpFigure::Export,HelpFigure::Fonts,HelpFigure::Share,HelpFigure::Changes}){
            jump(figure);
            DRAWITEMSTRUCT item{};
            item.CtlType=ODT_STATIC;item.CtlID=FIGURE;item.hwndItem=GetDlgItem(w,FIGURE);
            item.hDC=dc;item.rcItem={0,i*band,width,(i+1)*band};item.itemAction=ODA_DRAWENTIRE;
            PatBlt(dc,0,i*band,width,band,BLACKNESS);
            SendMessageW(w,WM_DRAWITEM,FIGURE,reinterpret_cast<LPARAM>(&item));
            const COLORREF bg=GetPixel(dc,3,i*band+3);
            if(current!=figure||!bg||bg==CLR_INVALID)ok=false;
            ++i;
        }
        DestroyWindow(w);
        return ok&&i==count;
    }
};
