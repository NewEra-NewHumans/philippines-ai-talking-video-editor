/**
 * ASR provider abstraction — Phase 3.
 * Two real providers, switchable in Settings:
 *  - local: faster-whisper via Python sidecar (Electron desktop only)
 *  - cloud: OpenAI-compatible /audio/transcriptions endpoint
 * No transcription is ever faked; missing model/key surfaces as an error.
 */

import { isValidCloudEndpoint } from './localOnly';

export interface AsrWord { word: string; start: number; end: number; probability?: number; }
export interface AsrSegment {
  start: number; end: number; text: string;
  avgLogprob?: number; noSpeechProb?: number; words: AsrWord[];
}
export interface Transcript {
  text: string;
  language: string;               // detected language code, '' if provider didn't return it
  languageProbability?: number;   // 0..1 when the provider reports it
  duration: number;
  segments: AsrSegment[];
  words: AsrWord[];
  provider: 'local' | 'cloud';
  model: string;
}

export type LanguageModeId = 'auto' | 'tagalog' | 'ph-english' | 'taglish' | 'cebuano' | 'ilocano' | 'hiligaynon';
export interface LanguageMode {
  id: LanguageModeId; label: string;
  /** Whisper language code to force, or null = let the model detect. */
  whisperLang: string | null;
  prompt: string;
  note: string;
  experimental?: boolean;
}

export const LANGUAGE_MODES: LanguageMode[] = [
  { id: 'auto', label: 'Auto-detect', whisperLang: null, prompt: '',
    note: 'Model detects the language. Best when the whole video is one language.' },
  { id: 'tagalog', label: 'Tagalog', whisperLang: 'tl',
    prompt: 'Ito ay isang video sa wikang Tagalog. Kumusta kayo, salamat sa panonood.',
    note: 'Forces Tagalog (tl). Good for mostly-Tagalog speech.' },
  { id: 'ph-english', label: 'Philippine English', whisperLang: 'en',
    prompt: 'This is a Filipino creator speaking Philippine English. Welcome to my channel, guys.',
    note: 'Forces English with a Philippine-English prompt to bias spelling and phrasing.' },
  { id: 'taglish', label: 'Taglish (EN + TL mix)', whisperLang: null,
    prompt: 'Kumusta kayo, welcome to my channel! Today pag-uusapan natin ang sikreto, sobrang dali lang nito, promise. Kung gusto mong matuto, panoorin mo hanggang dulo, guys.',
    note: 'Best-effort code-switching: no forced language + bilingual prompt. Rapid EN/TL switching will still produce errors — review low-confidence cues.' },
  { id: 'cebuano', label: 'Cebuano / Bisaya (experimental)', whisperLang: null, experimental: true,
    prompt: 'Kumusta mo, welcome sa akong channel. Karon hisgutan nato ang sekreto, sayon ra kaayo ni.',
    note: 'Experimental: Whisper has no official Cebuano support; auto-detect + prompt only. Expect frequent errors.' },
  { id: 'ilocano', label: 'Ilocano (experimental)', whisperLang: null, experimental: true,
    prompt: 'Kumusta kayo, welcome iti channel ko. Ita, pagsaritaan tayo ti sekreto, nalaka laeng daytoy.',
    note: 'Experimental: Whisper has no official Ilocano support; auto-detect + prompt only. Expect frequent errors.' },
  { id: 'hiligaynon', label: 'Hiligaynon (experimental)', whisperLang: null, experimental: true,
    prompt: 'Kumusta kamo, welcome sa akon channel. Subong istoryahan naton ang sekreto, mahapos lang ini.',
    note: 'Experimental: Whisper has no official Hiligaynon support; auto-detect + prompt only. Expect frequent errors.' },
];
export const languageMode = (id: string): LanguageMode =>
  LANGUAGE_MODES.find(m => m.id === id) || LANGUAGE_MODES[0];

