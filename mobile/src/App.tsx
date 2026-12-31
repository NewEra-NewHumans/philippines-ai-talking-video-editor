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
import {
  loadUiLang, saveUiLang, tFor, pickLabel, localizeError, type UiLang,
} from './lib/i18n';
import { titleCategoryLabel } from './lib/titles';
import {
  buildDenoiseChain, classifyDrop, defaultDenoise, isDirty, isVideoFile,
  measureNoiseStats, denoiseParams,
  type DenoiseChain, type DenoiseSettings,
} from './lib/denoise';
import { detectRetakes, wordsFromCuesForRetake, type RetakeCandidate } from './lib/retake';
const REVIEW_SPEEDS = [0.5, 1, 1.5, 2, 4];

type Tab = 'cut' | 'subtitle' | 'title' | 'bgm' | 'export';

const REASON_KEYS: Record<string, Parameters<ReturnType<typeof tFor>>[0]> = {
  'fast-pace': 'reasonFast',
  'normal-pace': 'reasonNormal',
  'slow-pace': 'reasonSlow',
  'strong-tone': 'reasonStrong',
  'soft-tone': 'reasonSoft',
  'long-sentence-pauses': 'reasonLongPauses',
  'no-speech-data': 'reasonNoData',
};

export default function App() {
  const [lang, setLangState] = useState<UiLang>(loadUiLang);
  const t = tFor(lang);
  function setLang(l: UiLang) { setLangState(l); saveUiLang(l); }
  const initial = useMemo(loadProject, []);
  const [tab, setTab] = useState<Tab>('cut');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoName, setVideoName] = useState('');
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [skipCuts, setSkipCuts] = useState(true);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [reviewMode, setReviewMode] = useState(false);
  const [retakes, setRetakes] = useState<RetakeCandidate[]>([]);
  const [retakeChecked, setRetakeChecked] = useState<Set<string>>(new Set());
  const [retakeRan, setRetakeRan] = useState(false);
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
  const [dragOver, setDragOver] = useState(false);
  // v0.7.3 draft/apply: qikou = applied settings, qikouDraft = editing copy;
  // detection fills pendingSegments (preview), 应用 commits to segments.
  const [qikouDraft, setQikouDraft] = useState<QikouSettings>(initial.qikou);
  const [pendingSegments, setPendingSegments] = useState<KeptSegment[] | null>(null);
  const [qikouApplied, setQikouApplied] = useState(false);
  const qikouUndoRef = useRef<{ segments: KeptSegment[]; qikou: QikouSettings } | null>(null);
  const [denoiseDraft, setDenoiseDraft] = useState<DenoiseSettings>(defaultDenoise);
  const [denoiseApplied, setDenoiseApplied] = useState<DenoiseSettings>(defaultDenoise);
  const [abMode, setAbMode] = useState<'original' | 'processed'>('processed');
  const previewAudioRef = useRef<{ ctx: AudioContext; source: MediaElementAudioSourceNode; chain: DenoiseChain; el: HTMLVideoElement } | null>(null);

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

  const fail = (e: unknown) => setError(localizeError(lang, e instanceof Error ? e.message : String(e)));

  function onPickVideo(file: File | undefined) {
    if (!file) return;
    if (!isVideoFile(file.name, file.type)) {
      setError(t('dropNotVideo', { names: file.name }));
      return;
    }
    setError('');
    fileRef.current = file;
    samplesRef.current = null;
    setVideoName(file.name);
    setResult(null);
    setVideoUrl(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
    setNotice(t('videoImported'));
  }

  function handleDrop(files: FileList) {
    const { videos, rejected } = classifyDrop(Array.from(files));
    if (videos.length) {
      onPickVideo(videos[0]);
      if (rejected.length) setNotice(t('dropNotVideo', { names: rejected.map(f => f.name).join(', ') }));
    } else if (rejected.length) {
      setError(t('dropNotVideo', { names: rejected.map(f => f.name).join(', ') }));
    }
  }
  /** Preview denoise graph (created once per video element). */
  function ensurePreviewAudio() {
    const v = videoRef.current;
    if (!v) return;
    try {
      const existing = previewAudioRef.current;
      if (existing && existing.el === v) {
        const fx = abMode === 'processed' ? { ...denoiseDraft, enabled: true } : denoiseDraft;
        existing.chain.setSettings(fx);
        try { existing.source.disconnect(); } catch { /* noop */ }
        if (abMode === 'processed') {
          existing.source.connect(existing.chain.input);
          try { existing.chain.output.disconnect(); } catch { /* noop */ }
          existing.chain.output.connect(existing.ctx.destination);
        } else {
          existing.source.connect(existing.ctx.destination);
        }
        void existing.ctx.resume().catch(() => undefined);
        return;
      }
      const AudioCtx = window.AudioContext
        || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(v);
      const chain = buildDenoiseChain(ctx, denoiseDraft);
      previewAudioRef.current = { ctx, source, chain, el: v };
      if (abMode === 'processed') {
        source.connect(chain.input);
        chain.output.connect(ctx.destination);
      } else {
        source.connect(ctx.destination);
      }
      void ctx.resume().catch(() => undefined);
    } catch { /* preview falls back to native audio */ }
  }
  function setAb(mode: 'original' | 'processed') {
    setAbMode(mode);
    setTimeout(ensurePreviewAudio, 0);
  }
  function applyDenoise() {
    const applied = { ...denoiseDraft, enabled: true };
    setDenoiseApplied(applied);
    setDenoiseDraft(applied);
    setNotice(t('denoiseAppliedState'));
    setTimeout(ensurePreviewAudio, 0);
  }
  function disableDenoise() {
    const applied = { ...denoiseApplied, enabled: false };
    setDenoiseApplied(applied);
    setDenoiseDraft(applied);
  }
  function togglePlay() {
    const v = videoRef.current;
    if (!v || !videoUrl) return;
    v.playbackRate = playbackRate;
    if (v.paused) { void v.play().catch(fail); } else v.pause();
  }

  function setRate(r: number) {
    setPlaybackRate(r);
    const v = videoRef.current;
    if (v) { v.playbackRate = r; (v as unknown as { preservesPitch: boolean }).preservesPitch = true; }
  }
  function onTimeUpdate() {
    const v = videoRef.current;
    if (!v) return;
    setCurrent(v.currentTime);
    // Preview/review skip: applied segments, or pending (draft) detection
    // results before applying — with a short volume dip anti-click.
    const previewKept = pendingSegments?.length
      ? enabledSegments(pendingSegments) : kept;
    if ((skipCuts || reviewMode) && previewKept.length && !v.paused) {
      const next = nextKeptStart(v.currentTime, previewKept);
      if (next !== null && next - v.currentTime > 0.05) {
        const vol = v.volume;
        v.volume = vol * 0.05;
        v.currentTime = next;
        window.setTimeout(() => { if (videoRef.current) videoRef.current.volume = vol; }, 70);
      }
    }
  }
  function runRetakeDetect() {
    if (!cues.length) { setRetakes([]); setRetakeRan(true); setNotice(t('retakeNeedCues')); return; }
    const { words } = wordsFromCuesForRetake(cues);
    const found = detectRetakes(words);
    setRetakes(found);
    setRetakeChecked(new Set(found.map(f => f.id)));
    setRetakeRan(true);
    setNotice(found.length ? `${found.length}` : t('retakeNone'));
  }
  function applyRetakes() {
    const chosen = retakes.filter(r => retakeChecked.has(r.id));
    if (!chosen.length || !duration) return;
    // Disable (not delete) the retake ranges: split kept segments around
    // them and mark the retake pieces disabled, so it stays reversible.
    const base = segments.length ? segments : [{ start: 0, end: duration, enabled: true }];
    const next: KeptSegment[] = [];
    for (const seg of base) {
      let parts: KeptSegment[] = [seg];
      for (const r of chosen) {
        parts = parts.flatMap(part => {
          if (r.end <= part.start || r.start >= part.end) return [part];
          const out: KeptSegment[] = [];
          if (r.start > part.start + 0.03) out.push({ ...part, end: r.start });
          out.push({ start: Math.max(part.start, r.start), end: Math.min(part.end, r.end), enabled: false });
          if (r.end < part.end - 0.03) out.push({ ...part, start: r.end });
          return out;
        });
      }
      next.push(...parts.filter(x => x.end - x.start > 0.03));
    }
    setSegments(next);
    setRetakes([]); setRetakeChecked(new Set()); setRetakeRan(false);
    setNotice(t('retakeApplied', { n: chosen.length }));
  }

  /** WebAudio 解码原视频音频 → 单声道 16kHz 样本（缓存）。 */
  async function decodeSamples(): Promise<{ samples: Float32Array; sampleRate: number }> {
    if (samplesRef.current) return samplesRef.current;
    const file = fileRef.current;
    if (!file) throw new Error(t('errImportFirst'));
    const AudioCtx = window.AudioContext
      || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) throw new Error(t('errNoWebAudio'));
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
      throw new Error(t('errDecodeAudio'));
    } finally {
      await ctx.close().catch(() => undefined);
    }
  }

  async function detectQikou() {
    setError(''); setBusy(t('busyDetect'));
    try {
      const { samples, sampleRate } = await decodeSamples();
      const a = analyzeQikou(samples, sampleRate, qikouDraft, cues);
      setPendingSegments(a.kept.map(s => ({ ...s, enabled: true })));
      setQikouApplied(false);
      setAnalysis(
        t('analysisResult', {
          orig: fmt(a.durationSec), kept: fmt(a.keptSec), saved: a.savedSec.toFixed(1),
          n: a.kept.length, floor: a.noiseFloorDb.toFixed(1), thr: a.thresholdDb.toFixed(1),
        }) + (a.overcut ? t('overcutWarn') : ''),
      );
      setNotice(t('detectDone'));
    } catch (e) { fail(e); } finally { setBusy(''); }
  }

  function detectBySubtitleGaps() {
    setError('');
    if (!cues.length) { setError(t('noCuesForGaps')); return; }
    if (!duration) { setError(t('importWaitDuration')); return; }
    const gaps = detectSubtitleGaps(cues, qikouDraft.minPauseSec, qikouDraft.breathingPaddingSec, duration);
    const keptSegs = buildKeptSegments(gaps, duration);
    setPendingSegments(keptSegs);
    setQikouApplied(false);
    setAnalysis(t('gapsResult', {
      gaps: gaps.length, kept: keptSegs.length,
      dur: fmt(totalDuration(enabledSegments(keptSegs))),
    }));
  }

  function applyQikou() {
    if (!pendingSegments) return;
    qikouUndoRef.current = { segments, qikou };
    setSegments(pendingSegments);
    setQikou(qikouDraft);
    setPendingSegments(null);
    setQikouApplied(true);
    setNotice(t('draftApplied'));
  }
  function undoQikou() {
    const snap = qikouUndoRef.current;
    if (!snap) return;
    setSegments(snap.segments);
    setQikou(snap.qikou);
    setQikouDraft(snap.qikou);
    setQikouApplied(false);
    qikouUndoRef.current = null;
  }
  async function applyAdaptiveQikou() {
    setError(''); setBusy(t('busyAdaptive'));
    try {
      const words = wordsFromCues(cues);
      const speech = analyzeSpeech(words);
      let tone = null;
      if (fileRef.current) {
        const { samples, sampleRate } = await decodeSamples();
        tone = analyzeTone(samples, sampleRate, words);
      }
      const rec = recommendQikou(speech, tone);
      setQikouDraft(prev => applyAdaptive(prev, rec));
      setAnalysis(
        t('adaptiveResult', {
          min: rec.minPauseSec.toFixed(2), pad: rec.breathingPaddingSec.toFixed(2),
          sens: rec.noiseSensitivity,
          reasons: rec.reasons.map(r => (REASON_KEYS[r] ? t(REASON_KEYS[r]) : r)).join(lang === 'zh-CN' ? '；' : '; '),
        })
        + (words.length ? t('adaptiveWpm', { wpm: Math.round(speech.wpm) }) : '')
        + t('adaptiveApplyHint'),
      );
    } catch (e) { fail(e); } finally { setBusy(''); }
  }

  async function onPickSrt(file: File | undefined) {
    if (!file) return;
    setError('');
    try {
      const parsed = parseSrt(await file.text());
      if (!parsed.length) throw new Error(t('srtNoCues'));
      setCues(parsed);
      setNotice(t('srtImported', { n: parsed.length }));
    } catch (e) { fail(e); }
  }

  async function exportSrt() {
    setError('');
    if (!cues.length) { setError(t('noCuesToExport')); return; }
    try {
      const saved = await saveText(cuesToSrt(cues), 'subtitles.srt');
      setNotice(saved.kind === 'native-file'
        ? t('srtSavedNative', { uri: saved.uri ?? '' }) : t('srtDownloaded'));
    } catch (e) { fail(e); }
  }

  function addCue() {
    const start = Math.max(0, current);
    setCues(prev => [...prev, { id: uid(), start, end: start + 2, text: t('newSubtitle') }]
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
      if (!AudioCtx) throw new Error(t('errNoWebAudioBgm'));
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
    if (!check.ok) { setError(localizeError(lang, check.reason ?? t('errBgmInvalid'))); return; }
    try {
      const AudioCtx = window.AudioContext
        || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error(t('errNoWebAudioPlain'));
      const ctx = bgmCtxRef.current ?? new AudioCtx();
      bgmCtxRef.current = ctx;
      customBgmBufferRef.current = await ctx.decodeAudioData(await file.arrayBuffer());
      setCustomBgmName(file.name);
      setBgmEnabled(true);
      stopBgmPreview();
      setNotice(t('customBgmLoaded', { name: file.name }));
    } catch {
      setError(t('customBgmDecodeFailed'));
    }
  }

  async function doExport() {
    setError(''); setNotice('');
    if (!videoUrl || !duration) { setError(t('errImportFirst')); return; }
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
        denoise: denoiseApplied,
        onProgress: setExportProgress,
        isCancelled: () => cancelExportRef.current,
      });
      const filename = `${t('resultFilePrefix')}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${out.format.ext}`;
      setResult({ blob: out.blob, url: URL.createObjectURL(out.blob), filename });
      setNotice(t('exportDone', {
        format: out.format.label, dur: fmt(out.durationSec),
        size: (out.blob.size / 1024 / 1024).toFixed(1),
      }));
    } catch (e) { fail(e); } finally { setExporting(false); }
  }

  async function saveResult() {
    if (!result) return;
    setError('');
    try {
      const saved = await saveBlob(result.blob, result.filename);
      setResult({ ...result, savedUri: saved.uri });
      setNotice(saved.kind === 'native-file'
        ? t('savedNative', { uri: saved.uri ?? '' }) : t('downloadStarted'));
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
        <h1>{t('appName')}</h1>
        <span className="badge">{t('badge', { version: '0.7.7' })}</span>
        <label className="lang-switcher" title={t('language')}>🌐
          <select aria-label={t('language')} title={t('language')} value={lang}
            onChange={e => setLang(e.target.value as UiLang)}>
            <option value="zh-CN">{t('langZh')}</option>
            <option value="en">{t('langEn')}</option>
            <option value="fil">{t('langFil')}</option>
          </select>
        </label>
      </header>

      <section className="previewCard"
        onDragEnter={e => { e.preventDefault(); setDragOver(true); }}
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => { e.preventDefault(); setDragOver(false); handleDrop(e.dataTransfer.files); }}>
        <div className="previewBox" ref={previewBoxRef}
          style={dragOver ? { outline: '3px dashed #8a5cff', outlineOffset: -3 } : undefined}>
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
              <p>{t('noVideo')}</p>
              <p className="muted">{t('noVideoHint')}</p>
              <p className="muted">{t('dropHint')}</p>
            </div>
          )}
          <canvas ref={titleCanvasRef} className="titleOverlay" />
          {currentCue && <div className="subtitleOverlay">{currentCue.text}</div>}
        </div>
        <div className="controls">
          <label className="btn primary">
            {t('importVideo')}
            <input type="file" accept="video/*" hidden
              onChange={e => { onPickVideo(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <button className="btn" onClick={togglePlay} disabled={!videoUrl}>
            {playing ? t('pause') : t('play')}
          </button>
          <span className="time">{fmt(current)} / {fmt(duration)}</span>
          {REVIEW_SPEEDS.map(r => (
            <button key={r} className={`btn ${playbackRate === r ? 'primary' : ''}`}
              onClick={() => setRate(r)}>{r}×</button>))}
          {!reviewMode
            ? <button className="btn primary" disabled={!videoUrl}
                onClick={() => { setReviewMode(true); setSkipCuts(true); const v = videoRef.current; if (v) { v.currentTime = 0; v.playbackRate = playbackRate; void v.play().catch(fail); } }}>
                🎬 {t('reviewEnter')}</button>
            : <button className="btn" onClick={() => setReviewMode(false)}>{t('reviewExit')}</button>}
        </div>
        {reviewMode && (() => {
          const previewSegs = pendingSegments?.length ? pendingSegments : segments;
          const idx = previewSegs.findIndex(sg => current >= sg.start && current < sg.end);
          const cur = idx >= 0 ? previewSegs[idx] : null;
          return (
            <div className="card">
              <h2>{t('reviewTitle')}</h2>
              <p className="muted">{t('reviewNote')}</p>
              {cur && <p>{t('reviewSegment', { n: idx + 1, total: previewSegs.length })} · {fmt(cur.start)}–{fmt(cur.end)}</p>}
              <div className="row">
                <button className="btn primary" disabled={!cur} onClick={() => {
                  if (!cur) return;
                  const apply = (list: KeptSegment[]) => list.map((sg, j) => j === idx ? { ...sg, enabled: true } : sg);
                  if (pendingSegments?.length) setPendingSegments(apply(pendingSegments)); else setSegments(apply(segments));
                  const nxt = previewSegs[idx + 1];
                  const v = videoRef.current;
                  if (nxt && v) v.currentTime = nxt.start;
                }}>{t('reviewPass')}</button>
                <button className="btn" disabled={!cur} onClick={() => {
                  if (!cur) return;
                  const apply = (list: KeptSegment[]) => list.map((sg, j) => j === idx ? { ...sg, enabled: false } : sg);
                  if (pendingSegments?.length) setPendingSegments(apply(pendingSegments)); else setSegments(apply(segments));
                }}>{t('reviewFail')}</button>
                <button className="btn" onClick={() => setReviewMode(false)}>{t('reviewExit')}</button>
              </div>
              <div className="row" style={{ flexWrap: 'wrap' }}>
                {previewSegs.map((sg, j) => (
                  <button key={j} className={`btn ${j === idx ? 'primary' : ''}`}
                    style={!sg.enabled ? { opacity: 0.5, textDecoration: 'line-through' } : undefined}
                    onClick={() => { const v = videoRef.current; if (v) { v.currentTime = sg.start; void v.play().catch(fail); } }}>
                    {j + 1}. {fmt(sg.start)}–{fmt(sg.end)}</button>))}
              </div>
            </div>);
        })()}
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
        {videoName && <p className="muted small">{t('currentVideo', { name: videoName })}</p>}
        <label className="check">
          <input type="checkbox" checked={skipCuts} onChange={e => setSkipCuts(e.target.checked)} />
          {t('skipCuts')}
        </label>
      </section>

      {busy && <p className="notice">{busy}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      <main>
        {tab === 'cut' && (
          <section className="card">
            <h2>{t('cutTitle')}</h2>
            <div className="row">
              <button className="btn" onClick={() => setQikouDraft({ ...qikouDraft, ...QIKOU_PRESETS.gentle })}>{t('presetGentle')}</button>
              <button className="btn" onClick={() => setQikouDraft({ ...qikouDraft, ...QIKOU_PRESETS.standard })}>{t('presetStandard')}</button>
              <button className="btn" onClick={() => setQikouDraft({ ...qikouDraft, ...QIKOU_PRESETS.strong })}>{t('presetStrong')}</button>
              <button className="btn" onClick={applyAdaptiveQikou}>{t('adaptiveBtn')}</button>
            </div>
            <label className="slider">{t('minPause', { v: qikouDraft.minPauseSec.toFixed(2) })}
              <input type="range" min={0.1} max={2} step={0.05} value={qikouDraft.minPauseSec}
                onChange={e => setQikouDraft({ ...qikouDraft, minPauseSec: Number(e.target.value) })} />
            </label>
            <label className="slider">{t('padding', { v: qikouDraft.breathingPaddingSec.toFixed(2) })}
              <input type="range" min={0} max={0.6} step={0.01} value={qikouDraft.breathingPaddingSec}
                onChange={e => setQikouDraft({ ...qikouDraft, breathingPaddingSec: Number(e.target.value) })} />
            </label>
            <label className="slider">{t('sensitivity', { v: qikouDraft.noiseSensitivity })}
              <input type="range" min={0} max={100} step={1} value={qikouDraft.noiseSensitivity}
                onChange={e => setQikouDraft({ ...qikouDraft, noiseSensitivity: Number(e.target.value) })} />
            </label>
            <label className="check">
              <input type="checkbox" checked={qikouDraft.syncSubtitleGaps}
                onChange={e => setQikouDraft({ ...qikouDraft, syncSubtitleGaps: e.target.checked })} />
              {t('syncSubs')}
            </label>
            <div className="row">
              <button className="btn" onClick={detectQikou} disabled={!videoUrl}>{t('detectQikou')}</button>
              <button className="btn" onClick={detectBySubtitleGaps}>{t('detectByGaps')}</button>
              <button className="btn" onClick={() => { setSegments([]); setPendingSegments(null); setAnalysis(''); }}>{t('clearCuts')}</button>
            </div>
            {analysis && <p className="muted">{analysis}</p>}
            {isDirty(qikouDraft, qikou) && <p className="warn">{t('draftDirty')}</p>}
            {pendingSegments && (
              <div className="row">
                <button className="btn primary" onClick={applyQikou}>{t('qikouApply')}</button>
              </div>
            )}
            {qikouApplied && (
              <div className="row">
                <span>{t('draftApplied')}</span>
                <button className="btn" onClick={undoQikou}>{t('undoBtn')}</button>
              </div>
            )}
            {segments.length > 0 && (
              <>
                <p>{t('keptSummary', { kept: kept.length, total: segments.length, dur: fmt(totalDuration(kept)) })}</p>
                <ul className="list">
                  {segments.map((s, i) => (
                    <li key={i} className={s.enabled ? '' : 'disabled'}>
                      <label className="check grow">
                        <input type="checkbox" checked={s.enabled}
                          onChange={e => setSegments(prev => prev.map((p, j) =>
                            j === i ? { ...p, enabled: e.target.checked } : p))} />
                        {t('segmentN', { n: i + 1 })}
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
            {!segments.length && <p className="muted">{t('notDetected', { v: defaultQikou().minPauseSec })}</p>}
          </section>
        )}

        {tab === 'cut' && (
          <section className="card">
            <h2>{t('denoiseTitle')}</h2>
            <p className="muted">{t('denoiseNote')}</p>
            <div className="row">
              {(['light', 'standard', 'strong'] as const).map(lv => (
                <button key={lv} className={`btn ${denoiseDraft.level === lv ? 'primary' : ''}`}
                  onClick={() => { setDenoiseDraft(d => ({ ...d, level: lv, strength: lv === 'light' ? 30 : lv === 'strong' ? 90 : 60 })); setTimeout(ensurePreviewAudio, 0); }}>
                  {t(lv === 'light' ? 'denoiseLight' : lv === 'strong' ? 'denoiseStrong' : 'denoiseStandard')}
                </button>
              ))}
            </div>
            <label className="slider">{t('denoiseStrength', { v: denoiseDraft.strength })}
              <input type="range" min={0} max={100} step={1} value={denoiseDraft.strength}
                onChange={e => { setDenoiseDraft(d => ({ ...d, strength: Number(e.target.value) })); setTimeout(ensurePreviewAudio, 0); }} />
            </label>
            <label className="check">
              <input type="checkbox" checked={denoiseDraft.volumeStabilize}
                onChange={e => { setDenoiseDraft(d => ({ ...d, volumeStabilize: e.target.checked })); setTimeout(ensurePreviewAudio, 0); }} />
              <span>{t('volumeStabilize')}</span>
            </label>
            <p className="muted">{t('volumeStabilizeNote')}</p>
            <div className="row">
              <button className={`btn ${abMode === 'original' ? 'primary' : ''}`} onClick={() => setAb('original')}>{t('denoiseABOriginal')}</button>
              <button className={`btn ${abMode === 'processed' ? 'primary' : ''}`} onClick={() => setAb('processed')}>{t('denoiseABProcessed')}</button>
            </div>
            {samplesRef.current && (() => {
              const st = measureNoiseStats(samplesRef.current.samples, samplesRef.current.sampleRate);
              const dp = denoiseParams(denoiseDraft);
              const after = Math.max(-90, st.noiseDb + 20 * Math.log10(Math.max(0.001, dp.gateFloorGain)) * 0.8);
              return <p className="muted">{t('denoiseStats', {
                noiseBefore: st.noiseDb.toFixed(1), noiseAfter: after.toFixed(1),
                loud: st.loudDb.toFixed(1), mean: st.meanDb.toFixed(1) })}</p>;
            })()}
            {isDirty(denoiseDraft, denoiseApplied)
              ? <p className="warn">{t('draftDirty')}</p>
              : denoiseApplied.enabled ? <p>{t('denoiseAppliedState')}</p> : null}
            <div className="row">
              <button className="btn primary" onClick={applyDenoise} disabled={!videoUrl}>{t('denoiseApply')}</button>
              {denoiseApplied.enabled && <button className="btn" onClick={disableDenoise}>{t('denoiseOff')}</button>}
            </div>
          </section>
        )}

        {tab === 'cut' && (
          <section className="card">
            <h2>{t('retakeTitle')}</h2>
            <p className="muted">{t('retakeNote')}</p>
            <div className="row">
              <button className="btn" onClick={runRetakeDetect}>{t('retakeDetect')}</button>
            </div>
            {retakeRan && retakes.length === 0 && <p className="muted">
              {cues.length ? t('retakeNone') : t('retakeNeedCues')}</p>}
            <ul className="list">
              {retakes.map(r => (
                <li key={r.id}>
                  <label className="check">
                    <input type="checkbox" checked={retakeChecked.has(r.id)}
                      onChange={e => setRetakeChecked(prev => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(r.id); else next.delete(r.id);
                        return next;
                      })} />
                    <span>{fmt(r.start)}–{fmt(r.end)} · <s>{r.deleteText}</s> → {r.keepText}</span>
                  </label>
                </li>))}
            </ul>
            {retakes.length > 0 && (
              <button className="btn primary" disabled={!retakeChecked.size} onClick={applyRetakes}>
                {t('retakeApply', { n: retakeChecked.size })}</button>)}
          </section>
        )}

        {tab === 'subtitle' && (
          <section className="card">
            <h2>{t('subtitleTitle')}</h2>
            <p className="warn">{t('asrPendingNote')}</p>
            <div className="row">
              <label className="btn">
                {t('importSrt')}
                <input type="file" accept=".srt,text/plain" hidden
                  onChange={e => { void onPickSrt(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              <button className="btn" onClick={exportSrt}>{t('exportSrt')}</button>
              <button className="btn primary" onClick={addCue}>{t('addCueAt')}</button>
            </div>
            <p className="muted">{t('cuesCount', { n: cues.length })}</p>
            <ul className="list cues">
              {cues.map(c => (
                <li key={c.id} className={currentCue?.id === c.id ? 'active' : ''}>
                  <div className="row">
                    <button className="link" onClick={() => {
                      const v = videoRef.current;
                      if (v) v.currentTime = c.start;
                    }}>{fmt(c.start)}</button>
                    <input type="number" step={0.1} min={0} value={c.start.toFixed(1)} aria-label={t('cueStartSec')}
                      onChange={e => patchCue(c.id, { start: Math.max(0, Number(e.target.value) || 0) })} />
                    <span>→</span>
                    <input type="number" step={0.1} min={0} value={c.end.toFixed(1)} aria-label={t('cueEndSec')}
                      onChange={e => patchCue(c.id, { end: Math.max(c.start, Number(e.target.value) || c.start) })} />
                    <button className="btn danger" onClick={() => setCues(prev => prev.filter(x => x.id !== c.id))}>{t('deleteCue')}</button>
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
            <h2>{t('titleLibraryTitle')}</h2>
            <input type="text" value={titleText} placeholder={t('titlePlaceholder')}
              onChange={e => setTitleText(e.target.value)} />
            <label className="slider">{t('titleYPos', { v: titleYPct })}
              <input type="range" min={6} max={55} step={1} value={titleYPct}
                onChange={e => setTitleYPct(Number(e.target.value))} />
            </label>
            <div className="row wrap">
              {TITLE_STYLES.map(s => (
                <button key={s.id}
                  className={`chip ${s.id === titleStyleId ? 'selected' : ''}`}
                  style={{ background: s.decoration === 'plain' ? '#222' : s.bannerColor, color: s.textColor }}
                  onClick={() => setTitleStyleId(s.id)}>
                  {pickLabel(lang, s)}
                </button>
              ))}
            </div>
            {generatedTitles.length > 0 && (
              <>
                <h3>{t('generatedFromCues')}</h3>
                <ul className="list">
                  {generatedTitles.map((t, i) => (
                    <li key={i}>
                      <button className="link grow left" onClick={() => setTitleText(t.text)}>{t.text}</button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h3>{t('pickFromLibrary')}</h3>
            <div className="row">
              <input type="search" value={titleQuery} placeholder={t('searchTitlesPlaceholder')}
                onChange={e => setTitleQuery(e.target.value)} />
              <input type="text" value={topic} placeholder={t('topicPlaceholder')}
                onChange={e => setTopic(e.target.value)} />
            </div>
            <div className="row wrap">
              <button className={`chip ${!titleCategory ? 'selected' : ''}`}
                onClick={() => setTitleCategory('')}>{t('allCategories')}</button>
              {TITLE_CATEGORIES.map(c => (
                <button key={c} className={`chip ${c === titleCategory ? 'selected' : ''}`}
                  onClick={() => setTitleCategory(c)}>{titleCategoryLabel(c, lang)}</button>
              ))}
            </div>
            <ul className="list">
              {titleResults.map(item => (
                <li key={item.id}>
                  <button className="link grow left"
                    onClick={() => setTitleText(fillTitleTopic(item.text, topic))}>
                    {item.text}
                  </button>
                  <span className="muted small">{titleCategoryLabel(item.category, lang)}</span>
                </li>
              ))}
            </ul>
            <button className="btn" onClick={() => setTitleText('')}>{t('clearTitle')}</button>
          </section>
        )}

        {tab === 'bgm' && (
          <section className="card">
            <h2>{t('bgmTitle')}</h2>
            <label className="check">
              <input type="checkbox" checked={bgmEnabled}
                onChange={e => setBgmEnabled(e.target.checked)} />
              {t('bgmEnable')}
            </label>
            <label className="slider">{t('bgmVolume', { v: Math.round(bgmVolume * 100) })}
              <input type="range" min={0} max={0.6} step={0.01} value={bgmVolume}
                onChange={e => setBgmVolume(Number(e.target.value))} />
            </label>
            <div className="row">
              <button className="btn primary" onClick={toggleBgmPreview}>
                {bgmPreviewing ? t('stopPreview') : t('previewBgm')}
              </button>
              <label className="btn">
                {t('uploadMyMusic')}
                <input type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg" hidden
                  onChange={e => { void onPickCustomBgm(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
            </div>
            {customBgmName && (
              <p>{t('customBgmCurrent', { name: customBgmName })}
                <button className="link" onClick={() => {
                  customBgmBufferRef.current = null;
                  setCustomBgmName('');
                  stopBgmPreview();
                }}>{t('backToBuiltin')}</button>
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
                  }}>{pickLabel(lang, t)}</button>
                  <span className="muted small">{moodLabel(t.mood, lang)} · {t.bpm} BPM</span>
                </li>
              ))}
            </ul>
            <p className="muted">{t('bgmNote')}</p>
          </section>
        )}

        {tab === 'export' && (
          <section className="card">
            <h2>{t('exportTitle')}</h2>
            <ul className="summary">
              <li>{t('summaryDuration', { dur: fmt(exportDur), detail: segments.length ? t('summaryKept', { n: kept.length }) : t('summaryWhole') })}</li>
              <li>{t('summarySubtitles', { n: cues.length })}</li>
              <li>{t('summaryTitle', { detail: titleText.trim() ? `「${titleText}」· ${pickLabel(lang, titleStyle)}` : t('none') })}</li>
              <li>{t('summaryBgm', { detail: bgmEnabled ? `${customBgmName || pickLabel(lang, bgmTrack)} · ${t('bgmVolumeDetail', { v: Math.round(bgmVolume * 100) })}` : t('none') })}</li>
              <li>{t('summaryFormat', { format: exportFormat ? exportFormat.label : t('formatUnsupported') })}</li>
            </ul>
            <p className="warn">{t('exportWarn')}</p>
            <p className="muted">{t('exportDiffNote')}</p>
            {denoiseApplied.enabled && <p>{t('denoiseAppliedState')}</p>}
            {!exporting ? (
              <button className="btn primary big" onClick={doExport} disabled={!videoUrl || !exportFormat}>
                {t('startExport')}
              </button>
            ) : (
              <>
                <progress value={exportProgress} max={1} />
                <p>{t('rendering', { v: Math.round(exportProgress * 100) })}</p>
                <button className="btn danger" onClick={() => { cancelExportRef.current = true; }}>
                  {t('cancelExport')}
                </button>
              </>
            )}
            {result && (
              <div className="result">
                <video src={result.url} controls playsInline />
                <p className="muted small">{result.filename} · {(result.blob.size / 1024 / 1024).toFixed(1)} MB</p>
                <div className="row">
                  <button className="btn primary" onClick={saveResult}>
                    {isNative() ? t('saveToDocuments') : t('saveDownload')}
                  </button>
                  <button className="btn" onClick={shareResult}>{t('share')}</button>
                </div>
              </div>
            )}
          </section>
        )}
      </main>

      <nav className="tabbar">
        {([
          ['cut', t('tabCut')], ['subtitle', t('tabSubtitle')], ['title', t('tabTitle')],
          ['bgm', t('tabBgm')], ['export', t('tabExport')],
        ] as [Tab, string][]).map(([id, label]) => (
          <button key={id} className={tab === id ? 'selected' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
