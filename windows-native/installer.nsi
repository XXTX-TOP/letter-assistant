Unicode true
RequestExecutionLevel user
SetCompressor /SOLID lzma
!include "MUI2.nsh"
!include "x64.nsh"
!include "..\packaging\windows-scope.nsh"
!ifndef ARCH
 !error "Specify ARCH"
!endif
!ifndef RELEASE
 !error "Specify RELEASE"
!endif
!define PRODUCT "项目文书助手 · Windows 原生版"
!define OUTDIR "..\dist\windows-native"
!define REMOVEKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\XXTXLetterNative"
!define MUI_ICON "..\packaging\Letter.ico"
!define MUI_UNICON "..\packaging\Letter.ico"
Name "${PRODUCT}"
Caption "安装 ${PRODUCT}  ${RELEASE}"
InstallDir "$LOCALAPPDATA\Programs\XXTX-Letter-Native"
OutFile "${OUTDIR}\LetterAssistant-${RELEASE}-Native-Windows-${ARCH}-Setup.exe"
VIProductVersion "${RELEASE}.0"
VIAddVersionKey "ProductName" "${PRODUCT}"
VIAddVersionKey "CompanyName" "熊世洁"
VIAddVersionKey "LegalCopyright" "熊世洁   xxtxtop@gmail.com"
VIAddVersionKey "FileDescription" "${PRODUCT}  ${ARCH}"
VIAddVersionKey "FileVersion" "${RELEASE}"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "安装项目文书助手"
!define MUI_WELCOMEPAGE_TEXT "Windows 10 / 11 原生版  ${ARCH}  ·  ${RELEASE}，仅安装到当前用户。$\r$\n$\r$\n预览与导出使用内置备用字体。首次启动会检查字体。$\r$\n$\r$\n用 Word 或 WPS 核对原稿时，可自备有权使用的宋体（SimSun）和仿宋_GB2312。$\r$\n$\r$\n无需另装。安装程序不下载字体，不写系统字库。卸载保留个人文稿。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\LetterNative.exe"
!define MUI_FINISHPAGE_RUN_TEXT "启动项目文书助手"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
!macro OwnedFiles operation
  !insertmacro ${operation} "$DESKTOP\${PRODUCT}.lnk"
  !insertmacro ${operation} "$SMPROGRAMS\${PRODUCT}.lnk"
  !insertmacro ${operation} "$INSTDIR\LetterNative.exe"
  !insertmacro ${operation} "$INSTDIR\LetterPeer.exe"
  !insertmacro ${operation} "$INSTDIR\Licenses.txt"
  !insertmacro ${operation} "$INSTDIR\Go-LICENSE.txt"
  !insertmacro ${operation} "$INSTDIR\Uninstall.exe"
!macroend
!insertmacro InstallationPolicy "${REMOVEKEY}" "${RELEASE}"
Function .onInit
  !insertmacro RequireWindows10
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
  Call CheckInstall
FunctionEnd
Section
  Call CheckTargets
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File "${OUTDIR}\LetterNative.exe"
  File "${OUTDIR}\LetterPeer.exe"
  File "${OUTDIR}\Go-LICENSE.txt"
  File "${OUTDIR}\Licenses.txt"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\${PRODUCT}.lnk" "$INSTDIR\LetterNative.exe" "" "$INSTDIR\LetterNative.exe" 0
  CreateShortCut "$DESKTOP\${PRODUCT}.lnk" "$INSTDIR\LetterNative.exe" "" "$INSTDIR\LetterNative.exe" 0
  Call RecordPayload
  WriteRegStr HKCU "${REMOVEKEY}" "DisplayName" "${PRODUCT}  (${ARCH})"
  WriteRegStr HKCU "${REMOVEKEY}" "DisplayVersion" "${RELEASE}"
  WriteRegStr HKCU "${REMOVEKEY}" "DisplayIcon" "$INSTDIR\LetterNative.exe"
  WriteRegStr HKCU "${REMOVEKEY}" "Publisher" "熊世洁"
  WriteRegStr HKCU "${REMOVEKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REMOVEKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${REMOVEKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REMOVEKEY}" "NoRepair" 1
  Call RecordInstall
SectionEnd
Section "Uninstall"
  !insertmacro RemoveInstallation
  DeleteRegKey HKCU "${REMOVEKEY}"
  RMDir "$INSTDIR"
SectionEnd