export interface AsrSettings {
  provider: 'local' | 'cloud';
  languageMode: LanguageModeId;
  localModel: string;            // tiny | base | small | medium | large-v3
  localDevice: 'auto' | 'cpu' | 'cuda';
  vadFilter: boolean;
  cloudEndpoint: string;
  cloudKey: string;              // browser mode only, in-memory; desktop keys live in main-process safeStorage (v0.7.1), never persisted
  cloudModel: string;
}
export const LOCAL_MODELS = ['tiny', 'base', 'small', 'medium', 'large-v3'];
/**
 * If the selected model is not downloaded but another one is (e.g. Maria
 * downloaded medium while the default stayed small), transcribe with the
 * installed one instead of failing. Preference: selected, then the largest
 * installed. Returns null when nothing is installed. Pure — unit tested.
 */
export function pickInstalledModel(selected: string, installedIds: string[]): string | null {
  if (installedIds.includes(selected)) return selected;
  for (let i = LOCAL_MODELS.length - 1; i >= 0; i--)
    if (installedIds.includes(LOCAL_MODELS[i])) return LOCAL_MODELS[i];
  return null;
}
export const defaultAsrSettings = (): AsrSettings => ({
  provider: 'local', languageMode: 'taglish', localModel: 'small', localDevice: 'auto',
  vadFilter: true, cloudEndpoint: 'https://api.openai.com/v1/audio/transcriptions',
  cloudKey: '', cloudModel: 'whisper-1',
});

/** Resample mono samples to 16 kHz and encode as 16-bit PCM WAV bytes. Pure — unit tested. */
export function encodeWav16k(samples: Float32Array, sampleRate: number): Uint8Array {
  const targetRate = 16000;
  const ratio = sampleRate / targetRate;
  const outLen = Math.max(1, Math.floor(samples.length / ratio));
  const pcm = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio, lo = Math.floor(pos), hi = Math.min(samples.length - 1, lo + 1);
    const frac = pos - lo;
    const v = samples[lo] * (1 - frac) + samples[hi] * frac;
    pcm[i] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
  }
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const dv = new DataView(buf);
  const wstr = (off: number, s: string) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };
  wstr(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length * 2, true); wstr(8, 'WAVE');
  wstr(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, 1, true);                       // mono
  dv.setUint32(24, targetRate, true);
  dv.setUint32(28, targetRate * 2, true);          // byte rate
  dv.setUint16(32, 2, true);                       // block align
  dv.setUint16(34, 16, true);                      // bits per sample
  wstr(36, 'data'); dv.setUint32(40, pcm.length * 2, true);
  pcm.forEach((v, i) => dv.setInt16(44 + i * 2, v, true));
  return new Uint8Array(buf);
}

/** Parse an OpenAI-compatible verbose_json transcription response. Pure — unit tested. */
export function parseCloudResponse(json: any, model: string): Transcript {
  if (!json || typeof json !== 'object') throw new Error('Transcription API returned an empty or invalid response.');
  const topWords: AsrWord[] = Array.isArray(json.words)
    ? json.words.map((w: any) => ({ word: String(w.word ?? '').trim(), start: +w.start || 0, end: +w.end || 0,
        probability: typeof w.probability === 'number' ? w.probability : undefined })).filter((w: AsrWord) => w.word)
    : [];
  const segments: AsrSegment[] = Array.isArray(json.segments)
    ? json.segments.map((s: any) => {
        const segWords: AsrWord[] = Array.isArray(s.words) && s.words.length
          ? s.words.map((w: any) => ({ word: String(w.word ?? '').trim(), start: +w.start || 0, end: +w.end || 0,
              probability: typeof w.probability === 'number' ? w.probability : undefined })).filter((w: AsrWord) => w.word)
          : topWords.filter(w => w.start >= (+s.start || 0) - 0.05 && w.end <= (+s.end || 0) + 0.05);
        return {
          start: +s.start || 0, end: +s.end || 0, text: String(s.text ?? '').trim(),
          avgLogprob: typeof s.avg_logprob === 'number' ? s.avg_logprob : undefined,
          noSpeechProb: typeof s.no_speech_prob === 'number' ? s.no_speech_prob : undefined,
          words: segWords,
        };
      })
    : [];
  const words = topWords.length ? topWords : segments.flatMap(s => s.words);
  const text = String(json.text ?? segments.map(s => s.text).join(' ')).trim();
  if (!text && !segments.length) throw new Error('Transcription API returned no speech text. The audio may be silent or unsupported.');
  return {
    text, language: String(json.language ?? ''), duration: +json.duration || (segments.length ? segments[segments.length - 1].end : 0),
    segments, words, provider: 'cloud', model,
  };
}

