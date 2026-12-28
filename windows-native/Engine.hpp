#pragma once
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0601
#endif
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <wincrypt.h>
#include <cstdint>
#include <charconv>
#include <string>
#include <string_view>
#include <vector>
#include <memory>
#include <algorithm>
#include <limits>
#include <stdexcept>
#include <utility>
#include <array>
#include <map>
#include <sstream>
#include <fstream>
#include <cstdio>
#include <cmath>
#include <tuple>
#include <filesystem>
#include <functional>
#include <thread>
#include <atomic>
#include <quickjs.h>
#include <miniz.h>
#include "version.h"
using Text=std::wstring;
using Bytes=std::vector<uint8_t>;
using Path=std::filesystem::path;
using Command=std::vector<Text>;
using Commands=std::vector<Command>;
using DraftSnapshot=std::shared_ptr<const std::string>;
inline int number(const Text& s){return _wtoi(s.c_str());}
inline int integer(double x){return static_cast<int>(std::lround(x));}
inline Text wide(std::string_view s){
    if(s.empty())return {};
    // Most drawing commands are ASCII tags, coordinates or short labels.
    // Avoid size queries and intermediate heap strings in these cases.
    if(s.size()<=128){
        if(std::all_of(s.begin(),s.end(),[](unsigned char c){return c<128;}))return Text(s.begin(),s.end());
        wchar_t buf[128];
        int n=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,s.data(),int(s.size()),buf,128);
        if(n<=0)throw std::runtime_error("Invalid UTF-8");
        return Text(buf,n);
    }
    int n=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,s.data(),int(s.size()),nullptr,0);
    if(n<=0)throw std::runtime_error("Invalid UTF-8");
    Text w(n,0);
    MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,s.data(),int(s.size()),w.data(),n);
    return w;
}
inline std::string utf8(const Text& w){
    if(w.empty())return {};
    int n=WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,w.data(),int(w.size()),nullptr,0,nullptr,nullptr);
    if(n<=0)throw std::runtime_error("Invalid Unicode");
    std::string s(n,0);
    WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,w.data(),int(w.size()),s.data(),n,nullptr,nullptr);
    return s;
}
inline std::string quote(const Text& w){
    const auto s=utf8(w);
    std::string q="\"";q.reserve(s.size()+2);
    for(unsigned char c:s){
        if(c=='"'||c=='\\'){q+='\\';q+=char(c);}
        else if(c<32){char a[7];sprintf_s(a,"\\u%04x",c);q+=a;}
        else q+=char(c);
    }
    q+='"';return q;
}
#include "NoticeImage.hpp"
struct Resource {
    const uint8_t* data;
    DWORD size;
    explicit Resource(int id){
        HMODULE module=GetModuleHandleW(nullptr);
        HRSRC info=FindResourceW(module,MAKEINTRESOURCEW(id),RT_RCDATA);
        if(!info||!(size=SizeofResource(module,info)))throw std::runtime_error("Resource missing");
        data=static_cast<const uint8_t*>(LockResource(LoadResource(module,info)));
        if(!data)throw std::runtime_error("Cannot read resource");
    }
};
struct PackedFace:Resource {
    uint32_t length=0,crc=0,packedCRC=0;
    explicit PackedFace(int i):Resource(101+i){
        if(i<0||i>1||size<=32||memcmp(data,"FDF1",4))throw std::runtime_error("内置字体头错误。");
        memcpy(&length,data+4,4);memcpy(&crc,data+8,4);memcpy(&packedCRC,data+12,4);
        if(length<32||length>20000000)throw std::runtime_error("内置字体大小错误。");
    }
    void verifyKey(std::string key)const{
        key.erase(std::remove(key.begin(),key.end(),'-'),key.end());
        if(key.size()!=32)throw std::runtime_error("无效的字体标识。");
        for(int i=0;i<16;i++)if(std::stoul(key.substr((15-i)*2,2),nullptr,16)!=data[16+i])
            throw std::runtime_error("文档与内置字体版本不一致。");
    }
    Bytes decode()const{
        Bytes out(length);
        if(tinfl_decompress_mem_to_mem(out.data(),out.size(),data+32,size-32,0)!=length||
           mz_crc32(0,out.data(),length)!=crc)throw std::runtime_error("内置字体校验失败。");
        for(int k=0;k<32;k++)out[k]^=data[16+k%16];
        return out;
    }
};
// miniz transfers ownership on finalize. Keep its default allocator and
// pass the same immutable bytes to the archive and destination writers.
struct CompletedZip {
    std::unique_ptr<void,decltype(&mz_free)> buffer;
    size_t length;
    CompletedZip(void* p,size_t n) noexcept:buffer(p,mz_free),length(n){}
    const uint8_t* data() const {return static_cast<const uint8_t*>(buffer.get());}
    size_t size() const {return length;}
};
struct ZipBuilder {
    mz_zip_archive zip{};
    bool ready=false;
    void begin(bool embed){
        if(ready)throw std::runtime_error("Duplicate ZIP header");
        size_t hint=64*1024;
        if(embed)hint=size_t(PackedFace(0).size)+PackedFace(1).size+384*1024;
        if(!mz_zip_writer_init_heap(&zip,0,hint))throw std::runtime_error("ZIP allocation");
        ready=true;
    }
    ~ZipBuilder(){if(ready)mz_zip_writer_end(&zip);}
    void add(const std::string& name,const uint8_t* ptr,size_t n){
        const auto dot=name.find_last_of('.');
        const auto ext=dot==std::string::npos?"":name.substr(dot+1);
        const int compression=ext=="odttf"?2:(ext=="xml"||ext=="rels"||ext=="svg")?4:0;
        if(!mz_zip_writer_add_mem(&zip,name.c_str(),ptr,n,compression))throw std::runtime_error("DOCX part");
    }
    void fontPart(const std::string& name,int index,const std::string& guid){
        const PackedFace face(index);face.verifyKey(guid);
        if(name!="word/fonts/font"+std::to_string(index+1)+".odttf"||
           !mz_zip_writer_add_mem_ex(&zip,name.c_str(),face.data+32,face.size-32,nullptr,0,
              MZ_ZIP_FLAG_COMPRESSED_DATA,face.length,face.crc))throw std::runtime_error("无法嵌入字体。");
    }
    CompletedZip finish(){
        void* ptr=nullptr;size_t n=0;
        if(!mz_zip_writer_finalize_heap_archive(&zip,&ptr,&n)||!ptr)throw std::runtime_error("DOCX directory");
        return CompletedZip(ptr,n);
    }
};
class Engine {
    JSRuntime* runtime=nullptr;
    JSContext* context=nullptr;
    std::unique_ptr<ZipBuilder> output;
    DraftSnapshot frozen;
    ULONGLONG limit=0;
    struct Value {
        JSContext* c;
        JSValue v;
        Value(JSContext* ctx,JSValue val):c(ctx),v(val){}
        Value(const Value&)=delete;
        ~Value(){JS_FreeValue(c,v);}
    };
    // Keep QuickJS storage alive until the synchronous conversion completes.
    struct Utf8 {
        JSContext* c;
        size_t n=0;
        const char* ptr;
        Utf8(JSContext* ctx,JSValueConst v):c(ctx),ptr(JS_ToCStringLen(ctx,&n,v)){}
        Utf8(const Utf8&)=delete;
        ~Utf8(){if(ptr)JS_FreeCString(c,ptr);}
    };
    static std::string str(JSContext* c,JSValueConst v){
        const Utf8 text(c,v);
        return text.ptr?std::string(text.ptr,text.n):"Missing value";
    }
    static Text display(JSContext* c,JSValueConst v){
        if(JS_IsNull(v)||JS_IsUndefined(v))return {};
        if(JS_VALUE_GET_TAG(v)==JS_TAG_INT){
            char local[16];
            auto end=std::to_chars(local,local+sizeof(local),JS_VALUE_GET_INT(v)).ptr;
            return Text(local,end);
        }
        // The desktop editor and QuickJS both address Unicode in UTF-16.
        // This preserves the exact rich-text offsets, including surrogate pairs.
        static_assert(sizeof(wchar_t)==sizeof(uint16_t));
        size_t length=0;
        const uint16_t* ptr=JS_ToCStringLenUTF16(c,&length,v);
        if(!ptr)throw std::runtime_error("Missing drawing value");
        auto release=[c](const uint16_t* p){JS_FreeCStringUTF16(c,p);};
        const std::unique_ptr<const uint16_t,decltype(release)> guard(ptr,release);
        return Text(ptr,ptr+length);
    }
    static int index(JSContext* c,JSValueConst arg){
        int32_t n=0;
        if(JS_ToInt32(c,&n,arg)<0||n<0)throw std::runtime_error("Invalid index");
        return n;
    }
    static Engine& self(JSContext* c){return *static_cast<Engine*>(JS_GetContextOpaque(c));}
    static JSValue invoke(JSContext* c,JSValueConst,int count,JSValueConst* a,int command){
        try{
            auto& me=self(c);
            if(command==1&&count==1){
                const Utf8 text(c,a[0]);
                if(!text.ptr)return JS_EXCEPTION;
                return JS_NewArrayBufferCopy(c,(const uint8_t*)text.ptr,text.n);
            }
            if(command==2&&count==2&&me.output){
                const int id=index(c,a[1]);
                const auto name=str(c,a[0]);
                if(id<103||id>110||name.rfind("word/media/image",0)!=0)throw std::runtime_error("Unknown asset");
                // The PE loader owns the artwork for the lifetime of the process.
                // Hand that immutable view to miniz, without copying it into QuickJS.
                const Resource resource(id);
                me.output->add(name,resource.data,resource.size);
                return JS_UNDEFINED;
            }
            if(command==3&&count==1){
                const auto src=str(c,a[0]);DWORD n=0;
                if(!CryptStringToBinaryA(src.c_str(),DWORD(src.size()),CRYPT_STRING_BASE64,nullptr,&n,nullptr,nullptr)||n>24*1024*1024)
                    throw std::runtime_error("Invalid image");
                Bytes buf(n);
                if(!CryptStringToBinaryA(src.c_str(),DWORD(src.size()),CRYPT_STRING_BASE64,buf.data(),&n,nullptr,nullptr))
                    throw std::runtime_error("Cannot decode image");
                return JS_NewArrayBufferCopy(c,buf.data(),n);
            }
            if(command==4&&count==2&&me.output&&JS_IsString(a[1])){
                const auto name=str(c,a[0]);
                const Utf8 text(c,a[1]);
                if(!text.ptr)return JS_EXCEPTION;
                // add_mem consumes the part synchronously before the borrowed view expires.
                me.output->add(name,reinterpret_cast<const uint8_t*>(text.ptr),text.n);
                return JS_UNDEFINED;
            }
            if(command==4&&count==4&&me.output){
                size_t n=0;auto ptr=JS_GetArrayBuffer(c,&n,a[1]);
                auto off=size_t(index(c,a[2])),size=size_t(index(c,a[3]));
                if(!ptr||off>n||size>n-off)throw std::runtime_error("ZIP buffer size");
                me.output->add(str(c,a[0]),ptr+off,size);return JS_UNDEFINED;
            }
            if(command==5&&count>0&&count<24&&me.commands.size()<64000){
                Command row;row.reserve(count);
                for(int i=0;i<count;i++)row.push_back(display(c,a[i]));
                me.commands.emplace_back(std::move(row));return JS_UNDEFINED;
            }
            if(command==6&&count==3&&me.output){
                me.output->fontPart(str(c,a[0]),index(c,a[1]),str(c,a[2]));return JS_UNDEFINED;
            }
            if(command==7&&count==1&&me.output){
                me.output->begin(index(c,a[0])!=0);return JS_UNDEFINED;
            }
            if(command==8&&count==1){
                const notice::Decoded checked(notice::decode(str(c,a[0])));
                return JS_UNDEFINED;
            }
            if(command==9&&count==1){
                const auto info=notice::figureInfo(str(c,a[0]));
                return JS_NewStringLen(c,info.data(),info.size());
            }
            throw std::runtime_error("Unexpected native callback");
        }catch(const std::exception& e){return JS_ThrowInternalError(c,"%s",e.what());}
    }
    void check(JSValueConst v){
        if(JS_IsException(v)){
            Value why(context,JS_GetException(context));
            throw std::runtime_error(str(context,why.v));
        }
    }
    void destroy(){
        if(context){JS_FreeContext(context);context=nullptr;}
        if(runtime){JS_FreeRuntime(runtime);runtime=nullptr;}
    }
public:
    Commands commands;
    Engine(const Engine&)=delete;
    Engine(){
        try{
            runtime=JS_NewRuntime();
            if(!runtime)throw std::bad_alloc();
            JS_SetMemoryLimit(runtime,192*1024*1024);
            JS_SetMaxStackSize(runtime,2*1024*1024);
            limit=GetTickCount64()+10000;
            JS_SetInterruptHandler(runtime,[](JSContext*,void* arg)->int{
                return GetTickCount64()>static_cast<Engine*>(arg)->limit;
            },this);
            context=JS_NewContext(runtime);
            if(!context)throw std::bad_alloc();
            JS_SetContextOpaque(context,this);
            Value global(context,JS_GetGlobalObject(context));
            int number=0;
            for(const char* name:{"__encode","__imagepart","__decode","__part","__emit","__fontpart","__beginZip","__checkNoticeLogo","__dispatchPhotoInfo"}){
                JS_SetPropertyStr(context,global.v,name,JS_NewCFunctionMagic(context,invoke,name,0,JS_CFUNC_generic_magic,++number));
            }
            Resource bundle(100);
            if(bundle.size<2||bundle.data[bundle.size-1])throw std::runtime_error("Truncated rule source");
            Value code(context,JS_Eval(context,reinterpret_cast<const char*>(bundle.data),bundle.size-1,"office-core.js",JS_EVAL_TYPE_GLOBAL));
            check(code.v);
        }catch(...){destroy();throw;}
    }
    ~Engine(){destroy();}
    // A snapshot is owned by the UI interpreter. Background jobs get only
    // immutable UTF-8, never JS values or pointers into a mutable document.
    DraftSnapshot snapshot(){
        if(!frozen)frozen=std::make_shared<const std::string>(call("draft"));
        return frozen;
    }
    std::string call(const std::string& action,const std::string& raw={}){
        if(action=="set"||action=="mark"||action=="load"||action=="loadTemplate"||action=="init"||
           action=="applyLogos"||action=="figure"||action=="peerLoad"||action=="append"||action=="compose"||action=="prepareFile"||action=="ledgerApply")
            frozen.reset();
        limit=GetTickCount64()+(action=="docx"?45000:8000);
        commands.clear();
        Value global(context,JS_GetGlobalObject(context));
        Value fn(context,JS_GetPropertyStr(context,global.v,"nativeRequest"));
        Value a(context,JS_NewStringLen(context,action.data(),action.size())),b(context,JS_NewStringLen(context,raw.data(),raw.size()));
        JSValueConst args[2]={a.v,b.v};
        Value promise(context,JS_Call(context,fn.v,JS_UNDEFINED,2,args));
        check(promise.v);
        if(JS_IsString(promise.v))return str(context,promise.v);
        while(JS_PromiseState(context,promise.v)==JS_PROMISE_PENDING){
            JSContext* job=nullptr;
            if(JS_ExecutePendingJob(runtime,&job)<=0)throw std::runtime_error("Offline operation did not finish");
        }
        Value value(context,JS_PromiseResult(context,promise.v));
        auto result=str(context,value.v);
        if(JS_PromiseState(context,promise.v)!=JS_PROMISE_FULFILLED)throw std::runtime_error(result);
        return result;
    }
    CompletedZip docx(){
        output=std::make_unique<ZipBuilder>();
        try{
            call("docx");
            auto file=output->finish();output.reset();return file;
        }catch(...){output.reset();throw;}
    }
};
