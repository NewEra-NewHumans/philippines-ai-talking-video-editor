/**
 * 移动端导出成片：canvas.captureStream + MediaRecorder 实时渲染。
 * - 按保留段逐段播放原视频、跳过剪掉段（段间 seek 时 pause 录制，避免冻结帧计入时长）
 * - 每帧画视频画面 + 烧录标题花字（titles.drawTitle）+ 当前字幕
 * - 原声音轨经 WebAudio 混入，BGM（合成或自定义）循环铺底、淡入淡出
 * - 实时渲染：导出耗时 ≈ 成片时长（界面明说）；失败抛明确错误，不假装成功
 * 纯本地，不上传任何数据。
 */
import type { Cue } from './types';
import type { Segment } from './silence';
import { cueAtTime, totalDuration } from './cuts';
import { detectExportFormat, exportCanvasSize, type ExportFormat } from './exportFormat';
import { drawTitle, type TitleStyle } from './titles';
import { bgmEnvelope, bgmLoopSec, renderBgmSamples, type BgmTrack } from './bgm';
import { buildDenoiseChain, type DenoiseSettings } from './denoise';

export interface ExportOptions {
  videoUrl: string;
  segments: Segment[];           // 保留段（原视频时间），至少一段
  cues: Cue[];                    // 字幕（原视频时间）
  titleText: string;
  titleStyle: TitleStyle | null;
  titleYPct: number;              // 标题中心纵向位置 %（0-100）
  bgmTrack: BgmTrack | null;      // 合成 BGM；与 bgmBuffer 二选一
  bgmBuffer: AudioBuffer | null;  // 自定义 BGM 解码结果
  bgmVolume: number;              // 0..1
  denoise?: DenoiseSettings | null; // applied denoise (WebAudio chain)
  onProgress?: (ratio: number) => void;
  isCancelled?: () => boolean;
}

export interface ExportResult { blob: Blob; format: ExportFormat; durationSec: number; }

const waitEvent = (el: HTMLVideoElement, name: string, timeoutMs = 15000) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error(`等待视频${name}超时`)); }, timeoutMs);
    const ok = () => { cleanup(); resolve(); };
    const bad = () => { cleanup(); reject(new Error('视频加载失败，格式可能不受此设备支持')); };
    const cleanup = () => {
      clearTimeout(timer);
      el.removeEventListener(name, ok);
      el.removeEventListener('error', bad);
    };
    el.addEventListener(name, ok, { once: true });
    el.addEventListener('error', bad, { once: true });
  });

