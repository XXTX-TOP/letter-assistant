#pragma once
#include "NoticeSettings.hpp"
// Two solid synthetic marks of identical size expose stale side/viewport caches.
static Bytes colorImage(Gdiplus::Color color,int w,int h,bool jpeg=false){
    Gdiplus::Bitmap bitmap(w,h,PixelFormat32bppARGB);
    {Gdiplus::Graphics pen(&bitmap);pen.Clear(color);}
    notice::Stream file;
    const CLSID format={jpeg?0x557cf401u:0x557cf406u,0x1a04,0x11d3,{0x9a,0x73,0x00,0x00,0xf8,0x1e,0xf3,0x2e}};
    if(bitmap.Save(file.value,&format,nullptr)!=Gdiplus::Ok)throw std::runtime_error("Synthetic image");
    file.rewind();
    Bytes data(notice::limit);ULONG used=0;
    if(FAILED(file.value->Read(data.data(),DWORD(data.size()),&used)))throw std::runtime_error("Image stream");
    data.resize(used);
    return data;
}
static notice::Imported colorMark(Gdiplus::Color color,int w=96,int h=32){
    return notice::importImage(colorImage(color,w,h));
}
// Load a copy, edit only a caption, reject incomplete replacements and
// round-trip through the same draft, paper and export paths as the editor.
static void testLetterPhotos(Engine& engine,Engine& worker,const std::vector<Bytes>& originals){
    auto require=[](bool ok){if(!ok)throw std::runtime_error("Letter image or caption mismatch");};
    engine.call("init",samples[0].kind);
    engine.call("set",samples[0].fields);
    engine.call("set",R"({"embed":"0"})");
    const auto plain=engine.call("draft");
    const std::string tag="\"blocks\":[]";
    auto withGroups=[&](const std::string& groups){
        auto copy=plain;
        copy.replace(copy.find(tag),tag.size(),"\"blocks\":["+groups+"]");
        return copy;
    };
    auto group=[](const std::string& caption,const std::string& pics){
        return std::string(R"({"kind":"photo","trade":"","drawing":"","place":"","problem":"","advice":"","caption":")")+
            caption+R"(","pics":[)"+pics+"]}";
    };
    auto pic=[&](size_t i){
        const auto& data=originals.at(i);
        return std::string("{\"url\":\"")+notice::encode(data,notice::png(data)?notice::prefix:notice::jpegPrefix)+
            (i==2?R"(","w":32,"h":96})":R"(","w":96,"h":32})");
    };
    const auto raw=withGroups(group("甲图",pic(0))+","+group("乙图",pic(1))+","+
                              group("丙图",pic(2))+","+group("丁图",pic(3)));
    save("letter-photos-source.json",raw);
    engine.call("load",storage::read(L"letter-photos-source.json"));
    engine.call("set",R"({"blocks.3.caption":"丁图复核"})");
    const auto edited=engine.call("draft");
    save("letter-photos.json",edited);
    engine.call("load",storage::read(L"letter-photos.json"));
    require(engine.call("draft")==edited);
    auto reject=[&](const std::string& invalid){
        try{engine.call("load",withGroups(group("甲图",pic(0))+","+invalid));}
        catch(const std::exception&){require(engine.call("draft")==edited);return;}
        throw std::runtime_error("Invalid letter image accepted");
    };
    reject(group("乙图",""));
    reject(group("乙图",R"({"url":"data:image/gif;base64,R0lG","w":1,"h":1})"));
    reject(R"({"kind":"point","trade":"","drawing":"","place":"","problem":"问题","advice":"建议","caption":"","pics":[]})");
    auto wrong=pic(2);
    wrong.replace(wrong.find("\"w\":32"),6,"\"w\":31");
    reject(group("乙图",wrong));
    worker.call("compose",edited);
    const auto preview=PaperLayout().build(worker.commands);
    worker.call("prepareFile",edited);
    worker.call("print");
    auto paper=PaperLayout().build(worker.commands);
    require(preview.pages==paper.pages&&preview.noticeImages==paper.noticeImages);
    require(paper.noticeImages.size()==originals.size());
    size_t count=0;
    for(const auto& page:paper.pages)for(const auto& shape:page){
        if(shape.type!=Content::Photo||!notice::figure(shape.font))continue;
        require(shape.font==notice::firstFigure+int(count)&&paper.noticeImages.at(shape.font)==originals.at(count));
        ++count;
    }
    require(count==originals.size());
    const auto word=worker.docx();
    save("letter-photos.docx",{reinterpret_cast<const char*>(word.data()),word.size()});
    save("letter-photos.pdf",paperpdf::Writer().render(paper));
    require(storage::read(L"letter-photos-source.json")==raw);
    engine.call("load",withGroups(group("并排",pic(0)+","+pic(1))));
    engine.call("preview");
    const auto pair=PaperLayout().build(engine.commands);
    bool together=false;
    for(const auto& page:pair.pages){
        const Shape* left=nullptr;
        for(const auto& s:page)if(s.type==Content::Photo){
            if(s.font==notice::firstFigure)left=&s;
            if(s.font==notice::firstFigure+1&&left)together=left->y==s.y&&left->x+left->w<=s.x;
        }
    }
    require(together&&pair.noticeImages.size()==2);
    engine.call("load",plain);
    engine.call("preview");
    require(PaperLayout().build(engine.commands).noticeImages.empty()&&engine.call("draft")==plain);
}
// Hosted native regression. Two QuickJS contexts and the actual decoder,
// word writer, paper model and PDF writer. No network or workstation data.
static void testDispatchPhotos(Engine& host){
    auto require=[](bool ok){if(!ok)throw std::runtime_error("Dispatch photo transfer or caption mismatch");};
    Engine guest;
    const auto red=colorMark(Gdiplus::Color(255,205,30,30)).png;
    const auto blue=colorMark(Gdiplus::Color(255,20,40,190)).png;
    const auto green=colorImage(Gdiplus::Color(255,10,180,10),32,96,true);
    notice::inspect(green,true);
    auto cut=green;
    const Bytes endMarker{0xff,0xd9};
    auto end=std::find_end(cut.begin(),cut.end(),endMarker.begin(),endMarker.end());
    require(end!=cut.end());
    cut.erase(end,cut.end());
    bool rejected=false;
    try{notice::inspect(cut,true);}catch(const std::runtime_error&){rejected=true;}
    require(rejected&&notice::dimensions(12000,2000,true)&&!notice::dimensions(12001,1,true));
    const std::vector<Bytes> originals{red,blue,green,red};
    testLetterPhotos(host,guest,originals);
    host.call("peerReset");
    host.call("init","印发通知");
    host.call("set",R"json({"issuer":"甲局","dept":"乙局","dispatch.prefix":"甲发","dispatch.serial":"12","dispatch.note":"false","showDate":"true","date":"2026-12-26","title":"实施细则","to":"各站：","body":"合成测试。","embed":"0"})json");
    for(const auto& photo:originals)host.call("figure",notice::encode(photo,notice::png(photo)?notice::prefix:notice::jpegPrefix));
    host.call("set",R"json({"blocks.0.caption":"甲图","blocks.1.caption":"乙图","blocks.2.caption":"丙图","blocks.3.caption":"丁图"})json");
    const auto wire=host.call("peerWire");
    require(wire.find("base64")==std::string::npos&&host.commands.at(0)==Command{L"photos",L"4",L"3"});
    const auto event=std::string("{\"event\":\"draft\",\"serial\":0,\"seen\":\"one\",\"delivery\":1,\"draft\":")+wire+"}";
    guest.call("init","工作联系函");
    const auto before=guest.snapshot();
    auto status=[&](const char* phase){
        guest.call("peerEvent",std::string("{\"event\":\"status\",\"mode\":\"guest\",\"phase\":\"")+phase+
            R"json(","serial":0,"self":{"id":"0","name":"乙"},"people":[],"rooms":[],"pending":[],"dirty":false,"rev":1,"in":0,"out":0,"conflicts":[]})json");
    };
    status("online");
    guest.call("peerEvent",event);
    require(guest.commands.at(0).at(0)==L"offerPhotos"&&guest.call("peerFetch").empty());
    auto request=guest.call("peerFetch","accept");
    for(int i=0;i<3;i++){
        auto seed=host.call("peerSeed");
        const std::string tag="\"cmd\":\"attach\"";
        require(seed.find(tag)!=std::string::npos&&!request.empty());
        seed.replace(seed.find(tag),tag.size(),"\"event\":\"chunk\"");
        if(i==1){
            status("offline");require(guest.call("peerFetch").empty());
            status("online");require(guest.call("peerFetch")==request);
        }
        request=guest.call("peerEvent",seed);
        require(guest.snapshot()==before);
    }
    require(guest.commands.at(0).at(0)==L"photosReady"&&request.empty()&&host.call("peerSeed").empty());
    const auto compact=guest.call("peerEvent",event);
    require(compact.find("base64")==std::string::npos);
    guest.call("peerLoad",compact);
    guest.call("set",R"json({"blocks.3.caption":"丁图复核"})json");
    const auto saved=guest.snapshot();
    guest.call("peerReset");host.call("peerReset");
    guest.call("load",*saved);
    const auto reopened=guest.call("draft");
    require(reopened.find("甲图")!=std::string::npos&&reopened.find("丁图复核")!=std::string::npos);
    guest.call("print");
    auto paper=PaperLayout().build(guest.commands);
    require(paper.pages.size()==5&&paper.noticeImages.size()==originals.size());
    for(size_t i=0;i<originals.size();++i){
        const int id=notice::firstFigure+int(i);
        const auto& page=paper.pages.at(i+1);
        require(paper.noticeImages.at(id)==originals[i]);
        require(std::any_of(page.begin(),page.end(),[&](const auto& shape){return shape.type==Content::Photo&&shape.font==id;}));
    }
    const auto word=guest.docx();
    const auto pdf=paperpdf::Writer().render(paper);
    require(word.size()>0&&!pdf.empty());
    save("dispatch-photos.json",reopened);
    save("dispatch-photos.docx",{reinterpret_cast<const char*>(word.data()),word.size()});
    save("dispatch-photos.pdf",pdf);
    TestSurface target;Theme theme;Canvas view;
    view.replace(target.hwnd,theme,paper);
    view.scroll.offset=view.h+view.gap;
    const auto previous=target.pixels(view);
    // Replace equal-size images in the same page geometry and caption.
    std::swap(paper.noticeImages.at(notice::firstFigure),paper.noticeImages.at(notice::firstFigure+1));
    view.replace(target.hwnd,theme,paper);
    view.scroll.offset=view.h+view.gap;
    const auto changed=target.pixels(view);
    require(previous!=changed);
    Canvas fresh;fresh.replace(target.hwnd,theme,std::move(paper));
    fresh.scroll.offset=fresh.h+fresh.gap;
    require(changed==target.pixels(fresh));
    std::puts("Joint dispatch: PNG/JPEG, reconnect, four captions, draft, Word, PDF and viewport replacement checked");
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
    testDispatchPhotos(engine);
    std::puts("Notice marks, upload validation, repeated headers, viewport swap, clearing and local-only pictures checked");
}
