@echo off
chcp 65001 >nul
cd /d "%~dp0"

:: 需要管理员权限来添加 Windows 防火墙入站规则
net session >nul 2>&1
if errorlevel 1 (
  echo 需要管理员权限来放行 Windows 防火墙的 4173 端口，请在弹出的 UAC 窗口点击“是”...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

:: 放行 4173 端口（仅专用网络 / 域网络，不对公用网络开放）
netsh advfirewall firewall delete rule name="Day Planner LAN 4173" >nul 2>&1
netsh advfirewall firewall add rule name="Day Planner LAN 4173" dir=in action=allow protocol=TCP localport=4173 profile=private,domain >nul

echo 已放行防火墙端口 4173（仅专用/域网络）。

set "LAN_LISTEN=0"
set "ANY_LISTEN=0"
netstat -ano | findstr /c:"LISTENING" | findstr /c:"0.0.0.0:4173 " >nul && set "LAN_LISTEN=1"
netstat -ano | findstr /c:"LISTENING" | findstr /c:":4173 " >nul && set "ANY_LISTEN=1"

if "%LAN_LISTEN%"=="0" (
  if "%ANY_LISTEN%"=="1" (
    echo 检测到 4173 端口已有“仅本机”服务在运行。
    echo 请先关闭旧的黑色服务窗口（或运行 start.bat 的窗口），再重新双击本脚本。
    echo.
    pause
    exit /b
  )
  echo 正在启动局域网服务器...
  start "Day Planner Server (LAN)" /min cmd /c "node scripts\serve.mjs --host 0.0.0.0 --port 4173"
  timeout /t 2 /nobreak >nul
) else (
  echo 检测到局域网服务已在运行，直接复用。
)

set "LANIP="
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do (
  for /f "tokens=1" %%b in ("%%a") do if not defined LANIP set "LANIP=%%b"
)

echo.
echo 本机访问：                http://127.0.0.1:4173/
if defined LANIP echo 同一 Wi-Fi 下别人访问： http://%LANIP%:4173/
echo.
echo 提醒：
echo   1) 对方设备必须和这台电脑连同一个 Wi-Fi / 局域网
echo   2) 关闭最小化的黑色服务窗口即停止共享
echo   3) 局域网 http 地址不能安装为 PWA / 离线，要长期分享请部署到 HTTPS 网站
pause