function drawSubtitle(ctx: CanvasRenderingContext2D, text: string, w: number, h: number) {
  const clean = text.trim();
  if (!clean) return;
  const fontSize = Math.max(20, Math.round(w * 0.052));
  ctx.save();
  ctx.font = `900 ${fontSize}px 'Segoe UI', 'PingFang SC', sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  // 按宽度折行（最多 3 行）
  const maxW = w * 0.92;
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxW && line) { lines.push(line); line = word; }
    else line = trial;
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, 3);
  const lineH = fontSize * 1.22;
  const baseY = h * 0.86 - ((shown.length - 1) * lineH) / 2;
  shown.forEach((l, i) => {
    const y = baseY + i * lineH;
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(3, fontSize * 0.16);
    ctx.strokeText(l, w / 2, y);
    ctx.fillStyle = '#ffe600';
    ctx.fillText(l, w / 2, y);
  });
  ctx.restore();
}

export async function exportVideo(opts: ExportOptions): Promise<ExportResult> {
  const format = detectExportFormat();
  if (!format) {
    throw new Error('此设备/WebView 不支持 MediaRecorder 录制，无法在移动端导出。请改用桌面版导出，或更新系统 WebView 后重试。');
  }
  if (!opts.segments.length) throw new Error('没有可导出的保留段：请先导入视频，或在气口清单里至少启用一段。');
  const totalSec = totalDuration(opts.segments);
  if (totalSec <= 0.1) throw new Error('保留段总时长太短，无法导出。');

  const video = document.createElement('video');
  video.src = opts.videoUrl;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  await waitEvent(video, 'loadedmetadata');
  if (!video.videoWidth || !video.videoHeight) {
    throw new Error('读不到视频画面尺寸，格式可能不受此设备支持（如 HEVC 在部分 Android WebView 上）。请换 MP4/H.264 视频重试。');
  }
  const { width, height } = exportCanvasSize(video.videoWidth, video.videoHeight);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建画布，导出失败。');
  if (typeof canvas.captureStream !== 'function') {
    throw new Error('此设备/WebView 不支持 canvas.captureStream，无法在移动端导出。请改用桌面版导出。');
  }

  const AudioCtx = window.AudioContext
    || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) throw new Error('此设备不支持 WebAudio，无法混音导出。');
  const audio = new AudioCtx();
  const dest = audio.createMediaStreamDestination();

  // 原声：视频元素 → 增益 → 录制目的地（不接扬声器，导出时静默）
  let voiceSource: MediaElementAudioSourceNode;
  try {
    voiceSource = audio.createMediaElementSource(video);
  } catch {
    await audio.close().catch(() => undefined);
    throw new Error('无法接入视频音轨（可能跨域或格式受限），导出失败。');
  }
  const voiceGain = audio.createGain();
  voiceGain.gain.value = 1;
  if (opts.denoise?.enabled || opts.denoise?.volumeStabilize) {
    const chain = buildDenoiseChain(audio, opts.denoise);
    voiceSource.connect(chain.input);
    chain.output.connect(voiceGain).connect(dest);
  } else {
    voiceSource.connect(voiceGain).connect(dest);
  }

  // BGM：合成样本或自定义 buffer，循环 + 淡入淡出包络（定时更新增益）
  let bgmSource: AudioBufferSourceNode | null = null;
  let bgmGain: GainNode | null = null;
  let envelopeTimer: number | undefined;
  const exportStartAt = () => audio.currentTime;
  let startedAt = 0;
  if ((opts.bgmTrack || opts.bgmBuffer) && opts.bgmVolume > 0) {
    let buffer = opts.bgmBuffer;
    if (!buffer && opts.bgmTrack) {
      const loopSec = bgmLoopSec(opts.bgmTrack);
      const samples = renderBgmSamples(opts.bgmTrack, loopSec, 22050, false);
      buffer = audio.createBuffer(1, samples.length, 22050);
      buffer.copyToChannel(samples, 0);
    }
    if (buffer) {
      bgmSource = audio.createBufferSource();
      bgmSource.buffer = buffer;
      bgmSource.loop = true;
      bgmGain = audio.createGain();
      bgmGain.gain.value = 0;
      bgmSource.connect(bgmGain).connect(dest);
    }
  }

  const stream = new MediaStream([
    ...canvas.captureStream(30).getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType: format.mime,
      videoBitsPerSecond: 6_000_000,
      audioBitsPerSecond: 128_000,
    });
  } catch (e) {
    await audio.close().catch(() => undefined);
    throw new Error(`无法启动录制（${format.label}）：${e instanceof Error ? e.message : String(e)}`);
  }
  const chunks: Blob[] = [];
  recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise<void>(resolve => { recorder.onstop = () => resolve(); });

  let wakeLock: { release: () => Promise<void> } | null = null;
  try {
    wakeLock = await (navigator as unknown as {
      wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> };
    }).wakeLock?.request('screen') ?? null;
  } catch { wakeLock = null; }

  const drawFrame = () => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(video, 0, 0, width, height);
    if (opts.titleText.trim() && opts.titleStyle) {
      const boxH = height * 0.16;
      const boxW = width * 0.94;
      drawTitle(ctx, opts.titleText, opts.titleStyle, {
        x: (width - boxW) / 2,
        y: (height * opts.titleYPct) / 100 - boxH / 2,
        w: boxW, h: boxH,
      });
    }
    const cue = cueAtTime(opts.cues, video.currentTime);
    if (cue) drawSubtitle(ctx, cue.text, width, height);
  };

  try {
    await audio.resume();
    recorder.start(500);
    startedAt = exportStartAt();
    if (bgmSource && bgmGain) {
      bgmSource.start();
      envelopeTimer = window.setInterval(() => {
        if (!bgmGain) return;
        const t = audio.currentTime - startedAt;
        bgmGain.gain.value = opts.bgmVolume * bgmEnvelope(t, totalSec);
      }, 100);
    }
    let doneSec = 0;
    for (const seg of opts.segments) {
      if (opts.isCancelled?.()) throw new Error('导出已取消。');
      if (recorder.state === 'recording' && doneSec > 0) {
        try { recorder.pause(); } catch { /* 不支持 pause 时继续，段间可能有短冻结帧 */ }
      }
      video.currentTime = seg.start;
      await waitEvent(video, 'seeked', 10000).catch(() => undefined);
      drawFrame();
      if (recorder.state === 'paused') { try { recorder.resume(); } catch { /* ignore */ } }
      await video.play();
      await new Promise<void>((resolve, reject) => {
        const tick = () => {
          if (opts.isCancelled?.()) { video.pause(); reject(new Error('导出已取消。')); return; }
          drawFrame();
          const inSeg = Math.min(seg.end, video.currentTime) - seg.start;
          opts.onProgress?.(Math.min(1, (doneSec + Math.max(0, inSeg)) / totalSec));
          if (video.currentTime >= seg.end - 0.02 || video.ended) { video.pause(); resolve(); return; }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      doneSec += seg.end - seg.start;
      opts.onProgress?.(Math.min(1, doneSec / totalSec));
    }
  } finally {
    if (envelopeTimer) window.clearInterval(envelopeTimer);
    try { bgmSource?.stop(); } catch { /* ignore */ }
    video.pause();
    if (recorder.state !== 'inactive') recorder.stop();
    await stopped;
    await wakeLock?.release().catch(() => undefined);
    await audio.close().catch(() => undefined);
    video.removeAttribute('src');
    video.load();
  }

  const blob = new Blob(chunks, { type: format.mime.split(';')[0] });
  if (!blob.size) throw new Error('导出结果为空文件，已放弃保存。请重试，或改用桌面版导出。');
  return { blob, format, durationSec: totalSec };
}
