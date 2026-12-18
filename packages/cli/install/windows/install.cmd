@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
set "CODE=%ERRORLEVEL%"
echo.
if "%CODE%"=="0" (
  echo Done. Open a new terminal and type: kikicode
) else (
  echo Installation failed with exit code %CODE%.
)
if "%~1"=="" pause
exit /b %CODE%
