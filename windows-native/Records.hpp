#pragma once
#include "Controls.hpp"
#include <set>
#include <cwctype>

// Read-only index of completed Windows exports. A saved file is not a dispatch.
namespace records {
inline bool folder(const Path& dir){
    const DWORD attr=GetFileAttributesW(dir.c_str());
    return attr!=INVALID_FILE_ATTRIBUTES&&(attr&FILE_ATTRIBUTE_DIRECTORY)&&!(attr&FILE_ATTRIBUTE_REPARSE_POINT);
}
inline Text fold(const Text& value){
    Text key;
    for(auto c:value){
        if(iswspace(c))continue;
        if(c>=0xff01&&c<=0xff5e)c-=0xfee0;
        if(c>=L'A'&&c<=L'Z')c+=L'a'-L'A';
        key+=c;
    }
    for(size_t p=0;(p=key.find(L"紫樾府",p))!=Text::npos;p+=4)key.replace(p,3,L"紫境雅苑");
    return key;
}
inline bool validDate(const Text& date){
    if(date.empty())return true;
    if(date.size()!=10||date[4]!=L'-'||date[7]!=L'-')return false;
    for(size_t i=0;i<10;++i)
        if(i!=4&&i!=7&&(date[i]<L'0'||date[i]>L'9'))return false;
    SYSTEMTIME day{};
    day.wYear=WORD(number(date.substr(0,4)));day.wMonth=WORD(number(date.substr(5,2)));day.wDay=WORD(number(date.substr(8)));
    FILETIME time{};
    return SystemTimeToFileTime(&day,&time)!=FALSE;
}
struct Record {
    Path dir;
    storage::State manifest;
    Text time,format,kind,title,serial,project,room,projectKey,keywords;
    DWORD bytes;
    bool intact(const Path& base)const{
        if(dir.parent_path()!=base||!folder(base.parent_path())||!folder(base)||!folder(dir)||
           !manifest.same(storage::State(dir/L"登记.json")))return false;
        const storage::State draft(dir/L"文稿.json"),output(dir/(format==L"pdf"?L"输出.pdf":L"输出.docx"));
        return draft.exists&&!draft.top&&draft.length&&draft.length<=16*1024*1024&&
               output.exists&&!output.top&&output.length==bytes;
    }
    bool matches(const Text& q,const Text& p,const Text& type,const Text& from,const Text& to)const{
        return (type.empty()||kind==type)&&(from.empty()||time.compare(0,10,from)>=0)&&
            (to.empty()||time.compare(0,10,to)<=0)&&projectKey.find(p)!=Text::npos&&keywords.find(q)!=Text::npos;
    }
};
struct Index {
    std::vector<Record> rows;
    size_t skipped=0;
    void add(Engine& reader,const Path& base,const Path& dir){
        const Text key=dir.filename().wstring();
        if(key.size()!=56||!folder(dir))throw std::runtime_error("目录异常");
        const auto file=dir/L"登记.json";
        const storage::State before(file);
        if(!before.exists||before.top||!before.length||before.length>65536)throw std::runtime_error("登记文件异常");
        const auto body=storage::read(file,65536);
        wide(body); // Validate UTF-8 before passing bytes to QuickJS.
        reader.call("recordSummary",body);
        const auto& f=reader.commands.at(0);
        if(f.size()!=9||f[0]!=L"record"||f[1]!=key)throw std::runtime_error("登记与目录不符");
        Text stamp=key.substr(0,19);stamp[13]=stamp[16]=L':';
        Record row{dir,before,stamp,f[2],f[4],f[5],f[6],f[7],f[8],fold(f[7]),
            fold(f[5])+L"\n"+fold(f[6])+L"\n"+fold(f[8])+L"\n"+fold(f[7])+L"\n"+fold(f[4]),DWORD(number(f[3]))};
        if(!row.intact(base))throw std::runtime_error("成品或草稿缺失");
        rows.push_back(std::move(row));
    }
    void read(const Path& base,Engine& reader,const std::atomic_bool& stop){
        if(!folder(base.parent_path())||!folder(base))throw std::runtime_error("存档目录不可用");
        // Enumerate direct children only. No traversal into Staging, links,
        // arbitrary paths from JSON, or payload contents.
        for(const auto& item:std::filesystem::directory_iterator(base)){
            if(stop)return;
            try{add(reader,base,item.path());}
            catch(const std::bad_alloc&){throw;}
            catch(const std::exception&){++skipped;}
        }
        std::sort(rows.begin(),rows.end(),[](const Record& a,const Record& b){return a.dir>b.dir;});
    }
};

class Panel {
    enum {QUERY=601,PROJECT,KIND,FROM,TO,CLEAR,REFRESH,LIST,DETAIL,INFO,PREV,NEXT,LOCATE};
    static constexpr size_t pageSize=50;
    Path base;
    HWND window=nullptr;
    Index index;
    std::thread worker;
    std::atomic_bool stop=false,ready=false;
    bool failed=false,drawing=false;
    size_t offset=0;
    std::vector<size_t> matches;
    HWND el(int id)const{return GetDlgItem(window,id);}
    void label(int id,const Text& text){SetWindowTextW(el(id),text.c_str());}
    void enable(int id,bool on){EnableWindow(el(id),on);}
    const Record* selected()const{
        const int i=ListView_GetNextItem(el(LIST),-1,LVNI_SELECTED);
        if(i<0||offset+size_t(i)>=matches.size())return nullptr;
        return &index.rows.at(matches.at(offset+i));
    }
    void detail(){
        if(drawing||worker.joinable())return;
        const auto* r=selected();
        enable(LOCATE,r!=nullptr);
        if(!r){label(DETAIL,L"");return;}
        label(DETAIL,r->title+L"\r\n"+r->time+L"    "+r->kind+L"    "+(r->format==L"pdf"?L"PDF":L"Word")+
              L"    "+(r->serial.empty()?L"无文号":r->serial)+L"    "+(r->project.empty()?L"项目待核":r->project)+
              L"    "+r->room+L"\r\n"+r->dir.wstring());
    }
    void draw(const Text& error={}){
        const size_t end=std::min(matches.size(),offset+pageSize);
        HWND list=el(LIST);
        drawing=true;
        ListView_DeleteAllItems(list);
        for(size_t i=offset;i<end;++i){
            const auto& r=index.rows.at(matches[i]);
            LVITEMW item{};item.mask=LVIF_TEXT;item.iItem=int(i-offset);
            item.pszText=const_cast<wchar_t*>(r.time.c_str());
            if(ListView_InsertItem(list,&item)!=item.iItem)throw std::runtime_error("无法显示列表");
            int col=1;
            for(const auto* text:{r.kind.c_str(),r.title.c_str(),r.serial.c_str(),r.project.c_str(),r.format==L"pdf"?L"PDF":L"Word"}){
                ListView_SetItemText(list,item.iItem,col,const_cast<wchar_t*>(text));++col;
            }
        }
        if(end>offset)ListView_SetItemState(list,0,LVIS_SELECTED|LVIS_FOCUSED,LVIS_SELECTED|LVIS_FOCUSED);
        drawing=false;detail();
        enable(PREV,offset>0);enable(NEXT,end<matches.size());
        Text line=error;
        if(line.empty()){
            if(matches.empty())line=index.rows.empty()?L"暂无可查询的成品":L"没有符合条件的成品";
            else line=std::to_wstring(offset+1)+L"–"+std::to_wstring(end)+L" / "+std::to_wstring(matches.size())+L" 份";
            if(index.skipped)line+=L"　已跳过 "+std::to_wstring(index.skipped)+L" 项异常或不完整记录";
        }
        label(INFO,line);
    }
    void filter(){
        if(drawing||worker.joinable()||failed)return;
        matches.clear();offset=0;
        const auto q=fold(contents(el(QUERY))),p=fold(contents(el(PROJECT)));
        const auto kind=SendMessageW(el(KIND),CB_GETCURSEL,0,0)>0?contents(el(KIND)):Text{};
        const auto from=contents(el(FROM)),to=contents(el(TO));
        if(!validDate(from)||!validDate(to)){draw(L"归档日期请填写有效的 YYYY-MM-DD。");return;}
        if(!from.empty()&&!to.empty()&&from>to){draw(L"归档起日不能晚于止日。");return;}
        for(size_t i=0;i<index.rows.size();++i)
            if(index.rows[i].matches(q,p,kind,from,to))matches.push_back(i);
        draw();
    }
    void load(){
        if(worker.joinable())return;
        drawing=true;offset=0;matches.clear();ListView_DeleteAllItems(el(LIST));drawing=false;
        label(DETAIL,L"");label(INFO,L"正在读取本机成品登记…");
        for(int id:{REFRESH,PREV,NEXT,LOCATE})enable(id,false);
        ready=false;failed=false;
        if(!SetTimer(window,1,100,nullptr))throw std::runtime_error("无法启动读取");
        worker=std::thread([this]{
            try{index={};Engine reader;index.read(base,reader,stop);}
            catch(...){failed=true;}
            ready=true;
        });
    }
    void finish(){
        KillTimer(window,1);worker.join();enable(REFRESH,true);
        if(failed){label(INFO,L"读取失败，请检查本机 Records 目录和权限后刷新。");return;}
        const Text previous=contents(el(KIND));
        std::set<Text> kinds;
        for(const auto& r:index.rows)kinds.insert(r.kind);
        HWND combo=el(KIND);
        SendMessageW(combo,CB_RESETCONTENT,0,0);
        SendMessageW(combo,CB_ADDSTRING,0,(LPARAM)L"全部文种");
        int chosen=0;
        for(const auto& kind:kinds){
            auto i=SendMessageW(combo,CB_ADDSTRING,0,(LPARAM)kind.c_str());
            if(kind==previous)chosen=int(i);
        }
        SendMessageW(combo,CB_SETCURSEL,chosen,0);
        filter();
    }
    void init(){
        HWND list=el(LIST);
        ListView_SetExtendedListViewStyle(list,LVS_EX_FULLROWSELECT|LVS_EX_GRIDLINES|LVS_EX_DOUBLEBUFFER);
        const int width=std::max(400,int(client(list).right)-GetSystemMetrics(SM_CXVSCROLL)-4);
        const int sizes[]={22,15,28,15,13,7};
        int i=0;
        for(const auto* name:{L"归档时间",L"文种",L"标题",L"文号",L"项目",L"格式"}){
            LVCOLUMNW col{};col.mask=LVCF_WIDTH|LVCF_TEXT;col.cx=width*sizes[i]/100;col.pszText=const_cast<wchar_t*>(name);
            if(ListView_InsertColumn(list,i,&col)<0)throw std::runtime_error("无法初始化列表");
            ++i;
        }
        for(int id:{FROM,TO})SendMessageW(el(id),EM_SETCUEBANNER,TRUE,(LPARAM)L"YYYY-MM-DD");
        for(int id:{QUERY,PROJECT,FROM,TO})SendMessageW(el(id),EM_SETLIMITTEXT,300,0);
        load();
    }
    void action(int id,int code){
        if(id==IDCANCEL){stop=true;EndDialog(window,IDCANCEL);return;}
        if(id==CLEAR){
            drawing=true;
            for(int field:{QUERY,PROJECT,FROM,TO})label(field,L"");
            SendMessageW(el(KIND),CB_SETCURSEL,0,0);drawing=false;
            SetFocus(el(QUERY));filter();return;
        }
        if(id==REFRESH){load();return;}
        if(worker.joinable())return;
        if(id==IDOK||((id==PROJECT||id==QUERY||id==FROM||id==TO)&&code==EN_CHANGE)||
           (id==KIND&&code==CBN_SELCHANGE)){filter();return;}
        if(id==PREV&&offset>=pageSize){offset-=pageSize;draw();SetFocus(el(LIST));return;}
        if(id==NEXT&&offset+pageSize<matches.size()){offset+=pageSize;draw();SetFocus(el(LIST));return;}
        if(id==LOCATE){
            const auto* row=selected();
            if(!row)return;
            const Path dir=row->dir;
            if(!row->intact(base)){label(INFO,L"归档位置或文件已变化，请刷新后再定位。");return;}
            if((INT_PTR)ShellExecuteW(window,L"open",dir.c_str(),nullptr,nullptr,SW_SHOW)<33)
                label(INFO,L"无法打开目录，请核对路径与访问权限。");
        }
    }
    static INT_PTR CALLBACK dialog(HWND h,UINT msg,WPARAM a,LPARAM b){
        auto self=reinterpret_cast<Panel*>(GetWindowLongPtrW(h,DWLP_USER));
        try{
            if(msg==WM_INITDIALOG){
                self=reinterpret_cast<Panel*>(b);self->window=h;
                SetWindowLongPtrW(h,DWLP_USER,b);
                self->init();SetFocus(self->el(QUERY));return FALSE;
            }
            if(!self)return FALSE;
            if(msg==WM_CLOSE){self->action(IDCANCEL,0);return TRUE;}
            if(msg==WM_TIMER&&a==1){
                if(self->ready&&self->worker.joinable())self->finish();
                return TRUE;
            }
            if(msg==WM_COMMAND){self->action(LOWORD(a),HIWORD(a));return TRUE;}
            if(msg==WM_NOTIFY&&a==LIST&&reinterpret_cast<const NMHDR*>(b)->code==LVN_ITEMCHANGED){
                self->detail();return TRUE;
            }
        }catch(...){
            if(self){
                self->drawing=false;
                self->label(INFO,L"无法读取或显示此记录，请检查目录和权限后刷新。");
                self->enable(LOCATE,false);self->enable(REFRESH,!self->worker.joinable());
            }
            return TRUE;
        }
        return FALSE;
    }
public:
    explicit Panel(const Path& root):base(root/L"Records"){}
    ~Panel(){
        stop=true;
        if(worker.joinable()){
            CancelSynchronousIo(worker.native_handle());
            worker.join();
        }
    }
    void open(HWND owner){
        if(DialogBoxParamW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(203),owner,dialog,(LPARAM)this)==-1)
            throw std::runtime_error("无法打开发文台账。");
    }
    // Hosted native self-check: exercise the real resource without launching Explorer.
    void inspect(HWND owner){
        auto h=CreateDialogParamW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(203),owner,dialog,(LPARAM)this);
        if(!h)throw std::runtime_error("Missing ledger dialog");
        struct Close{HWND h;~Close(){DestroyWindow(h);}} close{h};
        if(!worker.joinable())throw std::runtime_error("Ledger reader did not start");
        finish();
        if(failed||ListView_GetItemCount(el(LIST))!=2||!selected()||!IsWindowEnabled(el(LOCATE)))
            throw std::runtime_error("Ledger did not list both exports");
        label(QUERY,L"不会匹配的合成标题");
        if(!matches.empty()||IsWindowEnabled(el(LOCATE)))throw std::runtime_error("Stale ledger selection");
        action(CLEAR,0);load();finish();
        if(matches.size()!=2||contents(el(DETAIL)).find(L"Records")==Text::npos)
            throw std::runtime_error("Missing export after ledger refresh");
    }
};
}
