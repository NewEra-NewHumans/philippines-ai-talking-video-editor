import { useEffect, useMemo, useRef, useState } from 'react';
import type { Cue } from './lib/types';
import { fmt, uid } from './lib/types';
import {
  analyzeQikou, defaultQikou, detectSubtitleGaps, QIKOU_PRESETS,
  type QikouSettings,
} from './lib/qikou';
import { analyzeSpeech, analyzeTone, applyAdaptive, recommendQikou } from './lib/adaptive';
import { cuesToSrt, parseSrt } from './lib/srt';
import {
  TITLE_CATEGORIES, TITLE_STYLES, drawTitle, fillTitleTopic,
  generateTitlesFromText, searchTitles,
} from './lib/titles';
import { BGM_TRACKS, bgmLoopSec, moodLabel, renderBgmSamples, validateBgmFile } from './lib/bgm';
import {
  buildKeptSegments, cueAtTime, downsampleMono, enabledSegments,
  mixToMono, nextKeptStart, totalDuration, wordsFromCues, type KeptSegment,
} from './lib/cuts';
import { detectExportFormat } from './lib/exportFormat';
import { exportVideo } from './lib/exporter';
import { isNative, saveBlob, saveText, shareBlob } from './lib/saveFile';
import { loadProject, saveProject } from './lib/storage';

type Tab = 'cut' | 'subtitle' | 'title' | 'bgm' | 'export';

const REASON_ZH: Record<string, string> = {
  'fast-pace': '语速较快，建议更紧的气口',
  'normal-pace': '语速正常',
  'slow-pace': '语速较慢，建议保留呼吸感',
  'strong-tone': '语气较强，降低底噪灵敏度',
  'soft-tone': '语气较柔，提高底噪灵敏度',
  'long-sentence-pauses': '句间停顿较长，已保护',
  'no-speech-data': '无字幕词时间，按默认推荐',
};

