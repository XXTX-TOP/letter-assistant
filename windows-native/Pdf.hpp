#pragma once
#include "Layout.hpp"
#include "Data.hpp"
#include <iomanip>

// Export the geometry used by the preview. The only raster objects are the
// original logos and background. Text remains searchable, even on a PC which
// does not have Chinese fonts or a PDF printer installed.
namespace paperpdf {
using String=std::string;
using std::to_string;
inline String hex(WORD v){
    static const char digits[]="0123456789ABCDEF";
    return String{digits[v>>12],digits[(v>>8)&15],digits[(v>>4)&15],digits[v&15]};
}
inline String ref(int id){return to_string(id)+" 0 R";}
inline String flate(const uint8_t* p,size_t n){
    mz_ulong cap=mz_compressBound(mz_ulong(n));
    String out(cap,0);
    if(mz_compress2((unsigned char*)out.data(),&cap,p,mz_ulong(n),3)!=MZ_OK)
        throw std::runtime_error("无法压缩 PDF。");
    out.resize(cap);return out;
}
// Only the two digest-verified TrueType faces supplied with the application
// enter here. Keep glyph IDs, metrics and cmap unchanged. Strip unused outlines,
// follow composite references and rebuild the long loca table and checksums.
// This is intentionally not a general purpose font importer or DOCX subsetter.
inline Bytes subset(const Bytes& source,const std::vector<WORD>& glyphs){
    auto u16=[&](size_t n)->uint16_t{
        return uint16_t((uint16_t(source.at(n))<<8)|source.at(n+1));
    };
    auto u32=[&](size_t n){
        return (uint32_t(u16(n))<<16)|uint32_t(u16(n+2));
    };
    auto put=[](Bytes& dst,size_t n,uint32_t value){
        for(int i=3;i>=0;i--){dst.at(n+i)=uint8_t(value);value>>=8;}
    };
    auto sum=[](const Bytes& buf,size_t start){
        uint32_t result=0;
        for(size_t p=start;p<buf.size();p+=4){
            result+=(uint32_t(buf[p])<<24)|(uint32_t(buf[p+1])<<16)|(uint32_t(buf[p+2])<<8)|buf[p+3];
        }
        return result;
    };
    const size_t count=u16(4),header=12+count*16;
    if(!count||count>40||header>=source.size()||u32(0)!=0x00010000)return {};
    struct Table {uint32_t start=0,length=0;};
    std::map<String,Table> tables;
    for(size_t i=12;i<header;i+=16){
        auto begin=u32(i+8),length=u32(i+12);
        if(begin<header||size_t(begin)+length>source.size())return {};
        tables[String((const char*)source.data()+i,4)]={begin,length};
    }
    const auto head=tables.at("head"),loca=tables.at("loca"),glyf=tables.at("glyf");
    if(head.length<54||u16(head.start+50)!=1)return {};
    const size_t total=u16(tables.at("maxp").start+4);
    if(loca.length!=4*(total+1))return {};
    auto offset=[&](size_t glyph)->size_t{
        if(glyph>total)throw std::runtime_error("无效的字形索引。");
        size_t pos=u32(loca.start+glyph*4);
        if(pos>glyf.length)throw std::runtime_error("无效的字形范围。");
        return glyf.start+pos;
    };
    std::vector<bool> retained(total,false);
    std::vector<WORD> queue=glyphs;
    for(size_t i=0;i<queue.size();i++){
        WORD id=queue[i];
        if(retained.at(id))continue;
        retained[id]=true;
        auto first=offset(id),end=offset(id+1);
        if(first==end)continue;
        if(end<first+10)return {};
        if(u16(first)!=0xffff)continue;
        size_t at=first+10;
        uint16_t flags=0;
        do{
            if(at+4>end)return {};
            flags=u16(at);queue.push_back(u16(at+2));
            at+=4+((flags&1)?4:2)+((flags&8)?2:(flags&64)?4:(flags&128)?8:0);
            if(at>end)return {};
        }while(flags&32);
    }
    Bytes outlines,positions(loca.length);
    for(size_t i=0;i<total;i++){
        put(positions,i*4,uint32_t(outlines.size()));
        if(!retained[i])continue;
        const auto first=offset(i),end=offset(i+1);
        outlines.insert(outlines.end(),source.begin()+first,source.begin()+end);
        while(outlines.size()%4)outlines.push_back(0);
    }
    put(positions,total*4,uint32_t(outlines.size()));
    Bytes output(source.begin(),source.begin()+header);
    output.reserve(outlines.size()+source.size()-glyf.length+128);
    size_t adjustment=0;
    for(size_t d=12;d<header;d+=16){
        const String tag((const char*)source.data()+d,4);
        const auto tab=tables.at(tag);
        size_t start=output.size();put(output,d+8,uint32_t(start));
        if(tag=="glyf")output.insert(output.end(),outlines.begin(),outlines.end());
        else if(tag=="loca")output.insert(output.end(),positions.begin(),positions.end());
        else output.insert(output.end(),source.begin()+tab.start,source.begin()+tab.start+tab.length);
        if(tag=="head"){adjustment=start+8;put(output,adjustment,0);}
        put(output,d+12,uint32_t(output.size()-start));
        while(output.size()%4)output.push_back(0);
        put(output,d+4,sum(output,start));
    }
    put(output,adjustment,0xB1B0AFBAu-sum(output,0));
    return output;
}

struct Face {
    std::map<wchar_t,int> width;
    int id=0;
};
class Writer {
    Writer(const Writer&)=delete;
    String bytes="%PDF-1.7\n%\xD0\xD4\xC5\xD8\n";
    std::vector<size_t> offsets{0,0,0};
    Face faces[2];
    std::map<int,int> images;
    struct Program {
        String cmap,widths,glyphs,compressed,name;
        size_t rawLength=0;
    };
    int allocate(){offsets.push_back(0);return int(offsets.size()-1);}
    void put(int id,const String& part){
        offsets.at(id)=bytes.size();bytes+=to_string(id)+" 0 obj\n"+part+"\nendobj\n";
    }
    int object(const String& part){int id=allocate();put(id,part);return id;}
    int stream(const String& fields,const String& body){
        return object("<< "+fields+" /Length "+to_string(body.size())+" >>\nstream\n"+body+"\nendstream");
    }
    int image(int key){
        Illustration original(key);
        const int w=original.image->GetWidth(),h=original.image->GetHeight();
        if(w<=0||h<=0||w>6000||h>6000)throw std::runtime_error("无效的内置图片。");
        Gdiplus::Bitmap bitmap(w,h,PixelFormat24bppRGB);
        {
            Gdiplus::Graphics g(&bitmap);
            g.Clear(Gdiplus::Color(255,255,255));
            if(g.DrawImage(original.image.get(),0,0,w,h)!=Gdiplus::Ok)throw std::runtime_error("PDF 图片绘制失败。");
        }
        Bytes rgb(size_t(w)*h*3);
        Gdiplus::BitmapData bits{};
        Gdiplus::Rect rect(0,0,w,h);
        if(bitmap.LockBits(&rect,Gdiplus::ImageLockModeRead,PixelFormat24bppRGB,&bits)!=Gdiplus::Ok)
            throw std::runtime_error("PDF 图片读取失败。");
        uint8_t* p=rgb.data();
        for(int y=0;y<h;y++){
            auto bgr=(uint8_t*)bits.Scan0+y*bits.Stride;
            for(int x=0;x<w;x++,bgr+=3){*p++=bgr[2];*p++=bgr[1];*p++=bgr[0];}
        }
        bitmap.UnlockBits(&bits);
        return stream("/Type /XObject /Subtype /Image /Width "+to_string(w)+" /Height "+to_string(h)+
            " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode",flate(rgb.data(),rgb.size()));
    }
    Program prepare(int index){
        Face& f=faces[index];
        if(f.width.empty())return {};
        TypefaceCache fonts;
        DeviceContext context;
        auto dc=context.dc;
        auto old=SelectObject(dc,fonts.get(1000,index));
        Text chars;
        for(auto [ch,_]:f.width)chars+=ch;
        std::vector<WORD> ids(chars.size());
        if(GetGlyphIndicesW(dc,chars.data(),int(chars.size()),ids.data(),GGI_MARK_NONEXISTING_GLYPHS)==GDI_ERROR)
            throw std::runtime_error("无法读取字体字形。");
        std::vector<int> edges(chars.size());SIZE size{};
        if(!GetTextExtentExPointW(dc,chars.data(),int(chars.size()),INT_MAX,nullptr,edges.data(),&size))
            throw std::runtime_error("无法读取字体字宽。");
        // The preview registered the original TTF with Windows. Reuse it
        // only after comparing its digest with the approved bundled face.
        static constexpr const char* expected[]={
            "f65fc45e6ac03f1bb846f5b11ddb2c6b5c5d4f3ccbeefe9e60eef11c5b58d39e",
            "bcbe047f44c0b3bce2a129e4f515072e1e91e563d3a84e3c6b208a1ac54beaef"
        };
        const PackedFace asset(index);
        Bytes source(asset.length);
        const bool matches=GetFontData(dc,0,0,source.data(),asset.length)==asset.length&&
            storage::sha256(source.data(),source.size())==expected[index];
        SelectObject(dc,old);
        if(!matches)source=asset.decode();
        Bytes mapping(size_t(chars.back()+1)*2,0);
        String widths="[";
        String cmap="/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n"
            "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n"
            "/CMapName /OfficeIdentity def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n";
        for(size_t k=0;k<chars.size();k++){
            const wchar_t ch=chars[k];WORD gid=ids[k];
            if(gid==0xffff||!gid)throw std::runtime_error("PDF 内置字体缺少字形 U+"+hex(ch)+"，请更换该字符或导出 Word。");
            mapping[2*ch]=uint8_t(gid>>8);mapping[2*ch+1]=uint8_t(gid);
            int advance=edges[k]-(k?edges[k-1]:0);
            f.width[ch]=advance;
            widths+=to_string(ch)+" ["+to_string(advance)+"] ";
            if(k%100==0)cmap+=to_string(std::min<size_t>(100,chars.size()-k))+" beginbfchar\n";
            cmap+="<"+hex(ch)+"> <"+hex(ch)+">\n";
            if(k%100==99||k+1==chars.size())cmap+="endbfchar\n";
        }
        cmap+="endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend";
        ids.push_back(0);
        const Bytes compactFont=subset(source,ids);
        const uint8_t* data=compactFont.empty()?source.data():compactFont.data();
        const size_t n=compactFont.empty()?source.size():compactFont.size();
        String name=compactFont.empty()?"/":(index?"/XXTXSN+":"/XXTXFS+");
        name+=index?"LetterSong-Regular":"LetterFang-Regular";
        return {std::move(cmap),std::move(widths),flate(mapping.data(),mapping.size()),flate(data,n),std::move(name),n};
    }
    void font(int index,Program item){
        if(!item.rawLength)return;
        auto& f=faces[index];
        const int uni=stream("",item.cmap);
        const int mapId=stream("/Filter /FlateDecode",item.glyphs);
        const int program=stream("/Length1 "+to_string(item.rawLength)+" /Filter /FlateDecode",item.compressed);
        const auto& name=item.name;const auto& widths=item.widths;
        String metrics=index?"/FontBBox [-997 -1049 2929 1809] /Ascent 1151 /Descent -286":"/FontBBox [-211 -293 1235 962] /Ascent 1050 /Descent -150";
        const int desc=object("<< /Type /FontDescriptor /FontName "+name+" /Flags 6 "+metrics+
            " /ItalicAngle 0 /CapHeight 780 /StemV 80 /FontFile2 "+ref(program)+" >>");
        const int cid=object("<< /Type /Font /Subtype /CIDFontType2 /BaseFont "+name+
            " /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor "+ref(desc)+
            " /CIDToGIDMap "+ref(mapId)+" /DW 1000 /W "+widths+"] >>");
        f.id=object("<< /Type /Font /Subtype /Type0 /BaseFont "+name+" /DescendantFonts ["+
            ref(cid)+"] /Encoding /Identity-H /ToUnicode "+ref(uni)+" >>");
    }
    String content(const Page& page,int height){
        std::ostringstream out;
        out<<std::fixed<<std::setprecision(3);
        for(const auto& s:page){
            const auto x=s.x/20.,y=(height-s.y)/20.,w=s.w/20.,h=s.h/20.;
            if(s.type==Content::Photo){
                out<<"q "<<w<<" 0 0 "<<h<<" "<<x<<" "<<y-h<<" cm /I"<<s.font<<" Do Q\n";
                continue;
            }
            out<<"q "<<GetRValue(s.color)/255.<<" "<<GetGValue(s.color)/255.<<" "<<GetBValue(s.color)/255.<<" rg "
               <<GetRValue(s.color)/255.<<" "<<GetGValue(s.color)/255.<<" "<<GetBValue(s.color)/255.<<" RG ";
            if(s.type==Content::Stroke)out<<"0.45 w "<<x<<" "<<y<<" m "<<x+w<<" "<<y-h<<" l S";
            else if(s.type==Content::Box)out<<x<<" "<<y-h<<" "<<w<<" "<<h<<" re f";
            else{
                int advance=0;
                const auto& f=faces[s.font];
                for(auto c:s.text)advance+=f.width.at(c);
                double scale=advance?100000.*w/(h*advance):100;
                out<<"0.32 w BT /F"<<s.font<<" "<<h<<" Tf "<<scale<<" Tz "<<(s.bold?2:0)<<" Tr "
                   <<x<<" "<<y<<" Td <";
                for(auto c:s.text)out<<hex(c);
                out<<"> Tj ET";
            }
            out<<" Q\n";
        }
        return out.str();
    }
public:
    Writer()=default;
    String render(const Book& book){
        if(book.pages.empty()||!book.warning.empty())throw std::runtime_error("请先修正页面溢出再导出 PDF。");
        for(auto& page:book.pages)for(auto& s:page){
            if(s.type==Content::TextLine)for(wchar_t ch:s.text)faces[s.font].width[ch]=0;
            else if(s.type==Content::Photo)images[s.font]=0;
        }
        auto policy=std::thread::hardware_concurrency()>1?std::launch::async:std::launch::deferred;
        auto song=std::async(policy,[this]{return prepare(1);});
        auto fang=prepare(0);
        for(auto& [key,id]:images)id=image(key);
        String resources="<< /Font << ";
        for(int i=0;i<2;i++){
            font(i,i?song.get():std::move(fang));
            if(faces[i].id)resources+="/F"+to_string(i)+" "+ref(faces[i].id)+" ";
        }
        resources+=">> /XObject << ";
        for(auto [key,id]:images)resources+="/I"+to_string(key)+" "+ref(id)+" ";
        int resourceId=object(resources+">> >>");
        String kids;
        for(const auto& page:book.pages){
            const auto body=content(page,book.height);
            int instructions=stream("/Filter /FlateDecode",flate((const uint8_t*)body.data(),body.size()));
            int id=object("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+to_string(book.width/20.)+" "+
                to_string(book.height/20.)+"] /Contents "+ref(instructions)+" /Resources "+ref(resourceId)+" >>");
            kids+=ref(id)+" ";
        }
        put(2,"<< /Type /Pages /Count "+to_string(book.pages.size())+" /Kids ["+kids+"] >>");
        put(1,"<< /Type /Catalog /Lang (zh-CN) /Pages 2 0 R >>");
        size_t start=bytes.size();
        bytes+="xref\n0 "+to_string(offsets.size())+"\n0000000000 65535 f \n";
        for(size_t i=1;i<offsets.size();i++){
            char tmp[40]{};sprintf_s(tmp,"%010zu 00000 n \n",offsets[i]);bytes+=tmp;
        }
        bytes+="trailer\n<< /Size "+to_string(offsets.size())+" /Root 1 0 R >>\nstartxref\n"+to_string(start)+"\n%%EOF\n";
        return std::move(bytes);
    }
};
}
