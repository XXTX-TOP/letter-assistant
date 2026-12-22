#pragma once

// Move siblings as one operation. Do not let Windows copy pixels from the old
// rectangle onto an adjacent button. Keep the whole list for the low-resource
// fallback: a failed DeferWindowPos discards the earlier queued positions too.
class WorkspacePositions {
    struct Move {HWND window;int x,y,w,h;UINT flags;};
    std::vector<Move> moves;
public:
    WorkspacePositions(){moves.reserve(32);}
    void add(HWND window,int x,int y,int width,int height,bool visible=true){
        if(!window)return;
        bool shown=(GetWindowLongPtrW(window,GWL_STYLE)&WS_VISIBLE)!=0;
        if(!shown&&!visible)return;
        UINT flags=SWP_NOACTIVATE|SWP_NOZORDER|SWP_NOCOPYBITS;
        if(!visible)flags|=SWP_HIDEWINDOW|SWP_NOMOVE|SWP_NOSIZE;
        else if(!shown)flags|=SWP_SHOWWINDOW;
        else{
            RECT now{};GetWindowRect(window,&now);
            MapWindowPoints(nullptr,GetParent(window),(POINT*)&now,2);
            if(now.left==x&&now.top==y&&now.right==x+width&&now.bottom==y+height)return;
        }
        moves.push_back({window,x,y,std::max(1,width),std::max(1,height),flags});
    }
    void apply(){
        if(moves.empty())return;
        HDWP batch=BeginDeferWindowPos(int(moves.size()));
        for(const auto& m:moves){
            if(!batch)break;
            batch=DeferWindowPos(batch,m.window,nullptr,m.x,m.y,m.w,m.h,m.flags);
        }
        if(batch&&EndDeferWindowPos(batch))return;
        for(const auto& m:moves)
            SetWindowPos(m.window,nullptr,m.x,m.y,m.w,m.h,m.flags);
    }
};
