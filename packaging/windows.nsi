Unicode true
RequestExecutionLevel user
!ifndef LAUNCH
 SetCompressor /SOLID lzma
 !include "MUI2.nsh"
!endif
!include "WinVer.nsh"
!include "LogicLib.nsh"
!define APP "工作联系函助手"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\XXTXLetterAssistant"
!define ROOT "Software\Microsoft\Windows\CurrentVersion\App Paths"
!ifndef VER
  !error "Set VER via packaging/windows.sh"
!endif
!define FLAVOR "Win10-11"
Name "${APP}"
Icon "Letter.ico"
ManifestSupportedOS {8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}
VIProductVersion "${VER}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "FileDescription" "${APP}"
VIAddVersionKey "FileVersion" "${VER}"
VIAddVersionKey "LegalCopyright" "作者：熊世洁　邮箱：xxtxtop@gmail.com"
VIAddVersionKey "CompanyName" "熊世洁"
VIAddVersionKey "Comments" "产品反馈：xiongshijie@dotmail.com"
Function .onInit
  ${IfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "此版本需要 Windows 10 或 Windows 11。" /SD IDOK
    SetErrorLevel 3
    Abort
  ${EndIf}
FunctionEnd
!ifdef LAUNCH
 OutFile "..\dist\Launch-${FLAVOR}.exe"
 SilentInstall silent
 ; Browsers in either registry view and either installation scope.
 !macro Browser exe
  ReadRegStr $0 HKCU "${ROOT}\${exe}.exe" ""
  IfFileExists "$0" run_${exe}
  ReadRegStr $0 HKLM "${ROOT}\${exe}.exe" ""
  IfFileExists "$0" run_${exe}
  SetRegView 64
  ReadRegStr $0 HKLM "${ROOT}\${exe}.exe" ""
  SetRegView 32
  IfFileExists "$0" run_${exe}
 !macroend
 Section
  IfFileExists "$EXEDIR\LetterAssistant.html" ok
  MessageBox MB_ICONSTOP "没有找到程序文件，请重新安装工作联系函助手。"
  Quit
  ok:
  !insertmacro Browser msedge
  !insertmacro Browser chrome
  !insertmacro Browser firefox
  StrCpy $0 "$PROGRAMFILES\Mozilla Firefox\firefox.exe"
  IfFileExists "$0" run_firefox
  StrCpy $0 "$PROGRAMFILES\Microsoft\Edge\Application\msedge.exe"
  IfFileExists "$0" run_msedge
  StrCpy $0 "$LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  IfFileExists "$0" run_chrome
  MessageBox MB_ICONINFORMATION "请使用本机的 Edge、Chrome 或 Firefox 打开完整编辑器，或使用无需浏览器的 Windows 原生版。"
  Quit
  run_firefox:
   Exec '"$0" -new-window "$EXEDIR\LetterAssistant.html"'
   Quit
  run_msedge:
  run_chrome:
   Exec '"$0" --app="file:///$EXEDIR/LetterAssistant.html"'
 SectionEnd
!else
 OutFile "..\dist\LetterAssistant-${VER}-${FLAVOR}-Setup.exe"
 InstallDir "$LOCALAPPDATA\Programs\XXTXLetterAssistant"
 !define MUI_ICON "Letter.ico"
 !define MUI_UNICON "Letter.ico"
 !define MUI_ABORTWARNING
 !define MUI_WELCOMEPAGE_TITLE "安装工作联系函助手"
 !define FONT_NOTICE "已内置备用字体，首次启动会检查字体。$\r$\n$\r$\n如需与原稿一致，可自备有权使用的宋体（SimSun）和仿宋_GB2312。$\r$\n$\r$\n无需另装。安装程序不会联网下载字体，也不会写入系统字库。"
 !define MUI_WELCOMEPAGE_TEXT "Windows 10 / 11 版（32 位和 64 位）$\r$\n$\r$\n使用本机 Edge、Chrome 或 Firefox 离线运行。$\r$\n$\r$\n${FONT_NOTICE}"
 !insertmacro MUI_PAGE_WELCOME
 !insertmacro MUI_PAGE_INSTFILES
 !define MUI_FINISHPAGE_RUN "$INSTDIR\LetterAssistant.exe"
 !insertmacro MUI_PAGE_FINISH
 !insertmacro MUI_UNPAGE_CONFIRM
 !insertmacro MUI_UNPAGE_INSTFILES
 !insertmacro MUI_LANGUAGE "SimpChinese"
 Section
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File "..\dist\LetterAssistant.html"
  File /oname=LetterAssistant.exe "..\dist\Launch-${FLAVOR}.exe"
  File "..\fonts\Noto-OFL.txt"
  File "..\fonts\Zhuque-OFL.txt"
  File "..\fonts\Font-notice.txt"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\${APP}.lnk" "$INSTDIR\LetterAssistant.exe"
  CreateShortcut "$SMPROGRAMS\${APP}.lnk" "$INSTDIR\LetterAssistant.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VER}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\LetterAssistant.exe"
  WriteRegStr HKCU "${KEY}" "Publisher" "熊世洁"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
 SectionEnd
 Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\${APP}.lnk"
  Delete "$SMPROGRAMS\${APP}.lnk"
  Delete "$INSTDIR\LetterAssistant.html"
  Delete "$INSTDIR\LetterAssistant.exe"
  Delete "$INSTDIR\Noto-OFL.txt"
  Delete "$INSTDIR\Zhuque-OFL.txt"
  Delete "$INSTDIR\Font-notice.txt"
  Delete "$INSTDIR\Uninstall.exe"
  DeleteRegKey HKCU "${KEY}"
  RMDir "$INSTDIR"
 SectionEnd
!endif
