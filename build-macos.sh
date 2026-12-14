#!/usr/bin/env bash
# 菲律宾AI真人口播剪辑 macOS 一键构建（DMG 安装版 + ZIP 免安装版，arm64 + x64）
set -euo pipefail
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "[错误] 未找到 Node.js，请从 https://nodejs.org 安装 LTS 版"; exit 1; }
command -v python3 >/dev/null || { echo "[错误] 未找到 Python 3，请从 https://python.org 安装 3.10+"; exit 1; }
echo "[1/5] 安装 Node 依赖（含 macOS 版 ffmpeg-static）..."
npm install
echo "[1.5/5] 下载/生成二进制素材（MediaPipe 模型+WASM、图标，SHA256 校验）..."
npm run prebuild-assets
echo "[2/5] 安装 Python 依赖（faster-whisper + PyInstaller）..."
python3 -m pip install --upgrade faster-whisper av==12.3.0 pyinstaller
echo "[3/5] 构建 ASR sidecar 二进制（当前架构: $(uname -m)）..."
python3 -m PyInstaller sidecar/asr_sidecar.spec --distpath sidecar/dist --workpath build/pyinstaller --noconfirm
echo "[4/5] 构建前端..."
npm run build
echo "[5/5] 打包 DMG + ZIP（arm64 + x64）..."
npx electron-builder --mac dmg zip --arm64 --x64
echo "完成！产物在 release/ 文件夹："
ls -lh release/*.dmg release/*.zip 2>/dev/null || true
echo "注意：sidecar 二进制为当前架构；另一架构的包请在对应芯片的 Mac 或 CI 上构建。"
echo "未签名/未公证构建首次打开：右键点 App -「打开」，或在 系统设置-隐私与安全性 里允许。"
