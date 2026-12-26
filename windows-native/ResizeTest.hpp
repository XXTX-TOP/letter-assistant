// Called only by --self-check on a hosted Windows worker. No screen capture:
// inspect the actual invalidation/child hit regions and our own GDI bitmap.
struct ResizePaintProbe {
    HWND hwnd;
    int paints=0,erases=0;
    HRGN damage=nullptr;
    static LRESULT CALLBACK observe(HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR data){
        auto& probe=*reinterpret_cast<ResizePaintProbe*>(data);
        if(m==WM_ERASEBKGND)++probe.erases;
        if(m==WM_PAINT&&GetUpdateRect(h,nullptr,FALSE)){
            ++probe.paints;
            if(probe.damage){
                // SetWindowPos can dispatch WM_PAINT before returning. Collect the region
                // before BeginPaint validates it, for synchronous and queued paints alike.
                HRGN update=CreateRectRgn(0,0,0,0);
                if(update&&GetUpdateRgn(h,update,FALSE)!=ERROR)
                    CombineRgn(probe.damage,probe.damage,update,RGN_OR);
                if(update)DeleteObject(update);
            }
        }
        return DefSubclassProc(h,m,w,l);
    }
    explicit ResizePaintProbe(HWND h):hwnd(h){
        if(!SetWindowSubclass(h,observe,1,reinterpret_cast<DWORD_PTR>(this)))
            throw std::runtime_error("Cannot observe toolbar redraw");
    }
    ~ResizePaintProbe(){
        RemoveWindowSubclass(hwnd,observe,1);
        if(damage)DeleteObject(damage);
    }
};

