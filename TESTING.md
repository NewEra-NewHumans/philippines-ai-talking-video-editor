# Testing — actual results (2026-12-14, Linux VM: Node v24.22.1, npm 10.9.4, FFmpeg 8.1.2, no GPU)

## Commands run
- `npm install --ignore-scripts --no-audit --no-fund` — succeeded (~89s; `--ignore-scripts` skips Electron binary download on this VM; on Windows run plain `npm install`).
- `npm test` (vitest) — **7/7 tests passed** in 780ms:
  - Silence detection finds a 1.5s gap in synthetic tone, keeps speech, padding respected.
  - Gentle preset keeps more audio than Aggressive.
  - No false silence in continuous tone.
  - SRT round-trip (timestamps + text), CRLF + multiline parsing.
  - FFmpeg command builder emits concat/scale/libx264; heuristic category from filename.
- `npm run build` (`tsc -b && vite build`) — **passed**. Output: `dist/index.html` 0.39 kB, CSS 4.25 kB, JS 184.05 kB (gzip 59.01 kB), built in 1.14s.
- `npm run preview` smoke test — served on port 4173, `curl` returned **HTTP 200**.
- Sample media generated with FFmpeg: `samples/sample-talking-with-silences.mp4` (8.0s, 720×1280, tone with silence at 2.0–3.5s and 5.5–6.5s) for manual silence-cut verification in the UI.

## Not tested / not claimed
- Electron desktop launch and Windows installer: **not built or tested** (no Windows in this environment). `electron/main.cjs` + electron-builder config are scaffolded.
- MP4/FFmpeg export: command builder unit-tested only; spawning bundled FFmpeg from Electron is pending.
- ASR transcription: no model connected; nothing to test. Browser dictation depends on the user's Chrome.
- WebM export: implemented via canvas.captureStream + MediaRecorder; needs a manual check in Chrome/Edge (headless VM has no browser session). Audio routing via MediaElementSource may fall back to video-only in some browsers — the UI says so when it happens.
- Long-video performance: audio decode is whole-file in memory; very long recordings may be slow (worker-based analysis is Phase 6).

---

# Phase 3 — ASR + subtitles (2026-12-14, same Linux VM, no GPU)

## Real local ASR verification (actually run, not simulated)
- Created `.venv-asr` (excluded from the source zip), `pip install faster-whisper edge-tts`
  → faster-whisper 1.2.1 installed successfully.
- Speech sample synthesis: edge-tts was **unreachable** from this VM
  (`speech.platform.bing.com` SSL error), so the sample was synthesized locally with
  **Piper TTS** (`en_US-amy-low`, an English voice reading a Taglish script — pronunciation of
  Tagalog words is therefore imperfect; this is disclosed wherever the sample is referenced).
  Script: “Kumusta kayo, welcome to my channel! Um, today pag-uusapan natin ang, ang sikreto
  ng mabilis na pag-edit ng video. Sobrang dali lang nito, promise. Kung gusto mong matuto,
  panoorin mo hanggang dulo.” → `samples/asr-sample-taglish.wav` (15.264s, 16kHz mono, 489KB).
- **First sidecar run failed** after the tiny-model download (~51s wall including download):
  `Transcription failed: open() got an unexpected keyword argument 'metadata_errors'` —
  PyAV 19.1.0 is incompatible with faster-whisper 1.2.1 decoding. Fixed by pinning
  `av==12.3.0` (now in `sidecar/requirements.txt` and all setup instructions).
- **Second run succeeded** (model cached): wall 4.84s, sidecar-reported runtime 4.01s for
  15.264s of audio on CPU int8 (≈3.8× realtime, tiny model, VAD on, Taglish prompt, auto language).
  - Detected language: **en, probability 0.9654** (mixed speech + English TTS voice).
  - Transcript: “Kumusta kayo, welcome to my channel! Um, today pag-uusapan natin ang ang
    sikreto and jimabli's napa get it angi video. Sobrang dali lang nito, promise. Kung gusto
    mong matuto, panorin mo hanging dulo.”
  - Errors are exactly where Taglish gets hard: “ng mabilis na pag-edit ng” garbled,
    “panoorin mo hanggang” → “panorin mo hanging”. Word timestamps + probabilities present
    for all 34 words; 2 segments with avg_logprob −0.2916 / no_speech_prob 0.084.
  - Full output saved to `samples/asr-sample-taglish.transcript.json`.
- Forced `--language tl` on the same sample was **worse** (English TTS voice):
  “Humas tokayo, welcome to my channel. Um, today, Pagusa Pan-Natin Ang, …” —
  evidence for keeping Taglish mode on auto-detect + bilingual prompt.
