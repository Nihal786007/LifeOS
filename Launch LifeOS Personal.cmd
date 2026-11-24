@echo off
setlocal
pushd "%~dp0"
if errorlevel 1 goto failed
if not exist "node_modules\.bin\vite.cmd" goto missing
if not exist "dist-personal\index.html" goto missing
if not exist "dist-personal\personal-release.json" goto missing
echo Opening LifeOS Personal at http://127.0.0.1:5196/personal/
echo Keep this window open during the rehearsal. Press Ctrl+C to stop the local server.
set "LIFEOS_OPEN=--open /personal/"
if /i "%~1"=="--serve-only" set "LIFEOS_OPEN="
call "node_modules\.bin\vite.cmd" preview --config vite.personal.config.ts --host 127.0.0.1 --port 5196 --strictPort %LIFEOS_OPEN%
if errorlevel 1 goto failed
popd
exit /b 0
:missing
echo The prepared Personal build is missing. See docs\personal-installation-v132.md.
:failed
echo LifeOS could not start. If port 5196 is busy, close the prior LifeOS launcher before retrying.
pause
exit /b 1
