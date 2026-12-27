@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "NODE_OPTIONS="
set "NODE_PATH="
set "NODE_V8_COVERAGE="
set "NODE_COMPILE_CACHE="
set "NODE_DISABLE_COMPILE_CACHE=1"
set "NODE_USE_SYSTEM_CA="
set "NODE_EXTRA_CA_CERTS="
set "NODE_REDIRECT_WARNINGS="
set "NODE_DEBUG="
set "NODE_USE_ENV_PROXY="
set "NODE_TLS_REJECT_UNAUTHORIZED="
set "COMMAND="
if /i "%~1"=="Console" set "COMMAND=console"
if /i "%~1"=="Verify" set "COMMAND=verify"
if /i "%~1"=="Inspect" set "COMMAND=inspect"
if /i "%~1"=="Plan" set "COMMAND=plan"
if /i "%~1"=="Deploy" set "COMMAND=deploy"
if /i "%~1"=="Start" set "COMMAND=start"
if /i "%~1"=="Status" set "COMMAND=status"
if /i "%~1"=="Stop" set "COMMAND=stop"
if /i "%~1"=="Backup" set "COMMAND=backup"
if /i "%~1"=="RestoreCheck" set "COMMAND=restore-check"
if /i "%~1"=="Points" set "COMMAND=points"
if /i "%~1"=="Restore" set "COMMAND=restore"
if /i "%~1"=="Upgrade" set "COMMAND=upgrade"
if /i "%~1"=="Rollback" set "COMMAND=rollback"
if /i "%~1"=="Resume" set "COMMAND=resume"
if /i "%~1"=="Node-Plan" set "COMMAND=node-app plan"
if /i "%~1"=="Node-Deploy" set "COMMAND=node-app deploy"
if /i "%~1"=="Node-Start" set "COMMAND=node-app start"
if /i "%~1"=="Node-Status" set "COMMAND=node-app status"
if /i "%~1"=="Node-Stop" set "COMMAND=node-app stop"
if /i "%~1"=="Node-Backup" set "COMMAND=node-app backup"
if /i "%~1"=="Node-Points" set "COMMAND=node-app points"
if /i "%~1"=="Node-RestoreCheck" set "COMMAND=node-app restore-check"
if /i "%~1"=="Node-Restore" set "COMMAND=node-app restore"
if not defined COMMAND exit /b 1
if exist "%~dp0..\runtime\stack\suite.json" (
  for %%V in (plan deploy start stop status backup restore-check points restore upgrade rollback resume) do if "%COMMAND%"=="%%V" set "COMMAND=suite %%V"
)
if not exist "%~dp0..\runtime\node.exe" (
    echo Portable Node.js runtime missing. Extract the entire Windows package first.
    echo Use the source build instructions when working from Git.
    if not defined ODK_QUIET pause
    exit /b 1
)
if "%COMMAND%"=="inspect" (
    echo Collecting local inventory. Please wait...
    "%~dp0..\runtime\node.exe" --no-addons "%~dp0..\src\cli.ts" inspect --out "%~dp0..\reports"
) else (
    "%~dp0..\runtime\node.exe" --no-addons "%~dp0..\src\cli.ts" %COMMAND%
)
set "RESULT=%ERRORLEVEL%"
if "%COMMAND%"=="inspect" (
    if "%RESULT%"=="1" echo Inspection failed. No complete report was written.
    if "%RESULT%"=="0" echo Candidate for a trial. Check application-specific prerequisites.
    if "%RESULT%"=="2" echo Reports saved. Manual review required.
    if "%RESULT%"=="3" echo Reports saved. Deployment blocked under the selected requirements.
)
if not defined ODK_QUIET pause
exit /b %RESULT%
