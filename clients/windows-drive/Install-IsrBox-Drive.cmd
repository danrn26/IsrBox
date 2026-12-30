@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
title IsrBox Drive - Installation Windows

echo ============================================================
echo   IsrBox Drive pour Windows - Installation automatique
echo ============================================================
echo.

set "SRC_DIR=%~dp0"
set "APP_DIR=%LOCALAPPDATA%\IsrBoxDrive"
set "EXE_PATH=%APP_DIR%\IsrBoxDrive.exe"

if not exist "%SRC_DIR%IsrBoxDrive.cs" (
    echo [ERREUR] Fichier IsrBoxDrive.cs introuvable.
    echo Veuillez d'abord EXTRAIRE tout le contenu du fichier ZIP dans un dossier,
    echo puis double-cliquez sur Install-IsrBox-Drive.cmd.
    echo.
    pause
    exit /b 1
)

echo [1/4] Preparation du dossier %APP_DIR%...
taskkill /F /IM IsrBoxDrive.exe >nul 2>&1
if not exist "%APP_DIR%" mkdir "%APP_DIR%"
copy /Y "%SRC_DIR%IsrBoxDrive.cs" "%APP_DIR%\IsrBoxDrive.cs" >nul
if exist "%SRC_DIR%config.json" (
    if not exist "%APP_DIR%\config.json" (
        copy /Y "%SRC_DIR%config.json" "%APP_DIR%\config.json" >nul
    )
)

echo [2/4] Recherche du compilateur .NET Windows integre...
set "CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" set "CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%CSC%" (
    echo [ERREUR] .NET Framework 4.x introuvable sur ce PC Windows.
    pause
    exit /b 1
)

echo [3/4] Compilation native de IsrBoxDrive.exe...
"%CSC%" /nologo /codepage:65001 /target:winexe /optimize+ /out:"%EXE_PATH%" ^
    /r:System.dll ^
    /r:System.Core.dll ^
    /r:System.Drawing.dll ^
    /r:System.Windows.Forms.dll ^
    /r:System.Security.dll ^
    /r:System.Web.Extensions.dll ^
    /r:System.IO.Compression.dll ^
    /r:System.IO.Compression.FileSystem.dll ^
    "%APP_DIR%\IsrBoxDrive.cs"

if errorlevel 1 (
    echo.
    echo [ERREUR] La compilation a echoue.
    pause
    exit /b 1
)

echo [4/4] Creation des raccourcis Bureau et Menu Demarrer...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "$ws = New-Object -ComObject WScript.Shell; " ^
    "$desk = [Environment]::GetFolderPath('Desktop'); " ^
    "$s1 = $ws.CreateShortcut((Join-Path $desk 'IsrBox Drive.lnk')); " ^
    "$s1.TargetPath = $env:EXE_PATH; $s1.WorkingDirectory = $env:APP_DIR; $s1.Description = 'IsrBox Drive - Lecteur reseau HTTPS'; $s1.Save(); " ^
    "$sm = [Environment]::GetFolderPath('Programs'); " ^
    "$s2 = $ws.CreateShortcut((Join-Path $sm 'IsrBox Drive.lnk')); " ^
    "$s2.TargetPath = $env:EXE_PATH; $s2.WorkingDirectory = $env:APP_DIR; $s2.Description = 'IsrBox Drive - Lecteur reseau HTTPS'; $s2.Save();"

echo.
echo [OK] IsrBox Drive installe avec succes ! Lancement dans la session Windows...
"%SystemRoot%\explorer.exe" "%EXE_PATH%"
timeout /t 2 >nul
exit /b 0
