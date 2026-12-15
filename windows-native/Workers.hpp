#pragma once
#include "Pdf.hpp"
#include "Data.hpp"
#include <mutex>
#include <condition_variable>
#include <chrono>
#include <optional>

// Only the latest edit waits for layout. Each worker owns its interpreter.
// No JS handles, HDCs or selected GDI fonts cross a thread boundary.
constexpr UINT LAYOUT_DONE=WM_APP+1,EXPORT_DONE=WM_APP+2,DRAFT_DONE=WM_APP+5;
struct LayoutResult {size_t revision=0;Book book;Text error;};
class LayoutWorker {
    std::mutex lock;
    std::condition_variable ready;
    struct Task {HWND hwnd;size_t revision;DraftSnapshot draft;};
    std::optional<Task> next;
    std::optional<LayoutResult> completed;
    bool ending=false;
    std::thread worker;
    void run(){
        PaperLayout layout;
        std::unique_ptr<Engine> composer;
        for(;;){
            std::unique_lock guard(lock);
            auto pending=[this]{return ending||next.has_value();};
            if(composer&&!ready.wait_for(guard,std::chrono::seconds(45),pending)){
                guard.unlock();composer.reset();continue;
            }
            if(!composer)ready.wait(guard,pending);
            if(ending)return;
            Task t=std::move(*next);next.reset();guard.unlock();
            LayoutResult out{};out.revision=t.revision;
            try{
                if(!composer)composer=std::make_unique<Engine>();
                composer->call("compose",*t.draft);
                {std::lock_guard gate(lock);if(ending||next)continue;}
                out.book=layout.build(composer->commands);
                composer->commands.clear();
            }catch(const std::exception& e){out.error=wide(e.what());composer.reset();}
            guard.lock();
            if(!ending&&!next){
                completed=std::move(out);
                PostMessageW(t.hwnd,LAYOUT_DONE,0,0);
            }
        }
    }
public:
    LayoutWorker():worker([this]{run();}){}
    void submit(HWND hwnd,size_t revision,DraftSnapshot draft){
        std::lock_guard guard(lock);
        next=Task{hwnd,revision,std::move(draft)};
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
// One pending immutable revision is sufficient. Exiting, opening a different
// document and switching templates drain this writer before reusing its path.
class DraftWriter {
    struct Task {HWND win;std::shared_ptr<storage::DraftTarget> target;DraftSnapshot draft;};
public:
    struct Result {DraftSnapshot draft;Text error;};
private:
    std::mutex mutex;
    std::condition_variable changed;
    std::optional<Task> next;
    std::optional<Result> result;
    bool writing=false,closing=false;
    std::thread worker;
    void run(){
        std::unique_lock lock(mutex);
        for(;;){
            changed.wait(lock,[this]{return next||closing;});
            if(!next)return;
            auto item=std::move(*next);next.reset();writing=true;
            lock.unlock();
            Result done{item.draft,{}};
            try{item.target->save(*item.draft);}
            catch(const std::exception& e){done.error=wide(e.what());}
            lock.lock();writing=false;
            if(!next){
                result=std::move(done);
                changed.notify_all();
                PostMessageW(item.win,DRAFT_DONE,0,0);
            }
        }
    }
public:
    void submit(HWND win,std::shared_ptr<storage::DraftTarget> target,DraftSnapshot draft){
        std::lock_guard lock(mutex);
        if(!worker.joinable())worker=std::thread([this]{run();});
        next=Task{win,std::move(target),std::move(draft)};result.reset();changed.notify_all();
    }
    std::optional<Result> take(bool wait){
        std::unique_lock lock(mutex);
        if(wait)changed.wait(lock,[this]{return !next&&!writing;});
        return std::exchange(result,std::nullopt);
    }
    ~DraftWriter(){
        {std::lock_guard lock(mutex);closing=true;changed.notify_all();}
        if(worker.joinable())worker.join();
    }
};
struct ExportResult {Text error;Path file,record;};
class Exports {
    std::thread worker;
    ExportResult result;
public:
    bool busy()const{return worker.joinable();}
    void begin(HWND target,const Path& root,const Path& file,DraftSnapshot draft,bool pdf){
        if(busy())throw std::runtime_error("上一份文稿仍在导出，请稍候。");
        storage::State previous(file);
        result={};
        worker=std::thread([this,target,root,file,draft=std::move(draft),pdf,previous]{
            try{
                Engine engine;
                const auto meta=engine.call("prepareFile",*draft);
                if(pdf){
                    engine.call("print");
                    const auto output=paperpdf::Writer().render(PaperLayout().build(engine.commands));
                    result.record=storage::commit(root,file,previous,*draft,meta,(const uint8_t*)output.data(),output.size(),true);
                }else{
                    const auto output=engine.docx();
                    result.record=storage::commit(root,file,previous,*draft,meta,output.data(),output.size(),false);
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
