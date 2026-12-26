#pragma once
#include "Engine.hpp"
#include "Metrics.hpp"
#include <set>
#include <future>

struct Imaging {
    ULONG_PTR token=0;
    Imaging(){
        Gdiplus::GdiplusStartupInput config{};
        if(Gdiplus::GdiplusStartup(&token,&config,nullptr)!=Gdiplus::Ok)
            throw std::runtime_error("图形引擎启动失败。");
    }
    ~Imaging(){Gdiplus::GdiplusShutdown(token);}
};
struct Fonts {
    HANDLE installed[2]{};
    Fonts(){
        auto policy=std::thread::hardware_concurrency()>1?std::launch::async:std::launch::deferred;
        auto second=std::async(policy,[]{return PackedFace(1).decode();});
        try{
            for(int i=0;i<2;i++){
                auto asset=i?second.get():PackedFace(0).decode();DWORD count=0;
                installed[i]=AddFontMemResourceEx(asset.data(),DWORD(asset.size()),nullptr,&count);
                if(!installed[i]||!count)throw std::runtime_error("无法加载内置字体。");
            }
        }catch(...){for(auto item:installed)if(item)RemoveFontMemResourceEx(item);throw;}
    }
    ~Fonts(){for(auto item:installed)if(item)RemoveFontMemResourceEx(item);}
};
struct TypefaceCache {
    std::map<std::tuple<int,int,bool>,HFONT> handles;
    HFONT get(int height,int face,bool bold=false){
        const auto key=std::make_tuple(height,face,bold);
        auto it=handles.find(key);
        if(it!=handles.end())return it->second;
        HFONT f=CreateFontW(-std::max(height,1),0,0,0,bold?FW_BOLD:FW_NORMAL,FALSE,FALSE,FALSE,DEFAULT_CHARSET,
                            OUT_TT_ONLY_PRECIS,CLIP_DEFAULT_PRECIS,ANTIALIASED_QUALITY,DEFAULT_PITCH,
                            face==1?L"Letter Song":L"Letter Fang");
        if(!f)throw std::runtime_error("无法创建排版字体。");
        handles[key]=f;return f;
    }
    void clear(){for(auto [_,font]:handles)DeleteObject(font);handles.clear();}
    ~TypefaceCache(){clear();}
};
inline COLORREF rgbValue(const Text& h){
    unsigned long n=wcstoul(h.c_str(),nullptr,16);
    return RGB((n>>16)&255,(n>>8)&255,n&255);
}
struct DeviceContext {
    HDC dc=CreateCompatibleDC(nullptr);
    ~DeviceContext(){if(dc)DeleteDC(dc);}
};
enum class Content{TextLine,Stroke,Box,Photo};
struct Shape {
    bool operator==(const Shape&)const=default;
    Content type=Content::TextLine;
    int x=0,y=0,w=0,h=0;
    Text text;
    int font=0;
    bool bold=false;
    COLORREF color=RGB(24,24,24);
};
using Page=std::vector<Shape>;
struct Book {
    int width=11906,height=16838;
    std::vector<Page> pages;
    Text title,status,warning;
    // Repeating header shapes reference these per-document images by side.
    std::map<int,Bytes> noticeImages;
};
struct StyleRun {int begin,end,bits;Text color;};
struct Paragraph {
    std::vector<StyleRun> marks;
    Text text,align;
    int size=280,leading=520,indent=0,before=0,after=0,left=0,face=0;
    bool bold=false,keep=false,underline=false;
    COLORREF color;
    explicit Paragraph(const Command& a){
        text=a.at(1);align=a.at(4);size=std::max(120,integer(_wtof(a.at(2).c_str())*20));
        leading=std::max(size,number(a.at(3)));
        indent=integer(_wtof(a.at(5).c_str())*size);
        before=number(a.at(6));after=number(a.at(7));left=number(a.at(8));
        bold=a.at(9)==L"1";face=number(a.at(10));color=rgbValue(a.at(11));
        keep=a.at(12)==L"1";underline=a.at(13)==L"1";
        if(a.size()>14&&!a[14].empty()){
            std::wistringstream all(a[14]);
            Text piece;
            while(std::getline(all,piece,L';')){
                std::wistringstream in(piece);StyleRun r{};
                if(!(in>>r.begin>>r.end>>r.bits>>r.color)||r.begin<0||r.end<=r.begin||size_t(r.end)>text.size())
                    throw std::runtime_error("文字格式越界，请重新选择。");
                marks.push_back(std::move(r));
            }
        }
    }
};
struct Cell {
    int span=1,down=1,left=0,width=0,content=0;
    bool skip=false,top=false;
    Text fill;
    Page shapes;
};
struct TableRow {int height;std::vector<Cell> cells;};
class PaperLayout {
    Book book;
    TypefaceCache fonts;
    DeviceContext dc;
    std::array<int,2048> edges;
    std::array<uint8_t,2048> selected;
    int l=0,t=0,w=0,bottom=0,y=0,art=0;
    int footer=1;
    bool groupReport=false;
    Text reportDepartment;
    Page heading;
    Page& current(){return book.pages.back();}
    void newPage(){
        if(book.pages.size()>=320)throw std::runtime_error("超过 320 页，请分册处理。");
        book.pages.emplace_back(heading);y=t;
        if(art==104)current().push_back({Content::Photo,0,0,book.width,book.height,{},104});

    }
    void reserve(int h){
        if(y>t&&y+h>bottom)newPage();
    }
    void stroke(Page& p,int x,int yy,int width,int height,COLORREF color=RGB(52,52,52)){
        Shape s{Content::Stroke,x,yy,width,height};s.color=color;p.push_back(std::move(s));
    }
    static bool closing(wchar_t ch){return wcschr(L"，。！？；：》）］】”’、,.:;",ch)!=nullptr;}
    static bool opening(wchar_t ch){return wcschr(L"（《【［“‘",ch)!=nullptr;}
    // Measurements in OOXML twips make pagination independent of window size,
    // monitor DPI, display zoom and the selected printer.
    void paragraph(const Paragraph& p,int x,int width,Page* table=nullptr,int* top=nullptr){
        const auto h=dc.dc;
        if(!h)throw std::runtime_error("无法获取排版设备。");
        HGDIOBJ old=nullptr;
        const auto& face=NominalMetrics::at(p.face);
        auto advance=[&](int n){if(table)*top+=n;else y+=n;};
        if(!table){
            const auto expected=std::count(p.text.begin(),p.text.end(),L'\n')+1;
            const int block=p.before+p.leading*(int(expected)+(p.keep?1:0));
            reserve(block<=bottom-t?block:p.before+p.leading);
        }
        advance(p.before);
        size_t at=0,style=0,lf=0;
        do{
            int inset=p.left+(at?0:p.indent);
            int room=std::max(p.size,width-inset);
            if(!at||at>lf){
                lf=p.text.find(L'\n',at);
                if(lf==Text::npos)lf=p.text.size();
            }
            auto end=std::min(lf,at+edges.size());
            if(end<lf&&IS_HIGH_SURROGATE(p.text[end-1])&&IS_LOW_SURROGATE(p.text[end]))--end;
            int count=int(end-at),fit=0;
            SIZE extent{};
            const auto start=p.text.data()+at;
            if(count){
                if(!face.line(start,count,p.size,room,edges.data(),fit,selected.data())){
                    if(!old)old=SelectObject(h,fonts.get(p.size,p.face,p.bold));
                    // The fallback needs just the next line and one lookahead.
                    // Avoid shaping 2,048 UTF-16 units again on every short line.
                    for(int span=std::min(count,96);;span=std::min(count,span*2)){
                        if(span<count&&IS_HIGH_SURROGATE(start[span-1])&&IS_LOW_SURROGATE(start[span]))++span;
                        if(!GetTextExtentExPointW(h,start,span,room,&fit,edges.data(),&extent)){
                            SelectObject(h,old);throw std::runtime_error("无法测量正文。");
                        }
                        if(span==count||fit<span)break;
                    }
                    // A single UTF-16 surrogate pair may exceed the measure.
                    if(fit<2){
                        int span=(count>1&&IS_HIGH_SURROGATE(start[0])&&IS_LOW_SURROGATE(start[1]))?2:1;
                        if(!GetTextExtentExPointW(h,start,span,INT_MAX,nullptr,edges.data(),&extent)){
                            SelectObject(h,old);throw std::runtime_error("无法测量字形。");
                        }
                    }
                    // The device measured this span as one shaped string.
                    std::fill_n(selected.data(),std::min(count,std::max(2,fit)),uint8_t(p.face));
                }
                fit=std::clamp(fit,1,count);
                if(at+fit<p.text.size()&&p.text[at+fit]!=L'\n'){
                    if(fit>1&&closing(start[fit]))--fit;
                    if(fit>1&&opening(start[fit-1]))--fit;
                    if(IS_HIGH_SURROGATE(start[fit-1])&&IS_LOW_SURROGATE(start[fit]))fit+=fit==1?1:-1;
                }
                extent.cx=edges[fit-1];
            }
            if(!table)reserve(p.leading);
            int yy=table?*top:y;
            int xx=x+inset+(p.align==L"center"?std::max(0,int(room-extent.cx)/2):p.align==L"right"?std::max(0,int(room-extent.cx)):0);
            if(fit){
                auto& target=table?*table:current();
                int baseline=yy+(p.leading-p.size)/2+integer(.86*p.size);
                int pos=int(at),last=pos+fit,used=0;
                while(pos<last){
                    while(style<p.marks.size()&&p.marks[style].end<=pos)++style;
                    int until=last,bits=0;COLORREF color=p.color;
                    if(style<p.marks.size()){
                        const auto& run=p.marks[style];
                        if(pos<run.begin)until=std::min(until,run.begin);
                        else{
                            until=std::min(until,run.end);bits=run.bits;
                            if(run.color!=L"-")color=rgbValue(run.color);
                        }
                    }
                    const int selectedFace=selected[pos-int(at)];
                    int boundary=pos+1;
                    while(boundary<until&&selected[boundary-int(at)]==selectedFace)++boundary;
                    until=boundary;
                    if(until<last&&IS_LOW_SURROGATE(p.text[until])&&IS_HIGH_SURROGATE(p.text[until-1]))++until;
                    SIZE edge=extent;
                    if(until!=last)edge.cx=edges[until-int(at)-1];
                    const bool bold=bool(bits&1)||(p.bold&&!(bits&4));
                    const int advance=int(edge.cx)-used;
                    target.push_back({Content::TextLine,xx+used,baseline,advance,p.size,p.text.substr(pos,until-pos),selectedFace,bold,color});
                    if(bits&2||(p.underline&&!(bits&8)))stroke(target,xx+used,baseline+p.size/9,advance,0,color);
                    used=edge.cx;pos=until;
                }
            }
            advance(p.leading);at+=fit;
            if(at==end&&at<p.text.size()&&p.text[at]==L'\n')++at;
        }while(at<p.text.size());
        advance(p.after);if(old)SelectObject(h,old);
    }
    void fixedText(const Text& text,int x,int baseline,int room,int size,int align,bool bold=false){
        if(text.empty()||room<=0)return;
        auto measured=NominalMetrics::at(1).measure(text,size);
        if(measured<0){
            auto original=SelectObject(dc.dc,fonts.get(size,1,bold));
            SIZE measure{};GetTextExtentPoint32W(dc.dc,text.c_str(),int(text.size()),&measure);
            SelectObject(dc.dc,original);measured=measure.cx;
        }
        const int span=std::min(room,measured);
        int start=x+(align==1?(room-span)/2:align==2?room-span:0);
        current().push_back({Content::TextLine,start,baseline,span,size,text,1,bold});
    }
    int storeFigure(int index,const Text& url){
        if(index<0||index>=notice::figureCount)throw std::runtime_error("附图数量超出限制。");
        const int id=notice::firstFigure+index;
        auto bytes=notice::figureBytes(utf8(url));
        notice::inspect(bytes,true);
        if(!book.noticeImages.emplace(id,std::move(bytes)).second)
            throw std::runtime_error("附图位置重复，请核对原稿。");
        return id;
    }
    void dispatchPhoto(const Command& a){
        const int width=number(a.at(2)),height=number(a.at(3)),line=number(a.at(4));
        if(width<1||width>w||height<1||line<height||line>bottom-y)
            throw std::runtime_error("附图尺寸或位置超出页面，请核对原稿。");
        const int id=storeFigure(number(a.at(1)),a.at(5));
        current().push_back({Content::Photo,l+(w-width)/2,y,width,height,{},id});
        y+=line;
    }
    // Match the Word writer's inline group. Measure the caption with the
    // same line breaker first, so it cannot be orphaned on the next page.
    void letterPhotos(const Commands& parts,size_t& i){
        const auto& a=parts.at(i);
        if(a.size()!=6&&a.size()!=9)throw std::runtime_error("联系函附图不完整。");
        int index=number(a[1]),span=0,height=0;
        constexpr int gap=120; // picDimensions reserves 6 pt between two pictures.
        Page row,caption;
        for(size_t j=3;j<a.size();j+=3){
            const int pw=number(a[j]),ph=number(a[j+1]);
            if(j>3)span+=gap;
            if(pw<1||pw>w-span||ph<1||ph>bottom-t)throw std::runtime_error("联系函附图尺寸异常。");
            row.push_back({Content::Photo,span,0,pw,ph,{},storeFigure(index++,a[j+2])});
            span+=pw;height=std::max(height,ph);
        }
        int textHeight=0;
        if(a[2]==L"1"){
            const auto& next=parts.at(++i);
            if(next.at(0)!=L"p")throw std::runtime_error("联系函图注位置异常。");
            paragraph(Paragraph(next),l,w,&caption,&textHeight);
        }
        const int line=50+height+height/10+40;
        if(line+textHeight>bottom-t)throw std::runtime_error("附图与图注超过一页，请缩短图注。");
        reserve(line+textHeight);
        for(auto& shape:row){
            shape.x+=l+(w-span)/2;shape.y=y+50+height-shape.h;
            current().push_back(std::move(shape));
        }
        y+=line;
        for(auto& shape:caption){shape.y+=y;current().push_back(std::move(shape));}
        y+=textHeight;
    }
    void noticeLogo(const Command& a){
        const bool right=a.at(1)==L"right";
        const int width=number(a.at(3)),height=number(a.at(4)),top=number(a.at(5));
        if((!right&&a.at(1)!=L"left")||width<1||height<1||width>w/2||top<0||top+height>t)
            throw std::runtime_error("页眉标识超出可用区域，请核对页边距。");
        int id=0;
        if(a.at(2)==L"north")id=106;
        else if(a.at(2)==L"key")id=107;
        else if(a.at(2)==L"custom"){
            id=right?notice::rightImage:notice::leftImage;
            auto bytes=notice::decode(utf8(a.at(6)));
            notice::inspect(bytes,false);
            if(!book.noticeImages.emplace(id,std::move(bytes)).second)
                throw std::runtime_error("同一侧只能选择一张页眉标识。");
        }else throw std::runtime_error("无法识别页眉标识。");
        current().push_back({Content::Photo,right?l+w-width:l,top,width,height,{},id});
        heading=current();
    }
    void header(const Command& a){
        const auto& type=a.at(1);const int top=number(a.at(2)),logo=number(a.at(3));
        if(type==L"groupReport"){
            groupReport=true;
            reportDepartment=a.at(5);
            fixedText(a.at(4),l,top+180,w,180,2);
            heading=current();
            return;
        }
        if(type==L"assessment"){
            if(logo)current().push_back({Content::Photo,l,top+405,1840,400,{},logo});
            fixedText(L"生效时间："+a.at(8),l+w/3,top+325,w-w/3,210,2,true);
            fixedText(L"文件编号："+a.at(4),l+w/3,top+770,w-w/3,210,2,true);
            stroke(current(),l,top+880,w,0);
            heading=current();
            return;
        }
        if(type==L"interview"){
            if(logo)current().push_back({Content::Photo,l,top,1840,400,{},logo});
            if(!a.at(8).empty())fixedText(L"生效时间："+a.at(8),l+w/2,top+310,w/2,210,2,true);
            fixedText(a.at(5),l,top+842,w,360,1,true);
            stroke(current(),l,top+931,w,0);
            heading=current();
            return;
        }
        if(a.at(7)==L"1"){
            int width=std::min(w,8306),height=integer(width*1.389);
            current().push_back({Content::Photo,(book.width-width)/2,(book.height-height)/2,width,height,{},110});
        }
        int base=std::min(t-175,top+(type==L"form"?810:type==L"record"?660:520));
        int side=logo?(type==L"contract"?1670:1930):0;
        if(logo)current().push_back({Content::Photo,l,base-440,side,466,{},logo});
        int size=std::max(180,integer(_wtof(a.at(6).c_str())*20));
        if(type==L"form"){
            fixedText(a.at(5),l+side+50,base,w-2*side-580,size,1,true);
            fixedText(L"文件编号："+a.at(4),l+w-2690,base,2690,196,2);
        }else if(type==L"record"){
            if(logo)current().push_back({Content::Photo,l+w-700,base-570,660,660,{},107});
            fixedText(a.at(5),l+side+70,base,w-side-3180,342,1,true);
            fixedText(a.at(4),l+w-2980,base-248,2180,195,2);
            fixedText(a.at(8),l+w-2980,base+12,2180,185,2);
        }else fixedText(a.at(4),l+side+75,base,w-side-75,size,2);
        if(type!=L"record")stroke(current(),l,base+92,w,0);
        heading=current();
    }
    void columns(const Command& a){
        std::array<std::vector<Text>,2> lines;
        for(int i=0;i<2;i++){
            std::wistringstream input(a.at(i+1));Text line;
            while(std::getline(input,line,L'\n'))lines[i].push_back(line);
        }
        int height=int(std::max(lines[0].size(),lines[1].size()))*520+120;
        reserve(height);
        for(int i=0;i<2;i++){
            int line=0;
            for(auto& s:lines[i])fixedText(s,l+i*w/2,y+420+line++*520,w/2-120,240,0);
        }
        y+=height;
    }
    void table(const Commands& parts,size_t& index){
        std::vector<int> stops{0};
        std::wistringstream values(parts.at(index).at(1));Text word;
        while(std::getline(values,word,L','))stops.push_back(stops.back()+std::max(0,number(word)));
        if(stops.size()<2||!stops.back())throw std::runtime_error("表格列宽无效。");
        const int margin=number(parts.at(index).at(2));
        double ratio=double(w)/stops.back();
        for(int& pos:stops)pos=integer(pos*ratio);
        std::vector<TableRow> rows;
        size_t col=0;
        while(++index<parts.size()){
            const auto& a=parts[index];
            if(a.at(0)==L"end")break;
            if(a.at(0)==L"row"){rows.push_back({std::max(60,number(a.at(1))),{}});col=0;continue;}
            if(rows.empty())throw std::runtime_error("缺少表格行。");
            auto& row=rows.back();
            if(a[0]==L"cell"){
                Cell c;
                c.span=std::max(1,number(a.at(1)));c.down=std::max(1,number(a.at(2)));c.skip=a.at(3)==L"1";
                c.fill=a.at(4);c.top=a.at(5)==L"1";
                c.left=stops.at(col);col+=c.span;c.width=stops.at(col)-c.left;
                row.cells.push_back(std::move(c));
            }else if(a[0]==L"p"&&!row.cells.empty()){
                auto& c=row.cells.back();
                if(!c.skip)paragraph(Paragraph(a),margin,c.width-2*margin,&c.shapes,&c.content);
            }
        }
        auto height=[&](size_t i,size_t n){
            int sum=0;for(size_t j=i;j<i+n;j++)sum+=rows.at(j).height;return sum;
        };
        for(size_t i=0;i<rows.size();i++)for(auto& c:rows[i].cells){
            if(!c.skip)rows.at(i+c.down-1).height+=std::max(0,c.content+32-height(i,c.down));
        }
        size_t next=0;
        for(size_t i=0;i<rows.size();i++){
            if(i==next){
                next=i+1;
                for(size_t j=i;j<next;j++)for(const auto& c:rows.at(j).cells)next=std::max(next,j+size_t(c.down));
                int total=height(i,next-i);reserve(total);
                if(total>bottom-t)book.warning=L"单组合并表格超出页面，请拆分或缩短内容。";
            }
            for(auto& c:rows[i].cells){
                if(c.skip)continue;
                const int h=height(i,c.down),x=l+c.left;
                if(!c.fill.empty())current().push_back({Content::Box,x,y,c.width,h,{},0,false,rgbValue(c.fill)});
                stroke(current(),x,y,c.width,0);stroke(current(),x,y,0,h);
                stroke(current(),x+c.width,y,0,h);stroke(current(),x,y+h,c.width,0);
                const int top=y+(c.top?16:(h-c.content)/2);
                for(auto& s:c.shapes){s.x+=x;s.y+=top;current().push_back(std::move(s));}
            }
            y+=rows[i].height;
        }
    }
public:
    Book build(const Commands& parts){
        book={};heading.clear();groupReport=false;reportDepartment.clear();
        for(size_t i=0;i<parts.size();i++){
            const auto& a=parts[i];const auto& op=a.at(0);
            if(op==L"page"){
                book.width=number(a.at(1));book.height=number(a.at(2));
                l=number(a.at(3));t=number(a.at(4));w=number(a.at(5));bottom=number(a.at(6));art=number(a.at(7));
                footer=number(a.at(8));book.title=a.at(9);
                if(w<1000||bottom-t<1000||book.height>30000)throw std::runtime_error("页面尺寸无效。");
                newPage();
            }else if(op==L"noticeLogo")noticeLogo(a);
            else if(op==L"dispatchPhoto")dispatchPhoto(a);
            else if(op==L"letterPhotos")letterPhotos(parts,i);
            else if(op==L"head")header(a);
            else if(op==L"columns")columns(a);
            else if(op==L"logo"){
                current().push_back({Content::Photo,l,y,1510,434,{},103});
                y+=792;stroke(current(),l,y,w,0);
            }else if(op==L"p")paragraph(Paragraph(a),l,w);
            else if(op==L"table")table(parts,i);
            else if(op==L"break"&&y!=t)newPage();
            else if(op==L"status")book.status=a.at(1);
        }
        if(footer){
            for(size_t i=0;i<book.pages.size();i++){
                Text label=footer==2?std::to_wstring(i+1):L"第 "+std::to_wstring(i+1)+L" 页 共 "+std::to_wstring(book.pages.size())+L" 页";
                if(groupReport&&footer==3)label=L"— "+std::to_wstring(i+1)+L" —";
                if(groupReport&&!reportDepartment.empty())label=reportDepartment+L"  |  "+label;
                SIZE dim{NominalMetrics::at(1).measure(label,180),180};
                const int x=groupReport?std::max(l,l+w-int(dim.cx)):integer((book.width-dim.cx)*.5);
                book.pages[i].push_back({Content::TextLine,x,book.height-(groupReport?340:520),
                    int(dim.cx),180,label,1,false,RGB(75,75,75)});
            }
        }
        return std::move(book);
    }
};
struct Illustration {
    IStream* stream=nullptr;
    std::unique_ptr<Gdiplus::Bitmap> image;
    // Render a small asset once at a fixed origin. Interpolating directly
    // into a moving clip can change rounding during incremental scrolling.
    std::unique_ptr<Gdiplus::Bitmap> scaled;
    void paint(Gdiplus::Graphics& out,int x,int y,int w,int h){
        if(w<=0||h<=0)return;
        if(scaled&&(int(scaled->GetWidth())!=w||int(scaled->GetHeight())!=h))scaled.reset();
        if(!scaled&&w<=1024*1024/h){
            auto raster=std::make_unique<Gdiplus::Bitmap>(w,h,PixelFormat32bppPARGB);
            if(raster->GetLastStatus()==Gdiplus::Ok){
                Gdiplus::Graphics target(raster.get());
                if(target.Clear(Gdiplus::Color(0,0,0,0))==Gdiplus::Ok&&
                   target.SetInterpolationMode(Gdiplus::InterpolationModeHighQualityBicubic)==Gdiplus::Ok&&
                   target.DrawImage(image.get(),0,0,w,h)==Gdiplus::Ok)scaled=std::move(raster);
            }
        }
        if(scaled&&out.DrawImage(scaled.get(),x,y,0,0,w,h,Gdiplus::UnitPixel)==Gdiplus::Ok)return;
        out.SetInterpolationMode(Gdiplus::InterpolationModeHighQualityBicubic);
        out.DrawImage(image.get(),x,y,w,h);
    }
    explicit Illustration(int resource,const std::map<int,Bytes>& images={}){
        const uint8_t* data=nullptr;DWORD size=0;
        if(resource==notice::leftImage||resource==notice::rightImage||notice::figure(resource)){
            const auto& bytes=images.at(resource);
            data=bytes.data();size=DWORD(bytes.size());
        }else{
            Resource a(resource);
            data=a.data;size=a.size;
        }
        if(FAILED(CreateStreamOnHGlobal(nullptr,TRUE,&stream)))throw std::runtime_error("Image stream");
        ULONG n=0;LARGE_INTEGER zero{};
        if(FAILED(stream->Write(data,size,&n))||n!=size||FAILED(stream->Seek(zero,STREAM_SEEK_SET,nullptr))){
            stream->Release();throw std::runtime_error("Image read error");
        }
        image.reset(Gdiplus::Bitmap::FromStream(stream));
        if(!image||image->GetLastStatus()!=Gdiplus::Ok||(notice::figure(resource)&&!notice::orient(*image))){
            image.reset();stream->Release();throw std::runtime_error("Image decode error");
        }
        if(resource==110){
            int w=image->GetWidth(),h=image->GetHeight();
            auto toned=std::make_unique<Gdiplus::Bitmap>(w,h,PixelFormat24bppRGB);
            Gdiplus::Graphics g(toned.get());g.DrawImage(image.get(),0,0,w,h);
            Gdiplus::SolidBrush pale(Gdiplus::Color(214,255,255,255));
            g.FillRectangle(&pale,0,0,w,h);image=std::move(toned);
        }
    }
    ~Illustration(){image.reset();stream->Release();}
};
inline void fillRect(HDC dc,RECT r,COLORREF color){
    auto brush=CreateSolidBrush(color);FillRect(dc,&r,brush);DeleteObject(brush);
}
struct PaperPainter {
    TypefaceCache fonts;
    std::map<int,std::unique_ptr<Illustration>> art;
    std::vector<int> dx;
    Text glyphs;
    // Only the immutable bundled-face nominal metrics are reusable. GDI
    // fallback depends on the selected font/device, and is always measured.
    struct GlyphPlan {std::vector<int> edges;Text glyphs;int extent=0;bool paired=false;};
    static constexpr size_t maxPlans=512,maxPlanUnits=256;
    std::map<std::pair<int,Text>,GlyphPlan> plans;
    size_t planHits=0;
    void clearPlans(){plans.clear();dx.clear();glyphs.clear();planHits=0;}
    void draw(HDC dc,const Page& page,int left,int top,double scale,const std::map<int,Bytes>& images={}){
        if(fonts.handles.size()>80)fonts.clear();
        RECT clip{};
        const int region=GetClipBox(dc,&clip);
        if(region==NULLREGION)return;
        const int saved=SaveDC(dc);
        SetBkMode(dc,TRANSPARENT);SetTextAlign(dc,TA_LEFT|TA_BASELINE);
        for(const auto& s:page){
            int x=left+integer(scale*s.x),y=top+integer(scale*s.y),h=integer(scale*s.h),w=integer(scale*s.w);
            if(region!=ERROR){
                const int extra=s.type==Content::TextLine?2*std::abs(h)+6:5;
                if(std::max(y,y+h)+extra<clip.top||std::min(y,y+h)-extra>clip.bottom)continue;
            }
            if(s.type==Content::Photo){
                if(!art.count(s.font)){
                    // Keep at most the currently visible full-resolution figure decoded.
                    if(notice::figure(s.font))for(auto it=art.begin();it!=art.end();){
                        if(notice::figure(it->first))it=art.erase(it);else ++it;
                    }
                    art[s.font]=std::make_unique<Illustration>(s.font,images);
                }
                Gdiplus::Graphics g(dc);
                if(region!=ERROR)g.SetClip(Gdiplus::Rect(clip.left,clip.top,clip.right-clip.left,clip.bottom-clip.top));
                art[s.font]->paint(g,x,y,w,h);
            }else if(s.type==Content::Stroke){
                auto pen=CreatePen(PS_SOLID,std::max(1,integer(scale*9)),s.color);
                auto old=SelectObject(dc,pen);MoveToEx(dc,x,y,nullptr);LineTo(dc,x+w,y+h);SelectObject(dc,old);DeleteObject(pen);
            }else if(s.type==Content::Box)fillRect(dc,{x,y,x+w,y+h},s.color);
            else{
                SelectObject(dc,fonts.get(h,s.font,s.bold));SetTextColor(dc,s.color);
                const int n=int(s.text.size());
                SIZE extent{};
                bool paired=false;
                const bool cacheable=n>0&&size_t(n)<=maxPlanUnits;
                const auto key=cacheable?std::make_pair(s.font,s.text):std::pair<int,Text>{};
                const auto found=cacheable?plans.find(key):plans.end();
                if(found!=plans.end()){
                    // Copy unscaled edges: dx is converted to pixel advances
                    // below and must never mutate the cached nominal plan.
                    const auto& plan=found->second;
                    dx=plan.edges;extent.cx=plan.extent;paired=plan.paired;
                    if(paired)glyphs=plan.glyphs;
                    ++planHits;
                }else{
                    dx.resize(n);
                    int fit=0;
                    const auto& metrics=NominalMetrics::at(s.font);
                    if(n&&metrics.line(s.text.c_str(),n,1000,INT_MAX,dx.data(),fit,nullptr,&paired)){
                        extent.cx=dx.back();
                        if(paired){
                            // GDI expects one dx per glyph with ETO_GLYPH_INDEX.
                            glyphs.clear();
                            for(int i=0;i<n;){
                                const auto code=paperScalar(s.text.data()+i,n-i);
                                i+=code>65535?2:1;
                                dx[glyphs.size()]=dx[i-1];
                                glyphs+=wchar_t(metrics.read(code).glyph);
                            }
                            dx.resize(glyphs.size());
                        }
                        if(cacheable&&plans.size()<maxPlans)
                            plans.emplace(key,GlyphPlan{dx,paired?glyphs:Text{},extent.cx,paired});
                    }else{
                        paired=false;
                        GetTextExtentExPointW(dc,s.text.c_str(),n,INT_MAX,nullptr,dx.data(),&extent);
                    }
                }
                if(extent.cx){
                    int start=0;
                    for(auto& stop:dx){
                        int edge=integer(double(w)*stop/extent.cx);stop=edge-start;start=edge;
                    }
                }
                if(paired)ExtTextOutW(dc,x,y,ETO_GLYPH_INDEX,nullptr,glyphs.data(),UINT(glyphs.size()),dx.data());
                else ExtTextOutW(dc,x,y,0,nullptr,s.text.c_str(),n,extent.cx?dx.data():nullptr);
            }
        }
        RestoreDC(dc,saved);
    }
};
