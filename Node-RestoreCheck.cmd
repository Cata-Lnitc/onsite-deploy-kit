@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "ODK_QUIET="
if /i "%~1"=="--quiet" set "ODK_QUIET=1"
"%~dp0tools\launch.cmd" Node-RestoreCheck
