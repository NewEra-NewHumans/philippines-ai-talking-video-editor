/**
 * Mobile UI internationalization (v0.7.3). Simplified Chinese (zh-CN) is the
 * default; English and Filipino/Tagalog are fully switchable. The choice is
 * persisted in localStorage under the same key as the desktop app.
 * Every key carries ALL THREE languages — mobile/tests/i18n.test.ts enforces
 * key/placeholder parity across zh/en/fil.
 */
export type UiLang = 'zh-CN' | 'en' | 'fil';
export const UI_LANG_KEY = 'ph-ui-lang';

export const STRINGS = {
  appName: { zh: '菲律宾AI真人口播剪辑', en: 'Philippines AI Talking Video Editor', fil: 'Philippines AI Talking Video Editor' },
  badge: { zh: '移动版 v{version} · 纯本地', en: 'Mobile v{version} · Local only', fil: 'Mobile v{version} · Lokal lang' },
  language: { zh: '界面语言', en: 'Interface language', fil: 'Wika ng interface' },
  langZh: { zh: '简体中文', en: '简体中文', fil: '简体中文' },
  langEn: { zh: 'English', en: 'English', fil: 'English' },
  langFil: { zh: 'Tagalog', en: 'Tagalog', fil: 'Tagalog' },
  noVideo: { zh: '还没有视频', en: 'No video yet', fil: 'Wala pang video' },
  noVideoHint: { zh: '导入手机里的口播视频开始剪辑。视频只在本机处理，不上传云端。', en: 'Import a talking video from your phone to start editing. The video is processed only on this device, never uploaded.', fil: 'Mag-import ng talking video mula sa telepono mo para magsimulang mag-edit. Sa device lang na ito pinoproseso ang video, hindi kailanman ina-upload.' },
  importVideo: { zh: '导入视频', en: 'Import video', fil: 'Mag-import ng video' },
  pause: { zh: '暂停', en: 'Pause', fil: 'I-pause' },
  play: { zh: '播放', en: 'Play', fil: 'I-play' },
  currentVideo: { zh: '当前视频：{name}（重启应用后需重新导入；字幕/标题/剪切设置已本地保存）', en: 'Current video: {name} (re-import after restarting the app; subtitles/title/cut settings are saved locally)', fil: 'Kasalukuyang video: {name} (i-import ulit pagkatapos i-restart ang app; naka-save nang lokal ang subtitle/pamagat/cut setting)' },
  skipCuts: { zh: '预览时自动跳过剪掉的气口段', en: 'Skip cut-out pause segments during preview', fil: 'Laktawan sa preview ang mga pinutol na segment ng paghinto' },
  videoImported: { zh: '视频已导入（只在本机内存中，不上传）。可先播放预览，再到「气口」检测停顿。', en: 'Video imported (kept in this device’s memory only, not uploaded). Preview it first, then detect pauses in the “Pauses” tab.', fil: 'Na-import ang video (nasa memory lang ng device na ito, hindi ina-upload). I-preview muna, tapos i-detect ang mga paghinto sa “Paghinto” tab.' },
  tabCut: { zh: '气口', en: 'Pauses', fil: 'Paghinto' },
  tabSubtitle: { zh: '字幕', en: 'Subtitles', fil: 'Subtitle' },
  tabTitle: { zh: '标题', en: 'Title', fil: 'Pamagat' },
  tabBgm: { zh: '音乐', en: 'Music', fil: 'Musika' },
  tabExport: { zh: '导出', en: 'Export', fil: 'Export' },
  cutTitle: { zh: '气口剪切（去停顿）', en: 'Pause cutting (remove silences)', fil: 'Pagputol ng paghinto (alisin ang katahimikan)' },
  presetGentle: { zh: '温和', en: 'Gentle', fil: 'Mahinahon' },
  presetStandard: { zh: '标准', en: 'Standard', fil: 'Standard' },
  presetStrong: { zh: '强力', en: 'Strong', fil: 'Malakas' },
  adaptiveBtn: { zh: '按语速自适应', en: 'Adapt to pace', fil: 'Iakma sa bilis' },
  minPause: { zh: '最小停顿 {v} 秒', en: 'Minimum pause {v}s', fil: 'Pinakamababang paghinto {v}s' },
  padding: { zh: '前后留白 {v} 秒', en: 'Breathing padding {v}s', fil: 'Breathing padding {v}s' },
  sensitivity: { zh: '底噪灵敏度 {v}%', en: 'Noise sensitivity {v}%', fil: 'Noise sensitivity {v}%' },
  syncSubs: { zh: '同步剪除字幕间长空白', en: 'Also cut long blank pauses between subtitles', fil: 'Putulin din ang mahahabang blankong paghinto sa pagitan ng subtitle' },
  detectQikou: { zh: '检测气口', en: 'Detect pauses', fil: 'I-detect ang paghinto' },
  detectByGaps: { zh: '按字幕间隙检测', en: 'Detect by subtitle gaps', fil: 'I-detect ayon sa puwang ng subtitle' },
  clearCuts: { zh: '清除剪切', en: 'Clear cuts', fil: 'Alisin ang mga putol' },
  keptSummary: { zh: '保留段 {kept}/{total} 段，剪后 {dur}。关掉的段不会出现在成片里；点时间可预览该段。', en: 'Kept segments {kept}/{total}, {dur} after cutting. Disabled segments will not appear in the result; tap a time to preview that segment.', fil: 'Natira na segment {kept}/{total}, {dur} pagkatapos putulin. Hindi lalabas sa resulta ang mga naka-off na segment; i-tap ang oras para i-preview ang segment na iyon.' },
  segmentN: { zh: '第 {n} 段', en: 'Segment {n}', fil: 'Segment {n}' },
  notDetected: { zh: '尚未检测：导出时将保留整条视频。默认参数与桌面版一致（最小停顿 {v} 秒）。', en: 'Not detected yet: the whole video will be kept on export. Defaults match the desktop app (minimum pause {v}s).', fil: 'Hindi pa na-detect: buong video ang mananatili sa export. Tugma ang default sa desktop app (pinakamababang paghinto {v}s).' },
  busyDetect: { zh: '正在解码音频并检测气口…', en: 'Decoding audio and detecting pauses…', fil: 'Dine-decode ang audio at dine-detect ang mga paghinto…' },
  analysisResult: { zh: '原时长 {orig} → 剪后 {kept}，省 {saved} 秒，保留 {n} 段；底噪 {floor} dB，阈值 {thr} dB。', en: 'Original {orig} → {kept} after cutting, saved {saved}s, {n} segments kept; noise floor {floor} dB, threshold {thr} dB.', fil: 'Original {orig} → {kept} pagkatapos putulin, nakatipid ng {saved}s, {n} segment ang natira; noise floor {floor} dB, threshold {thr} dB.' },
  overcutWarn: { zh: ' 警告：剪掉超过 40%，可能阈值太高（背景音乐/音量大），请调低灵敏度或逐段检查。', en: ' Warning: over 40% cut — the threshold may be too high (background music/loud audio). Lower the sensitivity or check segment by segment.', fil: ' Babala: lampas 40% ang naputol — baka masyadong mataas ang threshold (background music/malakas na audio). Babaan ang sensitivity o suriin bawat segment.' },
  detectDone: { zh: '气口检测完成。预览播放会自动跳过剪掉段，可逐段开关保留段。', en: 'Pause detection done. Preview playback skips cut segments; toggle kept segments one by one.', fil: 'Tapos na ang pag-detect ng paghinto. Nilalaktawan ng preview playback ang mga pinutol na segment; puwedeng i-toggle isa-isa ang mga natira na segment.' },
  noCuesForGaps: { zh: '还没有字幕：请先在「字幕」页导入 SRT 或手动添加。', en: 'No subtitles yet: import an SRT or add cues manually in the “Subtitles” tab first.', fil: 'Wala pang subtitle: mag-import muna ng SRT o magdagdag nang mano-mano sa “Subtitle” tab.' },
  importWaitDuration: { zh: '请先导入视频并等待时长读出。', en: 'Import a video first and wait for its duration to load.', fil: 'Mag-import muna ng video at hintaying ma-load ang tagal nito.' },
  gapsResult: { zh: '按字幕间隙检测：剪掉 {gaps} 处长空白，保留 {kept} 段，剪后 {dur}。', en: 'Subtitle-gap detection: cut {gaps} long blanks, kept {kept} segments, {dur} after cutting.', fil: 'Pag-detect ayon sa puwang ng subtitle: pinutol ang {gaps} mahabang blanko, natira ang {kept} segment, {dur} pagkatapos putulin.' },
  busyAdaptive: { zh: '正在按语速/语气估算气口参数…', en: 'Estimating pause settings from pace/tone…', fil: 'Tinatantya ang pause setting mula sa bilis/tono…' },
  adaptiveResult: { zh: '自适应推荐：最小停顿 {min} 秒、留白 {pad} 秒、灵敏度 {sens}%（{reasons}）。', en: 'Adaptive recommendation: minimum pause {min}s, padding {pad}s, sensitivity {sens}% ({reasons}).', fil: 'Adaptive na rekomendasyon: pinakamababang paghinto {min}s, padding {pad}s, sensitivity {sens}% ({reasons}).' },
  adaptiveWpm: { zh: '语速约 {wpm} 词/分钟（由字幕时间估算，非 ASR 词时间）。', en: 'Pace ≈ {wpm} words/min (estimated from subtitle timing, not ASR word timing).', fil: 'Bilis ≈ {wpm} salita/min (tinantya mula sa timing ng subtitle, hindi ASR word timing).' },
  adaptiveApplyHint: { zh: '点「检测气口」应用。', en: 'Tap “Detect pauses” to apply.', fil: 'I-tap ang “I-detect ang paghinto” para ilapat.' },
  reasonFast: { zh: '语速较快，建议更紧的气口', en: 'Fast pace — tighter pauses suggested', fil: 'Mabilis ang pagsasalita — mas masikip na paghinto ang iminumungkahi' },
  reasonNormal: { zh: '语速正常', en: 'Normal pace', fil: 'Normal na bilis' },
  reasonSlow: { zh: '语速较慢，建议保留呼吸感', en: 'Slow pace — keep more breathing room', fil: 'Mabagal ang pagsasalita — mag-iwan ng mas maraming paghinga' },
  reasonStrong: { zh: '语气较强，降低底噪灵敏度', en: 'Strong tone — lower noise sensitivity', fil: 'Malakas ang tono — babaan ang noise sensitivity' },
  reasonSoft: { zh: '语气较柔，提高底噪灵敏度', en: 'Soft tone — raise noise sensitivity', fil: 'Mahina ang tono — taasan ang noise sensitivity' },
  reasonLongPauses: { zh: '句间停顿较长，已保护', en: 'Long sentence pauses protected', fil: 'Pinrotektahan ang mahahabang paghinto ng pangungusap' },
  reasonNoData: { zh: '无字幕词时间，按默认推荐', en: 'No subtitle word timing — default recommendation', fil: 'Walang subtitle word timing — default na rekomendasyon' },
  subtitleTitle: { zh: '字幕', en: 'Subtitles', fil: 'Subtitle' },
  asrPendingNote: { zh: '本地语音识别（ASR）：移动端待接入。手机端暂不做云端识别（避免上传与密钥存储）；替代路径：① 在桌面版用本地识别生成 SRT 后导入这里；② 手动添加/编辑字幕条。', en: 'Local speech recognition (ASR): pending on mobile. No cloud recognition on the phone (to avoid uploads and key storage); alternatives: ① generate an SRT with local recognition in the desktop app and import it here; ② add/edit cues manually.', fil: 'Local speech recognition (ASR): nakabinbin sa mobile. Walang cloud recognition sa telepono (para iwasan ang upload at pag-save ng key); alternatibo: ① gumawa ng SRT gamit ang local recognition sa desktop app at i-import dito; ② magdagdag/mag-edit ng cue nang mano-mano.' },
  importSrt: { zh: '导入 SRT', en: 'Import SRT', fil: 'Mag-import ng SRT' },
  exportSrt: { zh: '导出 SRT', en: 'Export SRT', fil: 'I-export ang SRT' },
  addCueAt: { zh: '在当前时间加字幕', en: 'Add cue at current time', fil: 'Magdagdag ng cue sa kasalukuyang oras' },
  cuesCount: { zh: '共 {n} 条，时间是原视频时间；预览与导出会自动对应剪切后的画面。', en: '{n} cues, in original-video time; preview and export map them to the cut picture automatically.', fil: '{n} cue, sa oras ng original na video; awtomatikong itinutugma ng preview at export sa pinutol na larawan.' },
  cueStartSec: { zh: '开始秒', en: 'Start (s)', fil: 'Simula (s)' },
  cueEndSec: { zh: '结束秒', en: 'End (s)', fil: 'Wakas (s)' },
  deleteCue: { zh: '删', en: 'Del', fil: 'Burahin' },
  newSubtitle: { zh: '新字幕', en: 'New subtitle', fil: 'Bagong subtitle' },
  srtImported: { zh: '已导入 {n} 条字幕（原视频时间）。', en: 'Imported {n} cues (original-video time).', fil: 'Na-import ang {n} cue (oras ng original na video).' },
  srtNoCues: { zh: '没有解析到字幕条，请确认是 SRT 格式文件。', en: 'No cues parsed — please make sure it is an SRT file.', fil: 'Walang na-parse na cue — pakisigurong SRT file ito.' },
  noCuesToExport: { zh: '还没有字幕可导出。', en: 'No subtitles to export yet.', fil: 'Wala pang subtitle na ie-export.' },
  srtSavedNative: { zh: '字幕已保存到 Documents：{uri}', en: 'Subtitles saved to Documents: {uri}', fil: 'Naka-save ang subtitle sa Documents: {uri}' },
  srtDownloaded: { zh: '字幕 SRT 已下载。', en: 'Subtitle SRT downloaded.', fil: 'Na-download ang subtitle SRT.' },
  titleLibraryTitle: { zh: '标题库（328 条 · 16 种花字）', en: 'Title library (328 titles · 16 display styles)', fil: 'Title library (328 pamagat · 16 display style)' },
  titlePlaceholder: { zh: '标题文字（可直接编辑，显示在预览上方）', en: 'Title text (edit directly, shown above the preview)', fil: 'Teksto ng pamagat (baguhin nang direkta, ipinapakita sa itaas ng preview)' },
  titleYPos: { zh: '标题纵向位置 {v}%', en: 'Title vertical position {v}%', fil: 'Posisyong patayo ng pamagat {v}%' },
  generatedFromCues: { zh: '按字幕文案生成（本地规则）', en: 'Generated from subtitles (local rules)', fil: 'Ginawa mula sa subtitle (local rules)' },
  pickFromLibrary: { zh: '从标题库挑选', en: 'Pick from the title library', fil: 'Pumili mula sa title library' },
  searchTitlesPlaceholder: { zh: '搜索标题/分类，如 panalangin', en: 'Search titles/categories, e.g. panalangin', fil: 'Maghanap ng pamagat/kategorya, hal. panalangin' },
  topicPlaceholder: { zh: '{topic} 主题词', en: '{topic} topic word', fil: '{topic} salitang paksa' },
  allCategories: { zh: '全部', en: 'All', fil: 'Lahat' },
  clearTitle: { zh: '清除标题', en: 'Clear title', fil: 'Alisin ang pamagat' },
  bgmTitle: { zh: '背景音乐（本地合成）', en: 'Background music (locally synthesized)', fil: 'Background music (lokal na synthesized)' },
  bgmEnable: { zh: '导出时铺背景音乐（淡入 1 秒、淡出 2 秒）', en: 'Lay background music on export (1s fade-in, 2s fade-out)', fil: 'Maglagay ng background music sa export (1s fade-in, 2s fade-out)' },
  bgmVolume: { zh: 'BGM 音量 {v}%', en: 'BGM volume {v}%', fil: 'Volume ng BGM {v}%' },
  stopPreview: { zh: '停止试听', en: 'Stop preview', fil: 'Itigil ang preview' },
  previewBgm: { zh: '试听当前 BGM', en: 'Preview current BGM', fil: 'I-preview ang kasalukuyang BGM' },
  uploadMyMusic: { zh: '上传我的音乐', en: 'Upload my music', fil: 'I-upload ang musika ko' },
  customBgmCurrent: { zh: '当前使用自定义音乐：{name}', en: 'Using custom music: {name}', fil: 'Gumagamit ng custom na musika: {name}' },
  backToBuiltin: { zh: '改回内置合成曲目', en: 'Back to built-in synthesized tracks', fil: 'Bumalik sa built-in synthesized track' },
  customBgmLoaded: { zh: '自定义 BGM「{name}」已载入（只在本机，不上传；重启应用后需重新选择）。', en: 'Custom BGM “{name}” loaded (on this device only, not uploaded; re-select after restarting the app).', fil: 'Na-load ang custom BGM na “{name}” (sa device lang na ito, hindi ina-upload; piliin ulit pagkatapos i-restart ang app).' },
  customBgmDecodeFailed: { zh: '自定义 BGM 解码失败，请换 MP3/WAV/M4A 文件重试。', en: 'Custom BGM decode failed — try an MP3/WAV/M4A file.', fil: 'Nabigo ang pag-decode ng custom BGM — sumubok ng MP3/WAV/M4A file.' },
  bgmNote: { zh: '内置曲目为程序合成（无版权素材）；自定义音乐只在本机解码使用，不上传。', en: 'Built-in tracks are program-synthesized (no copyrighted material); custom music is decoded only on this device, never uploaded.', fil: 'Program-synthesized ang built-in track (walang copyrighted na materyal); sa device lang na ito dine-decode ang custom na musika, hindi kailanman ina-upload.' },
  exportTitle: { zh: '导出成片', en: 'Export result', fil: 'I-export ang resulta' },
  summaryDuration: { zh: '成片时长：{dur}（{detail}）', en: 'Result duration: {dur} ({detail})', fil: 'Tagal ng resulta: {dur} ({detail})' },
  summaryKept: { zh: '保留 {n} 段', en: '{n} segments kept', fil: '{n} segment ang natira' },
  summaryWhole: { zh: '整条视频，未剪气口', en: 'whole video, no pause cut', fil: 'buong video, walang pagputol ng paghinto' },
  summarySubtitles: { zh: '字幕：{n} 条烧录进画面', en: 'Subtitles: {n} cues burned into the picture', fil: 'Subtitle: {n} cue ang bina-burn sa larawan' },
  summaryTitle: { zh: '标题：{detail}', en: 'Title: {detail}', fil: 'Pamagat: {detail}' },
  summaryBgm: { zh: 'BGM：{detail}', en: 'BGM: {detail}', fil: 'BGM: {detail}' },
  none: { zh: '无', en: 'None', fil: 'Wala' },
  bgmVolumeDetail: { zh: '音量 {v}%', en: 'volume {v}%', fil: 'volume {v}%' },
  summaryFormat: { zh: '导出格式：{format}', en: 'Export format: {format}', fil: 'Format ng export: {format}' },
  formatUnsupported: { zh: '此设备不支持 MediaRecorder，无法移动端导出（请用桌面版）', en: 'This device does not support MediaRecorder; mobile export unavailable (use the desktop app)', fil: 'Hindi sinusuportahan ng device na ito ang MediaRecorder; hindi available ang mobile export (gamitin ang desktop app)' },
  exportWarn: { zh: '实时渲染：导出耗时约等于成片时长，导出时请保持应用在前台、不要锁屏。画质上限短边 720 / 长边 1280；需要更高画质或本地 ASR 请用桌面版。', en: 'Real-time rendering: export takes about as long as the result; keep the app in the foreground and do not lock the screen. Quality caps at 720 short side / 1280 long side; use the desktop app for higher quality or local ASR.', fil: 'Real-time rendering: halos kasingtagal ng resulta ang export; panatilihin ang app sa foreground at huwag i-lock ang screen. Hanggang 720 short side / 1280 long side ang kalidad; gamitin ang desktop app para sa mas mataas na kalidad o local ASR.' },
  startExport: { zh: '开始导出', en: 'Start export', fil: 'Simulan ang export' },
  rendering: { zh: '正在渲染 {v}%…', en: 'Rendering {v}%…', fil: 'Nire-render {v}%…' },
  cancelExport: { zh: '取消导出', en: 'Cancel export', fil: 'Kanselahin ang export' },
  saveToDocuments: { zh: '保存到本机 Documents', en: 'Save to Documents on this device', fil: 'I-save sa Documents ng device na ito' },
  saveDownload: { zh: '保存/下载成片', en: 'Save/download result', fil: 'I-save/i-download ang resulta' },
  share: { zh: '分享', en: 'Share', fil: 'I-share' },
  exportDone: { zh: '导出完成：{format}，成片 {dur}，{size} MB。请点「保存到本机」或「分享」。', en: 'Export done: {format}, result {dur}, {size} MB. Tap “Save to this device” or “Share”.', fil: 'Tapos na ang export: {format}, resulta {dur}, {size} MB. I-tap ang “I-save sa device na ito” o “I-share”.' },
  savedNative: { zh: '已保存到 Documents：{uri}', en: 'Saved to Documents: {uri}', fil: 'Naka-save sa Documents: {uri}' },
  downloadStarted: { zh: '成片已开始下载。', en: 'Result download started.', fil: 'Nagsimula na ang pag-download ng resulta.' },
  resultFilePrefix: { zh: '口播成片', en: 'talking-video', fil: 'talking-video' },
  errImportFirst: { zh: '请先导入视频。', en: 'Import a video first.', fil: 'Mag-import muna ng video.' },
  errNoWebAudio: { zh: '此设备不支持 WebAudio，无法做气口检测。', en: 'This device does not support WebAudio; pause detection unavailable.', fil: 'Hindi sinusuportahan ng device na ito ang WebAudio; hindi available ang pag-detect ng paghinto.' },
  errDecodeAudio: { zh: '音频解码失败：此设备/WebView 可能不支持该视频的音频编码（常见于 HEVC/特殊编码）。可改用桌面版检测，或先导入 SRT 后用「按字幕间隙检测」。', en: 'Audio decode failed: this device/WebView may not support the video’s audio codec (common with HEVC/exotic codecs). Use the desktop app, or import an SRT and use “Detect by subtitle gaps”.', fil: 'Nabigo ang pag-decode ng audio: baka hindi sinusuportahan ng device/WebView na ito ang audio codec ng video (karaniwan sa HEVC/kakaibang codec). Gamitin ang desktop app, o mag-import ng SRT at gamitin ang “I-detect ayon sa puwang ng subtitle”.' },
  errNoWebAudioBgm: { zh: '此设备不支持 WebAudio，无法试听 BGM。', en: 'This device does not support WebAudio; BGM preview unavailable.', fil: 'Hindi sinusuportahan ng device na ito ang WebAudio; hindi available ang preview ng BGM.' },
  errNoWebAudioPlain: { zh: '此设备不支持 WebAudio。', en: 'This device does not support WebAudio.', fil: 'Hindi sinusuportahan ng device na ito ang WebAudio.' },
  errBgmInvalid: { zh: '音频文件不合规', en: 'Audio file not acceptable', fil: 'Hindi katanggap-tanggap ang audio file' },
  // ---- v0.7.3: drag-drop / denoise / draft-apply / export difference ----
  dropHint: { zh: '也可以把视频文件拖到预览区导入（平板/浏览器）；手机上请点「导入视频」。', en: 'You can also drag a video file onto the preview to import (tablet/browser); on phones tap “Import video”.', fil: 'Puwede mo ring i-drag ang video file sa preview para mag-import (tablet/browser); sa telepono i-tap ang “Mag-import ng video”.' },
  dropNotVideo: { zh: '⚠ 不是视频文件，已拒绝导入：{names}。请拖入 MP4 / MOV / WebM / MKV 等视频。', en: '⚠ Not a video file — import refused: {names}. Please drop an MP4 / MOV / WebM / MKV video.', fil: '⚠ Hindi video file — tinanggihan ang pag-import: {names}. Mag-drop ng MP4 / MOV / WebM / MKV na video.' },
  draftDirty: { zh: '● 有未应用的修改，点「应用」后才生效。', en: '● Unapplied changes — tap Apply to take effect.', fil: '● May hindi pa nailapat na pagbabago — i-tap ang Ilapat para umepekto.' },
  draftApplied: { zh: '✅ 已应用，可撤销。', en: '✅ Applied — undoable.', fil: '✅ Nailapat — puwedeng i-undo.' },
  undoBtn: { zh: '撤销', en: 'Undo', fil: 'I-undo' },
  qikouPreview: { zh: '预计剪掉 {n} 段停顿 · 省时 {sec} 秒 · 剪后 {dur}（原 {orig}）。点「应用气口剪辑」才真正剪。', en: 'Will cut {n} pauses · saves {sec}s · result {dur} (from {orig}). Tap “Apply pause cuts” to actually cut.', fil: 'Puputulin ang {n} paghinto · makakatipid ng {sec}s · resulta {dur} (mula {orig}). I-tap ang “Ilapat ang pagputol” para talagang putulin.' },
  qikouApply: { zh: '应用气口剪辑', en: 'Apply pause cuts', fil: 'Ilapat ang pagputol ng paghinto' },
  denoiseTitle: { zh: '🔇 人声降噪', en: '🔇 Voice denoise', fil: '🔇 Pag-alis ng ingay sa boses' },
  denoiseNote: { zh: '手机端用 WebAudio 实时链（高通、50/60Hz 电流声陷波、噪声门、人声均衡、压缩），预览与导出同步生效；与桌面版不同：桌面 MP4 走 FFmpeg 频谱降噪+响度统一，效果更强。风扇/电流/底噪这类稳定噪声去除效果好；动物叫、关门声、旁人说话只能减弱、无法完全消除。', en: 'Mobile uses a real-time WebAudio chain (high-pass, 50/60Hz hum notches, noise gate, voice EQ, compression) for both preview and export. Unlike desktop: desktop MP4 runs FFmpeg spectral denoise + loudness normalization and is stronger. Steady noise (fan/hum/hiss) is reduced well; sudden sounds (animal calls, doors, other voices) can only be reduced, not erased.', fil: 'Gumagamit ang mobile ng real-time WebAudio chain (high-pass, 50/60Hz hum notch, noise gate, voice EQ, compression) para sa preview at export. Iba sa desktop: FFmpeg spectral denoise + loudness normalization ang desktop MP4 at mas malakas ito. Mahusay na nababawasan ang steady noise (bentilador/hum/hiss); ang biglaang tunog (sigaw ng hayop, pinto, ibang boses) ay mababawasan lang, hindi mabubura.' },
  denoiseLight: { zh: '轻', en: 'Light', fil: 'Mahina' },
  denoiseStandard: { zh: '标准', en: 'Standard', fil: 'Karaniwan' },
  denoiseStrong: { zh: '强力', en: 'Strong', fil: 'Malakas' },
  denoiseStrength: { zh: '强度微调 {v}%', en: 'Fine strength {v}%', fil: 'Pinong lakas {v}%' },
  denoiseABOriginal: { zh: '原声', en: 'Original', fil: 'Orihinal' },
  denoiseABProcessed: { zh: '处理后', en: 'Processed', fil: 'Naproseso' },
  denoiseApply: { zh: '应用降噪', en: 'Apply denoise', fil: 'Ilapat ang denoise' },
  volumeStabilize: { zh: '音量稳定（句间音量拉平，默认开）', en: 'Volume stabilize (level sentence loudness, on by default)', fil: 'Volume stabilize (pantayin ang lakas ng bawat pangungusap, naka-on bilang default)' },
  volumeStabilizeNote: { zh: '剪掉气口后大小声句子拉到接近响度，不再忽高忽低；预览和导出都生效。', en: 'After pause cuts, quiet and loud sentences are leveled to a similar loudness; applies to preview and export.', fil: 'Pagkatapos putulin ang paghinto, pinapantay ang mahina at malakas na pangungusap; gumagana sa preview at export.' },
  denoiseOff: { zh: '关闭已应用的降噪', en: 'Turn off applied denoise', fil: 'Patayin ang nailapat na denoise' },
  denoiseAppliedState: { zh: '✅ 降噪已应用，导出会带上，可撤销。', en: '✅ Denoise applied — included in export, undoable.', fil: '✅ Nailapat ang denoise — kasama sa export, puwedeng i-undo.' },
  exportDiffNote: { zh: '手机导出是实时渲染（耗时≈成片时长，格式取决于设备支持的 WebM/MP4）；桌面版 MP4 是 FFmpeg 快速导出，含强力降噪与字幕烧录。要更快/更强降噪请用桌面版。', en: 'Mobile export renders in real time (takes about the video length; WebM/MP4 depends on device support). Desktop MP4 is a fast FFmpeg export with strong denoise and burned subtitles. Use desktop for speed and stronger denoise.', fil: 'Real-time ang mobile export render (halos kasinghaba ng video; WebM/MP4 depende sa suporta ng device). Mabilis na FFmpeg export ang desktop MP4 na may malakas na denoise at naka-burn na subtitle. Gamitin ang desktop para sa bilis at mas malakas na denoise.' },
  reviewTitle: { zh: '🎬 审片预览', en: '🎬 Review preview', fil: '🎬 Preview ng pagsusuri' },
  reviewEnter: { zh: '审片', en: 'Review', fil: 'Suriin' },
  reviewExit: { zh: '退出审片', en: 'Exit review', fil: 'Lumabas sa review' },
  reviewPass: { zh: '✅ 通过（保留并下一段）', en: '✅ Pass (keep, next segment)', fil: '✅ Pasa (panatilihin, susunod)' },
  reviewFail: { zh: '❌ 不通过（关掉这一段）', en: '❌ Fail (disable this segment)', fil: '❌ Bagsak (i-off ang segment na ito)' },
  reviewSegment: { zh: '第 {n}/{total} 段', en: 'Segment {n}/{total}', fil: 'Bahagi {n}/{total}' },
  reviewNote: { zh: '审片播放裁切后效果（自动跳过被剪段，含未应用的检测结果）。倍速 0.5/1/1.5/2/4×，逐段通过/不通过。批量 MP4 与 FFmpeg 强力降噪为桌面版功能，手机版导出为实时渲染。', en: 'Review plays the cut result (skipping removed parts, including unapplied detection). Speeds 0.5/1/1.5/2/4×, pass/fail per segment. Batch MP4 and FFmpeg strong denoise are desktop features; mobile export renders in real time.', fil: 'Ipinapalabas ng review ang resulta ng pagputol (nilalaktawan ang inalis, kasama ang hindi pa nailalapat na detection). Bilis 0.5/1/1.5/2/4×, pasa/bagsak bawat bahagi. Desktop feature ang batch MP4 at FFmpeg strong denoise; real-time render ang mobile export.' },
  retakeTitle: { zh: '🔁 重说删除', en: '🔁 Retake removal', fil: '🔁 Pag-alis ng retake' },
  retakeNote: { zh: '按字幕检测重复句/句首重复/说一半重来，勾选确认后关掉对应段（不自动删）。没有字幕时先导入 SRT（桌面版识别生成）。', en: 'Detects repeated sentences / start repeats / restarts from subtitles; tick and confirm to disable those parts (never auto-deleted). Without subtitles, import an SRT first (generated by desktop transcription).', fil: 'Nakikita ang inulit na pangungusap / ulit sa simula / restart mula sa subtitle; lagyan ng check at kumpirmahin para i-off ang mga bahaging iyon (hindi awtomatikong binubura). Kung walang subtitle, mag-import muna ng SRT (mula sa desktop transcription).' },
  retakeDetect: { zh: '检测重说', en: 'Detect retakes', fil: 'Hanapin ang retake' },
  retakeNone: { zh: '没有检测到重说段。', en: 'No retakes detected.', fil: 'Walang nakitang retake.' },
  retakeNeedCues: { zh: '还没有字幕，无法检测重说（不会假装能检）。先导入 SRT。', en: 'No subtitles yet, so retakes cannot be detected. Import an SRT first.', fil: 'Wala pang subtitle, kaya hindi makikita ang retake. Mag-import muna ng SRT.' },
  retakeApply: { zh: '✂️ 关掉勾选的重说段（{n}）', en: '✂️ Disable ticked retakes ({n})', fil: '✂️ I-off ang naka-check na retake ({n})' },
  retakeApplied: { zh: '已关掉 {n} 处重说段，预览与导出都会跳过。', en: 'Disabled {n} retake(s); preview and export will skip them.', fil: 'Na-off ang {n} retake; lalaktawan ito ng preview at export.' },
  denoiseStats: { zh: '底噪 {noiseBefore} → 约 {noiseAfter} dB · 人声 {loud} dB · 平均响度 {mean} dB（处理后为按参数估算）', en: 'Noise floor {noiseBefore} → ~{noiseAfter} dB · voice {loud} dB · mean {mean} dB (processed estimated from settings)', fil: 'Noise floor {noiseBefore} → ~{noiseAfter} dB · boses {loud} dB · mean {mean} dB (tantya ang processed)' },
} as const;

