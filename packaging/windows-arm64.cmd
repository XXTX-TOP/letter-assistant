@echo off
setlocal
cd /d "%~dp0.."
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
for /f "usebackq tokens=*" %%I in (`"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.ARM64 -property installationPath`) do set "VSDIR=%%I"
if not defined VSDIR (
  echo Visual Studio Build Tools with MSVC for ARM64 are required.
  exit /b 1
)
call "%VSDIR%\VC\Auxiliary\Build\vcvarsall.bat" amd64_arm64 || exit /b 1
python build.py || exit /b 1
python tests\windows-fonts.py dist\LetterAssistant.html || exit /b 1
if not exist "dist\arm64" mkdir dist\arm64
for /f %%V in ('python -c "import json; print(json.load(open('.codex-plugin/plugin.json', encoding='utf-8'))['version'])"') do set "VERSION=%%V"
if not defined VERSION exit /b 1
>dist\arm64\version.h echo #define LA_FILEVER %VERSION:.=,%,0
>>dist\arm64\version.h echo #define LA_VERSION "%VERSION%\0"
rc /nologo /i dist\arm64 /fo dist\arm64\launcher.res packaging\windows-arm64\launcher.rc || exit /b 1
cl /nologo /utf-8 /std:c++17 /MT /O1 /W4 /EHsc /DUNICODE /D_UNICODE /guard:cf /Fodist\arm64\launcher.obj /Fedist\arm64\LetterAssistant.exe packaging\windows-arm64\launcher.cpp dist\arm64\launcher.res /link /MACHINE:ARM64 /SUBSYSTEM:WINDOWS /DYNAMICBASE /NXCOMPAT /GUARD:CF user32.lib shell32.lib shlwapi.lib advapi32.lib || exit /b 1
set "DOTNET_ROLL_FORWARD=Major"
if not exist "dist\tools\wix.exe" (
  dotnet tool install wix --version 5.0.2 --tool-path dist\tools || exit /b 1
)
dist\tools\wix.exe extension add WixToolset.UI.wixext/5.0.2 || exit /b 1
dist\tools\wix.exe build -ext WixToolset.UI.wixext/5.0.2 -culture zh-CN -arch arm64 -d "AppVersion=%VERSION%" packaging\windows-arm64\package.wxs -o "dist\LetterAssistant-%VERSION%-Win10-11-ARM64.msi" || exit /b 1
endlocal
