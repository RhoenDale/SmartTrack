; ─────────────────────────────────────────────────────────────────────────────
; SmartTrack — custom NSIS installer logic (electron-builder include)
;
; Wizard flow implemented here:
;   1. Extra page before installation: choose/confirm the XAMPP folder.
;   2. XAMPP is required; if missing, the bundled XAMPP installer
;      (resources\xampp\xampp-setup.exe) is offered and run unattended.
;   3. api/, backend/, dist/ and smarttrack.sql are copied from
;      resources\htdocs\SmartTrack into <XAMPP>\htdocs\SmartTrack.
;   4. backend\.env and api\config.local.php are generated from the detected
;      MySQL port (read from mysql\bin\my.ini).
;   5. MySQL is started, smarttrack.sql is imported, then Apache is started.
;   6. %APPDATA%\SmartTrack\settings.json (and resources copy) is written so
;      the Electron app does not depend on a hardcoded XAMPP path.
; ─────────────────────────────────────────────────────────────────────────────

!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "nsDialogs.nsh"

; ─── Variables ───────────────────────────────────────────────────────────────
!ifndef BUILD_UNINSTALLER
Var SmartTrackXamppDir
Var SmartTrackHtdocs
Var SmartTrackMysqlPort
Var SmartTrackDbName
Var SmartTrackXamppExePath
Var SmartTrackCtlXamppDir
Var SmartTrackCtlXamppBrowse
Var SmartTrackCtlXamppStatus
!endif

!ifdef BUILD_UNINSTALLER
Var SmartTrackCtlRemoveBackend
Var SmartTrackCtlRemoveSettings
Var SmartTrackRemoveBackend
Var SmartTrackRemoveSettings
!endif

; Shipped fallback key; overwritten by "php artisan key:generate" when PHP runs.
!define SMARTTRACK_FALLBACK_APP_KEY "base64:3cN6asoiytrMPhz6UIuAOXHeN89r7YvWDmNawC1ln8k="

; ─── Page registration ───────────────────────────────────────────────────────
!macro customHeader
  !ifdef BUILD_UNINSTALLER
    UninstPage custom un.sm.UninstallPageCreate un.sm.UninstallPageLeave
  !else
    Page custom sm.XamppPageCreate sm.XamppPageLeave
  !endif
!macroend

!macro customInit
!ifndef BUILD_UNINSTALLER
  StrCpy $SmartTrackXamppDir ""
  StrCpy $SmartTrackMysqlPort ""
  StrCpy $SmartTrackDbName "smarttrack"
!endif
!macroend

; ─── Helpers ────────────────────────────────────────────────────────────────
!ifndef BUILD_UNINSTALLER

; Replace backslashes with forward slashes so paths can be embedded in JSON.
Function sm.ToForwardSlashes
  Pop $0
  StrCpy $1 ""
nextChar:
  StrCpy $2 $0 1
  StrCpy $0 $0 "" 1
  StrCmp $2 "" doneLoop
  StrCmp $2 "\" 0 +2
    StrCpy $2 "/"
  StrCpy $1 "$1$2"
  Goto nextChar
doneLoop:
  Push $1
FunctionEnd

; Find an existing XAMPP installation (Apache + MySQL present).
Function sm.DetectXampp
  StrCpy $SmartTrackXamppDir ""
  ${If} ${FileExists} "C:\xampp\apache\bin\httpd.exe"
    StrCpy $SmartTrackXamppDir "C:\xampp"
  ${ElseIf} ${FileExists} "C:\xampp1\apache\bin\httpd.exe"
    StrCpy $SmartTrackXamppDir "C:\xampp1"
  ${ElseIf} ${FileExists} "D:\xampp\apache\bin\httpd.exe"
    StrCpy $SmartTrackXamppDir "D:\xampp"
  ${EndIf}
FunctionEnd

