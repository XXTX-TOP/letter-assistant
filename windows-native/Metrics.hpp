#pragma once
#include "Engine.hpp"

// Keep document and style offsets in UTF-16. Geometry and PDF codes use
// complete Unicode scalars, including at a line break.
inline uint32_t paperScalar(const wchar_t* s,size_t remaining){
    const uint32_t hi=uint16_t(s[0]);
    if(hi>=0xd800&&hi<=0xdbff&&remaining>=2&&IS_LOW_SURROGATE(s[1]))
        return 0x10000+((hi-0xd800)<<10)+(uint16_t(s[1])-0xdc00);
    return hi;
}

// A read-only PE resource shared by layout workers, the window and PDF.
// The first 256 KiB are directly addressable. Only the two verified OFL
// faces can supply the sparse (codepoint, glyph, advance) tail.
class NominalMetrics {
    const int face;
#if LA_OFL_TEST
    static constexpr size_t bmp=4*65536;
    Resource data;
    explicit NominalMetrics(int index):face(index),data(111+index){
        if(data.size<bmp||(data.size-bmp)%8)throw std::runtime_error("内置字宽数据不完整。");
    }
#else
    explicit NominalMetrics(int index):face(index){}
#endif
public:
    struct Entry { uint16_t glyph,advance; };
    static const NominalMetrics& at(int face){
        static const NominalMetrics fang(0),song(1);
        return face?song:fang;
    }
    Entry read(uint32_t c)const{
        static_assert(sizeof(Entry)==4&&sizeof(wchar_t)==2);
#if LA_OFL_TEST
        if(c<65536){
            Entry e;memcpy(&e,data.data+4*c,4);return e;
        }
        size_t a=0,b=(data.size-bmp)/8;
        while(a<b){
            const auto mid=(a+b)/2;
            auto row=data.data+bmp+8*mid;
            uint32_t code;memcpy(&code,row,4);
            if(code<c)a=mid+1;
            else if(code>c)b=mid;
            else{Entry e;memcpy(&e,row+4,4);return e;}
        }
        return {};
#else
        // Fixed CJK cells and half-width ASCII keep the page layout independent
        // of local substitutes. A nonzero marker is not a Windows glyph index.
        if(c<32||c>0x10ffff||(c>=0xd800&&c<=0xdfff))return {};
        return {1,uint16_t(c<127?500:1000)};
#endif
    }
    static int scaled(int sum,int size){
        return int((int64_t(sum)*size+500)/1000);
    }
    int measure(const Text& s,int size)const{
        int total=0;
        for(size_t i=0;i<s.size();){
            auto c=paperScalar(s.data()+i,s.size()-i);
            auto e=read(c);
            if(!e.glyph)return -1;
            total+=e.advance;i+=c>65535?2:1;
        }
        return scaled(total,size);
    }
    // Store advances at UTF-16 boundaries; never end a line mid-pair.
    // Layout may select the other face. The painter must honor that selection.
    bool line(const wchar_t* s,int n,int size,int room,int* edges,int& fit,
              uint8_t* selected=nullptr,bool* paired=nullptr)const{
        int total=0;fit=0;
        for(int i=0;i<n;){
            const auto c=paperScalar(s+i,n-i);
            auto e=read(c);int pick=face;
            if(selected&&!e.glyph){pick=1-face;e=at(pick).read(c);}
            if(!e.glyph||!e.advance||c<32)return false;
            const bool pair=c>65535;
            if(pair){
                if(paired)*paired=true;
                if(selected)selected[i]=uint8_t(pick);
                edges[i]=scaled(total,size);
            }
            total+=e.advance;
            const int end=i+int(pair);
            if(selected)selected[end]=uint8_t(pick);
            edges[end]=scaled(total,size);
            if(edges[end]>room&&i)break;
            fit=end+1;i=fit;
        }
        return true;
    }
};
