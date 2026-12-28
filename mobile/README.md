# 菲律宾AI真人口播剪辑 · 移动版（Android / iOS）

Capacitor 9 + Vite + React + TypeScript，版本 0.7.3，appId `ph.aitalking.editor`
（与桌面版一致；桌面版不在移动商店上架，若将来要与另一款移动应用并存再改
`.mobile` 后缀），应用名「菲律宾AI真人口播剪辑」，界面三语：简体中文默认，可切 English / Filipino（Tagalog），顶部语言选择器切换、选择保存在本机（src/lib/i18n.ts）。

**纯本地运行、不上传云端**：导入、气口检测、字幕、标题、BGM、导出全部在
设备上完成。Android 只声明 Capacitor 默认的 `INTERNET` 权限（保留供将来
更新检查，当前版本不联网上传）；选视频走系统文件选择器，不需要存储权限。

## 功能（真实可用）

- **导入与预览**：系统文件选择器导入视频（WebView 内 `URL.createObjectURL`），
  播放/暂停、进度拖动、点画面播放/暂停；预览可自动跳过剪掉的气口段。
- **气口检测**：WebAudio 解码音频 → 单声道 16kHz → RMS/dB 静音检测
  （移植桌面版 `src/lib/silence.ts`、`qikou.ts`、`adaptive.ts` 纯逻辑）。
  温和/标准/强力预设、最小停顿/留白/底噪灵敏度滑杆、按字幕语速自适应推荐、
  同步剪除字幕间长空白；保留段清单可逐段开关、点时间预览。
  音频解码失败（如 HEVC 特殊编码）会明确报错，可改用「按字幕间隙检测」。
- **字幕**：SRT 导入/导出、手动新增/编辑/删除、预览按时间显示当前字幕、
  导出烧录进画面。
  **本地语音识别（ASR）移动端待接入**：不做云端识别（避免上传与密钥存储）；
  替代路径是在桌面版用本地识别生成 SRT 后导入，或手动加字幕。界面内明说。
- **标题库**：移植桌面版 328 条文案库 + 16 种花字样式（横幅/缎带/云光/
  火焰/圣经/光芒/简约描边，关键词高亮），搜索/分类/`{topic}` 主题词填充、
  按字幕文案本地生成候选；预览叠加与导出烧录用同一套 canvas 绘制。
- **BGM**：移植桌面版 14 首程序合成曲目（无版权素材），试听、音量调节、
  导出循环铺底（淡入 1 秒/淡出 2 秒）；也可上传自己的 MP3/WAV/M4A/AAC/OGG
  （只在本机解码，重启后需重新选择）。
- **导出成片**：`canvas.captureStream` + `MediaRecorder` 实时渲染保留段
  （跳过剪掉段）、烧录字幕+标题、混原声+BGM。格式按设备探测：优先
  MP4 (H.264+AAC)，否则 WebM，界面如实标注；都不支持时明确报错。
  **实时渲染，导出耗时 ≈ 成片时长**，请保持前台不要锁屏；画质上限
  短边 720 / 长边 1280。导出后可保存（原生：Documents 目录；Web：下载）
  或系统分享。
- **本地保存**：字幕/标题/剪切设置/BGM 选择存 localStorage；
  **不存视频本体**，重启应用后需重新导入视频（界面明说）。

## 已知限制

- ASR 待接入（见上）；无桌面版的背景移除、批量、多轨等功能。
- 导出依赖 WebView 的 `MediaRecorder`/`canvas.captureStream`：新 Android
  WebView 与 iOS 16+ 一般可用，但**真机未实测**；不支持时会明确报错。
- 长视频解码音频占内存，建议单条口播控制在约 15 分钟内（待真机验证）。
- iOS 未签名包**装不上真机**：没有 Apple 开发者账号/签名，CI 产出的
  未签名 IPA 只能作构建验证；要装到 iPhone 需开发者账号签名（或自签工具）。
- Android CI 产出的是 **debug 签名 APK**：可侧载安装测试，**不是商店签名**，
  不能上架 Google Play；上架需 release keystore 签名 AAB。

## 本地开发

要求：Node ≥ 24（Capacitor 9 要求）、npm。原生编译另需 Java 21 +
Android SDK（compileSdk 37 / minSdk 26）或 macOS + Xcode（iOS 部署目标 16.0）。

```bash
cd mobile
npm ci
npm test          # 逻辑单元测试（vitest）
npm run dev       # 浏览器里调试 Web 版
npm run build     # tsc + vite build → dist/
npx cap sync      # 把 dist 同步进 android/ 与 ios/
npm run icons     # 生成图标/启动图 PNG（见下）
```

## 图标为什么是构建期生成

