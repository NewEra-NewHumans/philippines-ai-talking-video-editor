# 菲律宾AI真人口播剪辑

**Philippines AI Talking Video Editor** — 专为菲律宾真人口播创作者设计的 AI 智能剪辑桌面软件：
Tagalog / Taglish / 菲律宾英语语音识别、智能气口剪辑、批量剪辑、自动字幕，
**全部本地运行，不上传云端**。

![version](https://img.shields.io/badge/version-0.5.1-blue) ![platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-lightgrey) ![local](https://img.shields.io/badge/local--only-no%20cloud%20upload-green)

## 🔒 本地优先，隐私第一

- 视频、音频、字幕**永不离开这台电脑**；无遥测、无统计、无更新检查
- Whisper 模型在软件内**下载一次到本地文件夹**，之后完全离线识别，绝不静默重下
- 桌面版拦截一切外部网络请求，唯一例外是你主动下载模型时连接 Hugging Face
- 云端 ASR 默认关闭并隐藏，需主动开启（开启时有明确上传警告）
- MediaPipe 抠像/人脸模型与 FFmpeg 均已打包在软件内，不走 CDN

## ✨ 功能

- **批量剪辑**：大量口播视频拖入队列，统一配方（气口/字幕/画幅/命名）顺序自动处理，
  暂停/重试/失败不中断，结果报告 CSV+JSON，单条可载入编辑器精修
- **智能气口剪辑**：复刻专业气口面板——最小停顿阈值默认 **0.80 秒**、前后呼吸留白
  **0.15 秒**、环境底噪过滤灵敏度 **65%**、同步剪除字幕间长空白、达芬奇精细
  （dB/帧）折叠区；一键剪除波纹对齐，可撤销
- **菲律宾语言识别**：本地 faster-whisper，Auto / Tagalog / 菲律宾英语 / Taglish
  模式，逐字时间轴、低置信度标记、口头语与重复语句建议清单（确认后才剪）
- **字幕系统**：自动断句、逐字高亮、模板样式、SRT 导入导出
- **背景移除与自动重构图**：绿幕抠像 + AI 人像分割、人脸跟踪生成运镜关键帧
- **模板 / 特效 / 贴纸**：6 套口播模板、滤镜参数与预设、贴纸库可拖动缩放
- **声音与美颜**：降噪、电流声消除、声音均衡、响度统一、磨皮提亮柔光
- **自定义素材库**：自己的音效/转场/素材库优先匹配
- **中文界面**（默认简体中文，可切 English），非破坏性剪辑，原始视频永不修改

## 📥 下载与安装

👉 **[前往 Releases 页面下载最新版](https://github.com/NewEra-NewHumans/philippines-ai-talking-video-editor/releases/latest)**
（Windows 安装版 / 免安装版、macOS DMG / 免安装版，四种包都在每个 Release 里）

| 版本 | 文件 |
|---|---|
| Windows 安装版 | `菲律宾AI真人口播剪辑-Setup-{版本}.exe` |
| Windows 免安装版 | `菲律宾AI真人口播剪辑-免安装-{版本}.exe`（数据与模型在 exe 旁 `data/`、`models/`） |
| macOS 安装版 | `菲律宾AI真人口播剪辑-{版本}-{arm64/x64}.dmg`（Apple 芯片选 arm64） |
| macOS 免安装版 | `菲律宾AI真人口播剪辑-{版本}-mac-{arm64/x64}.zip`（.app 旁放 `portable.txt` 即便携模式） |

当前构建未签名：Windows 首次运行点 SmartScreen「更多信息 → 仍要运行」；
macOS 右键 App →「打开」。详见 [本地部署说明.md](本地部署说明.md)。

## 🚀 快速开始

1. 打开软件 → 设置 → **模型管理器**，下载 **small 模型（约 490 MB，推荐默认）**，
   只需一次，支持暂停续传与 SHA256 校验
2. 首页「导入视频」或「批量剪辑」拖入原始口播
3. 气口面板「重新分析」→「一键剪除气口」；ASR 页「开始识别」生成字幕
4. 套模板、加贴纸音效，导出成品——全程离线

模型大小：tiny ~75 MB / base ~145 MB / **small ~490 MB** / medium ~1.5 GB /
large-v3 ~3.1 GB（建议 NVIDIA 显卡）。

## 📊 ASR 实测（真实 Tagalog 视频）

用三条真实讲道口播视频实测（两条 Tagalog、一条西班牙语，语言自动检测全部正确）：

| 模型 | 平均词置信度 | 结论 |
|---|---|---|
| tiny | 0.51–0.81 | Tagalog 大量错拼，不能用作字幕 |
| base | 0.68–0.86 | 能看懂，错误仍多 |
| **small** | **0.81–0.90** | **可直接生成字幕**，宗教专有名词偶错（Diyos→Joss） |

无原稿，未虚构准确率百分比；提供原稿可算真实字错率。

## 🛠 开发

```bash
npm install
npm run dev        # 浏览器版开发（http://localhost:5173）
npm run build      # 前端构建
npm test           # 单元测试
npm run electron   # 桌面版（先 build）
```

本地识别（开发模式）：`py -m pip install faster-whisper av==12.3.0`
（av 必须锁定 12.3.0，新版与 faster-whisper 1.2.1 不兼容）。

### 打包四种版本

- Windows：双击 `build-windows.bat` → `release/` 出 NSIS 安装版 + 免安装版
- macOS：`./build-macos.sh` → `release/` 出 DMG + ZIP（arm64 + x64）
- 无双系统：GitHub Actions 工作流 `.github/workflows/release.yml`
  在 windows-latest + macos-latest 上构建全部四种产物，并自动发布到
  GitHub Releases（Actions 页手动 Run workflow 填版本号，或推 `v*` 标签；
  Release 已存在则覆盖资产更新）

ASR sidecar 用 PyInstaller 打成单文件二进制随包分发（`sidecar/asr_sidecar.spec`），
用户无需安装 Python；FFmpeg 用 ffmpeg-static 按平台打包（GPL 许可证随包附带）。

> 二进制素材（MediaPipe WASM/模型、应用图标）不提交到 Git，构建时由
> `scripts/fetch-assets.mjs` 下载/生成并做 SHA-256 校验后打包进软件；
> 软件运行时仍完全离线、本地运行，不联网加载这些素材。

## 📁 项目结构

```
src/            React 前端（App.tsx + lib/ 功能模块）
electron/       Electron 主进程（网络守卫、模型管理器、sidecar/FFmpeg 调度）
sidecar/        faster-whisper ASR 辅助程序（Python + PyInstaller spec）
public/mediapipe/  内置抠像/人脸模型与 WASM（Apache-2.0，离线）
build/          图标、macOS entitlements
tests/          vitest 单元测试
.github/workflows/release.yml  四产物 CI 构建
本地部署说明.md  本地部署、隐私与构建细节
```

## ⚠ 已知限制 / 待接入（诚实标注）

- 浏览器版导出为 WebM 实时速度；桌面版 MP4/快速批量导出走打包的 FFmpeg
- AI 分割/人脸检测、批量导出等需在真实桌面环境实测（开发机为无屏 Linux）
- Cebuano / Ilocano / Hiligaynon：Whisper 无官方支持，实验性标注
- 呼吸声检测、AI 音效匹配、Filipino 界面：待接入，界面明确标注
- 未做代码签名/公证（配置占位已备，正式分发需证书与 Apple 开发者账号）

## 📄 许可证

尚未选择开源许可证，保留所有权利（All rights reserved / TBD）。
第三方组件：MediaPipe（Apache-2.0）、FFmpeg（GPL，随包附许可证）、
faster-whisper / Whisper 模型（MIT）。

---

## English summary

**Philippines AI Talking Video Editor** is a local-only desktop editor for
Filipino talking-head creators: Tagalog / Taglish / Philippine-English speech
recognition with local faster-whisper (models download once to your machine,
then fully offline — no cloud upload, no telemetry), smart silence/breath
removal with professional pause-cut settings (0.80 s threshold, 0.15 s breath
padding, 65% noise-floor sensitivity), batch editing with recipes and reports,
auto subtitles with word timing, background removal + face-tracking reframe,
templates/effects/stickers, denoise/voice-enhance/beauty, and a Chinese-first
UI (English switchable). Windows installer + portable and macOS DMG + portable
ZIP builds; see 本地部署说明.md for local deployment and privacy details.
License: TBD, all rights reserved.
