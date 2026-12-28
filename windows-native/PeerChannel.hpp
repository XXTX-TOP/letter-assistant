#pragma once
#include "Engine.hpp"
#include <condition_variable>
#include <mutex>
#include <deque>
#include <versionhelpers.h>

namespace peers {
// No socket, driver or listener in the editor. Only an opt-in session starts
// the sibling helper. Restrict the inherited handles to its two pipes and NUL.
constexpr UINT READY=WM_APP+10;
struct Handle {
    HANDLE h=nullptr;
    Handle()=default;
    Handle(const Handle&)=delete;
    Handle& operator=(const Handle&)=delete;
    ~Handle(){close();}
    void close(){if(h&&h!=INVALID_HANDLE_VALUE)CloseHandle(h);h=nullptr;}
};
class Channel {
    Handle output,input,child;
    std::thread reader,writer;
    std::mutex lock;
    std::condition_variable changed;
    std::deque<std::string> rx,tx;
    size_t received=0,queued=0;
    bool stopping=false;
    HWND owner=nullptr;
    static constexpr size_t maxInput=2228224,maxLine=8*1024*1024,maxQueue=12*1024*1024;
    void spawn(const Path& root){
        if(!IsWindows10OrGreater())throw std::runtime_error("同网协作需要 Windows 10 或更高版本。仍可离线编辑。");
        wchar_t buffer[32768];
        auto n=GetModuleFileNameW(nullptr,buffer,32768);
        if(!n||n==32768)throw std::runtime_error("无法确定安装目录。");
        const auto exe=Path(Text(buffer,n)).parent_path()/L"LetterPeer.exe";
        auto flags=GetFileAttributesW(exe.c_str());
        if(flags==INVALID_FILE_ATTRIBUTES||flags&(FILE_ATTRIBUTE_REPARSE_POINT|FILE_ATTRIBUTE_DIRECTORY))
            throw std::runtime_error("找不到内置协作组件。请使用完整的原生安装包。");
        SECURITY_ATTRIBUTES sa{sizeof(sa),nullptr,TRUE};
        Handle readEnd,writeEnd,errors;
        if(!CreatePipe(&readEnd.h,&input.h,&sa,65536)||!SetHandleInformation(input.h,HANDLE_FLAG_INHERIT,0)||
           !CreatePipe(&output.h,&writeEnd.h,&sa,65536)||!SetHandleInformation(output.h,HANDLE_FLAG_INHERIT,0))
            throw std::runtime_error("无法建立本机通信通道。");
        errors.h=CreateFileW(L"NUL",GENERIC_WRITE,FILE_SHARE_READ|FILE_SHARE_WRITE,&sa,OPEN_EXISTING,0,nullptr);
        if(errors.h==INVALID_HANDLE_VALUE)throw std::runtime_error("无法初始化协作组件。");
        STARTUPINFOEXW si{};
        si.StartupInfo.cb=sizeof(si);
        si.StartupInfo.dwFlags=STARTF_USESTDHANDLES;
        si.StartupInfo.hStdInput=readEnd.h;
        si.StartupInfo.hStdOutput=writeEnd.h;
        si.StartupInfo.hStdError=errors.h;
        SIZE_T bytes=0;
        InitializeProcThreadAttributeList(nullptr,1,0,&bytes);
        if(!bytes)throw std::runtime_error("系统无法隔离协作组件。");
        Bytes attrs(bytes);
        si.lpAttributeList=reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(attrs.data());
        Text command=L"\""+exe.wstring()+L"\" --storage \""+(root/L"Peers.noindex").wstring()+L"\"";
        if(!InitializeProcThreadAttributeList(si.lpAttributeList,1,0,&bytes))throw std::runtime_error("无法创建进程属性表。");
        HANDLE handles[]{readEnd.h,writeEnd.h,errors.h};
        PROCESS_INFORMATION pi{};
        auto ok=UpdateProcThreadAttribute(si.lpAttributeList,0,PROC_THREAD_ATTRIBUTE_HANDLE_LIST,handles,sizeof(handles),nullptr,nullptr)
            &&CreateProcessW(exe.c_str(),command.data(),nullptr,nullptr,TRUE,CREATE_NO_WINDOW|EXTENDED_STARTUPINFO_PRESENT,
                             nullptr,root.c_str(),&si.StartupInfo,&pi);
        DeleteProcThreadAttributeList(si.lpAttributeList);
        if(!ok)throw std::runtime_error("无法启动协作组件，请检查本机安装与权限。");
        child.h=pi.hProcess;CloseHandle(pi.hThread);
    }
    bool deliver(std::string s){
        std::unique_lock guard(lock);
        changed.wait(guard,[&]{return stopping||(rx.size()<32&&received+s.size()<=maxQueue);});
        if(stopping)return false;
        bool wake=rx.empty();
        received+=s.size();rx.push_back(std::move(s));
        return !wake||PostMessageW(owner,READY,0,0);
    }
    void readLoop(){
        std::array<char,65536> part;
        std::string line;
        DWORD got=0;
        while(ReadFile(output.h,part.data(),DWORD(part.size()),&got,nullptr)&&got){
            size_t i=0;
            while(i<got){
                auto newline=std::find(part.begin()+i,part.begin()+got,'\n');
                const size_t n=size_t(newline-(part.begin()+i));
                if(line.size()+n>maxLine)return;
                line.append(part.data()+i,n);i+=n;
                if(i<got){
                    if(line.empty()||!deliver(std::move(line)))return;
                    line.clear();i++;
                }
            }
        }
    }
    void writeLoop(){
        for(;;){
            std::string line;
            {
                std::unique_lock guard(lock);
                changed.wait(guard,[&]{return stopping||!tx.empty();});
                if(stopping)return;
                line=std::move(tx.front());tx.pop_front();queued-=line.size();
            }
            size_t sent=0;
            while(sent<line.size()){
                DWORD n=0;
                if(!WriteFile(input.h,line.data()+sent,DWORD(line.size()-sent),&n,nullptr)||!n)return;
                sent+=n;
            }
        }
    }
    void shutdown(){
        {std::lock_guard guard(lock);stopping=true;}
        changed.notify_all();
        // Parent exit must also stop discovery if a child is stuck mid-write.
        if(writer.joinable())CancelSynchronousIo(writer.native_handle());
        if(reader.joinable())CancelSynchronousIo(reader.native_handle());
        if(child.h){
            if(WaitForSingleObject(child.h,500)==WAIT_TIMEOUT){
                // Closing this particular process only. No lookup by name.
                TerminateProcess(child.h,1);
                WaitForSingleObject(child.h,500);
            }
        }
        if(writer.joinable())writer.join();
        if(reader.joinable())reader.join();
    }
public:
    Channel(HWND parent,const Path& root):owner(parent){
        spawn(root);
        try{
            reader=std::thread([this]{
                try{readLoop();}catch(...){}
                try{deliver("");}catch(...){}
            });
            writer=std::thread([this]{
                try{writeLoop();}catch(...){}
                input.close(); // Command pipe EOF requests a graceful stop.
            });
        }catch(...){shutdown();throw;}
    }
    Channel(const Channel&)=delete;
    Channel& operator=(const Channel&)=delete;
    ~Channel(){shutdown();}
    // The UI may seed photos only while there is space for the next chunk.
    // Never block the message loop behind a slow helper or grow its queue.
    bool canSeed(){
        std::lock_guard guard(lock);
        if(stopping)throw std::runtime_error("协作连接已结束，请保留本机草稿。");
        return tx.size()<8&&queued<2*1024*1024;
    }
    void send(std::string line){
        if(line.empty()||line.size()>maxInput||line.find_first_of("\r\n")!=std::string::npos)
            throw std::runtime_error("该文稿不支持同步，请先保留本机草稿。");
        line+='\n';
        {
            std::lock_guard guard(lock);
            if(stopping||tx.size()>=32||queued+line.size()>maxQueue)
                throw std::runtime_error("协作通道繁忙，请保留本机草稿再重新连接。");
            queued+=line.size();tx.push_back(std::move(line));
        }
        changed.notify_all();
    }
    bool take(std::string& line){
        {
            std::lock_guard guard(lock);
            if(rx.empty())return false;
            line=std::move(rx.front());rx.pop_front();received-=line.size();
        }
        changed.notify_all();return true;
    }
};
}
