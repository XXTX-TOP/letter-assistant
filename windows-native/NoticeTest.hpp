#pragma once
#include "NoticeSettings.hpp"
// Two solid synthetic marks of identical size expose stale side/viewport caches.
static notice::Imported colorMark(Gdiplus::Color color,int w=96,int h=32){
    Gdiplus::Bitmap bitmap(w,h,PixelFormat32bppARGB);
    {Gdiplus::Graphics pen(&bitmap);pen.Clear(color);}
    notice::Stream file;
    const CLSID png={0x557cf406,0x1a04,0x11d3,{0x9a,0x73,0x00,0x00,0xf8,0x1e,0xf3,0x2e}};
    if(bitmap.Save(file.value,&png,nullptr)!=Gdiplus::Ok)throw std::runtime_error("Synthetic PNG");
    file.rewind();
    Bytes data(notice::limit);ULONG used=0;
    if(FAILED(file.value->Read(data.data(),DWORD(data.size()),&used)))throw std::runtime_error("PNG stream");
    data.resize(used);
    return notice::importImage(data);
}
static void testNoticeHeader(Engine& engine){
    const auto red=colorMark(Gdiplus::Color(255,220,22,22)),blue=colorMark(Gdiplus::Color(255,19,70,215));
    const Resource jpeg(105);
    auto converted=notice::importImage(Bytes(jpeg.data,jpeg.data+jpeg.size));
    if(!notice::png(converted.png)||converted.w!=197||converted.h!=51)throw std::runtime_error("JPEG size or conversion");
    auto reject=[](auto test){
        try{test();}catch(const std::exception&){return;}
        throw std::runtime_error("Unexpectedly accepted invalid notice logo operation");
    };
    auto wide=colorMark(Gdiplus::Color(255,19,70,215),2400,600);
    if(wide.w!=1600||wide.h!=400||wide.png.size()>notice::limit||
       notice::dimensions(2400,600,false)||notice::dimensions(12000,2001,true))
        throw std::runtime_error("Notice source and stored budgets");
    reject([&]{notice::importImage(Bytes(notice::sourceLimit+1));});
    auto broken=blue.png;broken.at(16)=1;
    reject([&]{notice::importImage(broken);});
    broken=blue.png;broken.at(29)^=1;
    reject([&]{notice::importImage(broken);});
    engine.call("init","整改通知书");
    Text body;
    for(int i=0;i<46;++i)body+=L"合成检查记录，现场情况待核对。\n";
    engine.call("set","{\"body\":"+quote(body)+R"json(,"issuer":"示例服务中心","rect.actions":"按记录复核","rect.due":"另行约定","embed":"0"})json");
    auto apply=[&](std::string left,std::string right,bool show=true){
        engine.call("applyLogos",std::string("{\"branding\":")+(show?"true":"false")+",\"left\":"+left+",\"right\":"+right+"}");
    };
    auto layout=[&]{
        engine.call("print");
        return PaperLayout().build(engine.commands);
    };
    const auto standard=layout();
    if(standard.pages.size()<2||standard.pages.front().at(0).font!=106||standard.pages.front().at(1).font!=107)
        throw std::runtime_error("Default notice marks");
    save("notice-default.pdf",paperpdf::Writer().render(standard));
    const auto original=engine.docx();
    save("notice-default.docx",{(const char*)original.data(),original.size()});
    engine.call("peerWire");
    TestSurface target;Theme theme;Canvas view;
    engine.call("logoSettings");
    for(bool shared:{true,false})if(!notice::Settings{}.checkControls(target.hwnd,engine.commands.at(0),shared))
        throw std::runtime_error("Unexpected notice dialog controls");
    apply(red.json(),blue.json());
    view.replace(target.hwnd,theme,layout());
    auto before=target.pixels(view);
    apply(blue.json(),red.json());
    auto draft=engine.snapshot();
    engine.call("load",*draft);
    view.replace(target.hwnd,theme,layout());
    if(before==target.pixels(view))throw std::runtime_error("Stale notice viewport");
    if(view.book.noticeImages.at(notice::leftImage)!=blue.png||view.book.noticeImages.at(notice::rightImage)!=red.png)
        throw std::runtime_error("Crossed notice data");
    for(const auto& page:view.book.pages){
        const auto& l=page.at(0);const auto& r=page.at(1);
        if(l.type!=Content::Photo||r.type!=Content::Photo||l.font!=notice::leftImage||r.font!=notice::rightImage||
           l.x+l.w>=r.x||l.w!=3*l.h||r.w!=3*r.h||l.y!=r.y)
            throw std::runtime_error("Notice header geometry");
    }
    save("notice.json",*draft);
    save("notice.pdf",paperpdf::Writer().render(view.book));
    const auto file=engine.docx();
    save("notice.docx",{(const char*)file.data(),file.size()});
    reject([&]{engine.call("peerWire");});
    apply("\"retain\"","\"none\"",false);
    if(!layout().noticeImages.empty())throw std::runtime_error("Hidden mark was still drawn");
    reject([&]{engine.call("peerWire");});
    apply("\"none\"","\"north\"");
    view.replace(target.hwnd,theme,layout());
    if(!view.book.noticeImages.empty()||view.painter.art.count(notice::leftImage)||view.painter.art.count(notice::rightImage)||
       view.book.pages.front().at(0).font!=106||view.book.pages.front().at(0).x<view.book.width/2)
        throw std::runtime_error("Uncleared notice mark");
    engine.call("peerWire");
    engine.call("init","工作联系函");
    reject([&]{apply(red.json(),blue.json());});
    std::puts("Notice marks, upload validation, repeated headers, viewport swap, clearing and local-only pictures checked");
}