export interface CloudTransportResult { ok: boolean; status?: number; bodyText?: string; error?: string; }
export interface CloudJob {
  endpoint: string; apiKey: string; model: string;
  wav: Uint8Array; mode: LanguageMode; signal: AbortSignal;
  onStage?: (stage: string, pct: number) => void;
  /** Desktop: main process makes the request with the safeStorage key, so
   *  the renderer never holds the key. Browser mode omits this and fetches
   *  directly with the in-memory key. */
  transport?: (job: CloudJob) => Promise<CloudTransportResult>;
}

/** Upload WAV to an OpenAI-compatible transcription endpoint. Cancellable via AbortSignal. */
export async function transcribeCloud(job: CloudJob): Promise<Transcript> {
  if (!isValidCloudEndpoint(job.endpoint)) throw new Error('Cloud endpoint must be a valid HTTPS URL (http is only allowed for localhost) — the API key and audio must never travel in plaintext.');
  if (!job.endpoint.trim()) throw new Error('Cloud endpoint is empty. Set it in Settings (e.g. https://api.openai.com/v1/audio/transcriptions).');
  if (!job.transport && !job.apiKey.trim()) throw new Error('Cloud API key is empty. Paste your key in Settings — on desktop it is stored encrypted by the operating system.');
  job.onStage?.('Uploading audio to cloud ASR…', 25);
  let status: number;
  let bodyText: string;
  if (job.transport) {
    const r = await job.transport(job);
    if (!r.ok) {
      if (r.error === 'cancelled') { const e = new Error('cancelled'); e.name = 'AbortError'; throw e; }
      throw new Error(r.error || 'Cloud ASR request failed in the desktop main process.');
    }
    status = r.status || 0;
    bodyText = r.bodyText || '';
  } else {
  const form = new FormData();
  form.append('file', new Blob([job.wav as BlobPart], { type: 'audio/wav' }), 'audio.wav');
  form.append('model', job.model || 'whisper-1');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  form.append('timestamp_granularities[]', 'segment');
  if (job.mode.whisperLang) form.append('language', job.mode.whisperLang);
  if (job.mode.prompt) form.append('prompt', job.mode.prompt);
  let res: Response;
  try {
    res = await fetch(job.endpoint.trim(), {
      method: 'POST', signal: job.signal,
      headers: { Authorization: `Bearer ${job.apiKey.trim()}` },
      body: form,
    });
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e;
    throw new Error(`Could not reach the ASR endpoint (${e?.message || e}). Check the URL and your connection.`);
  }
  status = res.status;
  bodyText = await res.text();
  }
  job.onStage?.('Transcribing on server…', 70);
  if (status < 200 || status >= 300) {
    let detail = bodyText.slice(0, 400);
    try { const j = JSON.parse(bodyText); detail = j?.error?.message || detail; } catch { /* keep raw */ }
    throw new Error(`ASR API error HTTP ${status}: ${detail}`);
  }
  let json: any;
  try { json = JSON.parse(bodyText); } catch { throw new Error('ASR API returned non-JSON. Is this an OpenAI-compatible /audio/transcriptions endpoint?'); }
  job.onStage?.('Parsing transcript…', 95);
  return parseCloudResponse(json, job.model || 'whisper-1');
}