- `--check` verified: `{"ok": true, "python": "3.12.3", "fasterWhisper": "1.2.1", "cudaDevices": 0}`.

## Commands run (Phase 3)
- `npm test` (vitest) — **27/27 passed** (7 Phase 1/2 + 20 Phase 3):
  language-mode mapping (tl/en/Taglish-auto/experimental), WAV encoder header + 48k→16k
  resample, cloud verbose_json parsing fixture + invalid-response errors, cue splitting
  (punctuation / pause gap / max chars / no-words fallback), confidence flagging thresholds,
  EN+TL filler + phrase detection, repeat detection (incl. reduplication not flagged),
  long-pause merge, sentence-ending protection, cue merge/split/offset, and the suggestion
  pipeline + cue generation run against the **real** sample transcript JSON above
  (finds the planted “um” filler and “ang ang” repeat).
- `npm run build` (`tsc -b && vite build`) — **passed**: JS 205.26 kB (gzip 66.09 kB),
  CSS 4.45 kB, built in 1.23s.
- `npm run preview` smoke test — **HTTP 200**.
- `node --check electron/main.cjs` / `preload.cjs` — syntax OK.
  `python -m py_compile sidecar/asr_sidecar.py` — OK.

## Not tested / not claimed (Phase 3)
- Cloud ASR against a live paid endpoint: **not tested** (no API key available here).
  Request building, WAV extraction, response parsing, error surfacing and cancel are
  implemented and unit-tested with a fixture; Maria's key + endpoint are needed for a live check.
- Electron desktop launch + local ASR through the UI: **not tested** (headless Linux VM,
  Electron binary not installed). The sidecar itself is verified end-to-end from CLI;
  IPC spawn/progress/cancel code is syntax-checked only. First real check happens on Windows.
- Larger models (small/medium/large-v3) and CUDA path: not run here (no GPU; download sizes
  in README are the published approximate sizes). Tiny-model quality on synthetic English-voiced
  Taglish is **not** representative of small/large-v3 on real Filipino speech.
- Windows installer: still configured only, must be built/tested on Windows.

## Real-video ASR benchmark (2026-12-14)

Three real talking videos from Maria (3:01 / 2:35 / 1:54, 1080x1920) transcribed with
faster-whisper CPU int8, word timestamps + VAD, auto language detection, models
tiny/base/small. Speech turned out to be Tagalog (videos 1-2) and Spanish (video 3)
despite Chinese titles; all models detected the language correctly. Mean word
probability: tiny 0.51-0.81, base 0.68-0.86, small 0.81-0.90. Small is the first
model whose Tagalog output is usable as subtitles (proper nouns like Diyos/Biblia
still err); tiny is not usable. Runtime on this 4-CPU VM: tiny ~9-11x realtime,
base ~2-6x, small ~0.7-2.3x. Taglish prompt mode on video 2 (small) matched
auto-detect. Videos are tightly edited dubs: silence <1%, Standard-mode silence
removal would save <1s each. Full Chinese report + SRT/TXT deliverables in
~/workspace/your_files/philippines-ai-talking-video-editor/asr-benchmark/;
raw JSON/WAV/logs in benchmark/. No ground-truth script, so no WER claimed.

## v0.5.0 本地部署（2026-12-14）

- 单元测试 89/89 通过（含新增 local-only 14 项：网络白名单、免安装目录判定、
  模型目录、下载校验、磁盘空间）；`npm run build` 通过；Electron 主进程语法检查通过。
- sidecar 实测：`--check` 正常；`--model-dir` 指向不存在目录时明确报
  model-not-downloaded，不静默下载。Hugging Face API 核对：模型文件清单与
  `lfs.sha256` 字段已对齐（tiny model.bin 75,538,270 字节）。
- MediaPipe vision bundle + WASM + 两个 .tflite 已内置 `public/mediapipe`（约 19 MB），
  构建产物 dist/mediapipe 完整，离线加载。
- Linux 交叉构建实测：macOS ZIP arm64（125 MB）+ x64（129 MB）✅、
  Windows 免安装 portable exe（93 MB，signAndEditExecutable=false）✅；
  Windows NSIS 安装版 ❌（wine is required，本机无 wine）；
  macOS DMG ❌（dmg-builder 需 macOS 工具链）。
  交叉构建产物未签名、不含对应平台 ffmpeg/sidecar 二进制（需系统 Python），
  正式四产物请用 build-windows.bat / build-macos.sh / GitHub Actions 构建。