; Read the MySQL port from XAMPP's my.ini ([mysqld] or [client] port=).
Function sm.DetectMysqlPort
  StrCpy $SmartTrackMysqlPort ""
  ReadINIStr $SmartTrackMysqlPort "$SmartTrackXamppDir\mysql\bin\my.ini" "mysqld" "port"
  ${If} $SmartTrackMysqlPort == ""
    ReadINIStr $SmartTrackMysqlPort "$SmartTrackXamppDir\mysql\bin\my.ini" "client" "port"
  ${EndIf}
  ${If} $SmartTrackMysqlPort == ""
    ReadINIStr $SmartTrackMysqlPort "$SmartTrackXamppDir\mysql\my.ini" "mysqld" "port"
  ${EndIf}
  ${If} $SmartTrackMysqlPort == ""
    StrCpy $SmartTrackMysqlPort "3306"
  ${EndIf}
FunctionEnd

; ─── Wizard page: XAMPP folder ───────────────────────────────────────────────
Function sm.XamppBrowse
  nsDialogs::SelectFolderDialog "Select the XAMPP installation folder" $SmartTrackXamppDir
  Pop $0
  ${If} $0 != "error"
    StrCpy $SmartTrackXamppDir $0
    ${NSD_SetText} $SmartTrackCtlXamppDir $SmartTrackXamppDir
    Call sm.UpdateXamppStatus
  ${EndIf}
FunctionEnd

Function sm.UpdateXamppStatus
  ${If} ${FileExists} "$SmartTrackXamppDir\apache\bin\httpd.exe"
  ${AndIf} ${FileExists} "$SmartTrackXamppDir\mysql\bin\mysql.exe"
    ${NSD_SetText} $SmartTrackCtlXamppStatus "XAMPP detected in this folder (Apache and MySQL found)."
  ${Else}
    ${NSD_SetText} $SmartTrackCtlXamppStatus "XAMPP was not found in this folder. Setup can install XAMPP for you during installation."
  ${EndIf}
FunctionEnd

Function sm.XamppPageLeave
  ${NSD_GetText} $SmartTrackCtlXamppDir $SmartTrackXamppDir
FunctionEnd

Function sm.XamppPageCreate
  Call sm.DetectXampp
  ${If} $SmartTrackXamppDir == ""
    StrCpy $SmartTrackXamppDir "C:\xampp"
  ${EndIf}

  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == "error"
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 14u "XAMPP Location — required before SmartTrack can install"
  Pop $0

  ${NSD_CreateLabel} 0 18u 100% 26u "SmartTrack needs XAMPP (Apache, PHP and MySQL). The SmartTrack backend, API and database are installed into the htdocs folder of the XAMPP installation below."
  Pop $0

  ${NSD_CreateLabel} 0 50u 100% 12u "XAMPP installation folder:"
  Pop $0

  ${NSD_CreateText} 0 66u 84% 12u $SmartTrackXamppDir
  Pop $SmartTrackCtlXamppDir

  ${NSD_CreateButton} 86% 66u 14% 12u "Browse..."
  Pop $SmartTrackCtlXamppBrowse
  ${NSD_OnClick} $SmartTrackCtlXamppBrowse sm.XamppBrowse

  ${NSD_CreateLabel} 0 86u 100% 24u ""
  Pop $SmartTrackCtlXamppStatus

  Call sm.UpdateXamppStatus

  nsDialogs::Show
FunctionEnd

!endif

; ─── Wizard page (uninstaller): what to remove ───────────────────────────────
!ifdef BUILD_UNINSTALLER

Function un.sm.UninstallPageLeave
  ${NSD_GetState} $SmartTrackCtlRemoveBackend $0
  StrCpy $SmartTrackRemoveBackend $0
  ${NSD_GetState} $SmartTrackCtlRemoveSettings $0
  StrCpy $SmartTrackRemoveSettings $0
FunctionEnd

Function un.sm.UninstallPageCreate
  StrCpy $SmartTrackRemoveBackend 0
  StrCpy $SmartTrackRemoveSettings 0
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == "error"
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 14u "SmartTrack files to remove"
  Pop $0

  ${NSD_CreateLabel} 0 18u 100% 26u "The SmartTrack backend lives inside XAMPP's htdocs folder. Choose which parts the uninstaller should remove. The MySQL database is never removed."
  Pop $0

  ${NSD_CreateCheckBox} 0 50u 100% 12u "Remove SmartTrack backend files from the XAMPP htdocs folder (backend storage is preserved)"
  Pop $SmartTrackCtlRemoveBackend

  ${NSD_CreateCheckBox} 0 68u 100% 12u "Remove SmartTrack settings file"
  Pop $SmartTrackCtlRemoveSettings

  nsDialogs::Show
