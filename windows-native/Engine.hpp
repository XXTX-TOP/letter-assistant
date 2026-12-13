#pragma once
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0601
#endif
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <wincrypt.h>
#include <cstdint>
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
struct ZipBuilder {
    mz_zip_archive zip{};
    ZipBuilder(){
        if(!mz_zip_writer_init_heap(&zip,0,64*1024))throw std::runtime_error("ZIP allocation");
    }
    ~ZipBuilder(){mz_zip_writer_end(&zip);}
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
    Bytes finish(){
        void* ptr=nullptr;size_t n=0;
        if(!mz_zip_writer_finalize_heap_archive(&zip,&ptr,&n)||!ptr)throw std::runtime_error("DOCX directory");
        std::unique_ptr<void,decltype(&mz_free)> p(ptr,mz_free);
        return Bytes((const uint8_t*)ptr,(const uint8_t*)ptr+n);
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
    static std::string str(JSContext* c,JSValueConst v){
        size_t n=0;const char* ptr=JS_ToCStringLen(c,&n,v);
        if(!ptr)return "Missing value";
        std::string text(ptr,n);JS_FreeCString(c,ptr);return text;
    }
    static Text display(JSContext* c,JSValueConst v){
        size_t length=0;
        const char* ptr=JS_ToCStringLen(c,&length,v);
        if(!ptr)throw std::runtime_error("Missing drawing value");
        try{
            Text result=wide(std::string_view(ptr,length));
            JS_FreeCString(c,ptr);return result;
        }catch(...){JS_FreeCString(c,ptr);throw;}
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
                const auto text=str(c,a[0]);
                return JS_NewArrayBufferCopy(c,(const uint8_t*)text.data(),text.size());
            }
            if(command==2&&count==1){
                int id=index(c,a[0]);
                if(id<103||id>110)throw std::runtime_error("Unknown asset");
                Resource resource(id);return JS_NewArrayBufferCopy(c,resource.data,resource.size);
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
            for(const char* name:{"__encode","__resource","__decode","__part","__emit","__fontpart"}){
                JS_SetPropertyStr(context,global.v,name,JS_NewCFunctionMagic(context,invoke,name,0,JS_CFUNC_generic_magic,++number));
            }
            Resource bundle(100);
            // QuickJS requires one trailing NUL beyond the supplied source length.
            std::string script((const char*)bundle.data,bundle.size);
            Value code(context,JS_Eval(context,script.c_str(),script.size(),"office-core.js",JS_EVAL_TYPE_GLOBAL));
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
        if(action=="set"||action=="mark"||action=="load"||action=="init"||action=="append"||action=="compose"||action=="prepareFile")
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
    Bytes docx(){
        output=std::make_unique<ZipBuilder>();
        try{
            call("docx");
            auto bytes=output->finish();output.reset();return bytes;
        }catch(...){output.reset();throw;}
    }
};
