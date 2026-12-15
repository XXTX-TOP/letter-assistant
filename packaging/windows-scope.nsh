!ifndef XXTX_WINDOWS_SCOPE
!define XXTX_WINDOWS_SCOPE
!include "LogicLib.nsh"
!include "WinVer.nsh"
; Windows 10 and 11 share this application compatibility identifier.
ManifestSupportedOS {8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}

!macro RequireWindows10
  ${IfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "此版本需要 Windows 10 或 Windows 11。" /SD IDOK
    SetErrorLevel 3
    Abort
  ${EndIf}
!macroend

; One explicit per-product inventory for preflight, install and removal.
; A file ID plus a checksum catches accidental edits and replacements.
; This is not a publisher signature. No file contents enter the registry.
!macro DefineFileStamp prefix
  Function ${prefix}FileStamp
    ; $R9 = path, $R8 = result or empty. $0..$9 are scratch registers.
    StrCpy $0 "$R9"
    StrCpy $R8 ""
    ; Inspect the entry itself, without following a reparse point.
    System::Call 'kernel32::CreateFileW(w r0, i 0x80, i 1, p 0, i 3, i 0x00200000, p 0) p.r1'
    ${If} $1 P= -1
      Return
    ${EndIf}
    System::Alloc 52
    Pop $2
    ${If} $2 P<> 0
      StrCpy $3 "0"
      System::Call 'kernel32::GetFileInformationByHandle(p r1, p r2) i.r3'
      ${If} $3 <> 0
        ; BY_HANDLE_FILE_INFORMATION. Skip the times and size.
        System::Call '*$2(i.r4, &v24, i.r5, &v8, i.r6, i.r7, i.r8)'
        IntOp $4 $4 & 0x410
        ${If} $4 = 0
        ${AndIf} $6 = 1
          ; MSIFILEHASHINFO has a size field and four DWORD parts.
          System::Call '*$2(i 20, i 0, i 0, i 0, i 0)'
          StrCpy $3 "-1"
          System::Call 'msi::MsiGetFileHashW(w r0, i 0, p r2) i.r3'
          ${If} $3 == "0"
            System::Call '*$2(i, i.r3, i.r4, i.r6, i.r9)'
            StrCpy $R8 "1:$5:$7:$8:$3:$4:$6:$9"
          ${EndIf}
        ${EndIf}
      ${EndIf}
      System::Free $2
    ${EndIf}
    System::Call 'kernel32::CloseHandle(p r1) i.r3'
  FunctionEnd
!macroend

!macro CheckDestination target
  ${If} ${FileExists} "${target}"
    ${If} $R0 == ""
    ${AndIf} $R1 != "pending"
      MessageBox MB_ICONSTOP "已有同名文件或快捷方式，已停止安装。$\r$\n${target}" /SD IDOK
      SetErrorLevel 4
      Abort
    ${EndIf}
    StrCpy $R9 "${target}"
    Call FileStamp
    ReadRegStr $R2 HKCU "${FILE_KEY}\Files" "${target}"
    ${If} $R1 == ""
    ${AndIf} $UpgradeApproved == "yes"
      StrCpy $R2 "$R8"
    ${EndIf}
    ${If} $R8 == ""
    ${OrIf} $R8 != $R2
      MessageBox MB_ICONSTOP "该文件已改变或暂时无法核对。请先关闭占用它的程序，或将文件移到其他位置，再重试安装。$\r$\n${target}" /SD IDOK
      SetErrorLevel 5
      Abort
    ${EndIf}
  ${EndIf}
!macroend

!macro RecordFile target
  StrCpy $R9 "${target}"
  Call FileStamp
  ${If} $R8 == ""
    StrCpy $R4 "${target}"
  ${Else}
    ClearErrors
    WriteRegStr HKCU "${FILE_KEY}\Files" "${target}" "$R8"
    ${If} ${Errors}
      StrCpy $R4 "${target}"
    ${Else}
      ReadRegStr $R2 HKCU "${FILE_KEY}\Files" "${target}"
      ${If} ${Errors}
      ${OrIf} $R2 != $R8
        StrCpy $R4 "${target}"
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro RemoveOwned target
  ${If} ${FileExists} "${target}"
    StrCpy $R9 "${target}"
    Call un.FileStamp
    ClearErrors
    ReadRegStr $R2 HKCU "${FILE_KEY}\Files" "${target}"
    ${If} ${Errors}
    ${OrIf} $R2 == ""
    ${OrIf} $R8 == ""
      Call un.RemovalBlocked
    ${ElseIf} $R8 == $R2
      ClearErrors
      Delete "${target}"
      ${If} ${Errors}
      ${OrIf} ${FileExists} "${target}"
        Call un.RemovalBlocked
      ${EndIf}
    ${Else}
      DetailPrint "保留已更改的文件 ${target}"
      StrCpy $R4 "retained"
    ${EndIf}
  ${EndIf}
!macroend

!macro InstallationPolicy key version
  !define FILE_KEY "${key}"
  !insertmacro DefineFileStamp ""
  !insertmacro DefineFileStamp "un."
  Var UpgradeApproved
  Function CheckInstall
    SetShellVarContext current
    ReadRegStr $R0 HKCU "${key}" "UninstallString"
    ReadRegStr $R1 HKCU "${key}" "FileRecords"
    ${If} $R0 != ""
      ${If} $R0 != '"$INSTDIR\Uninstall.exe"'
        MessageBox MB_ICONSTOP "已注册的安装位置与当前目录不同。未更改原文件。" /SD IDOK
        SetErrorLevel 4
        Abort
      ${EndIf}
      ${If} $R1 != ""
      ${AndIf} $R1 != "1"
      ${AndIf} $R1 != "pending"
        MessageBox MB_ICONSTOP "无法识别现有安装的文件记录，已停止升级。" /SD IDOK
        SetErrorLevel 4
        Abort
      ${EndIf}
      ; A missing marker with surviving receipts is not a legacy install.
      ${If} $R1 == ""
        EnumRegValue $R2 HKCU "${key}\Files" 0
        ${If} $R2 != ""
          MessageBox MB_ICONSTOP "文件记录不完整，已停止升级。请先保留原目录。" /SD IDOK
          SetErrorLevel 4
          Abort
        ${EndIf}
      ${EndIf}
      ; Only an interactive, explicitly approved legacy upgrade can proceed.
      ${If} $R1 == ""
      ${AndIf} $UpgradeApproved != "yes"
        MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "旧版没有文件核对记录。升级会替换同名程序文件和快捷方式，请先另存放在这些位置的个人资料。$\r$\n$INSTDIR$\r$\n确认继续安装吗？" /SD IDNO IDYES +3
        SetErrorLevel 4
        Abort
        StrCpy $UpgradeApproved "yes"
      ${EndIf}
    ${EndIf}
  FunctionEnd
  Function CheckTargets
    ; Hash installed payloads once, immediately before extraction.
    Call CheckInstall
    !insertmacro OwnedFiles CheckDestination
    ; Invalidate even a previous complete marker BEFORE overwriting payloads.
    ClearErrors
    WriteRegStr HKCU "${key}" "FileRecords" "pending"
    IfErrors notStarted
    ReadRegStr $R2 HKCU "${key}" "FileRecords"
    IfErrors notStarted
    StrCmp $R2 "pending" 0 notStarted
    ClearErrors
    Return
    notStarted:
      MessageBox MB_ICONSTOP "无法写入或核对安装记录。尚未复制程序文件，请检查权限后重试。" /SD IDOK
      SetErrorLevel 6
      Abort
  FunctionEnd
  ; Record only a successful extraction. A later registration failure must
  ; not invalidate the individual proofs needed to retry the same payload.
  Function RecordPayload
    StrCpy $R4 ""
    IfErrors failedCopy
    !insertmacro OwnedFiles RecordFile
    StrCmp $R4 "" 0 incomplete
    Return
    failedCopy:
      StrCpy $R4 "部分程序文件或快捷方式未能复制。"
    incomplete:
      Call IncompleteInstall
  FunctionEnd
  Function RecordInstall
    IfErrors incomplete
    ReadRegStr $R0 HKCU "${key}" "UninstallString"
    IfErrors incomplete
    StrCmp $R0 '"$INSTDIR\Uninstall.exe"' 0 incomplete
    ReadRegStr $R1 HKCU "${key}" "DisplayVersion"
    IfErrors incomplete
    StrCmp $R1 "${version}" 0 incomplete
    ClearErrors
    WriteRegStr HKCU "${key}" "FileRecords" "1"
    IfErrors incomplete
    ReadRegStr $R2 HKCU "${key}" "FileRecords"
    IfErrors incomplete
    StrCmp $R2 "1" 0 incomplete
    Return
    incomplete:
      Call IncompleteInstall
  FunctionEnd
  Function IncompleteInstall
    WriteRegStr HKCU "${key}" "FileRecords" "pending"
    MessageBox MB_ICONSTOP "安装未完成，文件或安装记录未能核对。请先关闭占用程序并检查权限。若重试仍提示同名文件，请将提示的文件另存到其他位置后重试。$\r$\n$R4" /SD IDOK
    SetErrorLevel 6
    Abort
  FunctionEnd
  ; Uninstall.exe is last in both inventories. Stop before losing the retry path.
  Function un.RemovalBlocked
    MessageBox MB_ICONSTOP "卸载未完成，已保留卸载入口。请先关闭占用程序并检查权限。若仍无法核对，请将提示的文件另存到其他位置，再重试。$\r$\n$R9" /SD IDOK
    SetErrorLevel 7
    Abort
  FunctionEnd
  Function un.CheckRegistration
    SetShellVarContext current
    ReadRegStr $R0 HKCU "${key}" "UninstallString"
    ReadRegStr $R1 HKCU "${key}" "DisplayVersion"
    ReadRegStr $R2 HKCU "${key}" "FileRecords"
    ${If} $R0 != '"$INSTDIR\Uninstall.exe"'
    ${OrIf} $R1 != "${version}"
    ${OrIf} $R2 != "1"
      MessageBox MB_ICONSTOP "卸载位置、版本或文件记录与安装信息不符。请从系统应用列表卸载当前版本。" /SD IDOK
      SetErrorLevel 4
      Abort
    ${EndIf}
  FunctionEnd
  Function un.onInit
    Call un.CheckRegistration
  FunctionEnd
!macroend

!macro RemoveInstallation
  Call un.CheckRegistration
  StrCpy $R4 ""
  !insertmacro OwnedFiles RemoveOwned
  ${If} $R4 == "retained"
    MessageBox MB_ICONINFORMATION "部分文件已更改，已保留这些文件。" /SD IDOK
  ${EndIf}
!macroend
!endif