FunctionEnd

!endif

; ─── Installation steps ──────────────────────────────────────────────────────
!ifndef BUILD_UNINSTALLER


; Official XAMPP 8.3.37 x64 installer sources, tried in order.
!define SMARTTRACK_XAMPP_URL1 "https://downloads.sourceforge.net/project/xampp/XAMPP%20Windows/8.3.37/xampp-windows-x64-8.3.37-0-VC16-installer.exe"
!define SMARTTRACK_XAMPP_URL2 "https://sourceforge.net/projects/xampp/files/XAMPP%20Windows/8.3.37/xampp-windows-x64-8.3.37-0-VC16-installer.exe/download"
!define SMARTTRACK_XAMPP_URL3 "http://downloads.sourceforge.net/project/xampp/XAMPP%20Windows/8.3.37/xampp-windows-x64-8.3.37-0-VC16-installer.exe"

; Locate a XAMPP installer that already exists on this machine:
; bundled at resources\xampp\xampp-setup.exe, or any xampp-*-installer.exe
; placed next to the SmartTrack Setup exe (offline installs).
Function sm.FindLocalXamppExe
  StrCpy $SmartTrackXamppExePath ""
  StrCpy $0 "$INSTDIR\resources\xampp\xampp-setup.exe"
  IfFileExists $0 foundLocalExe
  FindFirst $1 $2 "$EXEDIR\xampp-*-installer.exe"
  StrCmp $2 "" closeFind
  StrCpy $0 "$EXEDIR\$2"
  StrCpy $SmartTrackXamppExePath $0
closeFind:
  FindClose $1
  Return
foundLocalExe:
  StrCpy $SmartTrackXamppExePath $0
FunctionEnd

; Make sure XAMPP exists. Resolution order:
;   1. an installed XAMPP (Apache + MySQL present) in the chosen folder
;   2. a local XAMPP installer (bundled resource or sidecar next to Setup)
;   3. downloading the official XAMPP installer from the internet
; The chosen installer is always run unattended before SmartTrack continues.
Function sm.EnsureXamppInstalled
  IfFileExists "$SmartTrackXamppDir\apache\bin\httpd.exe" 0 missingXampp
  IfFileExists "$SmartTrackXamppDir\mysql\bin\mysql.exe" 0 missingXampp
  Return

missingXampp:
  StrCpy $0 "$INSTDIR\resources\xampp\xampp-setup.exe"
  StrCpy $2 0 ; 1 = the exe was downloaded during this run
  Call sm.FindLocalXamppExe
  StrCmp $SmartTrackXamppExePath "" askDownload haveLocalExe

haveLocalExe:
  StrCpy $0 $SmartTrackXamppExePath
  Goto haveXampp

askDownload:
  MessageBox MB_YESNO|MB_ICONQUESTION "XAMPP is required by SmartTrack but is not installed on this computer, and no XAMPP installer is available locally.$\r$\n$\r$\nDownload the official XAMPP installer (about 190 MB) now and install it automatically before SmartTrack continues?" IDYES downloadXampp1 IDNO refuseXampp

downloadXampp1:
  CreateDirectory "$INSTDIR\resources\xampp"
  DetailPrint "Downloading XAMPP installer (~190 MB). This depends on your connection; please wait..."
  nsExec::ExecToLog "powershell -NoProfile -ExecutionPolicy Bypass -Command $\"[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri '${SMARTTRACK_XAMPP_URL1}' -OutFile '$0' -UserAgent 'Mozilla/5.0'$\""
  Pop $1
  IfFileExists $0 downloadOk
  Goto tryXampp2

tryXampp2:
  DetailPrint "Primary download failed (exit code $1); trying mirror 2..."
  nsExec::ExecToLog "powershell -NoProfile -ExecutionPolicy Bypass -Command $\"[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri '${SMARTTRACK_XAMPP_URL2}' -OutFile '$0' -UserAgent 'Mozilla/5.0'$\""
  Pop $1
  IfFileExists $0 downloadOk
  Goto tryXampp3

