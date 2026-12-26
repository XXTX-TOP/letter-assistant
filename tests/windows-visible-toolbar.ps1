# Run against the installed Win32 editor on a disposable, clean hosted VM.
# Read only this process's toolbar. Never read the desktop or use global input.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or !$IsWindows) {
    throw 'Requires a GitHub-hosted Windows VM'
}
$exe = Join-Path $env:LOCALAPPDATA 'Programs\XXTX-Letter-Native\LetterNative.exe'
if (Test-Path (Join-Path $env:LOCALAPPDATA 'XXTX-Letter-Native')) { throw 'Expected empty profile' }
if ((Get-FileHash $exe).Hash -ne (Get-FileHash '.\LetterNative.exe').Hash) { throw 'Unexpected program' }
if (!(Test-Path 'ui-proof\success.txt')) { throw 'Native control tests did not finish' }
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class ToolbarProbe {
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int left, top, right, bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct Point { public int x, y; }
    [DllImport("user32")] static extern bool GetClientRect(IntPtr w, out Rect r);
    [DllImport("user32")] static extern bool GetWindowRect(IntPtr w, out Rect r);
    [DllImport("user32")] static extern int MapWindowPoints(IntPtr src, IntPtr dst, ref Rect r, int count);
    [DllImport("user32")] static extern IntPtr GetDlgItem(IntPtr w, int id);
    [DllImport("user32")] static extern IntPtr ChildWindowFromPointEx(IntPtr w, Point p, uint flags);
    [DllImport("user32")] static extern bool IsWindowVisible(IntPtr w);
    [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint pid);
    [DllImport("user32",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder s, int count);
    [DllImport("user32")] public static extern int GetDpiForWindow(IntPtr w);
    [DllImport("user32")] static extern bool SetWindowPos(IntPtr w, IntPtr z, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32")] static extern bool RedrawWindow(IntPtr w, IntPtr rect, IntPtr region, uint flags);
    [DllImport("user32")] static extern IntPtr GetDCEx(IntPtr w, IntPtr region, uint flags);
    [DllImport("user32")] static extern int ReleaseDC(IntPtr w, IntPtr dc);
    [DllImport("gdi32")] static extern bool BitBlt(IntPtr dst,int x,int y,int w,int h,IntPtr src,int sx,int sy,int mode);
    [DllImport("user32",CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(
        IntPtr w,uint msg,IntPtr wp,IntPtr lp,uint flags,uint timeout,out UIntPtr result);
    public static void Check(IntPtr w, uint pid) {
        var cls=new StringBuilder(128);
        uint owner;
        if(w==IntPtr.Zero || GetWindowThreadProcessId(w,out owner)==0 || owner!=pid ||
           GetClassName(w,cls,cls.Capacity)==0 || cls.ToString()!="XXTX.Letter.Windows" || !IsWindowVisible(w))
            throw new Exception("Expected the private editor window");
    }
    public static void Sizing(IntPtr w, bool begin) {
        UIntPtr result;
        if(SendMessageTimeout(w,begin?0x231u:0x232u,IntPtr.Zero,IntPtr.Zero,2,3000,out result)==IntPtr.Zero)
            throw new Exception("Sizing message timed out");
    }
    public static int Size(IntPtr w,int width,int height) {
        Rect r;
        if(!SetWindowPos(w,IntPtr.Zero,8,8,width,height,0x40) || !GetClientRect(w,out r))
            throw new Exception("Could not resize the application");
        return r.right;
    }
    public static Rect Button(IntPtr w,int id) {
        var control=GetDlgItem(w,id);
        Rect r,client;
        if(control==IntPtr.Zero || !IsWindowVisible(control) || !GetWindowRect(control,out r) || !GetClientRect(w,out client))
            throw new Exception("Missing action "+id);
        MapWindowPoints(IntPtr.Zero,w,ref r,2);
        var point=new Point{x=(r.left+r.right)/2,y=(r.top+r.bottom)/2};
        if(r.right>client.right || r.left<0 || r.top<0 || r.bottom>client.bottom ||
           ChildWindowFromPointEx(w,point,1)!=control) throw new Exception("Clipped or blocked action "+id);
        return r;
    }
    public static void Copy(IntPtr w,IntPtr dst,int width,int height) {
        // No WM_PRINT, InvalidateRect or UpdateWindow before this read.
        var dc=GetDCEx(w,IntPtr.Zero,2); // DCX_CACHE, include painted child areas.
        if(dc==IntPtr.Zero) throw new Exception("No client surface");
        try {
            if(!BitBlt(dst,0,0,width,height,dc,0,0,0x00CC0020))
                throw new Exception("Cannot copy client pixels");
        } finally { ReleaseDC(w,dc); }
    }
    public static void Redraw(IntPtr w) {
        if(!RedrawWindow(w,IntPtr.Zero,IntPtr.Zero,0x185)) throw new Exception("No reference frame");
    }
}
'@
function Save-ToolbarFrame([int]$width, [string]$label) {
    [ToolbarProbe]::Check($hwnd, $app.Id)
    $image = [Drawing.Bitmap]::new($width, [int](141 * $scale), [Drawing.Imaging.PixelFormat]::Format24bppRgb)
    try {
        $g = [Drawing.Graphics]::FromImage($image)
        try {
            $dst = $g.GetHdc()
            try { [ToolbarProbe]::Copy($hwnd, $dst, $width, $image.Height) }
            finally { $g.ReleaseHdc($dst) }
        } finally { $g.Dispose() }
        $path = Join-Path $PWD "ui-proof/toolbar-$label.png"
        $image.Save($path, [Drawing.Imaging.ImageFormat]::Png)
        # The three gaps immediately before the moved buttons must be clear.
        $bg = $image.GetPixel(2,2).ToArgb()
        if ($bg -ne [Drawing.Color]::FromArgb(246,248,251).ToArgb()) { throw "Missing toolbar surface at $label" }
        foreach ($id in @(104,119,132)) {
            $r = [ToolbarProbe]::Button($hwnd,$id)
            $color = $image.GetPixel(($r.left - [int](3 * $scale)),[int](($r.top + $r.bottom) / 2)).ToArgb()
            if ($color -ne $bg) { throw "Residual pixels before button $id at $label" }
        }
        $word = [ToolbarProbe]::Button($hwnd,104)
        if ($image.GetPixel(($word.left + [int](6 * $scale)),[int](($word.top + $word.bottom) / 2)).ToArgb() -eq $bg) {
            throw "Blank export button at $label"
        }
        return (Get-FileHash $path).Hash
    } finally { $image.Dispose() }
}
$app = Start-Process -FilePath $exe -PassThru
try {
    $limit = [DateTime]::UtcNow.AddSeconds(15)
    do {
        Start-Sleep -Milliseconds 80
        $app.Refresh()
        if ($app.HasExited -or [DateTime]::UtcNow -gt $limit) { throw 'No application window' }
        $hwnd = $app.MainWindowHandle
    } while ($hwnd -eq [IntPtr]::Zero)
    [ToolbarProbe]::Check($hwnd, $app.Id)
    $scale = [ToolbarProbe]::GetDpiForWindow($hwnd) / 96.0
    $last = [ToolbarProbe]::Size($hwnd, [int](740 * $scale), [int](620 * $scale))
    Start-Sleep -Milliseconds 400
    $origin = [ToolbarProbe]::Button($hwnd,104).left
    [ToolbarProbe]::Sizing($hwnd,$true)
    # Check the small shift from the reported failure, then both directions
    # across the compact toolbar breakpoint while the resize loop is open.
    foreach ($size in @(754, 960, 816)) {
        $width = [ToolbarProbe]::Size($hwnd, [int]($size * $scale), [int](620 * $scale))
        Start-Sleep -Milliseconds 180
        $left = [ToolbarProbe]::Button($hwnd,104).left
        if ($size -eq 754 -and (($width - $last) -le 0 -or ($left - $origin) -ne ($width - $last))) {
            throw 'Button did not track the real width change'
        }
        if ($size -eq 960 -and $width -lt 920 * $scale) { throw 'Wide toolbar not reached' }
        $actual = Save-ToolbarFrame $width "live-$size"
        # A fresh redraw is the independent reference, never the observed frame.
        [ToolbarProbe]::Redraw($hwnd)
        Start-Sleep -Milliseconds 100
        $clean = Save-ToolbarFrame $width "reference-$size"
        if ($actual -ne $clean) { throw "Toolbar differs after a forced redraw at $size" }
        Write-Output "PASS visible HWND toolbar $size client $width word $left live and reference $actual"
    }
    [ToolbarProbe]::Sizing($hwnd,$false)
    if (!$app.CloseMainWindow() -or !$app.WaitForExit(6000) -or $app.ExitCode -ne 0) { throw 'Unclean exit' }
} finally {
    if (!$app.HasExited) { $app.Kill() }
    $app.Dispose()
}
