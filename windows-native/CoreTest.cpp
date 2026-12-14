#include <chrono>
using Meter=std::chrono::steady_clock;
static double elapsed(Meter::time_point a,Meter::time_point b){
    return std::chrono::duration<double,std::milli>(b-a).count();
}
#define MEASURE_PDF_STAGES 1
#include "Pdf.hpp"
#include "Data.hpp"
static void save(const Path& file,std::string_view s){
    std::ofstream f(file,std::ios::binary);f.write(s.data(),s.size());
    if(!f)throw std::runtime_error("Test output error");
}
static const struct Sample{const char* key;const char* kind;const char* fields;} samples[]={
 {"letter","工作联系函",R"json({"subject":"关于示例花园公共设施检查的函","to":"示例中心","date":"2026-10-08","seq":"012","body":"请核对现场情况。\n一、检查事项\n请安排复核并提供记录。","embed":"1"})json"},
 {"daily","户内整改日报",R"json({"daily.project":"示例项目","daily.homes":"1111","daily.total":"12331","daily.closed":"123","daily.full":"50","daily.month":"12","daily.day":"13","embed":"0"})json"},
 {"lift","电梯月度维保安排表",R"json({"sheet.year":"2026","sheet.month":"12","sheet.entries.0.days":"28,14","sheet.entries.0.area":"1栋4台","sheet.entries.0.workers":"测试人员","sheet.company":"示例维保单位","sheet.scope":"园区电梯","sheet.issuer":"示例服务中心","sheet.day":"2026-11-25","sheet.access":"通行情况另行通知。","embed":"0"})json"}
};
#include "DisplayTest.hpp"
static void verifyMetrics(){
    DeviceContext context;
    TypefaceCache fonts;
    for(int face=0;face<2;face++){
        auto dc=context.dc;
        auto old=SelectObject(dc,fonts.get(1000,face));
        const auto& metrics=NominalMetrics::at(face);
        Text chars;
        for(int i=32;i<65535;i++){
            if(i>=0xd800&&i<=0xdfff)continue;
            if(metrics.read(wchar_t(i)).glyph)chars.push_back(wchar_t(i));
        }
        if(chars.size()<7000)throw std::runtime_error("Too few glyphs");
        std::vector<WORD> result(chars.size());
        if(GetGlyphIndicesW(dc,chars.data(),int(chars.size()),result.data(),GGI_MARK_NONEXISTING_GLYPHS)==GDI_ERROR)
            throw std::runtime_error("No GDI reference");
        size_t checked=0;
        for(size_t i=0;i<chars.size();++i){
            auto code=chars[i];
            auto record=metrics.read(code);
            if(result[i]!=record.glyph)throw std::runtime_error("Nominal glyph mismatch at "+std::to_string(code));
            if(i%337==0||(code>0x4e00&&code<0x4e40)){
                int width=0;
                if(!GetCharWidthI(dc,record.glyph,1,nullptr,&width)||abs(width-record.advance)>1)
                    throw std::runtime_error("Advance mismatch at "+std::to_string(code));
                checked++;
            }
        }
        SelectObject(dc,old);
        std::printf("Font %d: verified %zu glyph identities and %zu advances against Windows\n",face,chars.size(),checked);
    }
}
static void testCatalog(Engine& engine){
    verifyMetrics();
    testRedraw();testWorkers(engine);
    engine.call("init",samples[0].kind);
    engine.call("set",samples[0].fields);
    engine.call("set",R"json({"body":"甲〇爨乙🌲<&收尾","embed":"0"})json");
    engine.call("mark",R"json(["body",1,4,"color"])json");
    engine.call("preview");
    const auto exact=std::find_if(engine.commands.begin(),engine.commands.end(),[](const Command& row){
        return row.size()==15 && row[0]==L"p" && row[1]==L"甲〇爨乙🌲<&收尾" && row[2]==L"14" &&
               row[3]==L"520" && row[14]==L"1 4 0 C00000";
    });
    if(exact==engine.commands.end())throw std::runtime_error("UTF-16 command or mark offset mismatch");
    auto owned=engine.docx();
    const auto hash=storage::sha256(owned.data(),owned.size());
    engine.call("set",R"json({"body":"另一个版本"})json");
    auto newer=engine.docx();
    if(storage::sha256(owned.data(),owned.size())!=hash || storage::sha256(newer.data(),newer.size())==hash)
        throw std::runtime_error("ZIP borrowed memory was mutated");

    Engine background;
    engine.call("list");
    const auto catalog=engine.commands;
    engine.call("init","户内整改日报");
    engine.call("append","paste:urgentUnits\n1.A-601（3条）：示例甲。\n2、B-701（1条）：示例乙。");
    engine.call("append","commonTrades");
    engine.call("set",R"json({"daily.trades.0.area":"B1","daily.trades.0.pending":"表面待复查","daily.trades.0.count":"2"})json");
    engine.call("mark",R"json(["daily.urgentUnits.1.pending",0,2,"bold"])json");
    const auto dailyDraft=engine.call("draft");
    engine.call("load",dailyDraft);
    engine.call("preview");
    auto contains=[&](const Text& part){
        for(const auto& c:engine.commands)if(c.size()>1&&c[0]==L"p"&&c[1].find(part)!=Text::npos)return true;
        return false;
    };
    if(!contains(L"共2户、4条")||!contains(L"地坪漆（2条）｜B1")||!contains(L"七、下一步安排"))
        throw std::runtime_error("Daily detail preview lost a section");
    engine.call("append","remove:urgentUnits:0");
    const auto dailyChanged=engine.call("draft");
    if(dailyChanged.find("daily.urgentUnits.0.pending")==std::string::npos||dailyChanged.find("A-601")!=std::string::npos)
        throw std::runtime_error("Daily detail formatting was not moved");
    engine.call("load",dailyChanged);
    engine.call("preview");
    if(!contains(L"共1户、1条"))throw std::runtime_error("Daily subtotal did not change");

    if(catalog.size()<140)throw std::runtime_error("Template catalog unexpectedly small");
    size_t issues=0,count=0;
    PaperLayout layout;
    for(const auto& item:catalog){
        const auto key=utf8(item.at(1));
        try{
            engine.call("init",key);
            if(engine.commands.size()<2||engine.commands[0].at(1)!=item[1])throw std::runtime_error("No form controls");
            const auto draft=engine.call("draft");
            engine.call("load",draft);
            if(engine.commands[0].at(1)!=item[1])throw std::runtime_error("Template changed after restore");
            auto visible=engine.snapshot();
            engine.call("preview");
            background.call("compose",*visible);
            if(engine.commands!=background.commands)throw std::runtime_error("Background composition drift");
            auto book=layout.build(engine.commands);
            if(book.pages.empty())throw std::runtime_error("No native A4 sheet");
            if(!book.warning.empty())throw std::runtime_error(utf8(book.warning));
            for(auto& page:book.pages)for(auto& line:page){
                if(line.type!=Content::TextLine)continue;
                if(line.x<0||line.y<=0||line.y>book.height||line.x+line.w>book.width)
                    throw std::runtime_error("Text crosses the page boundary");
            }
            count++;
        }catch(const std::exception& e){
            issues++;std::fprintf(stderr,"Catalog %s: %s\n",key.c_str(),e.what());
        }
    }
    std::printf("Native catalog restore + layout %zu/%zu\n",count,catalog.size());
    if(issues)throw std::runtime_error("Catalog errors");
}
int main(int argc,char** argv){
    SetConsoleOutputCP(CP_UTF8);
    try{
        Imaging imaging;Fonts fonts;Engine engine;engine.call("list");
        if(argc==2&&std::string(argv[1])=="--catalog"){testCatalog(engine);return 0;}
        std::printf("Available native forms %zu\n",engine.commands.size());
        for(const auto& s:samples){
            auto start=GetTickCount64();
            auto a=Meter::now();
            engine.call("init",s.kind);engine.call("set",s.fields);
            engine.call("preview");
            if(engine.commands.empty()||engine.commands.front()[0]!=L"page")throw std::runtime_error("missing preview");
            auto b=Meter::now();
            const auto book=PaperLayout().build(engine.commands);
            auto c=Meter::now();
            auto pdf=paperpdf::Writer().render(book);
            auto d=Meter::now();
            save(std::string(s.key)+".pdf",pdf);
            std::printf("STAGES %s model=%.2f layout=%.2f pdf=%.2f save=%.2f ms\n",
                        s.key,elapsed(a,b),elapsed(b,c),elapsed(c,d),elapsed(d,Meter::now()));
            std::printf("Native PDF %s: %zu bytes, %zu pages, %llu ms\n",s.key,pdf.size(),book.pages.size(),GetTickCount64()-start);
            start=GetTickCount64();
            std::string title=engine.call("review");
            save(std::string(s.key)+".json",engine.call("draft"));
            auto file=engine.docx();
            static_assert(!std::is_copy_constructible_v<CompletedZip>);
            if(file.size()<22||file.data()[0]!='P'||file.data()[1]!='K')throw std::runtime_error("ZIP ownership");
            save(std::string(s.key)+".docx",std::string_view((const char*)file.data(),file.size()));
            std::printf("Native DOCX %s: %zu bytes, %llu ms\n",s.key,file.size(),GetTickCount64()-start);
        }
        auto path=std::filesystem::current_path()/L"records-test";
        std::filesystem::create_directories(path);
        const auto out=path/L"target.pdf";
        storage::put(out,"prior");
        auto expected=storage::State(out);
        storage::put(out,"another editor");
        bool conflict=false;
        auto body=storage::read(L"daily.pdf");
        auto draft=storage::read(L"daily.json");
        try{storage::commit(path,out,expected,draft,"{}",(const uint8_t*)body.data(),body.size(),true);}
        catch(const std::exception&){conflict=true;}
        if(!conflict||storage::read(out)!="another editor"||!std::filesystem::is_empty(path/L"Records"))
            throw std::runtime_error("Changed file overwritten");
        auto record=storage::commit(path,out,storage::State(out),draft,"{}",(const uint8_t*)body.data(),body.size(),true);
        if(storage::read(record/L"输出.pdf")!=body||storage::read(out)!=body||storage::read(record/L"文稿.json")!=draft||
           storage::read(record/L"登记.json").find(storage::sha256(body.data(),body.size()))==std::string::npos)
            throw std::runtime_error("Archiving failure");
        std::printf("Archive integrity and changed-destination checks passed\n");
        return 0;
    }catch(const std::exception& e){std::fprintf(stderr,"Native test: %s\n",e.what());return 1;}
}