export type I18nKey = keyof typeof STRINGS;
export type TFunc = (key: I18nKey, params?: Record<string, string | number>) => string;

export function translate(lang: UiLang, key: I18nKey, params?: Record<string, string | number>): string {
  let s: string = STRINGS[key][lang === 'zh-CN' ? 'zh' : lang === 'fil' ? 'fil' : 'en'];
  if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
  return s;
}
export const tFor = (lang: UiLang): TFunc => (key, params) => translate(lang, key, params);

export function loadUiLang(): UiLang {
  try {
    const v = localStorage.getItem(UI_LANG_KEY);
    return v === 'en' || v === 'fil' ? v : 'zh-CN';
  } catch { return 'zh-CN'; }
}
export function saveUiLang(lang: UiLang) {
  try { localStorage.setItem(UI_LANG_KEY, lang); } catch { /* private mode */ }
}

/** Pick a trilingual content label (BGM track / title style / mood). */
export function pickLabel(
  lang: UiLang,
  o: { labelZh?: string; labelEn?: string; labelFil?: string; nameZh?: string; nameEn?: string; nameFil?: string },
): string {
  if (lang === 'zh-CN') return o.labelZh ?? o.nameZh ?? '';
  if (lang === 'fil') return o.labelFil ?? o.nameFil ?? o.labelEn ?? o.nameEn ?? '';
  return o.labelEn ?? o.nameEn ?? '';
}

