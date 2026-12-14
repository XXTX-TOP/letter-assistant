#pragma once
#include "Pdf.hpp"
#include "Data.hpp"
#include <mutex>
#include <condition_variable>
#include <optional>

// Only the latest edit waits for layout. The GUI owns the rules interpreter.
// No JS handles, HDCs or selected GDI fonts cross a thread boundary.
constexpr UINT LAYOUT_DONE=WM_APP+1,EXPORT_DONE=WM_APP+2;
struct LayoutResult {size_t revision=0;Book book;Text error;};
class LayoutWorker {
    std::mutex lock;
    std::condition_variable ready;
    struct Task {HWND hwnd;size_t revision;Commands parts;};
    std::optional<Task> next;
    std::optional<LayoutResult> completed;
    bool ending=false;
    std::thread worker;
    void run(){
        PaperLayout layout;
        for(;;){
            std::unique_lock guard(lock);
            ready.wait(guard,[this]{return ending||next.has_value();});
            if(ending)return;
            Task t=std::move(*next);next.reset();guard.unlock();
            LayoutResult out{};out.revision=t.revision;
            try{out.book=layout.build(t.parts);}
            catch(const std::exception& e){out.error=wide(e.what());}
            guard.lock();
            if(!ending&&!next){
                completed=std::move(out);
                PostMessageW(t.hwnd,LAYOUT_DONE,0,0);
            }
        }
    }
public:
    LayoutWorker():worker([this]{run();}){}
    void submit(HWND hwnd,size_t revision,Commands&& parts){
        std::lock_guard guard(lock);
        next=Task{hwnd,revision,std::move(parts)};
        ready.notify_one();
    }
    std::optional<LayoutResult> take(){
        std::lock_guard guard(lock);
        return std::exchange(completed,std::nullopt);
    }
    ~LayoutWorker(){
        {std::lock_guard guard(lock);ending=true;ready.notify_one();}
        if(worker.joinable())worker.join();
    }
};
struct ExportResult {Text error;Path file,record;};
class Exports {
    std::thread worker;
    ExportResult result;
public:
    bool busy()const{return worker.joinable();}
    void begin(HWND target,const Path& root,const Path& file,std::string draft,bool pdf){
        if(busy())throw std::runtime_error("上一份文稿仍在导出，请稍候。");
        storage::State previous(file);
        result={};
        worker=std::thread([this,target,root,file,draft=std::move(draft),pdf,previous]{
            try{
                Engine engine;
                engine.call("load",draft);
                if(pdf){
                    const auto meta=engine.call("print");
                    const auto output=paperpdf::Writer().render(PaperLayout().build(engine.commands));
                    result.record=storage::commit(root,file,previous,draft,meta,(const uint8_t*)output.data(),output.size(),true);
                }else{
                    const auto output=engine.docx();
                    result.record=storage::commit(root,file,previous,draft,output.metadata,output.data(),output.size(),false);
                }
                result.file=file;
            }catch(const std::exception& e){result.error=wide(e.what());}
            PostMessageW(target,EXPORT_DONE,0,0);
        });
    }
    ExportResult finish(){
        if(busy())worker.join();
        return std::move(result);
    }
    ~Exports(){if(busy())worker.join();}
};