/** Desktop bridge exposed by electron/preload.cjs (undefined in browser mode). */
export interface DesktopBridge {
  isElectron: boolean;
  setUiLang?: (lang: string) => Promise<any>;
  ffmpegExport?: (args: string[]) => Promise<any>;
  ffmpegExportJob?: (job: { args: string[]; durationSec?: number; jobId?: string;
    uniqueOutput?: boolean;
    tempFiles?: { token: string; ext: string; content?: string; contentBase64?: string }[] }) =>
    Promise<{ ok: boolean; output?: string; error?: string }>;
  onFfmpegProgress?: (cb: (p: { pct: number; jobId?: string }) => void) => (() => void) | void;
  pickOutputFolder?: () => Promise<string | null>;
  ffmpegEncoders?: () => Promise<{ available: string[]; preferred: string; cpu: string; platform: string }>;
  stageBatchInput?: (payload: { ext: string; data: Uint8Array }) =>
    Promise<{ ok: boolean; path?: string; staged?: boolean; error?: string }>;
  deleteStagedInput?: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
  denoisePreview?: (payload: { filePath: string; startSec: number; durationSec: number; chain: string }) =>
    Promise<{ ok: boolean; url?: string; path?: string; startSec?: number; durationSec?: number; error?: string }>;
  showInFolder?: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
  transcodePreview?: (filePath: string) => Promise<{ ok: boolean; url?: string; error?: string }>;
  pickSavePath?: (defaultName?: string) => Promise<string | null>;
  getPathForFile?: (file: File) => string;
  asrCheck?: () => Promise<{ ok: boolean; python?: string; fasterWhisper?: string; cudaDevices?: number; error?: string }>;
  asrTranscribe?: (payload: {
    jobId: string; filePath?: string; wavBase64?: string;
    model: string; language: string | null; prompt: string;
    device: string; vadFilter: boolean;
  }) => Promise<{ ok: boolean; transcript?: Transcript; error?: string }>;
  asrCancel?: (jobId: string) => Promise<void>;
  onAsrProgress?: (cb: (p: { jobId: string; stage: string; pct: number }) => void) => void;
  appInfo?: () => Promise<any>;
  localSettingsGet?: () => Promise<{ localOnly: boolean; cloudOptIn: boolean; cloudEndpoint: string }>;
  localSettingsSet?: (next: object) => Promise<any>;
  modelsList?: () => Promise<any>;
  modelDownload?: (id: string) => Promise<any>;
  modelCancel?: (id: string) => Promise<any>;
  modelDelete?: (id: string) => Promise<any>;
  onModelProgress?: (cb: (p: { id: string; pct: number; stage: string }) => void) => void;
  // v0.7.1: safeStorage keys + main-process cloud requests + in-app update.
  secretStatus?: () => Promise<{ available: boolean; backend: string; has: { cloudAsr: boolean; imageGen: boolean } }>;
  secretSet?: (id: 'cloudAsr' | 'imageGen', value: string) => Promise<{ ok: boolean; error?: string }>;
  secretClear?: (id: 'cloudAsr' | 'imageGen') => Promise<{ ok: boolean; error?: string }>;
  cloudAsr?: (payload: { jobId: string; endpoint: string; model: string; wavBase64: string; language: string | null; prompt: string }) =>
    Promise<{ ok: boolean; status?: number; bodyText?: string; error?: string }>;
  imageGen?: (payload: { jobId: string; endpoint: string; model: string; prompt: string }) =>
    Promise<{ ok: boolean; status?: number; bodyText?: string; error?: string }>;
  cloudCancel?: (jobId: string) => Promise<any>;
  updateCheck?: (manual: boolean) => Promise<any>;
  updateDownload?: () => Promise<any>;
  updateCancel?: () => Promise<any>;
  updateOpenPage?: () => Promise<any>;
  onUpdateProgress?: (cb: (p: { pct: number; received: number; total: number; stage: string }) => void) => void;
}
export const desktopBridge = (): DesktopBridge | null =>
  (typeof window !== 'undefined' && (window as any).desktop?.isElectron) ? (window as any).desktop : null;

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''; const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}
