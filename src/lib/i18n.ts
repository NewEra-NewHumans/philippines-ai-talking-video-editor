/**
 * UI internationalization. Simplified Chinese (zh-CN) is the default;
 * English is fully switchable. Filipino/Tagalog is scaffolded in the
 * language picker as "coming soon" (no partial/faked translation).
 * Every key carries BOTH languages — tests/i18n.test.ts enforces parity
 * and that no zh string is accidentally left as plain English prose.
 */
export type UiLang = 'zh-CN' | 'en';
export const UI_LANG_KEY = 'ph-ui-lang';
export const APP_NAME_ZH = '菲律宾AI真人口播剪辑';
export const APP_NAME_EN = 'Philippines AI Talking Video Editor';

export const STRINGS = {
  appName: { zh: APP_NAME_ZH, en: APP_NAME_EN },
  appNameSub: { zh: APP_NAME_EN, en: APP_NAME_ZH },
  settings: { zh: '设置', en: 'Settings' },
  home: { zh: '首页', en: 'Home' },
  backHome: { zh: '← 首页', en: '← Home' },
  language: { zh: '界面语言', en: 'Interface language' },
  langZh: { zh: '简体中文', en: '简体中文 (Simplified Chinese)' },
  langEn: { zh: 'English（英文）', en: 'English' },
  langFilipinoSoon: { zh: 'Filipino / Tagalog（敬请期待）', en: 'Filipino / Tagalog (Coming soon)' },
  langNote: { zh: '简体中文为默认界面语言，可随时切换为 English，选择会保存在本机。Filipino / Tagalog 界面敬请期待。', en: 'Simplified Chinese is the default interface language; switch to English any time — your choice is saved on this device. Filipino / Tagalog UI is coming soon.' },
  asrBadgeLocal: { zh: 'ASR：本地 Whisper（{model}）· {lang}', en: 'ASR: Local Whisper ({model}) · {lang}' },
  asrBadgeCloud: { zh: 'ASR：云端 API · {lang}', en: 'ASR: Cloud API · {lang}' },
  heroTitle: { zh: '用菲律宾的方式，剪好真人口播视频 🇵🇭', en: 'Talking videos, edited the Filipino way 🇵🇭' },
  heroBody: { zh: '为 Tagalog、Taglish 与菲律宾英语创作者而做。导入原始口播视频，删除尴尬停顿的同时保留自然呼吸，添加醒目字幕、音效、转场与缩放，再导出到 TikTok、Reels 或 Shorts。非破坏性剪辑：原文件永不被修改。', en: 'Built for Tagalog, Taglish and Philippine English creators. Import a raw talking video, remove awkward silences while keeping natural breath, add bold subtitles, sounds, transitions and zoom — then export for TikTok, Reels or Shorts. Non-destructive: your original file is never modified.' },
  cardNew: { zh: '新建项目', en: 'New Project' },
  cardNewDesc: { zh: '开始一个空白的真人口播项目。', en: 'Start a blank talking-head project.' },
  cardImport: { zh: '导入视频', en: 'Import Video' },
  cardImportDesc: { zh: '导入原始口播视频（MP4 / MOV / WebM）。', en: 'Bring in a raw talking video (MP4/MOV/WebM).' },
  cardQuick: { zh: 'AI 快速剪辑', en: 'AI Quick Edit' },
  cardQuickDesc: { zh: '一键去气口、加字幕与缩放，新手友好。', en: 'One-click silence cut, subtitles and zoom for beginners.' },
  cardPro: { zh: '专业剪辑', en: 'Professional Edit' },
  cardProDesc: { zh: '多轨时间轴、关键帧与完整控制。', en: 'Multi-track timeline, keyframes and full control.' },
  cardBatch: { zh: '批量剪辑', en: 'Batch Editing' },
  cardBatchDesc: { zh: '一次导入多个视频，套用同一配方依次去气口、识别字幕并导出。', en: 'Import many videos and apply one recipe — silence cut, subtitles, export — to each in turn.' },
  cardProjects: { zh: '我的项目', en: 'My Projects' },
  cardProjectsDesc: { zh: '下方是你本地保存的项目。', en: 'Your locally saved projects below.' },
  cardSounds: { zh: '我的音效库', en: 'My Sound Library' },
  cardSoundsDesc: { zh: '上传并整理你自己的音效。', en: 'Upload and organize your own sound effects.' },
  cardTransitions: { zh: '我的转场库', en: 'My Transition Library' },
  cardTransitionsDesc: { zh: '淡入淡出、缩放、故障、电影感等。', en: 'Fade, Zoom, Glitch, Cinematic and more.' },
  cardMedia: { zh: '我的素材库', en: 'My Media Library' },
  cardMediaDesc: { zh: '用于画中画的图片与 B-roll 素材。', en: 'Images and B-roll for picture-in-picture.' },
  cardSettingsDesc: { zh: '语言、ASR 服务商与存储。', en: 'Language, ASR provider and storage.' },
  myProjectsRecent: { zh: '我的项目（最近）', en: 'My Projects (recent)' },
  noProjects: { zh: '还没有保存的项目。导入一个视频开始吧——自动保存会把进度留在这个浏览器里。', en: 'No saved projects yet. Import a video to start — autosave keeps your work in this browser.' },
  projectLoadedNotice: { zh: '已加载项目信息。请重新导入源视频以重新链接素材（文件不会被复制进存储）。', en: 'Project metadata loaded. Re-import the source video to relink media (files are not copied into storage).' },
  untitledProject: { zh: '未命名项目', en: 'Untitled Project' },
  importedProject: { zh: '导入的项目', en: 'Imported' },
  newSubtitle: { zh: '新字幕', en: 'New subtitle' },
  // settings / ASR provider
  asrProviderTitle: { zh: '语音识别（ASR）服务商', en: 'Speech recognition (ASR) provider' },
  asrProviderBody: { zh: '两个真实可用的服务商，可随时切换。本地模式音频不出电脑（桌面版 + Python）；云端模式会把提取的音频上传到你配置的 API。绝不造假：缺少 Python / 模型 / 密钥时会明确报错，绝不生成假字幕。', en: 'Two real providers — switch any time. Local keeps audio on your computer (desktop app + Python); cloud uploads extracted audio to the API you configure. Nothing is faked: missing Python/model/key shows an error, never a fake transcript.' },
  localWhisperPrivate: { zh: '🖥 本地 Whisper（隐私）', en: '🖥 Local Whisper (private)' },
  cloudApi: { zh: '☁ 云端 API', en: '☁ Cloud API' },
  spokenLanguage: { zh: '口播语言', en: 'Spoken language' },
  model: { zh: '模型', en: 'Model' },
  device: { zh: '设备', en: 'Device' },
  deviceAuto: { zh: '自动（有 GPU 则用 GPU）', en: 'Auto (GPU if available)' },
  deviceCpu: { zh: 'CPU', en: 'CPU' },
  deviceCuda: { zh: 'CUDA GPU', en: 'CUDA GPU' },
  vadFilter: { zh: 'VAD 过滤（跳过长静音）', en: 'VAD filter (skip long silences)' },
  checkLocalAsr: { zh: '检查本地 ASR 环境', en: 'Check local ASR setup' },
  modelSizesNote: { zh: '模型大小（首次使用时下载一次）：tiny 约 75MB · base 约 145MB · small 约 490MB · medium 约 1.5GB · large-v3 约 3GB。模型越大，Tagalog / Taglish 效果越好，CPU 上也越慢。large-v3 实际需要 NVIDIA 显卡（6GB 以上显存）。', en: 'Model sizes (downloaded once on first use): tiny ~75MB · base ~145MB · small ~490MB · medium ~1.5GB · large-v3 ~3GB. Bigger = better Tagalog/Taglish, slower on CPU. large-v3 realistically wants an NVIDIA GPU (6GB+ VRAM).' },
  browserLocalNote: { zh: '你当前使用的是浏览器版：本地 Whisper 需要桌面版（Electron）应用。', en: 'You are in the browser build: local Whisper needs the desktop (Electron) app.' },
  windowsSetupNote: { zh: 'Windows 安装：从 python.org 安装 Python 3.10+（勾选 “Add python.exe to PATH”），然后在 PowerShell 运行', en: 'Windows setup: install Python 3.10+ from python.org (tick “Add python.exe to PATH”), then in PowerShell run' },
  fullGuideReadme: { zh: '完整指南见 README。', en: 'Full guide in README.' },
  providerEndpoint: { zh: '服务商接口地址', en: 'Provider endpoint' },
  apiKey: { zh: 'API 密钥', en: 'API key' },
  cloudPrivacy: { zh: '⚠ 隐私：提取的音频会上传到该接口。API 密钥只保存在这个浏览器的 localStorage 中——能接触这个浏览器资料的人就能读到它，请使用权限受限的密钥。', en: "⚠ Privacy: extracted audio is uploaded to this endpoint. The API key is stored only in this browser's localStorage — anyone with access to this browser profile could read it. Use a scoped/limited key." },
  storage: { zh: '存储', en: 'Storage' },
  storageBody: { zh: '项目以 JSON 自动保存在 localStorage 中。原始素材只是被引用，永不修改或上传。', en: 'Projects autosave as JSON in localStorage. Original media files are referenced, never modified or uploaded.' },
  clearLocalData: { zh: '清除本地项目数据', en: 'Clear local project data' },
  localDataCleared: { zh: '本地项目数据已清除。', en: 'Local project data cleared.' },
  // editor topbar
  quickEdit: { zh: 'AI 快速剪辑', en: 'AI Quick Edit' },
  proEdit: { zh: '专业剪辑', en: 'Professional Edit' },
  switchToPro: { zh: '切换到专业剪辑', en: 'Switch to Professional Edit' },
  switchToQuick: { zh: '切换到快速剪辑', en: 'Switch to Quick Edit' },
  undo: { zh: '↩ 撤销', en: '↩ Undo' },
  redo: { zh: '↪ 重做', en: '↪ Redo' },
  undoPlain: { zh: '撤销', en: 'Undo' },
  saveProject: { zh: '保存项目', en: 'Save Project' },
  exportBtn: { zh: '导出', en: 'Export' },
  projectSaved: { zh: '项目已保存在本地（自动保存也已开启）。', en: 'Project saved locally (autosave is also on).' },
  waveformFailed: { zh: '无法解码该文件的音频波形。', en: 'Audio waveform could not be decoded for this file.' },
  // tabs
  tabMedia: { zh: '素材', en: 'Media' },
  tabSounds: { zh: '音效', en: 'Sounds' },
  tabTransitions: { zh: '转场', en: 'Transitions' },
  tabSubtitles: { zh: '字幕', en: 'Subtitles' },
  tabAsr: { zh: 'ASR 识别', en: 'ASR' },
  tabQuick: { zh: '快速剪辑', en: 'Quick' },
  tabSilence: { zh: '去气口', en: 'Silence' },
  tabKeyframes: { zh: '关键帧', en: 'Keyframes' },
  tabClip: { zh: '片段', en: 'Clip' },
  tabExport: { zh: '导出', en: 'Export' },
  // media panel
  mediaLibrary: { zh: '素材库', en: 'Media Library' },
  importTalkingVideo: { zh: '导入口播视频', en: 'Import talking video' },
  imagesBroll: { zh: '图片 / B-roll（画中画）', en: 'Images / B-roll (picture-in-picture)' },
  heuristicNote: { zh: '下方分类是按文件名推测的（不是 AI 分类）——可自由修改。', en: 'Categories below are heuristic (filename-based), not AI classification — edit freely.' },
  removePip: { zh: '移除画中画', en: 'Remove PiP' },
  showPip: { zh: '显示为画中画', en: 'Show as PiP' },
  delete: { zh: '删除', en: 'Delete' },
  remove: { zh: '移除', en: 'Remove' },
  // sounds
  soundLibrary: { zh: '我的音效库', en: 'My Sound Library' },
  soundHeuristicNote: { zh: '分类是按文件名推测的（尚不是 AI 分析）——随时可改。“使用”会把音效放到播放头位置。', en: 'Category is a filename heuristic (not AI analysis yet) — change it any time. “Use” places the sound at the playhead.' },
  useAtPlayhead: { zh: '在播放头使用', en: 'Use at playhead' },
  placedSounds: { zh: '已放置的音效', en: 'Placed sounds' },
  atTime: { zh: '位于 {time}', en: 'at {time}' },
  volume: { zh: '音量', en: 'Volume' },
  fadeIn: { zh: '淡入（秒）', en: 'Fade in (s)' },
  fadeOut: { zh: '淡出（秒）', en: 'Fade out (s)' },
  soundPlaced: { zh: '“{name}”已放到音效轨 {time} 处。', en: '"{name}" placed at {time} on the sound track.' },
  // transitions
  transitionLibrary: { zh: '转场库', en: 'Transition Library' },
  transitionNote: { zh: '先在时间轴选中一个片段，再指定转场。预览会在片段开头播放。自定义转场上传将在后续阶段提供。', en: 'Select a clip on the timeline, then assign a transition. Preview plays at the clip start. Custom transition uploads arrive in a later phase.' },
  clipTransition: { zh: '片段转场：', en: 'Clip transition:' },
  durationSec: { zh: '时长（秒）', en: 'Duration (s)' },
  noClipSelected: { zh: '未选中片段。', en: 'No clip selected.' },
  // subtitles panel
  subtitles: { zh: '字幕', en: 'Subtitles' },
  addCue: { zh: '+ 在播放头添加字幕', en: '+ Add cue at playhead' },
  exportSrt: { zh: '导出 SRT', en: 'Export SRT' },
  importSrt: { zh: '导入 SRT', en: 'Import SRT' },
  fontSize: { zh: '字号', en: 'Font size' },
  color: { zh: '颜色', en: 'Color' },
  bottomPct: { zh: '距底部 %', en: 'Bottom %' },
  highlightWord: { zh: '高亮词', en: 'Highlight word' },
  highlightPlaceholder: { zh: '例如 FREE', en: 'e.g. FREE' },
  tplBoldYellow: { zh: '粗体黄色', en: 'Bold Yellow' },
  tplCleanWhite: { zh: '简洁白色', en: 'Clean White' },
  tplNeonPink: { zh: '霓虹粉色', en: 'Neon Pink' },
  reviewOnly: { zh: '只看待复核（{n}）', en: 'Needs review only ({n})' },
  offsetSec: { zh: '偏移（秒）', en: 'Offset (s)' },
  shiftAllCues: { zh: '整体平移字幕', en: 'Shift all cues' },
  cueTimesNote: { zh: '字幕时间为源视频时间。点击 ▶ 跳转；ASR 字幕在预览中会逐词卡拉 OK 高亮。', en: 'Cue times are source times. Click ▶ to jump; ASR cues highlight the current word karaoke-style in preview.' },
  needsReview: { zh: '⚠ 待复核', en: '⚠ needs review' },
  wordsCount: { zh: '{n} 个词', en: '{n} words' },
  mergeDown: { zh: '与下一条合并 ↓', en: 'Merge ↓' },
  split: { zh: '拆分', en: 'Split' },
  cueInCut: { zh: '这条字幕位于时间轴已剪掉的部分。', en: 'This cue is inside a cut-out part of the timeline.' },
  // ASR panel
  asrTitle: { zh: '菲律宾语音识别', en: 'Philippine Speech Recognition' },
  localWhisperBadge: { zh: '🖥 本地 Whisper · {model} · {device}', en: '🖥 Local Whisper · {model} · {device}' },
  cloudBadge: { zh: '☁ 云端 · {model}', en: '☁ Cloud · {model}' },
  changeInSettings: { zh: '在设置中修改', en: 'Change in Settings' },
  desktopRequired: { zh: '需要桌面版', en: 'Desktop app required' },
  desktopRequiredBody: { zh: '本地 Whisper 通过桌面版（Electron）里的 Python 运行。在这个浏览器标签页中，请在设置里切换到云端服务商。', en: 'Local Whisper runs through Python in the Electron app. In this browser tab, switch to the cloud provider in Settings.' },
  transcribing: { zh: '识别中…', en: 'Transcribing…' },
  transcribeBtn: { zh: '🎙 识别 + 自动字幕', en: '🎙 Transcribe + auto-subtitles' },
  cancel: { zh: '取消', en: 'Cancel' },
  experimentalDictation: { zh: '实验性听写', en: 'Experimental dictation' },
  importVideoFirst: { zh: '请先导入一个视频。', en: 'Import a video first.' },
  importThenTranscribe: { zh: '请先导入视频，再运行识别。', en: 'Import a video first, then run transcription.' },
  elapsed: { zh: '· {pct}% · 已用 {sec} 秒', en: '· {pct}% · {sec}s elapsed' },
  asrError: { zh: 'ASR 错误', en: 'ASR error' },
  transcript: { zh: '识别文本', en: 'Transcript' },
  detectedLanguage: { zh: '语言：{lang}', en: 'language: {lang}' },
  unknown: { zh: '未知', en: 'unknown' },
  segmentsWords: { zh: '{seg} 个片段 · {words} 个词', en: '{seg} segments · {words} words' },
  cuesNeedReview: { zh: '{n} 条字幕待复核', en: '{n} cues need review' },
  reviewLowConf: { zh: '复核低置信字幕', en: 'Review low-confidence cues' },
  downloadTranscriptJson: { zh: '下载识别 JSON', en: 'Download transcript JSON' },
  suggestionsTitle: { zh: '剪辑建议（先复核，绝不自动应用）', en: 'Editing suggestions (review-first, never auto-applied)' },
  suggestionsNote: { zh: '口头禅 / 重复 / 长停顿的启发式检测。Taglish 口头禅往往有实际含义——剪之前先试听。', en: 'Filler / repeat / long-pause heuristics. Taglish fillers are often meaningful — audition before cutting.' },
  audition: { zh: '▶ 试听', en: '▶ Audition' },
  applyCut: { zh: '应用剪切', en: 'Apply cut' },
  dismiss: { zh: '忽略', en: 'Dismiss' },
  sugFiller: { zh: '口头禅', en: 'filler' },
  sugRepeat: { zh: '重复', en: 'repeat' },
  sugLongPause: { zh: '长停顿', en: 'long-pause' },
  sugReasonFiller: { zh: '可能是口头禅“{text}”——在 Taglish 中常有含义，请先复核。', en: 'Possible filler word “{text}” — often meaningful in Taglish, review first.' },
  sugReasonRepeat: { zh: '相同词语紧接着重复——很可能是重说。建议剪掉第一遍。', en: 'Same words repeated immediately — likely a restart. Suggests cutting the first take.' },
  sugReasonPause: { zh: '句子之间的长停顿。保留一点呼吸——考虑缩短，而不是完全删除。', en: 'Long pause between sentences. Keep some breath — consider trimming, not removing entirely.' },
  cutApplied: { zh: '已应用剪切（{kind}：{text}）——非破坏性，可撤销。', en: 'Cut applied ({kind}: {text}) — non-destructive, undo available.' },
  transcriptReady: { zh: '识别完成：{seg} 个片段，{words} 个词，检测语言“{lang}”{prob}，{cues} 条字幕，{low} 条待复核。建议需先复核——没有自动剪切任何内容。', en: 'Transcript ready: {seg} segment(s), {words} word(s), detected language "{lang}"{prob}, {cues} subtitle cue(s), {low} need review. Suggestions are review-first — nothing was auto-cut.' },
  checkingPython: { zh: '正在检查 Python + faster-whisper…', en: 'Checking Python + faster-whisper…' },
  localReady: { zh: '✅ 已就绪：Python {python}，faster-whisper {fw}，CUDA 设备：{cuda}。', en: '✅ Ready: Python {python}, faster-whisper {fw}, CUDA devices: {cuda}.' },
  localNotReady: { zh: '⚠ 本地 ASR 尚未就绪。', en: '⚠ Local ASR is not ready.' },
  localNeedsDesktop: { zh: '本地 Whisper 需要桌面版（Electron）应用——浏览器标签页无法运行 Python。请在此使用云端服务商，或打开桌面版。', en: 'Local Whisper needs the desktop (Electron) app — a browser tab cannot run Python. Use the cloud provider here, or open the desktop app.' },
  localCheckNeedsDesktop: { zh: '本地 Whisper 需要桌面版（Electron）应用——无法在浏览器标签页中运行。', en: 'Local Whisper needs the desktop (Electron) app — it cannot run in a browser tab.' },
  extractingAudio: { zh: '正在提取音频…', en: 'Extracting audio…' },
  startingLocalWhisper: { zh: '正在启动本地 Whisper（{model}）…', en: 'Starting local Whisper ({model})…' },
  localTranscribeFailed: { zh: '本地识别失败。', en: 'Local transcription failed.' },
  stageDone: { zh: '完成', en: 'Done' },
  stageCancelled: { zh: '已取消', en: 'Cancelled' },
  stageFailed: { zh: '失败', en: 'Failed' },
  dictationUnavailable: { zh: '此浏览器不支持 Web Speech API。请改用本地 Whisper（桌面版）或云端服务商。', en: 'Web Speech API is not available in this browser. Use Local Whisper (desktop app) or the cloud provider instead.' },
  dictationFailed: { zh: '听写失败（实验性浏览器功能）。', en: 'Dictation failed (experimental browser feature).' },
  listening: { zh: '正在聆听…（实验性浏览器听写，不是正式 ASR 模型）', en: 'Listening… (experimental browser dictation, not the production ASR model)' },
  // stage / error localization for lib + sidecar messages
  stageUploading: { zh: '正在上传音频到云端 ASR…', en: 'Uploading audio to cloud ASR…' },
  stageServer: { zh: '服务器识别中…', en: 'Transcribing on server…' },
  stageParsing: { zh: '正在解析识别结果…', en: 'Parsing transcript…' },
  stageLoadingModel: { zh: '正在加载模型…', en: 'Loading model…' },
  stageDecoding: { zh: '正在解码音频…', en: 'Decoding audio…' },
  errorPrefix: { zh: '出错：{msg}', en: '{msg}' },
  // stage / preview
  importToBegin: { zh: '导入一个口播视频开始吧。', en: 'Import a talking video to begin.' },
  shareProject: { zh: '快速剪辑与专业剪辑共用同一个项目。', en: 'Quick Edit and Professional Edit share this same project.' },
  pauseBtn: { zh: '⏸ 暂停', en: '⏸ Pause' },
  playBtn: { zh: '▶ 播放', en: '▶ Play' },
  fullscreen: { zh: '⛶ 全屏', en: '⛶ Fullscreen' },
  // quick panel
  quickBody: { zh: '新手向：选一种风格，运行智能去气口，设置字幕样式，然后导出。所有内容都可在专业剪辑中继续编辑。', en: 'For beginners: pick a style, run the smart silence cut, style subtitles, export. Everything stays editable in Professional Edit.' },
  quickStep1: { zh: '1 · 去气口强度', en: '1 · Silence strength' },
  analyzeSilences: { zh: '分析气口', en: 'Analyze silences' },
  applyCuts: { zh: '应用剪切', en: 'Apply cuts' },
  gapsFound: { zh: '发现 {n} 处停顿 · 约节省 {sec} 秒', en: '{n} gaps found · saves ≈ {sec}s' },
  quickStep2: { zh: '2 · 字幕模板', en: '2 · Subtitle template' },
  quickAsrNote: { zh: '自动字幕：打开 ASR 标签页（桌面版用本地 Whisper，或使用云端 API）——支持 Tagalog / Taglish / 菲律宾英语。', en: 'Auto-subtitles: open the ASR tab (local Whisper in the desktop app, or cloud API) — Tagalog / Taglish / Philippine English.' },
  openAsrTab: { zh: '打开 ASR 标签页', en: 'Open ASR tab' },
  quickStep3: { zh: '3 · 强调缩放（启发式）', en: '3 · Emphasis zoom (heuristic)' },
  recommendZoom: { zh: '在响亮处推荐缩放', en: 'Recommend zoom at loud moments' },
  importForAudio: { zh: '请先导入视频，以便分析音频。', en: 'Import a video first so audio can be analyzed.' },
  zoomAdded: { zh: '已在响亮处添加 {n} 个强调缩放（音量启发式，完全可编辑）。', en: 'Added {n} emphasis zoom(s) at loud moments (volume heuristic, fully editable).' },
  quickStep4: { zh: '4 · 导出', en: '4 · Export' },
  goExport: { zh: '前往导出 →', en: 'Go to export →' },
  // silence panel
  silenceTitle: { zh: '智能去气口与呼吸声处理', en: 'Smart Silence & Breath Removal' },
  silenceBody: { zh: '对你的音频做真实的 RMS / 分贝分析。留白边距会保护呼吸与句尾——菲律宾式停顿不会被全部删掉。', en: 'Real RMS/dB analysis of your audio. Padding protects breaths and sentence endings — Filipino pauses are not all deleted.' },
  thresholdLabel: { zh: '静音阈值（{db} dB）', en: 'Silence threshold ({db} dB)' },
  minSilenceLabel: { zh: '最短静音（{sec} 秒）', en: 'Minimum silence ({sec}s)' },
  prePaddingLabel: { zh: '前留白边距（{sec} 秒）', en: 'Pre-roll padding ({sec}s)' },
  postPaddingLabel: { zh: '后留白边距（{sec} 秒）', en: 'Post-roll padding ({sec}s)' },
  oneClickAnalyze: { zh: '一键分析', en: 'One-click analyze' },
  skipRemoved: { zh: '预览时跳过已剪掉的部分', en: 'Preview skipping removed parts' },
  protectEndings: { zh: '句尾保护（需要识别文本）', en: 'Sentence-ending protection (needs transcript)' },
  protectNote: { zh: '请先在 ASR 标签页运行识别——保护功能会让每句结尾后 0.35 秒不被剪掉。', en: 'Run transcription in the ASR tab first — protection keeps 0.35s after each sentence end out of the cut.' },
  silenceStats: { zh: '{n} 段静音 · 约节省', en: '{n} silence segment(s) · time saved ≈' },
  auditionPlain: { zh: '▶ 试听', en: '▶ audition' },
  silenceFooter: { zh: '口头禅 / 重复 / 长停顿建议在识别后出现在 ASR 标签页（先复核）。呼吸声检测仍需要呼吸模型——待接入，绝不造假。', en: 'Filler / repeat / long-pause suggestions live in the ASR tab after transcription (review-first). Breath-sound detection still needs a breath model — pending, not faked.' },
  analyzingAudio: { zh: '正在分析音频（RMS / 分贝窗口）…', en: 'Analyzing audio (RMS / dB windows)…' },
  foundSilences: { zh: '发现 {n} 段静音。请在下方复核，然后应用剪切。', en: 'Found {n} silence segment(s). Review below, then Apply Cuts.' },
  analysisFailed: { zh: '该文件格式的音频分析失败。', en: 'Audio analysis failed for this file format.' },
  cutsApplied: { zh: '已把去气口剪切应用到时间轴（非破坏性，可撤销）。', en: 'Silence cuts applied to the timeline (non-destructive, undo available).' },
  presetGentle: { zh: '温和模式', en: 'Gentle Mode' },
  presetGentleDesc: { zh: '保留自然呼吸与说话节奏；只剪较长的停顿。', en: 'Keeps natural breath and speaking rhythm; only long gaps are cut.' },
  presetStandard: { zh: '标准模式', en: 'Standard Mode' },
  presetStandardDesc: { zh: '删除明显的空白与长停顿。', en: 'Removes clear blank gaps and long pauses.' },
  presetAggressive: { zh: '激进模式', en: 'Aggressive Mode' },
  presetAggressiveDesc: { zh: '大幅压缩停顿，同时用留白边距保护句尾。', en: 'Compresses pauses hard while protecting sentence endings with padding.' },
  presetCustom: { zh: '自定义参数', en: 'Custom parameters' },
  presetNone: { zh: '不去气口', en: 'No silence removal' },
  // keyframes
  keyframesTitle: { zh: '缩放关键帧', en: 'Zoom Keyframes' },
  zoomNormal: { zh: '正常 100%', en: 'Normal 100%' },
  zoomSlight: { zh: '轻微 110%', en: 'Slight 110%' },
  zoomMedium: { zh: '中等 115%', en: 'Medium 115%' },
  zoomStrong: { zh: '强力 120%', en: 'Strong 120%' },
  keyframesNote: { zh: '预设会在播放头处添加关键帧。播放时缩放 / X / Y 以平滑步进缓动插值。', en: 'Presets add a keyframe at the playhead. Playback interpolates scale/X/Y with smoothstep easing.' },
  scaleAtPlayhead: { zh: '播放头处缩放（{pct}%）', en: 'Scale at playhead ({pct}%)' },
  xOffset: { zh: 'X 偏移', en: 'X offset' },
  yOffset: { zh: 'Y 偏移', en: 'Y offset' },
  faceTrackingNote: { zh: '人脸跟踪 / 自动重构图在左侧「抠像背景」页（MediaPipe，首次需联网下载模型）。', en: 'Face tracking / auto-reframe lives in the Background tab (MediaPipe; first use downloads the model).' },
  // clip panel
  clipProperties: { zh: '片段属性', en: 'Clip Properties' },
  sourceRange: { zh: '源 {from} → {to} · {sec} 秒', en: 'Source {from} → {to} · {sec}s' },
  trimIn: { zh: '入点裁剪（秒）', en: 'Trim in (s)' },
  trimOut: { zh: '出点裁剪（秒）', en: 'Trim out (s)' },
  transition: { zh: '转场', en: 'Transition' },
  moveLeft: { zh: '← 前移', en: '← Move' },
  moveRight: { zh: '后移 →', en: 'Move →' },
  deleteClip: { zh: '删除片段', en: 'Delete clip' },
  clipHint: { zh: '点击时间轴上的片段，编辑裁剪、顺序与转场。', en: 'Click a clip on the timeline to edit trim, order and transition.' },
  projectFile: { zh: '项目文件', en: 'Project file' },
  exportProjectJson: { zh: '导出项目 JSON', en: 'Export project JSON' },
  importJson: { zh: '导入 JSON', en: 'Import JSON' },
  // export panel
  exportTitle: { zh: '导出', en: 'Export' },
  exportBody: { zh: '浏览器导出会实时渲染保留的片段，跳过剪掉的部分，并烧录字幕与缩放——可下载 WebM（{aspect}）。', en: 'Browser export renders the kept clips in real time, skipping cuts, burning subtitles and zoom — downloadable WebM ({aspect}).' },
  exportWebm: { zh: '导出 WebM', en: 'Export WebM' },
  downloadWebm: { zh: '⬇ 下载 WebM', en: '⬇ Download WebM' },
  desktopMp4Title: { zh: '桌面版 MP4（FFmpeg）——待接入 Electron', en: 'Desktop MP4 (FFmpeg) — pending Electron integration' },
  desktopMp4Body: { zh: '命令生成器已就绪；Electron 外壳将调用内置 FFmpeg 导出 1080p / 4K MP4（TikTok / Reels / Shorts 预设）。浏览器版不声称已实现此功能。', en: 'The command builder is ready; the Electron shell will spawn a bundled FFmpeg for 1080p/4K MP4 (TikTok / Reels / Shorts presets). Not claimed as working in the browser build.' },
  copyFfmpeg: { zh: '复制 FFmpeg 命令', en: 'Copy FFmpeg command' },
  audioCaptureUnavailable: { zh: '无法捕获音频——将只导出视频。', en: 'Audio capture unavailable — exporting video only.' },
  // timeline
  timeline: { zh: '时间轴', en: 'Timeline' },
  clipsCount: { zh: '{n} 个片段', en: '{n} clip(s)' },
  splitAtPlayhead: { zh: '✂ 在播放头分割', en: '✂ Split at playhead' },
  deleteSelected: { zh: '删除所选', en: 'Delete selected' },
  zoomLabel: { zh: '缩放', en: 'Zoom' },
  timelineHint: { zh: '点击轨道定位 · 点击片段选中 · 非破坏性 EDL', en: 'Click track to seek · click clip to select · non-destructive EDL' },
  splitHint: { zh: '把播放头移到片段内部再分割。', en: 'Move the playhead inside a clip to split.' },
  // language modes (spoken)
  lmAuto: { zh: '自动检测', en: 'Auto-detect' },
  lmAutoNote: { zh: '由模型检测语言。整条视频是同一种语言时效果最好。', en: 'Model detects the language. Best when the whole video is one language.' },
  lmTagalogNote: { zh: '强制 Tagalog（tl）。适合以 Tagalog 为主的口播。', en: 'Forces Tagalog (tl). Good for mostly-Tagalog speech.' },
  lmPhEnglish: { zh: '菲律宾英语', en: 'Philippine English' },
  lmPhEnglishNote: { zh: '强制英语，并用菲律宾英语提示词引导拼写与表达。', en: 'Forces English with a Philippine-English prompt to bias spelling and phrasing.' },
  lmTaglishNote: { zh: '尽力而为的英菲混说（Taglish）识别：不强制语言 + 双语提示词。EN / TL 快速切换仍会出错——请复核低置信字幕。', en: 'Best-effort code-switching: no forced language + bilingual prompt. Rapid EN/TL switching will still produce errors — review low-confidence cues.' },
  lmCebuano: { zh: 'Cebuano / Bisaya（实验性）', en: 'Cebuano / Bisaya (experimental)' },
  lmCebuanoNote: { zh: '实验性：Whisper 官方不支持 Cebuano；仅自动检测 + 提示词。预计频繁出错。', en: 'Experimental: Whisper has no official Cebuano support; auto-detect + prompt only. Expect frequent errors.' },
  lmIlocano: { zh: 'Ilocano（实验性）', en: 'Ilocano (experimental)' },
  lmIlocanoNote: { zh: '实验性：Whisper 官方不支持 Ilocano；仅自动检测 + 提示词。预计频繁出错。', en: 'Experimental: Whisper has no official Ilocano support; auto-detect + prompt only. Expect frequent errors.' },
  lmHiligaynon: { zh: 'Hiligaynon（实验性）', en: 'Hiligaynon (experimental)' },
  lmHiligaynonNote: { zh: '实验性：Whisper 官方不支持 Hiligaynon；仅自动检测 + 提示词。预计频繁出错。', en: 'Experimental: Whisper has no official Hiligaynon support; auto-detect + prompt only. Expect frequent errors.' },
  // transitions + sound categories (values stay English internally)
  trNone: { zh: '无', en: 'None' }, trFade: { zh: '淡入淡出', en: 'Fade' }, trFlash: { zh: '闪白', en: 'Flash' },
  trZoom: { zh: '缩放', en: 'Zoom' }, trPush: { zh: '推移', en: 'Push' }, trBlur: { zh: '模糊', en: 'Blur' },
  trSpin: { zh: '旋转', en: 'Spin' }, trGlitch: { zh: '故障', en: 'Glitch' }, trWipe: { zh: '擦除', en: 'Wipe' },
  trSlide: { zh: '滑动', en: 'Slide' }, trCinematic: { zh: '电影感', en: 'Cinematic' },
  catFunny: { zh: '搞笑', en: 'Funny' }, catComedy: { zh: '喜剧', en: 'Comedy' }, catSurprise: { zh: '惊讶', en: 'Surprise' },
  catPop: { zh: '泡泡声', en: 'Pop' }, catWhoosh: { zh: '呼啸声', en: 'Whoosh' }, catTransition: { zh: '转场', en: 'Transition' },
  catDramatic: { zh: '戏剧化', en: 'Dramatic' }, catApplause: { zh: '掌声', en: 'Applause' }, catEmotional: { zh: '情感', en: 'Emotional' },
  catCinematic: { zh: '电影感', en: 'Cinematic' }, catBgm: { zh: '背景音乐', en: 'Background Music' },
  catNotification: { zh: '通知', en: 'Notification' }, catImpact: { zh: '冲击', en: 'Impact' }, catClick: { zh: '点击', en: 'Click' },
  catUncategorized: { zh: '未分类', en: 'Uncategorized' },
  // ---- batch editing ----
  batchTitle: { zh: '批量剪辑', en: 'Batch Editing' },
  batchSubtitle: { zh: '多个视频套用同一配方，依次处理', en: 'Apply one recipe to many videos, processed one by one' },
  batchHonestNote: { zh: '诚实说明：浏览器版 WebM 导出是实时渲染（导出一条约等于播放一遍保留片段的时长），队列按顺序逐条处理、不是并行。快速 FFmpeg 批量导出待桌面版（Electron）接入。处理期间请保持此页面打开。', en: 'Honest limits: browser WebM export renders in real time (each video takes about as long as playing its kept segments), and the queue runs sequentially, not in parallel. Fast FFmpeg batch export is pending the desktop (Electron) app. Keep this page open while processing.' },
  batchDropHint: { zh: '把多个视频拖到这里，或点击选择文件（MP4 / MOV / WebM，可多选）', en: 'Drag multiple videos here, or click to choose files (MP4 / MOV / WebM, multi-select)' },
  batchAddFiles: { zh: '添加视频', en: 'Add videos' },
  batchQueue: { zh: '处理队列（{n} 条）', en: 'Queue ({n} item(s))' },
  batchEmpty: { zh: '队列还是空的。先添加视频，再设置右侧配方，最后开始处理。', en: 'The queue is empty. Add videos, set the recipe, then start processing.' },
  batchRecipe: { zh: '剪辑配方', en: 'Editing recipe' },
  batchSilenceMode: { zh: '去气口模式', en: 'Silence mode' },
  batchAspect: { zh: '画面比例', en: 'Aspect ratio' },
  batchSubtitlesOn: { zh: '烧录字幕', en: 'Burn subtitles' },
  batchSubTemplate: { zh: '字幕模板', en: 'Subtitle template' },
  batchAsrOn: { zh: '语音识别生成字幕（ASR）', en: 'Speech recognition for subtitles (ASR)' },
  batchAsrProvider: { zh: 'ASR 服务商', en: 'ASR provider' },
  batchAsrModel: { zh: 'ASR 模型', en: 'ASR model' },
  batchAsrLocalBrowserNote: { zh: '本地 Whisper 在浏览器中无法运行，处理到识别步骤时会明确报错（不会生成假字幕）。请改用云端 API，或在桌面版中批量处理。', en: 'Local Whisper cannot run in the browser; items will fail honestly at the recognition step (no fake subtitles). Use the cloud API, or run the batch in the desktop app.' },
  batchSubNoAsrNote: { zh: '已开启烧录字幕但未开启 ASR：没有现成字幕的视频将导出无字幕版本。', en: 'Subtitle burn-in is on but ASR is off: videos without existing cues will export without subtitles.' },
  batchZoom: { zh: '画面缩放', en: 'Zoom' },
  batchResolution: { zh: '导出分辨率', en: 'Export resolution' },
  batchFormat: { zh: '导出格式', en: 'Export format' },
  batchFormatWebmOnly: { zh: 'WebM（浏览器实时导出；MP4 待桌面版 FFmpeg）', en: 'WebM (browser real-time export; MP4 pending desktop FFmpeg)' },
  batchNaming: { zh: '输出命名（{name} 为原文件名）', en: 'Output naming ({name} = original file name)' },
  batchPresetName: { zh: '预设名称', en: 'Preset name' },
  batchPresetPlaceholder: { zh: '例如：竖屏口播标准版', en: 'e.g. Vertical talking-head standard' },
  batchSavePreset: { zh: '保存预设', en: 'Save preset' },
  batchLoadPreset: { zh: '载入预设', en: 'Load preset' },
  batchDeletePreset: { zh: '删除预设', en: 'Delete preset' },
  batchNoPresets: { zh: '（暂无已保存预设）', en: '(no saved presets yet)' },
  batchPresetSaved: { zh: '预设“{name}”已保存到本机。', en: 'Preset "{name}" saved on this device.' },
  batchPresetLoaded: { zh: '已载入预设“{name}”。', en: 'Preset "{name}" loaded.' },
  batchPresetDeleted: { zh: '预设“{name}”已删除。', en: 'Preset "{name}" deleted.' },
  batchPresetNameRequired: { zh: '请先填写预设名称。', en: 'Enter a preset name first.' },
  batchApplyAll: { zh: '应用配方到全部', en: 'Apply recipe to all' },
  batchApplySelected: { zh: '应用配方到已选', en: 'Apply recipe to selected' },
  batchApplied: { zh: '配方已应用到 {n} 条视频（开始处理时生效）。', en: 'Recipe applied to {n} video(s) (takes effect when processing starts).' },
  batchSelectAll: { zh: '全选', en: 'Select all' },
  batchSelectNone: { zh: '取消全选', en: 'Select none' },
  batchSelectedCount: { zh: '已选 {n} / {total}', en: '{n} / {total} selected' },
  batchStartAll: { zh: '▶ 开始处理全部', en: '▶ Process all' },
  batchStartSelected: { zh: '▶ 开始处理已选', en: '▶ Process selected' },
  batchPauseQueue: { zh: '⏸ 暂停队列', en: '⏸ Pause queue' },
  batchResumeQueue: { zh: '▶ 继续队列', en: '▶ Resume queue' },
  batchRetryFailed: { zh: '重试失败项', en: 'Retry failed' },
  batchClearDone: { zh: '清除已完成', en: 'Clear completed' },
  batchOverall: { zh: '总体进度 {pct}% · 完成 {done} · 失败 {failed} · 共 {total}', en: 'Overall {pct}% · {done} done · {failed} failed · {total} total' },
  batchStatusWaiting: { zh: '等待', en: 'Waiting' },
  batchStatusAnalyzing: { zh: '分析中', en: 'Analyzing' },
  batchStatusRecognizing: { zh: '识别中', en: 'Recognizing' },
  batchStatusExporting: { zh: '导出中', en: 'Exporting' },
  batchStatusDone: { zh: '完成', en: 'Done' },
  batchStatusFailed: { zh: '失败', en: 'Failed' },
  batchStatusCancelled: { zh: '已取消', en: 'Cancelled' },
  batchDuration: { zh: '时长 {dur}', en: 'Duration {dur}' },
  batchResultLine: { zh: '原时长 {orig} → 成片 {out} · 节省 {saved} 秒 · 字幕 {subs} 条', en: 'Original {orig} → output {out} · saved {saved}s · {subs} subtitle cue(s)' },
  batchDownloadVideo: { zh: '⬇ 下载成片', en: '⬇ Download video' },
  batchDownloadSrt: { zh: '⬇ 下载 SRT', en: '⬇ Download SRT' },
  batchOpenInEditor: { zh: '在单视频编辑器打开', en: 'Open in single-video editor' },
  batchCancelItem: { zh: '取消此条', en: 'Cancel item' },
  batchRetryItem: { zh: '重试此条', en: 'Retry item' },
  batchRemoveItem: { zh: '移除', en: 'Remove' },
  batchReportCsv: { zh: '⬇ 下载报告 CSV', en: '⬇ Download report CSV' },
  batchReportJson: { zh: '⬇ 下载报告 JSON', en: '⬇ Download report JSON' },
  batchQueueDone: { zh: '批量处理结束：完成 {done} 条，失败 {failed} 条，取消 {cancelled} 条。可下载报告核对每条结果。', en: 'Batch finished: {done} done, {failed} failed, {cancelled} cancelled. Download the report to review each result.' },
  batchPausedNote: { zh: '队列已暂停——当前条目会停在原地，点“继续队列”恢复。', en: 'Queue paused — the current item holds in place; press “Resume queue” to continue.' },
  batchNoTargets: { zh: '没有可处理的条目（请先添加视频，或勾选要处理的条目）。', en: 'Nothing to process (add videos first, or tick the items to process).' },
  batchOpenedInEditor: { zh: '已在单视频编辑器打开“{name}”，保留片段与字幕已载入同一时间轴。', en: 'Opened "{name}" in the single-video editor with its kept segments and cues on the timeline.' },
  batchItemError: { zh: '失败原因：{msg}', en: 'Error: {msg}' },
  batchAudioDecodeFailed: { zh: '无法解码该文件的音频（格式可能不受浏览器支持）。', en: 'Could not decode this file\'s audio (format may be unsupported in the browser).' },
  batchNoKept: { zh: '去气口后没有保留片段（整条可能都是静音），已跳过导出。', en: 'No segments remained after silence removal (the file may be all silence); export skipped.' },
  batchExportCancelled: { zh: '导出已取消。', en: 'Export cancelled.' },
  res720: { zh: '720p（推荐，实时导出较快）', en: '720p (recommended, faster real-time export)' },
  res1080: { zh: '1080p（更清晰，实时导出更吃性能）', en: '1080p (sharper, heavier real-time export)' },
  res480: { zh: '480p（最快，适合预览）', en: '480p (fastest, good for previews)' },
  // ---- 气口 panel ----
  qikouTitle: { zh: '剪辑气口设置（停顿与杂音切除）', en: 'Pause & Noise Cut Settings （气口）' },
  qikouSubtitle: { zh: '沿用 2.7.5 的讲话气口：按识别停顿和底噪，一键切除并波纹对齐。下面的达芬奇项用来微调句首句尾留白。', en: 'Speech-gap （气口） cutting as in 2.7.5: detect pauses and noise floor, cut in one click with ripple alignment. The DaVinci section below fine-tunes head/tail padding.' },
  qikouMinPause: { zh: '最小停顿阈值（超过此时长判定为气口）', en: 'Minimum pause threshold (longer = a gap to cut)' },
  qikouMinPauseHint: { zh: '建议 0.6 ~ 1.2 秒。长停顿、思考间隙会被切掉。', en: 'Recommended 0.6–1.2s. Long pauses and thinking gaps will be cut.' },
  qikouPadding: { zh: '前后呼吸留白（句首句尾保留安全缓冲）', en: 'Breathing padding (safety buffer at sentence head/tail)' },
  qikouPaddingHint: { zh: '保留自然呼吸，避免切得太紧或吞字。', en: 'Keeps natural breath; avoids cutting too tight or swallowing words.' },
  qikouSensitivity: { zh: '环境底噪过滤灵敏度', en: 'Ambient noise filter sensitivity' },
  qikouSensitivityHint: { zh: '房间底噪、风扇或麦克风电流也能判成可切气口。', en: 'Room noise, fans or mic hum can also count as cuttable gaps.' },
  qikouSyncSubs: { zh: '同步剪除字幕间长空白停顿', en: 'Also cut long blank pauses between subtitles' },
  qikouSyncSubsHint: { zh: '两句字幕之间的长无声一并波纹切除', en: 'Long silence between two subtitle cues is ripple-cut too' },
  qikouDavinci: { zh: '达芬奇精细（dB / 帧）', en: 'DaVinci fine-tuning (dB / frames)' },
  qikouDavinciHint: { zh: '填写后覆盖上方简易滑杆。留空则不覆盖。', en: 'When set, these override the simple sliders above. Leave empty for no override.' },
  qikouThresholdDb: { zh: '静音阈值 dB（覆盖）', en: 'Silence threshold dB (override)' },
  qikouPreFrames: { zh: '句首留白帧数（pre-roll）', en: 'Pre-roll frames (before next sentence)' },
  qikouPostFrames: { zh: '句尾留白帧数（post-roll）', en: 'Post-roll frames (after previous sentence)' },
  qikouMinClipFrames: { zh: '最短片段帧数', en: 'Minimum clip length (frames)' },
  qikouFps: { zh: '项目帧率 fps', en: 'Project fps' },
  qikouClose: { zh: '关闭', en: 'Close' },
  qikouReanalyze: { zh: '重新分析', en: 'Re-analyze' },
  qikouApply: { zh: '一键剪除气口', en: 'Cut pauses in one click' },
  qikouOpen: { zh: '✂ 打开剪辑气口设置', en: '✂ Open pause-cut settings' },
  qikouSeconds: { zh: '{v} 秒', en: '{v}s' },
  qikouReset: { zh: '恢复默认', en: 'Reset to default' },
  qikouResult: { zh: '分析完成：{n} 段气口可切除，预计节省 {sec} 秒（底噪约 {floor} dB，判定阈值 {thr} dB）。确认后点“一键剪除气口”。', en: 'Analysis done: {n} gap(s) can be cut, saving ≈ {sec}s (noise floor ≈ {floor} dB, threshold {thr} dB). Press “Cut pauses” to apply.' },
  qikouApplied: { zh: '已一键剪除气口并波纹对齐：后续片段、字幕、音效与贴纸已自动前移（一次撤销可全部恢复）。', en: 'Pauses cut with ripple alignment: later clips, subtitles, sounds and stickers shifted earlier (one Undo restores everything).' },
  qikouNoGaps: { zh: '没有发现超过阈值的气口，无需剪除。', en: 'No gaps above the threshold were found — nothing to cut.' },
  qikouAnalyzing: { zh: '正在分析停顿与底噪…', en: 'Analyzing pauses and noise floor…' },
  // ---- background / reframe ----
  tabBackground: { zh: '抠像背景', en: 'Background' },
  tabTemplates: { zh: '模板', en: 'Templates' },
  tabStickers: { zh: '贴纸', en: 'Stickers' },
  tabEffects: { zh: '特效滤镜', en: 'Effects' },
  tabAudio: { zh: '声音美化', en: 'Audio' },
  bgTitle: { zh: '背景移除与替换', en: 'Background removal & replacement' },
  bgModeNone: { zh: '关闭', en: 'Off' },
  bgModeChroma: { zh: '色度键抠像（绿幕/蓝幕）', en: 'Chroma key (green/blue screen)' },
  bgModeAi: { zh: 'AI 人像分割（MediaPipe）', en: 'AI person segmentation (MediaPipe)' },
  bgAiNote: { zh: 'AI 分割模型首次使用时从 CDN 下载（需要联网，约数 MB），之后浏览器缓存。下载失败会自动回退到色度键抠像并明确提示，绝不假装成功。', en: 'The AI segmentation model downloads from a CDN on first use (internet required, a few MB), then is browser-cached. If the download fails it falls back to chroma key with a clear notice — never faked.' },
  bgKeyColor: { zh: '键色', en: 'Key color' },
  bgKeyGreen: { zh: '绿幕', en: 'Green screen' },
  bgKeyBlue: { zh: '蓝幕', en: 'Blue screen' },
  bgTolerance: { zh: '容差', en: 'Tolerance' },
  bgFeather: { zh: '边缘羽化', en: 'Edge feather' },
  bgSpill: { zh: '溢色抑制', en: 'Spill suppression' },
  bgReplacement: { zh: '背景替换', en: 'Background replacement' },
  bgReplTransparent: { zh: '透明（棋盘格预览）', en: 'Transparent (checkerboard preview)' },
  bgReplColor: { zh: '纯色背景', en: 'Solid color' },
  bgReplBlur: { zh: '模糊原背景', en: 'Blurred original' },
  bgReplImage: { zh: '上传背景图', en: 'Uploaded image' },
  bgColor: { zh: '背景颜色', en: 'Background color' },
  bgUploadImage: { zh: '上传背景图片', en: 'Upload background image' },
  bgAiLoading: { zh: '正在加载内置 AI 分割模型（本地离线）…', en: 'Loading the bundled AI segmentation model (local, offline)…' },
  bgAiReady: { zh: '✅ AI 人像分割已就绪，预览与导出都会抠除背景。', en: '✅ AI person segmentation ready — preview and export will remove the background.' },
  bgAiFailed: { zh: '⚠ AI 模型加载失败（{msg}），已自动回退到色度键抠像。可继续用绿幕/蓝幕抠像。', en: '⚠ AI model failed to load ({msg}); fell back to chroma key automatically. Keep using green/blue screen instead.' },
  bgChromaNote: { zh: '色度键为纯像素处理，离线可用；纯色背景（绿幕/蓝幕）效果最好，复杂背景请用 AI 分割。导出 WebM 无透明通道，透明背景会以棋盘格烧录。', en: 'Chroma key is pure pixel processing and works offline; solid green/blue screens work best — use AI segmentation for complex backgrounds. WebM export has no alpha channel, so transparent backgrounds burn in as checkerboard.' },
  reframeTitle: { zh: '自动重构图（人脸跟踪）', en: 'Auto reframe (face tracking)' },
  reframeNote: { zh: '用 MediaPipe 人脸检测抽样整条视频，平滑跟踪主体中心，生成适配当前画幅的缩放/位移关键帧（带安全边距）。模型已内置，完全离线。生成后可在关键帧页继续编辑，关闭即移除自动关键帧。', en: 'Samples the video with MediaPipe face detection, smoothly tracks the subject center and generates scale/offset keyframes for the current aspect (with safe margins). Model is bundled; fully offline. Keyframes stay editable; turning it off removes the auto keyframes.' },
  reframeRun: { zh: '分析并生成重构图关键帧', en: 'Analyze & generate reframe keyframes' },
  reframeStrength: { zh: '跟踪强度', en: 'Tracking strength' },
  reframeRunning: { zh: '正在抽样检测人脸… {pct}%', en: 'Sampling frames for faces… {pct}%' },
  reframeDone: { zh: '✅ 已生成 {n} 个重构图关键帧（{faces} 帧检测到人脸）。', en: '✅ Generated {n} reframe keyframes (faces found in {faces} sampled frames).' },
  reframeNoFace: { zh: '⚠ 没有检测到人脸，未生成关键帧（画面保持原样）。', en: '⚠ No face detected; no keyframes generated (frame unchanged).' },
  reframeFailed: { zh: '⚠ 人脸检测模型加载失败（{msg}）。请重试。', en: '⚠ Face detection model failed to load ({msg}). Please retry.' },
  reframeOff: { zh: '关闭自动重构图（移除自动关键帧）', en: 'Turn off auto reframe (remove auto keyframes)' },
  // ---- templates / effects / stickers ----
  templatesTitle: { zh: '口播模板（一键套用，可再编辑）', en: 'Talking-head templates (one click, still editable)' },
  templatesNote: { zh: '套用会设置字幕样式、滤镜、基础美颜、转场、强调缩放与贴纸；音效提示只会在你的音效库有对应分类时放置。套用后所有参数都可继续修改，撤销可恢复。', en: 'Applying sets subtitle style, filter, basic beauty, transition, emphasis zoom and a sticker; a sound cue is placed only if your library has that category. Everything stays editable; Undo restores.' },
  tplCleanName: { zh: '清爽口播', en: 'Clean Talking Head' },
  tplCleanDesc: { zh: '白字幕 + 清透滤镜，日常分享', en: 'White subtitles + clean filter for everyday posts' },
  tplBigName: { zh: '大字幕爆款', en: 'Big Subtitle Viral' },
  tplBigDesc: { zh: '超大黄字幕 + 强缩放，短视频爆款风', en: 'Huge yellow subtitles + strong zoom, viral short style' },
  tplSermonName: { zh: '讲道庄重', en: 'Sermon Solemn' },
  tplSermonDesc: { zh: '暖调电影感 + 克制字幕，适合讲道', en: 'Warm cinematic tone + restrained subtitles for sermons' },
  tplCommerceName: { zh: '带货种草', en: 'Product Pitch' },
  tplCommerceDesc: { zh: '粉色大字幕 + 点赞贴纸，带货转化', en: 'Pink big subtitles + like sticker for selling' },
  tplNewsName: { zh: '新闻播报', en: 'News Broadcast' },
  tplNewsDesc: { zh: '冷调 + 小字幕条，正式播报感', en: 'Cool tone + small subtitle bar, formal broadcast feel' },
  tplEmotionName: { zh: '情感故事', en: 'Emotional Story' },
  tplEmotionDesc: { zh: '柔光暖调 + 爱心贴纸，故事氛围', en: 'Soft warm glow + heart sticker for storytelling' },
  templateApplied: { zh: '已套用模板“{name}”，所有设置都可继续编辑。', en: 'Template "{name}" applied — everything remains editable.' },
  effectsTitle: { zh: '特效与滤镜', en: 'Effects & filters' },
  filterPreset: { zh: '滤镜预设', en: 'Filter preset' },
  fpNone: { zh: '无', en: 'None' }, fpClean: { zh: '清透', en: 'Clean' }, fpVivid: { zh: '鲜艳', en: 'Vivid' },
  fpWarm: { zh: '暖调', en: 'Warm' }, fpCool: { zh: '冷调', en: 'Cool' }, fpMono: { zh: '黑白', en: 'Mono' },
  fpCinematic: { zh: '电影感', en: 'Cinematic' }, fpSoft: { zh: '柔光', en: 'Soft' },
  fxBrightness: { zh: '亮度', en: 'Brightness' },
  fxContrast: { zh: '对比度', en: 'Contrast' },
  fxSaturation: { zh: '饱和度', en: 'Saturation' },
  fxTemperature: { zh: '色温（暖+/冷-）', en: 'Temperature (warm + / cool -)' },
  fxSharpness: { zh: '锐化 / 模糊', en: 'Sharpness / blur' },
  fxVignette: { zh: '暗角', en: 'Vignette' },
  fxFadeIn: { zh: '淡入时长（秒）', en: 'Fade in (s)' },
  fxFadeOut: { zh: '淡出时长（秒）', en: 'Fade out (s)' },
  effectsNote: { zh: '预览与导出共用同一组参数（CSS / canvas filter）。锐化为对比度近似，色温为 sepia/色相近似——浏览器实时渲染的诚实限制。', en: 'Preview and export share the same parameters (CSS / canvas filter). Sharpness is a contrast approximation and temperature a sepia/hue approximation — honest browser real-time limits.' },
  beautyTitle: { zh: '基础美颜（非 AI 整形）', en: 'Basic beauty retouch (not AI face-reshaping)' },
  beautyNote: { zh: '磨皮为模糊混合、提亮与暖调为色彩调整、柔光为辉光叠加——基础修图，不改变脸型。预览与导出都会生效。', en: 'Smoothing is a blur blend, brighten/warm are color adjustments, glow is a soft overlay — basic retouch that does not reshape the face. Applies to preview and export.' },
  beautySmoothing: { zh: '磨皮', en: 'Skin smoothing' },
  beautyBrighten: { zh: '提亮', en: 'Brighten' },
  beautyWarm: { zh: '暖肤色', en: 'Warm tone' },
  beautyGlow: { zh: '柔光', en: 'Soft glow' },
  beautyBeforeAfter: { zh: '美颜开 / 关（前后对比）', en: 'Beauty on/off (before/after)' },
  stickersTitle: { zh: '贴纸库', en: 'Sticker library' },
  stickersNote: { zh: '点击贴纸放到播放头处（默认显示 3 秒），在预览画面上拖动位置；下方可改起止时间、大小、旋转与入场动画。导出时会烧录进画面。', en: 'Click a sticker to place it at the playhead (3s by default), drag it on the preview; edit start/end, size, rotation and entrance animation below. Stickers burn into the export.' },
  stkArrow: { zh: '箭头', en: 'Arrow' }, stkCircle: { zh: '圈选', en: 'Circle' }, stkStar: { zh: '星星', en: 'Star' },
  stkHeart: { zh: '爱心', en: 'Heart' }, stkLike: { zh: '点赞', en: 'Like' }, stkSubscribe: { zh: '关注提醒', en: 'Subscribe' },
  stkBubble: { zh: '对话气泡', en: 'Speech bubble' }, stkFire: { zh: '火焰', en: 'Fire' },
  stkCheck: { zh: '对勾', en: 'Check' }, stkPoint: { zh: '手指', en: 'Point' },
  stkUpload: { zh: '上传自己的贴纸图片', en: 'Upload your own sticker image' },
  stkStart: { zh: '开始（秒）', en: 'Start (s)' },
  stkEnd: { zh: '结束（秒）', en: 'End (s)' },
  stkScale: { zh: '大小', en: 'Scale' },
  stkRotation: { zh: '旋转（度）', en: 'Rotation (deg)' },
  stkAnimation: { zh: '入场动画', en: 'Entrance animation' },
  stkAnimNone: { zh: '无', en: 'None' }, stkAnimPop: { zh: '弹出', en: 'Pop' }, stkAnimFade: { zh: '淡入', en: 'Fade' },
  stkAnimSlide: { zh: '上滑', en: 'Slide up' }, stkAnimBounce: { zh: '弹跳', en: 'Bounce' },
  stkPlaced: { zh: '已放置 {n} 个贴纸', en: '{n} sticker(s) placed' },
  // ---- audio enhance ----
  audioTitle: { zh: '降噪与声音美化', en: 'Noise reduction & voice enhance' },
  audioNote: { zh: 'Web Audio 实时链：高通、电流声陷波、噪声门 + 频谱削减近似、人声 EQ、压缩、齿音削减近似与响度归一化。诚实说明：这是门限/EQ 近似，不是 RNNoise 那类 AI 降噪模型；导出 WebM 会使用处理后的声音。', en: 'Real-time Web Audio chain: high-pass, hum notch, noise gate + spectral-cut approximation, voice EQ, compressor, de-esser approximation and loudness normalization. Honest limit: gate/EQ approximation, not an AI denoiser like RNNoise; WebM export uses the processed audio.' },
  audioAB: { zh: '声音美化开 / 关（A/B 对比）', en: 'Voice enhance on/off (A/B)' },
  audioHighPass: { zh: '高通滤波（切低频隆隆声）', en: 'High-pass filter (cut low rumble)' },
  audioHum: { zh: '电流声陷波', en: 'Mains hum notch' },
  audioHumOff: { zh: '关', en: 'Off' },
  audioNoiseReduction: { zh: '降噪强度（噪声门）', en: 'Noise reduction strength (gate)' },
  audioVoicePreset: { zh: '人声 EQ 预设', en: 'Voice EQ preset' },
  vpNone: { zh: '无', en: 'None' }, vpClear: { zh: '清晰', en: 'Clear' }, vpWarm: { zh: '温暖', en: 'Warm' }, vpBroadcast: { zh: '广播', en: 'Broadcast' },
  audioCompressor: { zh: '压缩（音量更稳）', en: 'Compressor (steadier level)' },
  audioDeEsser: { zh: '齿音削减', en: 'De-esser' },
  audioNormalize: { zh: '响度归一化', en: 'Loudness normalization' },
  audioTarget: { zh: '目标响度 dB（RMS 近似）', en: 'Target loudness dB (RMS approx.)' },
  audioMeasure: { zh: '测量当前视频响度', en: 'Measure this video\'s loudness' },
  audioMeasured: { zh: '当前 RMS 约 {db} dB，归一化增益约 {gain} dB。', en: 'Current RMS ≈ {db} dB; normalization gain ≈ {gain} dB.' },
  audioDucking: { zh: '背景音乐闪避（BGM ducking）', en: 'Background music ducking' },
  audioDuckingNote: { zh: '预览播放时，分类为“背景音乐”的已放置音效会按此强度压低。注意：已放置音效目前不烧录进浏览器导出（待桌面版混音），人声处理会进入导出。', en: 'During preview, placed sounds categorized as Background Music are lowered by this amount. Note: placed sounds are not yet burned into browser export (pending desktop mixing); voice processing does export.' },
  audioNeedImport: { zh: '请先导入视频，再开启声音美化试听。', en: 'Import a video first, then enable voice enhance to audition.' },
  // ---- local-only deployment / model manager ----
  localModeTitle: { zh: '🔒 本地模式（默认开启）', en: '🔒 Local-only mode (default ON)' },
  localModeBody: { zh: '所有处理都在这台电脑上完成：视频、音频、字幕永不上传。无遥测、无统计、无自动更新检查。桌面版会拦截一切外部网络请求，唯一例外是你主动在模型管理器里下载模型时连接 Hugging Face。', en: 'Everything runs on this computer: video, audio and subtitles are never uploaded. No telemetry, no analytics, no update checks. The desktop app blocks all external requests except Hugging Face while you actively download a model.' },
  localModeOn: { zh: '本地模式：开（推荐）', en: 'Local-only: ON (recommended)' },
  localModeOff: { zh: '本地模式：关', en: 'Local-only: OFF' },
  offlineBadge: { zh: '🔒 本地离线', en: '🔒 Local / offline' },
  onlineBadge: { zh: '🌐 已联网', en: '🌐 Online' },
  cloudOptInTitle: { zh: '云端 ASR（默认关闭，需主动开启）', en: 'Cloud ASR (off by default, explicit opt-in)' },
  cloudOptInWarn: { zh: '⚠ 开启后，识别时会把提取的音频上传到你填写的 API 接口。这违背本地部署原则，仅在你明确需要时开启。', en: '⚠ When enabled, extracted audio is uploaded to the API endpoint you configure. This breaks local-only deployment — enable only if you really need it.' },
  cloudOptInEnable: { zh: '我了解风险，开启云端 ASR', en: 'I understand, enable cloud ASR' },
  cloudOptInDisable: { zh: '关闭云端 ASR', en: 'Disable cloud ASR' },
  modelMgrTitle: { zh: '🧠 模型管理器（下载到本地）', en: '🧠 Model manager (download to this computer)' },
  modelMgrBody: { zh: 'Whisper 模型只下载一次到本地模型文件夹，之后识别完全离线，绝不静默重下。下载会校验文件大小与 SHA256；可暂停，断点续传。', en: 'Whisper models download once into the local models folder; transcription is then fully offline and never silently re-downloads. Downloads verify size + SHA256 and can pause/resume.' },
  modelMgrDesktopOnly: { zh: '模型管理器在桌面版中使用（浏览器版无法写入本地模型文件夹）。', en: 'The model manager runs in the desktop app (the browser build cannot write a local models folder).' },
  modelDownload: { zh: '下载到本地', en: 'Download' },
  modelResume: { zh: '继续下载', en: 'Resume' },
  modelPause: { zh: '暂停', en: 'Pause' },
  modelDelete: { zh: '删除模型', en: 'Delete' },
  modelInstalled: { zh: '✅ 已下载到本地', en: '✅ Downloaded locally' },
  modelNotInstalled: { zh: '未下载', en: 'Not downloaded' },
  modelPartial: { zh: '已下载一部分（{size}），可续传', en: 'Partially downloaded ({size}), resumable' },
  modelRecommended: { zh: '推荐默认', en: 'Recommended' },
  modelSetDefault: { zh: '设为默认', en: 'Set default' },
  modelIsDefault: { zh: '当前默认', en: 'Current default' },
  modelsDirLabel: { zh: '模型文件夹：{dir}', en: 'Models folder: {dir}' },
  diskFree: { zh: '磁盘可用：{size}', en: 'Free disk: {size}' },
  portableMode: { zh: '免安装版：数据与模型都存在程序旁边的 data/ 与 models/ 文件夹，删掉整个文件夹即完全清除。', en: 'Portable build: data and models live in data/ and models/ next to the app — delete the folder to remove everything.' },
  installedMode: { zh: '安装版：数据与模型存在系统用户数据目录。', en: 'Installed build: data and models live in the OS user-data folder.' },
  modelDownloadFailed: { zh: '模型下载失败：{msg}', en: 'Model download failed: {msg}' },
  modelDownloadDone: { zh: '✅ 模型 {model} 已下载并校验完成，之后可完全离线识别。', en: '✅ Model {model} downloaded and verified — transcription is now fully offline.' },
} as const;

