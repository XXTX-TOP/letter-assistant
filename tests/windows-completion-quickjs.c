// Run the same embedded JS resource and synthetic harness in pinned QuickJS.
#include "quickjs.h"
#include <stdio.h>
#include <stdlib.h>
static JSValue print_line(JSContext *ctx, JSValueConst self,int argc,JSValueConst *argv) {
    (void)self;
    if(argc!=1)return JS_ThrowTypeError(ctx,"one line required");
    const char *s=JS_ToCString(ctx,argv[0]);if(!s)return JS_EXCEPTION;
    puts(s);JS_FreeCString(ctx,s);return JS_UNDEFINED;
}
static int run(JSContext *ctx,const char *path) {
    FILE *f=fopen(path,"rb");if(!f)return 1;
    if(fseek(f,0,SEEK_END)){fclose(f);return 1;}
    long n=ftell(f);if(n<0||n>32*1024*1024||fseek(f,0,SEEK_SET)){fclose(f);return 1;}
    char *p=malloc((size_t)n+1);if(!p){fclose(f);return 1;}
    if(fread(p,1,(size_t)n,f)!=(size_t)n){free(p);fclose(f);return 1;}
    fclose(f);p[n]=0;JSValue out=JS_Eval(ctx,p,(size_t)n,"public-synthetic.js",JS_EVAL_TYPE_GLOBAL);free(p);
    if(JS_IsException(out)){JSValue ex=JS_GetException(ctx);const char *s=JS_ToCString(ctx,ex);fprintf(stderr,"%s\n",s?s:"JS exception");if(s)JS_FreeCString(ctx,s);JS_FreeValue(ctx,ex);JS_FreeValue(ctx,out);return 1;}
    JS_FreeValue(ctx,out);return 0;
}
int main(int argc,char **argv) {
    if(argc!=4)return 2;
    JSRuntime *rt=JS_NewRuntime();if(!rt)return 2;
    JS_SetMemoryLimit(rt,512*1024*1024);JS_SetMaxStackSize(rt,8*1024*1024);
    JSContext *ctx=JS_NewContext(rt);if(!ctx){JS_FreeRuntime(rt);return 2;}
    JSValue g=JS_GetGlobalObject(ctx);JS_SetPropertyStr(ctx,g,"print",JS_NewCFunction(ctx,print_line,"print",1));JS_FreeValue(ctx,g);
    int result=run(ctx,argv[1])||run(ctx,argv[2])||run(ctx,argv[3]);JS_FreeContext(ctx);JS_FreeRuntime(rt);return result;
}
