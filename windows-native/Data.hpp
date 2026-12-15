#pragma once
#include "Engine.hpp"
#include <shlobj.h>
#include <commdlg.h>
#include <shellapi.h>
#include <bcrypt.h>
#include <iterator>

namespace storage {
inline Path folder(){
    wchar_t buf[MAX_PATH+2]{};
    if(FAILED(SHGetFolderPathW(nullptr,CSIDL_LOCAL_APPDATA|CSIDL_FLAG_CREATE,nullptr,SHGFP_TYPE_CURRENT,buf)))
        throw std::runtime_error("无法读取本机应用数据目录。");
    return Path(buf)/L"XXTX-Letter-Native";
}
inline Text id(){
    GUID guid{};wchar_t text[48]{};
    if(CoCreateGuid(&guid)!=S_OK||StringFromGUID2(guid,text,48)!=39)throw std::runtime_error("无法生成本地记录号。");
    return Text(text+1,36);
}
inline Text stamp(){
    SYSTEMTIME t{};GetLocalTime(&t);
    wchar_t fmt[48]{};swprintf_s(fmt,L"%04d-%02d-%02d %02d-%02d-%02d",t.wYear,t.wMonth,t.wDay,t.wHour,t.wMinute,t.wSecond);
    return fmt;
}
inline Text safeName(const Text& title){
    Text clean;
    for(auto ch:title){
        if(ch>=32&&!wcschr(L"\\/:*?\"<>|",ch))clean+=ch;
        if(clean.size()>=70&&!IS_HIGH_SURROGATE(ch))break;
    }
    if(clean.empty())clean=L"文书";
    return clean;
}
// One implementation for in-memory exports and bounded streaming checks.
class Sha256 {
    BCRYPT_ALG_HANDLE alg=nullptr;
    BCRYPT_HASH_HANDLE hash=nullptr;
    static void fail(){throw std::runtime_error("无法校验文稿摘要。");}
public:
    Sha256(const Sha256&)=delete;
    Sha256& operator=(const Sha256&)=delete;
    Sha256(){
        if(BCryptOpenAlgorithmProvider(&alg,BCRYPT_SHA256_ALGORITHM,nullptr,0)!=0)fail();
        if(BCryptCreateHash(alg,&hash,nullptr,0,nullptr,0,0)!=0){
            BCryptCloseAlgorithmProvider(alg,0);fail();
        }
    }
    ~Sha256(){BCryptDestroyHash(hash);BCryptCloseAlgorithmProvider(alg,0);}
    void update(const void* data,size_t n){
        if(n>std::numeric_limits<ULONG>::max()||BCryptHashData(hash,(PUCHAR)data,ULONG(n),0)!=0)fail();
    }
    std::string finish(){
        uint8_t digest[32]{};
        if(BCryptFinishHash(hash,digest,32,0)!=0)fail();
        std::string result;const char* hex="0123456789abcdef";
        for(auto b:digest){result+=hex[b>>4];result+=hex[b&15];}
        return result;
    }
};
inline std::string sha256(const void* data,size_t n){
    Sha256 digest;digest.update(data,n);return digest.finish();
}
inline std::string read(const Path& file,size_t cap=16*1024*1024){
    std::ifstream input(file,std::ios::binary|std::ios::ate);
    if(!input)throw std::runtime_error("无法打开文件。");
    auto n=input.tellg();
    if(n<=0||size_t(n)>cap)throw std::runtime_error("文件为空或超出容量。");
    input.seekg(0);std::string body(size_t(n),0);
    input.read(body.data(),body.size());
    if(!input)throw std::runtime_error("文件读取不完整。");
    if(body.starts_with("\xef\xbb\xbf"))body.erase(0,3);
    return body;
}
struct State {
    bool exists=false;
    DWORD high=0,low=0,vol=0,length=0,top=0;
    FILETIME write{};
    explicit State(const Path& path){
        HANDLE f=CreateFileW(path.c_str(),FILE_READ_ATTRIBUTES,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,
                             nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
        if(f==INVALID_HANDLE_VALUE){
            if(GetLastError()==ERROR_FILE_NOT_FOUND||GetLastError()==ERROR_PATH_NOT_FOUND)return;
            throw std::runtime_error("无法检查目标文件。请检查权限或另存。");
        }
        BY_HANDLE_FILE_INFORMATION info{};BOOL ok=GetFileInformationByHandle(f,&info);CloseHandle(f);
        if(!ok||(info.dwFileAttributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT)))
            throw std::runtime_error("请选择普通文件。");
        exists=true;high=info.nFileIndexHigh;low=info.nFileIndexLow;vol=info.dwVolumeSerialNumber;
        length=info.nFileSizeLow;top=info.nFileSizeHigh;write=info.ftLastWriteTime;
    }
    bool same(const State& s)const{
        return exists==s.exists&&high==s.high&&low==s.low&&vol==s.vol&&length==s.length&&top==s.top&&
               CompareFileTime(&write,&s.write)==0;
    }
};
inline void atomic(const Path& file,const void* data,size_t size,const State& original){
    const auto tmp=file.parent_path()/(L".letter-"+id()+L".tmp");
    auto handle=CreateFileW(tmp.c_str(),GENERIC_WRITE,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr);
    if(handle==INVALID_HANDLE_VALUE)throw std::runtime_error("无法新建临时文件，请检查目录权限。");
    size_t total=0;
    while(total<size){
        DWORD wrote=0;
        if(!WriteFile(handle,(const uint8_t*)data+total,DWORD(std::min<size_t>(size-total,1024*1024)),&wrote,nullptr)||!wrote)break;
        total+=wrote;
    }
    const bool ok=total==size&&FlushFileBuffers(handle);
    CloseHandle(handle);
    try{
        if(!ok)throw std::runtime_error("写入未完成。请检查磁盘空间。");
        if(!original.same(State(file)))throw std::runtime_error("保存期间目标文件发生变化，请另存一份。");
        if(!MoveFileExW(tmp.c_str(),file.c_str(),MOVEFILE_WRITE_THROUGH|(original.exists?MOVEFILE_REPLACE_EXISTING:0)))
            throw std::runtime_error("无法保存。文件可能正在使用，请另存。");
    }catch(...){DeleteFileW(tmp.c_str());throw;}
}
inline void put(const Path& file,const std::string& body){
    atomic(file,body.data(),body.size(),State(file));
}
// Capture a document's identity at open, not when the autosave timer
// expires. Only the serial writer or a drained UI thread touches this slot.
class DraftTarget {
    Path primary,history,alternate;
    State expected;
    void write(const Path& file,const std::string& body,const State& before){
        atomic(file,body.data(),body.size(),before);
        expected=State(file);
    }
    void forkDraft(const std::string& body){
        const auto path=history/(L"并行副本 "+stamp()+L" "+primary.stem().wstring()+L" "+id()+L".json");
        const State empty(path);
        if(empty.exists)throw std::runtime_error("并行副本名称已被占用，请重试。");
        write(path,body,empty);
        alternate=path;
    }
public:
    DraftTarget(Path file,Path copies):primary(std::move(file)),history(std::move(copies)),expected(primary){}
    const Path& copy()const{return alternate;}
    void save(const std::string& body){
        // Never return to the original after divergence. Later keystrokes
        // update this window's one copy, preserving other windows' drafts.
        if(!alternate.empty()){
            if(expected.same(State(alternate)))write(alternate,body,expected);
            else forkDraft(body);
            return;
        }
        // Windows sharing provides an inter-process gate over compare and
        // publish. The small hidden file is reusable after an abnormal exit.
        Path gate=primary;gate+=L".lock";
        HANDLE h=CreateFileW(gate.c_str(),GENERIC_WRITE,0,nullptr,OPEN_ALWAYS,FILE_ATTRIBUTE_HIDDEN,nullptr);
        if(h==INVALID_HANDLE_VALUE){
            if(GetLastError()!=ERROR_SHARING_VIOLATION)
                throw std::runtime_error("无法保护本机草稿，请检查目录权限或另存。");
            forkDraft(body);return;
        }
        struct Release{HANDLE h;~Release(){CloseHandle(h);}} release{h};
        if(expected.same(State(primary)))write(primary,body,expected);
        else forkDraft(body);
    }
};
inline constexpr wchar_t templateSuffix[]=L".模板.json";
inline bool isTemplateFile(const Path& file){
    const Text name=file.filename().wstring();
    constexpr size_t len=std::size(templateSuffix)-1;
    return name.size()>=len&&_wcsicmp(name.c_str()+(name.size()-len),templateSuffix)==0;
}
inline Path templateFile(Path file){
    // The Windows dialog may append only .json when the suggested name is edited.
    if(_wcsicmp(file.extension().c_str(),L".json")==0)file.replace_extension();
    if(_wcsicmp(file.extension().c_str(),L".模板")==0)file.replace_extension();
    file+=templateSuffix;
    return file;
}
inline std::string templateOptions(const Path& path,bool organization){
    return "{\"name\":"+quote(path.stem().stem().wstring())+",\"organization\":"+(organization?"true}":"false}");
}
inline Path choose(HWND parent,bool save,const Text& preferred,const wchar_t* ext,const wchar_t* types,Path initial={},bool confirmOverwrite=true){
    std::vector<wchar_t> name(32768,0);
    if(preferred.size()<name.size())std::copy(preferred.begin(),preferred.end(),name.begin());
    OPENFILENAMEW ofn{};ofn.lStructSize=sizeof(ofn);ofn.hwndOwner=parent;
    ofn.lpstrFilter=types;ofn.lpstrFile=name.data();ofn.nMaxFile=DWORD(name.size());
    ofn.lpstrDefExt=ext;ofn.lpstrInitialDir=initial.empty()?nullptr:initial.c_str();
    ofn.Flags=OFN_PATHMUSTEXIST|OFN_EXPLORER|OFN_NOCHANGEDIR|OFN_HIDEREADONLY|
        (save?(confirmOverwrite?OFN_OVERWRITEPROMPT:0):OFN_FILEMUSTEXIST);
    if(save?GetSaveFileNameW(&ofn):GetOpenFileNameW(&ofn))return Path(name.data());
    if(CommDlgExtendedError())throw std::runtime_error("无法打开系统文件窗口。");
    return {};
}

// Only internal writers may replace autosaves or create an archive entry.
// Resolve the existing parent (including junctions) since the target itself
// need not exist. Compare entire path components, not a text prefix.
inline void checkUserPath(const Path& root,const Path& file){
    std::error_code error;
    const auto base=std::filesystem::canonical(root,error);
    if(error)throw std::runtime_error("无法核对本机存档目录。请检查访问权限。");
    const auto dir=std::filesystem::canonical(file.parent_path(),error);
    if(error)throw std::runtime_error("无法核对保存目录，请另选位置。");
    auto it=dir.begin();
    for(const auto& part:base){
        if(it==dir.end()||_wcsicmp(part.c_str(),(*it).c_str())!=0)return;
        ++it;
    }
    if(it==dir.end())return;
    for(const auto* reserved:{L"Drafts",L"History",L"Records",L"Staging"})
        if(_wcsicmp((*it).c_str(),reserved)==0)
            throw std::runtime_error("此目录用于自动保存、历史草稿或导出存档。请在其他位置另存副本。");
}

// Archive the exact output bytes and a restorable draft together. Publish
// the record only when the user's selected destination has been written.
inline Path commit(const Path& root,const Path& file,const State& state,const std::string& draft,
                   const std::string& metadata,const uint8_t* data,size_t n,bool pdf){
    checkUserPath(root,file);
    const Path records=root/L"Records",pending=root/L"Staging";
    std::filesystem::create_directories(records);std::filesystem::create_directories(pending);
    const auto key=stamp()+L" "+id();const Path stage=pending/key;
    if(!std::filesystem::create_directory(stage))throw std::runtime_error("无法暂存本次导出。");
    bool saved=false;
    try{
        const auto payload=stage/(pdf?L"输出.pdf":L"输出.docx");
        const auto hash=sha256(data,n);
        const auto draftHash=sha256(draft.data(),draft.size());
        atomic(payload,data,n,State(payload));
        put(stage/L"文稿.json",draft);
        // An interrupted export must not leave an importable "saved"
        // manifest in Staging before the selected file exists.
        put(stage/L"登记.tmp","{\"schema\":1,\"key\":"+quote(key)+",\"status\":\"saved\",\"format\":\""+
            (pdf?"pdf":"docx")+"\",\"sha256\":\""+hash+"\",\"draftHash\":\""+draftHash+
            "\",\"bytes\":"+std::to_string(n)+",\"meta\":"+metadata+"}");
        atomic(file,data,n,state);saved=true;
        if(!MoveFileExW((stage/L"登记.tmp").c_str(),(stage/L"登记.json").c_str(),MOVEFILE_WRITE_THROUGH)||
           !MoveFileExW(stage.c_str(),(records/key).c_str(),MOVEFILE_WRITE_THROUGH))
            throw std::runtime_error("文件已保存，归档登记未完成。请从“文件 → 查看暂存副本”打开 Staging，保留整个子目录并核对成品。");
        return records/key;
    }catch(...){
        if(!saved){
            std::error_code ignore;
            for(const auto* name:{L"登记.tmp",L"文稿.json",L"输出.pdf",L"输出.docx"})
                std::filesystem::remove(stage/name,ignore);
            std::filesystem::remove(stage,ignore);
        }
        throw;
    }
}
}