export type I18nKey = keyof typeof STRINGS;
export type TFunc = (key: I18nKey, params?: Record<string, string | number>) => string;

export function translate(lang: UiLang, key: I18nKey, params?: Record<string, string | number>): string {
  let s: string = STRINGS[key][lang === 'zh-CN' ? 'zh' : 'en'];
  if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
  return s;
}
export const tFor = (lang: UiLang): TFunc => (key, params) => translate(lang, key, params);

export function loadUiLang(): UiLang {
  try { return localStorage.getItem(UI_LANG_KEY) === 'en' ? 'en' : 'zh-CN'; } catch { return 'zh-CN'; }
}
export function saveUiLang(lang: UiLang) {
  try { localStorage.setItem(UI_LANG_KEY, lang); } catch { /* private mode */ }
}

/** Spoken-language mode label/note by id (proper nouns Tagalog/Taglish kept). */
export function langModeLabel(t: TFunc, id: string): string {
  switch (id) {
    case 'auto': return t('lmAuto');
    case 'tagalog': return 'Tagalog';
    case 'ph-english': return t('lmPhEnglish');
    case 'taglish': return 'Taglish (EN + TL)';
    case 'cebuano': return t('lmCebuano');
    case 'ilocano': return t('lmIlocano');
    case 'hiligaynon': return t('lmHiligaynon');
    default: return id;
  }
}
export function langModeNote(t: TFunc, id: string): string {
  switch (id) {
    case 'tagalog': return t('lmTagalogNote');
    case 'ph-english': return t('lmPhEnglishNote');
    case 'taglish': return t('lmTaglishNote');
    case 'cebuano': return t('lmCebuanoNote');
    case 'ilocano': return t('lmIlocanoNote');
    case 'hiligaynon': return t('lmHiligaynonNote');
    default: return t('lmAutoNote');
  }
}
export function presetLabel(t: TFunc, id: string): string {
  return id === 'gentle' ? t('presetGentle') : id === 'aggressive' ? t('presetAggressive')
    : id === 'custom' ? t('presetCustom') : id === 'none' ? t('presetNone') : t('presetStandard');
}
export function presetDesc(t: TFunc, id: string): string {
  return id === 'gentle' ? t('presetGentleDesc') : id === 'aggressive' ? t('presetAggressiveDesc') : t('presetStandardDesc');
}
const TRANSITION_KEYS: Record<string, I18nKey> = {
  None: 'trNone', Fade: 'trFade', Flash: 'trFlash', Zoom: 'trZoom', Push: 'trPush', Blur: 'trBlur',
  Spin: 'trSpin', Glitch: 'trGlitch', Wipe: 'trWipe', Slide: 'trSlide', Cinematic: 'trCinematic',
};
export const transitionLabel = (t: TFunc, v: string) => (TRANSITION_KEYS[v] ? t(TRANSITION_KEYS[v]) : v);
const CAT_KEYS: Record<string, I18nKey> = {
  Funny: 'catFunny', Comedy: 'catComedy', Surprise: 'catSurprise', Pop: 'catPop', Whoosh: 'catWhoosh',
  Transition: 'catTransition', Dramatic: 'catDramatic', Applause: 'catApplause', Emotional: 'catEmotional',
  Cinematic: 'catCinematic', 'Background Music': 'catBgm', Notification: 'catNotification',
  Impact: 'catImpact', Click: 'catClick', Uncategorized: 'catUncategorized',
};
export const categoryLabel = (t: TFunc, v: string) => (CAT_KEYS[v] ? t(CAT_KEYS[v]) : v);
export function suggestionKindLabel(t: TFunc, kind: string): string {
  return kind === 'filler' ? t('sugFiller') : kind === 'repeat' ? t('sugRepeat') : t('sugLongPause');
}
export function suggestionReason(t: TFunc, kind: string, text: string): string {
  return kind === 'filler' ? t('sugReasonFiller', { text })
    : kind === 'repeat' ? t('sugReasonRepeat') : t('sugReasonPause');
}

