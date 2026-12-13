#pragma once
#include "Controls.hpp"

// The manual uses a private modal dialog. No browser or data files on disk.
class Handbook {
    enum {TOPICS=401,QUERY,ARTICLE};
    struct Chapter {Text title,body,key;};
    std::vector<Chapter> chapters;
    HWND h=nullptr;
    static Text fold(Text s){
        for(auto& c:s)if(c>=L'A'&&c<=L'Z')c+=L'a'-L'A';
        return s;
    }
    LRESULT list(UINT message,WPARAM w=0,LPARAM l=0) const {
        return SendDlgItemMessageW(h,TOPICS,message,w,l);
    }
    void display()const{
        auto row=list(LB_GETCURSEL);
        auto id=row==LB_ERR?LB_ERR:list(LB_GETITEMDATA,row);
        const auto i=static_cast<size_t>(id);
        auto detail=i<chapters.size()?chapters[i].title+L"\r\n\r\n"+chapters[i].body:
          Text(L"没有找到相关内容，请尝试“编号”“标红”“存档”等关键词。");
        SetDlgItemTextW(h,ARTICLE,detail.c_str());
        SendDlgItemMessageW(h,ARTICLE,EM_SETSEL,0,0);
    }
    void search()const{
        std::wistringstream input(fold(contents(GetDlgItem(h,QUERY))));
        std::vector<Text> words;
        for(Text word;input>>word;)words.push_back(word);
        list(LB_RESETCONTENT);
        for(size_t i=0;i<chapters.size();++i){
            const auto& c=chapters[i];
            if(!std::all_of(words.begin(),words.end(),[&](const Text& s){return c.key.find(s)!=Text::npos;}))continue;
            auto n=list(LB_ADDSTRING,0,reinterpret_cast<LPARAM>(c.title.c_str()));
            if(n>=0)list(LB_SETITEMDATA,n,LPARAM(i));
        }
        list(LB_SETCURSEL,0);display();
    }
    static INT_PTR CALLBACK dialog(HWND w,UINT msg,WPARAM a,LPARAM b){
        auto self=reinterpret_cast<Handbook*>(GetWindowLongPtrW(w,DWLP_USER));
        try{
            if(msg==WM_INITDIALOG){
                self=reinterpret_cast<Handbook*>(b);self->h=w;
                SetWindowLongPtrW(w,DWLP_USER,b);
                SetWindowTextW(w,L"项目文书助手   v" LA_VERSION L"   ·   使用手册");
                SendDlgItemMessageW(w,QUERY,EM_SETLIMITTEXT,80,0);
                self->search();return TRUE;
            }
            if(!self)return FALSE;
            if(msg==WM_CLOSE||(msg==WM_COMMAND&&LOWORD(a)==IDCANCEL)){EndDialog(w,IDCANCEL);return TRUE;}
            if(msg==WM_COMMAND){
                if(LOWORD(a)==QUERY&&HIWORD(a)==EN_CHANGE){self->search();return TRUE;}
                if(LOWORD(a)==TOPICS&&HIWORD(a)==LBN_SELCHANGE){self->display();return TRUE;}
                if(LOWORD(a)==IDOK){SetFocus(GetDlgItem(w,TOPICS));return TRUE;}
            }
        }catch(...){EndDialog(w,-1);return TRUE;}
        return FALSE;
    }
public:
    void open(HWND owner){
        const Resource file(113);
        std::wistringstream in(wide({reinterpret_cast<const char*>(file.data),file.size}));
        for(Text topic;std::getline(in,topic,L'\f');){
            auto i=topic.find(L'\n');
            if(i!=Text::npos)chapters.push_back({topic.substr(0,i),topic.substr(i+1),fold(topic)});
        }
        if(chapters.empty()||DialogBoxParamW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(201),owner,
           dialog,reinterpret_cast<LPARAM>(this))==-1)throw std::runtime_error("无法打开使用手册。");
    }
};
