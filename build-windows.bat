@echo off
chcp 65001 >nul
setlocal
cd /d %~dp0
echo === 菲律宾AI真人口播剪辑 Windows 一键构建（安装版 + 免安装版）===
where node >nul 2>nul || (echo [错误] 未找到 Node.js，请先从 https://nodejs.org 安装 LTS 版 & pause & exit /b 1)
where py >nul 2>nul || (echo [错误] 未找到 Python，请从 https://python.org 安装 3.10+ 并勾选 Add to PATH & pause & exit /b 1)
echo [1/5] 安装 Node 依赖（含 Windows 版 ffmpeg-static）...
call npm install || goto :fail
echo [1.5/5] 下载/生成二进制素材（MediaPipe 模型+WASM、图标，SHA256 校验）...
call npm run prebuild-assets || goto :fail
echo [2/5] 安装 Python 依赖（faster-whisper + PyInstaller）...
py -m pip install --upgrade faster-whisper av==12.3.0 pyinstaller || goto :fail
echo [3/5] 构建 ASR sidecar 二进制（免 Python 运行）...
py -m PyInstaller sidecar\asr_sidecar.spec --distpath sidecar\dist --workpath build\pyinstaller --noconfirm || goto :fail
echo [4/5] 构建前端...
call npm run build || goto :fail
echo [5/5] 打包 NSIS 安装版 + 免安装便携版...
call npx electron-builder --win nsis portable --x64 || goto :fail
echo.
echo 完成！产物在 release\ 文件夹：
dir /b release\*.exe
echo 未签名构建首次运行会有 SmartScreen 提示：点「更多信息」-「仍要运行」。
pause
exit /b 0
:fail
echo [失败] 构建中断，请看上面的错误信息。
pause
exit /b 1
