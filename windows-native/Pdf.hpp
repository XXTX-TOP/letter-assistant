#pragma once
#include "Layout.hpp"
#include "Data.hpp"
#if LA_OFL_TEST
#include <fontsub.h>
#endif
#include <iomanip>

// Export the geometry used by the preview. The only raster objects are the
// original logos and background. The default PDF uses a standard CJK
// reference and a Unicode map. Rendering depends on the reader's CJK support.
namespace paperpdf {
using String=std::string;
using std::to_string;
inline String hex(WORD v){
    static const char digits[]="0123456789ABCDEF";
    return String{digits[v>>12],digits[(v>>8)&15],digits[(v>>4)&15],digits[v&15]};
}
inline String unicodeHex(uint32_t code){
    if(code<65536)return hex(WORD(code));
    code-=65536;
    return hex(WORD(0xd800+(code>>10)))+hex(WORD(0xdc00+(code&1023)));
}
inline String ref(int id){return to_string(id)+" 0 R";}
inline String flate(const uint8_t* p,size_t n){
    mz_ulong cap=mz_compressBound(mz_ulong(n));
    String out(cap,0);
    if(mz_compress2((unsigned char*)out.data(),&cap,p,mz_ulong(n),3)!=MZ_OK)
        throw std::runtime_error("无法压缩 PDF。");
    out.resize(cap);return out;
}
#if LA_OFL_TEST
inline Bytes subset(const Bytes& source,const std::vector<WORD>& glyphs){
    if(glyphs.empty()||glyphs.size()>65535)return {};
    wchar_t folder[MAX_PATH+1]{};
    const UINT n=GetSystemDirectoryW(folder,MAX_PATH);
    if(!n||n>=MAX_PATH)return {};
    const auto dll=LoadLibraryW((Text(folder)+L"\\FontSub.dll").c_str());
    if(!dll)return {};
    const auto fn=reinterpret_cast<decltype(&CreateFontPackage)>(GetProcAddress(dll,"CreateFontPackage"));
    unsigned char* data=nullptr;
    unsigned long capacity=0,written=0;
    const bool ok=fn&&fn(source.data(),DWORD(source.size()),&data,&capacity,&written,
        TTFCFP_FLAGS_SUBSET|TTFCFP_FLAGS_GLYPHLIST,0,TTFCFP_SUBSET,0,3,1,
        glyphs.data(),WORD(glyphs.size()),malloc,realloc,free,nullptr)==0;
    FreeLibrary(dll);
    std::unique_ptr<unsigned char,decltype(&free)> released(data,&free);
    if(!ok||!data||written<12||written>capacity||written>=source.size())return {};
    return Bytes(data,data+written);
}

#endif
struct Face {
    struct Symbol{ WORD cid=0,advance=0; };
    std::map<uint32_t,Symbol> chars;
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
        // Append the binary payload directly, including a full-face fallback.
        const int id=allocate();offsets[id]=bytes.size();
        bytes+=to_string(id)+" 0 obj\n<< "+fields+" /Length "+to_string(body.size())+" >>\nstream\n";
        bytes+=body;bytes+="\nendstream\nendobj\n";
        return id;
    }
    int image(int key,const Book& book){
        Illustration original(key,book.noticeImages);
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
#if LA_OFL_TEST
    Program prepare(int index){
        Face& f=faces[index];
        if(f.chars.empty())return {};
        if(f.chars.size()>65535)throw std::runtime_error("此字体使用的字符过多，请分册导出。");
#ifdef MEASURE_PDF_STAGES
        auto start=Meter::now();
#endif
        // Read the same packaged face as the layout index, without creating
        // a second GDI font or asking the OS to reconstruct a full TTF.
        static constexpr const char* expected[]={
            "f65fc45e6ac03f1bb846f5b11ddb2c6b5c5d4f3ccbeefe9e60eef11c5b58d39e",
            "bcbe047f44c0b3bce2a129e4f515072e1e91e563d3a84e3c6b208a1ac54beaef"
        };
        const Bytes source=PackedFace(index).decode();
        if(storage::sha256(source.data(),source.size())!=expected[index])
            throw std::runtime_error("PDF 内置字体与打包清单不符。");
#ifdef MEASURE_PDF_STAGES
        auto loaded=Meter::now();
#endif
        const auto& metrics=NominalMetrics::at(index);
        std::vector<WORD> ids;ids.reserve(f.chars.size()+1);
        Bytes mapping((f.chars.size()+1)*2,0);
        String widths="[1 [";
        String cmap="/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n"
            "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n"
            "/CMapName /OfficeIdentity def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n";
        size_t k=0;
        for(auto& [code,symbol]:f.chars){
            const auto metric=metrics.read(code);
            const WORD gid=metric.glyph;
            if(!gid||gid==0xffff){
                std::ostringstream msg;
                msg<<"PDF 内置字体缺少字形 U+"<<std::hex<<std::uppercase<<std::setw(4)<<std::setfill('0')<<code<<"，请更换该字符或导出 Word。";
                throw std::runtime_error(msg.str());
            }
            // CIDs are dense, nonzero and independent of UTF-16 code units.
            const auto cid=WORD(k+1);symbol={cid,metric.advance};
            ids.push_back(gid);
            mapping[2*cid]=uint8_t(gid>>8);mapping[2*cid+1]=uint8_t(gid);
            widths+=to_string(metric.advance)+" ";
            if(k%100==0)cmap+=to_string(std::min<size_t>(100,f.chars.size()-k))+" beginbfchar\n";
            cmap+="<"+hex(cid)+"> <"+unicodeHex(code)+">\n";
            if(k%100==99||k+1==f.chars.size())cmap+="endbfchar\n";
            ++k;
        }
        widths+="]";
        cmap+="endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend";
        ids.push_back(0);
        const Bytes compactFont=subset(source,ids);
        const uint8_t* data=compactFont.empty()?source.data():compactFont.data();
        const size_t n=compactFont.empty()?source.size():compactFont.size();
        String name=compactFont.empty()?"/":(index?"/XXTXSN+":"/XXTXFS+");
        name+=index?"LetterSong-Regular":"LetterFang-Regular";
#ifdef MEASURE_PDF_STAGES
        auto subsetDone=Meter::now();
#endif
        Program result{std::move(cmap),std::move(widths),flate(mapping.data(),mapping.size()),flate(data,n),std::move(name),n};
#ifdef MEASURE_PDF_STAGES
        std::printf("STAGES F%d load=%.2f subset=%.2f compress=%.2f glyphs=%zu full=%d\n",index,elapsed(start,loaded),elapsed(loaded,subsetDone),elapsed(subsetDone,Meter::now()),f.chars.size(),int(compactFont.empty()));
#endif
        return result;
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
#else
    void referenceFont(Face& face){
        if(face.chars.empty())return;
        // UniGB-UCS2-H accepts two-byte Unicode character codes. They are
        // mapped to Adobe-GB1 CIDs by the PDF reader, never to OS glyph IDs.
        String cmap="/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n"
            "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n"
            "/CMapName /LetterUnicode def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n";
        size_t k=0;
        for(auto& [code,symbol]:face.chars){
            if(code<32||code>=0xfffe||(code>=0xd800&&code<=0xf8ff)){
                std::ostringstream msg;
                msg<<"PDF 标准中文字体不支持 U+"<<std::hex<<std::uppercase<<std::setw(4)<<std::setfill('0')<<code
                   <<"，请保留原文并导出 Word，用支持该字符的字体核对后再转 PDF。";
                throw std::runtime_error(msg.str());
            }
            symbol={WORD(code),NominalMetrics::at(0).read(code).advance};
            if(k%100==0)cmap+=to_string(std::min<size_t>(100,face.chars.size()-k))+" beginbfchar\n";
            const auto value=hex(WORD(code));
            cmap+="<"+value+"> <"+value+">\n";
            if(++k%100==0||k==face.chars.size())cmap+="endbfchar\n";
        }
        cmap+="endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend";
        const int uni=stream("",cmap);
        const int desc=object("<< /Type /FontDescriptor /FontName /STSong-Light /Flags 6 "
            "/FontBBox [-25 -254 1000 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>");
        // Adobe-GB1 CIDs 1..95 correspond to printable ASCII.
        const int cid=object("<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light "
            "/CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /FontDescriptor "+
            ref(desc)+" /DW 1000 /W [1 95 500] >>");
        face.id=object("<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light-UniGB-UCS2-H "
            "/Encoding /UniGB-UCS2-H /DescendantFonts ["+ref(cid)+"] /ToUnicode "+ref(uni)+" >>");
    }
#endif
    String content(const Page& page,int height){
        std::ostringstream out;
        String encoded;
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
                encoded.clear();encoded.reserve(4*s.text.size());
                for(size_t i=0;i<s.text.size();){
                    const auto c=paperScalar(s.text.data()+i,s.text.size()-i);
                    const auto sym=f.chars.at(c);
                    advance+=sym.advance;encoded+=hex(sym.cid);i+=c>65535?2:1;
                }
                double scale=advance?100000.*w/(h*advance):100;
                out<<"0.32 w BT /F"<<s.font<<" "<<h<<" Tf "<<scale<<" Tz "<<(s.bold?2:0)<<" Tr "
                   <<x<<" "<<y<<" Td <";
                out<<encoded<<"> Tj ET";
            }
            out<<" Q\n";
        }
        return out.str();
    }
public:
    Writer()=default;
    String render(const Book& book){
        if(book.pages.empty()||!book.warning.empty())throw std::runtime_error("请先修正页面溢出再导出 PDF。");
#ifdef MEASURE_PDF_STAGES
        auto started=Meter::now();
#endif
        for(auto& page:book.pages)for(auto& s:page){
            if(s.type==Content::TextLine){
                for(size_t i=0;i<s.text.size();){
                    const auto code=paperScalar(s.text.data()+i,s.text.size()-i);
                    faces[s.font].chars.try_emplace(code);i+=code>65535?2:1;
                }
            }
            else if(s.type==Content::Photo)images[s.font]=0;
        }
#ifdef MEASURE_PDF_STAGES
        auto collected=Meter::now();
#endif
#if LA_OFL_TEST
        const bool parallel=!faces[0].chars.empty()&&!faces[1].chars.empty()&&std::thread::hardware_concurrency()>1;
        auto policy=parallel?std::launch::async:std::launch::deferred;
        auto song=std::async(policy,[this]{return prepare(1);});
        auto fang=prepare(0);
#endif
        for(auto& [key,id]:images)id=image(key,book);
        String resources="<< /Font << ";
        for(int i=0;i<2;i++){
#if LA_OFL_TEST
            font(i,i?song.get():std::move(fang));
#else
            referenceFont(faces[i]);
#endif
            if(faces[i].id)resources+="/F"+to_string(i)+" "+ref(faces[i].id)+" ";
        }
        resources+=">> /XObject << ";
        for(auto [key,id]:images)resources+="/I"+to_string(key)+" "+ref(id)+" ";
        int resourceId=object(resources+">> >>");
#ifdef MEASURE_PDF_STAGES
        auto embedded=Meter::now();
#endif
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
#ifdef MEASURE_PDF_STAGES
        std::printf("STAGES PDF collect=%.2f embed=%.2f pages=%.2f\n",elapsed(started,collected),
                    elapsed(collected,embedded),elapsed(embedded,Meter::now()));
#endif
        return std::move(bytes);
    }
};
}