/** Localize progress stages coming from lib/asr.ts and the Python sidecar. */
export function localizeStage(t: TFunc, stage: string): string {
  const s = stage || '';
  if (/extracting audio/i.test(s)) return t('extractingAudio');
  if (/uploading/i.test(s)) return t('stageUploading');
  if (/transcribing on server/i.test(s)) return t('stageServer');
  if (/parsing/i.test(s)) return t('stageParsing');
  if (/loading model|downloading model/i.test(s)) return t('stageLoadingModel');
  if (/decoding|extract/i.test(s)) return t('stageDecoding');
  if (/^done$/i.test(s)) return t('stageDone');
  if (/^cancelled$/i.test(s)) return t('stageCancelled');
  if (/^failed$/i.test(s)) return t('stageFailed');
  if (/starting local whisper/i.test(s)) return s; // already localized by caller
  return s;
}

/**
 * Localize known error messages from lib/asr.ts / Electron main; unknown
 * technical detail is kept verbatim after a localized prefix (honest errors,
 * never swallowed). In English mode the message passes through unchanged.
 */
export function localizeError(t: TFunc, lang: UiLang, msg: string): string {
  if (lang === 'en' || !msg) return msg;
  const rules: [RegExp, string][] = [
    [/Local Whisper needs the desktop/i, t('localNeedsDesktop')],
    [/Cloud endpoint is empty/i, '云端接口地址为空。请在设置中填写（例如 https://api.openai.com/v1/audio/transcriptions）。'],
    [/Cloud API key is empty/i, '云端 API 密钥为空。请在设置中粘贴密钥——它只保存在这个浏览器中。'],
    [/Could not reach the ASR endpoint/i, '无法连接 ASR 接口，请检查地址与网络连接。'],
    [/ASR API error HTTP (\d+)/i, ''],
    [/non-JSON/i, 'ASR 接口返回的不是 JSON。它是 OpenAI 兼容的 /audio/transcriptions 接口吗？'],
    [/empty or invalid response/i, '识别接口返回了空的或无效的响应。'],
    [/no speech text/i, '识别接口没有返回语音文本。音频可能为静音或格式不受支持。'],
    [/Python was not found/i, '未找到 Python。请从 python.org 安装 Python 3.10+（勾选 “Add python.exe to PATH”），然后运行：py -m pip install faster-whisper av==12.3.0'],
    [/sidecar did not respond/i, 'ASR 辅助程序无响应。sidecar/asr_sidecar.py 是否在应用旁？'],
    [/No audio file was provided/i, '没有向 ASR 辅助程序提供音频文件。'],
    [/Could not start Python/i, '无法启动 Python，请检查桌面版的 Python 环境。'],
    [/ASR sidecar exited/i, 'ASR 辅助程序异常退出，详情见桌面版日志。'],
    [/Local transcription failed/i, t('localTranscribeFailed')],
  ];
  for (const [re, zh] of rules) {
    const m = msg.match(re);
    if (m) {
      if (zh) return zh;
      const detail = msg.replace(/^ASR API error HTTP \d+:\s*/i, '');
      return `ASR 接口错误 HTTP ${m[1]}：${detail}`;
    }
  }
  return t('errorPrefix', { msg });
}
