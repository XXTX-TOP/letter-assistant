// Only called by linux.py in a disposable directory, one process per synthetic case.
#define _POSIX_C_SOURCE 200809L
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <time.h>
#include <rime_api.h>

static uint64_t ns(void) {
    struct timespec t;
    if (clock_gettime(CLOCK_MONOTONIC, &t)) exit(2);
    return (uint64_t)t.tv_sec * 1000000000u + (uint64_t)t.tv_nsec;
}
static int sample(RimeApi *api, RimeSessionId id, const char *keys, const char *simp, const char *trad) {
    char active[128] = {0};
    if (!api->select_schema(id, "luna_pinyin_simp") ||
        !api->get_current_schema(id, active, sizeof(active)) ||
        strcmp(active, "luna_pinyin_simp")) return 3;
    api->set_option(id, "ascii_mode", 0);
    api->set_option(id, "incognito_mode", 1);
    api->set_option(id, "zh_simp", 1);
    if (api->get_option(id, "ascii_mode") || !api->get_option(id, "zh_simp")) return 4;
    printf("version\t%s\n", api->get_version());
    for (size_t i=0;keys[i];i++) {
        RIME_STRUCT(RimeContext, c);
        const uint64_t a=ns();
        const int handled=api->process_key(id,(unsigned char)keys[i],0);
        const uint64_t b=ns();
        const int ok=api->get_context(id,&c);
        const uint64_t d=ns();
        if (!ok) return 5;
        const int n=c.menu.num_candidates;
        int good=handled && n>=0 && (!n || c.menu.candidates) && c.menu.page_no==0;
        int exact=0, either=0;
        for (int j=0;good && j<n && j<5;j++) {
            const char *s=c.menu.candidates[j].text;
            if (!s || !*s){good=0;break;}
            if (!exact && !strcmp(s,simp)) exact=j+1;
            if (!either && (!strcmp(s,simp)||!strcmp(s,trad))) either=j+1;
        }
        api->free_context(&c);
        if (!good || (!keys[i+1] && !n)) return 6;
        printf("%zu\t%d\t%d\t%d\t%llu\t%llu\n",i+1,n,exact,either,
            (unsigned long long)(b-a),(unsigned long long)(d-b));
    }
    return 0;
}
int main(int argc,char **argv) {
    if (argc!=4 || !*argv[1] || strlen(argv[1])>16 ||
        strspn(argv[1],"abcdefghijklmnopqrstuvwxyz")!=strlen(argv[1])) return 2;
    RimeApi *api=rime_get_api();
    if (!api || !RIME_API_AVAILABLE(api,get_version)) return 2;
    RIME_STRUCT(RimeTraits, t);
    t.app_name="rime.letter_probe";
    t.shared_data_dir="/usr/share/rime-data";
    t.prebuilt_data_dir="/usr/share/rime-data/build";
    t.user_data_dir="./clean"; t.staging_dir="../stage"; t.log_dir="./logs";
    t.min_log_level=2;
    api->setup(&t);api->initialize(&t);
    RimeSessionId id=api->create_session();
    int result=id ? sample(api,id,argv[1],argv[2],argv[3]) : 7;
    if (id) api->destroy_session(id);
    api->finalize();
    return result;
}
