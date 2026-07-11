@echo off
setlocal EnableExtensions
cd /d "%~dp0"
echo Starting in keep-open mode...
echo This window will remain open if startup fails.
echo.
call "%~dp0start_demo.bat"
set "RC=%ERRORLEVEL%"
echo.
echo start_demo.bat exited with code %RC%.
pause
endlocal
exit /b %RC%
