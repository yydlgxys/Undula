@echo off
chcp 65001 >nul
cd /d "%~dp0api"
if not exist node_modules (
  echo 正在安装接口依赖...
  call npm install --omit=dev
)
echo 本地接口启动于 http://127.0.0.1:3000
node app.js
pause
