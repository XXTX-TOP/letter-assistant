#pragma once
#include <objidl.h>
using std::min;
using std::max;
#include <gdiplus.h>

// Local files are decoded into pixels, then encoded as a single PNG without
// EXIF data, file names or ancillary text. No path is stored in the draft.
namespace notice {
// Only user-picked source files have the larger budget. Drafts, peers and
// exported media can only carry bounded PNGs, even after a local import.
constexpr size_t sourceLimit=8*1024*1024,limit=180*1024;
inline bool dimensions(uint32_t w,uint32_t h,bool source){
    if(!w||!h)return false;
    if(!source)return w<=1600&&h<=1600;
    return w<=12000&&h<=12000&&uint64_t(w)*h<=24000000;
}
constexpr int leftImage=201,rightImage=202;
constexpr std::string_view prefix="data:image/png;base64,";
inline void require(bool ok){
    if(!ok)throw std::runtime_error("请选择完整的静态 PNG 或 JPEG，每张不超过 8 MB 和 2400 万像素，长边不超过 12000 像素。");
}
inline bool png(const Bytes& bytes){
    return bytes.size()>=33&&!memcmp(bytes.data(),"\x89PNG\r\n\x1a\n",8);
}
inline void inspect(const Bytes& bytes,bool allowJPEG){
    require(!bytes.empty()&&bytes.size()<=(allowJPEG?sourceLimit:limit));
    auto word=[&](size_t i){return (uint32_t(bytes[i])<<8)|bytes[i+1];};
    auto number=[&](size_t i){return (word(i)<<16)|word(i+2);};
    if(png(bytes)){
        require(number(8)==13&&number(12)==0x49484452&&dimensions(number(16),number(20),allowJPEG));
        bool data=false;
        for(size_t offset=8;offset+12<=bytes.size();){
            const auto length=number(offset),tag=number(offset+4);
            require(length<=bytes.size()-offset-12&&tag!=0x6163544c&&(offset==8||tag!=0x49484452));
            require(mz_crc32(0,bytes.data()+offset+4,length+4)==number(offset+8+length));
            if(tag==0x49444154&&length)data=true;
            offset+=length+12;
            if(tag==0x49454e44){require(data&&!length&&offset==bytes.size());return;}
        }
    }else{
        // Bound JPEG dimensions before requesting a decoded GDI+ bitmap.
        require(allowJPEG&&bytes.size()>12&&word(0)==0xffd8);
        for(size_t i=2;i+4<bytes.size();){
            require(bytes[i]==0xff);
            while(i<bytes.size()&&bytes[i]==0xff)++i;
            require(i+3<=bytes.size());
            const auto tag=bytes[i++];
            const auto size=word(i);
            require(size>=2&&size<=bytes.size()-i&&tag!=0xda&&tag!=0xd9);
            if(tag==0xc0||tag==0xc1||tag==0xc2){
                require(size>=8&&dimensions(word(i+5),word(i+3),true));return;
            }
            i+=size;
        }
    }
    require(false);
}
struct Stream {
    IStream* value=nullptr;
    Stream(){if(FAILED(CreateStreamOnHGlobal(nullptr,TRUE,&value)))throw std::runtime_error("图片处理内存不足。");}
    Stream(const Stream&)=delete;
    ~Stream(){value->Release();}
    void rewind(){LARGE_INTEGER zero{};require(SUCCEEDED(value->Seek(zero,STREAM_SEEK_SET,nullptr)));}
};
struct Decoded {
    Stream stream;
    std::unique_ptr<Gdiplus::Bitmap> image;
    explicit Decoded(const Bytes& bytes,bool allowJPEG=false){
        inspect(bytes,allowJPEG);
        ULONG used=0;
        require(SUCCEEDED(stream.value->Write(bytes.data(),ULONG(bytes.size()),&used))&&used==bytes.size());
        stream.rewind();
        image.reset(Gdiplus::Bitmap::FromStream(stream.value,FALSE));
        require(image&&image->GetLastStatus()==Gdiplus::Ok);
        const UINT w=image->GetWidth(),h=image->GetHeight();
        Gdiplus::Color pixel;
        require(dimensions(w,h,allowJPEG)&&image->GetPixel(w-1,h-1,&pixel)==Gdiplus::Ok);
    }
};
inline Bytes decode(std::string_view url){
    require(url.starts_with(prefix));
    url.remove_prefix(prefix.size());
    require(!url.empty()&&url.size()<=limit/3*4&&url.size()%4==0);
    Bytes bytes(limit);DWORD n=DWORD(limit);
    require(CryptStringToBinaryA(url.data(),DWORD(url.size()),CRYPT_STRING_BASE64,bytes.data(),&n,nullptr,nullptr)&&n<=limit);
    bytes.resize(n);
    return bytes;
}
inline std::string encode(const Bytes& bytes){
    constexpr DWORD flags=CRYPT_STRING_BASE64|CRYPT_STRING_NOCRLF;
    DWORD size=0;
    require(CryptBinaryToStringA(bytes.data(),DWORD(bytes.size()),flags,nullptr,&size)!=FALSE);
    std::string data(size,0);
    require(CryptBinaryToStringA(bytes.data(),DWORD(bytes.size()),flags,data.data(),&size)!=FALSE);
    data.resize(size);
    if(!data.empty()&&!data.back())data.pop_back();
    return std::string(prefix)+data;
}
struct Imported {
    Bytes png;
    int w=0,h=0;
    std::string json()const{
        return "{\"url\":\""+encode(png)+"\",\"w\":"+std::to_string(w)+",\"h\":"+std::to_string(h)+"}";
    }
};
inline Imported importImage(const Bytes& bytes){
    Decoded input(bytes,true);
    const int originalW=input.image->GetWidth(),originalH=input.image->GetHeight();
    const CLSID pngEncoder={0x557cf406,0x1a04,0x11d3,{0x9a,0x73,0x00,0x00,0xf8,0x1e,0xf3,0x2e}};
    const int longest=std::max(originalW,originalH);
    for(int side=std::min(1600,longest);side>0;side=side*74/100){
        const int w=std::max(1,MulDiv(originalW,side,longest)),h=std::max(1,MulDiv(originalH,side,longest));
        Gdiplus::Bitmap clean(w,h,PixelFormat32bppARGB);
        {
            Gdiplus::Graphics graphics(&clean);
            graphics.Clear(Gdiplus::Color(0,0,0,0));
            graphics.SetCompositingMode(Gdiplus::CompositingModeSourceCopy);
            graphics.SetInterpolationMode(Gdiplus::InterpolationModeHighQualityBicubic);
            require(graphics.DrawImage(input.image.get(),0,0,w,h)==Gdiplus::Ok);
        }
        Stream output;
        require(clean.Save(output.value,&pngEncoder,nullptr)==Gdiplus::Ok);
        STATSTG info{};
        require(SUCCEEDED(output.value->Stat(&info,STATFLAG_NONAME)));
        if(info.cbSize.QuadPart>limit)continue;
        Bytes stored(info.cbSize.LowPart);
        ULONG n=0;output.rewind();
        require(SUCCEEDED(output.value->Read(stored.data(),DWORD(stored.size()),&n))&&n==stored.size());
        inspect(stored,false);
        return {std::move(stored),w,h};
    }
    throw std::runtime_error("图片转换后太大，请缩小再导入。");
}
}
