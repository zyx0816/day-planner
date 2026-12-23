@echo off
chcp 65001 >nul
cd /d "%~dp0"

netstat -ano | findstr /c:"LISTENING" | findstr /c:":4173 " >nul
if errorlevel 1 (
  echo 正在启动全天计划本地服务器...
  start "Day Planner Server" /min cmd /c "node scripts\serve.mjs --port 4173"
  timeout /t 2 /nobreak >nul
) else (
  echo 检测到 4173 端口已有服务在运行，直接复用。
)

start "" "http://127.0.0.1:4173/"

echo.
echo 已在浏览器打开：http://127.0.0.1:4173/
echo 最小化的黑色窗口是服务进程，关闭它即可停止服务。
echo.
pause
