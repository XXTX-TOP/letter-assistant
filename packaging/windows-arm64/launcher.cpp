// Native Windows on Arm entry point. Only launch our adjacent, offline editor.
#if !defined(_M_ARM64) || defined(_M_ARM64EC)
#error This launcher requires a native Windows ARM64 target
#endif
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <shlwapi.h>
#include <string>
using std::wstring;

static bool regular(const wstring& path) {
    const auto attr = GetFileAttributesW(path.c_str());
    return attr != INVALID_FILE_ATTRIBUTES && !(attr & FILE_ATTRIBUTE_DIRECTORY);
}
static wstring browser(const wchar_t* exe, const wchar_t* location) {
    const auto key = wstring(L"Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\") + exe;
    wchar_t path[4096] = {};
    for (auto hive : {HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE}) {
        for (DWORD view : {RRF_SUBKEY_WOW6464KEY, RRF_SUBKEY_WOW6432KEY}) {
            DWORD size = sizeof(path);
            if (RegGetValueW(hive, key.c_str(), nullptr, RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ | view,
                             nullptr, path, &size) == ERROR_SUCCESS) {
                PathUnquoteSpacesW(path);
                if (!PathIsRelativeW(path) && !_wcsicmp(PathFindFileNameW(path),exe) && regular(path))
                    return path;
            }
        }
    }
    for (const auto base : {L"ProgramFiles", L"ProgramFiles(x86)", L"LOCALAPPDATA"}) {
        const auto n = GetEnvironmentVariableW(base,path,_countof(path));
        if (n && n < _countof(path)) {
            const auto candidate = wstring(path) + location + exe;
            if (regular(candidate)) return candidate;
        }
    }
    return {};
}

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR args, int) {
    const bool test = !_wcsicmp(args, L"/check");
    const auto fail = [test](const wchar_t* message, int rc) {
        if (!test) MessageBoxW(nullptr, message, L"工作联系函助手", MB_OK | MB_ICONINFORMATION);
        return rc;
    };
    wchar_t module[4096] = {}, url[16384] = {};
    const auto n = GetModuleFileNameW(nullptr,module,_countof(module));
    if (!n || n >= _countof(module)) return fail(L"无法定位已安装的助手。",1);
    const auto path = wstring(module).substr(0,wstring(module).find_last_of(L"\\")+1) + L"LetterAssistant.html";
    DWORD chars = _countof(url);
    if (!regular(path) || FAILED(UrlCreateFromPathW(path.c_str(),url,&chars,0)))
        return fail(L"无法打开本地编辑器，请重新安装工作联系函助手。",2);
    struct Browser {const wchar_t* exe; const wchar_t* folder; const wchar_t* prefix;};
    const Browser options[] = {
        {L"msedge.exe", L"\\Microsoft\\Edge\\Application\\", L"--app=\""},
        {L"chrome.exe", L"\\Google\\Chrome\\Application\\", L"--app=\""},
        {L"firefox.exe", L"\\Mozilla Firefox\\", L"-new-window \""}
    };
    for (const auto& b : options) {
        const auto executable = browser(b.exe,b.folder);
        if (executable.empty()) continue;
        if (test) return 0;
        const auto optionsForBrowser = wstring(b.prefix) + url + L"\"";
        if (reinterpret_cast<INT_PTR>(ShellExecuteW(nullptr,L"open",executable.c_str(),
                                                   optionsForBrowser.c_str(),nullptr,SW_SHOWNORMAL)) > 32) return 0;
    }
    return fail(L"请确认本机可以运行 Microsoft Edge、Chrome 或 Firefox，再打开助手。",3);
}
