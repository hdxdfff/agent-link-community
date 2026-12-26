@echo off
setlocal
echo Install Agent Link for this user and open at sign-in.
echo To stop automatic startup, remove Agent Link 4.9.cmd from shell:startup.
set "dest=%LOCALAPPDATA%\Programs\AgentLink49"
set "menu=%APPDATA%\Microsoft\Windows\Start Menu\Programs"
if not exist "%dest%" mkdir "%dest%" || goto failed
copy /y "%~dp0AgentLink.exe" "%dest%\AgentLink.exe" >nul || goto failed
if not exist "%menu%\Startup" goto failed
> "%menu%\Agent Link 4.9.cmd" echo @start "" "%%LOCALAPPDATA%%\Programs\AgentLink49\AgentLink.exe"
if errorlevel 1 goto failed
> "%menu%\Startup\Agent Link 4.9.cmd" echo @start "" "%%LOCALAPPDATA%%\Programs\AgentLink49\AgentLink.exe" --background
if errorlevel 1 goto failed
start "" "%dest%\AgentLink.exe"
exit /b 0
:failed
echo Close the existing client first and check your user folder permissions.
pause
exit /b 1