## v0.5.1 安全修复 + 依赖大版本升级（2026-12-14）

- 安全审核 14 项修复（见安全审核报告）：ffmpeg-export 只允许 ffmpeg 本体、
  网络守卫/云端 endpoint HTTPS/模型下载重定向校验、项目导入校验、
  Electron 硬化与 IPC sender 校验等；新增 security.test.ts。
- 依赖升级：Electron 33.4.11 → 44.12.2（次新稳定大版本，仍在支持期；
  registry 最新稳定为 45.7.0）、electron-builder 25.1.8 → 26.18.0、
  Vite 5.4.21 → 6.4.6（修复 dev server 漏洞）、vitest 2.1.9 → 3.2.7、
  @vitejs/plugin-react 4.3.x → 4.7.0；esbuild 随 Vite 升至 0.25.12。
- 验证：`npm test` 97/97 通过；`npm run build` 通过（vite 6.4.6）；
  `npm run preview` 冒烟 HTTP 200；Electron 44.12.2 二进制本机可运行
  （--version 正常），main.cjs/preload.cjs 语法检查通过。
  Electron GUI 未实机冒烟（待确认：Windows 免安装版导出/ASR 复测）。

## GitHub Release 自动发布（2026-12-14）

- workflow 新增 release job（needs windows+macos，ubuntu-latest，
  仅该 job `contents: write`，顶层仍 `contents: read`）：download-artifact
  两包后用 runner 预装的官方 `gh` CLI 创建/更新 Release，上传四种包
  （Win Setup exe、Win 免安装 exe、mac dmg arm64/x64、mac zip arm64/x64，
  通配收集，少于 4 个文件则失败）。
- 触发：push tag `v*` 用 tag 名；workflow_dispatch 新增 version input
  （默认 v0.5.1）。version 经 env 传入并校验 `^v[0-9]+\.[0-9]+\.[0-9]+$`，
  不拼进 run 脚本（防注入）。Release 已存在时 `gh release edit` 更新说明 +
  `gh release upload --clobber` 覆盖资产，不报错。
- Release 说明内嵌 workflow heredoc（中文：下载哪个包、未签名绕过、
  模型首次下载后离线、本地不上传、已知限制），不需额外同步说明文件。
- 本地验证：YAML 解析通过；抽出 release 脚本用 stub `gh` + 假产物模拟
  四场景——手动 v0.5.1 首次创建、重跑已存在 Release（edit+upload --clobber）、
  tag 推送、注入式 version 被拒（exit 1），参数拼装均正确。
  真实发布待 Maria 网页端同步 workflow 后 Run workflow 验证。

---

# v0.5.2 — model download fix (2026-12-15)

- Bug (reported from Windows portable v0.5.1): every Whisper model download
  failed after ~2.2 KB ("partially downloaded, resumable"). Root cause:
  Hugging Face now redirects `model.bin` to regional Xet CDN hosts
  (`us.aws.cdn.hf.co`), which were not in the download allowlist; only
  `config.json` (2249 bytes) downloaded before the redirect was refused.
  Reproduced locally with the old allowlist: `config.json OK 2249`,
  `model.bin FAILED: Refusing non-allowlisted download URL host: us.aws.cdn.hf.co`.
- Fix: `isModelDownloadHost()` strict suffix rule — `huggingface.co`/`hf.co`
  and subdomains only (lookalikes like `evilhuggingface.co`,
  `huggingface.co.evil.com` rejected, unit-tested), https still enforced.
  Corrupt/oversized `.part` files are discarded and re-downloaded; HTTP 416
  on resume restarts clean; size/SHA256 mismatch deletes the bad file.
  Model manager now shows the concrete failure reason per model row.
- Verified: real tiny model download with fixed logic — config.json 2249,
  model.bin 75,538,270 bytes via `us.aws.cdn.hf.co` redirect, tokenizer.json
  2,203,239, vocabulary.txt 459,861; all sizes match HF listing and
  model.bin SHA256 `dcb76c65…e6d1` matches the published LFS oid.
- `npm test` 98/98 passed; `npm run build` passed; `node --check electron/main.cjs` OK.

---

# v0.5.3 — Maria trial feedback fixes (2026-12-15)

Feedback (v0.5.1, no model): 气口 cut felt like nothing changed, subtitles
misaligned, no dynamic-zoom feel.

Diagnosis on her 3 benchmark videos (finished, BGM, tightly edited):
- Quick/Standard preset (-38 dB, 0.55s): video1 1 gap/0.32s, video2 0,
  video3 0 — material already tight, so "no change" was accurate.
