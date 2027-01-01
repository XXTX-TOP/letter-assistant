/* A consumer of the exported header. No rendering, JS engine or model access. */
#include "letter_words.h"
#include <assert.h>
#include <inttypes.h>
#include <stdio.h>
int main(void) {
    static uint16_t words[23500];
    uint32_t rows, units, n;
    assert(scanf("%"SCNu32" %"SCNu32" %"SCNu32,&rows,&units,&n)==3);
    assert(units<=23500 && rows==4275 && n>10000);
    for(uint32_t i=0;i<units;i++) assert(scanf("%"SCNu16,&words[i])==1);
    assert(!la_words_open_v1(NULL,units,rows));
    assert(!la_words_open_v1(words,units-1,rows));
    assert(!la_words_open_v1(words,units,0));
    assert(!la_words_open_v1(words,units,4401));
    assert(!la_words_open_v1(words,23501,rows));
    const uint16_t duplicate[]={3,5,7,0x4e01,0x4e00,0x4e01,0x4e00};
    const uint16_t reverse[]={3,5,7,0x4e01,0x4e00,0x4e00,0x4e01};
    const uint16_t bad[]={2,4,0x4e01,0xd800};
    assert(!la_words_open_v1(duplicate,7,2));
    assert(!la_words_open_v1(reverse,7,2));
    assert(!la_words_open_v1(bad,4,1));
    la_words_v1 *handle=la_words_open_v1(words,units,rows);
    assert(handle);
    /* Prove no host table is borrowed through lookup. */
    for(uint32_t i=0;i<units;i++) words[i]=0;
    assert(la_words_find_v1(NULL,3,0,0,0,0)==-2);
    assert(la_words_find_v1(handle,2,0,0,0,0)==-2);
    assert(la_words_find_v1(handle,9,0,0,0,0)==-2);
    assert(la_words_find_v1(handle,3,0x4e004e01,0xd800,0,0)==-2);
    for(uint32_t i=0;i<n;i++) {
        uint32_t len,a,b,c,d;
        int32_t expected;
        assert(scanf("%"SCNu32" %"SCNu32" %"SCNu32" %"SCNu32" %"SCNu32" %"SCNd32,
                     &len,&a,&b,&c,&d,&expected)==6);
        assert(la_words_find_v1(handle,len,a,b,c,d)==expected);
    }
    la_words_close_v1(handle);
    la_words_close_v1(NULL);
    printf("%"PRIu32"\n",n);
    return 0;
}
