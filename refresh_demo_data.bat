@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Refresh V-Right Demo Data

where python >nul 2>&1
if errorlevel 1 goto :python_missing

set "DATA_DIR=%~dp0data"
if not exist "%DATA_DIR%" if exist "%~dp0..\data" set "DATA_DIR=%~dp0..\data"
if not exist "%DATA_DIR%" if exist "D:\V-Right\data" set "DATA_DIR=D:\V-Right\data"
if not exist "%DATA_DIR%" goto :data_missing

python -c "import numpy, pandas" >nul 2>&1
if errorlevel 1 (
  python -m pip install -r requirements.txt
  if errorlevel 1 goto :failed
)

python scripts\build_demo_data.py --data-dir "%DATA_DIR%" --output-dir public\data
if errorlevel 1 goto :failed
echo [OK] Demo data refreshed.
pause
endlocal
exit /b 0

:python_missing
echo [ERROR] Python was not found.
goto :failed

:data_missing
echo [ERROR] Data folder was not found.
goto :failed

:failed
echo [ERROR] Refresh failed. Keep this window and capture the error above.
pause
endlocal
exit /b 1
