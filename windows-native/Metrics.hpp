#pragma once
#include "Engine.hpp"

// A read-only PE resource, shared by layout workers, the window and PDF.
// Record size is four bytes per BMP character. Signed/variable-length fields
// and arbitrary user fonts are deliberately kept out of this path.
class NominalMetrics {
    Resource data;
    explicit NominalMetrics(int face):data(111+face){
        if(data.size!=4*65536)throw std::runtime_error("内置字宽数据不完整。");
    }
public:
    struct Entry { uint16_t glyph,advance; };
    static const NominalMetrics& at(int face){
        static const NominalMetrics fang(0),song(1);
        return face?song:fang;
    }
    Entry read(wchar_t c)const{
        Entry e;static_assert(sizeof(e)==4&&sizeof(c)==2);
        memcpy(&e,data.data+4*uint16_t(c),4);
        return e;
    }
    static int scaled(int sum,int size){
        return int((int64_t(sum)*size+500)/1000);
    }
    int measure(const Text& s,int size)const{
        int total=0;
        for(wchar_t c:s){
            auto e=read(c);
            if(!e.glyph)return -1;
            total+=e.advance;
        }
        return scaled(total,size);
    }
    // One forward scan per line. Keep the cumulative (not individually
    // rounded) advance of every character to place split rich text runs.
    bool line(const wchar_t* s,int n,int size,int room,int* edges,int& fit)const{
        int total=0;fit=0;
        for(int i=0;i<n;i++){
            const auto e=read(s[i]);
            if(!e.glyph||!e.advance||s[i]<32)return false;
            total+=e.advance;
            edges[i]=scaled(total,size);
            if(edges[i]>room&&i)break;
            fit=i+1;
        }
        return true;
    }
};
