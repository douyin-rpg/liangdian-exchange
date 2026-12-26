@echo off
setlocal
cd /d "%~dp0"

set "MODE=%~1"
if "%MODE%"=="" set "MODE=start"

if /I "%MODE%"=="start" set "NODE_ARGS=server\src\index.js"
if /I "%MODE%"=="reset" set "NODE_ARGS=server\src\reset.js"
if /I "%MODE%"=="test" set "NODE_ARGS=--test server\test\api.test.js server\test\admin.test.js server\test\funding.test.js server\test\account.test.js server\test\chain-wallet.test.js"
if /I "%MODE%"=="account-e2e" set "NODE_ARGS=scripts\e2e-account.mjs"
if /I "%MODE%"=="onchain-e2e" set "NODE_ARGS=scripts\e2e-onchain.mjs"
if /I "%MODE%"=="e2e" set "NODE_ARGS=scripts\e2e.mjs"
if /I "%MODE%"=="admin-e2e" set "NODE_ARGS=scripts\admin-e2e.mjs"
if not defined NODE_ARGS (
  echo Usage: sandbox.cmd [start^|reset^|test^|account-e2e^|onchain-e2e^|e2e^|admin-e2e]
  exit /b 2
)

rem Prefer a system Node.js when available. DeepSeek Harness bundles an Electron
rem executable that can act as Node through ELECTRON_RUN_AS_NODE, which makes
rem this project runnable even when node/npm are not on PATH.
where node >nul 2>nul
if errorlevel 1 goto :bundled_node
node %NODE_ARGS%
exit /b %errorlevel%

:bundled_node
set "NODE_EXE=%DSH_NODE_EXECUTABLE%"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\DeepSeek Harness\DeepSeek Harness.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\DeepSeek Harness\DeepSeek Harness.exe"
if not defined NODE_EXE goto :missing_node
if not exist "%NODE_EXE%" goto :missing_node
set "ELECTRON_RUN_AS_NODE=1"
"%NODE_EXE%" %NODE_ARGS%
exit /b %errorlevel%

:missing_node
echo Node.js 22.5 or newer was not found.
echo Install Node.js, or open this project from a machine with DeepSeek Harness.
exit /b 1