tryXampp3:
  DetailPrint "Mirror 2 failed (exit code $1); trying mirror 3..."
  nsExec::ExecToLog "powershell -NoProfile -ExecutionPolicy Bypass -Command $\"[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri '${SMARTTRACK_XAMPP_URL3}' -OutFile '$0' -UserAgent 'Mozilla/5.0'$\""
  Pop $1
  IfFileExists $0 downloadOk
  MessageBox MB_ICONSTOP "The XAMPP download failed (last exit code $1).$\r$\n$\r$\nDownload XAMPP 8.3.37 (64-bit) manually from https://www.apachefriends.org, place the installer file (xampp-windows-x64-8.3.37-0-VC16-installer.exe) in the same folder as the SmartTrack Setup program, and run this setup again."
  Abort

downloadOk:
  StrCpy $2 1

haveXampp:
  MessageBox MB_YESNO|MB_ICONQUESTION "XAMPP is ready to be installed.$\r$\n$\r$\nInstall XAMPP now (unattended, into C:\xampp)? This can take several minutes." IDYES installXampp IDNO refuseXampp

installXampp:
  DetailPrint "Installing XAMPP (unattended mode)..."
  ExecWait '"$0" --mode unattended' $1
  Call sm.DetectXampp
  StrCmp $SmartTrackXamppDir "" refuseXampp verifyXampp

verifyXampp:
  IfFileExists "$SmartTrackXamppDir\apache\bin\httpd.exe" 0 refuseXamppPartial
  IfFileExists "$SmartTrackXamppDir\mysql\bin\mysql.exe" 0 refuseXamppPartial
  ${If} $2 == 1
    ; Free the disk space used by the downloaded installer.
    Delete "$0"
    RMDir "$INSTDIR\resources\xampp"
  ${EndIf}
  Return

refuseXamppPartial:
  MessageBox MB_ICONSTOP "XAMPP was installed but Apache or MySQL is missing from $SmartTrackXamppDir. Install the Apache, PHP and MySQL components and run this setup again."
  Abort

refuseXampp:
  MessageBox MB_ICONSTOP "XAMPP is required. Install XAMPP manually (Apache, PHP and MySQL) and run this setup again."
  Abort
FunctionEnd

; Copy api/, backend/, dist/ and smarttrack.sql into <XAMPP>\htdocs\SmartTrack.
Function sm.InstallBackendFiles
  Call sm.DetectMysqlPort
  StrCpy $SmartTrackHtdocs "$SmartTrackXamppDir\htdocs\SmartTrack"
  CreateDirectory "$SmartTrackHtdocs"

  DetailPrint "Copying SmartTrack backend into $SmartTrackHtdocs ..."
  CopyFiles /SILENT "$INSTDIR\resources\htdocs\SmartTrack\*" "$SmartTrackHtdocs"

  ; Ensure writable Laravel runtime directories even when filters trimmed them.
  CreateDirectory "$SmartTrackHtdocs\backend\storage\logs"
  CreateDirectory "$SmartTrackHtdocs\backend\storage\framework\cache"
  CreateDirectory "$SmartTrackHtdocs\backend\storage\framework\sessions"
  CreateDirectory "$SmartTrackHtdocs\backend\storage\framework\views"
  CreateDirectory "$SmartTrackHtdocs\backend\bootstrap\cache"
FunctionEnd

