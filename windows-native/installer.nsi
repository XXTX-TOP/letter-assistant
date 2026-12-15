Unicode true
RequestExecutionLevel user
ManifestSupportedOS all
SetCompressor /SOLID lzma
!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"
!include "WinVer.nsh"
!ifndef ARCH
 !error "Specify ARCH"
!endif
!ifndef RELEASE
 !error "Specify RELEASE"
!endif
!ifdef LAN_PREVIEW
 !define PRODUCT "工作联系函助手 · 协作版"
 !define TITLE "${PRODUCT}"
 !define DIRECTORY "XXTX-Letter-Native-LAN"
 !define KEYNAME "XXTXLetterNativeLAN"
 !define VERSION "${RELEASE}-lan.1"
!else
 !define PRODUCT "项目文书助手 · Windows 原生版"
 !define TITLE "项目文书助手"
 !define DIRECTORY "XXTX-Letter-Native"
 !define KEYNAME "XXTXLetterNative"
 !define VERSION "${RELEASE}"
!endif
!define OUTDIR "..\dist\windows-native"
!define REMOVEKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${KEYNAME}"
!define MUI_ICON "..\packaging\Letter.ico"
!define MUI_UNICON "..\packaging\Letter.ico"
Name "${PRODUCT}"
Caption "安装 ${PRODUCT}  ${VERSION}"
InstallDir "$LOCALAPPDATA\Programs\${DIRECTORY}"
OutFile "${OUTDIR}\LetterAssistant-${VERSION}-Native-Windows-${ARCH}-Setup.exe"
VIProductVersion "${RELEASE}.0"
VIAddVersionKey "ProductName" "${PRODUCT}"
VIAddVersionKey "CompanyName" "熊世洁"
VIAddVersionKey "LegalCopyright" "熊世洁   xxtxtop@gmail.com"
VIAddVersionKey "FileDescription" "${PRODUCT}  ${ARCH}"
VIAddVersionKey "FileVersion" "${VERSION}"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "安装${TITLE}"
!define MUI_WELCOMEPAGE_TEXT "Windows 原生版  ${ARCH}  ·  ${VERSION}，仅安装到当前用户。$\r$\n$\r$\n安装包不含字库，预览使用系统字体。Word 和 PDF 均不嵌入字体。$\r$\n$\r$\n用 Word 或 WPS 核对原稿时，可自备有权使用的宋体（SimSun）和仿宋_GB2312。$\r$\n$\r$\n请用支持中文的阅读器核对 PDF。安装程序不下载字体，不写系统字库。卸载保留个人文稿。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\LetterNative.exe"
!define MUI_FINISHPAGE_RUN_TEXT "启动${TITLE}"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
Function .onInit
  !ifdef LAN_PREVIEW
    StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${DIRECTORY}"
  !endif
  ${IfNot} ${AtLeastWin7}
    MessageBox MB_ICONSTOP "需要 Windows 7 或更高版本。" /SD IDOK
    Abort
  ${EndIf}
  !if "${ARCH}" == "x64"
    ${IfNot} ${RunningX64}
      MessageBox MB_ICONSTOP "请在 32 位 Windows 上选择 x86 安装包。" /SD IDOK
      Abort
    ${EndIf}
  !endif
  !if "${ARCH}" == "arm64"
    ${IfNot} ${IsNativeARM64}
      MessageBox MB_ICONSTOP "这是 ARM64 安装包，请按电脑架构选择 x64 或 x86 版本。" /SD IDOK
      Abort
    ${EndIf}
  !endif
FunctionEnd
Section
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File "${OUTDIR}\LetterNative.exe"
  File "${OUTDIR}\LetterPeer.exe"
  File "${OUTDIR}\Go-LICENSE.txt"
  File "${OUTDIR}\Licenses.txt"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\${PRODUCT}.lnk" "$INSTDIR\LetterNative.exe" "" "$INSTDIR\LetterNative.exe" 0
  CreateShortCut "$DESKTOP\${PRODUCT}.lnk" "$INSTDIR\LetterNative.exe" "" "$INSTDIR\LetterNative.exe" 0
  WriteRegStr HKCU "${REMOVEKEY}" "DisplayName" "${PRODUCT}  (${ARCH})"
  WriteRegStr HKCU "${REMOVEKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REMOVEKEY}" "DisplayIcon" "$INSTDIR\LetterNative.exe"
  WriteRegStr HKCU "${REMOVEKEY}" "Publisher" "熊世洁"
  WriteRegStr HKCU "${REMOVEKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REMOVEKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${REMOVEKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REMOVEKEY}" "NoRepair" 1
SectionEnd
Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\${PRODUCT}.lnk"
  Delete "$DESKTOP\${PRODUCT}.lnk"
  Delete "$INSTDIR\LetterNative.exe"
  Delete "$INSTDIR\LetterPeer.exe"
  Delete "$INSTDIR\Go-LICENSE.txt"
  Delete "$INSTDIR\Licenses.txt"
  Delete "$INSTDIR\Uninstall.exe"
  DeleteRegKey HKCU "${REMOVEKEY}"
  RMDir "$INSTDIR"
SectionEnd