export default function App() {
  const initial = useMemo(loadProject, []);
  const [tab, setTab] = useState<Tab>('cut');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoName, setVideoName] = useState('');
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [skipCuts, setSkipCuts] = useState(true);
  const [cues, setCues] = useState<Cue[]>(initial.cues);
  const [qikou, setQikou] = useState<QikouSettings>(initial.qikou);
  const [segments, setSegments] = useState<KeptSegment[]>(initial.segments);
  const [analysis, setAnalysis] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [titleText, setTitleText] = useState(initial.titleText);
  const [titleStyleId, setTitleStyleId] = useState(initial.titleStyleId);
  const [titleYPct, setTitleYPct] = useState(initial.titleYPct);
  const [titleQuery, setTitleQuery] = useState('');
  const [titleCategory, setTitleCategory] = useState('');
  const [topic, setTopic] = useState('iyong pamilya');
  const [bgmId, setBgmId] = useState(initial.bgmId);
  const [bgmEnabled, setBgmEnabled] = useState(initial.bgmEnabled);
  const [bgmVolume, setBgmVolume] = useState(initial.bgmVolume);
  const [customBgmName, setCustomBgmName] = useState('');
  const [bgmPreviewing, setBgmPreviewing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [result, setResult] = useState<{ blob: Blob; url: string; filename: string; savedUri?: string } | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<File | null>(null);
  const samplesRef = useRef<{ samples: Float32Array; sampleRate: number } | null>(null);
  const titleCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewBoxRef = useRef<HTMLDivElement>(null);
  const bgmCtxRef = useRef<AudioContext | null>(null);
  const bgmSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const bgmGainRef = useRef<GainNode | null>(null);
  const customBgmBufferRef = useRef<AudioBuffer | null>(null);
  const cancelExportRef = useRef(false);

  const titleStyle = TITLE_STYLES.find(s => s.id === titleStyleId) ?? TITLE_STYLES[0];
  const bgmTrack = BGM_TRACKS.find(t => t.id === bgmId) ?? BGM_TRACKS[0];
  const kept = useMemo(() => enabledSegments(segments), [segments]);
  const exportSegments = kept.length ? kept : (duration > 0 ? [{ start: 0, end: duration }] : []);
  const exportDur = totalDuration(exportSegments);
  const currentCue = cueAtTime(cues, current);
  const exportFormat = useMemo(detectExportFormat, []);
  const titleResults = useMemo(
    () => searchTitles(titleQuery, titleCategory || undefined).slice(0, 60),
    [titleQuery, titleCategory],
  );
  const generatedTitles = useMemo(
    () => (cues.length ? generateTitlesFromText(cues.map(c => c.text).join(' ')) : []),
    [cues],
  );

  // 本地保存（不存视频本体）
  useEffect(() => {
    saveProject({
      cues, qikou, segments, titleText, titleStyleId, titleYPct,
      bgmId, bgmEnabled, bgmVolume,
    });
  }, [cues, qikou, segments, titleText, titleStyleId, titleYPct, bgmId, bgmEnabled, bgmVolume]);

  // 标题预览叠加（与导出同一 drawTitle，所见即所得）
  useEffect(() => {
    const canvas = titleCanvasRef.current;
    const box = previewBoxRef.current;
    if (!canvas || !box) return;
    const draw = () => {
      const w = box.clientWidth;
      const h = box.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);
      if (titleText.trim()) {
        const boxH = h * 0.16;
        const boxW = w * 0.94;
        drawTitle(ctx, titleText, titleStyle, {
          x: (w - boxW) / 2, y: (h * titleYPct) / 100 - boxH / 2, w: boxW, h: boxH,
        });
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(box);
    return () => ro.disconnect();
  }, [titleText, titleStyle, titleYPct, videoUrl]);

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  function onPickVideo(file: File | undefined) {
    if (!file) return;
    setError('');
    fileRef.current = file;
    samplesRef.current = null;
    setVideoName(file.name);
    setResult(null);
    setVideoUrl(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
    setNotice('视频已导入（只在本机内存中，不上传）。可先播放预览，再到「气口」检测停顿。');
  }

  function togglePlay() {
    const v = videoRef.current;
    if (!v || !videoUrl) return;
    if (v.paused) { void v.play().catch(fail); } else v.pause();
  }

  function onTimeUpdate() {
    const v = videoRef.current;
    if (!v) return;
    setCurrent(v.currentTime);
    if (skipCuts && kept.length && !v.paused) {
      const next = nextKeptStart(v.currentTime, kept);
      if (next !== null && next - v.currentTime > 0.05) v.currentTime = next;
    }
  }

  /** WebAudio 解码原视频音频 → 单声道 16kHz 样本（缓存）。 */
  async function decodeSamples(): Promise<{ samples: Float32Array; sampleRate: number }> {
    if (samplesRef.current) return samplesRef.current;
    const file = fileRef.current;
    if (!file) throw new Error('请先导入视频。');
    const AudioCtx = window.AudioContext
      || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) throw new Error('此设备不支持 WebAudio，无法做气口检测。');
    const ctx = new AudioCtx();
    try {
      const buf = await ctx.decodeAudioData(await file.arrayBuffer());
      const channels: Float32Array[] = [];
      for (let i = 0; i < buf.numberOfChannels; i++) channels.push(buf.getChannelData(i));
      const mono = mixToMono(channels);
      const samples = downsampleMono(mono, buf.sampleRate, 16000);
      const out = { samples, sampleRate: Math.min(16000, buf.sampleRate) };
      samplesRef.current = out;
      return out;
    } catch {
      throw new Error('音频解码失败：此设备/WebView 可能不支持该视频的音频编码（常见于 HEVC/特殊编码）。可改用桌面版检测，或先导入 SRT 后用「按字幕间隙检测」。');
    } finally {
      await ctx.close().catch(() => undefined);
    }
  }

  async function detectQikou() {
    setError(''); setBusy('正在解码音频并检测气口…');
    try {
      const { samples, sampleRate } = await decodeSamples();
      const a = analyzeQikou(samples, sampleRate, qikou, cues);
      setSegments(a.kept.map(s => ({ ...s, enabled: true })));
      setAnalysis(
        `原时长 ${fmt(a.durationSec)} → 剪后 ${fmt(a.keptSec)}，省 ${a.savedSec.toFixed(1)} 秒，`
        + `保留 ${a.kept.length} 段；底噪 ${a.noiseFloorDb.toFixed(1)} dB，阈值 ${a.thresholdDb.toFixed(1)} dB。`
        + (a.overcut ? ' 警告：剪掉超过 40%，可能阈值太高（背景音乐/音量大），请调低灵敏度或逐段检查。' : ''),
      );
      setNotice('气口检测完成。预览播放会自动跳过剪掉段，可逐段开关保留段。');
    } catch (e) { fail(e); } finally { setBusy(''); }
  }

  function detectBySubtitleGaps() {
    setError('');
    if (!cues.length) { setError('还没有字幕：请先在「字幕」页导入 SRT 或手动添加。'); return; }
    if (!duration) { setError('请先导入视频并等待时长读出。'); return; }
    const gaps = detectSubtitleGaps(cues, qikou.minPauseSec, qikou.breathingPaddingSec, duration);
    const keptSegs = buildKeptSegments(gaps, duration);
    setSegments(keptSegs);
    setAnalysis(`按字幕间隙检测：剪掉 ${gaps.length} 处长空白，保留 ${keptSegs.length} 段，`
      + `剪后 ${fmt(totalDuration(enabledSegments(keptSegs)))}。`);
  }

  async function applyAdaptiveQikou() {
    setError(''); setBusy('正在按语速/语气估算气口参数…');
    try {
      const words = wordsFromCues(cues);
      const speech = analyzeSpeech(words);
      let tone = null;
      if (fileRef.current) {
        const { samples, sampleRate } = await decodeSamples();
        tone = analyzeTone(samples, sampleRate, words);
      }
      const rec = recommendQikou(speech, tone);
      setQikou(prev => applyAdaptive(prev, rec));
      setAnalysis(
        `自适应推荐：最小停顿 ${rec.minPauseSec.toFixed(2)} 秒、留白 ${rec.breathingPaddingSec.toFixed(2)} 秒、`
        + `灵敏度 ${rec.noiseSensitivity}%（${rec.reasons.map(r => REASON_ZH[r] ?? r).join('；')}）。`
        + (words.length ? `语速约 ${Math.round(speech.wpm)} 词/分钟（由字幕时间估算，非 ASR 词时间）。` : '')
        + '点「检测气口」应用。',
      );
    } catch (e) { fail(e); } finally { setBusy(''); }
  }

  async function onPickSrt(file: File | undefined) {
    if (!file) return;
    setError('');
    try {
      const parsed = parseSrt(await file.text());
      if (!parsed.length) throw new Error('没有解析到字幕条，请确认是 SRT 格式文件。');
      setCues(parsed);
      setNotice(`已导入 ${parsed.length} 条字幕（原视频时间）。`);
    } catch (e) { fail(e); }
  }

  async function exportSrt() {
    setError('');
    if (!cues.length) { setError('还没有字幕可导出。'); return; }
    try {
      const saved = await saveText(cuesToSrt(cues), 'subtitles.srt');
      setNotice(saved.kind === 'native-file'
        ? `字幕已保存到 Documents：${saved.uri}` : '字幕 SRT 已下载。');
    } catch (e) { fail(e); }
  }

  function addCue() {
    const start = Math.max(0, current);
    setCues(prev => [...prev, { id: uid(), start, end: start + 2, text: '新字幕' }]
      .sort((a, b) => a.start - b.start));
  }

  function patchCue(id: string, patch: Partial<Cue>) {
    setCues(prev => prev.map(c => (c.id === id ? { ...c, ...patch } : c))
      .sort((a, b) => a.start - b.start));
  }

  function stopBgmPreview() {
    try { bgmSourceRef.current?.stop(); } catch { /* ignore */ }
    bgmSourceRef.current = null;
    setBgmPreviewing(false);
  }

  async function toggleBgmPreview() {
    setError('');
    if (bgmPreviewing) { stopBgmPreview(); return; }
    try {
      const AudioCtx = window.AudioContext
        || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error('此设备不支持 WebAudio，无法试听 BGM。');
      const ctx = bgmCtxRef.current ?? new AudioCtx();
      bgmCtxRef.current = ctx;
      await ctx.resume();
      let buffer = customBgmBufferRef.current;
      if (!buffer) {
        const loopSec = bgmLoopSec(bgmTrack);
        const samples = renderBgmSamples(bgmTrack, loopSec, 22050, false);
        buffer = ctx.createBuffer(1, samples.length, 22050);
        buffer.copyToChannel(samples, 0);
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = bgmVolume;
      source.connect(gain).connect(ctx.destination);
      source.start();
      bgmSourceRef.current = source;
      bgmGainRef.current = gain;
      setBgmPreviewing(true);
    } catch (e) { fail(e); }
  }

  useEffect(() => {
    if (bgmGainRef.current) bgmGainRef.current.gain.value = bgmVolume;
  }, [bgmVolume]);

  async function onPickCustomBgm(file: File | undefined) {
    if (!file) return;
    setError('');
    const check = validateBgmFile(file.name, file.size);
    if (!check.ok) { setError(check.reason ?? '音频文件不合规'); return; }
    try {
      const AudioCtx = window.AudioContext
        || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error('此设备不支持 WebAudio。');
      const ctx = bgmCtxRef.current ?? new AudioCtx();
      bgmCtxRef.current = ctx;
      customBgmBufferRef.current = await ctx.decodeAudioData(await file.arrayBuffer());
      setCustomBgmName(file.name);
      setBgmEnabled(true);
      stopBgmPreview();
      setNotice(`自定义 BGM「${file.name}」已载入（只在本机，不上传；重启应用后需重新选择）。`);
    } catch {
      setError('自定义 BGM 解码失败，请换 MP3/WAV/M4A 文件重试。');
    }
  }

  async function doExport() {
    setError(''); setNotice('');
    if (!videoUrl || !duration) { setError('请先导入视频。'); return; }
    stopBgmPreview();
    videoRef.current?.pause();
    cancelExportRef.current = false;
    setExporting(true);
    setExportProgress(0);
    setResult(null);
    try {
      const out = await exportVideo({
        videoUrl,
        segments: exportSegments,
        cues,
        titleText,
        titleStyle: titleText.trim() ? titleStyle : null,
        titleYPct,
        bgmTrack: bgmEnabled && !customBgmBufferRef.current ? bgmTrack : null,
        bgmBuffer: bgmEnabled ? customBgmBufferRef.current : null,
        bgmVolume,
        onProgress: setExportProgress,
        isCancelled: () => cancelExportRef.current,
      });
      const filename = `口播成片-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${out.format.ext}`;
      setResult({ blob: out.blob, url: URL.createObjectURL(out.blob), filename });
      setNotice(`导出完成：${out.format.label}，成片 ${fmt(out.durationSec)}，`
        + `${(out.blob.size / 1024 / 1024).toFixed(1)} MB。请点「保存到本机」或「分享」。`);
    } catch (e) { fail(e); } finally { setExporting(false); }
  }

  async function saveResult() {
    if (!result) return;
    setError('');
    try {
      const saved = await saveBlob(result.blob, result.filename);
      setResult({ ...result, savedUri: saved.uri });
      setNotice(saved.kind === 'native-file'
        ? `已保存到 Documents：${saved.uri}` : '成片已开始下载。');
    } catch (e) { fail(e); }
  }

  async function shareResult() {
    if (!result) return;
    setError('');
    try {
      await shareBlob(result.blob, result.filename, result.savedUri);
    } catch (e) { fail(e); }
  }

  return (
    <div className="app">
      <header>
        <h1>菲律宾AI真人口播剪辑</h1>
        <span className="badge">移动版 v0.7.1 · 纯本地</span>
      </header>

      <section className="previewCard">
        <div className="previewBox" ref={previewBoxRef}>
          {videoUrl ? (
            <video
              ref={videoRef}
              src={videoUrl}
              playsInline
              onLoadedMetadata={e => setDuration(e.currentTarget.duration || 0)}
              onTimeUpdate={onTimeUpdate}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onClick={togglePlay}
            />
          ) : (
            <div className="emptyPreview">
              <p>还没有视频</p>
              <p className="muted">导入手机里的口播视频开始剪辑。视频只在本机处理，不上传云端。</p>
            </div>
          )}
          <canvas ref={titleCanvasRef} className="titleOverlay" />
          {currentCue && <div className="subtitleOverlay">{currentCue.text}</div>}
        </div>
        <div className="controls">
          <label className="btn primary">
            导入视频
            <input type="file" accept="video/*" hidden
              onChange={e => { onPickVideo(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <button className="btn" onClick={togglePlay} disabled={!videoUrl}>
            {playing ? '暂停' : '播放'}
          </button>
          <span className="time">{fmt(current)} / {fmt(duration)}</span>
        </div>
        <input
          type="range" min={0} max={Math.max(0.01, duration)} step={0.01} value={current}
          disabled={!videoUrl}
          onChange={e => {
            const v = videoRef.current;
            const t = Number(e.target.value);
            if (v) v.currentTime = t;
            setCurrent(t);
          }}
        />
        {videoName && <p className="muted small">当前视频：{videoName}（重启应用后需重新导入；字幕/标题/剪切设置已本地保存）</p>}
        <label className="check">
          <input type="checkbox" checked={skipCuts} onChange={e => setSkipCuts(e.target.checked)} />
          预览时自动跳过剪掉的气口段
        </label>
      </section>

      {busy && <p className="notice">{busy}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      <main>
        {tab === 'cut' && (
          <section className="card">
            <h2>气口剪切（去停顿）</h2>
            <div className="row">
              <button className="btn" onClick={() => setQikou({ ...qikou, ...QIKOU_PRESETS.gentle })}>温和</button>
              <button className="btn" onClick={() => setQikou({ ...qikou, ...QIKOU_PRESETS.standard })}>标准</button>
              <button className="btn" onClick={() => setQikou({ ...qikou, ...QIKOU_PRESETS.strong })}>强力</button>
              <button className="btn" onClick={applyAdaptiveQikou}>按语速自适应</button>
            </div>
            <label className="slider">最小停顿 {qikou.minPauseSec.toFixed(2)} 秒
              <input type="range" min={0.1} max={2} step={0.05} value={qikou.minPauseSec}
                onChange={e => setQikou({ ...qikou, minPauseSec: Number(e.target.value) })} />
            </label>
            <label className="slider">前后留白 {qikou.breathingPaddingSec.toFixed(2)} 秒
              <input type="range" min={0} max={0.6} step={0.01} value={qikou.breathingPaddingSec}
                onChange={e => setQikou({ ...qikou, breathingPaddingSec: Number(e.target.value) })} />
            </label>
            <label className="slider">底噪灵敏度 {qikou.noiseSensitivity}%
              <input type="range" min={0} max={100} step={1} value={qikou.noiseSensitivity}
                onChange={e => setQikou({ ...qikou, noiseSensitivity: Number(e.target.value) })} />
            </label>
            <label className="check">
              <input type="checkbox" checked={qikou.syncSubtitleGaps}
                onChange={e => setQikou({ ...qikou, syncSubtitleGaps: e.target.checked })} />
              同步剪除字幕间长空白
            </label>
            <div className="row">
              <button className="btn primary" onClick={detectQikou} disabled={!videoUrl}>检测气口</button>
              <button className="btn" onClick={detectBySubtitleGaps}>按字幕间隙检测</button>
              <button className="btn" onClick={() => { setSegments([]); setAnalysis(''); }}>清除剪切</button>
            </div>
            {analysis && <p className="muted">{analysis}</p>}
            {segments.length > 0 && (
              <>
                <p>保留段 {kept.length}/{segments.length} 段，剪后 {fmt(totalDuration(kept))}。关掉的段不会出现在成片里；点时间可预览该段。</p>
                <ul className="list">
                  {segments.map((s, i) => (
                    <li key={i} className={s.enabled ? '' : 'disabled'}>
                      <label className="check grow">
                        <input type="checkbox" checked={s.enabled}
                          onChange={e => setSegments(prev => prev.map((p, j) =>
                            j === i ? { ...p, enabled: e.target.checked } : p))} />
                        第 {i + 1} 段
                      </label>
                      <button className="link" onClick={() => {
                        const v = videoRef.current;
                        if (v) { v.currentTime = s.start; void v.play().catch(fail); }
                      }}>{fmt(s.start)} → {fmt(s.end)}（{(s.end - s.start).toFixed(1)}s）</button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {!segments.length && <p className="muted">尚未检测：导出时将保留整条视频。默认参数与桌面版一致（最小停顿 {defaultQikou().minPauseSec} 秒）。</p>}
          </section>
        )}

        {tab === 'subtitle' && (
          <section className="card">
            <h2>字幕</h2>
            <p className="warn">
              本地语音识别（ASR）：移动端待接入。手机端暂不做云端识别（避免上传与密钥存储）；
              替代路径：① 在桌面版用本地识别生成 SRT 后导入这里；② 手动添加/编辑字幕条。
            </p>
            <div className="row">
              <label className="btn">
                导入 SRT
                <input type="file" accept=".srt,text/plain" hidden
                  onChange={e => { void onPickSrt(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              <button className="btn" onClick={exportSrt}>导出 SRT</button>
              <button className="btn primary" onClick={addCue}>在当前时间加字幕</button>
            </div>
            <p className="muted">共 {cues.length} 条，时间是原视频时间；预览与导出会自动对应剪切后的画面。</p>
            <ul className="list cues">
              {cues.map(c => (
                <li key={c.id} className={currentCue?.id === c.id ? 'active' : ''}>
                  <div className="row">
                    <button className="link" onClick={() => {
                      const v = videoRef.current;
                      if (v) v.currentTime = c.start;
                    }}>{fmt(c.start)}</button>
                    <input type="number" step={0.1} min={0} value={c.start.toFixed(1)} aria-label="开始秒"
                      onChange={e => patchCue(c.id, { start: Math.max(0, Number(e.target.value) || 0) })} />
                    <span>→</span>
                    <input type="number" step={0.1} min={0} value={c.end.toFixed(1)} aria-label="结束秒"
                      onChange={e => patchCue(c.id, { end: Math.max(c.start, Number(e.target.value) || c.start) })} />
                    <button className="btn danger" onClick={() => setCues(prev => prev.filter(x => x.id !== c.id))}>删</button>
                  </div>
                  <textarea value={c.text} rows={2}
                    onChange={e => patchCue(c.id, { text: e.target.value })} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {tab === 'title' && (
          <section className="card">
            <h2>标题库（328 条 · 16 种花字）</h2>
            <input type="text" value={titleText} placeholder="标题文字（可直接编辑，显示在预览上方）"
              onChange={e => setTitleText(e.target.value)} />
            <label className="slider">标题纵向位置 {titleYPct}%
              <input type="range" min={6} max={55} step={1} value={titleYPct}
                onChange={e => setTitleYPct(Number(e.target.value))} />
            </label>
            <div className="row wrap">
              {TITLE_STYLES.map(s => (
                <button key={s.id}
                  className={`chip ${s.id === titleStyleId ? 'selected' : ''}`}
                  style={{ background: s.decoration === 'plain' ? '#222' : s.bannerColor, color: s.textColor }}
                  onClick={() => setTitleStyleId(s.id)}>
                  {s.nameZh}
                </button>
              ))}
            </div>
            {generatedTitles.length > 0 && (
              <>
                <h3>按字幕文案生成（本地规则）</h3>
                <ul className="list">
                  {generatedTitles.map((t, i) => (
                    <li key={i}>
                      <button className="link grow left" onClick={() => setTitleText(t.text)}>{t.text}</button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h3>从标题库挑选</h3>
            <div className="row">
              <input type="search" value={titleQuery} placeholder="搜索标题/分类，如 panalangin"
                onChange={e => setTitleQuery(e.target.value)} />
              <input type="text" value={topic} placeholder="{topic} 主题词"
                onChange={e => setTopic(e.target.value)} />
            </div>
            <div className="row wrap">
              <button className={`chip ${!titleCategory ? 'selected' : ''}`}
                onClick={() => setTitleCategory('')}>全部</button>
              {TITLE_CATEGORIES.map(c => (
                <button key={c} className={`chip ${c === titleCategory ? 'selected' : ''}`}
                  onClick={() => setTitleCategory(c)}>{c}</button>
              ))}
            </div>
            <ul className="list">
              {titleResults.map(item => (
                <li key={item.id}>
                  <button className="link grow left"
                    onClick={() => setTitleText(fillTitleTopic(item.text, topic))}>
                    {item.text}
                  </button>
                  <span className="muted small">{item.category}</span>
                </li>
              ))}
            </ul>
            <button className="btn" onClick={() => setTitleText('')}>清除标题</button>
          </section>
        )}

        {tab === 'bgm' && (
          <section className="card">
            <h2>背景音乐（本地合成）</h2>
            <label className="check">
              <input type="checkbox" checked={bgmEnabled}
                onChange={e => setBgmEnabled(e.target.checked)} />
              导出时铺背景音乐（淡入 1 秒、淡出 2 秒）
            </label>
            <label className="slider">BGM 音量 {Math.round(bgmVolume * 100)}%
              <input type="range" min={0} max={0.6} step={0.01} value={bgmVolume}
                onChange={e => setBgmVolume(Number(e.target.value))} />
            </label>
            <div className="row">
              <button className="btn primary" onClick={toggleBgmPreview}>
                {bgmPreviewing ? '停止试听' : '试听当前 BGM'}
              </button>
              <label className="btn">
                上传我的音乐
                <input type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg" hidden
                  onChange={e => { void onPickCustomBgm(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
            </div>
            {customBgmName && (
              <p>当前使用自定义音乐：{customBgmName}
                <button className="link" onClick={() => {
                  customBgmBufferRef.current = null;
                  setCustomBgmName('');
                  stopBgmPreview();
                }}>改回内置合成曲目</button>
              </p>
            )}
            <ul className="list">
              {BGM_TRACKS.map(t => (
                <li key={t.id} className={t.id === bgmId && !customBgmName ? 'active' : ''}>
                  <button className="link grow left" onClick={() => {
                    setBgmId(t.id);
                    setBgmEnabled(true);
                    customBgmBufferRef.current = null;
                    setCustomBgmName('');
                    stopBgmPreview();
                  }}>{t.labelZh}</button>
                  <span className="muted small">{moodLabel(t.mood)} · {t.bpm} BPM</span>
                </li>
              ))}
            </ul>
            <p className="muted">内置曲目为程序合成（无版权素材）；自定义音乐只在本机解码使用，不上传。</p>
          </section>
        )}

        {tab === 'export' && (
          <section className="card">
            <h2>导出成片</h2>
            <ul className="summary">
              <li>成片时长：{fmt(exportDur)}（{segments.length ? `保留 ${kept.length} 段` : '整条视频，未剪气口'}）</li>
              <li>字幕：{cues.length} 条烧录进画面</li>
              <li>标题：{titleText.trim() ? `「${titleText}」· ${titleStyle.nameZh}` : '无'}</li>
              <li>BGM：{bgmEnabled ? `${customBgmName || bgmTrack.labelZh} · 音量 ${Math.round(bgmVolume * 100)}%` : '无'}</li>
              <li>导出格式：{exportFormat ? exportFormat.label : '此设备不支持 MediaRecorder，无法移动端导出（请用桌面版）'}</li>
            </ul>
            <p className="warn">
              实时渲染：导出耗时约等于成片时长，导出时请保持应用在前台、不要锁屏。
              画质上限短边 720 / 长边 1280；需要更高画质或本地 ASR 请用桌面版。
            </p>
            {!exporting ? (
              <button className="btn primary big" onClick={doExport} disabled={!videoUrl || !exportFormat}>
                开始导出
              </button>
            ) : (
              <>
                <progress value={exportProgress} max={1} />
                <p>正在渲染 {Math.round(exportProgress * 100)}%…</p>
                <button className="btn danger" onClick={() => { cancelExportRef.current = true; }}>
                  取消导出
                </button>
              </>
            )}
            {result && (
              <div className="result">
                <video src={result.url} controls playsInline />
                <p className="muted small">{result.filename} · {(result.blob.size / 1024 / 1024).toFixed(1)} MB</p>
                <div className="row">
                  <button className="btn primary" onClick={saveResult}>
                    {isNative() ? '保存到本机 Documents' : '保存/下载成片'}
                  </button>
                  <button className="btn" onClick={shareResult}>分享</button>
                </div>
              </div>
            )}
          </section>
        )}
      </main>

      <nav className="tabbar">
        {([
          ['cut', '气口'], ['subtitle', '字幕'], ['title', '标题'],
          ['bgm', '音乐'], ['export', '导出'],
        ] as [Tab, string][]).map(([id, label]) => (
          <button key={id} className={tab === id ? 'selected' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
