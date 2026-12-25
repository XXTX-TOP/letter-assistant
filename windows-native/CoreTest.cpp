#include <chrono>
using Meter=std::chrono::steady_clock;
static double elapsed(Meter::time_point a,Meter::time_point b){
    return std::chrono::duration<double,std::milli>(b-a).count();
}
#define MEASURE_PDF_STAGES 1
#include "Pdf.hpp"
#include "Data.hpp"
#include "Records.hpp"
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
#include "NoticeTest.hpp"
#include "PeerRoom.hpp"
static void testCompletion(Engine& engine){
    engine.call("init","工作联系函");engine.call("set",R"json({"body":"合成原稿。","embed":"0"})json");
    const auto before=engine.snapshot();
    auto one=[&](const Text& input,const Command& expected){
        engine.call("completion",std::string("{\"prefix\":")+quote(input)+"}");
        if(engine.commands!=Commands{expected}||engine.snapshot()!=before||engine.call("draft")!=*before)
            throw std::runtime_error("Shared candidate contract mismatch or modified draft");
    };
    one(L"消",{L"completion",L"word",L"防",L"4",L"防",L"除",L"耗",L"毒"});
    one(L"集水井现场检查水",{L"completion",L"word",L"泵",L"5",L"泵",L"表",L"管",L"井",L"位"});
    one(L"系统管",{L"completion",L"general-shared",L"理",L"3",L"理",L"理文件",L"理模式"});
    one(L"中央控制",{L"completion",L"general-choices",L"",L"2",L"室",L"盘"});
    one(L"绩效考核制",{L"completion",L"general",L"度",L"1",L"度"});
    one(L"止回",{L"completion",L"general",L"阀",L"1",L"阀"});
    one(L"变频恒压供水",{L"completion",L"general",L"机组",L"1",L"机组"});
    one(L"底坑积水，需电梯",{L"completion",L"word",L"底坑",L"5",L"底坑",L"井道",L"维保",L"调试",L"设备"});
    one(L"馈",{L"completion",L"general-choices",L"",L"2",L"电",L"线"});
    one(L"拟核对交接事项，值守交接",{L"completion",L"general",L"清单",L"1",L"清单"});
    one(L"保养计划与门机参数，核查电梯",{L"completion",L"dictionary",L"井道",L"5",L"井道",L"维保",L"调试",L"设备",L"机房"});
    // Fixed fourth-batch terms must reach the same actual native RCDATA
    // QuickJS host, without mutating the active document or entering learning.
    one(L"现场核查，电能计量回",{L"completion",L"general",L"路",L"1",L"路"});
    one(L"请协助核对相关设备计量及运行记",{L"completion",L"dictionary",L"录。",L"1",L"录。"});
    one(L"风量平衡调",{L"completion",L"general",L"节",L"1",L"节"});
    one(L"合同约定事",{L"completion",L"general",L"项",L"1",L"项"});
    for(const auto& prefix:{L"现场核查，电能计量回",L"合同约定事",L"请协助核对相关设备计量及运行记"}){
        engine.call("completionLearningRows",std::string("{\"prefix\":")+quote(prefix)+"}");
        if(!engine.commands.empty()||engine.snapshot()!=before)
            throw std::runtime_error("Compact vocabulary incorrectly entered native history");
    }
    std::printf("PASS native compact 967 catalogue fourth-batch word and phrase queries; no document or history mutation\n");
    // Fifth/sixth fixed public word/phrase cases in the actual native host.
    one(L"固定资产卡",{L"completion",L"general",L"片",L"1",L"片"});
    one(L"审批权限",{L"completion",L"general-choices",L"",L"2",L"划分",L"清单"});
    one(L"请协助明确相关资料的提供范围及交接方",{L"completion",L"dictionary",L"式。",L"1",L"式。"});
    one(L"现场核查，浮球液位开",{L"completion",L"general",L"关",L"1",L"关"});
    one(L"加压送风",{L"completion",L"general-choices",L"",L"2",L"口",L"机"});
    one(L"未取得检测结论前不宜直接认定故障原",{L"completion",L"dictionary",L"因。",L"1",L"因。"});
    for(const auto& prefix:{L"固定资产卡",L"审批权限",L"现场核查，浮球液位开",L"加压送风",L"未取得检测结论前不宜直接认定故障原"}){
        engine.call("completionLearningRows",std::string("{\"prefix\":")+quote(prefix)+"}");
        if(!engine.commands.empty()||engine.snapshot()!=before)
            throw std::runtime_error("Expanded native vocabulary incorrectly entered history");
    }
    std::printf("PASS native compact 1380 word, phrase, ambiguous and factual-boundary queries; no document or history mutation\n");
    // Seventh-batch exact new public terminology, ambiguity and a
    // non-asserting handover sentence in the actual native engine.
    one(L"请将相关处理情况",{L"completion",L"dictionary",L"书面反馈。",L"1",L"书面反馈。"});
    one(L"现场核查，门锁锁舌卡",{L"completion",L"general",L"滞",L"1",L"滞"});
    one(L"公区墙面",{L"completion",L"general-choices",L"",L"2",L"保护",L"污染"});
    one(L"请协助确认相关资料是否具备正式移交条",{L"completion",L"dictionary",L"件。",L"1",L"件。"});
    for(const auto& prefix:{L"现场核查，门锁锁舌卡",L"公区墙面",L"请协助确认相关资料是否具备正式移交条"}){
        engine.call("completionLearningRows",std::string("{\"prefix\":")+quote(prefix)+"}");
        if(!engine.commands.empty()||engine.snapshot()!=before)
            throw std::runtime_error("Seventh native vocabulary incorrectly entered history");
    }
    std::printf("PASS native compact 1692 seventh-batch term, ambiguous and handover phrase; no document/history mutation\n");
    // Exact authored eighth-batch words and explicit ambiguity in real QuickJS.
    one(L"实验室设备台",{L"completion",L"general",L"账",L"1",L"账"});
    one(L"办公设备",{L"completion",L"general-choices",L"",L"3",L"报废",L"调拨",L"领用"});
    for(const auto& prefix:{L"实验室设备台",L"办公设备"}){
        engine.call("completionLearningRows",std::string("{\"prefix\":")+quote(prefix)+"}");
        if(!engine.commands.empty()||engine.snapshot()!=before)
            throw std::runtime_error("Eighth native vocabulary incorrectly entered history");
    }
    std::printf("PASS native compact 1867 eighth-batch education and explicit choices; no document/history mutation\n");
    // Fixed ninth/tenth authored records and exact prior choices in real QuickJS.
    one(L"档案归还登",{L"completion",L"general",L"记",L"1",L"记"});
    one(L"烦请协助核实有关档案资料的保存及移交条",{L"completion",L"dictionary",L"件。",L"1",L"件。"});
    one(L"水泵出水",{L"completion",L"general",L"管",L"1",L"管"});
    one(L"质量抽查点",{L"completion",L"general",L"位",L"1",L"位"});
    one(L"议案审议",{L"completion",L"general-choices",L"",L"2",L"意见",L"程序"});
    one(L"烦请协助核对有关检验记录及对应设备资",{L"completion",L"dictionary",L"料。",L"1",L"料。"});
    one(L"会议纪要",{L"completion",L"general",L"核对",L"1",L"核对"});
    for(const auto& prefix:{L"档案归还登",L"烦请协助核实有关档案资料的保存及移交条",L"水泵出水",L"质量抽查点",L"议案审议",L"烦请协助核对有关检验记录及对应设备资",L"会议纪要"}){
        engine.call("completionLearningRows",std::string("{\"prefix\":")+quote(prefix)+"}");
        if(!engine.commands.empty()||engine.snapshot()!=before)
            throw std::runtime_error("Ninth/tenth native vocabulary incorrectly entered history");
    }
    std::printf("PASS native compact 2201 ninth/tenth archive, quality, explicit choices and previous defaults; no document/history mutation\n");
    // Exact final two reviewed batches, including no-default choices and a
    // shared suffix, all without history admission or draft write.
    one(L"幕墙胶缝开",{L"completion",L"general",L"裂",L"1",L"裂"});
    one(L"车道反",{L"completion",L"general-shared",L"光",L"2",L"光道钉",L"光镜"});
    one(L"承接查验",{L"completion",L"general-choices",L"",L"4",L"点位",L"签认",L"范围",L"资料"});
    one(L"烦请协助核对有关复验点位与原整改记",{L"completion",L"dictionary",L"录。",L"1",L"录。"});
    one(L"隔油池清",{L"completion",L"general",L"掏",L"1",L"掏"});
    one(L"回风口",{L"completion",L"general-choices",L"",L"2",L"积灰",L"遮挡"});
    one(L"烦请协助明确相关管线的现场核查及配合方",{L"completion",L"dictionary",L"式。",L"1",L"式。"});
    one(L"温湿度记",{L"completion",L"general",L"录",L"1",L"录"});
    for(const auto& prefix:{L"幕墙胶缝开",L"车道反",L"承接查验",L"烦请协助核对有关复验点位与原整改记",L"隔油池清",L"回风口",L"烦请协助明确相关管线的现场核查及配合方",L"温湿度记"}){
        engine.call("completionLearningRows",std::string("{\"prefix\":")+quote(prefix)+"}");
        if(!engine.commands.empty()||engine.snapshot()!=before)
            throw std::runtime_error("Eleventh/twelfth native vocabulary incorrectly entered history");
    }
    std::printf("PASS native compact 2507 final facility, shared/explicit choices and old defaults; no document/history mutation\n");
    for(const auto& denied:{L"请将相关处理情况及后续安排及",L"有关事项：请将相关处理情况及后续安排及",L"请将相关处理情况及后续安排及时反馈。",L"幕墙胶缝开裂",L"姓名：幕墙胶缝开",L"未核实实际情况，暂不作结论。",L"隔油池清掏",L"姓名：隔油池清",L"目前尚未取得专业检测意见。",L"档案归还登记",L"姓名：档案归还登",L"质量抽查点位",L"姓名：质量抽查点",L"实验室设备台账",L"姓名：实验室设备台",L"门锁锁舌卡滞",L"姓名：门锁锁舌卡",L"固定资产卡片",L"账号密码：固定资产卡",L"姓名：浮球液位开",L"风量平衡",L"合同约定",L"账号密码：电能计量回",L"账号密码馈",L"施工方案交底",L"姓名系统管",L"账号密码中央控制",L"2027电力系",L"系统管理",L"检查门",L"甲\n消防"}){
        engine.call("completion",std::string("{\"prefix\":")+quote(denied)+"}");
        if(!engine.commands.empty()||engine.snapshot()!=before)throw std::runtime_error("Unsafe native candidate");
    }
    engine.call("completion",R"json({"prefix":"消","action":"send"})json");
    if(!engine.commands.empty()||engine.snapshot()!=before)throw std::runtime_error("Non-candidate request accepted");
    std::printf("PASS native QuickJS shared dictionary, engineering order, common/choices, private boundaries and immutable draft\n");
}
static void testPeerState(Engine& engine){
    for(const auto* phase:{L"connecting",L"waiting",L"confirm",L"offline",L"ended"}){
        const peers::Progress guest{L"guest",phase};
        if(!guest.exportIssue(false,false,false)||!guest.exportIssue(true,false,false))
            throw std::runtime_error("Export permitted before the shared version was verified");
    }
    const peers::Progress ready{L"guest",L"online"};
    if(!ready.exportIssue(false,false,false)||!ready.exportIssue(true,true,false)||
       !ready.exportIssue(true,false,true)||ready.exportIssue(true,false,false)||
       !peers::Progress{L"host",L"offline"}.exportIssue(true,false,false)||
       peers::Progress{L"host",L"host"}.exportIssue(true,false,false)||
       peers::Progress{L"browse",L"browse"}.exportIssue(false,false,false)||
       peers::Progress{}.exportIssue(false,false,false))
        throw std::runtime_error("Wrong export state after reconnect, local edits or exit");
    engine.call("init",samples[0].kind);
    engine.call("set",samples[0].fields);
    const auto local=engine.snapshot();
    engine.call("peerEvent",R"json({"event":"status","mode":"guest","phase":"offline","room":"111222","serial":3,
        "self":{"name":"示例","id":"aabbccdd"},"people":[],"rooms":[],"pending":[],"dirty":true,"rev":5,"in":0,"out":0,
        "choiceKey":"review","conflicts":[{"field":"正文","local":"甲","remote":"乙"},{"field":"日期","local":"今","remote":"明"}]})json");
    const auto& state=engine.commands.at(0);
    if(state.at(1).find(L"已离线")==Text::npos||state.at(3)!=L"offline"||state.at(5)!=L"3"||state.at(6)!=L"1"||
       engine.commands.at(2).at(7)!=LR"json({"cmd":"resolve","key":"review","choice":"remote","index":1})json")
        throw std::runtime_error("Offline conflict lost its revision or selected row");
    engine.call("peerEvent",R"json({"event":"change","entry":{"own":false,"actor":{"name":"示例","id":"1234abcd"},
        "first":5,"last":6,"changes":[{"name":"正文"}]}})json");
    const auto& notice=engine.commands.at(0).at(1);
    if(notice.find(L"1234ABCD")==Text::npos||notice.find(L"版本 5–6")==Text::npos||local!=engine.snapshot()||*local!=engine.call("draft"))
        throw std::runtime_error("Change notice lost peer identity or changed the private draft");
}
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
// The synthetic character is in the bundled Song format-12 subtable only.
static void testExtendedText(){
    const auto& fang=NominalMetrics::at(0);
    const auto& song=NominalMetrics::at(1);
    if(fang.read(0x2f920).glyph||song.read(0x2f920).glyph!=17985||song.measure(L"甲爨乙",280)!=840)
        throw std::runtime_error("Unexpected supplementary metrics");
    const Text text=L"甲爨乙";
    int fit=0,edges[4]{};uint8_t face[4]{};
    if(!fang.line(text.data(),4,280,559,edges,fit,face)||fit!=1||
       !fang.line(text.data(),4,280,560,edges,fit,face)||fit!=3||edges[2]!=560||
       face[0]!=0||face[1]!=1||face[2]!=1)
        throw std::runtime_error("Split UTF-16 pair at line boundary");
    const Commands parts={
        {L"page",L"11906",L"16838",L"1200",L"1200",L"9506",L"15638",L"0",L"0",L"Extended"},
        {L"p",text,L"14",L"520",L"left",L"0",L"0",L"0",L"0",L"0",L"0",L"161616",L"0",L"0",L"1 3 1 C00000"}};
    auto book=PaperLayout().build(parts);
    auto& rows=book.pages.at(0);
    if(rows.size()!=3||rows[0].font||rows[1].font!=1||rows[2].font||
       rows[1].text!=L"爨"||rows[1].w!=280||!rows[1].bold||rows[1].color!=RGB(192,0,0)||
       rows[0].text+rows[1].text+rows[2].text!=text||rows[2].x!=rows[0].x+560)
        throw std::runtime_error("Wrong fallback face, color or advance");
    TestSurface target;
    PaperPainter painter;
    painter.draw(target.memory.dc,rows,0,0,.056);
    if(painter.glyphs.size()!=1||painter.glyphs[0]!=17985)throw std::runtime_error("GDI received UTF-16 halves");
    save(L"extended.pdf",paperpdf::Writer().render(book));
    rows[1].text=L"🌲";
    try{paperpdf::Writer().render(book);}
    catch(const std::exception& e){
        if(std::string(e.what()).find("U+1F332")!=std::string::npos)return;
        throw;
    }
    throw std::runtime_error("Missing glyph was not reported");
}
// Repeated real GDI draws, zoom changes, surrogate pairs and the uncached
// missing glyph path must match fresh rendering pixel-for-pixel.
static void testNominalPlanCache(){
    TestSurface target;
    PaperPainter cached;
    const Page shapes={
        {Content::TextLine,100,600,2600,280,L"常用字段测试",0},
        {Content::TextLine,100,1200,2600,320,L"甲爨乙",1,true},
        {Content::TextLine,100,1800,2600,300,L"甲爨乙",0},
        {Content::TextLine,100,2400,2600,300,L"常用字段测试",1}
    };
    auto render=[&](PaperPainter& painter,double scale){
        fillRect(target.memory.dc,{0,0,TestSurface::width,TestSurface::height},RGB(255,255,255));
        painter.draw(target.memory.dc,shapes,0,0,scale);GdiFlush();
        const auto* ptr=static_cast<const uint8_t*>(target.data);
        Bytes out(ptr,ptr+TestSurface::width*TestSurface::height*4);
        for(size_t i=3;i<out.size();i+=4)out[i]=0;
        return out;
    };
    const auto cold=render(cached,.056);
    if(cached.plans.size()!=3||cached.planHits||cached.plans.count({0,L"甲爨乙"}))
        throw std::runtime_error("Glyph cache admitted GDI fallback or lost bundled plans");
    const auto warm=render(cached,.056);
    if(cold!=warm||cached.planHits!=3)throw std::runtime_error("Cached glyph pixels or hits differ");
    PaperPainter fresh;
    if(render(cached,.073)!=render(fresh,.073)||cached.planHits!=6)
        throw std::runtime_error("Nominal pixel advances reused incorrectly after zoom");
    if(cached.glyphs.empty())throw std::runtime_error("Supplementary glyph plan was lost");
    const Page huge={{Content::TextLine,100,100,2600,280,Text(PaperPainter::maxPlanUnits+1,L'甲'),0}};
    cached.draw(target.memory.dc,huge,0,0,.056);
    if(cached.plans.size()!=3)throw std::runtime_error("Oversized key retained");
    for(size_t i=0;i<PaperPainter::maxPlans+16;i++){
        const Page line={{Content::TextLine,100,600,2600,280,L"字段"+std::to_wstring(i),0}};
        cached.draw(target.memory.dc,line,0,0,.056);
    }
    if(cached.plans.size()!=PaperPainter::maxPlans)throw std::runtime_error("Nominal plan cache is unbounded");
    cached.clearPlans();
    if(!cached.plans.empty()||cached.planHits||!cached.glyphs.empty()||!cached.dx.empty())
        throw std::runtime_error("Previous document glyph plans retained");
    // Record same-machine repeated paint timings as diagnostic, without a
    // flaky speed assertion. The hit count and exact pixels above are gates.
    PaperPainter measured;
    constexpr int turns=60;
    const auto start=Meter::now();
    for(int i=0;i<turns;i++){measured.clearPlans();measured.draw(target.memory.dc,shapes,0,0,.056);}
    GdiFlush();const auto end=Meter::now();
    measured.clearPlans();measured.draw(target.memory.dc,shapes,0,0,.056);
    const auto warmed=Meter::now();
    for(int i=0;i<turns;i++)measured.draw(target.memory.dc,shapes,0,0,.056);
    GdiFlush();const auto finish=Meter::now();
    if(measured.planHits!=size_t(turns*3))throw std::runtime_error("Warm benchmark missed nominal glyph plans");
    std::printf("Nominal glyph plans: %zu hits, pixels match, 60 paints cold %.2f ms warm %.2f ms\n",measured.planHits,elapsed(start,end),elapsed(warmed,finish));
}
static void testCatalog(Engine& engine){
    verifyMetrics();testExtendedText();testNominalPlanCache();
    testRedraw();testWorkers(engine);
    testPeerState(engine);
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
    engine.call("append","paste:workRates\n施工单位甲\t强电\t10\t8\n施工单位甲\t弱电\t2\t1");
    engine.call("set",R"json({"daily.soldTotal":"12","daily.soldClosed":"9","daily.unsoldTotal":"8","daily.unsoldClosed":"4","daily.urgentHomes":"5","daily.urgentFull":"2","daily.urgentTotal":"10","daily.urgentClosed":"6"})json");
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
    if(!contains(L"整体销项率65%")||!contains(L"加急销项率60%")||!contains(L"加急销户率40%")||
       !contains(L"小计")||!contains(L"施工单位甲")||!contains(L"80%")||!contains(L"75%")||!contains(L"已售房源：累计12条")||!contains(L"未售房源：累计8条"))
        throw std::runtime_error("Daily rate groups or subtotal were not rendered");
    engine.call("append","remove:workRates:1");
    engine.call("append","remove:urgentUnits:0");
    const auto dailyChanged=engine.call("draft");
    if(dailyChanged.find("daily.urgentUnits.0.pending")==std::string::npos||dailyChanged.find("A-601")!=std::string::npos)
        throw std::runtime_error("Daily detail formatting was not moved");
    engine.call("load",dailyChanged);
    engine.call("preview");
    if(!contains(L"共1户、1条"))throw std::runtime_error("Daily subtotal did not change");

    engine.call("init","承接查验及整改进度汇报");
    engine.call("set",R"json({"handover.project":"示例园区","handover.year":"2024","handover.month":"12","handover.day":"31","handover.total":"26","handover.closed":"6","handover.urgentTotal":"10","handover.urgentClosed":"6","handover.systems.2.detail":"核对调试单"})json");
    engine.call("append","handover:companies");
    engine.call("set",R"json({"handover.companies.3.name":"示例乙","handover.companies.3.count":"7"})json");
    engine.call("append","remove:handover:companies:1");
    engine.call("load",engine.call("draft"));
    engine.call("print");
    if(!contains(L"尚未销项20条")||!contains(L"问题销项率23.1%")||!contains(L"问题销项率60.0%")||
       !contains(L"占35.0%")||!contains(L"核对调试单"))throw std::runtime_error("Handover report detail or rate was lost");
    {
        const auto handoverFile=engine.docx();
        if(handoverFile.size()<22||memcmp(handoverFile.data(),"PK\003\004",4))
            throw std::runtime_error("Handover DOCX not generated");
    }
    engine.call("append","handover:nextDay");
    engine.call("preview");
    if(!contains(L"1月1日承接查验及整改进度汇报")||contains(L"核对调试单")||!contains(L"尚未销项20条"))
        throw std::runtime_error("Handover day transition failed");

    engine.call("init","工程整改进度汇报（集团版）");
    engine.call("append","handover:points");
    engine.call("set",R"json({"handover.project":"模拟园区","handover.department":"示例部门","handover.year":"2024","handover.month":"12","handover.day":"31","handover.total":"25","handover.closed":"5","handover.urgentHomes":"3","handover.urgentFull":"1","handover.points.5.location":"模拟西区","handover.points.5.result":"现场待复测"})json");
    engine.call("append","remove:handover:points:0");
    engine.call("load",engine.call("draft"));
    engine.call("print");
    if(!contains(L"20.0%")||!contains(L"33.3%")||!contains(L"模拟西区")||!contains(L"现场待复测")||
       !contains(L"13  承接查验资料移交"))throw std::runtime_error("Group report fields were lost");
    {
        size_t starts=0;
        bool head=false;
        for(const auto& op:engine.commands){
            if(!op.empty()&&op[0]==L"break")++starts;
            if(op.size()>5&&op[0]==L"head"&&op[1]==L"groupReport"&&op[5]==L"示例部门")head=true;
        }
        if(starts!=5||!head)throw std::runtime_error("Group report page breaks or head missing");
        const auto file=engine.docx();
        if(file.size()<22||memcmp(file.data(),"PK\003\004",4))throw std::runtime_error("Group report DOCX missing");
    }
    engine.call("append","handover:nextDay");
    engine.call("preview");
    if(!contains(L"截至1月1日")||!contains(L"模拟西区")||contains(L"现场待复测")||!contains(L"20.0%"))
        throw std::runtime_error("Group report day transition failed");

    engine.call("init","户内整改日报");
    const std::string ledger="问题编号\t房号\t销售状态\t是否加急\t施工单位\t工种\t销项状态\n"
        "issue-1\tA-01\t已售\t是\t甲公司\t弱电\t正式销项\n"
        "issue-2\tA栋01室\t已售\t否\t甲公司\t强电\t已返单待复查\n"
        "issue-3\tB-02\t未售\t是\t乙公司\t门窗\t已销项";
    const auto beforeLedger=engine.snapshot();
    const auto plan=engine.call("ledgerReview",ledger);
    if(plan.find("销户率 50%")==std::string::npos||engine.snapshot()!=beforeLedger||engine.call("draft")!=*beforeLedger)
        throw std::runtime_error("Review changed the report or counted a partly closed home");
    engine.call("ledgerCancel");
    if(engine.snapshot()!=beforeLedger||engine.call("draft")!=*beforeLedger)throw std::runtime_error("Cancel changed the report");
    engine.call("ledgerReview",ledger);engine.call("ledgerApply");
    const auto grouped=engine.call("draft");
    if(engine.snapshot()==beforeLedger||*engine.snapshot()!=grouped)
        throw std::runtime_error("Stale daily report snapshot after ledger import");
    if(grouped.find("issue-1")!=std::string::npos||grouped.find("A-01")!=std::string::npos)
        throw std::runtime_error("Raw ledger data leaked into saved totals");
    engine.call("load",grouped);engine.call("preview");
    if(!contains(L"整体销项率66.67%")||!contains(L"加急销项率100%")||!contains(L"加急销户率50%")||!contains(L"甲公司"))
        throw std::runtime_error("Daily ledger grouping failed");

    engine.call("init","考核单");
    engine.call("set",R"json({"sheet.employeeId":"000231","sheet.department":"工程管理部","sheet.detail":"模拟核对"})json");
    engine.call("preview");
    if(!contains(L"000231")||!contains(L"（存根）")||!contains(L"（回执）")||contains(L"警告")||
       PaperLayout().build(engine.commands).pages.size()!=1)throw std::runtime_error("Assessment copies or placement");
    const auto file=storage::templateFile(L"示例 甲组.json");
    if(file!=Path(L"示例 甲组.模板.json")||file!=storage::templateFile(L"示例 甲组")||
       file!=storage::templateFile(L"示例 甲组.模板")||file!=storage::templateFile(file)||
       !storage::isTemplateFile(L"示例 甲组.模板.JSON")||storage::isTemplateFile(L"示例 甲组.json"))
        throw std::runtime_error("Shared template filename");
    const auto staffTemplate=engine.call("preset",storage::templateOptions(file,true));
    if(staffTemplate.find("示例 甲组")==std::string::npos||
       engine.call("preset",storage::templateOptions(file,false)).find("工程管理部")!=std::string::npos)
        throw std::runtime_error("Template name or department option");
    if(staffTemplate.find("000231")!=std::string::npos||staffTemplate.find("模拟核对")!=std::string::npos||
       staffTemplate.find("工程管理部")==std::string::npos)throw std::runtime_error("Shared template privacy");
    const auto filled=engine.call("draft");
    const auto priorStaff=engine.snapshot();
    bool rejected=false;
    try{engine.call("loadTemplate",filled);}catch(const std::exception&){rejected=true;}
    if(!rejected||engine.call("draft")!=filled)throw std::runtime_error("Draft accepted as a template");
    if(engine.call("loadTemplate",staffTemplate)!="preset")throw std::runtime_error("Shared template format");
    if(engine.snapshot()==priorStaff||*engine.snapshot()!=engine.call("draft")||
       engine.snapshot()->find("000231")!=std::string::npos)
        throw std::runtime_error("Stale personal data in the template snapshot");
    engine.call("preview");
    if(contains(L"000231")||!contains(L"工程管理部"))throw std::runtime_error("New assessment leaked old values");
    engine.call("init","警告通知书");
    engine.call("set",R"json({"sheet.level":"严重","sheet.times":"2"})json");
    engine.call("preview");
    if(!contains(L"严重（√）")||!contains(L"警告 2 次")||contains(L"000231"))
        throw std::runtime_error("Warning selection or identity leaked");

    engine.call("init","工作联系函");
    engine.call("set",R"json({"org":"示例总公司","branch":"示例分支","to":"示例主送","agent":"示例甲","receiver":"示例乙","seq":"246"})json");
    const auto contact=engine.call("preset",storage::templateOptions(file,true));
    const auto neutral=engine.call("preset",storage::templateOptions(file,false));
    if(engine.call("load",contact)!="preset")throw std::runtime_error("Legacy JSON template detection");
    const auto opened=engine.call("draft");
    for(auto v:{"示例总公司","示例分支","示例主送"})
        if(opened.find(v)==std::string::npos||neutral.find(v)!=std::string::npos)
            throw std::runtime_error("Shared template recipient or signature");
    for(auto v:{"示例甲","示例乙","\"seq\":\"246\""})
        if(contact.find(v)!=std::string::npos||opened.find(v)!=std::string::npos)
            throw std::runtime_error("Shared template sender, recipient contact or number leaked");

    engine.call("loadTemplate",neutral);
    const auto clean=engine.snapshot();
    for(auto v:{"\"org\":\"\"","\"branch\":\"\"","\"to\":\"\"","\"stem\":\"\""})
        if(clean->find(v)==std::string::npos)throw std::runtime_error("Neutral template restored old signing details");

    if(catalog.size()<140)throw std::runtime_error("Template catalog unexpectedly small");
    size_t issues=0,count=0;
    PaperLayout layout;
    for(const auto& item:catalog){
        const auto key=utf8(item.at(1));
        try{
            engine.call("init",key);
            if(engine.commands.size()<2||engine.commands[0].at(1)!=item[1])throw std::runtime_error("No form controls");
            const auto draft=engine.call("draft");
            engine.call("load",engine.call("preset"));
            if(engine.commands[0].at(1)!=item[1])throw std::runtime_error("Template changed after opening shared preset");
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
static void testRecords(Engine& reader,const Path& root){
    std::filesystem::create_directories(root);
    const auto base=root/L"Records",out=root/L"sample.docx";
    const std::string meta=R"json({"kind":"工作联系函","title":"合成标题","number":"BF-017","room":"5-704","project":"紫樾府"})json";
    const auto dir=storage::commit(root,out,storage::State(out),"{}",meta,(const uint8_t*)"sample",6,false);
    const auto manifest=storage::read(dir/L"登记.json");
    const auto invalid=base/(storage::stamp()+L" "+storage::id());
    std::filesystem::create_directory(invalid);
    storage::put(invalid/L"登记.json",manifest); // mismatch, despite valid JSON
    storage::put(invalid/L"输出.docx","sample");storage::put(invalid/L"文稿.json","{}");
    std::filesystem::create_directory(base/L"未完成");
    std::filesystem::create_directory(root/L"Staging"/L"处理中");
    std::atomic_bool stop=false;
    records::Index view;view.read(base,reader,stop);
    if(view.skipped!=2||view.rows.size()!=1)throw std::runtime_error("Unpublished archive listed");
    const auto& row=view.rows.front();
    const auto date=row.time.substr(0,10);
    if(!row.matches(records::fold(L"ＢＦ-017"),L"紫境雅苑",L"工作联系函",date,date)||
        !row.matches(L"5-704",L"",L"",L"",L"")||row.matches(L"",L"",L"整改通知书",L"",L"")||
        row.matches(L"",L"",L"",L"9999-01-01",L"")||row.matches(L"",L"",L"",L"",L"2001-01-01")||
        records::validDate(L"2026-02-29")||!records::validDate(L"2028-02-29"))
        throw std::runtime_error("Native register filters");
    using records::Verification;
    if(row.verify(base,stop)!=Verification::Matched)throw std::runtime_error("Valid record rejected");
    storage::put(dir/L"输出.docx","tamper"); // Same length as the saved file.
    if(row.verify(base,stop)!=Verification::Changed)throw std::runtime_error("Replaced output not detected");
    auto verifyCurrent=[&]{
        records::Index current;current.read(base,reader,stop);
        return current.rows.at(0).verify(base,stop);
    };
    if(verifyCurrent()!=Verification::OutputMismatch)throw std::runtime_error("Equal-length output damage missed");
    storage::put(dir/L"文稿.json","[]");
    if(verifyCurrent()!=Verification::BothMismatch)throw std::runtime_error("Both files changed");
    storage::put(dir/L"输出.docx","sample");
    if(verifyCurrent()!=Verification::DraftMismatch)throw std::runtime_error("Equal-length draft damage missed");
    storage::put(dir/L"文稿.json","{}");
    if(verifyCurrent()!=Verification::Matched)throw std::runtime_error("Restored content not recognized");
    storage::Sha256 chunks;
    chunks.update("a",1);chunks.update("bc",2);
    if(chunks.finish()!="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
        throw std::runtime_error("Incremental digest mismatch");
    auto changed=manifest;
    changed.replace(changed.find("\"saved\""),7,"\"pending\"");
    storage::put(dir/L"登记.json",changed);
    records::Index pending;pending.read(base,reader,stop);
    if(!pending.rows.empty()||row.intact(base))throw std::runtime_error("Pending or stale record accepted");
    storage::put(dir/L"登记.json",manifest);
    storage::put(dir/L"输出.docx","wrong size");
    records::Index mismatch;mismatch.read(base,reader,stop);
    if(!mismatch.rows.empty())throw std::runtime_error("Mismatched archived output listed");
}
int main(int argc,char** argv){
    SetConsoleOutputCP(CP_UTF8);
    try{
        Imaging imaging;Fonts fonts;Engine engine;engine.call("list");
        if(argc==2&&std::string(argv[1])=="--catalog"){testCatalog(engine);return 0;}
        std::printf("Available native forms %zu\n",engine.commands.size());
        testCompletion(engine);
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
            const auto metadata=engine.call("review");
            save(std::string(s.key)+".json",engine.call("draft"));
            const auto encodeStart=Meter::now();
            const auto file=engine.docx();
            const auto encodeEnd=Meter::now();
            static_assert(!std::is_copy_constructible_v<CompletedZip>);
            if(file.size()<22||memcmp(file.data(),"PK\003\004",4))
                throw std::runtime_error("Detached DOCX buffer");
            save(std::string(s.key)+".docx",{(const char*)file.data(),file.size()});
            std::printf("STAGES DOCX %s build=%.2f save=%.2f ms\n",s.key,elapsed(encodeStart,encodeEnd),elapsed(encodeEnd,Meter::now()));
            std::printf("Native DOCX %s: %zu bytes, %llu ms\n",s.key,file.size(),GetTickCount64()-start);
            const auto copy=engine.snapshot();
            if(engine.call("prepareFile",*copy)!=metadata)throw std::runtime_error("Export metadata mismatch");
        }
        testNoticeHeader(engine);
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
        if(!conflict||storage::read(out)!="another editor"||!std::filesystem::is_empty(path/L"Records")||
           !std::filesystem::is_empty(path/L"Staging"))
            throw std::runtime_error("Changed file overwritten");
        auto record=storage::commit(path,out,storage::State(out),draft,"{}",(const uint8_t*)body.data(),body.size(),true);
        if(storage::read(record/L"输出.pdf")!=body||storage::read(out)!=body||storage::read(record/L"文稿.json")!=draft||
           storage::read(record/L"登记.json").find(storage::sha256(body.data(),body.size()))==std::string::npos)
            throw std::runtime_error("Archiving failure");
        if(std::filesystem::exists(record/L"登记.tmp")||!std::filesystem::is_empty(path/L"Staging"))
            throw std::runtime_error("An archived export left an unconfirmed manifest");
        for(const auto* name:{L"Drafts",L"History",L"Records",L"Staging"}){
            auto dir=path/name;
            std::filesystem::create_directories(dir);
            bool protectedDir=false;
            try{storage::checkUserPath(path,dir/L"新文稿.json");}
            catch(const std::runtime_error&){protectedDir=true;}
            if(!protectedDir)throw std::runtime_error("Save As allowed in private storage");
        }
        // Both windows opened the same empty slot. Simulate a stale writer,
        // then a writer that encounters an active cross-process lock.
        const auto primary=path/L"Drafts"/L"双窗口.json",copies=path/L"History";
        storage::DraftTarget owner(primary,copies),stale(primary,copies);
        owner.save("first");
        stale.save("second");
        const auto branch=stale.copy();
        if(branch.empty()||storage::read(primary)!="first"||storage::read(branch)!="second")
            throw std::runtime_error("Stale editor replaced the current autosave");
        owner.save("updated");stale.save("alternate");
        if(stale.copy()!=branch||storage::read(primary)!="updated"||storage::read(branch)!="alternate")
            throw std::runtime_error("Parallel drafts did not advance independently");
        storage::DraftTarget busy(primary,copies);
        const auto gate=primary.wstring()+L".lock";
        HANDLE held=CreateFileW(gate.c_str(),GENERIC_WRITE,0,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_HIDDEN,nullptr);
        if(held==INVALID_HANDLE_VALUE)throw std::runtime_error("Could not hold the synthetic editor lock");
        try{busy.save("during commit");}catch(...){CloseHandle(held);throw;}
        CloseHandle(held);
        if(busy.copy().empty()||storage::read(busy.copy())!="during commit"||storage::read(primary)!="updated")
            throw std::runtime_error("Concurrent editor replaced a draft being committed");
        // Similar names outside reserved folders are legitimate destinations.
        std::filesystem::create_directories(path/L"Records-copy");
        storage::checkUserPath(path,path/L"Records-copy"/L"文稿.json");
        auto archived=record/L"输出.pdf";
        bool protectedOutput=false;
        try{storage::commit(path,archived,storage::State(archived),draft,"{}",(const uint8_t*)"edit",4,true);}
        catch(const std::runtime_error&){protectedOutput=true;}
        if(!protectedOutput||storage::read(archived)!=body||!std::filesystem::is_empty(path/L"Staging"))
            throw std::runtime_error("Re-export replaced an archived file");
        testRecords(engine,path/L"query");
        std::printf("Archive integrity and changed-destination checks passed\n");
        return 0;
    }catch(const std::exception& e){std::fprintf(stderr,"Native test: %s\n",e.what());return 1;}
}
