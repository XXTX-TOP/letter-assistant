// Diagnostic microkernel. Match ECMAScript /\s/ and valid surrogate pairs.
#include <cstddef>
#include <cstdint>
#if defined(__aarch64__)
#include <arm_neon.h>
#endif
static inline bool space(uint16_t c) {
    return (c>=9&&c<=13)||c==32||c==160||c==0x1680||(c>=0x2000&&c<=0x200a)
        ||c==0x2028||c==0x2029||c==0x202f||c==0x205f||c==0x3000||c==0xfeff;
}
extern "C" uint32_t count_units(const uint16_t* p,uint32_t n) {
    uint32_t count=0;
    for(uint32_t i=0;i<n;){
#if defined(__aarch64__) && defined(CJK_NEON)
        // Skip eight common CJK characters only when every lane is in range.
        if(n-i>=8 && vmaxvq_u16(vsubq_u16(vld1q_u16(p+i),vdupq_n_u16(0x3400)))<=0x9fff-0x3400){
            count+=8;i+=8;continue;
        }
#endif
        auto c=p[i++];
        if(!space(c) && !(c>=0xd800&&c<=0xdbff&&i<n&&p[i]>=0xdc00&&p[i]<=0xdfff))count++;
    }
    return count;
}
