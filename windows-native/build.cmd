@echo off
setlocal
cd /d "%~dp0.."
if "%1"=="" exit /b 2
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
set "TOOLCHAIN=x86.x64"
if /i "%1"=="arm64" set "TOOLCHAIN=ARM64"
for /f "usebackq tokens=*" %%I in (`"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.%TOOLCHAIN% -property installationPath`) do set "VSDIR=%%I"
if not defined VSDIR exit /b 2
set "TARGET=amd64"
if /i "%1"=="x86" set "TARGET=amd64_x86"
if /i "%1"=="arm64" set "TARGET=amd64_arm64"
call "%VSDIR%\VC\Auxiliary\Build\vcvarsall.bat" %TARGET% || exit /b 1
if /i "%2"=="--toolchain-info" (
 if not defined VCToolsVersion exit /b 2
 if not defined WindowsSDKVersion exit /b 2
 echo LETTER_CACHE_TOOLCHAIN=%VCToolsVersion%-%WindowsSDKVersion%
 exit /b 0
)
set "COMPILE=cl"
if "%LETTER_USE_SCCACHE%"=="1" set "COMPILE=sccache.exe cl.exe"
python windows-native\vendor.py || exit /b 1
python windows-native\bundle.py || exit /b 1
python packaging\build_peer.py windows %1 dist\windows-native\LetterPeer.exe dist\windows-native\Go-LICENSE.txt || exit /b 1
cd dist\windows-native
set "CFLAGS=/nologo /MT /O2 /Gy /utf-8 /guard:cf /D_CRT_SECURE_NO_WARNINGS /D_CRT_NONSTDC_NO_DEPRECATE /D_WIN32_WINNT=0x0A00 /I. /Iqjs /Iminiz"
rc /nologo /fo ui.res native.rc || exit /b 1
for %%F in (dtoa libregexp libunicode quickjs) do (
 %COMPILE% %CFLAGS% /std:c11 /experimental:c11atomics /DWIN32_LEAN_AND_MEAN /D_GNU_SOURCE /w /c qjs\%%F.c /Fo%%F.obj || exit /b 1
)
for %%F in (miniz miniz_tdef miniz_tinfl miniz_zip) do (
 %COMPILE% %CFLAGS% /std:c11 /w /c miniz\%%F.c /Fo%%F.obj || exit /b 1
)
lib /nologo /out:portable.lib dtoa.obj libregexp.obj libunicode.obj quickjs.obj miniz.obj miniz_tdef.obj miniz_tinfl.obj miniz_zip.obj || exit /b 1
set "CXXFLAGS=%CFLAGS% /std:c++20 /W3 /EHsc /DUNICODE /D_UNICODE"
set "LINKS=/MANIFEST:NO /STACK:8388608 /OPT:REF /OPT:ICF /DYNAMICBASE /NXCOMPAT /GUARD:CF user32.lib kernel32.lib advapi32.lib shell32.lib crypt32.lib ole32.lib gdi32.lib gdiplus.lib comdlg32.lib comctl32.lib bcrypt.lib"
%COMPILE% %CXXFLAGS% /c ..\..\windows-native\CoreTest.cpp /FoCoreTest.obj || exit /b 1
cl /nologo /FeCoreTest.exe CoreTest.obj ui.res portable.lib /link %LINKS% || exit /b 1
if exist ..\..\windows-native\App.cpp (
 %COMPILE% %CXXFLAGS% /c ..\..\windows-native\App.cpp /FoApp.obj || exit /b 1
 cl /nologo /FeLetterNative.exe App.obj ui.res portable.lib /link /SUBSYSTEM:WINDOWS %LINKS% || exit /b 1
 dumpbin /dependents LetterNative.exe >imports.txt || exit /b 1
 dumpbin /dependents LetterPeer.exe >>imports.txt || exit /b 1
 type imports.txt
)
endlocal
