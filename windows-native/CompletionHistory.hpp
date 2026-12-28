#pragma once
#include "Data.hpp"
#include <set>
#include <optional>

// Independent preference file: only fixed public word IDs, counts and
// explicit opt-in. No documents, times, keyboard events or model text.
class CompletionHistory {
    Path path,lockPath;
    std::set<Text> ids;
    std::map<Text,int> counts;
    std::string raw;
    std::optional<storage::State> observed;
    bool enabled=false,ready=false,malformed=false;
    struct Lock {
        HANDLE h=INVALID_HANDLE_VALUE;
        explicit Lock(const Path& file){
            h=CreateFileW(file.c_str(),GENERIC_READ|GENERIC_WRITE,0,nullptr,OPEN_ALWAYS,
                          FILE_ATTRIBUTE_NORMAL|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
            if(h==INVALID_HANDLE_VALUE)throw std::runtime_error("Preference lock unavailable");
            BY_HANDLE_FILE_INFORMATION i{};
            if(!GetFileInformationByHandle(h,&i)||(i.dwFileAttributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT))||i.nNumberOfLinks!=1){
                CloseHandle(h);h=INVALID_HANDLE_VALUE;throw std::runtime_error("Preference lock invalid");
            }
        }
        ~Lock(){if(h!=INVALID_HANDLE_VALUE)CloseHandle(h);}
        Lock(const Lock&)=delete;Lock& operator=(const Lock&)=delete;
    };
    static bool validID(const Text& id){
        return id.size()==9&&id[0]==L'w'&&std::all_of(id.begin()+1,id.end(),[](wchar_t c){
            return (c>=L'0'&&c<=L'9')||(c>=L'a'&&c<=L'f');
        });
    }
    void fail(){ready=false;enabled=false;counts.clear();}
    bool parse(){
        counts.clear();enabled=false;
        if(raw.empty())return true; // No file, or invalid empty file handled by read.
        if(!raw.starts_with("v1\n0\n")&&!raw.starts_with("v1\n1\n"))return false;
        enabled=raw[3]=='1';
        size_t pos=5;
        while(pos<raw.size()){
            auto e=raw.find('\n',pos);
            if(e==std::string::npos||e-pos<11||e-pos>12||raw[pos+9]!='=')return false;
            Text id=wide(std::string_view(raw).substr(pos,9));
            auto digits=std::string_view(raw).substr(pos+10,e-pos-10);
            if(!ids.contains(id)||counts.contains(id)||digits.empty()||digits[0]<'1'||digits[0]>'9')return false;
            int n=0;auto cv=std::from_chars(digits.data(),digits.data()+digits.size(),n);
            if(cv.ec!=std::errc()||cv.ptr!=digits.data()+digits.size()||n<1||n>31||counts.size()>=ids.size())return false;
            counts[id]=n;pos=e+1;
        }
        return true;
    }
    std::string encode()const{
        std::string next=enabled?"v1\n1\n":"v1\n0\n";
        for(const auto& [id,n]:counts)next+=utf8(id)+"="+std::to_string(n)+"\n";
        return next;
    }
    std::string read(const storage::State& state)const{
        if(!state.exists)return {};
        if(state.top||state.length>24000)throw std::runtime_error("Preference limit");
        // Open exactly the checked regular file, without following a
        // reparse target or accepting hard-linked user documents.
        HANDLE f=CreateFileW(path.c_str(),GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_DELETE,
            nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
        if(f==INVALID_HANDLE_VALUE)throw std::runtime_error("Preference read");
        struct Close { HANDLE h;~Close(){CloseHandle(h);} } close{f};
        BY_HANDLE_FILE_INFORMATION info{};
        if(!GetFileInformationByHandle(f,&info)||(info.dwFileAttributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT))||
           info.nNumberOfLinks!=1||info.nFileIndexHigh!=state.high||info.nFileIndexLow!=state.low||
           info.dwVolumeSerialNumber!=state.vol||info.nFileSizeHigh!=state.top||info.nFileSizeLow!=state.length||
           CompareFileTime(&state.write,&info.ftLastWriteTime)!=0)
            throw std::runtime_error("Preference file changed");
        if(!state.length)return "!empty";
        std::string data(state.length,0);
        DWORD got=0;
        if(!ReadFile(f,data.data(),DWORD(data.size()),&got,nullptr)||got!=data.size())
            throw std::runtime_error("Preference read");
        return data;
    }
    bool current(const storage::State& state)const{
        return observed&&observed->same(state)&&read(state)==raw&&state.same(storage::State(path));
    }
    bool save(const storage::State& state){
        auto next=encode();
        storage::atomic(path,next.data(),next.size(),state);raw=std::move(next);observed=storage::State(path);
        return true;
    }
public:
    explicit CompletionHistory(Path root):path(root/L"completion-preferences.v1.txt"),lockPath(root/L"completion-preferences.lock"){}
    void initialize(const Commands& registry){
        try{
            for(const auto& row:registry){
                if(row.size()!=2||row[0]!=L"learning-id"||!validID(row[1])||!ids.insert(row[1]).second||ids.size()>1024)throw std::runtime_error("Preference registry");
            }
            if(ids.empty())throw std::runtime_error("Preference registry empty");
            Lock lock(lockPath);storage::State state(path);raw=read(state);
            if(!state.same(storage::State(path)))throw std::runtime_error("Preference changed");
            observed=state;
            if(!parse()||(!raw.empty()&&encode()!=raw)){malformed=true;fail();return;}
            ready=true;
        }catch(...){fail();}
    }
    bool available()const{return ready;}
    bool canClear()const{return ready||malformed;}
    bool on()const{return ready&&enabled;}
    bool known(const Text& id)const{return ids.contains(id);}
    int count(const Text& id)const{auto i=counts.find(id);return i==counts.end()?0:i->second;}
    bool fresh(){
        if(!on())return false;
        try{Lock lock(lockPath);if(current(storage::State(path)))return true;}catch(...){}
        fail();return false;
    }
    bool setEnabled(bool value){
        if(!ready)return false;
        try{
            Lock lock(lockPath);storage::State state(path);
            if(!current(state))throw std::runtime_error("Preference changed");
            enabled=value;return save(state);
        }catch(...){fail();return false;}
    }
    bool clear(){
        if(!canClear())return false;
        try{
            Lock lock(lockPath);storage::State state(path);
            if(!current(state))throw std::runtime_error("Preference changed");
            counts.clear();
            if(malformed){enabled=false;malformed=false;ready=true;}
            return save(state);
        }catch(...){malformed=false;fail();return false;}
    }
    int change(const Text& id,int delta){
        if(!on()||!known(id)||(delta!=1&&delta!=-1))return 0;
        try{
            Lock lock(lockPath);storage::State state(path);
            if(!current(state))throw std::runtime_error("Preference changed");
            int before=count(id),after=std::clamp(before+delta,0,31);
            if(before==after)return 0;
            if(after)counts[id]=after;else counts.erase(id);
            save(state);return after-before;
        }catch(...){fail();return 0;}
    }
};