; Generate backend\.env and api\config.local.php from the detected settings.
Function sm.ConfigureBackend
  DetailPrint "Writing backend configuration..."

  ; ── api\config.local.php ──
  FileOpen $0 "$SmartTrackHtdocs\api\config.local.php" w
  FileWrite $0 "<?php return array('db_host' => '127.0.0.1', 'db_port' => '$SmartTrackMysqlPort', 'db_name' => '$SmartTrackDbName', 'db_user' => 'root', 'db_pass' => '');"
  FileClose $0

  ; ── backend\.env ──
  FileOpen $0 "$SmartTrackHtdocs\backend\.env" w
  FileWrite $0 "APP_NAME=SmartTrack$\r$\n"
  FileWrite $0 "APP_ENV=production$\r$\n"
  FileWrite $0 "APP_KEY=${SMARTTRACK_FALLBACK_APP_KEY}$\r$\n"
  FileWrite $0 "APP_DEBUG=false$\r$\n"
  FileWrite $0 "APP_URL=http://127.0.0.1$\r$\n"
  FileWrite $0 "LOG_CHANNEL=stack$\r$\n"
  FileWrite $0 "LOG_LEVEL=error$\r$\n"
  FileWrite $0 "DB_CONNECTION=mysql$\r$\n"
  FileWrite $0 "DB_HOST=127.0.0.1$\r$\n"
  FileWrite $0 "DB_PORT=$SmartTrackMysqlPort$\r$\n"
  FileWrite $0 "DB_DATABASE=$SmartTrackDbName$\r$\n"
  FileWrite $0 "DB_USERNAME=root$\r$\n"
  FileWrite $0 "DB_PASSWORD=$\r$\n"
  FileWrite $0 "SESSION_DRIVER=file$\r$\n"
  FileWrite $0 "CACHE_DRIVER=file$\r$\n"
  FileWrite $0 "QUEUE_CONNECTION=sync$\r$\n"
  FileWrite $0 "FILESYSTEM_DISK=local$\r$\n"
  FileClose $0

  ; Generate a fresh application key when the XAMPP PHP binary is available.
  ${If} ${FileExists} "$SmartTrackXamppDir\php\php.exe"
    SetOutPath "$SmartTrackHtdocs\backend"
    nsExec::ExecToLog '"$SmartTrackXamppDir\php\php.exe" artisan key:generate --force'
    Pop $0
    ${If} $0 != 0
      DetailPrint "artisan key:generate failed (exit code $0); shipped APP_KEY kept."
    ${EndIf}
    nsExec::ExecToLog '"$SmartTrackXamppDir\php\php.exe" artisan config:clear'
    Pop $0
  ${Else}
    DetailPrint "php.exe not found; skipped artisan key generation."
  ${EndIf}
FunctionEnd

; Start MySQL (service first, direct mysqld.exe fallback), wait until alive.
Function sm.StartMysql
  IfFileExists "$SmartTrackXamppDir\mysql\bin\mysqld.exe" 0 mysqlReady

  nsExec::ExecToLog 'net start "mysql"'
  Pop $0
  StrCmp $0 "0" mysqlReady 0
  nsExec::ExecToLog 'net start "MySQL"'
  Pop $0
  StrCmp $0 "0" mysqlReady 0
  nsExec::ExecToLog 'net start "MySQL80"'
  Pop $0
  StrCmp $0 "0" mysqlReady 0

  SetOutPath "$SmartTrackXamppDir\mysql\bin"
  Exec '"$SmartTrackXamppDir\mysql\bin\mysqld.exe" "--defaults-file=$SmartTrackXamppDir\mysql\bin\my.ini"'
  DetailPrint "Launched mysqld.exe directly."

  ; Wait for MySQL to answer mysqladmin ping (max ~30s).
  StrCpy $3 0
waitMysql:
  nsExec::ExecToLog '"$SmartTrackXamppDir\mysql\bin\mysqladmin.exe" -h 127.0.0.1 -P $SmartTrackMysqlPort -u root ping'
  Pop $0
  StrCmp $0 "0" mysqlReady 0
  IntOp $3 $3 + 1
  IntCmp $3 30 mysqlTimedOut 0 waitMysql
  Sleep 1000
  Goto waitMysql

mysqlTimedOut:
  MessageBox MB_ICONSTOP "Could not start MySQL. Start MySQL from the XAMPP Control Panel, then run this setup again."
  Abort

mysqlReady:
  DetailPrint "MySQL is running."
FunctionEnd

; Import smarttrack.sql (it creates and selects the smarttrack database).
Function sm.ImportDatabase
  DetailPrint "Importing smarttrack.sql into MySQL..."
  SetOutPath "$SmartTrackHtdocs"
  nsExec::ExecToLog 'cmd /S /C ""$SmartTrackXamppDir\mysql\bin\mysql.exe" -h 127.0.0.1 -P $SmartTrackMysqlPort -u root < "$INSTDIR\resources\htdocs\SmartTrack\smarttrack.sql""'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONSTOP 'The database import failed (exit code $0).$\r$\n$\r$\nImport manually with:$\r$\n"$SmartTrackXamppDir\mysql\bin\mysql.exe" -u root -P $SmartTrackMysqlPort < "$SmartTrackHtdocs\smarttrack.sql"'
    Abort
  ${EndIf}
  DetailPrint "Database import finished."