- 气口 panel threshold mapping was unsafe on loud material: noise-floor
  estimate -37..-30 dB + sensitivity pushed threshold to -20..-18 dB,
  classifying speech as silence (would cut 13–97%). Fixed: threshold
  capped at -32 dB; analysis now reports 检出X段/预计省Y秒/剪后时长,
  few-gap hint + 强力剪辑 preset (0.35s/0.08s), >40% overcut warning.
  Re-measured with cap: standard 1/0/0 gaps (1.09/0/0s), strong
  44/5/3 gaps (14.89/1.37/0.98s); silence sample still 2 gaps/1.84s.
- Subtitle bugs fixed: Quick applySilenceCuts and suggestion cuts did not
  ripple-remap cues/items; second 气口 cut skipped timeline cues; ASR/SRT
  cues arriving after cuts stayed in source time; batch SRT not remapped;
  timeline cue track mispositioned after cut. All paths now ripple-remap
  (preview/export/SRT consistent), regression-tested.
- Dynamic zoom: was manual-only, source-time keyframes, never returned
  to base. Now AI Quick Edit defaults it ON (auto-generate on import:
  per-6s slow push 100→108% + loud-peak emphasis 115% returning to
  base), intensity slider + off switch; preview and WebM export share
  the same keyframe interpolation.
- `npm test` 107/107 (9 new regression tests); `npm run build` passed.

---

# v0.6.0 — P0+P1+P2 viral recipe / built-in assets / semantic B-roll + AI image layer

Goal: reach Maria's reference edited film look (265s→229s, yellow short
subtitles, ~17 B-roll switches, loudness/BGM, ~120% framing).

- P0 「爆款口播」one-click recipe (Quick tab, one undo step): strong 气口,
  120% base framing + dynamic zoom, yellow/black-outline 2–4-word short
  subtitles at ~70% height + white serif emphasis sentences, loudness
  target -16 (reference measured -26.6 LUFS; -16 is platform guidance,
  RMS-dBFS approximation), built-in BGM pad with ducking, split/full/card
  B-roll layouts (preview + WebM export consistent, placements audio mixed
  into export), rounded-card frame layout, cut-point transition+SFX
  suggestions (toggleable).
- P1 built-in assets, all procedural in `src/lib/viral.ts` (no copyrighted
  material, honestly labeled): 6 synthesized BGM loops (piano/pad/pluck),
  3 SFX (whoosh/pop/chime), 14 scene illustrations (SVG gradient + emoji,
  示意素材 not AI photos). Keyword/semantic semi-auto B-roll from cues.
- P2 semantic planning: expanded Tagalog/English theme lexicon + synonyms,
  local deterministic scoring, gap-controlled plan (~1 per 13.5s cap,
  8s min gap, 3–5s inserts, split/full alternating), per-spot edit/delete/
  layout-cycle, English image prompt per spot. AI image layer:
  OpenAI-compatible /images/generations, user key in localStorage, default
  OFF with upload warning (same privacy treatment as cloud ASR); no key =
  待接入 + built-in fallback, never faked. Generated image joins media
  library and the insertion point. Imported-project remote image URLs are
  stripped (no phone-home), built-in assetId survives.

Acceptance on Maria's original video (265.0s, small-model transcript
tl 0.989, 537 words — same as reference analysis), real pipeline code:
- Recipe parameters measured, not guessed: 0.4s/0.08s/75% over-cuts to
  199.9s; shipped recipe 0.4s/0.15s/65% → kept 226.3s (reference 228.8s),
  saved 38.7s, 96 cuts, threshold -33.5dB; kept-audio silence check
  (-40dB, ≥0.5s) = 1 segment / 1.1s (reference: 1 segment / 0.6s).
- Subtitles: 100 cues → 257 short cues (256 viral ≤4 words, 1 emphasis).
- Semantic B-roll plan: 14 inserts (reference 17 switches incl. card
  segments), themes phone×3 love×4 work×2 night×2 home/nature/church×1,
  split/full alternating.
- Image API: mock-tested request construction, b64/url parsing, HTTP and
  provider error handling, off/no-key/non-https refusal. No real key —
  live generation NOT tested （待接入 until Maria configures her API).
- `npm test` 117/117 (10 new viral tests); `npm run build` passed.

## v0.6.2 (2026-12-15) — close-window crash fix

- Maria: closing v0.6.1 during/after model download popped main-process `TypeError: Object has been destroyed` at WebContents.send (download stream callback).
- Fix: all progress sends go through `safeSend` (isDestroyed check + try/catch, electron/ipc-guard.cjs); window close / before-quit aborts in-flight model downloads (req/res/write stream destroyed, .part kept for resume) and kills ASR/ffmpeg child processes.
- Regression tests tests/ipc-guard-062.test.ts (destroyed sender, throwing send, abort destroys streams).