/**
 * Localize known Chinese error messages thrown by mobile lib modules
 * (exporter / bgm validation / saveFile). Unknown messages pass through
 * verbatim (honest errors, never swallowed). Chinese mode passes through.
 */
const ERROR_RULES: [RegExp, string, string][] = [
  [/^请先导入视频。$/, 'Import a video first.', 'Mag-import muna ng video.'],
  [/等待视频(.+)超时/, 'Timed out waiting for the video ($1).', 'Na-time out sa paghihintay sa video ($1).'],
  [/视频加载失败/, 'Video failed to load; the format may not be supported on this device.', 'Nabigong ma-load ang video; baka hindi suportado ang format sa device na ito.'],
  [/不支持 MediaRecorder/, 'This device/WebView does not support MediaRecorder recording; mobile export unavailable. Use the desktop app, or update the system WebView and retry.', 'Hindi sinusuportahan ng device/WebView na ito ang MediaRecorder recording; hindi available ang mobile export. Gamitin ang desktop app, o i-update ang system WebView at subukan ulit.'],
  [/没有可导出的保留段/, 'No kept segments to export: import a video first, or enable at least one segment in the pause list.', 'Walang natira na segment na ie-export: mag-import muna ng video, o i-enable ang kahit isang segment sa listahan ng paghinto.'],
  [/保留段总时长太短/, 'Kept segments are too short in total to export.', 'Masyadong maikli ang kabuuang natira na segment para i-export.'],
  [/读不到视频画面尺寸/, 'Cannot read the video frame size; the format may not be supported on this device (e.g. HEVC in some Android WebViews). Try an MP4/H.264 video.', 'Hindi mabasa ang laki ng frame ng video; baka hindi suportado ang format sa device na ito (hal. HEVC sa ilang Android WebView). Sumubok ng MP4/H.264 na video.'],
  [/无法创建画布/, 'Cannot create a canvas; export failed.', 'Hindi makagawa ng canvas; nabigo ang export.'],
  [/不支持 canvas\.captureStream/, 'This device/WebView does not support canvas.captureStream; mobile export unavailable. Use the desktop app.', 'Hindi sinusuportahan ng device/WebView na ito ang canvas.captureStream; hindi available ang mobile export. Gamitin ang desktop app.'],
  [/不支持 WebAudio，无法混音导出/, 'This device does not support WebAudio; cannot mix audio for export.', 'Hindi sinusuportahan ng device na ito ang WebAudio; hindi mai-mix ang audio para sa export.'],
  [/无法接入视频音轨/, 'Cannot tap the video audio track (may be cross-origin or format-limited); export failed.', 'Hindi ma-tap ang audio track ng video (baka cross-origin o limitado ang format); nabigo ang export.'],
  [/无法启动录制（(.+)）：(.+)/, 'Cannot start recording ($1): $2', 'Hindi masimulan ang recording ($1): $2'],
  [/导出已取消/, 'Export cancelled.', 'Kinansela ang export.'],
  [/导出结果为空文件/, 'Export produced an empty file and was discarded. Retry, or use the desktop app.', 'Walang laman na file ang nalikha ng export at itinapon ito. Subukan ulit, o gamitin ang desktop app.'],
  [/不支持的音频格式，仅支持 (.+)/, 'Unsupported audio format; only $1 are supported.', 'Hindi suportadong audio format; $1 lang ang suportado.'],
  [/文件为空或大小无效/, 'File is empty or has an invalid size.', 'Walang laman ang file o hindi wasto ang laki.'],
  [/文件超过 50MB 上限（当前 (.+)）/, 'File exceeds the 50MB limit (currently $1).', 'Lampas ang file sa 50MB limit (kasalukuyang $1).'],
  [/此浏览器不支持文件分享/, 'This browser does not support file sharing; use the Save/Download button.', 'Hindi suportado ng browser na ito ang file sharing; gamitin ang Save/Download button.'],
  [/读取导出文件失败/, 'Failed to read the exported file.', 'Nabigong basahin ang na-export na file.'],
];

export function localizeError(lang: UiLang, msg: string): string {
  if (lang === 'zh-CN' || !msg) return msg;
  for (const [re, en, fil] of ERROR_RULES) {
    const m = msg.match(re);
    if (m) {
      let out = lang === 'fil' ? fil : en;
      m.forEach((g, i) => { if (i > 0) out = out.split(`$${i}`).join(g); });
      return out;
    }
  }
  return msg;
}