FunctionEnd

; Start Apache (service first, direct httpd.exe fallback).
Function sm.StartApache
  IfFileExists "$SmartTrackXamppDir\apache\bin\httpd.exe" 0 apacheDone

  nsExec::ExecToLog 'net start "Apache2.4"'
  Pop $0
  StrCmp $0 "0" apacheDone 0
  nsExec::ExecToLog 'net start "Apache2"'
  Pop $0
  StrCmp $0 "0" apacheDone 0
  nsExec::ExecToLog 'net start "Apache"'
  Pop $0
  StrCmp $0 "0" apacheDone 0

  SetOutPath "$SmartTrackXamppDir\apache\bin"
  Exec '"$SmartTrackXamppDir\apache\bin\httpd.exe"'
  DetailPrint "Launched httpd.exe directly."

apacheDone:
  DetailPrint "Apache is running or unavailable for direct start."
FunctionEnd

; Write the SmartTrack settings JSON to a path taken from the stack.
Function sm.WriteSettingsFile
  Pop $3
  Push $SmartTrackXamppDir
  Call sm.ToForwardSlashes
  Pop $4

  FileOpen $0 $3 w
  FileWrite $0 "{$\r$\n"
  FileWrite $0 "  $\"xamppPath$\": $\"$4$\",$\r$\n"
  FileWrite $0 "  $\"mysqlPort$\": $SmartTrackMysqlPort,$\r$\n"
  FileWrite $0 "  $\"databaseName$\": $\"$SmartTrackDbName$\",$\r$\n"
  FileWrite $0 "  $\"apiBase$\": $\"http://127.0.0.1/SmartTrack/api$\"$\r$\n"
  FileWrite $0 "}$\r$\n"
  FileClose $0
FunctionEnd

Function sm.WriteSettings
  CreateDirectory "$APPDATA\SmartTrack"
  Push "$APPDATA\SmartTrack\settings.json"
  Call sm.WriteSettingsFile
  Push "$INSTDIR\resources\smarttrack.settings.json"
  Call sm.WriteSettingsFile
FunctionEnd

!endif

; ─── electron-builder hooks ──────────────────────────────────────────────────
!macro customInstall
  Call sm.EnsureXamppInstalled
  Call sm.InstallBackendFiles
  Call sm.ConfigureBackend
  Call sm.StartMysql
  Call sm.ImportDatabase
  Call sm.StartApache
  Call sm.WriteSettings
  DetailPrint "SmartTrack backend installed in $SmartTrackHtdocs"
!macroend

!macro customUnInstall
  ; Re-detect XAMPP inline (uninstall sections can only call un.* functions).
  StrCpy $5 ""
  ${If} ${FileExists} "C:\xampp\apache\bin\httpd.exe"
    StrCpy $5 "C:\xampp"
  ${ElseIf} ${FileExists} "C:\xampp1\apache\bin\httpd.exe"
    StrCpy $5 "C:\xampp1"
  ${ElseIf} ${FileExists} "D:\xampp\apache\bin\httpd.exe"
    StrCpy $5 "D:\xampp"
  ${EndIf}
  ${If} $5 != ""
    ${If} $SmartTrackRemoveBackend != 0
      ${If} ${FileExists} "$5\htdocs\SmartTrack\backend\storage"
        Rename "$5\htdocs\SmartTrack\backend\storage" "$5\htdocs\smarttrack-storage-backup"
      ${EndIf}
      ${If} ${FileExists} "$5\htdocs\SmartTrack"
        RMDir /r "$5\htdocs\SmartTrack"
      ${EndIf}
      Delete "$5\htdocs\smarttrack.sql"
    ${EndIf}
  ${EndIf}
  ${If} $SmartTrackRemoveSettings != 0
    Delete "$APPDATA\SmartTrack\settings.json"
  ${EndIf}
!macroend
