# 菲律宾AI真人口播剪辑

**Philippines AI Talking Video Editor** — 专为菲律宾真人口播创作者设计的 AI 智能剪辑桌面软件：
Tagalog / Taglish / 菲律宾英语语音识别、智能气口剪辑、批量剪辑、自动字幕，
**全部本地运行，不上传云端**。

![version](https://img.shields.io/badge/version-0.7.7-blue) ![platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Android%20%7C%20iOS-lightgrey) ![local](https://img.shields.io/badge/local--only-no%20cloud%20upload-green)

## 🔒 本地优先，隐私第一

- 视频、音频、字幕**永不离开这台电脑**；无遥测、无统计。v0.7.1 起有**联网自动更新检查**（只向本仓库 GitHub 查版本号，可在设置关闭；发现新版只提示、你确认后才下载，下载包做 SHA256 校验；视频与模型仍纯本地）
- Whisper 模型在软件内**下载一次到本地文件夹**，之后完全离线识别，绝不静默重下
- 桌面版拦截一切外部网络请求，例外只有三处：你主动下载模型时连接 Hugging Face、更新检查/下载时连接 GitHub、你手动开启云端 ASR/生图时连接你自己填的接口
- 云端 ASR 默认关闭并隐藏，需主动开启（开启时有明确上传警告）
- MediaPipe 抠像/人脸模型与 FFmpeg 均已打包在软件内，不走 CDN

## ✨ 功能

- **🆕 v0.7.7 声音忽高忽低修复**：剪气口后大小声句子忽高忽低的根因是预览噪声门阈值落在轻声说话区间（轻声句被再压低约 4 dB）+ 单遍 loudnorm 动态增益随历史变化。修复：门限/压缩放缓（慢攻慢放、不抽动），新增**音量稳定**（默认开，降噪面板可关）：句间音量拉平，预览慢速 AGC、MP4/批量导出 FFmpeg speechnorm 同链，面板显示处理前后句间音量差数值，A/B 原声与处理后响度对齐可比；合成样本句间音量差 6.8→2.9 dB（降噪）/ 13.6→4.1 dB（只剪气口+音量稳定），停顿底噪仍压得住
- **🌐 界面三语（v0.7.6 全面审计补齐，v0.7.2 起）**：**Windows、macOS、Android、iOS 四个平台**界面均可选**简体中文（默认）/ English / Tagalog**。桌面版在首页/编辑/批量/设置顶栏都有 🌐 语言选择器（设置页另有说明），移动版（Android/iOS 共用同一界面代码）在顶部栏切换；选择保存在本机、重启保留。v0.7.6 审计并补齐 v0.7.3–v0.7.5 新增文案的漏译：Electron 主进程更新错误/对话框按当前语言显示，导出/降噪/生图/BGM/字幕体检等错误提示三语化；词典 key 三语严格对齐，并有硬编码中文扫描测试防漏（Tagalog 译文为自然口语菲律宾语，未经母语校对）
- **🔄 联网自动更新（v0.7.3 修复）**：启动后自动查本仓库（NewEra-NewHumans/philippines-ai-talking-video-editor）GitHub Release（设置可关），有新版**主动弹窗 + 横幅**提示（可稍后提醒，24 小时内不再弹窗、横幅保留），确认后下载对应平台包并校验 SHA256；Windows 安装版校验后启动安装向导，免安装版/macOS 未签名版提示手动替换/安装。查版失败（网络/限流）会在设置页明示原因、不再静默；接口限流时改用发布页确认新版并引导手动下载。**注意：已装 v0.7.1 的用户可能收不到提示（旧版查版失败静默），需手动下载装一次 v0.7.3，之后自动推送才生效**
- **🆕 v0.7.5 验收反馈修复（7 条）**：①批量导出接通桌面 FFmpeg **MP4** 队列（配方可选 MP4/WebM 并说明区别，逐条进度、失败重试、输出文件夹一次选、重名自动改名，应用配方到全部/已选都走 MP4；浏览器版只能 WebM 并明示）；②**重说删除**：按字幕/词级时间戳检测重复句、句首重复、说一半重来、重叠重启，待删段列表（时间码+删/留文本对照）勾选确认后删、时间轴橙色标记、可撤销，无字幕明确提示先识别并给一键入口；③**审片预览**：一键进入审片播放裁切后效果（自动跳过被剪段，含未应用草稿裁切与勾选重说段，跳切淡化防爆音），0.5/1/1.5/2/4× 倍速，逐段通过/不通过（不通过回编辑调整）、撤销上一步裁切、批量连播下一条，时间轴片段/字幕段块与当前段高亮；④降噪 A/B 修真实：桌面「处理后」播放用导出同款 FFmpeg 强力链预渲染的片段（与成片一致），面板显示处理前后底噪/人声/响度数值，浏览器/手机为强力展开链近似并标注估算；⑤语速语气检测做实：无字幕自动先一键识别（词级时间戳）再测，结果显示词/分钟、字/分钟、停顿习惯、推荐参数与理由，应用推荐只填草稿、确认应用裁切才剪，无字幕能量粗估标注精度；⑥切口不卡顿：切点对齐词间停顿/能量低谷（不切词中间）、切口 30ms 交叉淡化（预览跳切与 MP4/WebM 导出拼接都淡化）、保留呼吸留白；⑦导出提速：FFmpeg 快速预设 + 硬件编码探测（NVENC/QSV/VideoToolbox 真编码测试，有则用并明示、无则 CPU 快速档，硬件失败自动回退 CPU 并明示）、同尺寸免缩放、无改动流复制、进度%+预计剩余，批量同理。ASR 词级时间戳：本地 faster-whisper 与云端均已请求并返回词级时间，气口/重说/语速以词对齐，字幕逐词高亮，裁切后字幕自动重排；导入后有「先识别字幕」一键入口（菲律宾语/Taglish 可选语言、进度与失败明示）。手机版同步倍速/审片/重说/降噪数值（批量 MP4 与 FFmpeg 强力降噪为桌面版，界面明说）
- **🆕 v0.7.4 气口手动面板修复**：手动滑杆/预设正下方固定「应用裁切」栏（未应用高亮提示、应用后可撤销，不再埋在面板底部）；拖滑杆时预计剪掉段数/省时/剪后时长与时间轴红色✂标记实时同步（解码缓存，预览失败明示不静默）；应用后播放与导出按裁切后走。已装 v0.7.3 的用户可等软件内自动推送弹窗升级
- **v0.7.3 真机反馈修复**：全窗口拖拽导入（非视频明确报错）；人声降噪强力净化（轻/标准/强力档位+强度滑杆、原声/处理后 A/B、应用确认，桌面导出走 FFmpeg 高通/50·60Hz 陷波含谐波/频谱降噪/噪声门/人声 EQ/压缩/响度约 -16 LUFS/防爆音，动物叫等突发声只能减弱）；气口与 AI 快速剪辑统一草稿/应用（调参实时预览预计剪掉段数/省时/剪后时长、时间轴红色标记将被剪停顿、点应用才剪、可撤销、未应用有提示）；移除「爆款口播一键配方」（字幕预设/BGM/B-roll/切点转场保留）；桌面 MP4 真导出接通（气口剪切+降噪+字幕/标题烧录+BGM 混音，9:16/16:9/1:1 与分辨率可选、进度显示、完成可打开文件夹；抠像/贴纸/B-roll/缩放/转场等画面特效走 WebM 实时导出，界面明说区别）；抠像边缘精修（羽化/收缩扩张/头发保护，默认护发优先）；时间轴音效可选中删除（Delete 键/按钮）、播放头滑杆手柄可拖动定位（时间码气泡、画面跟随、点击跳转）
- **📱 Android / iOS 移动版（v0.7.1）**：触屏五页签（导入预览、气口检测剪切、字幕 SRT 导入编辑、标题库挑选上屏、BGM、导出 MP4/WebM）；移动端本地语音识别**待接入**，可用桌面版生成 SRT 导入。Android APK 为 debug 签名可侧载（非商店签名）；iOS 为未签名包，无 Apple Developer 账号普通 iPhone 装不上（见下载说明）

- **🎵 背景音乐库（v0.7）**：自带 14 首程序合成 BGM 按情绪分类（宁静/励志/
  温暖/庄重/喜乐/夜晚/希望/祷告，无版权），试听、循环垫底整条、音量/淡入
  淡出/说话避让；自定义上传 MP3/WAV/M4A 存入本机本地库（IndexedDB），
  分类标签/收藏/删除，重启不丢失，导出混音
- **🎚 自适应气口（v0.7）**：检测说话语速（词/分钟、音节率）与语气强度
  （音量动态、句尾下降）自动推荐气口参数——快讲留白短、慢讲留白长，
  句间/句内停顿区分；显示检测结果，推荐后仍可手动微调覆盖
- **🎯 字幕对齐保障（v0.7）**：词级时间戳体检——重叠/扎堆/过长过短计数与
  健康分，一键修复防扎堆；语音起始点检测整体偏移并校正；剪切后波纹
  重映射保持对齐；导出前自动体检提醒
- **🏷 标题库（v0.7）**：按转写文案本地规则生成标题候选（疑问式/数字式/
  警告式/应许式/见证式等菲律宾语宗教口播风格）+ 海量内置标题文案库
  分类搜索挑选；12+ 种花字样式（多行描边、关键词黄/红高亮、横幅/云光/
  火焰/圣经装饰），上屏预览与导出烧录一致，位置/时长/大小可调。
  AI 生成标题需自备 API 密钥，默认关闭，未配置时标注「待接入」

- **语义 B-roll 配图（v0.6）**：本地 Tagalog/英语主题词表按台词语义自动计划
  情景插入点（约每 13 秒一处，分屏/全屏交替），逐个确认/改/删；内置 14 张
  程序生成情景素材（示意插画，非 AI 照片）与 6 首程序合成 BGM（无版权）
- **AI 生图接入（v0.6，默认关）**：可填自己的 OpenAI 兼容生图 API（密钥只存
  本机，开启有上传警告）；无密钥时明确标注「待接入」并用内置素材替代，
  绝不假装已生成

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
- **三语界面**（默认简体中文，可切 English / Filipino-Tagalog，桌面+移动版一致），非破坏性剪辑，原始视频永不修改

## 📥 下载与安装

👉 **[前往 Releases 页面下载最新版](https://github.com/NewEra-NewHumans/philippines-ai-talking-video-editor/releases/latest)**

每个 Release 共 8 个包文件：桌面 6 个（Windows 安装/免安装、macOS arm64/x64 安装/免安装）+ Android APK + iOS 未签名包。按你的系统选一个下载即可。

### Windows

| 文件 | 类型 | 适合谁 |
|---|---|---|
| `菲律宾AI真人口播剪辑-Setup-{版本}.exe` | **安装版** | 长期使用（推荐）。双击按向导安装，桌面和开始菜单有图标，可在系统设置里卸载 |
| `菲律宾AI真人口播剪辑-免安装-{版本}.exe` | **免安装版** | 先试用、或放 U 盘带走。双击直接运行，不写系统目录，删掉文件即卸载 |

使用步骤：

1. 下载后双击运行。
2. 首次运行可能弹出 SmartScreen 蓝色提示（软件未做代码签名），点「更多信息」→「仍要运行」。
3. 首次用自动字幕时，软件会下载语音识别模型（默认 small，约 500 MB）到本机，下载完之后完全离线运行，视频不上传云端。

数据位置：安装版数据和模型存在系统用户目录；免安装版存在 exe 旁边的 `data` 和 `models` 文件夹，拷走整个文件夹即可迁移。

### macOS

先确认芯片：点左上角苹果菜单 →「关于本机」，芯片写 Apple M1/M2/M3/M4 选 **arm64**，写 Intel 选 **x64**。

| 文件 | 类型 | 适合谁 |
|---|---|---|
| `菲律宾AI真人口播剪辑-{版本}-arm64.dmg` | **安装版（Apple 芯片）** | M 系列 Mac 长期使用（推荐） |
| `菲律宾AI真人口播剪辑-{版本}-x64.dmg` | **安装版（Intel 芯片）** | Intel Mac 长期使用 |
| `菲律宾AI真人口播剪辑-{版本}-mac-arm64.zip` | **免安装版（Apple 芯片）** | 解压即用，不装进应用程序文件夹 |
| `菲律宾AI真人口播剪辑-{版本}-mac-x64.zip` | **免安装版（Intel 芯片）** | 解压即用 |

使用步骤：

1. 安装版：双击 dmg，把应用图标拖进「应用程序」文件夹，再从启动台打开。
2. 免安装版：解压 zip，直接双击里面的应用。
3. 首次打开可能提示「无法验证开发者」（软件未做苹果签名公证，这是正常提示，不是损坏）：在应用图标上**右键 →「打开」**，弹窗里再点「打开」；如果仍被拦，去「系统设置 → 隐私与安全性」底部点「仍要打开」。
   - 如果下载的是旧版（v0.7.0 及以前）且弹出「**已损坏，无法打开**」：不要移到废纸篓。先把应用拖进「应用程序」文件夹，再打开「终端」执行下面这行命令（清除下载隔离标记），然后重新打开应用：
     ```bash
     xattr -cr "/Applications/菲律宾AI真人口播剪辑.app"
     ```
     免安装版把路径换成解压后 .app 的实际位置即可。v0.7.1 起已修复打包签名，不应再弹「已损坏」，只会有上面的「无法验证开发者」提示。
4. 首次用自动字幕时下载识别模型到本机，之后离线运行，视频不上传云端。

### 选哪个？一句话

- Windows 长期用 → Setup 安装版；先试试 → 免安装版。
- Mac 看芯片选 arm64 或 x64，长期用选 dmg 安装版，先试试选 zip 免安装版。
- 四种包功能、模型、离线能力完全一致。

### Android

下载 `philippines-ai-talking-editor-{版本}-android.apk`，传到手机打开安装；首次需在系统设置允许浏览器/文件管理器「安装未知应用」。APK 为 debug 签名（可侧载、非商店签名，更新时覆盖安装即可）。移动版纯本地运行不上传；本地语音识别待接入，字幕用桌面版生成 SRT 导入，或在手机上手动加字幕；导出为实时渲染（时长约等于成片时长），格式 MP4 优先、WebM 兜底，界面会如实标注。

### iOS（未签名，普通 iPhone 装不上）

`philippines-ai-talking-editor-{版本}-ios-unsigned.zip` 是 CI 编译验证用的未签名包。**没有 Apple Developer 账号（$99/年）和签名，普通 iPhone 无法直接安装**；要上 TestFlight/上架需开发者账号签名后分发。请勿把未签名包当可安装包转发。

完整说明见 [下载安装说明.md](下载安装说明.md)、[mobile/README.md](mobile/README.md) 与 [本地部署说明.md](本地部署说明.md)。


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

本地识别（开发模式）：`py -m pip install -r sidecar/requirements.txt`（faster-whisper==1.2.1、av==12.3.0 已锁定）
（av 必须锁定 12.3.0，新版与 faster-whisper 1.2.1 不兼容）。

### 打包四种版本

- Windows：双击 `build-windows.bat` → `release/` 出 NSIS 安装版 + 免安装版
- macOS：`./build-macos.sh` → `release/` 出 DMG + ZIP（arm64 + x64）
- 无双系统：GitHub Actions 工作流 `.github/workflows/release.yml`
  在 windows/macos/ubuntu runner 上构建桌面四种产物 + Android APK + iOS
  未签名包，并自动发布到 GitHub Releases（Actions 页手动 Run workflow
  填版本号，或推 `v*` 标签；Release 已存在则覆盖资产更新）。移动端开发
  见 [mobile/README.md](mobile/README.md)（Node ≥24）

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
mobile/         Android/iOS 移动版（Capacitor + React，含原生工程与测试）
.github/workflows/release.yml  桌面+移动 CI 构建
本地部署说明.md  本地部署、隐私与构建细节
```

## ⚠ 已知限制 / 待接入（诚实标注）

- 浏览器版导出为 WebM 实时速度；桌面版 MP4 导出（v0.7.3 接通）与快速批量导出走打包的 FFmpeg，含已应用气口剪切/降噪/字幕标题烧录/BGM 混音，不含抠像/贴纸/B-roll/缩放/转场（这些用 WebM）
- AI 分割/人脸检测、批量导出等需在真实桌面环境实测（开发机为无屏 Linux）
- Cebuano / Ilocano / Hiligaynon：Whisper 无官方支持，实验性标注
- 呼吸声检测、AI 音效匹配、Filipino 界面：待接入，界面明确标注
- 未做代码签名/公证（正式分发需证书与 Apple 开发者账号）；Android 为 debug 签名、iOS 未签名装不上真机
- 移动端本地 ASR 待接入；移动端导出真机效果待实测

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