## v0.6.1 (2026-12-15) — Maria playback/ASR emergency fix
- Report: Windows v0.6.0, imported video shows picture but does not play
  (button stuck on Pause, time only moves by scrubbing, no sound); medium
  model downloaded+verified but no transcript.
- Confirmed code defects: (1) togglePlay set playing=true optimistically and
  ignored the v.play() promise rejection — UI/element state desync, silent
  freeze; (2) audio-enhance graph hijacked the media element into WebAudio
  even when disabled (setAudioFx), a suspended AudioContext then silences
  preview; (3) ASR device=auto picks CUDA whenever an NVIDIA GPU exists, but
  the bundled sidecar lacks cuBLAS/cuDNN DLLs on typical Windows installs, so
  load/transcribe failed with no CPU fallback; (4) selected model (default
  small) missing while medium downloaded = hard failure.
- Fixes: safePlay with error notice + state reset; stall watchdog
  (src/lib/playback.ts) auto-recovers once via direct-audio replay, then
  pauses with clear error; one-click transcode-preview IPC (bundled ffmpeg,
  fixed args, H.264/AAC cache, original untouched) for incompatible codecs;
  audio graph only created when enhance on or export forces capture; volume
  slider unmutes; sidecar CUDA->CPU auto fallback in auto mode (lazy segment
  iteration consumed inside attempt so DLL errors are caught); renderer
  auto-switches to an installed model, clear no-model / empty-result errors.
- Verification: npm test 125/125 (8 new playback/model-pick), build passed,
  main/preload syntax ok. Sidecar CLI real runs: sample wav small/cpu ok;
  benchmark/video1.wav (3:01 Tagalog) small/auto full transcript ok (84.3s);
  explicit cuda failure now returns a clear actionable error. Transcode
  command verified locally: synthetic HEVC/AAC -> H.264/AAC preview.
- Not verified: Maria's exact file codec and Windows GUI playback (needs her
  machine); CUDA fallback path logic reviewed but no NVIDIA GPU here.

## v0.7.0 (2026-12-16) — BGM library / adaptive pause / subtitle alignment / title library
- Maria's four additions: (1) background-music library — built-in expanded
  6→14 procedural tracks by mood （宁静/励志/温暖/庄重/喜乐/夜晚/希望/祷告，
  minor voicing for solemn/night), audition, loop-under-whole-video,
  volume/fade/duck; custom uploads (mp3/wav/m4a/aac/ogg ≤50MB) persist in
  IndexedDB local library with category/tags/favorite/delete, restored on
  launch, mixed into export with loop + fade-out envelope. (2) Adaptive
  pause cut: speech pace (wpm/syllable rate, sentence vs intra pauses) +
  tone (dynamics, sentence-end drop) → recommended min-pause/padding/
  sensitivity (fast talker shorter padding, slow longer), shown in the
  Silence tab, applied to the 气口 panel, still manually adjustable.
  (3) Subtitle alignment: audit (overlap/crowded/too-long/too-short,
  health score), one-click fix (de-overlap, min gap/duration, split long
  by word timings), speech-onset offset detection + correction, ripple
  remap keeps titles aligned too, pre-export audit warning.
  (4) Title library: local-rule candidates from transcript (question/
  number/warning/promise/testimony/command/verse), 240+ built-in
  Tagalog title templates in 8 categories with search, 12+ display-type
  styles (outlined multi-line, keyword highlight, banner/ribbon/cloud/
  flame/bible/rays decorations), placed titles preview on stage and burn
  into export; AI title generation labeled 待接入 (own API key, off).
- Adaptive benchmark on Maria's 3 real videos (Whisper small words):
  video1 174.6 wpm fast → minPause 0.69s/padding 0.13s; video2 161.7 wpm
  → 0.74/0.14; video3 160.1 wpm → 0.75/0.14 (finished, tightly edited
  films; raw footage will read slower and get longer padding).
- `npm test` — **198/198 passed** (16 files; new bgm 16 + adaptive 22 +
  align + titles suites). `npm run build` passed (JS 437.12 kB / gzip
  144.06 kB). Preview smoke HTTP 200.
- Not tested: real-browser IndexedDB upload→restart restore, title
  burn-in visual check and BGM loop mix on Maria's Windows machine;
  workflow default version bumped to v0.7.0 (Maria syncs/runs release).
