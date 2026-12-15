#pragma once
// Hosted Windows tests only. No desktop/screen capture and no real documents.
#include "Controls.hpp"

struct TestSurface {
    HWND hwnd=nullptr;
    HDC target=nullptr;
    DeviceContext memory;
    HBITMAP dib=nullptr;
    HGDIOBJ old=nullptr;
    void* data=nullptr;
    BITMAPINFO header{};
    static constexpr int width=734,height=528;
    TestSurface(){
        hwnd=CreateWindowExW(WS_EX_TOOLWINDOW,L"STATIC",L"",WS_POPUP,0,0,width,height,nullptr,nullptr,GetModuleHandleW(nullptr),nullptr);
        if(!hwnd)throw std::runtime_error("Synthetic view");
        target=GetDC(hwnd);
        auto& info=header.bmiHeader;
        info.biSize=sizeof(info);info.biWidth=width;info.biHeight=-height;
        info.biPlanes=1;info.biBitCount=32;info.biCompression=BI_RGB;
        dib=CreateDIBSection(target,&header,DIB_RGB_COLORS,&data,nullptr,0);
        if(!dib||!data)throw std::runtime_error("Synthetic bitmap");
        old=SelectObject(memory.dc,dib);
    }
    ~TestSurface(){
        SelectObject(memory.dc,old);DeleteObject(dib);
        ReleaseDC(hwnd,target);DestroyWindow(hwnd);
    }
    Bytes pixels(Canvas& canvas){
        canvas.paint(hwnd,memory.dc);GdiFlush();
        const auto* ptr=static_cast<const uint8_t*>(data);
        Bytes out(ptr,ptr+width*height*4);
        // BI_RGB's last byte does not encode a color component.
        for(size_t i=3;i<out.size();i+=4)out[i]=0;
        return out;
    }
};
static void testRedraw(){
    TestSurface target;
    Theme theme;
    Canvas canvas;canvas.w=678;canvas.h=924;canvas.gap=22;canvas.scale=.056;
    for(int p=0;p<4;++p){
        Page page;
        page.push_back({Content::Photo,100,160,1500,420,{},103});
        for(int i=0;i<26;++i){
            page.push_back({Content::TextLine,350,1100+i*570,4900,260,L"测试正文　"+std::to_wstring(p)+L"-"+std::to_wstring(i),i%2,i%3==0});
            page.push_back({Content::Stroke,220,1180+i*570,5500,0});
        }
        page.push_back({Content::Stroke,205,1160,0,14200});
        page.push_back({Content::Box,7700,7600,1400,3800});
        canvas.book.pages.push_back(std::move(page));
    }
    auto check=[&](int offset){
        canvas.scroll.offset=offset;
        const auto actual=target.pixels(canvas);
        if(canvas.frame.offset!=offset)throw std::runtime_error("Viewport not cached");
        canvas.frame.release();
        const auto expected=target.pixels(canvas);
        if(actual!=expected){
            int x0=TestSurface::width,y0=TestSurface::height,x1=0,y1=0,count=0,delta=0;
            for(size_t n=0;n<actual.size();n+=4){
                int difference=0;
                for(int c=0;c<3;c++)difference=std::max(difference,std::abs(int(actual[n+c])-int(expected[n+c])));
                if(!difference)continue;
                ++count;delta=std::max(delta,difference);
                int x=int(n/4%TestSurface::width),y=int(n/4/TestSurface::width);
                x0=std::min(x0,x);x1=std::max(x1,x);y0=std::min(y0,y);y1=std::max(y1,y);
            }
            std::fprintf(stderr,"offset=%d, changed pixels=%d, region=(%d,%d)-(%d,%d), maximum channel delta=%d\n",offset,count,x0,y0,x1,y1,delta);
            throw std::runtime_error("Incremental paint mismatch at "+std::to_string(offset));
        }
    };
    for(int y:{0,11,27,310,540,914,946,947,1050,2500,2430,2010,1997,1501,0})check(y);
    auto logoSize=[&](){
        const auto& logo=canvas.painter.art.at(103)->scaled;
        if(!logo||int(logo->GetWidth())!=integer(1500*canvas.scale)||
           int(logo->GetHeight())!=integer(420*canvas.scale))throw std::runtime_error("Stale logo size");
    };
    logoSize();
    canvas.fit=false;canvas.zoom=62;
    canvas.arrange(target.hwnd,theme);check(0);logoSize();
    for(int y:{8,23,47,12,0})check(y);
    canvas.fit=true;
    canvas.arrange(target.hwnd,theme);check(0);logoSize();
    auto changed=canvas.book;changed.pages.back().at(1).text=L"不可见";
    canvas.replace(target.hwnd,theme,std::move(changed));
    if(canvas.frame.offset!=0)throw std::runtime_error("Unchanged page redrawn");
    changed=canvas.book;changed.pages.front().at(1).text=L"可见";
    canvas.replace(target.hwnd,theme,std::move(changed));
    if(canvas.frame.offset!=-1)throw std::runtime_error("Changed page retained");
    check(0);
    std::puts("Visible portions match a fresh render, including scroll reversal and table borders");
}

static void testWorkers(Engine& model){
    TestSurface window;
    LayoutWorker worker;
    DraftWriter writes;
    auto file=std::filesystem::current_path()/L"synthetic-draft.json";
    auto target=std::make_shared<storage::DraftTarget>(file,file.parent_path());
    model.call("init",samples[0].kind);
    model.call("set",samples[0].fields);
    auto first=model.snapshot();
    if(first!=model.snapshot())throw std::runtime_error("Snapshot not reused");
    worker.submit(window.hwnd,1,first);writes.submit(window.hwnd,target,first);
    model.call("set","{\"subject\":\"最后的测试标题\"}");
    auto last=model.snapshot();
    if(first==last||*last==*first||model.call("reviewName")!="最后的测试标题")throw std::runtime_error("Stale title or snapshot");
    worker.submit(window.hwnd,2,last);writes.submit(window.hwnd,target,last);
    auto saved=writes.take(true);
    if(!saved||!saved->error.empty()||saved->draft!=last||storage::read(file)!=*last)throw std::runtime_error("Stale draft written");
    std::optional<LayoutResult> result;
    auto until=GetTickCount64()+8000;
    while(GetTickCount64()<until){
        result=worker.take();
        if(result&&result->revision==2)break;
        Sleep(10);
    }
    if(!result||result->revision!=2||!result->error.empty()||result->book.title!=L"最后的测试标题")throw std::runtime_error("Stale preview");
    Engine separate;
    if(separate.call("prepareFile",*last)!=model.call("review"))throw std::runtime_error("Filing metadata drift");
    model.call("print");separate.call("print");
    if(model.commands!=separate.commands)throw std::runtime_error("Print command drift");
    auto snapshot=*last;
    model.call("set","{\"body\":\"已更改\"}");
    if(*last!=snapshot||model.snapshot()==last)throw std::runtime_error("Mutable export snapshot");
    std::puts("Independent preview, autosave drain, title and immutable export snapshot passed");
}