inline void Workspace::checkResize(HWND editor){
    RECT initial{};GetWindowRect(win,&initial);
    const int initialDpi=ui.dpi;
    const auto saved=model.call("draft");
    model.call("print");const auto print=model.commands;
    const auto pages=canvas.book.pages;
    const auto oldForm=form.offset;
    focusField(lookup.at(editor));SendMessageW(editor,EM_SETSEL,3,7);
    showNotice=true;SetWindowTextW(get(NOTE_TEXT),L"合成测试  ·  拖动窗口边框后检查工具栏");
    canvas.fit=false;canvas.zoom=120;resize();
    auto bounds=[&](HWND item){
        RECT r{};GetWindowRect(item,&r);MapWindowPoints(nullptr,win,(POINT*)&r,2);return r;
    };
    auto drain=[&]{
        // Deliver pending paint only. Forcing invalidation here would mask stale pixels.
        RedrawWindow(win,nullptr,nullptr,RDW_ALLCHILDREN|RDW_UPDATENOW);
    };
    auto size=[&](int w,int h){
        if(!SetWindowPos(win,nullptr,0,0,px(w),px(h),SWP_NOZORDER|SWP_NOACTIVATE|SWP_NOMOVE))
            throw std::runtime_error("Cannot resize test window");
    };
    std::string errors;
    auto expect=[&](bool ok,const char* failure){
        if(!ok&&errors.find(failure)==std::string::npos)errors+=" "+std::string(failure);
    };
    auto check=[&]{
        const auto area=client(win),preview=bounds(view),formBounds=bounds(panel);
        expect(preview.left==formWidth&&preview.right==area.right&&preview.top==formBounds.top&&
               formBounds.right==formWidth-1&&preview.bottom==formBounds.bottom,"pane-bounds");
        std::vector<RECT> controls;
        for(int id:{BRAND,CHOOSER,NEW_DOC,OPEN_DOC,SAVE_DOC,ARCHIVE,PDF_DOC,WORD_DOC,BOLD_MARK,
                    LINE_MARK,RED_MARK,CLEAR_MARK,EMBED,CHECK_DOC,COLLABORATE,PROOF,ZOOM_OUT,ZOOM_IN,
                    ZOOM_FIT,NOTE_TEXT,SHOW_LOG,FONT_GUIDE,DISMISS_NOTE}){
            HWND h=get(id);if(!IsWindowVisible(h))continue;
            auto r=bounds(h);
            expect(r.left>=0&&r.right<=area.right&&r.top>=0&&r.bottom<=preview.top,"toolbar-clipped");
            for(const auto& prev:controls){
                RECT overlap{};expect(!IntersectRect(&overlap,&prev,&r),"toolbar-overlap");
            }
            controls.push_back(r);
            if(id!=BRAND&&id!=PROOF&&id!=NOTE_TEXT){
                POINT center{(r.left+r.right)/2,(r.top+r.bottom)/2};
                expect(ChildWindowFromPointEx(win,center,CWP_SKIPINVISIBLE)==h,"wrong-hit-target");
            }
        }
        expect(IsWindowVisible(get(WORD_DOC))&&IsWindowVisible(get(ZOOM_FIT))&&
               IsWindowVisible(get(DISMISS_NOTE)),"missing-actions");
        if(canvas.book.warning.empty()){
            HWND proof=get(PROOF);
            const auto label=contents(proof);
            const auto percent=std::to_wstring(integer(canvas.scale*144000./ui.dpi))+L"%";
            expect(IsWindowVisible(proof)&&label.ends_with(percent),"missing-zoom-label");
            HDC dc=GetDC(proof);
            if(!dc)throw std::runtime_error("Cannot measure preview status");
            auto old=SelectObject(dc,(HFONT)SendMessageW(proof,WM_GETFONT,0,0));
            RECT needed{};
            DrawTextW(dc,label.c_str(),int(label.size()),&needed,DT_CALCRECT|DT_SINGLELINE|DT_NOPREFIX);
            SelectObject(dc,old);ReleaseDC(proof,dc);
            expect(needed.right>0&&needed.right+px(2)<=client(proof).right,"truncated-zoom-label");
        }
        if(!canvas.fit){
            expect(canvas.zoom==120&&integer(canvas.scale*144000./ui.dpi)==120,"manual-120");
            int lo=0,hi=0;
            if(canvas.w>client(view).right)expect(GetScrollRange(view,SB_HORZ,&lo,&hi)&&hi>lo,"manual-pan");
        }else{
            const auto desired=std::min((client(view).right-2.*canvas.gap)/canvas.book.width,ui.dpi/1440.*1.4);
            expect(std::abs(canvas.scale-desired)<1e-8,"fit-width");
        }
        DWORD a=0,b=0;SendMessageW(editor,EM_GETSEL,(WPARAM)&a,(LPARAM)&b);
        expect(IsWindow(editor)&&a==3&&b==7,"lost-selection");
    };
    // The virtual display can cap two wide requests to the same width.
    // Record that cap but use a short guaranteed drag below it for the pixel probe.
    size(1120,720);drain();const int wideStart=client(win).right;
    size(1134,720);drain();const int wideEnd=client(win).right;
    size(740,720);drain();const int narrowStart=client(win).right;
    std::string trace=" wide="+std::to_string(wideStart)+"->"+std::to_string(wideEnd);
    ResizePaintProbe word(get(WORD_DOC)),fit(get(ZOOM_FIT)),note(get(DISMISS_NOTE));
    const RECT before[]={bounds(word.hwnd),bounds(fit.hwnd),bounds(note.hwnd)};
    SendMessageW(win,WM_ENTERSIZEMOVE,0,0);
    ResizePaintProbe parent(win);
    parent.damage=CreateRectRgn(0,0,0,0);
    if(!parent.damage)throw std::runtime_error("Cannot observe toolbar region");
    for(int width:{754,740,711,796,922,969,1080,1113,1129,1120,1134,1040,1270}){
        const auto prior=bounds(get(WORD_DOC));
        const int w=word.paints,f=fit.paints,n=note.paints;
        size(width,720);
        const auto moved=bounds(get(WORD_DOC));
        drain();check();
        if(width==754){
            trace+=" narrow="+std::to_string(narrowStart)+"->"+std::to_string(client(win).right)+
                " origin="+std::to_string(prior.left)+"->"+std::to_string(moved.left)+
                " paints="+std::to_string(parent.paints)+" erases="+std::to_string(parent.erases);
            expect(moved.left-prior.left==px(754)-px(740),"no-real-drag");
            // Replay the real damage region over old blue pixels in memory. Check
            // all three newly exposed gaps, even if the hosted window is off screen.
            expect(parent.paints>0&&parent.erases>0,"missing-parent-paint");
            RECT strip{0,0,client(win).right,px(141)};
            HDC ref=GetDC(win);auto bitmap=CreateCompatibleBitmap(ref,strip.right,strip.bottom);ReleaseDC(win,ref);
            DeviceContext target;
            if(!bitmap||!target.dc)throw std::runtime_error("Cannot allocate gap probe");
            auto old=SelectObject(target.dc,bitmap);
            fillRect(target.dc,strip,Theme::blue);
            SelectClipRgn(target.dc,parent.damage);
            SendMessageW(win,WM_ERASEBKGND,(WPARAM)target.dc,0);
            SelectClipRgn(target.dc,nullptr);
            LOGBRUSH bg{};GetObjectW(ui.toolbar,sizeof(bg),&bg);
            int i=0;
            for(auto h:{word.hwnd,fit.hwnd,note.hwnd}){
                const auto now=bounds(h);
                POINT gap{now.left-px(3),(now.top+now.bottom)/2};
                expect(PtInRect(&before[i++],gap),"gap-outside-old-button");
                expect(ChildWindowFromPointEx(win,gap,CWP_SKIPINVISIBLE)==win,"old-button-still-clickable");
                expect(PtInRegion(parent.damage,gap.x,gap.y),"old-position-not-invalidated");
                expect(GetPixel(target.dc,gap.x,gap.y)==bg.lbColor,"old-position-not-cleared");
            }
            SelectObject(target.dc,old);DeleteObject(bitmap);
            DeleteObject(parent.damage);parent.damage=nullptr;
        }
        if(prior.left!=moved.left)
            expect(word.paints>w&&fit.paints>f&&note.paints>n,"stale-moving-controls");
        // Inspect pixels only after validating the real WM_PAINT and hit regions.
        if(width==754){
            expect(contents(get(PROOF)).ends_with(L"120%"),"missing-120-percent");
            screenshot(root/L"resize-toolbar.png",false,true);
        }
    }
    SendMessageW(win,WM_EXITSIZEMOVE,0,0);
    SendMessageW(view,WM_HSCROLL,SB_RIGHT,0);
    expect(GetScrollPos(view,SB_HORZ)>0,"manual-right-edge");
    SendMessageW(view,WM_HSCROLL,SB_LEFT,0);
    expect(GetScrollPos(view,SB_HORZ)==0,"manual-left-edge");
    SendMessageW(view,WM_HSCROLL,SB_RIGHT,0);
    canvas.resetPosition();canvas.arrange(view,ui);
    expect(GetScrollPos(view,SB_HORZ)==0&&!canvas.fit&&canvas.zoom==120,"reset-view-position");
    // A rounded owner-drawn button must erase even the corners of an old blue button.
    {
        const auto item=client(get(WORD_DOC));
        HDC ref=GetDC(win);auto bitmap=CreateCompatibleBitmap(ref,item.right,item.bottom);ReleaseDC(win,ref);
        DeviceContext target;
        if(!bitmap||!target.dc)throw std::runtime_error("Cannot allocate toolbar probe");
        auto old=SelectObject(target.dc,bitmap);
        fillRect(target.dc,item,Theme::blue);
        DRAWITEMSTRUCT draw{ODT_BUTTON,WORD_DOC,0,ODA_DRAWENTIRE,0,get(WORD_DOC),target.dc,item,0};
        SendMessageW(win,WM_DRAWITEM,WORD_DOC,(LPARAM)&draw);
        LOGBRUSH background{};GetObjectW(ui.toolbar,sizeof(background),&background);
        expect(GetPixel(target.dc,0,0)==background.lbColor&&GetPixel(target.dc,item.right-1,item.bottom-1)==background.lbColor,
               "stale-rounded-corners");
        SelectObject(target.dc,old);DeleteObject(bitmap);
    }
    // Re-enter the split workspace after a real menu command at a different
    // width. A toolbar which only follows WM_SIZE can otherwise stay hidden.
    SendMessageW(win,WM_COMMAND,PRINT_VIEW,0);
    size(790,670);drain();
    expect(fullPage&&!IsWindowVisible(panel)&&!IsWindowVisible(get(BOLD_MARK))&&
           bounds(view).left==0&&bounds(view).right==client(win).right,"full-page-layout");
    expect(!canvas.fit&&canvas.zoom==120&&IsWindowVisible(get(ZOOM_FIT)),"full-page-zoom");
    SendMessageW(win,WM_COMMAND,PRINT_VIEW,0);drain();check();
    expect(!fullPage&&IsWindowVisible(panel)&&IsWindowVisible(get(BOLD_MARK)),"split-toolbar");
    ShowWindow(win,SW_MAXIMIZE);drain();check();
    ShowWindow(win,SW_RESTORE);drain();check();
    auto dpiChange=[&](int dpi){
        RECT suggested{0,0,MulDiv(1024,dpi,96),MulDiv(704,dpi,96)};
        SendMessageW(win,WM_DPICHANGED,MAKELONG(dpi,dpi),(LPARAM)&suggested);
        drain();expect(ui.dpi==dpi,"dpi-stale");check();
        LOGFONTW face{};
        auto current=(HFONT)SendMessageW(editor,WM_GETFONT,0,0);
        expect(current==ui.normal&&GetObjectW(current,sizeof(face),&face)&&
               face.lfHeight==-MulDiv(15,dpi,96),"editor-font-dpi");
    };
    dpiChange(120);dpiChange(144);dpiChange(initialDpi);
    SendMessageW(get(ZOOM_FIT),BM_CLICK,0,0);
    expect(canvas.fit&&!(GetWindowLongPtrW(view,GWL_STYLE)&WS_HSCROLL),"fit-click");size(970,637);drain();check();
    size(1310,850);drain();check();
    showNotice=false;
    SetWindowPos(win,nullptr,initial.left,initial.top,initial.right-initial.left,initial.bottom-initial.top,
                 SWP_NOZORDER|SWP_NOACTIVATE);
    resize();arrangeFields(oldForm);drain();
    expect(canvas.book.pages==pages&&model.call("draft")==saved,"changed-paper-or-draft");
    model.call("print");expect(print==model.commands,"changed-print-instructions");
    if(!errors.empty())throw std::runtime_error("Resize regression:"+errors+trace);
    storage::put(root/L"resize-proof.txt","Native drag, three old gaps, buttons and corners, hit targets, full-page/split toolbar, maximize/restore, 120/144 DPI, visible 120% label, fit, selection, A4 and print model passed."+trace);
}
