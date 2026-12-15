Unicode true
RequestExecutionLevel user
!ifndef LAUNCH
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
!ifdef LEGACY
 !define FLAVOR "Win7-8"
!else
 !define FLAVOR "Win10-11"
!endif
Name "${APP}"
Icon "Letter.ico"
ManifestSupportedOS all
VIProductVersion "${VER}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "FileDescription" "${APP}"
VIAddVersionKey "FileVersion" "${VER}"
VIAddVersionKey "LegalCopyright" "作者：熊世洁　邮箱：xxtxtop@gmail.com"
VIAddVersionKey "CompanyName" "熊世洁"
VIAddVersionKey "Comments" "xxtxtop@gmail.com"
!ifdef LAUNCH
 OutFile "../dist/Launch-${FLAVOR}.exe"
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
  !ifdef LEGACY
   !insertmacro Browser firefox
   !insertmacro Browser msedge
   !insertmacro Browser chrome
  !else
   !insertmacro Browser msedge
   !insertmacro Browser chrome
   !insertmacro Browser firefox
  !endif
  StrCpy $0 "$PROGRAMFILES\Mozilla Firefox\firefox.exe"
  IfFileExists "$0" run_firefox
  StrCpy $0 "$PROGRAMFILES\Microsoft\Edge\Application\msedge.exe"
  IfFileExists "$0" run_msedge
  StrCpy $0 "$LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  IfFileExists "$0" run_chrome
  MessageBox MB_ICONINFORMATION "请先安装可用的浏览器再启动。Windows 7/8 可使用 Firefox 115 ESR，Windows 10/11 推荐 Edge。"
  Quit
  run_firefox:
   Exec '"$0" -new-window "$EXEDIR\LetterAssistant.html"'
   Quit
  run_msedge:
  run_chrome:
   Exec '"$0" --app="file:///$EXEDIR/LetterAssistant.html"'
 SectionEnd
!else
 OutFile "../dist/LetterAssistant-${VER}-${FLAVOR}-Setup.exe"
 InstallDir "$LOCALAPPDATA\Programs\XXTXLetterAssistant"
 SetCompressor /SOLID lzma
 !define MUI_ICON "Letter.ico"
 !define MUI_UNICON "Letter.ico"
 !define MUI_ABORTWARNING
 !define MUI_WELCOMEPAGE_TITLE "安装工作联系函助手"
 !define FONT_NOTICE "安装包不含字体。可用本机字体离线编辑，默认导出 Word 不嵌入字体。$\r$\n$\r$\n如需与原稿一致，可自备有权使用的宋体（SimSun）和仿宋_GB2312。$\r$\n$\r$\n无需导入字体即可导出。安装程序不会下载字体或写入系统字库。"
 !ifdef LEGACY
  !define MUI_WELCOMEPAGE_TEXT "Windows 7 / 8 / 8.1 版（32 位和 64 位）$\r$\n$\r$\n建议用本机 Firefox 115 ESR 离线运行。$\r$\n$\r$\n${FONT_NOTICE}"
 !else
  !define MUI_WELCOMEPAGE_TEXT "Windows 10 / 11 版（32 位和 64 位）$\r$\n$\r$\n使用本机 Edge、Chrome 或 Firefox 离线运行。$\r$\n$\r$\n${FONT_NOTICE}"
 !endif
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
  File "../dist/LetterAssistant.html"
  File /oname=LetterAssistant.exe "../dist/Launch-${FLAVOR}.exe"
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
  SetOutPath "$TEMP"
  Delete "$DESKTOP\${APP}.lnk"
  Delete "$SMPROGRAMS\${APP}.lnk"
  Delete "$INSTDIR\LetterAssistant.html"
  Delete "$INSTDIR\LetterAssistant.exe"
  ; Clean up only the known license files from a previous installation.
  Delete "$INSTDIR\Noto-OFL.txt"
  Delete "$INSTDIR\Zhuque-OFL.txt"
  Delete "$INSTDIR\Font-notice.txt"
  Delete "$INSTDIR\Uninstall.exe"
  DeleteRegKey HKCU "${KEY}"
  RMDir "$INSTDIR"
 SectionEnd
!endif
