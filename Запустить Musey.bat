@echo off
chcp 65001 >nul
setlocal EnableExtensions
title MUSEY - Local Dev Server (http://localhost:3000)

set "PROJECT_DIR=E:\musey"
set "NODE_VERSION=26.14.0"
set "APP_URL=http://localhost:3000"

echo ==================================================
echo   MUSEY - Запуск локального сервера разработки
echo ==================================================
echo.

if not exist "%PROJECT_DIR%\" goto :err_dir
cd /d "%PROJECT_DIR%" || goto :err_dir

set "FNM_EXE="
for /f "delims=" %%F in ('where fnm 2^>nul') do if not defined FNM_EXE set "FNM_EXE=%%F"
if not defined FNM_EXE if exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\fnm.exe" set "FNM_EXE=%LOCALAPPDATA%\Microsoft\WinGet\Links\fnm.exe"
if not defined FNM_EXE if exist "%LOCALAPPDATA%\Microsoft\WinGet\Packages\Schniz.fnm_Microsoft.Winget.Source_8wekyb3d8bbwe\fnm.exe" set "FNM_EXE=%LOCALAPPDATA%\Microsoft\WinGet\Packages\Schniz.fnm_Microsoft.Winget.Source_8wekyb3d8bbwe\fnm.exe"
if not defined FNM_EXE goto :err_fnm

for /f "delims=" %%E in ('"%FNM_EXE%" env --shell cmd') do %%E
"%FNM_EXE%" use %NODE_VERSION% >nul 2>&1 || goto :err_node_ver

set "ACTIVE_NODE="
for /f "delims=" %%V in ('node -v 2^>nul') do set "ACTIVE_NODE=%%V"
if not defined ACTIVE_NODE goto :err_node_missing
echo [OK] Активирован Node.js %ACTIVE_NODE% через fnm.

if exist "%PROJECT_DIR%\node_modules\.bin\next.cmd" goto :deps_ok
echo [INFO] Папка node_modules не найдена. Выполняется npm install...
call npm.cmd install || goto :err_npm
:deps_ok
echo [OK] Зависимости node_modules найдены.

set "PORT_STATE=FREE"
for /f "usebackq delims=" %%S in (`powershell -NoProfile -Command "$c = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if (-not $c) { 'FREE' } else { try { $r = Invoke-WebRequest -Uri 'http://localhost:3000/api/v1/health' -UseBasicParsing -TimeoutSec 2; if ($r.Content -match 'musey-api') { 'MUSEY' } else { 'BUSY:' + $c.OwningProcess } } catch { 'BUSY:' + $c.OwningProcess } }"`) do set "PORT_STATE=%%S"

if /I "%PORT_STATE%"=="MUSEY" goto :already_running
if /I not "%PORT_STATE%"=="FREE" goto :err_port_busy

echo [OK] Порт 3000 свободен.
if exist "%PROJECT_DIR%\.next\BUILD_ID" (
  echo [INFO] Обнаружен production-кеш .next. Очистка перед dev-запуском...
  rmdir /s /q "%PROJECT_DIR%\.next"
)
echo [INFO] Запуск Next.js dev server... Браузер откроется автоматически после готовности.
echo.

start "" /b powershell -NoProfile -WindowStyle Hidden -Command "$deadline = (Get-Date).AddSeconds(60); while ((Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500; try { $null = Invoke-WebRequest -Uri '%APP_URL%/api/v1/health' -UseBasicParsing -TimeoutSec 2 -MaximumRedirection 0; Start-Process '%APP_URL%'; break } catch [System.Net.WebException] { if ($_.Exception.Response) { Start-Process '%APP_URL%'; break } } catch {} }"

call npm.cmd run dev
set "DEV_EXIT=%ERRORLEVEL%"
echo.
if not "%DEV_EXIT%"=="0" (
  echo [ОШИБКА] Сервер Musey завершился с кодом %DEV_EXIT%.
) else (
  echo [INFO] Сервер Musey остановлен.
)
pause
exit /b %DEV_EXIT%

:already_running
echo.
echo [INFO] Musey уже запущен на %APP_URL%.
echo [INFO] Повторный экземпляр не запускается. Открываю браузер...
start "" "%APP_URL%"
echo.
echo Нажмите любую клавишу для закрытия этого окна...
pause >nul
exit /b 0

:err_dir
echo [ОШИБКА] Не удалось открыть директорию %PROJECT_DIR%.
pause
exit /b 1

:err_fnm
echo [ОШИБКА] Не найден fnm. Установите Schniz.fnm и повторите попытку.
pause
exit /b 1

:err_node_ver
echo [ОШИБКА] Не удалось активировать Node.js %NODE_VERSION% через fnm.
pause
exit /b 1

:err_node_missing
echo [ОШИБКА] Node.js недоступен после активации fnm.
pause
exit /b 1

:err_npm
echo [ОШИБКА] Ошибка установки зависимостей (npm install).
pause
exit /b 1

:err_port_busy
echo.
echo [ОШИБКА] Порт 3000 занят другим процессом (%PORT_STATE%).
echo Освободите порт 3000 и повторите запуск.
pause
exit /b 1