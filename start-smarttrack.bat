@echo off
setlocal
title SmartTrack Pharmacy System Launcher
cd /d "%~dp0"

set "XAMPP_DIR=C:\xampp1"
set "APACHE_OK=0"
set "MYSQL_OK=0"

echo ===================================================
echo   SmartTrack - Offline Pharmacy Management System
echo ===================================================
echo Starting SmartTrack services...

if not exist "%XAMPP_DIR%\apache\bin\httpd.exe" goto apache_missing
call :check_port 80
if not errorlevel 1 goto apache_ready
echo Starting XAMPP Apache...
start "" /B /D "%XAMPP_DIR%\apache" "%XAMPP_DIR%\apache\bin\httpd.exe" -d "%XAMPP_DIR%\apache" -f "%XAMPP_DIR%\apache\conf\httpd.conf"
call :wait_for_port 80
if errorlevel 1 goto apache_failed

:apache_ready
set "APACHE_OK=1"
echo Apache is ready on port 80.
goto start_mysql

:apache_failed
echo ERROR: Apache did not become ready. Check %XAMPP_DIR%\apache\logs\error.log.
goto start_mysql

:apache_missing
echo ERROR: Apache was not found under %XAMPP_DIR%.

:start_mysql
if not exist "%XAMPP_DIR%\mysql\bin\mysqld.exe" goto mysql_missing
call :check_port 3307
if not errorlevel 1 goto mysql_ready
call :xampp_mysql_running
if not errorlevel 1 goto mysql_stuck
echo Starting XAMPP MySQL...
start "" /B /D "%XAMPP_DIR%\mysql" "%XAMPP_DIR%\mysql\bin\mysqld.exe" --defaults-file="%XAMPP_DIR%\mysql\bin\my.ini" --standalone
call :wait_for_port 3307
if errorlevel 1 goto mysql_failed

:mysql_ready
set "MYSQL_OK=1"
echo MySQL is ready on port 3307.
goto launch_app

:mysql_stuck
echo MySQL has a running process but is not accepting connections on port 3307.
echo Do not start another MySQL instance. Check it in XAMPP Control Panel and review mysql\data\mysql_error.log.
goto launch_app

:mysql_failed
echo ERROR: MySQL did not become ready. Check %XAMPP_DIR%\mysql\data\mysql_error.log.
goto launch_app

:mysql_missing
echo ERROR: MySQL was not found under %XAMPP_DIR%.

:launch_app
if "%APACHE_OK%"=="0" echo WARNING: Apache is not ready; the application may not be able to connect.
if "%MYSQL_OK%"=="0" echo WARNING: MySQL is not ready; the application may not be able to connect.

if exist "C:\SmartTrack-release\win-unpacked\SmartTrack.exe" goto launch_packaged
if exist "release\win-unpacked\SmartTrack.exe" goto launch_local
goto launch_browser

:launch_packaged
    echo Launching SmartTrack Desktop App...
    start "" "C:\SmartTrack-release\win-unpacked\SmartTrack.exe"
    goto launch_complete

:launch_local
    echo Launching SmartTrack Desktop App...
    start "" "release\win-unpacked\SmartTrack.exe"
    goto launch_complete

:launch_browser
    echo Opening SmartTrack in your browser...
    start "" "http://localhost/SmartTrack/"

:launch_complete

echo SmartTrack launch requested.
timeout /t 3 >nul
exit /b

:check_port
powershell.exe -NoProfile -Command "$client = New-Object System.Net.Sockets.TcpClient; try { $client.Connect('127.0.0.1', %~1); $ready = $true } catch { $ready = $false } finally { $client.Dispose() }; if ($ready) { exit 0 } else { exit 1 }" >NUL 2>NUL
exit /b %ERRORLEVEL%

:xampp_mysql_running
powershell.exe -NoProfile -Command "$pidFile = '%XAMPP_DIR%\mysql\data\mysql.pid'; if (-not (Test-Path $pidFile)) { exit 1 }; $serverPid = 0; if (-not [int]::TryParse((Get-Content $pidFile -Raw).Trim(), [ref]$serverPid)) { exit 1 }; $process = Get-Process -Id $serverPid -ErrorAction SilentlyContinue; if ($process -and $process.ProcessName -eq 'mysqld') { exit 0 } else { exit 1 }" >NUL 2>NUL
exit /b %ERRORLEVEL%

:wait_for_port
set /a ATTEMPTS=0
:wait_loop
call :check_port %~1
if not errorlevel 1 exit /b 0
set /a ATTEMPTS+=1
if %ATTEMPTS% GEQ 20 exit /b 1
timeout /t 1 /nobreak >NUL
goto wait_loop