GitHub 文本快照推送带不了二进制 PNG，所以仓库里**没有**图标 PNG：
`scripts/generate-icons.mjs` 用 sharp 从桌面版 `../../build/icon.svg`
（找不到时用 `assets/icon.svg` 副本）生成 Android mipmap 各密度
`ic_launcher*.png`、各方向 `splash.png`，以及 iOS `AppIcon.appiconset`
与 `Splash.imageset` 全部尺寸（按各自 `Contents.json` 解析）。
生成的 PNG 已在 `.gitignore` 忽略；没有 PNG 时目录/`Contents.json` 仍在
（脚本也会自动建目录），CI 在 gradle/xcodebuild **之前**跑一次即可：

```bash
cd mobile && npm run icons
```

同理 `android/gradle/wrapper/gradle-wrapper.jar` 是二进制、不入库，
CI 里先用系统 gradle 重新生成 wrapper（见下）。

## CI 构建（给 release.yml 的确切命令）

共同前置：Node 24；`working-directory: mobile`。

### Android debug APK（ubuntu runner，Java 21，Android SDK platform 37）

```bash
cd mobile
npm ci
npm test
npm run build
npx cap sync android
npm run icons
cd android
# gradle-wrapper.jar 不入库：用 runner 自带/预装的 gradle 重新生成 wrapper
# （版本与 gradle-wrapper.properties 一致：9.8.2）
gradle wrapper --gradle-version 9.8.2
./gradlew assembleDebug
# 产物：android/app/build/outputs/apk/debug/app-debug.apk
```

### iOS 未签名构建（macos runner，最新 Xcode）

```bash
cd mobile
npm ci
npm test
npm run build
npx cap sync ios
npm run icons
xcodebuild \
  -project ios/App/App.xcodeproj \
  -scheme App \
  -configuration Release \
  -sdk iphoneos \
  -destination 'generic/platform=iOS' \
  -derivedDataPath ios/build \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  build
# 产物：ios/build/Build/Products/Release-iphoneos/App.app
# 打包未签名 IPA（仅构建验证，装不上真机）：
mkdir -p Payload
cp -R ios/build/Build/Products/Release-iphoneos/App.app Payload/
zip -r philippines-ai-talking-editor-0.7.3-ios-unsigned.ipa Payload
```

说明：

- iOS 依赖走 Swift Package Manager（`ios/App/CapApp-SPM/Package.swift`，
  Capacitor 9 默认），**不需要** `pod install`；`cap sync` 会生成
  `CapApp-SPM/symlinks/` 指向 node_modules，所以必须先 `npm ci` 再 sync。
- `cap sync` 拷贝进原生工程的 `public/`、生成的 `capacitor.config.json`
  等已 gitignore，CI 每次重新生成，不要提交。
- Android release 签名、iOS 开发者签名均未配置（待决定事项），不要在 CI
  里写死任何密钥。

## 目录结构

```
mobile/
  package.json / capacitor.config.ts / vite.config.ts / tsconfig.json
  index.html
  assets/icon.svg          # 桌面图标 SVG 副本（图标生成兜底来源）
  scripts/generate-icons.mjs
  src/
    App.tsx                # 触屏界面（气口/字幕/标题/音乐/导出）
    styles.css
    lib/
      silence.ts qikou.ts adaptive.ts titles.ts   # 移植桌面版纯逻辑（注明来源）
      bgm.ts               # 合成曲目源自桌面 viral.ts + bgm.ts
      srt.ts types.ts      # 移植桌面版（srt 修了毫秒进位）
      cuts.ts              # 剪切清单/时间映射/降采样（移动端新增纯逻辑）
      exportFormat.ts      # 导出格式探测/画布尺寸（纯逻辑）
      exporter.ts          # canvas+MediaRecorder 实时渲染导出
      saveFile.ts          # Filesystem 保存 + Share 分享 / Web 下载
      storage.ts           # localStorage 项目状态
  tests/mobile.test.ts     # vitest 逻辑测试
  android/                 # Capacitor 生成（版本 0.7.3 / versionCode 701）
  ios/                     # Capacitor 生成（MARKETING_VERSION 0.7.3）
```


## v0.7.3

- 预览区可拖入视频导入（平板/浏览器），非视频文件明确报错（三语）；手机上仍点「导入视频」。
- 人声降噪（气口页）：轻/标准/强力 + 强度滑杆、原声/处理后 A/B、应用确认；手机用 WebAudio 实时链，桌面 MP4 的 FFmpeg 频谱降噪更强，界面已明说。动物叫等突发声只能减弱。
- 气口草稿/应用：检测先预览预计效果，点「应用气口剪辑」才生效，可撤销；未应用有提示。
- 导出说明：手机实时渲染（WebM/MP4 取决于设备），桌面 MP4 为 FFmpeg 快速导出。
