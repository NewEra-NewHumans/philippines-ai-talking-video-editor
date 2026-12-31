import { useEffect, useMemo, useRef, useState } from 'react';
import type { Aspect, BrollItem, Clip, Cue, Keyframe, MediaItem, ProjectMeta, SoundItem, SoundPlacement, StickerItem, TitleItem } from './lib/types';
import { uid, fmt } from './lib/types';
import { detectSilence, waveformPeaks, PRESETS, type Segment, type SilenceParams } from './lib/silence';
import { parseSrt, cuesToSrt } from './lib/srt';
import { generateDynamicZoom } from './lib/zoom';
import { heuristicCategory } from './lib/ffmpeg';
import { buildMp4ExportCommand, buildAssSubtitles, EXPORT_SIZES, ENCODER_LABEL, estimateEtaSec, type ExportResolution, type VideoEncoder } from './lib/exportMp4';
import { detectRetakes, wordsFromCuesForRetake, keptAfterRetakes, type RetakeCandidate } from './lib/retake';
import { REVIEW_SPEEDS, buildReviewSegments, reviewIndexAt, nextKeptStart, setVerdict, reviewSummary, keptFromRemoved, type ReviewSegment, type Verdict } from './lib/review';
import { snapBoundariesToValley } from './lib/cutSmooth';
import { classifyDrop, isDirty, isEditableTarget, isDeleteKey, removePlacement } from './lib/editing';
import {
  LANGUAGE_MODES, LOCAL_MODELS, languageMode, defaultAsrSettings, encodeWav16k,
  transcribeCloud, desktopBridge, bytesToBase64, pickInstalledModel,
  type AsrSettings, type Transcript,
} from './lib/asr';
import {
  segmentsToCues, buildSuggestions, protectSentenceEndings,
  mergeCues, splitCue, offsetCues, type Suggestion,
} from './lib/transcript';
import {
  tFor, loadUiLang, saveUiLang, langModeLabel, langModeNote, presetLabel, presetDesc,
  transitionLabel, categoryLabel, suggestionKindLabel, suggestionReason,
  localizeStage, localizeError, type UiLang,
} from './lib/i18n';
import {
  defaultRecipe, coerceRecipe, recipeSilenceParams, applyNaming, parsePresets,
  serializePresets, upsertPreset, newBatchItem, transitionItem, overallProgress,
  keptDuration, reportCsv, reportJson, BATCH_PRESETS_KEY, ZOOM_PRESETS,
  type BatchRecipe, type BatchItemState, type BatchEvent, type NamedPreset, type SilenceMode,
} from './lib/batch';
import { probeVideo, decodeAudioFile, exportSegmentsWebM, ExportCancelledError, batchSleep } from './lib/batchExport';
import {
  defaultFilter, defaultBeauty, applyFilterPreset, filterCss, beautyCss, beautyActive, fadeAlpha,
  TEMPLATES, applyTemplate, STICKER_LIBRARY, newSticker, stickerActiveAt, stickerEntrance,
  type FilterSettings, type BeautySettings,
} from './lib/effects';
import {
  defaultBackground, coerceBackground, chromaEdgeParams, applyChromaKey, applyMaskAlpha, smoothCenters, reframeKeyframes,
  createSegmenter, createFaceDetector, type BackgroundSettings, type CenterSample,
} from './lib/background';
import { WHISPER_MODELS, formatBytes, defaultLocalOnlySettings } from './lib/localOnly';
import { sanitizeEditable } from './lib/projectImport';
import { newStallState, stallTick, type StallState } from './lib/playback';
import {
  defaultAudioFx, coerceAudioFx, buildAudioChain, measureRmsDb, normalizationGainDb, duckGain,
  buildDenoiseFilterChain, measureNoiseStats, denoiseParams, abAlignGainDb, type NoiseStats,
  type AudioFxSettings, type AudioChain,
} from './lib/audioFx';
import {
  defaultQikou, coerceQikou, analyzeQikou, qikouPreview, rippleClips, rippleRemapCues, rippleRemapItems,
  rippleMapTime, QIKOU_PRESETS, cuesSourceToTimeline,
  type QikouSettings, type QikouAnalysis,
} from './lib/qikou';
import {
  SUBTITLE_PRESETS, shortPhraseCues, SCENE_ASSETS, sceneById, sceneSvgDataUrl,
  BGM_TRACKS, SFX_DEFS, renderBgmSamples, renderSfxSamples, encodeWavMono,
  planBroll, suggestCutTransitions, defaultImageGenSettings, generateImage,
  type ImageGenSettings,
} from './lib/viral';
import { BGM_MOODS, validateBgmFile, saveUserBgm, listUserBgm, deleteUserBgm, updateUserBgm, makeBgmPlacement, bgmGainAt, type UserBgmMeta } from './lib/bgm';
import { analyzeSpeech, analyzeTone, recommendQikou, applyAdaptive, estimatePaceFromEnergy, type SpeechAnalysis, type ToneAnalysis, type QikouRecommendation, type EnergyPaceEstimate } from './lib/adaptive';
import { auditCues, fixCues, speechOnsets, estimateOffset, applyOffset, type AuditResult } from './lib/align';
import { TITLE_TYPES, TITLE_STYLES, TITLE_LIBRARY, searchTitles, generateTitlesFromText, splitTitleLines, titleTokens, drawTitle, titleCategoryLabel, type TitleCandidate } from './lib/titles';
import {
  loadAutoUpdateCheck, saveAutoUpdateCheck, shouldShowUpdateBannerV2, shouldShowUpdatePopup,
  loadSnoozeUntil, saveSnoozeUntil, UPDATE_SNOOZE_MS, UPDATE_SOURCE_LABEL,
  type UpdateCheckResult,
} from './lib/update';

/** Legacy plaintext API keys (pre-v0.7.1 localStorage). Captured synchronously
 *  on first render, before the persist effects rewrite settings without keys,
 *  so the migration effect can move them into safeStorage and delete them. */
function readLegacySecrets(): { cloudAsr: string; imageGen: string } {
  try {
    const asrSaved = JSON.parse(localStorage.getItem('ph-asr-settings') || '{}');
    const imgSaved = JSON.parse(localStorage.getItem('ph-imggen-settings') || '{}');
    return {
      cloudAsr: String(asrSaved.cloudKey || localStorage.getItem('ph-asr-key') || ''),
      imageGen: String(imgSaved.apiKey || ''),
    };
  } catch { return { cloudAsr: '', imageGen: '' }; }
}

const TRANSITIONS = ['None','Fade','Flash','Zoom','Push','Blur','Spin','Glitch','Wipe','Slide','Cinematic'];
const SOUND_CATS = ['Funny','Comedy','Surprise','Pop','Whoosh','Transition','Dramatic','Applause','Emotional','Cinematic','Background Music','Notification','Impact','Click','Uncategorized'];
interface Editable {
  clips: Clip[]; cues: Cue[]; keyframes: Keyframe[]; placements: SoundPlacement[];
  aspect: Aspect; subSize: number; subColor: string; subBottom: number; highlight: string;
  stickers: StickerItem[]; broll: BrollItem[]; titles: TitleItem[];
  subStyle: 'viral' | 'emphasis' | 'custom'; cardFrame: boolean; cardColor: string;
  filter: FilterSettings; beauty: BeautySettings;
  audioFx: AudioFxSettings; background: BackgroundSettings; qikou: QikouSettings;
  cuesTimeline: boolean; // true after ripple 气口 cut: cue times are timeline times
}
const blankEditable = (): Editable => ({
  clips: [], cues: [], keyframes: [], placements: [], aspect: '9:16', subSize: 30,
  subColor: '#ffffff', subBottom: 12, highlight: '', stickers: [], broll: [], titles: [],
  subStyle: 'custom', cardFrame: false, cardColor: '#f6c9d4',
  filter: defaultFilter(), beauty: defaultBeauty(), audioFx: defaultAudioFx(),
  background: defaultBackground(),
  qikou: (() => { try { return coerceQikou(JSON.parse(localStorage.getItem('ph-qikou-defaults') || 'null')); } catch { return defaultQikou(); } })(),
  cuesTimeline: false,
});
function mergeEditable(raw: any): Editable {
  // Imported/autosaved JSON is untrusted: sanitize before it reaches state.
  const b = blankEditable();
  const s = sanitizeEditable(raw);
  return { ...b, ...s,
    filter: { ...b.filter, ...(s.filter as Partial<FilterSettings>) },
    beauty: { ...b.beauty, ...(s.beauty as Partial<BeautySettings>) },
    audioFx: coerceAudioFx(s.audioFx),
    background: coerceBackground(s.background),
    qikou: coerceQikou(s.qikou),
  };
}

export default function App() {
  const [view, setView] = useState<'home'|'editor'|'settings'|'batch'>('home');
  const [mode, setMode] = useState<'quick'|'pro'>('pro');
  const [leftTab, setLeftTab] = useState('Media');
  const [rightTab, setRightTab] = useState('Silence');
  const [projectName, setProjectName] = useState(() => tFor(loadUiLang())('untitledProject'));
  const [projectId, setProjectId] = useState(uid());
  const [createdAt, setCreatedAt] = useState(Date.now());
  const [ed, setEd] = useState<Editable>(() => { try { const s = localStorage.getItem('ph-autosave'); if (s) return mergeEditable(JSON.parse(s).ed); } catch {} return blankEditable(); });
  const [source, setSource] = useState<{ url: string; name: string; duration: number; w: number; h: number; thumb: string } | null>(null);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(1);
  const [selClip, setSelClip] = useState<string | null>(null);
  const [pxPerSec, setPxPerSec] = useState(36);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [sounds, setSounds] = useState<SoundItem[]>([]);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [pipId, setPipId] = useState<string | null>(null);
  const [silParams, setSilParams] = useState<SilenceParams>({ ...PRESETS.standard });
  const [silResult, setSilResult] = useState<{ silence: Segment[]; kept: Segment[] } | null>(null);
  const [skipRemoved, setSkipRemoved] = useState(true);
  const [dynZoom, setDynZoom] = useState({ enabled: true, intensity: 1 }); // AI快剪默认开启动态缩放
  const [brollPlan, setBrollPlan] = useState<BrollItem[]>([]);
  // v0.7: BGM library / adaptive pause / alignment / titles
  const [bgmMood, setBgmMood] = useState('all');
  const [userBgm, setUserBgm] = useState<{ meta: UserBgmMeta; url: string }[]>([]);
  const [auditionId, setAuditionId] = useState('');
  const auditionRef = useRef<HTMLAudioElement | null>(null);
  const [adaptive, setAdaptive] = useState<{ speech: SpeechAnalysis; tone: ToneAnalysis; rec: QikouRecommendation; energy?: EnergyPaceEstimate | null } | null>(null);
  // v0.7.5 preview speed / cut preview / review （审片） / retake
  const [playbackRate, setPlaybackRate] = useState(1);
  const [previewCut, setPreviewCut] = useState(true);
  const [reviewMode, setReviewMode] = useState(false);
  const [reviewSegs, setReviewSegs] = useState<ReviewSegment[]>([]);
  const [reviewBatchId, setReviewBatchId] = useState('');
  const [retakes, setRetakes] = useState<RetakeCandidate[]>([]);
  const [retakeChecked, setRetakeChecked] = useState<Set<string>>(new Set());
  const [retakeInterpolated, setRetakeInterpolated] = useState(false);
  const [retakeRan, setRetakeRan] = useState(false);
  const [encoderInfo, setEncoderInfo] = useState<{ preferred: VideoEncoder; available: string[] } | null>(null);
  const [mp4Eta, setMp4Eta] = useState<number | null>(null);
  const mp4StartRef = useRef(0);
  const qikouSilenceRef = useRef<Segment[]>([]);
  const denoisePreviewRef = useRef<{ url: string; start: number; end: number; active: boolean } | null>(null);
  const denoiseAudioRef = useRef<HTMLAudioElement | null>(null);
  const fadeTimerRef = useRef<number | undefined>(undefined);
  /** Anti-click fade around a preview jump. v0.7.7: dip to 35% for
   *  ~50 ms (was 5% / 70 ms = an audible hole at every 气口 cut,
   *  heard as volume jumping down-up; export uses a 30 ms fade). */
  function fadeJump() {
    const v = videoRef.current; if (!v) return;
    const target = volume;
    v.volume = Math.min(v.volume, target * 0.35);
    audioChainRef.current?.setOutputGain(0.35, 0.03);
    const a = denoiseAudioRef.current;
    if (a && denoisePreviewRef.current?.active) a.volume = target * 0.35;
    window.clearTimeout(fadeTimerRef.current);
    fadeTimerRef.current = window.setTimeout(() => {
      if (videoRef.current) videoRef.current.volume = target;
      audioChainRef.current?.setOutputGain(1, 0.04);
      if (denoiseAudioRef.current) denoiseAudioRef.current.volume = target;
    }, 50);
  }
  function setRate(r: number) {
    setPlaybackRate(r);
    const v = videoRef.current;
    if (v) { v.playbackRate = r; (v as any).preservesPitch = true; }
    const a = denoiseAudioRef.current;
    if (a) { a.playbackRate = r; (a as any).preservesPitch = true; }
  }
  /** Source-time ranges preview/review must skip: draft 气口 cuts +
   *  ticked retake candidates (not yet applied). */
  function previewRemovedRanges(): Segment[] {
    return [...qikouSilenceRef.current,
      ...retakes.filter(r => retakeChecked.has(r.id)).map(r => ({ start: r.start, end: r.end }))];
  }
  const [alignAudit, setAlignAudit] = useState<(AuditResult & { offsetSec: number; confidence: number }) | null>(null);
  const [titleCands, setTitleCands] = useState<TitleCandidate[]>([]);
  const [titleQuery, setTitleQuery] = useState('');
  const [titleCat, setTitleCat] = useState('all');
  const [titleStyleId, setTitleStyleId] = useState(TITLE_STYLES[0]?.id || '');
  // v0.7.3 draft/applied state (调节先草稿，点应用才生效，可撤销)
  const [dragOver, setDragOver] = useState(false);
  const dragCountRef = useRef(0);
  const [selPlacement, setSelPlacement] = useState<string | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [exportRes, setExportRes] = useState<ExportResolution>('1080p');
  const [mp4Busy, setMp4Busy] = useState(false);
  const [mp4Pct, setMp4Pct] = useState(0);
  const [mp4Path, setMp4Path] = useState('');
  const scrubRef = useRef(0);
  const legacySecretsRef = useRef(readLegacySecrets());
  const [imgGen, setImgGen] = useState<ImageGenSettings>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('ph-imggen-settings') || '{}');
      // Desktop: key lives in main-process safeStorage, never in renderer state.
      // Browser: keep the legacy value in memory only (never re-persisted).
      return { ...defaultImageGenSettings(), ...saved, apiKey: desktopBridge() ? '' : String(saved.apiKey || '') };
    } catch { return defaultImageGenSettings(); }
  });
  const [imgGenBusy, setImgGenBusy] = useState('');
  // Persist settings WITHOUT the API key, always (v0.7.1).
  useEffect(() => { localStorage.setItem('ph-imggen-settings', JSON.stringify({ ...imgGen, apiKey: '' })); }, [imgGen]);
  const [busy, setBusy] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportPct, setExportPct] = useState(0);
  const [exportUrl, setExportUrl] = useState('');
  const [projects, setProjects] = useState<ProjectMeta[]>(() => { try { return JSON.parse(localStorage.getItem('ph-projects') || '[]'); } catch { return []; } });
  const [asr, setAsr] = useState<AsrSettings>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('ph-asr-settings') || '{}');
      return { ...defaultAsrSettings(),
        cloudEndpoint: localStorage.getItem('ph-asr-endpoint') || undefined,
        ...saved,
        // Desktop: key in safeStorage only. Browser: in-memory only.
        cloudKey: desktopBridge() ? '' : String(saved.cloudKey || localStorage.getItem('ph-asr-key') || '') };
    } catch { return defaultAsrSettings(); }
  });
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [dismissedSug, setDismissedSug] = useState<Set<string>>(new Set());
  const [asrJob, setAsrJob] = useState<{ running: boolean; stage: string; pct: number; startedAt: number; error: string }>(
    { running: false, stage: '', pct: 0, startedAt: 0, error: '' });
  const [asrElapsed, setAsrElapsed] = useState(0);
  const [asrCheck, setAsrCheck] = useState('');
  // Local-only deployment: cloud ASR opt-in defaults OFF (persisted locally).
  const [localOnly, setLocalOnly] = useState(() => {
    try { return { ...defaultLocalOnlySettings(), ...JSON.parse(localStorage.getItem('ph-local-only') || '{}') }; }
    catch { return defaultLocalOnlySettings(); }
  });
  const [modelsInfo, setModelsInfo] = useState<any>(null);
  const [modelProgress, setModelProgress] = useState<Record<string, { pct: number; stage: string }>>({});
  const [modelErrors, setModelErrors] = useState<Record<string, string>>({});
  const [appInfo, setAppInfo] = useState<any>(null);
  const [isOnline, setIsOnline] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine);
  const [reviewOnly, setReviewOnly] = useState(false);
  const [cueOffset, setCueOffset] = useState(0.2);
  const [protectEndings, setProtectEndings] = useState(true);
  const asrAbortRef = useRef<AbortController | null>(null);
  const asrJobIdRef = useRef('');
  const desktop = desktopBridge();
  const [lang, setLangState] = useState<UiLang>(loadUiLang);
  const t = tFor(lang);
  function setLang(l: UiLang) { setLangState(l); saveUiLang(l); }
  useEffect(() => {
    document.title = `${t('appName')} · ${t('appNameSub')}`;
    document.documentElement.lang = lang === 'fil' ? 'tl' : lang;
    // v0.7.6: main-process dialogs/update errors follow the UI language.
    desktop?.setUiLang?.(lang)?.catch?.(() => {});
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const langSwitcher = (
    <label className="lang-switcher" title={t('language')}>🌐
      <select aria-label={t('language')} title={t('language')} value={lang} onChange={e => setLang(e.target.value as UiLang)}>
        <option value="zh-CN">{t('langZh')}</option>
        <option value="en">{t('langEn')}</option>
        <option value="fil">{t('langFil')}</option>
      </select>
    </label>
  );
  const [notice, setNotice] = useState('');
  // ---- v0.7.1: safeStorage API keys (desktop) ----
  const [secretStatus, setSecretStatus] = useState<{ available: boolean; backend: string; has: { cloudAsr: boolean; imageGen: boolean } } | null>(null);
  const [cloudKeyDraft, setCloudKeyDraft] = useState('');
  const [imageKeyDraft, setImageKeyDraft] = useState('');
  const [legacySecretWarn, setLegacySecretWarn] = useState(false);
  const cloudKeyReady = desktop ? !!secretStatus?.has.cloudAsr : !!asr.cloudKey.trim();
  const imageKeyReady = desktop ? !!secretStatus?.has.imageGen : !!imgGen.apiKey.trim();
  async function refreshSecretStatus() {
    if (!desktop?.secretStatus) return null;
    try { const st = await desktop.secretStatus(); setSecretStatus(st); return st; }
    catch { return null; }
  }
  useEffect(() => { // migrate legacy plaintext keys into safeStorage, then delete plaintext
    if (!desktop?.secretStatus) return;
    (async () => {
      const st = await refreshSecretStatus();
      const legacy = legacySecretsRef.current;
      if (!legacy.cloudAsr && !legacy.imageGen) return;
      if (!st?.available) { setLegacySecretWarn(true); setNotice(t('secretLegacyWarn')); return; }
      let ok = true;
      if (legacy.cloudAsr && !st.has.cloudAsr) ok = (await desktop.secretSet?.('cloudAsr', legacy.cloudAsr))?.ok === true && ok;
      if (legacy.imageGen && !st.has.imageGen) ok = (await desktop.secretSet?.('imageGen', legacy.imageGen))?.ok === true && ok;
      if (ok) {
        try {
          localStorage.removeItem('ph-asr-key');
          const a = JSON.parse(localStorage.getItem('ph-asr-settings') || '{}'); delete a.cloudKey;
          localStorage.setItem('ph-asr-settings', JSON.stringify(a));
          const im = JSON.parse(localStorage.getItem('ph-imggen-settings') || '{}'); delete im.apiKey;
          localStorage.setItem('ph-imggen-settings', JSON.stringify(im));
        } catch { /* persist effects also strip keys */ }
        legacySecretsRef.current = { cloudAsr: '', imageGen: '' };
        await refreshSecretStatus();
        setNotice(t('secretMigrated'));
      } else {
        setLegacySecretWarn(true);
        setNotice(t('secretUnavailable'));
      }
    })().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function saveSecret(id: 'cloudAsr' | 'imageGen', draft: string, clearDraft: () => void) {
    if (!desktop?.secretSet || !draft.trim()) return;
    const r = await desktop.secretSet(id, draft);
    if (r?.ok) { clearDraft(); await refreshSecretStatus(); setNotice(t('secretSaved')); }
    else setNotice(r?.error === 'safe-storage-unavailable' ? t('secretUnavailable') : String(r?.error || ''));
  }
  async function clearSecret(id: 'cloudAsr' | 'imageGen') {
    await desktop?.secretClear?.(id);
    await refreshSecretStatus();
    setNotice(t('secretNotSaved'));
  }
  /** Desktop cloud-ASR transport: main process holds the key and posts. */
  const cloudTransport = (jobId: string) => async (job: any) => {
    if (!desktop?.cloudAsr) return { ok: false, error: 'Desktop cloud ASR bridge unavailable.' };
    const onAbort = () => { desktop.cloudCancel?.(jobId); };
    job.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      return await desktop.cloudAsr({
        jobId, endpoint: job.endpoint, model: job.model,
        wavBase64: bytesToBase64(job.wav),
        language: job.mode.whisperLang, prompt: job.mode.prompt,
      });
    } finally { job.signal?.removeEventListener('abort', onAbort); }
  };
  // ---- in-app update (own GitHub releases; download needs a click) ----
  // v0.7.3 fix: v0.7.1 checked once, 8s after launch, and swallowed every
  // failure (GitHub API rate-limit = no banner, no message, no retry), and
  // "稍后再说" dismissed that version forever. Now: check at 2.5s, retry
  // once after 90s on failure, re-check every 6h while open, popup + banner
  // on new version, snooze only suppresses the popup for 24h, and failures
  // are always recorded for the Settings page.
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [updateMsg, setUpdateMsg] = useState('');
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updatePct, setUpdatePct] = useState<number | null>(null);
  const [autoUpdate, setAutoUpdate] = useState<boolean>(() => loadAutoUpdateCheck());
  const [snoozeUntil, setSnoozeUntil] = useState<number>(() => loadSnoozeUntil());
  async function checkUpdate(manual: boolean): Promise<UpdateCheckResult | null> {
    if (!desktop?.updateCheck) { if (manual) setUpdateMsg(t('updateDesktopOnly')); return null; }
    setUpdateBusy(true);
    if (manual) setUpdateMsg(t('updateChecking'));
    try {
      const r = await desktop.updateCheck(manual);
      setUpdateResult(r);
      if (r?.ok) {
        setUpdateMsg((r.updateAvailable
          ? t('updateAvailable', { version: r.version, current: r.currentVersion })
          : t('updateUpToDate', { version: r.currentVersion }))
          + (r.fallback ? ` ${t('updateFallbackNote')}` : ''));
      } else {
        // Never silent: Settings shows the reason (rate limit / network).
        setUpdateMsg(r?.error || '');
      }
      return r;
    } catch (e: any) {
      setUpdateMsg(String(e?.message || e));
      return null;
    } finally { setUpdateBusy(false); }
  }
  async function downloadUpdate() {
    if (!desktop?.updateDownload) { setUpdateMsg(t('updateDesktopOnly')); return; }
    if (updateResult?.fallback || !updateResult?.asset) {
      setUpdateMsg(t('updateFallbackNote'));
      desktop?.updateOpenPage?.();
      return;
    }
    setUpdateBusy(true); setUpdatePct(0);
    try {
      const r = await desktop.updateDownload();
      if (r?.ok) {
        const msg = r.action === 'installer-launched' ? t('updateInstallerLaunched')
          : r.kind === 'win-portable' ? t('updateManualPortable')
          : (r.kind === 'mac-dmg' || r.kind === 'mac-zip') ? t('updateManualMac')
          : t('updateManualGeneric');
        setUpdateMsg(msg); setNotice(msg);
      } else {
        setUpdateMsg(r?.code === 'digest-missing' ? t('updateDigestMissing')
          : r?.code === 'no-asset' ? t('updateNoAsset')
          : (r?.error || ''));
      }
    } catch (e: any) {
      setUpdateMsg(String(e?.message || e));
    } finally { setUpdateBusy(false); setUpdatePct(null); }
  }
  function snoozeUpdate() {
    const until = Date.now() + UPDATE_SNOOZE_MS;
    setSnoozeUntil(until); saveSnoozeUntil(until);
  }
  useEffect(() => { // automatic check on launch (default ON, version only)
    if (!desktop?.updateCheck || !loadAutoUpdateCheck()) return;
    let retry: number | undefined;
    const timer = setTimeout(async () => {
      const r = await checkUpdate(false);
      if (!r?.ok) retry = window.setTimeout(() => { checkUpdate(false); }, 90_000);
    }, 2500);
    const interval = setInterval(() => { checkUpdate(false); }, 6 * 60 * 60 * 1000);
    return () => { clearTimeout(timer); if (retry) clearTimeout(retry); clearInterval(interval); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    desktop?.onUpdateProgress?.((p: any) => setUpdatePct(p.pct));
    desktop?.onFfmpegProgress?.((p: any) => {
      if (p.jobId && p.jobId !== 'single-mp4') return;
      setMp4Pct(p.pct);
      setMp4Eta(estimateEtaSec((Date.now() - mp4StartRef.current) / 1000, p.pct));
    });
    desktop?.ffmpegEncoders?.().then((r: any) => {
      if (r?.preferred) setEncoderInfo({ preferred: r.preferred, available: r.available || [] });
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const updateBanner = shouldShowUpdateBannerV2(updateResult) ? (
    <div className="update-banner">
      <span>⬆️ {t('updateAvailable', { version: updateResult!.version!, current: updateResult!.currentVersion! })}
        {updateResult!.fallback ? ` · ${t('updateFallbackNote')}`
          : updateResult!.asset ? ` · ${updateResult!.asset.name}` : ` · ${t('updateNoAsset')}`}
        {updateResult!.asset && !updateResult!.asset.digestPresent ? ` · ${t('updateDigestMissing')}` : ''}</span>
      <span style={{ flex: 1 }} />
      {updatePct != null && <span>{t('updateDownloading', { pct: updatePct })}</span>}
      {updatePct != null
        ? <button onClick={() => desktop?.updateCancel?.()}>{t('updateCancelBtn')}</button>
        : <button className="primary" disabled={updateBusy} onClick={downloadUpdate}>
            {updateResult!.asset?.manual || updateResult!.fallback ? t('updateDownloadManualBtn') : t('updateDownloadBtn')}</button>}
      <button onClick={() => desktop?.updateOpenPage?.()}>{t('updateOpenPage')}</button>
    </div>
  ) : null;
  const updatePopup = shouldShowUpdatePopup(updateResult, Date.now(), snoozeUntil) ? (
    <div className="modal-overlay" role="dialog" aria-modal="true">
      <div className="modal-card">
        <h3>{t('updatePopupTitle', { version: updateResult!.version! })}</h3>
        <p className="muted">{t('updatePopupBody', { current: updateResult!.currentVersion!, repo: UPDATE_SOURCE_LABEL })}</p>
        {updateResult!.fallback && <p className="muted">{t('updateFallbackNote')}</p>}
        {updatePct != null && <p className="muted">{t('updateDownloading', { pct: updatePct })}</p>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button onClick={snoozeUpdate}>{t('updateSnooze')}</button>
          <button onClick={() => desktop?.updateOpenPage?.()}>{t('updateOpenPage')}</button>
          <button className="primary" disabled={updateBusy} onClick={downloadUpdate}>
            {updateResult!.asset?.manual || updateResult!.fallback ? t('updateDownloadManualBtn') : t('updateDownloadBtn')}</button>
        </div>
      </div>
    </div>
  ) : null;
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<File | null>(null);
  const samplesRef = useRef<{ samples: Float32Array; sampleRate: number } | null>(null);
  const clipIdxRef = useRef(0);
  const undoRef = useRef<Editable[]>([]); const redoRef = useRef<Editable[]>([]);
  const [, setHistTick] = useState(0);
  const cancelExportRef = useRef(false);
  const playedSoundsRef = useRef<Set<string>>(new Set());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaSrcRef = useRef<MediaElementAudioSourceNode | null>(null);

  const total = useMemo(() => ed.clips.reduce((a, c) => a + (c.out - c.in), 0), [ed.clips]);
  const clipStarts = useMemo(() => { const arr: number[] = []; let a = 0; for (const c of ed.clips) { arr.push(a); a += c.out - c.in; } return arr; }, [ed.clips]);

  function commit(next: Editable) { undoRef.current.push(JSON.parse(JSON.stringify(ed))); if (undoRef.current.length > 80) undoRef.current.shift(); redoRef.current = []; setEd(next); setHistTick(t => t + 1); }
  const patch = (p: Partial<Editable>) => commit({ ...ed, ...p });
  function undo() { const prev = undoRef.current.pop(); if (!prev) return; redoRef.current.push(JSON.parse(JSON.stringify(ed))); setEd(prev); setHistTick(t => t + 1); }
  function redo() { const nxt = redoRef.current.pop(); if (!nxt) return; undoRef.current.push(JSON.parse(JSON.stringify(ed))); setEd(nxt); setHistTick(t => t + 1); }

  useEffect(() => { localStorage.setItem('ph-asr-settings', JSON.stringify({ ...asr, cloudKey: '' })); }, [asr]);
  useEffect(() => { // v0.7: restore custom BGM library (IndexedDB, local only)
    listUserBgm().then(list => {
      setUserBgm(list);
      setSounds(prev => [...prev.filter(x => x.source !== 'user'),
        ...list.map(({ meta, url }) => ({ id: meta.id, name: meta.name, url, duration: meta.duration,
          format: meta.format, category: meta.category, keywords: meta.keywords,
          favorite: meta.favorite, source: 'user' as const, mood: meta.category }))]);
    }).catch(() => { /* library unavailable: built-in still works */ });
  }, []);
  useEffect(() => {
    localStorage.setItem('ph-local-only', JSON.stringify(localOnly));
    // Main process enforces opt-in + endpoint origin for cloud requests.
    desktop?.localSettingsSet?.({ ...localOnly, cloudEndpoint: asr.cloudEndpoint,
      imageGenOptIn: imgGen.enabled, imageEndpoint: imgGen.endpoint });
    if (!localOnly.cloudOptIn && asr.provider === 'cloud') setAsr(a => ({ ...a, provider: 'local' }));
  }, [localOnly, asr.cloudEndpoint, imgGen.enabled, imgGen.endpoint]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = () => setIsOnline(true), off = () => setIsOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    desktop?.appInfo?.().then(setAppInfo).catch(() => {});
    desktop?.onModelProgress?.((p: any) => setModelProgress(m => ({ ...m, [p.id]: { pct: p.pct, stage: p.stage } })));
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function refreshModels() {
    if (!desktop?.modelsList) return;
    try { setModelsInfo(await desktop.modelsList()); } catch { /* desktop only */ }
  }
  useEffect(() => { if (view === 'settings') refreshModels(); }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!asrJob.running) return;
    const t = setInterval(() => setAsrElapsed(Math.floor((Date.now() - asrJob.startedAt) / 1000)), 500);
    return () => clearInterval(t);
  }, [asrJob.running, asrJob.startedAt]);
  useEffect(() => {
    desktop?.onAsrProgress?.((p) => {
      if (p.jobId === asrJobIdRef.current)
        setAsrJob(j => ({ ...j, stage: p.stage, pct: p.pct }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // autosave (project JSON only; media files themselves are never modified or copied)
  useEffect(() => { const t = setTimeout(() => localStorage.setItem('ph-autosave', JSON.stringify({ projectId, projectName, createdAt, ed })), 600); return () => clearTimeout(t); }, [ed, projectName, projectId, createdAt]);

  /* ---- v0.7.3 drag-drop import (whole window) + timeline Delete key ---- */
  function handleDropFiles(files: FileList | File[]) {
    const { videos, rejected } = classifyDrop(Array.from(files as ArrayLike<File>));
    const rejectedNames = rejected.map(f => f.name).join(', ');
    if (videos.length > 1) {
      addBatchFiles(videos);
      setView('batch');
      setNotice(t('dropMultiBatch', { n: videos.length })
        + (rejected.length ? ` ${t('dropSomeRejected', { names: rejectedNames })}` : ''));
    } else if (videos.length === 1) {
      importVideo(videos[0]);
      if (rejected.length) setNotice(t('dropSomeRejected', { names: rejectedNames }));
    } else if (rejected.length) {
      setNotice(t('dropNotVideo', { names: rejectedNames }));
      setBatchNotice(t('dropNotVideo', { names: rejectedNames }));
    }
  }
  const dropHandlerRef = useRef(handleDropFiles);
  dropHandlerRef.current = handleDropFiles;
  useEffect(() => {
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files');
    const onEnter = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); dragCountRef.current++; setDragOver(true); };
    const onOver = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragCountRef.current = Math.max(0, dragCountRef.current - 1);
      if (dragCountRef.current === 0) setDragOver(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragCountRef.current = 0; setDragOver(false);
      if (e.dataTransfer?.files.length) dropHandlerRef.current(e.dataTransfer.files);
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);
  const deletePlacementRef = useRef<() => void>(() => {});
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isDeleteKey(e.key) || isEditableTarget(e.target)) return;
      deletePlacementRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  function deleteSelectedPlacement() {
    if (!selPlacement) return;
    const pl = ed.placements.find(x => x.id === selPlacement);
    if (!pl) { setSelPlacement(null); return; }
    patch({ placements: removePlacement(ed.placements, selPlacement) });
    setSelPlacement(null);
    setNotice(t('soundDeleted'));
  }
  deletePlacementRef.current = deleteSelectedPlacement;
  /** Scrub seek: playhead + preview frame follow while dragging (throttled
   *  video seeks so dragging stays smooth; final position always lands). */
  function scrubSeek(time: number, final = false) {
    const clamped = Math.max(0, Math.min(total || 0, time));
    setPlayhead(clamped);
    const now = performance.now();
    if (!final && now - scrubRef.current < 70) return;
    scrubRef.current = now;
    seek(clamped);
  }

  function timelineToSource(t: number): { idx: number; src: number } {
    for (let i = 0; i < ed.clips.length; i++) { const c = ed.clips[i], len = c.out - c.in; if (t < clipStarts[i] + len || i === ed.clips.length - 1) return { idx: i, src: c.in + Math.max(0, Math.min(len, t - clipStarts[i])) }; }
    return { idx: 0, src: 0 };
  }
  function seek(t: number) {
    const clamped = Math.max(0, Math.min(total || 0, t)); setPlayhead(clamped); playedSoundsRef.current.clear();
    const v = videoRef.current; if (!v || !ed.clips.length) return;
    const { idx, src } = timelineToSource(clamped); clipIdxRef.current = idx; v.currentTime = src;
  }
  const [playProblem, setPlayProblem] = useState(false);
  const stallRef = useRef<StallState>(newStallState(Date.now(), 0));
  /** Play with honest failure handling: never leave UI showing "Pause"
   *  while the element is actually paused/frozen (v0.6.0 bug). */
  async function safePlay(): Promise<boolean> {
    const v = videoRef.current; if (!v) return false;
    v.playbackRate = playbackRate; (v as any).preservesPitch = true;
    // v0.7.5 root-cause fix: applied/draft denoise must enter the graph
    // on play, not only when a slider is touched — otherwise A/B and
    // applied denoise silently play the original.
    ensureAudioGraph();
    const dp = denoisePreviewRef.current;
    if (dp?.active) {
      const a = denoiseAudioRef.current;
      const off = v.currentTime - dp.start;
      if (a && off >= 0 && off < dp.end - dp.start) {
        v.muted = true;
        a.playbackRate = playbackRate;
        a.currentTime = off; a.play().catch(() => {});
      } else {
        // Outside the pre-rendered segment: play the original instead
        // of muting into silence (v0.7.7; was a volume drop to zero).
        v.muted = false; v.volume = volume;
      }
    } else { v.muted = false; v.volume = volume; }
    if (audioCtxRef.current?.state === 'suspended') audioCtxRef.current.resume().catch(() => {});
    try {
      await v.play();
      setPlaying(true); setPlayProblem(false);
      stallRef.current = newStallState(Date.now(), v.currentTime);
      return true;
    } catch (e: any) {
      setPlaying(false); setPlayProblem(true);
      setNotice(t('playFailed', { msg: `${e?.name || 'Error'}: ${String(e?.message || e).slice(0, 120)}` }));
      return false;
    }
  }
  function togglePlay() {
    const v = videoRef.current; if (!v) return;
    if (playing && !v.paused) { v.pause(); denoiseAudioRef.current?.pause(); setPlaying(false); }
    else { if (playhead >= total - 0.05) seek(0); void safePlay(); }
  }
  // Watchdog: if UI says playing but the media clock is frozen (codec stall,
  // suspended WebAudio graph, seek loop), recover once via direct-audio
  // replay, then pause with a clear error + transcode-fix offer.
  useEffect(() => {
    if (!playing) return;
    const iv = setInterval(() => {
      const v = videoRef.current; if (!v || exporting) return;
      const { verdict, state } = stallTick(stallRef.current, Date.now(), true, v.paused, v.currentTime);
      stallRef.current = state;
      if (verdict === 'recover') {
        setNotice(t('playRecovering'));
        // direct-audio fallback: bypass any processing chain
        if (mediaSrcRef.current && audioCtxRef.current) {
          try { mediaSrcRef.current.disconnect(); mediaSrcRef.current.connect(audioCtxRef.current.destination); } catch { /* noop */ }
          audioCtxRef.current.resume().catch(() => {});
        }
        v.muted = false; v.volume = volume;
        v.play().catch(() => {});
      } else if (verdict === 'give-up') {
        v.pause(); setPlaying(false); setPlayProblem(true);
        setNotice(t('playStalled'));
      }
    }, 1000);
    return () => clearInterval(iv);
  }, [playing, exporting, volume]); // eslint-disable-line react-hooks/exhaustive-deps
  async function transcodeFix() {
    const file = fileRef.current;
    if (!file || !desktop?.transcodePreview) return;
    const filePath = desktop.getPathForFile?.(file) || '';
    if (!filePath) { setNotice(t('transcodeFailed', { msg: 'no file path' })); return; }
    setBusy(t('transcodeFixing'));
    try {
      const r = await desktop.transcodePreview(filePath);
      if (!r?.ok || !r.url) throw new Error(r?.error || 'transcode failed');
      const fixedUrl: string = r.url;
      setSource(s => (s ? { ...s, url: fixedUrl } : s));
      setPlayProblem(false); seek(0);
      setNotice(t('transcodeFixed'));
    } catch (e: any) {
      setNotice(t('transcodeFailed', { msg: localizeError(t, lang, String(e?.message || e)).slice(0, 300) }));
    } finally { setBusy(''); }
  }
  function onTimeUpdate() {
    const v = videoRef.current; if (!v || !ed.clips.length) return;
    // Denoise preview audio follows the video clock (drift-corrected).
    const dp = denoisePreviewRef.current;
    if (dp?.active && denoiseAudioRef.current && !v.paused) {
      const a = denoiseAudioRef.current;
      const off = v.currentTime - dp.start;
      if (off < 0 || off >= dp.end - dp.start) {
        a.pause();
        if (v.muted) { v.muted = false; v.volume = volume; }
      } else {
        if (!v.muted) v.muted = true;
        if (Math.abs(a.currentTime - off) > 0.35) a.currentTime = off;
        if (a.paused) a.play().catch(() => {});
      }
    }
    // v0.7.5 preview-cut / review: skip draft-removed ranges with a fade.
    if ((previewCut || reviewMode) && !v.paused) {
      const removed = previewRemovedRanges();
      const hit = removed.find(r => v.currentTime >= r.start + 0.02 && v.currentTime < r.end - 0.02);
      if (hit) { fadeJump(); v.currentTime = hit.end; return; }
      if (reviewMode && reviewSegs.length) {
        const nxt = nextKeptStart(reviewSegs, v.currentTime);
        if (nxt !== null && nxt - v.currentTime > 0.05) { fadeJump(); v.currentTime = nxt; return; }
      }
    }
    if (!skipRemoved && !reviewMode) { setPlayhead(Math.min(total, v.currentTime)); return; }
    let idx = clipIdxRef.current; const clip = ed.clips[idx]; if (!clip) return;
    if (v.currentTime >= clip.out - 0.03) {
      if (idx + 1 < ed.clips.length) { fadeJump(); clipIdxRef.current = idx + 1; v.currentTime = ed.clips[idx + 1].in; }
      else { v.pause(); setPlaying(false); setPlayhead(total); return; }
    } else if (v.currentTime < clip.in - 0.5) { /* external seek */ const m = timelineToSource(playhead); clipIdxRef.current = m.idx; }
    idx = clipIdxRef.current; const c2 = ed.clips[idx];
    const t = clipStarts[idx] + Math.max(0, v.currentTime - c2.in); setPlayhead(t);
    // trigger placed sounds
    for (const p of ed.placements) {
      if (t >= p.start && t < p.start + 0.35 && !playedSoundsRef.current.has(p.id)) {
        playedSoundsRef.current.add(p.id);
        const s = sounds.find(x => x.id === p.soundId); if (s) { const a = new Audio(s.url); a.volume = p.volume * (s.category === 'Background Music' && ed.audioFx.enabled ? duckGain(ed.audioFx.bgmDucking) : 1); a.play().catch(() => {}); }
      }
    }
  }

  async function decodeAudio(file: File) {
    if (samplesRef.current) return samplesRef.current;
    const ctx = new AudioContext(); const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    const ch = buf.getChannelData(0); const data = { samples: new Float32Array(ch), sampleRate: buf.sampleRate };
    samplesRef.current = data; setPeaks(waveformPeaks(data.samples)); ctx.close(); return data;
  }
  function importVideo(file: File, preset?: { clips: Clip[]; cues: Cue[]; aspect: Aspect; subSize: number; subColor: string; subBottom: number }) {
    fileRef.current = file; samplesRef.current = null; setPeaks([]);
    const url = URL.createObjectURL(file); const tmp = document.createElement('video');
    tmp.src = url; tmp.muted = true;
    tmp.onloadedmetadata = () => {
      const dur = tmp.duration, w = tmp.videoWidth, h = tmp.videoHeight;
      tmp.currentTime = Math.min(1, dur / 2);
      tmp.onseeked = () => {
        const cv = document.createElement('canvas'); cv.width = 320; cv.height = Math.round(320 * h / Math.max(1, w));
        cv.getContext('2d')?.drawImage(tmp, 0, 0, cv.width, cv.height);
        const thumb = cv.toDataURL('image/jpeg', 0.7);
        setSource({ url, name: file.name, duration: dur, w, h, thumb });
        setProjectName(file.name.replace(/\.[^.]+$/, ''));
        // Batch "open in editor" loads the same EDL (kept segments + cues);
        // a plain import starts from one full-length clip.
        if (preset && preset.clips.length) patch({ clips: preset.clips, cues: cuesSourceToTimeline(preset.cues, preset.clips), cuesTimeline: true, aspect: preset.aspect, subSize: preset.subSize, subColor: preset.subColor, subBottom: preset.subBottom });
        else patch({ clips: [{ id: uid(), name: file.name, in: 0, out: dur, transition: 'None', transitionDur: 0.4 }] });
        setPlayhead(0); clipIdxRef.current = 0; setView('editor');
        decodeAudio(file).catch(() => setNotice(t('waveformFailed')));
      };
    };
  }
  function newProject(m: 'quick' | 'pro') { setProjectId(uid()); setCreatedAt(Date.now()); setProjectName(t('untitledProject')); setSource(null); fileRef.current = null; samplesRef.current = null; setPeaks([]); commit(blankEditable()); setMode(m); setView('editor'); }
  function saveProjectMeta() {
    const meta: ProjectMeta = { id: projectId, name: projectName, createdAt, updatedAt: Date.now(), thumbnail: source?.thumb || '', duration: total };
    const list = [meta, ...projects.filter(p => p.id !== projectId)]; setProjects(list); localStorage.setItem('ph-projects', JSON.stringify(list));
    setNotice(t('projectSaved'));
  }
  function download(name: string, blob: Blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); }

  const sel = ed.clips.find(c => c.id === selClip) || null;
  function splitAtPlayhead() {
    const { idx, src } = timelineToSource(playhead); const c = ed.clips[idx]; if (!c || src <= c.in + 0.05 || src >= c.out - 0.05) { setNotice(t('splitHint')); return; }
    const a = { ...c, out: src }, b = { ...c, id: uid(), in: src };
    patch({ clips: [...ed.clips.slice(0, idx), a, b, ...ed.clips.slice(idx + 1)] });
  }
  function deleteClip(id: string) { patch({ clips: ed.clips.filter(c => c.id !== id) }); }
  function moveClip(id: string, dir: number) {
    const i = ed.clips.findIndex(c => c.id === id), j = i + dir; if (j < 0 || j >= ed.clips.length) return;
    const arr = [...ed.clips]; [arr[i], arr[j]] = [arr[j], arr[i]]; patch({ clips: arr });
  }
  function updateClip(id: string, p: Partial<Clip>) { patch({ clips: ed.clips.map(c => c.id === id ? { ...c, ...p } : c) }); }

  async function analyzeSilence() {
    if (!fileRef.current) { setNotice(t('importVideoFirst')); return; }
    setBusy(t('analyzingAudio'));
    try { const { samples, sampleRate } = await decodeAudio(fileRef.current);
      let r = detectSilence(samples, sampleRate, silParams);
      if (protectEndings && transcript) {
        const silence = protectSentenceEndings(r.silence, transcript.segments, 0.35);
        const kept: Segment[] = []; let cur = 0; const dur = samples.length / sampleRate;
        for (const sg of silence) { if (sg.start > cur) kept.push({ start: cur, end: sg.start }); cur = Math.max(cur, sg.end); }
        if (cur < dur) kept.push({ start: cur, end: dur });
        r = { silence, kept: kept.filter(k => k.end - k.start > 0.05) };
      }
      setSilResult(r);
      setNotice(t('foundSilences', { n: r.silence.length })); }
    catch { setNotice(t('analysisFailed')); }
    setBusy('');
  }
  // Ripple-remap every timeline item after a cut so subtitles/sounds/
  // stickers/keyframes stay aligned (preview, export and SRT alike).
  function rippleAll(kept: Segment[], nextClips: Clip[]) {
    const toSource = (tt: number) => timelineToSource(tt).src;
    const cues = ed.cuesTimeline
      ? rippleRemapCues(ed.cues.map(c => ({ ...c, start: toSource(c.start), end: toSource(c.end),
          words: c.words?.map(w => ({ ...w, start: toSource(w.start), end: toSource(w.end) })) })), kept)
      : rippleRemapCues(ed.cues, kept);
    return {
      clips: nextClips, cues, cuesTimeline: true,
      placements: rippleRemapItems(ed.placements.map(pl => ({ ...pl, start: toSource(pl.start) })), kept),
      stickers: rippleRemapItems(ed.stickers.map(st => ({ ...st, start: toSource(st.start), end: toSource(st.end) })), kept),
      keyframes: ed.keyframes.map(k => ({ ...k, time: rippleMapTime(toSource(k.time), kept) })),
      broll: rippleRemapItems(ed.broll.map(b => ({ ...b, start: toSource(b.start), end: toSource(b.end) })), kept),
      titles: rippleRemapItems(ed.titles.map(ti => ({ ...ti, start: toSource(ti.start), end: toSource(ti.end) })), kept),
    };
  }
  function applySilenceCuts() {
    if (!silResult) return;
    const next = rippleClips(ed.clips, silResult.kept);
    if (next.length) { commit({ ...ed, ...rippleAll(silResult.kept, next) }); seek(0);
      setNotice(t('cutsAppliedSummary', { n: silResult.silence.length, sec: savedSec.toFixed(1),
        dur: fmt(next.reduce((a, c) => a + c.out - c.in, 0)) })); }
  }
  const savedSec = silResult && source ? Math.max(0, source.duration - silResult.kept.reduce((a, k) => a + k.end - k.start, 0)) : 0;

  function sourceToTimeline(src: number): number | null {
    for (let i = 0; i < ed.clips.length; i++) {
      const c = ed.clips[i];
      if (src >= c.in && src <= c.out) return clipStarts[i] + (src - c.in);
    }
    return null;
  }
  const sourceTime = ed.clips.length ? timelineToSource(playhead).src : playhead;
  function addCue() { const st = ed.cuesTimeline ? playhead : sourceTime; patch({ cues: [...ed.cues, { id: uid(), start: st, end: st + 2.5, text: t('newSubtitle') }] }); }
  // ASR cues carry SOURCE times; manual cues are added at the source playhead too.
  const cueTime = ed.cuesTimeline ? playhead : sourceTime;
  const activeCue = ed.cues.find(c => cueTime >= c.start && cueTime <= c.end);
  function renderActiveCue() {
    if (!activeCue) return null;
    if (activeCue.words?.length) {
      return activeCue.words.map((wd, i) => (
        <span key={i} className={cueTime >= wd.start && cueTime <= wd.end ? 'kw on' : 'kw'}>{wd.word} </span>
      ));
    }
    return renderCueText(activeCue.text);
  }
  function renderCueText(text: string) {
    if (!ed.highlight) return text;
    return text.split(new RegExp(`(${ed.highlight.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi')).map((part, i) =>
      part.toLowerCase() === ed.highlight.toLowerCase() ? <span key={i} className="hl">{part}</span> : part);
  }
  function startDictation() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { setNotice(t('dictationUnavailable')); return; }
    const rec = new SR(); rec.lang = asr.languageMode === 'ph-english' ? 'en-PH' : 'tl-PH'; rec.interimResults = false;
    rec.onresult = (e: any) => { const text = e.results[0][0].transcript;
      patch({ cues: [...ed.cues, { id: uid(), start: sourceTime, end: sourceTime + 3, text }] }); };
    rec.onerror = () => setNotice(t('dictationFailed'));
    rec.start(); setNotice(t('listening'));
  }

  async function checkLocalAsr() {
    if (!desktop?.asrCheck) { setAsrCheck(t('localCheckNeedsDesktop')); return; }
    setAsrCheck(t('checkingPython'));
    const r = await desktop.asrCheck();
    setAsrCheck(r.ok
      ? t('localReady', { python: r.python || '', fw: r.fasterWhisper || '', cuda: r.cudaDevices ?? 0 })
      : `⚠ ${r.error ? localizeError(t, lang, r.error) : t('localNotReady')}`);
  }

  function finishTranscript(tr: Transcript) {
    if (!tr.words?.length && !(tr.text || '').trim()) {
      setAsrJob(j => ({ ...j, error: t('asrEmptyResult') }));
      setNotice(t('asrEmptyResult'));
      return;
    }
    setTranscript(tr);
    const rawCues = segmentsToCues(tr.segments);
    const alreadyCut = source ? ed.clips.reduce((a, c) => a + c.out - c.in, 0) < source.duration - 0.5 : false;
    const cues = alreadyCut ? cuesSourceToTimeline(rawCues, ed.clips) : rawCues;
    patch({ cues, cuesTimeline: alreadyCut });
    setSuggestions(buildSuggestions(tr, silResult?.silence || []));
    setDismissedSug(new Set());
    const low = cues.filter(c => c.lowConfidence).length;
    setNotice(t('transcriptReady', {
      seg: tr.segments.length, words: tr.words.length, lang: tr.language || t('unknown'),
      prob: tr.languageProbability ? ` (${Math.round(tr.languageProbability * 100)}%)` : '',
      cues: cues.length, low }));
  }

  async function runTranscription(): Promise<Transcript | null> {
    if (!fileRef.current) { setNotice(t('importThenTranscribe')); return null; }
    const mode = languageMode(asr.languageMode);
    const jobId = uid(); asrJobIdRef.current = jobId;
    setAsrJob({ running: true, stage: t('extractingAudio'), pct: 5, startedAt: Date.now(), error: '' });
    setAsrElapsed(0);
    try {
      if (asr.provider === 'cloud') {
        const { samples, sampleRate } = await decodeAudio(fileRef.current);
        const wav = encodeWav16k(samples, sampleRate);
        const ctrl = new AbortController(); asrAbortRef.current = ctrl;
        const t = await transcribeCloud({
          endpoint: asr.cloudEndpoint, apiKey: desktop ? '' : asr.cloudKey, model: asr.cloudModel,
          wav, mode, signal: ctrl.signal,
          transport: desktop?.cloudAsr ? cloudTransport(jobId) : undefined,
          onStage: (stage, pct) => setAsrJob(j => ({ ...j, stage, pct })),
        });
        finishTranscript(t);
        setAsrJob(j => ({ ...j, running: false, stage: 'Done', pct: 100 }));
        return t;
      } else {
        if (!desktop?.asrTranscribe) throw new Error(t('localNeedsDesktop'));
        const filePath = desktop.getPathForFile?.(fileRef.current) || '';
        let wavBase64: string | undefined;
        if (!filePath) {
          const { samples, sampleRate } = await decodeAudio(fileRef.current);
          wavBase64 = bytesToBase64(encodeWav16k(samples, sampleRate));
        }
        // Use an actually-downloaded model: if the selected one is missing
        // (e.g. medium downloaded, default still small) switch automatically
        // instead of failing; if none downloaded, say so clearly.
        let useModel = asr.localModel;
        if (desktop.modelsList) {
          try {
            const info = await desktop.modelsList();
            const installed = (info?.models || []).filter((m: any) => m.installed).map((m: any) => m.id);
            const picked = pickInstalledModel(asr.localModel, installed);
            if (!picked) throw new Error(t('asrNoModel'));
            if (picked !== asr.localModel) {
              setNotice(t('asrModelSwitched', { from: asr.localModel, to: picked }));
              setAsr(a => ({ ...a, localModel: picked }));
              useModel = picked;
            }
          } catch (e: any) { if (String(e?.message).includes(t('asrNoModel').slice(0, 12))) throw e; }
        }
        setAsrJob(j => ({ ...j, stage: t('startingLocalWhisper', { model: useModel }), pct: 8 }));
        const r = await desktop.asrTranscribe({
          jobId, filePath: filePath || undefined, wavBase64,
          model: useModel, language: mode.whisperLang, prompt: mode.prompt,
          device: asr.localDevice, vadFilter: asr.vadFilter,
        });
        if (!r.ok || !r.transcript) throw new Error(r.error ? localizeError(t, lang, r.error) : t('localTranscribeFailed'));
        finishTranscript(r.transcript);
        setAsrJob(j => ({ ...j, running: false, stage: t('stageDone'), pct: 100 }));
        return r.transcript as Transcript;
      }
    } catch (e: any) {
      const cancelled = e?.name === 'AbortError';
      setAsrJob(j => ({ ...j, running: false, stage: cancelled ? t('stageCancelled') : t('stageFailed'),
        error: cancelled ? '' : localizeError(t, lang, String(e?.message || e)) }));
      return null;
    }
  }
  function cancelTranscription() {
    asrAbortRef.current?.abort();
    if (desktop?.asrCancel && asrJobIdRef.current) desktop.asrCancel(asrJobIdRef.current);
    setAsrJob(j => ({ ...j, running: false, stage: t('stageCancelled') }));
  }

  function auditionRange(start: number, end: number) {
    const v = videoRef.current; if (!v) return;
    v.currentTime = Math.max(0, start - 0.6); v.play(); setPlaying(true);
    window.setTimeout(() => { if (videoRef.current && videoRef.current.currentTime >= end) { videoRef.current.pause(); setPlaying(false); } },
      Math.max(400, (end - start + 1.2) * 1000));
  }
  function applySuggestionCut(sug: Suggestion) {
    const kept: Segment[] = [];
    for (const c of ed.clips) {
      if (sug.end <= c.in || sug.start >= c.out) { kept.push({ start: c.in, end: c.out }); continue; }
      if (sug.start > c.in + 0.05) kept.push({ start: c.in, end: sug.start });
      if (sug.end < c.out - 0.05) kept.push({ start: sug.end, end: c.out });
    }
    const next = rippleClips(ed.clips, kept);
    if (next.length) commit({ ...ed, ...rippleAll(kept, next) });
    setDismissedSug(prev => new Set(prev).add(sug.id));
    setNotice(t('cutApplied', { kind: suggestionKindLabel(t, sug.kind), text: sug.text }));
  }

  function importSounds(files: FileList) {
    Array.from(files).forEach(f => {
      const url = URL.createObjectURL(f); const a = new Audio(url);
      a.onloadedmetadata = () => { const h = heuristicCategory(f.name);
        setSounds(s => [...s, { id: uid(), name: f.name, url, duration: a.duration, format: f.name.split('.').pop()?.toUpperCase() || '', category: h.category, keywords: h.keywords, favorite: false }]); };
    });
  }
  function importMedia(files: FileList) {
    Array.from(files).forEach(f => { const h = heuristicCategory(f.name);
      setMedia(m => [...m, { id: uid(), name: f.name, url: URL.createObjectURL(f), kind: f.type.startsWith('video') ? 'video' : 'image', category: h.category, keywords: h.keywords }]); });
  }
  function addSoundToTimeline(s: SoundItem) {
    patch({ placements: [...ed.placements, { id: uid(), soundId: s.id, name: s.name, start: playhead, volume: 0.8, fadeIn: 0.1, fadeOut: 0.2 }] });
    setNotice(t('soundPlaced', { name: s.name, time: fmt(playhead) }));
  }


  /* ---- v0.7 BGM library ---- */
  function audition(url: string, id: string) {
    if (auditionId === id) { auditionRef.current?.pause(); setAuditionId(''); return; }
    auditionRef.current?.pause();
    const a = new Audio(url); a.volume = 0.8; a.loop = true;
    a.play().catch(() => {}); auditionRef.current = a; setAuditionId(id);
  }
  async function uploadUserBgm(files: FileList) {
    for (const f of Array.from(files)) {
      const v = validateBgmFile(f.name, f.size);
      if (!v.ok) { setNotice(t('bgmSaveFailed', { msg: v.reason ? localizeError(t, lang, v.reason) : f.name })); continue; }
      const url = URL.createObjectURL(f); const a = new Audio(url);
      const dur = await new Promise<number>(res => { a.onloadedmetadata = () => res(a.duration || 0); a.onerror = () => res(0); });
      try {
        const meta = await saveUserBgm(f, { name: f.name.replace(/\.[^.]+$/, ''), duration: dur,
          format: (f.name.split('.').pop() || '').toUpperCase(), category: 'warm', keywords: '', favorite: false });
        const item: SoundItem = { id: meta.id, name: meta.name, url, duration: dur, format: meta.format,
          category: meta.category, keywords: '', favorite: false, source: 'user', mood: meta.category };
        setUserBgm(prev => [...prev, { meta, url }]);
        setSounds(prev => [...prev, item]);
        setNotice(t('bgmSaved', { name: meta.name }));
      } catch (e: any) { setNotice(t('bgmSaveFailed', { msg: localizeError(t, lang, String(e?.message || e)).slice(0, 160) })); }
    }
  }
  function useBgmPad(snd: SoundItem) {
    const pl = makeBgmPlacement(snd.id, snd.name, { volume: 0.16, fadeIn: 1, fadeOut: 2, duck: true });
    patch({ placements: [...ed.placements.filter(x => !(x.loop && x.start === 0)), pl] });
    setNotice(t('soundPlaced', { name: snd.name, time: fmt(0) }));
  }
  async function removeUserBgm(id: string) {
    await deleteUserBgm(id).catch(() => {});
    setUserBgm(prev => prev.filter(x => x.meta.id !== id));
    setSounds(prev => prev.filter(x => x.id !== id));
  }
  function patchUserBgm(id: string, p: Partial<UserBgmMeta>) {
    updateUserBgm(id, p).catch(() => {});
    setUserBgm(prev => prev.map(x => x.meta.id === id ? { ...x, meta: { ...x.meta, ...p } } : x));
    setSounds(prev => prev.map(x => x.id === id
      ? { ...x, category: p.category ?? x.category, mood: p.category ?? x.mood,
          keywords: p.keywords ?? x.keywords, favorite: p.favorite ?? x.favorite } : x));
  }

  /* ---- v0.7 adaptive pause (v0.7.5: auto-ASR first, full result) ---- */
  async function runAdaptive() {
    if (!fileRef.current) { setNotice(t('importVideoFirst')); return; }
    setBusy(t('qikouAnalyzing'));
    try {
      let words = transcript?.words?.length ? transcript.words
        : ed.cues.flatMap(c => c.words || []);
      if (!words.length) {
        // No subtitles: one-click ASR (word timings) then measure.
        // Cloud only runs if the user already opted in (provider choice
        // is theirs); local needs the desktop app + a downloaded model.
        setNotice(t('adaptiveAutoAsr'));
        const tr = await runTranscription();
        if (tr?.words?.length) words = tr.words;
      }
      const { samples, sampleRate } = await decodeAudio(fileRef.current);
      const speech = analyzeSpeech(words);
      const tone = analyzeTone(samples, sampleRate, words);
      const rec = recommendQikou(speech, tone);
      const energy = words.length ? null : estimatePaceFromEnergy(samples, sampleRate);
      setAdaptive({ speech, tone, rec, energy });
      if (!words.length) setNotice(t('adaptiveNeedWords'));
    } catch { setNotice(t('analysisFailed')); }
    setBusy('');
  }
  function applyAdaptiveRec() {
    if (!adaptive) return;
    setQikou(applyAdaptive(qikouDraft, adaptive.rec));
    setNotice(`${t('adaptiveApplied')} ${t('draftDirty')}`);
  }
  const adaptiveReasonText = (codes: string[]) => codes.map(c =>
    c === 'fast-pace' ? t('reasonFastPace') : c === 'slow-pace' ? t('reasonSlowPace')
    : c === 'strong-tone' ? t('reasonStrongTone') : c === 'soft-tone' ? t('reasonSoftTone')
    : c === 'long-sentence-pauses' ? t('reasonLongPauses')
    : c === 'no-speech-data' ? t('reasonNoData') : t('reasonNormalPace')).join('；');

  /* ---- v0.7.5 retake removal ---- */
  function runRetakeDetect() {
    const fromTranscript = transcript?.words?.length ? transcript.words : null;
    if (!fromTranscript && !ed.cues.length) {
      setRetakes([]); setRetakeRan(true);
      setNotice(t('retakeNeedAsr'));
      return;
    }
    const { words, interpolated } = fromTranscript
      ? { words: fromTranscript, interpolated: false }
      : wordsFromCuesForRetake(ed.cuesTimeline
          ? ed.cues.map(c => ({ ...c,
              start: timelineToSource(c.start).src, end: timelineToSource(c.end).src,
              words: c.words?.map(w => ({ ...w, start: timelineToSource(w.start).src, end: timelineToSource(w.end).src })) }))
          : ed.cues);
    const found = detectRetakes(words);
    setRetakes(found);
    setRetakeChecked(new Set(found.map(f => f.id)));
    setRetakeInterpolated(interpolated);
    setRetakeRan(true);
    setNotice(found.length ? t('retakeFound', { n: found.length }) : t('retakeNone'));
  }
  function applyRetakes() {
    const chosen = retakes.filter(r => retakeChecked.has(r.id));
    if (!chosen.length || !source) return;
    const kept = keptAfterRetakes(chosen, source.duration);
    const next = rippleClips(ed.clips, kept);
    if (!next.length) return;
    commit({ ...ed, ...rippleAll(kept, next) });
    setRetakes([]); setRetakeChecked(new Set()); setRetakeRan(false);
    seek(0);
    setNotice(t('retakeApplied', { n: chosen.length }));
  }
  const retakeKindLabel = (k: RetakeCandidate['kind']) =>
    k === 'duplicate-sentence' ? t('retakeKindDuplicate')
    : k === 'restart' ? t('retakeKindRestart')
    : k === 'start-repeat' ? t('retakeKindStart') : t('retakeKindOverlap');

  /* ---- v0.7.5 review （审片） ---- */
  function enterReview(batchId = '') {
    if (!source) { setNotice(t('importVideoFirst')); return; }
    // Review the cut result: applied clips minus draft-removed ranges.
    const removed = previewRemovedRanges();
    const clipRanges = ed.clips.map(c => ({ start: c.in, end: c.out }));
    const kept: Segment[] = [];
    for (const cr of clipRanges) {
      let parts = [cr];
      for (const r of removed) {
        parts = parts.flatMap(part => {
          if (r.end <= part.start || r.start >= part.end) return [part];
          const out: Segment[] = [];
          if (r.start > part.start + 0.03) out.push({ start: part.start, end: r.start });
          if (r.end < part.end - 0.03) out.push({ start: r.end, end: part.end });
          return out;
        });
      }
      kept.push(...parts);
    }
    setReviewSegs(buildReviewSegments(kept.length ? kept : clipRanges));
    setReviewBatchId(batchId);
    setReviewMode(true);
    setPreviewCut(true);
    seek(0);
    void safePlay();
  }
  function exitReview() {
    setReviewMode(false);
    setReviewBatchId('');
  }
  function reviewVerdict(v: Verdict) {
    const idx = reviewIndexAt(reviewSegs, sourceTime);
    if (idx < 0) return;
    setReviewSegs(segs => setVerdict(segs, reviewSegs[idx].index, v));
    if (v === 'fail') {
      // Jump back to editing at this segment so it can be adjusted.
      setReviewMode(false);
      setRightTab('Silence');
      const tl = sourceToTimeline(reviewSegs[idx].start);
      if (tl !== null) seek(tl);
      setNotice(t('reviewFixSegment'));
    } else if (v === 'pass') {
      const next = reviewSegs[idx + 1];
      if (next && videoRef.current) { fadeJump(); videoRef.current.currentTime = next.start; }
    }
  }

  /* ---- v0.7 subtitle alignment ---- */
  async function runAlignAudit() {
    if (!ed.cues.length) { setNotice(t('alignNoCues')); return; }
    const audit = auditCues(ed.cues, total || undefined, lang);
    let offsetSec = 0, confidence = 0;
    if (fileRef.current && !ed.cuesTimeline) {
      try {
        const { samples, sampleRate } = await decodeAudio(fileRef.current);
        const est = estimateOffset(ed.cues, speechOnsets(samples, sampleRate));
        offsetSec = est.offsetSec; confidence = est.confidence;
      } catch { /* audit still shown */ }
    }
    setAlignAudit({ ...audit, offsetSec, confidence });
  }
  function fixAlign() {
    if (!ed.cues.length) { setNotice(t('alignNoCues')); return; }
    const fixed = fixCues(ed.cues, { totalSec: total || undefined });
    patch({ cues: fixed });
    setAlignAudit({ ...auditCues(fixed, total || undefined, lang), offsetSec: 0, confidence: 0 });
    setNotice(t('alignFixed', { n: fixed.length }));
  }
  function applyAlignOffset() {
    if (!alignAudit || Math.abs(alignAudit.offsetSec) < 0.05) return;
    patch({ cues: applyOffset(ed.cues, alignAudit.offsetSec) });
    setNotice(t('alignOffsetDone', { sec: alignAudit.offsetSec.toFixed(2) }));
    setAlignAudit({ ...alignAudit, offsetSec: 0 });
  }

  /* ---- v0.7 titles ---- */
  function genTitles() {
    const text = transcript?.text || ed.cues.map(c => c.text).join(' ');
    if (!text.trim()) { setNotice(t('titleGenNeed')); return; }
    setTitleCands(generateTitlesFromText(text, { max: 12 }));
  }
  function placeTitle(text: string, source: TitleItem['source'], titleType?: string) {
    const start = Math.min(playhead, Math.max(0, total - 3));
    const item: TitleItem = { id: uid(), text, styleId: titleStyleId,
      start, end: Math.min(total || start + 4, start + 4), yPct: 16, scale: 1, source, titleType };
    patch({ titles: [...ed.titles, item].sort((a, b) => a.start - b.start) });
    setNotice(t('titleAdded'));
  }
  const titleStyleOf = (id: string) => TITLE_STYLES.find(x => x.id === id) || TITLE_STYLES[0];
  const activeTitle = ed.titles.find(ti => playhead >= ti.start && playhead <= ti.end) || null;

  // keyframe interpolation
  const transform = useMemo(() => {
    const kfs = [...ed.keyframes].sort((a, b) => a.time - b.time);
    if (!kfs.length) return { scale: 1, x: 0, y: 0 };
    if (playhead <= kfs[0].time) return kfs[0];
    if (playhead >= kfs[kfs.length - 1].time) return kfs[kfs.length - 1];
    for (let i = 0; i < kfs.length - 1; i++) { const a = kfs[i], b = kfs[i + 1];
      if (playhead >= a.time && playhead <= b.time) { const p = (playhead - a.time) / Math.max(0.001, b.time - a.time);
        const e = p * p * (3 - 2 * p); // smoothstep easing
        return { scale: a.scale + (b.scale - a.scale) * e, x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e }; } }
    return { scale: 1, x: 0, y: 0 };
  }, [ed.keyframes, playhead]);
  function genDynZoomKeyframes(intensity: number, kept?: { start: number; end: number }[]) {
    if (!peaks.length || !source) return [];
    return generateDynamicZoom(peaks, source.duration, { intensity })
      .map(k => ({ ...k, time: kept ? rippleMapTime(k.time, kept) : (sourceToTimeline(k.time) ?? k.time) }));
  }
  function addKeyframe(scale: number, x = 0, y = 0) {
    const rest = ed.keyframes.filter(k => Math.abs(k.time - playhead) > 0.05);
    patch({ keyframes: [...rest, { id: uid(), time: playhead, scale, x, y }] });
  }
  // transition preview style near clip start
  const transitionStyle = useMemo((): React.CSSProperties => {
    const { idx } = timelineToSource(playhead); const c = ed.clips[idx]; if (!c || c.transition === 'None') return {};
    const local = playhead - clipStarts[idx]; if (local > c.transitionDur) return {};
    const p = Math.max(0, local / c.transitionDur);
    switch (c.transition) {
      case 'Fade': case 'Cinematic': return { opacity: p };
      case 'Flash': return { filter: `brightness(${1 + (1 - p) * 2.2})` };
      case 'Zoom': return { transform: `scale(${1 + (1 - p) * 0.35})` };
      case 'Blur': return { filter: `blur(${(1 - p) * 14}px)` };
      case 'Spin': return { transform: `rotate(${(1 - p) * 14}deg) scale(${0.85 + p * 0.15})` };
      case 'Push': case 'Slide': case 'Wipe': return { transform: `translateX(${(1 - p) * 60}%)` };
      case 'Glitch': return { transform: `translateX(${(1 - p) * (Math.random() * 18 - 9)}px)`, filter: `hue-rotate(${(1 - p) * 90}deg)` };
      default: return {};
    }
  }, [playhead, ed.clips, clipStarts]);

  async function exportWebM() {
    const v = videoRef.current; if (!v || !ed.clips.length) return;
    if (ed.cues.length) { // v0.7 pre-export alignment check
      const a = auditCues(ed.cues, total || undefined, lang);
      if (a.overlaps || a.crowded) setNotice(t('alignExportWarn',
        { ov: a.overlaps, cr: a.crowded, off: (alignAudit?.offsetSec ?? 0).toFixed(2) }));
    }
    cancelExportRef.current = false; setExporting(true); setExportPct(0); setExportUrl('');
    const size = ed.aspect === '9:16' ? [720, 1280] : ed.aspect === '1:1' ? [1080, 1080] : [1280, 720];
    const cv = document.createElement('canvas'); cv.width = size[0]; cv.height = size[1];
    const ctx = cv.getContext('2d')!;
    const stream = cv.captureStream(30);
    try { // route element audio (through voice-enhance chain when on) into the recording
      const graph = ensureAudioGraph(true, true);
      if (!graph) throw new Error('no-audio');
      const dest = graph.ctx.createMediaStreamDestination();
      if (ed.audioFx.enabled || ed.audioFx.volumeStabilize) graph.chain.output.connect(dest);
      else mediaSrcRef.current!.connect(dest);
      dest.stream.getAudioTracks().forEach(tr => stream.addTrack(tr));
      // BGM pad + placed SFX mixed in (ducked under voice like preview)
      (window as any).__phExportDest = dest;
    } catch { setNotice(t('audioCaptureUnavailable')); }
    const rec = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm', videoBitsPerSecond: 8_000_000 });
    const chunks: Blob[] = []; rec.ondataavailable = e => chunks.push(e.data);
    const done = new Promise<Blob>(res => { rec.onstop = () => res(new Blob(chunks, { type: 'video/webm' })); });
    seek(0); await new Promise(r => setTimeout(r, 250));
    rec.start(200); v.play(); setPlaying(true);
    const placementAudios: HTMLAudioElement[] = [];
    try {
      const graph = ensureAudioGraph(true, true);
      const dest = (window as any).__phExportDest as MediaStreamAudioDestinationNode | undefined;
      if (graph && dest) {
        for (const pl of ed.placements) {
          const snd = sounds.find(x => x.id === pl.soundId);
          if (!snd) continue;
          const a = new Audio(snd.url); a.crossOrigin = 'anonymous';
          a.loop = !!pl.loop; // v0.7 BGM loop-to-fill
          const srcNode = graph.ctx.createMediaElementSource(a);
          const g = graph.ctx.createGain();
          const duckAmt = (pl.duck || snd.category === 'Background Music') && ed.audioFx.enabled
            ? ed.audioFx.bgmDucking : 0;
          g.gain.value = bgmGainAt(pl, pl.start + Math.max(0.01, pl.fadeIn), total, duckAmt, true);
          // fade-out envelope near the end of the timeline
          if (pl.fadeOut > 0 && total > pl.fadeOut) {
            const t0 = graph.ctx.currentTime;
            g.gain.setValueAtTime(g.gain.value, t0 + Math.max(0, total - pl.fadeOut));
            g.gain.linearRampToValueAtTime(0.0001, t0 + total);
          }
          srcNode.connect(g); g.connect(dest);
          placementAudios.push(a);
          window.setTimeout(() => { a.play().catch(() => {}); }, Math.max(0, pl.start * 1000));
        }
      }
    } catch { /* voice-only export still proceeds */ }
    const brollImgs = new Map<string, HTMLImageElement>();
    for (const b of ed.broll) { const u = brollImageUrl(b); if (u) brollImgs.set(b.id, Object.assign(new Image(), { src: u })); }
    const pip = media.find(m => m.id === pipId && m.kind === 'image');
    const pipImg = pip ? Object.assign(new Image(), { src: pip.url }) : null;
    await new Promise<void>(resolve => {
      const draw = () => {
        if (cancelExportRef.current || playheadRef.current >= total - 0.05) { resolve(); return; }
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cv.width, cv.height);
        const tr = transformRef.current;
        const curEd = edRef.current;
        ctx.save();
        ctx.globalAlpha = fadeAlpha(curEd.filter, playheadRef.current, total);
        ctx.filter = [filterCss(curEd.filter), beautyCss(curEd.beauty)].filter(Boolean).join(' ') || 'none';
        if (curEd.background.mode !== 'none') {
          drawBackgroundFrame(ctx, cv, v);
        } else {
          const scale = Math.max(cv.width / v.videoWidth, cv.height / v.videoHeight) * tr.scale;
          const w = v.videoWidth * scale, h = v.videoHeight * scale;
          ctx.drawImage(v, (cv.width - w) / 2 + tr.x * 4, (cv.height - h) / 2 + tr.y * 4, w, h);
          if (beautyActive(curEd.beauty) && curEd.beauty.smoothing > 0) {
            // skin smoothing: blurred copy blended over the frame
            ctx.save();
            ctx.globalAlpha *= curEd.beauty.smoothing * 0.55;
            ctx.filter = `blur(${2 + curEd.beauty.smoothing * 5}px) brightness(${1 + curEd.beauty.brighten * 0.12})`;
            ctx.drawImage(v, (cv.width - w) / 2 + tr.x * 4, (cv.height - h) / 2 + tr.y * 4, w, h);
            ctx.restore();
          }
        }
        ctx.restore();
        if (curEd.filter.vignette > 0) {
          const grad = ctx.createRadialGradient(cv.width/2, cv.height/2, Math.min(cv.width, cv.height) * 0.35, cv.width/2, cv.height/2, Math.max(cv.width, cv.height) * 0.75);
          grad.addColorStop(0, 'rgba(0,0,0,0)');
          grad.addColorStop(1, `rgba(0,0,0,${(curEd.filter.vignette * 0.75).toFixed(2)})`);
          ctx.fillStyle = grad; ctx.fillRect(0, 0, cv.width, cv.height);
        }
        // stickers burned in
        for (const st of curEd.stickers) {
          if (!stickerActiveAt(st, playheadRef.current)) continue;
          const ent = stickerEntrance(st, playheadRef.current);
          const size = cv.width * 0.14 * st.scale * ent.scaleMul;
          const x = cv.width * st.x / 100, y = cv.height * (st.y + ent.dyPct) / 100;
          ctx.save();
          ctx.globalAlpha = ent.opacity;
          ctx.translate(x, y); ctx.rotate(st.rotation * Math.PI / 180);
          if (st.imageUrl) {
            const img = stickerImagesRef.current.get(st.id);
            if (img?.complete) ctx.drawImage(img, -size/2, -size/2, size, size);
          } else {
            ctx.font = `${size}px 'Segoe UI Emoji',sans-serif`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(st.glyph, 0, 0);
          }
          ctx.restore();
        }
        if (pipImg && pipImg.complete) ctx.drawImage(pipImg, cv.width * 0.64, cv.height * 0.68, cv.width * 0.32, cv.width * 0.32 * 0.75);
        // B-roll inserts (split 上情景下人物 / full 全屏 / card 圆角卡片)
        const bt = playheadRef.current;
        const bb = curEd.broll.find(x => bt >= x.start && bt <= x.end);
        const bimg = bb ? brollImgs.get(bb.id) : undefined;
        if (bb && bimg?.complete && bimg.naturalWidth) {
          const drawCoverRect = (x: number, y: number, w: number, h: number) => {
            const sc = Math.max(w / bimg.naturalWidth, h / bimg.naturalHeight);
            const dw = bimg.naturalWidth * sc, dh = bimg.naturalHeight * sc;
            ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
            ctx.drawImage(bimg, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); ctx.restore();
          };
          if (bb.layout === 'full') drawCoverRect(0, 0, cv.width, cv.height);
          else if (bb.layout === 'card') {
            ctx.fillStyle = curEd.cardColor;
            ctx.fillRect(cv.width * 0.04, cv.height * 0.03, cv.width * 0.92, cv.height * 0.56);
            drawCoverRect(cv.width * 0.07, cv.height * 0.05, cv.width * 0.86, cv.height * 0.52);
          } else {
            drawCoverRect(0, 0, cv.width, cv.height * 0.4);
            ctx.fillStyle = 'rgba(255,255,255,.9)';
            ctx.fillRect(0, cv.height * 0.4 - 3, cv.width, 3);
          }
        }
        const cue = cueRef.current;
        if (cue) {
          const preset = cue.style === 'emphasis' ? SUBTITLE_PRESETS.emphasis
            : (cue.style === 'viral' || curEd.subStyle === 'viral') ? SUBTITLE_PRESETS.viral : null;
          const size = preset ? Math.round(cv.width * preset.sizePx / 360)
            : Math.round(cv.width * ed.subSize / 700);
          ctx.font = `${preset ? preset.fontWeight : 800} ${size}px ${preset ? preset.fontFamily : "'Segoe UI',sans-serif"}`;
          ctx.textAlign = 'center';
          ctx.lineWidth = preset ? preset.strokeWidth * 2.4 : 6;
          ctx.strokeStyle = preset ? preset.stroke : '#000';
          const y = cv.height * (1 - (preset ? preset.bottomPct : ed.subBottom) / 100);
          cue.text.split('\n').forEach((line, i) => { ctx.strokeText(line, cv.width / 2, y + i * size * 1.25);
            ctx.fillStyle = preset ? preset.color : ed.subColor;
            ctx.fillText(line, cv.width / 2, y + i * size * 1.25); });
        }
        const ttl = curEd.titles.find(x => playheadRef.current >= x.start && playheadRef.current <= x.end);
        if (ttl) drawTitle(ctx, ttl.text, titleStyleOf(ttl.styleId),
          { x: cv.width * 0.04, y: cv.height * ttl.yPct / 100 - cv.height * 0.09 * ttl.scale,
            w: cv.width * 0.92, h: cv.height * 0.18 * ttl.scale }, ttl.scale);
        setExportPct(Math.min(100, Math.round(playheadRef.current / Math.max(0.1, total) * 100)));
        requestAnimationFrame(draw);
      }; draw();
    });
    v.pause(); setPlaying(false);
    placementAudios.forEach(a => { try { a.pause(); } catch { /* noop */ } });
    rec.stop();
    const blob = await done; setExporting(false);
    if (!cancelExportRef.current) { setExportUrl(URL.createObjectURL(blob)); setExportPct(100); }
  }
  const playheadRef = useRef(0); playheadRef.current = playhead;
  const transformRef = useRef(transform); transformRef.current = transform;
  const cueRef = useRef(activeCue); cueRef.current = activeCue;
  /** Desktop MP4 export via bundled FFmpeg (main-process job). Includes
   *  applied 气口 cuts, applied denoise chain, burned subtitles/titles and
   *  BGM/SFX mixing; canvas-only effects stay WebM (stated in the UI). */
  async function exportMp4() {
    const desktop = desktopBridge();
    if (!desktop?.ffmpegExportJob) { setNotice(t('exportDesktopOnly')); return; }
    if (!fileRef.current || !source || !ed.clips.length) { setNotice(t('importVideoFirst')); return; }
    const sourcePath = desktop.getPathForFile?.(fileRef.current) || '';
    if (!sourcePath) { setNotice(t('exportNeedSourcePath')); return; }
    const picked = desktop.pickSavePath ? await desktop.pickSavePath(`${projectName || 'output'}.mp4`) : null;
    if (!picked) return; // user cancelled
    setMp4Busy(true); setMp4Pct(0); setMp4Path(''); setMp4Eta(null); mp4StartRef.current = Date.now();
    try {
      const timelineCues = ed.cuesTimeline ? ed.cues : cuesSourceToTimeline(ed.cues, ed.clips);
      const tempFiles: { token: string; ext: string; content?: string; contentBase64?: string }[] = [];
      let assToken: string | null = null;
      if (timelineCues.length || ed.titles.length) {
        assToken = '__PH_TMP_ASS__';
        tempFiles.push({
          token: assToken, ext: '.ass',
          content: buildAssSubtitles(timelineCues, ed.titles, {
            width: EXPORT_SIZES[ed.aspect][exportRes][0],
            height: EXPORT_SIZES[ed.aspect][exportRes][1],
            subColor: ed.subColor, subBottomPct: ed.subBottom, subStyle: ed.subStyle,
          }),
        });
      }
      const extraInputs: { path: string; loop: boolean }[] = [];
      const placements: { inputIndex: number; start: number; volume: number; fadeIn: number; fadeOut: number; loop: boolean; duration: number }[] = [];
      const skipped: string[] = [];
      for (const pl of ed.placements) {
        const snd = sounds.find(x => x.id === pl.soundId);
        if (!snd) { skipped.push(pl.name); continue; }
        try {
          const buf = await (await fetch(snd.url)).arrayBuffer();
          if (buf.byteLength > 38 * 1024 * 1024) { skipped.push(pl.name); continue; }
          const ext = /\.(mp3|wav|m4a|aac|ogg)$/i.exec(snd.name)?.[0]?.toLowerCase()
            || (snd.format === 'mp3' ? '.mp3' : snd.format === 'wav' ? '.wav' : snd.format === 'ogg' ? '.ogg' : '.wav');
          const token = `__PH_TMP_SND${extraInputs.length}__`;
          tempFiles.push({ token, ext, contentBase64: bytesToBase64(new Uint8Array(buf)) });
          placements.push({
            inputIndex: 1 + extraInputs.length, start: pl.start, volume: pl.volume,
            fadeIn: pl.fadeIn, fadeOut: pl.fadeOut,
            loop: !!pl.loop || snd.category === 'bgm', duration: snd.duration,
          });
          extraInputs.push({ path: token, loop: !!pl.loop || snd.category === 'bgm' });
        } catch { skipped.push(pl.name); }
      }
      const enc: VideoEncoder = encoderInfo?.preferred || 'libx264';
      const buildArgs = (encoder: VideoEncoder) => buildMp4ExportCommand({
        input: sourcePath, clips: ed.clips, aspect: ed.aspect, resolution: exportRes,
        assToken, audioFx: ed.audioFx, extraInputs, placements,
        totalSec: total, output: picked, encoder,
        sourceW: source.w, sourceH: source.h, sourceDuration: source.duration,
      });
      let r = await desktop.ffmpegExportJob({
        args: buildArgs(enc), durationSec: total, tempFiles, jobId: 'single-mp4',
      });
      let usedEnc: VideoEncoder = enc;
      let fellBack = false;
      if (!r.ok && enc !== 'libx264') {
        // Hardware encoder probed OK but failed on this file/driver:
        // retry once on the fast CPU encoder and say so.
        fellBack = true; usedEnc = 'libx264'; setMp4Pct(0); mp4StartRef.current = Date.now();
        r = await desktop.ffmpegExportJob({
          args: buildArgs('libx264'), durationSec: total, tempFiles, jobId: 'single-mp4',
        });
      }
      if (r.ok) {
        setMp4Path(r.output || picked); setMp4Pct(100); setMp4Eta(0);
        setNotice(t('exportMp4Done', { path: r.output || picked })
          + ` ${t('exportEncoderUsed', { enc: ENCODER_LABEL[usedEnc] })}`
          + (fellBack ? ` ${t('exportHwFallback')}` : '')
          + (skipped.length ? ` ${t('exportSkippedSounds', { names: skipped.join(', ') })}` : ''));
      } else {
        setNotice(t('exportMp4Failed', { msg: r.error ? localizeError(t, lang, r.error) : '' }));
      }
    } catch (err) {
      setNotice(t('exportMp4Failed', { msg: localizeError(t, lang, String((err as Error)?.message || err)) }));
    }
    setMp4Busy(false);
  }

  /* ================= 气口 / background / effects / audio ================= */
  const patchQuiet = (p: Partial<Editable>) => setEd(prev => ({ ...prev, ...p }));
  const [qikouOpen, setQikouOpen] = useState(true);
  const [qikouAnalysis, setQikouAnalysis] = useState<QikouAnalysis | null>(null);
  // v0.7.3: one shared draft for Quick presets + 气口 panel. Adjusting only
  // updates the draft + live preview (counts/time saved/timeline marks);
  // nothing is cut until 应用气口剪辑. ed.qikou = last applied settings.
  const [qikouDraft, setQikouDraft] = useState<QikouSettings>(() => ed.qikou);
  const [qikouApplied, setQikouApplied] = useState(false);
  const qikouDirty = isDirty(qikouDraft, ed.qikou);
  function setQikou(p: Partial<QikouSettings>) {
    setQikouDraft(prev => coerceQikou({ ...prev, ...p }));
    setQikouApplied(false);
  }
  const qikouDraftRef = useRef(qikouDraft); qikouDraftRef.current = qikouDraft;
  const qikouDecodeCache = useRef<{ file: File; samples: Float32Array; sampleRate: number } | null>(null);
  const [qikouPreviewError, setQikouPreviewError] = useState(false);
  async function computeQikouAnalysis(settings: QikouSettings): Promise<QikouAnalysis | null> {
    if (!fileRef.current) return null;
    // v0.7.4: cache decoded audio so dragging sliders re-analyzes instantly
    // instead of re-decoding the whole file (which made live preview lag/fail silently).
    if (!qikouDecodeCache.current || qikouDecodeCache.current.file !== fileRef.current) {
      const d = await decodeAudio(fileRef.current);
      qikouDecodeCache.current = { file: fileRef.current, samples: d.samples, sampleRate: d.sampleRate };
    }
    const { samples, sampleRate } = qikouDecodeCache.current;
    const cuesForGaps = edRef.current.cuesTimeline ? [] : edRef.current.cues;
    return analyzeQikou(samples, sampleRate, settings, cuesForGaps, transcript?.words?.length ? transcript.words : undefined);
  }
  // Live preview: recompute (debounced) whenever the draft changes.
  useEffect(() => {
    if (!source || !fileRef.current) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      computeQikouAnalysis(qikouDraftRef.current).then(r => {
        if (!cancelled && r) {
          setQikouAnalysis(r);
          setSilResult({ silence: r.silence, kept: r.kept });
          setQikouPreviewError(false);
        }
      }).catch(() => { if (!cancelled) setQikouPreviewError(true); });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qikouDraft, source]);
  async function analyzeQikouRun() {
    if (!fileRef.current) { setNotice(t('importVideoFirst')); return; }
    setBusy(t('qikouAnalyzing'));
    try {
      const r = await computeQikouAnalysis(qikouDraft);
      if (r) {
        setQikouAnalysis(r);
        setSilResult({ silence: r.silence, kept: r.kept });
        setNotice(r.silence.length
          ? t('qikouSummary', { n: r.silence.length, sec: r.savedSec.toFixed(1), dur: fmt(r.keptSec), orig: fmt(r.durationSec) })
          : t('qikouNoGaps'));
      }
    } catch { setNotice(t('analysisFailed')); }
    setBusy('');
  }
  async function applyQikou() {
    if (!fileRef.current) { setNotice(t('importVideoFirst')); return; }
    const r = await computeQikouAnalysis(qikouDraft).catch(() => null) || qikouAnalysis;
    if (!r || !r.silence.length) { setNotice(t('qikouNoGaps')); return; }
    // ONE commit = one undo step for the whole ripple cut
    commit({ ...ed, qikou: qikouDraft, ...rippleAll(r.kept, rippleClips(ed.clips, r.kept)) });
    try { localStorage.setItem('ph-qikou-defaults', JSON.stringify(qikouDraft)); } catch { /* quota */ }
    setQikouAnalysis(null);
    setQikouApplied(true);
    seek(0);
    setNotice(t('cutsAppliedSummary', { n: r.silence.length, sec: r.savedSec.toFixed(1), dur: fmt(r.keptSec) }));
  }
  qikouSilenceRef.current = qikouAnalysis?.silence || [];
  const qikouPrev = qikouPreview(qikouAnalysis);
  const qikouPreviewBox = (
    <div className="draft-box">
      {qikouPrev && qikouPrev.hasCuts
        ? <p className="muted" style={{ margin: 0 }}>{t('qikouPreview', { n: qikouPrev.cutCount, sec: qikouPrev.savedSec.toFixed(1), dur: fmt(qikouPrev.keptSec), orig: fmt(qikouPrev.durationSec) })}</p>
        : source ? <p className="muted" style={{ margin: 0 }}>{t('qikouPreviewNone')}</p> : null}
      {qikouPrev?.overcut && <p className="muted" style={{ margin: '4px 0 0' }}>{t('qikouOvercut')}</p>}
      {qikouPreviewError && source && <p className="draft-dirty">{t('analysisFailed')}</p>}
      {qikouDirty
        ? <p className="draft-dirty">{t('draftDirty')}</p>
        : qikouApplied ? <p className="draft-applied">{t('draftApplied')}</p> : null}
    </div>
  );

  /* ---- v0.7.3 AI quick-edit draft/apply (气口 draft shared above) ---- */
  interface QuickDraft { subColor: string; subSize: number; dynZoomEnabled: boolean; dynZoomIntensity: number; cutFx: boolean; }
  const [quickDraft, setQuickDraft] = useState<QuickDraft>(() => ({
    subColor: ed.subColor, subSize: ed.subSize,
    dynZoomEnabled: true, dynZoomIntensity: 1, cutFx: true,
  }));
  const [quickApplied, setQuickApplied] = useState<QuickDraft | null>(null);
  const quickDirty = isDirty(quickDraft, quickApplied) || qikouDirty;
  async function applyQuick() {
    let next: Editable = { ...ed, subColor: quickDraft.subColor, subSize: quickDraft.subSize, qikou: qikouDraft };
    let kept: { start: number; end: number }[] | undefined;
    if (fileRef.current) {
      const r = await computeQikouAnalysis(qikouDraft).catch(() => null);
      if (r && r.silence.length) {
        kept = r.kept;
        next = { ...next, ...rippleAll(r.kept, rippleClips(ed.clips, r.kept)) };
        setQikouAnalysis(null);
        setQikouApplied(true);
        try { localStorage.setItem('ph-qikou-defaults', JSON.stringify(qikouDraft)); } catch { /* quota */ }
      }
    }
    if (quickDraft.dynZoomEnabled) {
      const gen = genDynZoomKeyframes(quickDraft.dynZoomIntensity, kept);
      if (gen.length) next = { ...next, keyframes: [...next.keyframes.filter(k => k.source !== 'dynzoom'), ...gen] };
    } else {
      next = { ...next, keyframes: next.keyframes.filter(k => k.source !== 'dynzoom') };
    }
    setDynZoom({ enabled: quickDraft.dynZoomEnabled, intensity: quickDraft.dynZoomIntensity });
    if (quickDraft.cutFx && next.clips.length >= 2) next = applyCutFx(next);
    commit(next);
    setQuickApplied({ ...quickDraft });
    seek(0);
    setNotice(t('quickApplied'));
  }

  /* ---- B-roll / 内置素材 / AI 生图 ---- */
  const builtinSoundCache = useRef<Map<string, SoundItem>>(new Map());
  function builtinBgmSound(trackId: string): SoundItem {
    const cached = builtinSoundCache.current.get(trackId);
    if (cached) return cached;
    const track = BGM_TRACKS.find(x => x.id === trackId) || BGM_TRACKS[0];
    const secs = 32;
    const blob = new Blob([encodeWavMono(renderBgmSamples(track, secs)) as BlobPart], { type: 'audio/wav' });
    const item: SoundItem = { id: `builtin-${track.id}`, name: `${lang === 'zh-CN' ? track.labelZh : lang === 'fil' ? track.labelFil : track.labelEn} (built-in)`,
      url: URL.createObjectURL(blob), duration: secs, format: 'WAV', category: 'Background Music',
      keywords: `${track.mood} built-in generated royalty-free`, favorite: false };
    builtinSoundCache.current.set(trackId, item);
    setSounds(prev => prev.some(x => x.id === item.id) ? prev : [...prev, item]);
    return item;
  }
  function builtinSfxSound(sfxId: string): SoundItem {
    const cached = builtinSoundCache.current.get(sfxId);
    if (cached) return cached;
    const def = SFX_DEFS.find(x => x.id === sfxId) || SFX_DEFS[0];
    const samples = renderSfxSamples(sfxId);
    const blob = new Blob([encodeWavMono(samples) as BlobPart], { type: 'audio/wav' });
    const item: SoundItem = { id: `builtin-${sfxId}`, name: `${lang === 'zh-CN' ? def.labelZh : lang === 'fil' ? def.labelFil : def.labelEn} (built-in)`,
      url: URL.createObjectURL(blob), duration: samples.length / 22050, format: 'WAV',
      category: 'Transition', keywords: 'built-in generated royalty-free', favorite: false };
    builtinSoundCache.current.set(sfxId, item);
    setSounds(prev => prev.some(x => x.id === item.id) ? prev : [...prev, item]);
    return item;
  }
  function insertScene(assetId: string, layout: BrollItem['layout']) {
    const asset = sceneById(assetId); if (!asset) return;
    const item: BrollItem = { id: uid(), start: playhead, end: Math.min(total || playhead + 4, playhead + 4),
      layout, assetId, theme: asset.theme, label: asset.labelEn, imageUrl: '', prompt: '',
      lineText: '', source: 'builtin' };
    patch({ broll: [...ed.broll, item].sort((a, b) => a.start - b.start) });
  }
  function makeBrollPlan() {
    if (!ed.cues.length) { setNotice(t('brollNoCues')); return; }
    const cuesTl = ed.cuesTimeline ? ed.cues
      : ed.cues.map(c => ({ ...c, start: sourceToTimeline(c.start) ?? -1, end: sourceToTimeline(c.end) ?? -1 }))
          .filter(c => c.start >= 0);
    const plan = planBroll(cuesTl, total);
    setBrollPlan(plan);
    setNotice(t('brollPlanReady', { n: plan.length }));
  }
  function applyBrollPlan(items: BrollItem[] = brollPlan) {
    if (!items.length) return;
    patch({ broll: [...ed.broll, ...items].sort((a, b) => a.start - b.start) });
    setBrollPlan([]);
    setNotice(t('brollApplied', { n: items.length }));
  }
  async function generateAiForBroll(item: BrollItem, inPlan: boolean) {
    if (!imgGen.enabled || !imageKeyReady) { setNotice(t('imgGenPending')); return; }
    setImgGenBusy(item.id); setNotice(t('imgGenGenerating'));
    try {
      const url = await generateImage(imgGen, item.prompt, fetch,
        desktop?.imageGen ? (req) => desktop.imageGen!({ jobId: uid(), ...req }) : undefined);
      const done = { ...item, imageUrl: url, source: 'ai' as const };
      setMedia(prev => [...prev, { id: uid(), name: `AI ${item.label}`, url, kind: 'image',
        category: 'Cinematic', keywords: item.theme }]);
      if (inPlan) setBrollPlan(prev => prev.map(x => x.id === item.id ? done : x));
      else patch({ broll: edRef.current.broll.map(x => x.id === item.id ? done : x) });
      setNotice(t('imgGenDone'));
    } catch (e: any) {
      setNotice(t('imgGenFailed', { msg: localizeError(t, lang, String(e?.message || e)).slice(0, 180) }));
    }
    setImgGenBusy('');
  }
  function applyCutFx(base: Editable = ed): Editable {
    const transitions = suggestCutTransitions(base.clips.length);
    const whoosh = builtinSfxSound('sfx-whoosh');
    let acc = 0; const placements = [...base.placements];
    base.clips.forEach((c, i) => {
      if (i > 0) placements.push({ id: uid(), soundId: whoosh.id, name: whoosh.name,
        start: Math.max(0, acc - 0.25), volume: 0.5, fadeIn: 0.05, fadeOut: 0.1 });
      acc += c.out - c.in;
    });
    return { ...base, placements,
      clips: base.clips.map((c, i) => ({ ...c, transition: transitions[i], transitionDur: 0.35 })) };
  }
  const activeBroll = ed.broll.find(b => playhead >= b.start && playhead <= b.end) || null;
  const brollImageUrl = (b: BrollItem) => b.imageUrl
    || (sceneById(b.assetId) ? sceneSvgDataUrl(sceneById(b.assetId)!) : '');

  /* ---- background removal ---- */
  const [bgStatus, setBgStatus] = useState('');
  const [reframeStatus, setReframeStatus] = useState('');
  const [reframeBusy, setReframeBusy] = useState(false);
  const segmenterRef = useRef<any>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement>(null);
  const fgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgImageRef = useRef<HTMLImageElement | null>(null);
  const edRef = useRef(ed); edRef.current = ed;

  async function enableAiBackground() {
    if (segmenterRef.current) { patchQuiet({ background: { ...ed.background, mode: 'ai' } }); setBgStatus(t('bgAiReady')); return; }
    setBgStatus(t('bgAiLoading'));
    try {
      segmenterRef.current = await createSegmenter();
      patchQuiet({ background: { ...edRef.current.background, mode: 'ai' } });
      setBgStatus(t('bgAiReady'));
    } catch (e: any) {
      // honest fallback to chroma key
      patchQuiet({ background: { ...edRef.current.background, mode: 'chroma' } });
      setBgStatus(t('bgAiFailed', { msg: localizeError(t, lang, String(e?.message || e)).slice(0, 160) }));
    }
  }
  function drawCover(ctx: CanvasRenderingContext2D, src: CanvasImageSource,
    sw: number, sh: number, cw: number, ch: number, zoom = 1) {
    const scale = Math.max(cw / sw, ch / sh) * zoom;
    const w = sw * scale, h = sh * scale;
    ctx.drawImage(src, (cw - w) / 2, (ch - h) / 2, w, h);
  }
  /** Composite one background-removed frame onto ctx (preview + export). */
  function drawBackgroundFrame(ctx: CanvasRenderingContext2D, cv: HTMLCanvasElement, v: HTMLVideoElement) {
    const bg = edRef.current.background;
    // replacement layer
    if (bg.replacement === 'transparent') {
      const s = 24;
      for (let y = 0; y < cv.height / s; y++) for (let x = 0; x < cv.width / s; x++) {
        ctx.fillStyle = (x + y) % 2 ? '#888' : '#ccc';
        ctx.fillRect(x * s, y * s, s, s);
      }
    } else if (bg.replacement === 'color') {
      ctx.fillStyle = bg.bgColor; ctx.fillRect(0, 0, cv.width, cv.height);
    } else if (bg.replacement === 'blur') {
      ctx.save(); ctx.filter = 'blur(18px) brightness(0.9)';
      drawCover(ctx, v, v.videoWidth, v.videoHeight, cv.width, cv.height, 1.15);
      ctx.restore();
    } else if (bg.replacement === 'image' && bgImageRef.current?.complete) {
      const img = bgImageRef.current;
      drawCover(ctx, img, img.naturalWidth, img.naturalHeight, cv.width, cv.height);
    } else {
      ctx.fillStyle = bg.bgColor; ctx.fillRect(0, 0, cv.width, cv.height);
    }
    // foreground with alpha
    if (!fgCanvasRef.current) fgCanvasRef.current = document.createElement('canvas');
    const fg = fgCanvasRef.current;
    const scaleDown = Math.min(1, 720 / cv.width); // pixel work at ≤720 wide
    fg.width = Math.max(2, Math.round(cv.width * scaleDown));
    fg.height = Math.max(2, Math.round(cv.height * scaleDown));
    const fctx = fg.getContext('2d', { willReadFrequently: true })!;
    fctx.clearRect(0, 0, fg.width, fg.height);
    drawCover(fctx, v, v.videoWidth, v.videoHeight, fg.width, fg.height, transformRef.current.scale);
    const img = fctx.getImageData(0, 0, fg.width, fg.height);
    if (bg.mode === 'ai' && segmenterRef.current) {
      try {
        const result = segmenterRef.current.segmentForVideo(v, performance.now());
        const mask = result?.confidenceMasks?.[0];
        if (mask) {
          applyMaskAlpha(img.data, mask.getAsFloat32Array(), mask.width, mask.height, fg.width, fg.height, bg);
          mask.close?.();
        }
        result?.close?.();
      } catch { /* keep frame; status already shown */ }
    } else {
      { const ce = chromaEdgeParams(bg); applyChromaKey(img.data, bg.keyColor, ce.tolerance, ce.feather, bg.spill); }
    }
    fctx.putImageData(img, 0, 0);
    ctx.drawImage(fg, 0, 0, cv.width, cv.height);
  }
  // preview loop for background removal
  useEffect(() => {
    if (ed.background.mode === 'none' || !source || view !== 'editor') return;
    let raf = 0;
    const loop = () => {
      const cv = bgCanvasRef.current, v = videoRef.current;
      if (cv && v && v.videoWidth) {
        const [w, h] = edRef.current.aspect === '9:16' ? [405, 720] : edRef.current.aspect === '1:1' ? [640, 640] : [720, 405];
        if (cv.width !== w) { cv.width = w; cv.height = h; }
        const ctx = cv.getContext('2d');
        if (ctx) drawBackgroundFrame(ctx, cv, v);
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ed.background.mode, source, view]);

  async function runAutoReframe() {
    const v = videoRef.current;
    if (!v || !source) { setReframeStatus(t('importVideoFirst')); return; }
    setReframeBusy(true);
    setReframeStatus(t('bgAiLoading'));
    try {
      const detector = await createFaceDetector();
      const wasPlaying = playing; v.pause(); setPlaying(false);
      const steps = Math.min(60, Math.max(8, Math.floor(source.duration / 0.75)));
      const samples: CenterSample[] = [];
      let faces = 0;
      for (let i = 0; i <= steps; i++) {
        const time = source.duration * i / steps;
        v.currentTime = Math.min(source.duration - 0.05, time);
        await new Promise(r => { const h = () => { v.removeEventListener('seeked', h); r(null); }; v.addEventListener('seeked', h); setTimeout(h, 600); });
        const res = detector.detect(v);
        const det = res?.detections?.[0];
        if (det?.boundingBox) {
          faces++;
          const bb = det.boundingBox;
          samples.push({
            time: sourceToTimeline(time) ?? time,
            cx: (bb.originX + bb.width / 2) / Math.max(1, v.videoWidth),
            cy: (bb.originY + bb.height / 2) / Math.max(1, v.videoHeight),
          });
        }
        setReframeStatus(t('reframeRunning', { pct: Math.round(i / steps * 100) }));
      }
      detector.close?.();
      if (!samples.length) { setReframeStatus(t('reframeNoFace')); }
      else {
        const targetAspect = ed.aspect === '9:16' ? 9 / 16 : ed.aspect === '1:1' ? 1 : 16 / 9;
        const kfs = reframeKeyframes(smoothCenters(samples, 0.35), source.w, source.h, targetAspect, ed.background.reframeStrength)
          .map(k => ({ id: uid(), ...k, source: 'reframe' }));
        patch({ keyframes: [...ed.keyframes.filter(k => k.source !== 'reframe'), ...kfs],
          background: { ...ed.background, reframeEnabled: true } });
        setReframeStatus(t('reframeDone', { n: kfs.length, faces }));
      }
      seek(0); if (wasPlaying) { /* stay paused; user presses play */ }
    } catch (e: any) {
      setReframeStatus(t('reframeFailed', { msg: localizeError(t, lang, String(e?.message || e)).slice(0, 160) }));
    }
    setReframeBusy(false);
  }
  function disableReframe() {
    patch({ keyframes: ed.keyframes.filter(k => k.source !== 'reframe'),
      background: { ...ed.background, reframeEnabled: false } });
    setReframeStatus('');
  }

  /* ---- audio enhance / denoise chain (draft + A/B preview + apply) ---- */
  const audioChainRef = useRef<AudioChain | null>(null);
  const stickerImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const [normGainDb, setNormGainDb] = useState(0);
  const [audioDraft, setAudioDraft] = useState<AudioFxSettings>(() => ed.audioFx);
  const [abMode, setAbMode] = useState<'original' | 'processed'>('processed');
  const [denoiseStats, setDenoiseStats] = useState<{ before: NoiseStats; after: NoiseStats; measured: boolean } | null>(null);
  const [denoiseRendering, setDenoiseRendering] = useState(false);
  const abModeRef = useRef(abMode); abModeRef.current = abMode;
  const denoiseStatsRef = useRef(denoiseStats); denoiseStatsRef.current = denoiseStats;
  const audioDraftRef = useRef(audioDraft); audioDraftRef.current = audioDraft;
  const audioDirty = isDirty(audioDraft, ed.audioFx);
  /** Effective preview settings: draft through the chain, or dry original. */
  function previewFx(): AudioFxSettings {
    if (abModeRef.current !== 'processed')
      // A/B 原声: bypass + loudness-align gain (see ensureAudioGraph).
      return { ...audioDraftRef.current, enabled: false, volumeStabilize: false };
    // Audition the draft while editing it; otherwise preview exactly
    // what export does with the applied settings (denoise and/or
    // 音量稳定), not a forced denoise draft (v0.7.7).
    const applied = edRef.current.audioFx;
    return isDirty(audioDraftRef.current, applied) || applied.enabled
      ? { ...audioDraftRef.current, enabled: true }
      : applied;
  }
  function ensureAudioGraph(force = false, useApplied = false): { ctx: AudioContext; chain: AudioChain } | null {
    const v = videoRef.current;
    if (!v) return null;
    const fx = useApplied ? edRef.current.audioFx : previewFx();
    // Default preview is direct/native audio: never hijack the element into
    // WebAudio unless processing is on (or export forces capture). A
    // suspended context otherwise silences preview (v0.6.0 report).
    if (!force && !fx.enabled && !fx.volumeStabilize && !mediaSrcRef.current) return null;
    if (!audioCtxRef.current) audioCtxRef.current = new AudioContext();
    const actx = audioCtxRef.current;
    if (!mediaSrcRef.current) mediaSrcRef.current = actx.createMediaElementSource(v);
    if (!audioChainRef.current) {
      audioChainRef.current = buildAudioChain(actx, fx);
      audioChainRef.current.output.connect(actx.destination);
    }
    try { mediaSrcRef.current.disconnect(); } catch { /* noop */ }
    mediaSrcRef.current.connect(audioChainRef.current.input);
    const st = denoiseStatsRef.current;
    const alignDb = !fx.enabled && !fx.volumeStabilize && st?.measured
      ? abAlignGainDb(st.before.meanDb, st.after.meanDb) : 0;
    audioChainRef.current.setSettings(fx, normGainDb, alignDb);
    if (actx.state === 'suspended') actx.resume().catch(() => {});
    return { ctx: actx, chain: audioChainRef.current };
  }
  function setAudioFx(p: Partial<AudioFxSettings>) {
    // Draft only — preview updates live, export uses applied settings.
    const next = { ...audioDraftRef.current, ...p };
    audioDraftRef.current = next;
    setAudioDraft(next);
    if (denoisePreviewRef.current) {
      denoisePreviewRef.current = null;
      denoiseAudioRef.current?.pause();
      setDenoiseStats(null);
      const v = videoRef.current; if (v) { v.muted = false; v.volume = volume; }
    }
    if (source) ensureAudioGraph();
  }
  function setAb(mode: 'original' | 'processed') {
    abModeRef.current = mode;
    setAbMode(mode);
    const dp = denoisePreviewRef.current;
    if (dp) dp.active = mode === 'processed';
    const v = videoRef.current;
    if (mode === 'original') {
      denoiseAudioRef.current?.pause();
      if (v) { v.muted = false; v.volume = volume; }
    } else if (dp && v && !v.paused) {
      v.muted = true;
      const a = denoiseAudioRef.current;
      if (a) {
        const off = v.currentTime - dp.start;
        if (off >= 0 && off < dp.end - dp.start) { a.currentTime = off; a.play().catch(() => {}); }
      }
    }
    if (source) ensureAudioGraph(true);
    // Desktop: first switch to 处理后 auto-renders the export-identical
    // preview segment so A/B is a real difference, not a weak approx.
    if (mode === 'processed' && source && desktopBridge()?.denoisePreview && !dp) {
      void renderDenoisePreview();
    }
  }
  /** Render current segment with the export FFmpeg chain + measure A/B. */
  async function renderDenoisePreview() {
    const bridge = desktopBridge();
    if (!bridge?.denoisePreview || !fileRef.current || !source) return;
    const filePath = bridge.getPathForFile?.(fileRef.current) || '';
    if (!filePath) { setNotice(t('exportNeedSourcePath')); return; }
    const start = Math.max(0, Math.min(sourceTime - 1, Math.max(0, source.duration - 15)));
    const dur = Math.min(15, source.duration - start);
    const fx = { ...audioDraftRef.current, enabled: true,
      humNotch: (audioDraftRef.current.humNotch === 50 || audioDraftRef.current.humNotch === 60
        ? audioDraftRef.current.humNotch : 60) as 50 | 60 };
    setDenoiseRendering(true);
    setNotice(t('denoiseRendering'));
    try {
      const r = await bridge.denoisePreview({
        filePath, startSec: start, durationSec: dur,
        chain: buildDenoiseFilterChain(fx),
      });
      if (!r.ok || !r.url) throw new Error(r.error || 'render failed');
      denoisePreviewRef.current = {
        url: r.url, start: r.startSec ?? start,
        end: (r.startSec ?? start) + (r.durationSec ?? dur),
        active: abModeRef.current === 'processed',
      };
      if (!denoiseAudioRef.current) denoiseAudioRef.current = new Audio();
      denoiseAudioRef.current.src = r.url;
      denoiseAudioRef.current.volume = volume;
      denoiseAudioRef.current.playbackRate = playbackRate;
      // Measured before/after numbers on the same segment.
      const { samples, sampleRate } = await decodeAudio(fileRef.current);
      const a0 = Math.floor(start * sampleRate), a1 = Math.floor((start + dur) * sampleRate);
      const before = measureNoiseStats(samples.slice(a0, a1), sampleRate);
      let after: NoiseStats | null = null;
      try {
        const buf = await (await fetch(r.url)).arrayBuffer();
        const ctx = new AudioContext();
        const decoded = await ctx.decodeAudioData(buf);
        after = measureNoiseStats(new Float32Array(decoded.getChannelData(0)), decoded.sampleRate);
        ctx.close().catch(() => {});
      } catch { /* stats stay estimated */ }
      if (after) setDenoiseStats({ before, after, measured: true });
      setNotice(t('denoisePreviewReady', { from: fmt(start), to: fmt(start + dur) }));
      const v = videoRef.current;
      if (v && abModeRef.current === 'processed' && !v.paused) setAb('processed');
    } catch (e: any) {
      setNotice(t('denoisePreviewFailed', { msg: localizeError(t, lang, String(e?.message || e)).slice(0, 240) }));
    }
    setDenoiseRendering(false);
  }
  /** Estimated after-stats for browser / pre-render display. */
  function estimatedDenoiseStats(): { before: NoiseStats; after: NoiseStats; measured: boolean } | null {
    if (denoiseStats) return denoiseStats;
    const data = samplesRef.current;
    if (!data) return null;
    const before = measureNoiseStats(data.samples, data.sampleRate);
    const dp = denoiseParams(audioDraft);
    const gateDb = 20 * Math.log10(Math.max(0.001, dp.gateRange));
    const after: NoiseStats = {
      noiseDb: Math.max(-90, before.noiseDb + gateDb * 0.8 - dp.afftdnNr * 0.35),
      loudDb: before.loudDb,
      meanDb: audioDraft.volumeStabilize ? audioDraft.targetLoudnessDb - 3 : before.meanDb,
      spreadDb: audioDraft.volumeStabilize ? before.spreadDb * 0.55 : before.spreadDb,
    };
    return { before, after, measured: false };
  }
  function applyDenoise() {
    const applied = { ...audioDraft, enabled: true,
      humNotch: (audioDraft.humNotch === 50 || audioDraft.humNotch === 60 ? audioDraft.humNotch : 60) as 50 | 60 };
    commit({ ...ed, audioFx: applied });
    setAudioDraft(applied);
    audioDraftRef.current = applied;
    const levelLabel = applied.denoiseLevel === 'light' ? t('denoiseLight')
      : applied.denoiseLevel === 'strong' ? t('denoiseStrong') : t('denoiseStandard');
    setNotice(t('denoiseApplied', { level: levelLabel }));
    abModeRef.current = 'processed'; setAbMode('processed');
    if (source) ensureAudioGraph(true);
    if (desktopBridge()?.denoisePreview) void renderDenoisePreview();
  }
  function disableDenoise() {
    const applied = { ...ed.audioFx, enabled: false };
    commit({ ...ed, audioFx: applied });
    setAudioDraft(applied);
    audioDraftRef.current = applied;
  }
  async function measureLoudness() {
    if (!fileRef.current) { setNotice(t('audioNeedImport')); return; }
    const { samples } = await decodeAudio(fileRef.current);
    const db = measureRmsDb(samples);
    const gain = normalizationGainDb(samples, audioDraft.targetLoudnessDb);
    setNormGainDb(gain);
    setNotice(t('audioMeasured', { db: db.toFixed(1), gain: gain.toFixed(1) }));
    if (audioChainRef.current) audioChainRef.current.setSettings(previewFx(), gain);
  }

  /* ---- templates & stickers ---- */
  const [selSticker, setSelSticker] = useState<string | null>(null);
  function applyTemplateById(id: string) {
    const tpl = TEMPLATES.find(x => x.id === id);
    if (!tpl) return;
    let next = applyTemplate(ed, id, playhead);
    // sound cue only if the user's library actually has that category
    if (tpl.soundCue) {
      const s = sounds.find(x => x.category === tpl.soundCue);
      if (s) next = { ...next, placements: [...next.placements,
        { id: uid(), soundId: s.id, name: s.name, start: playhead, volume: 0.8, fadeIn: 0.1, fadeOut: 0.2 }] };
    }
    commit(next);
    setNotice(t('templateApplied', { name: t(tpl.nameKey as any) }));
  }
  function addSticker(defId: string, imageUrl = '') {
    const st = newSticker(defId, playhead, imageUrl);
    patch({ stickers: [...ed.stickers, st] });
    setSelSticker(st.id);
  }
  function updateSticker(id: string, p: Partial<StickerItem>) {
    patchQuiet({ stickers: edRef.current.stickers.map(s => (s.id === id ? { ...s, ...p } : s)) });
  }


  /* ================= Batch editing =================
     Sequential queue: decode → silence analysis → optional ASR → cues →
     real-time WebM export of kept segments (subtitles/zoom burned).
     One item at a time; a failure never stops the queue. */
  interface BatchRuntime extends BatchItemState {
    file: File; url: string; thumb: string; w: number; h: number;
    recipe: BatchRecipe | null;           // snapshot from "apply recipe", else current recipe
    kept: Segment[]; cues: Cue[];
    outputUrl: string; srtUrl: string; outputPath: string;
  }
  const [batchItems, setBatchItems] = useState<BatchRuntime[]>([]);
  const [recipe, setRecipe] = useState<BatchRecipe>(() => defaultRecipe({
    format: desktopBridge() ? 'mp4' : 'webm',
    asrProvider: asr.provider, asrLanguageMode: asr.languageMode,
    asrModel: asr.provider === 'local' ? asr.localModel : asr.cloudModel,
    qikou: (() => { try { return coerceQikou(JSON.parse(localStorage.getItem('ph-qikou-defaults') || 'null')); } catch { return defaultQikou(); } })(),
  }));
  const [batchPresets, setBatchPresets] = useState<NamedPreset[]>(() => parsePresets(localStorage.getItem(BATCH_PRESETS_KEY)));
  const [presetName, setPresetName] = useState('');
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchPaused, setBatchPaused] = useState(false);
  const [batchNotice, setBatchNotice] = useState('');
  const batchControlRef = useRef<{ paused: boolean; cancelledIds: Set<string> }>({ paused: false, cancelledIds: new Set() });
  const batchAbortRef = useRef<AbortController | null>(null);
  const batchJobIdRef = useRef('');
  const batchItemsRef = useRef<BatchRuntime[]>([]);
  const [batchFolder, setBatchFolder] = useState('');
  const batchFolderRef = useRef('');
  batchItemsRef.current = batchItems;

  function patchBatchItem(id: string, p: Partial<BatchRuntime>) {
    setBatchItems(items => items.map(i => (i.id === id ? { ...i, ...p } : i)));
  }
  function batchEvent(id: string, ev: BatchEvent, extra?: Partial<BatchRuntime>) {
    setBatchItems(items => items.map(i => (i.id === id ? { ...i, ...transitionItem(i, ev), ...extra } : i)));
  }
  async function addBatchFiles(files: FileList | File[]) {
    const { videos: vids, rejected } = classifyDrop(Array.from(files as ArrayLike<File>));
    if (rejected.length) setBatchNotice(t('dropNotVideo', { names: rejected.map(f => f.name).join(', ') }));
    for (const file of vids) {
      const base = newBatchItem(file.name);
      const item: BatchRuntime = { ...base, file, url: '', thumb: '', w: 0, h: 0, recipe: null, kept: [], cues: [], outputUrl: '', srtUrl: '', outputPath: '' };
      setBatchItems(items => [...items, item]);
      try {
        const probed = await probeVideo(file);
        patchBatchItem(item.id, { url: probed.url, thumb: probed.thumb, duration: probed.duration, w: probed.w, h: probed.h });
      } catch {
        batchEvent(item.id, { type: 'fail', error: t('batchAudioDecodeFailed') });
      }
    }
  }
  function persistPresets(list: NamedPreset[]) {
    setBatchPresets(list);
    try { localStorage.setItem(BATCH_PRESETS_KEY, serializePresets(list)); } catch { /* quota */ }
  }
  function saveBatchPreset() {
    if (!presetName.trim()) { setBatchNotice(t('batchPresetNameRequired')); return; }
    persistPresets(upsertPreset(batchPresets, presetName, recipe));
    setBatchNotice(t('batchPresetSaved', { name: presetName.trim() }));
  }
  function loadBatchPreset() {
    const p = batchPresets.find(x => x.id === selectedPresetId) || batchPresets[0];
    if (!p) return;
    setRecipe(coerceRecipe(p.recipe)); setPresetName(p.name);
    setBatchNotice(t('batchPresetLoaded', { name: p.name }));
  }
  function deleteBatchPreset() {
    const p = batchPresets.find(x => x.id === selectedPresetId) || batchPresets[0];
    if (!p) return;
    persistPresets(batchPresets.filter(x => x.id !== p.id));
    setSelectedPresetId('');
    setBatchNotice(t('batchPresetDeleted', { name: p.name }));
  }
  function applyRecipeTo(scope: 'all' | 'selected') {
    const snap = coerceRecipe(recipe);
    let n = 0;
    setBatchItems(items => items.map(i => {
      if (scope === 'selected' && !i.selected) return i;
      n++; return { ...i, recipe: snap };
    }));
    setBatchNotice(t('batchApplied', { n }));
  }
  async function waitWhilePaused(id: string) {
    while (batchControlRef.current.paused && !batchControlRef.current.cancelledIds.has(id)) await batchSleep(200);
  }
  async function processBatchItem(item: BatchRuntime): Promise<'done' | 'failed' | 'cancelled'> {
    const r = coerceRecipe(item.recipe || recipe);
    const ctrl = batchControlRef.current;
    const cancelled = () => ctrl.cancelledIds.has(item.id);
    try {
      batchEvent(item.id, { type: 'startAnalyze' });
      let samples: Float32Array, sampleRate: number;
      try {
        ({ samples, sampleRate } = await decodeAudioFile(item.file));
      } catch { throw new Error(t('batchAudioDecodeFailed')); }
      if (cancelled()) throw new ExportCancelledError();
      await waitWhilePaused(item.id);
      const dur = item.duration || samples.length / sampleRate;
      // v0.7.5: ASR first when enabled, so 气口 cuts align to word
      // timings (cut between words, not mid-word) and subtitle gaps sync.
      let cues: Cue[] = item.cues;
      let asrWords: { word: string; start: number; end: number }[] | undefined;
      if (r.asrEnabled) {
        batchEvent(item.id, { type: 'startRecognize' });
        await waitWhilePaused(item.id);
        if (cancelled()) throw new ExportCancelledError();
        const mode = languageMode(r.asrLanguageMode);
        let tr: Transcript;
        if (r.asrProvider === 'cloud') {
          const wav = encodeWav16k(samples, sampleRate);
          const ac = new AbortController(); batchAbortRef.current = ac;
          tr = await transcribeCloud({
            endpoint: asr.cloudEndpoint, apiKey: desktop ? '' : asr.cloudKey, model: r.asrModel, wav, mode,
            signal: ac.signal,
            transport: desktop?.cloudAsr ? cloudTransport(uid()) : undefined,
            onStage: (_stage, pct) => batchEvent(item.id, { type: 'progress', pct: 5 + Math.round(pct * 0.25) }),
          });
        } else {
          if (!desktop?.asrTranscribe) throw new Error(t('localNeedsDesktop'));
          const jobId = uid(); batchJobIdRef.current = jobId;
          const filePath = desktop.getPathForFile?.(item.file) || '';
          const res = await desktop.asrTranscribe({
            jobId, filePath: filePath || undefined,
            wavBase64: filePath ? undefined : bytesToBase64(encodeWav16k(samples, sampleRate)),
            model: r.asrModel, language: mode.whisperLang, prompt: mode.prompt,
            device: asr.localDevice, vadFilter: asr.vadFilter,
          });
          if (!res.ok || !res.transcript) throw new Error(res.error ? localizeError(t, lang, res.error) : t('localTranscribeFailed'));
          tr = res.transcript;
        }
        if (cancelled()) throw new ExportCancelledError();
        cues = segmentsToCues(tr.segments);
        asrWords = tr.words?.length ? tr.words : undefined;
        patchBatchItem(item.id, { cues });
      }
      const silParams = recipeSilenceParams(r);
      const keptRaw = r.silenceMode === 'custom'
        ? analyzeQikou(samples, sampleRate, r.qikou, cues, asrWords).kept
        : silParams ? detectSilence(samples, sampleRate, silParams).kept : [{ start: 0, end: dur }];
      const kept = snapBoundariesToValley(keptRaw, samples, sampleRate, { words: asrWords });
      if (!kept.length || keptDuration(kept) <= 0.05) throw new Error(t('batchNoKept'));
      patchBatchItem(item.id, { kept, duration: dur });
      batchEvent(item.id, { type: 'progress', pct: 35 });

      batchEvent(item.id, { type: 'startExport' });
      await waitWhilePaused(item.id);
      if (!item.url) throw new Error(t('batchAudioDecodeFailed'));
      let outputUrl = '';
      let outputPath = '';
      let outputName = '';
      if (r.format === 'mp4') {
        const bridge = desktopBridge();
        if (!bridge?.ffmpegExportJob) throw new Error(t('batchMp4NeedDesktop'));
        const folder = batchFolderRef.current;
        if (!folder) throw new Error(t('batchPickFolder'));
        // Input path: real path via webUtils; stage a temp copy only
        // when the file has no path (rare drag sources).
        let inputPath = bridge.getPathForFile?.(item.file) || '';
        let stagedPath = '';
        if (!inputPath && bridge.stageBatchInput) {
          const ext = (item.name.match(/\.[^.]+$/)?.[0] || '.mp4').toLowerCase();
          const staged = await bridge.stageBatchInput({
            ext, data: new Uint8Array(await item.file.arrayBuffer()),
          });
          if (!staged.ok || !staged.path) throw new Error(staged.error || t('exportNeedSourcePath'));
          inputPath = staged.path; stagedPath = staged.path;
        }
        if (!inputPath) throw new Error(t('exportNeedSourcePath'));
        outputName = applyNaming(r.namingPattern, item.name, 'mp4');
        const sep = folder.includes('\\') ? '\\' : '/';
        const outPath = folder.replace(/[\\/]+$/, '') + sep + outputName;
        const clips: Clip[] = kept.map(k => ({
          id: uid(), name: item.name, in: k.start, out: k.end,
          transition: 'None', transitionDur: 0,
        }));
        const tempFiles: { token: string; ext: string; content?: string }[] = [];
        let assToken: string | null = null;
        if (r.subtitlesEnabled && cues.length) {
          assToken = '__PH_TMP_ASS__';
          const [aw, ah] = EXPORT_SIZES[r.aspect][r.resolution];
          tempFiles.push({ token: assToken, ext: '.ass',
            content: buildAssSubtitles(rippleRemapCues(cues, kept), [], {
              width: aw, height: ah, subColor: r.subColor,
              subBottomPct: r.subBottom, subStyle: 'custom',
            }) });
        }
        const jobId = `batch-${item.id}`;
        const off = bridge.onFfmpegProgress?.((pr: any) => {
          if (pr.jobId === jobId) {
            batchEvent(item.id, { type: 'progress', pct: 45 + Math.round(pr.pct * 0.54) });
          }
        });
        try {
          const buildArgs = (encoder: VideoEncoder) => buildMp4ExportCommand({
            input: inputPath, clips, aspect: r.aspect, resolution: r.resolution,
            assToken, audioFx: defaultAudioFx(), extraInputs: [], placements: [],
            totalSec: keptDuration(kept), output: outPath, encoder,
            sourceW: item.w || undefined, sourceH: item.h || undefined,
            sourceDuration: dur, zoom: r.zoom,
          });
          const enc: VideoEncoder = encoderInfo?.preferred || 'libx264';
          let res = await bridge.ffmpegExportJob({
            args: buildArgs(enc), durationSec: keptDuration(kept),
            tempFiles, jobId, uniqueOutput: true,
          });
          if (!res.ok && enc !== 'libx264' && !cancelled()) {
            setBatchNotice(t('batchHwFallback'));
            res = await bridge.ffmpegExportJob({
              args: buildArgs('libx264'), durationSec: keptDuration(kept),
              tempFiles, jobId, uniqueOutput: true,
            });
          }
          if (cancelled()) throw new ExportCancelledError();
          if (!res.ok) throw new Error(res.error || 'ffmpeg export failed');
          outputPath = res.output || outPath;
          outputName = outputPath.split(/[\\/]/).pop() || outputName;
        } finally {
          if (typeof off === 'function') off();
          if (stagedPath) bridge.deleteStagedInput?.(stagedPath).catch(() => {});
        }
      } else {
        const exportCtrl = { get paused() { return ctrl.paused; }, get cancelled() { return cancelled(); } };
        const blob = await exportSegmentsWebM({
          url: item.url, kept, cues, subtitlesEnabled: r.subtitlesEnabled,
          aspect: r.aspect, resolution: r.resolution, zoom: r.zoom,
          subSize: r.subSize, subColor: r.subColor, subBottom: r.subBottom,
          control: exportCtrl,
          onProgress: pct => batchEvent(item.id, { type: 'progress', pct: 45 + Math.round(pct * 0.54) }),
          onAudioUnavailable: () => setBatchNotice(t('audioCaptureUnavailable')),
        });
        outputName = applyNaming(r.namingPattern, item.name, 'webm');
        outputUrl = URL.createObjectURL(blob);
      }
      const outDur = keptDuration(kept);
      const srtUrl = cues.length ? URL.createObjectURL(new Blob([cuesToSrt(rippleRemapCues(cues, kept))], { type: 'text/plain' })) : '';
      batchEvent(item.id, {
        type: 'complete', outputName, outputDuration: outDur,
        savedSec: Math.max(0, dur - outDur), subtitleCount: cues.length,
      }, { outputUrl, outputPath, srtUrl, kept, cues });
      return 'done';
    } catch (e: any) {
      if (cancelled() || e instanceof ExportCancelledError || e?.name === 'AbortError') {
        batchEvent(item.id, { type: 'cancel' });
        return 'cancelled';
      }
      batchEvent(item.id, { type: 'fail', error: localizeError(t, lang, String(e?.message || e)) });
      return 'failed';
    }
  }
  async function runBatch(scope: 'all' | 'selected' | 'failed', onlyId?: string) {
    if (batchRunning) return;
    let targets = batchItemsRef.current.filter(i =>
      onlyId ? i.id === onlyId
      : scope === 'all' ? true : scope === 'selected' ? i.selected : (i.status === 'failed' || i.status === 'cancelled'));
    targets = targets.filter(i => !['analyzing', 'recognizing', 'exporting'].includes(i.status));
    if (!targets.length) { setBatchNotice(t('batchNoTargets')); return; }
    // Batch MP4 writes to a folder chosen once for the whole queue.
    const needsMp4 = targets.some(i => coerceRecipe(i.recipe || recipe).format === 'mp4');
    if (needsMp4 && desktopBridge()?.pickOutputFolder && !batchFolderRef.current) {
      const folder = await desktopBridge()!.pickOutputFolder!();
      if (!folder) { setBatchNotice(t('batchFolderCancelled')); return; }
      batchFolderRef.current = folder;
      setBatchFolder(folder);
    }
    // (Re)queue targets: done/failed/cancelled items run again from scratch.
    const ids = targets.map(i => i.id);
    setBatchItems(items => items.map(i => (ids.includes(i.id) ? { ...i, ...transitionItem(i, { type: 'reset' }), outputUrl: '', srtUrl: '', outputPath: '' } : i)));
    batchControlRef.current = { paused: false, cancelledIds: new Set() };
    setBatchPaused(false); setBatchRunning(true); setBatchNotice('');
    let done = 0, failed = 0, cancelledCount = 0;
    for (const id of ids) {
      const item = batchItemsRef.current.find(i => i.id === id);
      if (!item) continue;
      if (batchControlRef.current.cancelledIds.has(id)) { batchEvent(id, { type: 'cancel' }); cancelledCount++; continue; }
      const res = await processBatchItem({ ...item, status: 'waiting', progress: 0 });
      if (res === 'done') done++; else if (res === 'failed') failed++; else cancelledCount++;
    }
    setBatchRunning(false); setBatchPaused(false);
    batchControlRef.current.paused = false;
    setBatchNotice(t('batchQueueDone', { done, failed, cancelled: cancelledCount }));
  }
  function toggleBatchPause() {
    const next = !batchControlRef.current.paused;
    batchControlRef.current.paused = next;
    setBatchPaused(next);
    if (next) setBatchNotice(t('batchPausedNote'));
  }
  function cancelBatchItem(id: string) {
    batchControlRef.current.cancelledIds.add(id);
    batchAbortRef.current?.abort();
    if (desktop?.asrCancel && batchJobIdRef.current) desktop.asrCancel(batchJobIdRef.current);
    const item = batchItemsRef.current.find(i => i.id === id);
    if (item && item.status === 'waiting') batchEvent(id, { type: 'cancel' });
  }
  function openBatchInEditor(item: BatchRuntime) {
    const r = coerceRecipe(item.recipe || recipe);
    const clips: Clip[] = (item.kept.length ? item.kept : [{ start: 0, end: item.duration }])
      .map(k => ({ id: uid(), name: item.name, in: k.start, out: k.end, transition: 'None', transitionDur: 0.4 }));
    setMode('pro');
    importVideo(item.file, { clips, cues: item.cues, aspect: r.aspect, subSize: r.subSize, subColor: r.subColor, subBottom: r.subBottom });
    setNotice(t('batchOpenedInEditor', { name: item.name }));
  }
  const batchStatusLabel = (s: BatchItemState['status']) =>
    s === 'waiting' ? t('batchStatusWaiting') : s === 'analyzing' ? t('batchStatusAnalyzing')
    : s === 'recognizing' ? t('batchStatusRecognizing') : s === 'exporting' ? t('batchStatusExporting')
    : s === 'done' ? t('batchStatusDone') : s === 'failed' ? t('batchStatusFailed') : t('batchStatusCancelled');


  const homeCards: [string, string, string, () => void][] = [
    ['🆕', t('cardNew'), t('cardNewDesc'), () => newProject('pro')],
    ['🎬', t('cardImport'), t('cardImportDesc'), () => document.getElementById('import-video')?.click()],
    ['⚡', t('cardQuick'), t('cardQuickDesc'), () => { newProject('quick'); setRightTab('Quick'); }],
    ['🎚️', t('cardPro'), t('cardProDesc'), () => newProject('pro')],
    ['🗂️', t('batchTitle'), t('cardBatchDesc'), () => setView('batch')],
    ['📁', t('cardProjects'), t('cardProjectsDesc'), () => document.getElementById('recent')?.scrollIntoView({ behavior: 'smooth' })],
    ['🔊', t('cardSounds'), t('cardSoundsDesc'), () => { setView('editor'); setLeftTab('Sounds'); }],
    ['✨', t('cardTransitions'), t('cardTransitionsDesc'), () => { setView('editor'); setLeftTab('Transitions'); }],
    ['🖼️', t('cardMedia'), t('cardMediaDesc'), () => { setView('editor'); setLeftTab('Media'); }],
    ['⚙️', t('settings'), t('cardSettingsDesc'), () => setView('settings')],
  ];

  if (view === 'home') return (<div>
    <div className="topbar"><span className="logo">{t('appName')}</span><span className="muted">{t('appNameSub')}</span>
      <span className="badge ok">{asr.provider === 'local' ? t('asrBadgeLocal', { model: asr.localModel, lang: langModeLabel(t, asr.languageMode) }) : t('asrBadgeCloud', { lang: langModeLabel(t, asr.languageMode) })}</span>
      <span className="badge">{localOnly.localOnly ? t('offlineBadge') : (isOnline ? t('onlineBadge') : t('offlineBadge'))}</span><span style={{ flex: 1 }} />
      {langSwitcher}
      <button onClick={() => setView('settings')}>{t('settings')}</button></div>
    {updateBanner}
    {updatePopup}
    {dragOver && <div className="drop-overlay">{t('dropOverlay')}</div>}
    <div className="home">
      <div className="hero"><h1>{t('heroTitle')}</h1>
        <p>{t('heroBody')}</p></div>
      <div className={`dropzone ${dragOver ? 'drag-over' : ''}`}
        onClick={() => document.getElementById('import-video')?.click()}>
        {t('dropHint')}
      </div>
      <input id="import-video" type="file" accept="video/*" hidden onChange={e => e.target.files?.[0] && importVideo(e.target.files[0])} />
      <div className="grid">{homeCards.map(([ic, t, d, fn]) => (
        <button key={t} className="card" onClick={fn}><span className="ic">{ic}</span><h3>{t}</h3><p>{d}</p></button>))}</div>
      <h3 id="recent">{t('myProjectsRecent')}</h3>
      {projects.length === 0 ? <p className="muted">{t('noProjects')}</p> :
        <div className="recent">{projects.map(p => (
          <div key={p.id} className="proj" onClick={() => { setProjectId(p.id); setProjectName(p.name); setCreatedAt(p.createdAt); setView('editor'); setNotice(t('projectLoadedNotice')); }}>
            {p.thumbnail ? <img src={p.thumbnail} alt="" /> : <img alt="" />}
            <div><b>{p.name}</b><br /><small>{new Date(p.createdAt).toLocaleString()} · {fmt(p.duration)}</small></div>
          </div>))}</div>}
    </div></div>);

  if (view === 'settings') return (<div>
    <div className="topbar"><button onClick={() => setView('home')}>{t('backHome')}</button><span className="logo">{t('appName')}</span><span className="muted">{t('settings')}</span><span style={{ flex: 1 }} />{langSwitcher}</div>
    {updateBanner}
    {updatePopup}
    {dragOver && <div className="drop-overlay">{t('dropOverlay')}</div>}
    <div className="home">
      <h3>{t('language')}</h3>
      <div className="row">{langSwitcher}
        <span className="muted">{t('langNote')}</span></div>
      <h3>{t('localModeTitle')}</h3>
      <p className="muted">{t('localModeBody')}</p>
      <div className="row">
        <button className={localOnly.localOnly ? 'primary' : ''} onClick={() => setLocalOnly({ ...localOnly, localOnly: true })}>{t('localModeOn')}</button>
        <button className={!localOnly.localOnly ? 'primary' : ''} onClick={() => setLocalOnly({ ...localOnly, localOnly: false })}>{t('localModeOff')}</button>
        <span className="badge">{localOnly.localOnly ? t('offlineBadge') : (isOnline ? t('onlineBadge') : t('offlineBadge'))}</span>
        {appInfo && <span className="muted">{appInfo.portable ? t('portableMode') : t('installedMode')}</span>}
      </div>
      <h3>{t('updateTitle')}</h3>
      <p className="muted">{t('updateBody')}</p>
      <p className="muted">{t('updateSource', { repo: UPDATE_SOURCE_LABEL })}</p>
      {!desktop ? <p className="muted">{t('updateDesktopOnly')}</p> : <div>
        <div className="row">
          <span className="muted">{t('updateCurrent', { version: appInfo?.version || updateResult?.currentVersion || '—' })}</span>
          <button disabled={updateBusy} onClick={() => checkUpdate(true)}>{t('updateCheckBtn')}</button>
          {updateResult?.updateAvailable && updateResult.asset?.digestPresent && updatePct == null &&
            <button className="primary" disabled={updateBusy} onClick={downloadUpdate}>
              {updateResult.asset.manual ? t('updateDownloadManualBtn') : t('updateDownloadBtn')} v{updateResult.version}</button>}
          {updatePct != null && <>
            <span>{t('updateDownloading', { pct: updatePct })}</span>
            <button onClick={() => desktop.updateCancel?.()}>{t('updateCancelBtn')}</button></>}
          <button onClick={() => desktop.updateOpenPage?.()}>{t('updateOpenPage')}</button>
        </div>
        <label className="row" style={{ flexDirection: 'row', alignItems: 'center' }}>
          <input type="checkbox" checked={autoUpdate} onChange={e => {
            setAutoUpdate(e.target.checked); saveAutoUpdateCheck(e.target.checked);
          }} />
          {t('updateAutoLabel')}</label>
        {updateMsg && <p className="muted">{t('updateLastCheck', { msg: updateMsg })}</p>}
      </div>}
      <h3>{t('modelMgrTitle')}</h3>
      <p className="muted">{t('modelMgrBody')}</p>
      {!desktop ? <p className="muted">{t('modelMgrDesktopOnly')}</p> : <div>
        {modelsInfo && <p className="muted">{t('modelsDirLabel', { dir: modelsInfo.modelsDir })}
          {modelsInfo.freeBytes != null && <> · {t('diskFree', { size: formatBytes(modelsInfo.freeBytes) })}</>}</p>}
        {WHISPER_MODELS.map(m => {
          const st = modelsInfo?.models?.find((x: any) => x.id === m.id);
          const prog = modelProgress[m.id];
          const downloading = prog && prog.pct > 0 && prog.pct < 100;
          return (<div key={m.id} className="row" style={{ alignItems: 'center' }}>
            <b style={{ minWidth: 90 }}>{m.id}</b>
            <span className="muted" style={{ minWidth: 70 }}>{m.sizeLabel}</span>
            <span className="muted" style={{ flex: 1 }}>{lang === 'zh-CN' ? m.noteZh : lang === 'fil' ? m.noteFil : m.noteEn}
              {m.recommended && <> · {t('modelRecommended')}</>}
              {st?.installed ? <> · {t('modelInstalled')} ({formatBytes(st.sizeBytes)})</>
                : st?.partialBytes > 0 ? <> · {t('modelPartial', { size: formatBytes(st.partialBytes) })}</>
                : <> · {t('modelNotInstalled')}</>}
              {downloading && <> · {prog.pct}%</>}
              {!downloading && modelErrors[m.id] && <span style={{ color: '#ff7b72' }}> · {t('modelDownloadFailed', { msg: modelErrors[m.id] })}</span>}</span>
            {downloading
              ? <button onClick={() => desktop.modelCancel?.(m.id)}>{t('modelPause')}</button>
              : st?.installed
                ? <><button disabled={asr.localModel === m.id} onClick={() => setAsr({ ...asr, localModel: m.id })}>
                    {asr.localModel === m.id ? t('modelIsDefault') : t('modelSetDefault')}</button>
                  <button onClick={async () => { await desktop.modelDelete?.(m.id); refreshModels(); }}>{t('modelDelete')}</button></>
                : <button className="primary" onClick={async () => {
                    setModelProgress(p => ({ ...p, [m.id]: { pct: 1, stage: 'start' } }));
                    const r = await desktop.modelDownload?.(m.id);
                    setModelProgress(p => ({ ...p, [m.id]: { pct: r?.ok ? 100 : 0, stage: r?.ok ? 'done' : 'error' } }));
                    setModelErrors(p => ({ ...p, [m.id]: r?.ok ? '' : (r?.error || 'unknown error') }));
                    setNotice(r?.ok ? t('modelDownloadDone', { model: m.id }) : t('modelDownloadFailed', { msg: r?.error ? localizeError(t, lang, r.error) : '' }));
                    if (r?.ok) setAsr(a => ({ ...a, localModel: m.id }));
                    refreshModels();
                  }}>{st?.partialBytes > 0 ? t('modelResume') : t('modelDownload')}</button>}
          </div>);
        })}
      </div>}
      <h3>{t('cloudOptInTitle')}</h3>
      <p className="muted">{t('cloudOptInWarn')}</p>
      <div className="row">
        {localOnly.cloudOptIn
          ? <button onClick={() => setLocalOnly({ ...localOnly, cloudOptIn: false })}>{t('cloudOptInDisable')}</button>
          : <button onClick={() => { if (window.confirm(t('cloudOptInWarn'))) setLocalOnly({ ...localOnly, cloudOptIn: true }); }}>{t('cloudOptInEnable')}</button>}
      </div>
      <h3>{t('asrProviderTitle')}</h3>
      <p className="muted">{t('asrProviderBody')}</p>
      <div className="row">
        <button className={asr.provider === 'local' ? 'primary' : ''} onClick={() => setAsr({ ...asr, provider: 'local' })}>{t('localWhisperPrivate')}</button>
        {localOnly.cloudOptIn && <button className={asr.provider === 'cloud' ? 'primary' : ''} onClick={() => setAsr({ ...asr, provider: 'cloud' })}>{t('cloudApi')}</button>}
        <label>{t('spokenLanguage')}<select value={asr.languageMode} onChange={e => setAsr({ ...asr, languageMode: e.target.value as AsrSettings['languageMode'] })}>
          {LANGUAGE_MODES.map(m => <option key={m.id} value={m.id}>{langModeLabel(t, m.id)}</option>)}</select></label>
      </div>
      <p className="muted">{langModeNote(t, asr.languageMode)}</p>
      {asr.provider === 'local' ? <div>
        <div className="row">
          <label>{t('model')}<select value={asr.localModel} onChange={e => setAsr({ ...asr, localModel: e.target.value })}>
            {LOCAL_MODELS.map(m => <option key={m}>{m}</option>)}</select></label>
          <label>{t('device')}<select value={asr.localDevice} onChange={e => setAsr({ ...asr, localDevice: e.target.value as AsrSettings['localDevice'] })}>
            <option value="auto">{t('deviceAuto')}</option><option value="cpu">{t('deviceCpu')}</option><option value="cuda">{t('deviceCuda')}</option></select></label>
          <label style={{ flexDirection: 'row', alignItems: 'center' }}>
            <input type="checkbox" checked={asr.vadFilter} onChange={e => setAsr({ ...asr, vadFilter: e.target.checked })} />
            {t('vadFilter')}</label>
          <button onClick={checkLocalAsr}>{t('checkLocalAsr')}</button>
        </div>
        <p className="muted">{t('modelSizesNote')}{desktop ? '' : ` ${t('browserLocalNote')}`}</p>
        <p className="muted">{t('windowsSetupNote')} <code>py -m pip install faster-whisper av==12.3.0</code>。{t('fullGuideReadme')}</p>
        {asrCheck && <p className="muted">{asrCheck}</p>}
      </div> : <div>
        <div className="row">
          <label>{t('providerEndpoint')}<input style={{ width: 380 }} placeholder="https://api.openai.com/v1/audio/transcriptions" value={asr.cloudEndpoint}
            onChange={e => setAsr({ ...asr, cloudEndpoint: e.target.value })} /></label>
          <label>{t('model')}<input style={{ width: 160 }} value={asr.cloudModel}
            onChange={e => setAsr({ ...asr, cloudModel: e.target.value })} /></label>
          {desktop
            ? <label>{t('apiKey')}<input type="password" style={{ width: 240 }} value={cloudKeyDraft}
                placeholder={secretStatus?.has.cloudAsr ? t('secretPlaceholderSaved') : t('secretPlaceholderNew')}
                onChange={e => setCloudKeyDraft(e.target.value)} /></label>
            : <label>{t('apiKey')}<input type="password" style={{ width: 240 }} value={asr.cloudKey}
                onChange={e => setAsr({ ...asr, cloudKey: e.target.value })} /></label>}
          {desktop && <>
            <button disabled={!cloudKeyDraft.trim() || secretStatus?.available === false}
              onClick={() => saveSecret('cloudAsr', cloudKeyDraft, () => setCloudKeyDraft(''))}>{t('secretSave')}</button>
            {secretStatus?.has.cloudAsr && <button onClick={() => clearSecret('cloudAsr')}>{t('secretClear')}</button>}
            <span className="badge">{secretStatus?.has.cloudAsr ? t('secretSaved') : t('secretNotSaved')}</span>
          </>}
        </div>
        {desktop && secretStatus?.available === false && <p className="muted">{t('secretUnavailable')}</p>}
        {legacySecretWarn && <p className="muted">{t('secretLegacyWarn')}</p>}
        {!desktop && <p className="muted">{t('secretBrowserNote')}</p>}
        <p className="muted">{t('cloudPrivacy')}</p>
      </div>}
      <h3>{t('imgGenTitle')}</h3>
      <p className="muted">{t('imgGenWarn')}</p>
      <div className="row">
        {imgGen.enabled
          ? <button onClick={() => setImgGen({ ...imgGen, enabled: false })}>{t('imgGenDisable')}</button>
          : <button onClick={() => { if (window.confirm(t('imgGenWarn'))) setImgGen({ ...imgGen, enabled: true }); }}>{t('imgGenEnable')}</button>}
        {!imageKeyReady && <span className="badge warn">{t('imgGenPending')}</span>}
      </div>
      {imgGen.enabled && <div className="row">
        <label>{t('imgEndpoint')}<input style={{ width: 380 }} value={imgGen.endpoint}
          onChange={e => setImgGen({ ...imgGen, endpoint: e.target.value })} /></label>
        <label>{t('model')}<input style={{ width: 160 }} value={imgGen.model}
          onChange={e => setImgGen({ ...imgGen, model: e.target.value })} /></label>
        {desktop
          ? <label>{t('apiKey')}<input type="password" style={{ width: 240 }} value={imageKeyDraft}
              placeholder={secretStatus?.has.imageGen ? t('secretPlaceholderSaved') : t('secretPlaceholderNew')}
              onChange={e => setImageKeyDraft(e.target.value)} /></label>
          : <label>{t('apiKey')}<input type="password" style={{ width: 240 }} value={imgGen.apiKey}
              onChange={e => setImgGen({ ...imgGen, apiKey: e.target.value })} /></label>}
        {desktop && <>
          <button disabled={!imageKeyDraft.trim() || secretStatus?.available === false}
            onClick={() => saveSecret('imageGen', imageKeyDraft, () => setImageKeyDraft(''))}>{t('secretSave')}</button>
          {secretStatus?.has.imageGen && <button onClick={() => clearSecret('imageGen')}>{t('secretClear')}</button>}
          <span className="badge">{secretStatus?.has.imageGen ? t('secretSaved') : t('secretNotSaved')}</span>
        </>}
      </div>}
      {imgGen.enabled && desktop && secretStatus?.available === false &&
        <p className="muted">{t('secretUnavailable')}</p>}
      {imgGen.enabled && !desktop && <p className="muted">{t('secretBrowserNote')}</p>}
      <h3>{t('storage')}</h3>
      <p className="muted">{t('storageBody')}</p>
      <button onClick={() => { localStorage.removeItem('ph-autosave'); localStorage.removeItem('ph-projects'); localStorage.removeItem('ph-asr-key'); setProjects([]); setNotice(t('localDataCleared')); }}>{t('clearLocalData')}</button>
      {notice && <p className="muted">{notice}</p>}
    </div></div>);

  if (view === 'batch') {
    const doneCount = batchItems.filter(i => i.status === 'done').length;
    const failedCount = batchItems.filter(i => i.status === 'failed').length;
    const selectedCount = batchItems.filter(i => i.selected).length;
    const setR = (p: Partial<BatchRecipe>) => setRecipe(r => coerceRecipe({ ...r, ...p }));
    return (<div>
      <div className="topbar">
        <button onClick={() => setView('home')}>{t('backHome')}</button>
        <span className="logo">{t('appName')}</span>
        <span className="badge">{t('batchTitle')}</span>
        <span className="muted">{t('batchSubtitle')}</span>
        <span style={{ flex: 1 }} />{langSwitcher}
        <button onClick={() => setView('settings')}>{t('settings')}</button>
      </div>
      {updateBanner}
    {updatePopup}
    {dragOver && <div className="drop-overlay">{t('dropOverlay')}</div>}
      <div className="batch-layout">
        <div className="batch-main">
          <p className="muted batch-note">{t('batchHonestNote')}</p>
          <div className="dropzone"
            onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); if (e.dataTransfer.files.length) addBatchFiles(e.dataTransfer.files); }}
            onClick={() => document.getElementById('batch-files')?.click()}>
            🗂️ {t('batchDropHint')}
          </div>
          <input id="batch-files" type="file" accept="video/*,.mkv" multiple hidden
            onChange={e => { if (e.target.files?.length) addBatchFiles(e.target.files); e.target.value = ''; }} />
          <div className="row">
            <h3 style={{ margin: 0 }}>{t('batchQueue', { n: batchItems.length })}</h3>
            <span className="muted">{t('batchSelectedCount', { n: selectedCount, total: batchItems.length })}</span>
            <button onClick={() => setBatchItems(items => items.map(i => ({ ...i, selected: true })))}>{t('batchSelectAll')}</button>
            <button onClick={() => setBatchItems(items => items.map(i => ({ ...i, selected: false })))}>{t('batchSelectNone')}</button>
          </div>
          <progress value={overallProgress(batchItems)} max={100} />
          <p className="muted">{t('batchOverall', { pct: overallProgress(batchItems), done: doneCount, failed: failedCount, total: batchItems.length })}</p>
          <div className="row">
            <button className="primary" disabled={batchRunning || !batchItems.length} onClick={() => runBatch('all')}>{t('batchStartAll')}</button>
            <button className="primary" disabled={batchRunning || !selectedCount} onClick={() => runBatch('selected')}>{t('batchStartSelected')}</button>
            {batchRunning && <button onClick={toggleBatchPause}>{batchPaused ? t('batchResumeQueue') : t('batchPauseQueue')}</button>}
            <button disabled={batchRunning || !failedCount} onClick={() => runBatch('failed')}>{t('batchRetryFailed')}</button>
            <button disabled={batchRunning || !doneCount}
              onClick={() => setBatchItems(items => items.filter(i => i.status !== 'done'))}>{t('batchClearDone')}</button>
            <button disabled={!batchItems.length}
              onClick={() => download('batch-report.csv', new Blob(['\ufeff' + reportCsv(batchItems)], { type: 'text/csv;charset=utf-8' }))}>{t('batchReportCsv')}</button>
            <button disabled={!batchItems.length}
              onClick={() => download('batch-report.json', new Blob([reportJson(batchItems)], { type: 'application/json' }))}>{t('batchReportJson')}</button>
          </div>
          {batchNotice && <p className="muted">{batchNotice}</p>}
          {batchItems.length === 0 && <p className="muted">{t('batchEmpty')}</p>}
          {batchItems.map(item => (
            <div key={item.id} className="list-item batch-item">
              <input type="checkbox" checked={item.selected}
                onChange={e => patchBatchItem(item.id, { selected: e.target.checked })} />
              {item.thumb ? <img src={item.thumb} alt="" className="batch-thumb" /> : <span className="batch-thumb batch-thumb-empty">🎬</span>}
              <div style={{ flex: 1, minWidth: 220 }}>
                <b>{item.name}</b>{' '}
                <span className={`badge ${item.status === 'done' ? 'ok' : item.status === 'failed' ? 'warn' : ''}`}>{batchStatusLabel(item.status)}</span>
                <br /><small>{t('batchDuration', { dur: fmt(item.duration) })}{item.w ? ` · ${item.w}×${item.h}` : ''}</small>
                <progress value={item.progress} max={100} />
                {item.status === 'done' && item.outputDuration !== null && (
                  <small>{t('batchResultLine', {
                    orig: fmt(item.duration), out: fmt(item.outputDuration),
                    saved: (item.savedSec ?? 0).toFixed(1), subs: item.subtitleCount ?? 0,
                  })}</small>)}
                {item.status === 'failed' && item.error && <small>{t('batchItemError', { msg: item.error })}</small>}
                <div className="row" style={{ margin: '6px 0 0' }}>
                  {item.outputUrl && <a href={item.outputUrl} download={item.outputName || applyNaming(recipe.namingPattern, item.name)}><button className="primary">{t('batchDownloadVideo')}</button></a>}
                  {item.outputPath && <>
                    <span className="badge ok">{item.outputName}</span>
                    <button className="primary" onClick={() => desktopBridge()?.showInFolder?.(item.outputPath)}>{t('batchOpenFolder')}</button>
                  </>}
                  {item.srtUrl && <a href={item.srtUrl} download={applyNaming(recipe.namingPattern, item.name, 'srt')}><button>{t('batchDownloadSrt')}</button></a>}
                  <button onClick={() => openBatchInEditor(item)}>{t('batchOpenInEditor')}</button>
                  {item.kept.length > 0 &&
                    <button onClick={() => { openBatchInEditor(item); setTimeout(() => enterReview(item.id), 600); }}>🎬 {t('reviewEnter')}</button>}
                  {(item.status === 'waiting' || ['analyzing', 'recognizing', 'exporting'].includes(item.status)) &&
                    <button onClick={() => cancelBatchItem(item.id)}>{t('batchCancelItem')}</button>}
                  {(item.status === 'failed' || item.status === 'cancelled') &&
                    <button disabled={batchRunning} onClick={() => runBatch('all', item.id)}>{t('batchRetryItem')}</button>}
                  <button disabled={['analyzing', 'recognizing', 'exporting'].includes(item.status)}
                    onClick={() => setBatchItems(items => items.filter(i => i.id !== item.id))}>{t('batchRemoveItem')}</button>
                </div>
              </div>
              <span className="muted">{item.progress}%</span>
            </div>))}
        </div>
        <div className="batch-side">
          <h3>{t('batchRecipe')}</h3>
          <label>{t('batchSilenceMode')}
            <select value={recipe.silenceMode} onChange={e => {
              const mode = e.target.value as SilenceMode;
              setR({ silenceMode: mode, ...(mode !== 'custom' && mode !== 'none' ? { silence: { ...PRESETS[mode] } } : {}) });
            }}>
              {(['gentle', 'standard', 'aggressive', 'custom', 'none'] as SilenceMode[]).map(m =>
                <option key={m} value={m}>{presetLabel(t, m)}</option>)}
            </select></label>
          {recipe.silenceMode !== 'none' && <>
            <label>{t('thresholdLabel', { db: recipe.silence.thresholdDb })}
              <input type="range" min={-60} max={-20} step={1} value={recipe.silence.thresholdDb}
                onChange={e => setR({ silenceMode: 'custom', silence: { ...recipe.silence, thresholdDb: +e.target.value } })} /></label>
            <label>{t('minSilenceLabel', { sec: recipe.silence.minSilence.toFixed(2) })}
              <input type="range" min={0.15} max={2} step={0.05} value={recipe.silence.minSilence}
                onChange={e => setR({ silenceMode: 'custom', silence: { ...recipe.silence, minSilence: +e.target.value } })} /></label>
            <label>{t('prePaddingLabel', { sec: recipe.silence.prePadding.toFixed(2) })}
              <input type="range" min={0} max={0.6} step={0.01} value={recipe.silence.prePadding}
                onChange={e => setR({ silenceMode: 'custom', silence: { ...recipe.silence, prePadding: +e.target.value } })} /></label>
            <label>{t('postPaddingLabel', { sec: recipe.silence.postPadding.toFixed(2) })}
              <input type="range" min={0} max={0.6} step={0.01} value={recipe.silence.postPadding}
                onChange={e => setR({ silenceMode: 'custom', silence: { ...recipe.silence, postPadding: +e.target.value } })} /></label>
          </>}
          <div className="qikou-card" style={{ margin: '4px 0' }}>
            <b>✂️ {t('qikouTitle')}</b>
            <label>{t('qikouMinPause')} ({recipe.qikou.minPauseSec.toFixed(2)}s)
              <input type="range" min={0.2} max={2.5} step={0.05} value={recipe.qikou.minPauseSec}
                onChange={e => setR({ silenceMode: 'custom', qikou: { ...recipe.qikou, minPauseSec: +e.target.value } })} /></label>
            <label>{t('qikouPadding')} ({recipe.qikou.breathingPaddingSec.toFixed(2)}s)
              <input type="range" min={0} max={0.6} step={0.01} value={recipe.qikou.breathingPaddingSec}
                onChange={e => setR({ silenceMode: 'custom', qikou: { ...recipe.qikou, breathingPaddingSec: +e.target.value } })} /></label>
            <label>{t('qikouSensitivity')} ({recipe.qikou.noiseSensitivity}%)
              <input type="range" min={0} max={100} step={1} value={recipe.qikou.noiseSensitivity}
                onChange={e => setR({ silenceMode: 'custom', qikou: { ...recipe.qikou, noiseSensitivity: +e.target.value } })} /></label>
            <label className="row" style={{ flexDirection: 'row', alignItems: 'center' }}>
              <input type="checkbox" checked={recipe.qikou.syncSubtitleGaps}
                onChange={e => setR({ silenceMode: 'custom', qikou: { ...recipe.qikou, syncSubtitleGaps: e.target.checked } })} />
              {t('qikouSyncSubs')}</label>
          </div>
          <label>{t('batchAspect')}
            <select value={recipe.aspect} onChange={e => setR({ aspect: e.target.value as Aspect })}>
              <option value="9:16">9:16</option><option value="16:9">16:9</option><option value="1:1">1:1</option>
            </select></label>
          <label className="row" style={{ flexDirection: 'row', alignItems: 'center' }}>
            <input type="checkbox" checked={recipe.asrEnabled} onChange={e => setR({ asrEnabled: e.target.checked })} />
            {t('batchAsrOn')}</label>
          {recipe.asrEnabled && <>
            <label>{t('batchAsrProvider')}
              <select value={recipe.asrProvider} onChange={e => {
                const provider = e.target.value as 'local' | 'cloud';
                setR({ asrProvider: provider, asrModel: provider === 'local' ? asr.localModel : asr.cloudModel });
              }}>
                {localOnly.cloudOptIn && <option value="cloud">{t('cloudApi')}</option>}
                <option value="local">{t('localWhisperPrivate')}</option>
              </select></label>
            <label>{t('spokenLanguage')}
              <select value={recipe.asrLanguageMode} onChange={e => setR({ asrLanguageMode: e.target.value })}>
                {LANGUAGE_MODES.map(m => <option key={m.id} value={m.id}>{langModeLabel(t, m.id)}</option>)}
              </select></label>
            <label>{t('batchAsrModel')}
              {recipe.asrProvider === 'local'
                ? <select value={recipe.asrModel} onChange={e => setR({ asrModel: e.target.value })}>
                    {LOCAL_MODELS.map(m => <option key={m}>{m}</option>)}</select>
                : <input value={recipe.asrModel} onChange={e => setR({ asrModel: e.target.value })} />}</label>
            {recipe.asrProvider === 'local' && !desktop && <p className="muted">{t('batchAsrLocalBrowserNote')}</p>}
          </>}
          <label className="row" style={{ flexDirection: 'row', alignItems: 'center' }}>
            <input type="checkbox" checked={recipe.subtitlesEnabled} onChange={e => setR({ subtitlesEnabled: e.target.checked })} />
            {t('batchSubtitlesOn')}</label>
          {recipe.subtitlesEnabled && <>
            <label>{t('batchSubTemplate')}</label>
            <div className="row">
              {([[t('tplBoldYellow'), '#ffe600', 36], [t('tplCleanWhite'), '#ffffff', 28], [t('tplNeonPink'), '#ff7ac0', 34]] as [string, string, number][]).map(([n, c, sz]) =>
                <button key={n} onClick={() => setR({ subColor: c, subSize: sz })}>{n}</button>)}
            </div>
            <label>{t('fontSize')}<input type="range" min={16} max={52} value={recipe.subSize}
              onChange={e => setR({ subSize: +e.target.value })} /></label>
            <label>{t('color')}<input type="color" value={recipe.subColor}
              onChange={e => setR({ subColor: e.target.value })} /></label>
            {!recipe.asrEnabled && <p className="muted">{t('batchSubNoAsrNote')}</p>}
          </>}
          <label>{t('batchZoom')}
            <select value={recipe.zoom} onChange={e => setR({ zoom: +e.target.value })}>
              {ZOOM_PRESETS.map(z => <option key={z} value={z}>{Math.round(z * 100)}%</option>)}
            </select></label>
          <label>{t('batchResolution')}
            <select value={recipe.resolution} onChange={e => setR({ resolution: e.target.value as BatchRecipe['resolution'] })}>
              <option value="720p">{t('res720')}</option>
              <option value="1080p">{t('res1080')}</option>
              <option value="480p">{t('res480')}</option>
            </select></label>
          <label>{t('batchFormat')}
            <select value={recipe.format} onChange={e => setR({ format: e.target.value as BatchRecipe['format'] })}>
              <option value="mp4">{t('batchFormatMp4')}</option>
              <option value="webm">{t('batchFormatWebm')}</option>
            </select></label>
          <p className="muted">{t('batchFormatNote')}</p>
          {recipe.format === 'mp4' && !desktop && <p className="draft-dirty">{t('batchMp4NeedDesktop')}</p>}
          {recipe.format === 'mp4' && desktop && (
            <div className="row">
              <button onClick={async () => {
                const folder = await desktop.pickOutputFolder?.();
                if (folder) { batchFolderRef.current = folder; setBatchFolder(folder); }
              }}>{t('batchPickFolder')}</button>
              <span className="muted">{batchFolder
                ? t('batchOutputFolder', { dir: batchFolder })
                : t('batchPickFolder')}</span>
            </div>)}
          <p className="muted">{t('batchEncoder', {
            enc: ENCODER_LABEL[encoderInfo?.preferred || 'libx264'] })}</p>
          <label>{t('batchNaming')}
            <input value={recipe.namingPattern} onChange={e => setRecipe(r => ({ ...r, namingPattern: e.target.value }))} /></label>
          <div className="row">
            <button onClick={() => applyRecipeTo('all')}>{t('batchApplyAll')}</button>
            <button onClick={() => applyRecipeTo('selected')}>{t('batchApplySelected')}</button>
          </div>
          <h4>{t('batchPresetName')}</h4>
          <div className="row">
            <input value={presetName} placeholder={t('batchPresetPlaceholder')} style={{ flex: 1 }}
              onChange={e => setPresetName(e.target.value)} />
            <button onClick={saveBatchPreset}>{t('batchSavePreset')}</button>
          </div>
          <div className="row">
            <select value={selectedPresetId} style={{ flex: 1 }} onChange={e => setSelectedPresetId(e.target.value)}>
              {batchPresets.length === 0 && <option value="">{t('batchNoPresets')}</option>}
              {batchPresets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button disabled={!batchPresets.length} onClick={loadBatchPreset}>{t('batchLoadPreset')}</button>
            <button disabled={!batchPresets.length} onClick={deleteBatchPreset}>{t('batchDeletePreset')}</button>
          </div>
        </div>
      </div>
    </div>);
  }

  const frameH = ed.aspect === '9:16' ? 'min(58vh, 640px)' : ed.aspect === '1:1' ? 'min(58vh, 560px)' : 'min(52vh, 520px)';
  const frameW = ed.aspect === '9:16' ? 'calc(min(58vh,640px) * 0.5625)' : ed.aspect === '1:1' ? 'min(58vh,560px)' : 'calc(min(52vh,520px) * 1.777)';

  return (<div>
    <div className="topbar">
      <button onClick={() => setView('home')}>{t('backHome')}</button>
      <span className="logo">{t('appName')}</span>
      <input value={projectName} onChange={e => setProjectName(e.target.value)} style={{ width: 220 }} />
      <span className="badge">{mode === 'quick' ? t('quickEdit') : t('proEdit')}</span>
      <button onClick={() => { setMode(mode === 'quick' ? 'pro' : 'quick'); setRightTab(mode === 'quick' ? 'Silence' : 'Quick'); }}>
        {mode === 'quick' ? t('switchToPro') : t('switchToQuick')}</button>
      <span style={{ flex: 1 }} />
      <button onClick={undo} disabled={!undoRef.current.length}>{t('undo')}</button>
      <button onClick={redo} disabled={!redoRef.current.length}>{t('redo')}</button>
      <button onClick={saveProjectMeta}>{t('saveProject')}</button>
      {langSwitcher}
      <button className="primary" onClick={() => setRightTab('Export')}>{t('exportBtn')}</button>
    </div>
    {updateBanner}
    {updatePopup}
    {dragOver && <div className="drop-overlay">{t('dropOverlay')}</div>}
    <div className="editor">
      <div className="work">
        <div className="panel">
          <div className="tabs">{([['Media', t('tabMedia')], ['Templates', t('tabTemplates')], ['Stickers', t('tabStickers')], ['Background', t('tabBackground')], ['Sounds', t('tabSounds')], ['Transitions', t('tabTransitions')], ['Subtitles', t('tabSubtitles')], ['Titles', t('tabTitles')], ['ASR', t('tabAsr')]] as [string, string][]).map(([id, label]) =>
            <button key={id} className={leftTab === id ? 'on' : ''} onClick={() => setLeftTab(id)}>{label}</button>)}</div>
          {leftTab === 'Media' && <div>
            <h3>{t('mediaLibrary')}</h3>
            <label className="row">{t('importTalkingVideo')}<input type="file" accept="video/*" onChange={e => e.target.files?.[0] && importVideo(e.target.files[0])} /></label>
            {source && <p className="muted">{source.name}<br />{source.w}×{source.h} · {fmt(source.duration)}</p>}
            <h4>{t('builtinScenes')}</h4>
            <div className="grid" style={{ gridTemplateColumns: '1fr 1fr 1fr', margin: '8px 0' }}>
              {SCENE_ASSETS.map(a => <div key={a.id} className="list-item" style={{ margin: 0 }}>
                <img src={sceneSvgDataUrl(a, 240, 320)} alt={a.labelEn} style={{ width: '100%', borderRadius: 6 }} />
                <b>{lang === 'zh-CN' ? a.labelZh : lang === 'fil' ? a.labelFil : a.labelEn}</b>
                <div className="row">
                  <button onClick={() => insertScene(a.id, 'split')}>{t('sceneInsertSplit')}</button>
                  <button onClick={() => insertScene(a.id, 'full')}>{t('sceneInsertFull')}</button>
                </div></div>)}
            </div>
            {ed.broll.length > 0 && <><h4>{t('brollTitle')} ({ed.broll.length})</h4>
            {ed.broll.map(b => <div key={b.id} className="list-item">
              <b>{b.label}</b> <span className="badge">{b.source === 'ai' ? 'AI' : b.theme}</span>{' '}
              <small>{fmt(b.start)} → {fmt(b.end)}</small>
              <div className="row">
                <button onClick={() => seek(b.start)}>▶</button>
                <button onClick={() => patch({ broll: ed.broll.map(x => x.id === b.id
                  ? { ...x, layout: x.layout === 'split' ? 'full' : x.layout === 'full' ? 'card' : 'split' } : x) })}>
                  {b.layout === 'split' ? t('brollLayoutSplit') : b.layout === 'full' ? t('brollLayoutFull') : t('brollLayoutCard')}</button>
                <button disabled={imgGenBusy === b.id} onClick={() => generateAiForBroll(b, false)}>{t('imgGenGenerate')}</button>
                <button onClick={() => patch({ broll: ed.broll.filter(x => x.id !== b.id) })}>{t('delete')}</button>
              </div></div>)}</>}
            <h4>{t('imagesBroll')}</h4>
            <input type="file" accept="image/*,video/*" multiple onChange={e => e.target.files && importMedia(e.target.files)} />
            <p className="muted">{t('heuristicNote')}</p>
            {media.map(m => <div key={m.id} className="list-item">
              {m.kind === 'image' ? <img src={m.url} alt="" style={{ width: '100%', borderRadius: 6 }} /> : <video src={m.url} style={{ width: '100%' }} controls />}
              <b>{m.name}</b> <span className="badge">{categoryLabel(t, m.category)}</span>
              <div className="row"><button onClick={() => setPipId(pipId === m.id ? null : m.id)}>{pipId === m.id ? t('removePip') : t('showPip')}</button>
              <button onClick={() => setMedia(media.filter(x => x.id !== m.id))}>{t('delete')}</button></div></div>)}
          </div>}
          {leftTab === 'Sounds' && <div>
            <h3>{t('bgmLibraryTitle')}</h3>
            <p className="muted">{t('bgmLibraryNote')}</p>
            <h4>{t('bgmBuiltin')}</h4>
            <div className="chip-row">
              <button className={bgmMood === 'all' ? 'on' : ''} onClick={() => setBgmMood('all')}>{t('bgmMoodAll')}</button>
              {BGM_MOODS.map(m => <button key={m.id} className={bgmMood === m.id ? 'on' : ''}
                onClick={() => setBgmMood(m.id)}>{lang === 'zh-CN' ? m.labelZh : lang === 'fil' ? m.labelFil : m.labelEn}</button>)}
            </div>
            {BGM_TRACKS.filter(tr => bgmMood === 'all' || tr.mood === bgmMood).map(tr => <div key={tr.id} className="list-item">
              <b>{lang === 'zh-CN' ? tr.labelZh : lang === 'fil' ? tr.labelFil : tr.labelEn}</b>{' '}
              <span className="badge">{(BGM_MOODS.find(m => m.id === tr.mood) || {} as any)[lang === 'zh-CN' ? 'labelZh' : lang === 'fil' ? 'labelFil' : 'labelEn'] || tr.mood} · {tr.bpm} BPM</span>
              <div className="row">
                <button onClick={() => audition(builtinBgmSound(tr.id).url, tr.id)}>
                  {auditionId === tr.id ? t('bgmStop') : `▶ ${t('bgmAudition')}`}</button>
                <button className="primary" onClick={() => useBgmPad(builtinBgmSound(tr.id))}>{t('bgmUsePadLoop')}</button>
                <button onClick={() => addSoundToTimeline(builtinBgmSound(tr.id))}>{t('useAtPlayhead')}</button>
              </div></div>)}
            <h4>{t('bgmMine')}</h4>
            <label className="row">{t('bgmUpload')}
              <input type="file" accept=".mp3,.wav,.aac,.m4a,.ogg,audio/*" multiple
                onChange={e => e.target.files && uploadUserBgm(e.target.files)} /></label>
            {userBgm.length === 0 && <p className="muted">{t('bgmEmpty')}</p>}
            {userBgm.map(({ meta, url }) => { const snd = sounds.find(x => x.id === meta.id); return (
              <div key={meta.id} className="list-item">
                <b>{meta.favorite ? '⭐ ' : ''}{meta.name.endsWith('/ Untitled') ? t('bgmUntitled') : meta.name}</b><br />
                <small>{meta.format} · {fmt(meta.duration)}</small>
                <div className="row">
                  <button onClick={() => audition(url, meta.id)}>{auditionId === meta.id ? t('bgmStop') : `▶ ${t('bgmAudition')}`}</button>
                  {snd && <button className="primary" onClick={() => useBgmPad(snd)}>{t('bgmUsePadLoop')}</button>}
                  {snd && <button onClick={() => addSoundToTimeline(snd)}>{t('useAtPlayhead')}</button>}
                  <button onClick={() => patchUserBgm(meta.id, { favorite: !meta.favorite })}>⭐</button>
                  <button onClick={() => removeUserBgm(meta.id)}>{t('delete')}</button>
                </div>
                <div className="row">
                  <select value={meta.category} onChange={e => patchUserBgm(meta.id, { category: e.target.value })}>
                    {BGM_MOODS.map(m => <option key={m.id} value={m.id}>{lang === 'zh-CN' ? m.labelZh : lang === 'fil' ? m.labelFil : m.labelEn}</option>)}
                  </select>
                  <input value={meta.keywords} placeholder={t('bgmTags')} style={{ flex: 1 }}
                    onChange={e => patchUserBgm(meta.id, { keywords: e.target.value })} />
                </div>
              </div>); })}
            <h4>{t('builtinBgm')}</h4>
            {SFX_DEFS.map(d => <div key={d.id} className="list-item">
              <b>{lang === 'zh-CN' ? d.labelZh : lang === 'fil' ? d.labelFil : d.labelEn}</b>
              <div className="row">
                <button onClick={() => audition(builtinSfxSound(d.id).url, d.id)}>
                  {auditionId === d.id ? t('bgmStop') : `▶ ${t('bgmAudition')}`}</button>
                <button onClick={() => addSoundToTimeline(builtinSfxSound(d.id))}>{t('useAtPlayhead')}</button>
              </div></div>)}
            <h4>{t('soundLibrary')}</h4>
            <input type="file" accept=".mp3,.wav,.aac,.m4a,audio/*" multiple onChange={e => e.target.files && importSounds(e.target.files)} />
            <p className="muted">{t('soundHeuristicNote')}</p>
            {sounds.filter(x => x.source !== 'user' && !x.id.startsWith('builtin-')).map(s => <div key={s.id} className="list-item">
              <b>{s.favorite ? '⭐ ' : ''}{s.name}</b><br /><small>{s.format} · {fmt(s.duration)}{s.keywords ? ` · ${s.keywords}` : ''}</small>
              <audio src={s.url} controls style={{ width: '100%', height: 32 }} />
              <div className="row"><select value={s.category} onChange={e => setSounds(sounds.map(x => x.id === s.id ? { ...x, category: e.target.value } : x))}>
                {SOUND_CATS.map(c => <option key={c} value={c}>{categoryLabel(t, c)}</option>)}</select>
                <button onClick={() => addSoundToTimeline(s)}>{t('useAtPlayhead')}</button>
                <button onClick={() => setSounds(sounds.map(x => x.id === s.id ? { ...x, favorite: !x.favorite } : x))}>⭐</button>
                <button onClick={() => setSounds(sounds.filter(x => x.id !== s.id))}>{t('delete')}</button></div></div>)}
            <h4>{t('placedSounds')}</h4>
            {ed.placements.map(p => <div key={p.id} className="list-item"
              style={selPlacement === p.id ? { outline: '2px solid #ffd166' } : undefined}
              onClick={() => { setSelPlacement(p.id); seek(p.start); }}><b>{p.name}</b> <small>{t('atTime', { time: fmt(p.start) })}</small>
              <div className="row"><label>{t('volume')}<input type="range" min={0} max={1} step={0.05} value={p.volume}
                onChange={e => patch({ placements: ed.placements.map(x => x.id === p.id ? { ...x, volume: +e.target.value } : x) })} /></label>
                <label>{t('fadeIn')}<input type="number" step={0.1} min={0} value={p.fadeIn} style={{ width: 64 }}
                onChange={e => patch({ placements: ed.placements.map(x => x.id === p.id ? { ...x, fadeIn: +e.target.value } : x) })} /></label>
                <label>{t('fadeOut')}<input type="number" step={0.1} min={0} value={p.fadeOut} style={{ width: 64 }}
                onChange={e => patch({ placements: ed.placements.map(x => x.id === p.id ? { ...x, fadeOut: +e.target.value } : x) })} /></label></div>
              <div className="row">
                <label style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <input type="checkbox" checked={!!p.loop}
                    onChange={e => patch({ placements: ed.placements.map(x => x.id === p.id ? { ...x, loop: e.target.checked } : x) })} />
                  {t('bgmLoop')}</label>
                <label style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <input type="checkbox" checked={!!p.duck}
                    onChange={e => patch({ placements: ed.placements.map(x => x.id === p.id ? { ...x, duck: e.target.checked } : x) })} />
                  {t('bgmDuck')}</label>
                <button onClick={e => { e.stopPropagation(); setSelPlacement(p.id);
                  patch({ placements: removePlacement(ed.placements, p.id) }); setSelPlacement(null);
                  setNotice(t('soundDeleted')); }}>{t('remove')}</button></div></div>)}
          </div>}
          {leftTab === 'Transitions' && <div>
            <h3>{t('transitionLibrary')}</h3>
            <p className="muted">{t('transitionNote')}</p>
            <div className="row">{TRANSITIONS.map(tr => <button key={tr} disabled={!sel}
              onClick={() => sel && updateClip(sel.id, { transition: tr })}>{transitionLabel(t, tr)}</button>)}</div>
            {sel && <div className="list-item">{t('clipTransition')} <b>{transitionLabel(t, sel.transition)}</b>
              <label>{t('durationSec')}<input type="range" min={0.1} max={1.5} step={0.1} value={sel.transitionDur}
                onChange={e => updateClip(sel.id, { transitionDur: +e.target.value })} /></label></div>}
            {!sel && <p className="muted">{t('noClipSelected')}</p>}
          </div>}
          {leftTab === 'Subtitles' && <div>
            <h3>{t('subtitles')}</h3>
            <div className="row"><button onClick={addCue}>{t('addCue')}</button>
              <button onClick={() => download('subtitles.srt', new Blob([cuesToSrt(ed.cues)], { type: 'text/plain' }))}>{t('exportSrt')}</button>
              <label>{t('importSrt')}<input type="file" accept=".srt" onChange={async e => { const f = e.target.files?.[0]; if (!f) return;
                const raw = parseSrt(await f.text());
                const alreadyCut = source ? ed.clips.reduce((a, c) => a + c.out - c.in, 0) < source.duration - 0.5 : false;
                patch({ cues: alreadyCut ? cuesSourceToTimeline(raw, ed.clips) : raw, cuesTimeline: alreadyCut }); }} /></label></div>
            <div className="row">
              <label>{t('fontSize')}<input type="range" min={16} max={52} value={ed.subSize} onChange={e => patch({ subSize: +e.target.value })} /></label>
              <label>{t('color')}<input type="color" value={ed.subColor} onChange={e => patch({ subColor: e.target.value })} /></label>
              <label>{t('bottomPct')}<input type="range" min={2} max={45} value={ed.subBottom} onChange={e => patch({ subBottom: +e.target.value })} /></label>
              <label>{t('highlightWord')}<input value={ed.highlight} placeholder={t('highlightPlaceholder')} onChange={e => patch({ highlight: e.target.value })} /></label>
            </div>
            <div className="row">{([[t('tplBoldYellow'), '#ffe600', 36], [t('tplCleanWhite'), '#ffffff', 28], [t('tplNeonPink'), '#ff7ac0', 34]] as [string, string, number][]).map(([n, c, sz]) =>
              <button key={n} onClick={() => patch({ subColor: c, subSize: sz, subStyle: 'custom' })}>{n}</button>)}</div>
            <div className="row">
              <button className={ed.subStyle === 'viral' ? 'primary' : ''}
                onClick={() => patch({ subStyle: 'viral', subColor: SUBTITLE_PRESETS.viral.color,
                  subSize: SUBTITLE_PRESETS.viral.sizePx, subBottom: SUBTITLE_PRESETS.viral.bottomPct,
                  cues: shortPhraseCues(ed.cues) })}>{t('subPresetViral')}</button>
              <button className={ed.subStyle === 'emphasis' ? 'primary' : ''}
                onClick={() => patch({ subStyle: 'emphasis', subColor: SUBTITLE_PRESETS.emphasis.color,
                  subSize: SUBTITLE_PRESETS.emphasis.sizePx, subBottom: SUBTITLE_PRESETS.emphasis.bottomPct })}>{t('subPresetEmphasis')}</button>
              <button onClick={() => patch({ cues: shortPhraseCues(ed.cues) })}>{t('subShortMode')}</button>
            </div>
            <div className="row">
              <label style={{ flexDirection: 'row', alignItems: 'center' }}>
                <input type="checkbox" checked={reviewOnly} onChange={e => setReviewOnly(e.target.checked)} />
                {t('reviewOnly', { n: ed.cues.filter(c => c.lowConfidence).length })}</label>
              <label>{t('offsetSec')}<input type="number" step={0.1} value={cueOffset} style={{ width: 64 }}
                onChange={e => setCueOffset(+e.target.value)} /></label>
              <button onClick={() => patch({ cues: offsetCues(ed.cues, cueOffset) })}>{t('shiftAllCues')}</button>
            </div>
            <p className="muted">{t('cueTimesNote')}</p>
            <h4>{t('alignTitle')}</h4>
            <p className="muted">{t('alignNote')}</p>
            <div className="row">
              <button onClick={runAlignAudit}>{t('alignRun')}</button>
              <button className="primary" onClick={fixAlign} disabled={!ed.cues.length}>{t('alignFix')}</button>
              {alignAudit && Math.abs(alignAudit.offsetSec) >= 0.05 &&
                <button onClick={applyAlignOffset}>{t('alignApplyOffset', { sec: alignAudit.offsetSec.toFixed(2) })}</button>}
            </div>
            {alignAudit && <p className="muted">{t('alignReport', { n: alignAudit.count,
              ov: alignAudit.overlaps, cr: alignAudit.crowded, tl: alignAudit.tooLong,
              off: alignAudit.offsetSec.toFixed(2), score: alignAudit.score })}</p>}
            {[...ed.cues].sort((a, b) => a.start - b.start).filter(c => !reviewOnly || c.lowConfidence).map(c => <div key={c.id} className="list-item">
              {c.lowConfidence && <span className="badge warn">{t('needsReview')}</span>}
              {c.words?.length ? <span className="badge">{t('wordsCount', { n: c.words.length })}</span> : null}
              <div className="row"><input type="number" step={0.1} value={c.start.toFixed(1)} style={{ width: 70 }}
                onChange={e => patch({ cues: ed.cues.map(x => x.id === c.id ? { ...x, start: +e.target.value } : x) })} />→
                <input type="number" step={0.1} value={c.end.toFixed(1)} style={{ width: 70 }}
                onChange={e => patch({ cues: ed.cues.map(x => x.id === c.id ? { ...x, end: +e.target.value } : x) })} />
                <button onClick={() => { const tt = sourceToTimeline(c.start); if (tt === null) setNotice(t('cueInCut')); else seek(tt); }}>▶</button>
                <button onClick={() => patch({ cues: mergeCues(ed.cues, c.id) })}>{t('mergeDown')}</button>
                <button onClick={() => patch({ cues: splitCue(ed.cues, c.id) })}>{t('split')}</button>
                <button onClick={() => patch({ cues: ed.cues.filter(x => x.id !== c.id) })}>{t('delete')}</button></div>
              <textarea rows={2} style={{ width: '100%' }} value={c.text}
                onChange={e => patch({ cues: ed.cues.map(x => x.id === c.id ? { ...x, text: e.target.value } : x) })} /></div>)}
          </div>}
          {leftTab === 'Templates' && <div>
            <h3>{t('templatesTitle')}</h3>
            <p className="muted">{t('templatesNote')}</p>
            <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', margin: '10px 0' }}>
              {TEMPLATES.map(tpl => (
                <button key={tpl.id} className="card" onClick={() => applyTemplateById(tpl.id)}>
                  <span className="ic">{tpl.icon}</span>
                  <h3>{t(tpl.nameKey as any)}</h3>
                  <p>{t(tpl.descKey as any)}</p>
                </button>))}
            </div>
          </div>}
          {leftTab === 'Stickers' && <div>
            <h3>{t('stickersTitle')}</h3>
            <p className="muted">{t('stickersNote')}</p>
            <div className="row">
              {STICKER_LIBRARY.map(d => (
                <button key={d.id} title={t(d.labelKey as any)} style={{ fontSize: 20 }}
                  onClick={() => addSticker(d.id)}>{d.glyph}</button>))}
            </div>
            <label className="row">{t('stkUpload')}
              <input type="file" accept="image/*" onChange={e => {
                const f = e.target.files?.[0]; if (!f) return;
                const url = URL.createObjectURL(f);
                const img = new Image(); img.src = url;
                const st = newSticker('custom', playhead, url);
                stickerImagesRef.current.set(st.id, img);
                patch({ stickers: [...ed.stickers, st] }); setSelSticker(st.id);
              }} /></label>
            <p className="muted">{t('stkPlaced', { n: ed.stickers.length })}</p>
            {ed.stickers.map(st => (
              <div key={st.id} className="list-item" style={selSticker === st.id ? { borderColor: '#ff7ac0' } : undefined}
                onClick={() => setSelSticker(st.id)}>
                <b>{st.imageUrl ? '🖼️' : st.glyph}</b> <small>{fmt(st.start)} → {fmt(st.end)}</small>
                <div className="row">
                  <label>{t('stkStart')}<input type="number" step={0.1} min={0} value={st.start.toFixed(1)} style={{ width: 64 }}
                    onChange={e => updateSticker(st.id, { start: +e.target.value })} /></label>
                  <label>{t('stkEnd')}<input type="number" step={0.1} min={0} value={st.end.toFixed(1)} style={{ width: 64 }}
                    onChange={e => updateSticker(st.id, { end: +e.target.value })} /></label>
                  <label>{t('stkScale')}<input type="range" min={0.3} max={3} step={0.1} value={st.scale}
                    onChange={e => updateSticker(st.id, { scale: +e.target.value })} /></label>
                  <label>{t('stkRotation')}<input type="range" min={-180} max={180} step={5} value={st.rotation}
                    onChange={e => updateSticker(st.id, { rotation: +e.target.value })} /></label>
                  <label>{t('stkAnimation')}<select value={st.animation}
                    onChange={e => updateSticker(st.id, { animation: e.target.value as StickerItem['animation'] })}>
                    <option value="none">{t('stkAnimNone')}</option>
                    <option value="pop">{t('stkAnimPop')}</option>
                    <option value="fade">{t('stkAnimFade')}</option>
                    <option value="slide-up">{t('stkAnimSlide')}</option>
                    <option value="bounce">{t('stkAnimBounce')}</option>
                  </select></label>
                  <button onClick={() => patch({ stickers: ed.stickers.filter(x => x.id !== st.id) })}>{t('delete')}</button>
                </div>
              </div>))}
          </div>}
          {leftTab === 'Background' && <div>
            <h3>{t('bgTitle')}</h3>
            <div className="row">
              <button className={ed.background.mode === 'none' ? 'primary' : ''}
                onClick={() => patchQuiet({ background: { ...ed.background, mode: 'none' } })}>{t('bgModeNone')}</button>
              <button className={ed.background.mode === 'chroma' ? 'primary' : ''}
                onClick={() => patchQuiet({ background: { ...ed.background, mode: 'chroma' } })}>{t('bgModeChroma')}</button>
              <button className={ed.background.mode === 'ai' ? 'primary' : ''}
                onClick={enableAiBackground}>{t('bgModeAi')}</button>
            </div>
            <p className="muted">{t('bgAiNote')}</p>
            {bgStatus && <p className="muted">{bgStatus}</p>}
            {ed.background.mode === 'chroma' && <>
              <div className="row">
                <button onClick={() => patchQuiet({ background: { ...ed.background, keyColor: '#00b140' } })}>{t('bgKeyGreen')}</button>
                <button onClick={() => patchQuiet({ background: { ...ed.background, keyColor: '#0047bb' } })}>{t('bgKeyBlue')}</button>
                <label>{t('bgKeyColor')}<input type="color" value={ed.background.keyColor}
                  onChange={e => patchQuiet({ background: { ...ed.background, keyColor: e.target.value } })} /></label>
              </div>
              <label>{t('bgTolerance')} ({Math.round(ed.background.tolerance * 100)}%)
                <input type="range" min={0.05} max={0.7} step={0.01} value={ed.background.tolerance}
                  onChange={e => patchQuiet({ background: { ...ed.background, tolerance: +e.target.value } })} /></label>
              <label>{t('bgFeather')} ({Math.round(ed.background.feather * 100)}%)
                <input type="range" min={0} max={0.5} step={0.01} value={ed.background.feather}
                  onChange={e => patchQuiet({ background: { ...ed.background, feather: +e.target.value } })} /></label>
              <label>{t('bgSpill')} ({Math.round(ed.background.spill * 100)}%)
                <input type="range" min={0} max={1} step={0.05} value={ed.background.spill}
                  onChange={e => patchQuiet({ background: { ...ed.background, spill: +e.target.value } })} /></label>
            </>}
            {ed.background.mode !== 'none' && <>
              <h4>{t('bgEdgeTitle')}</h4>
              <label>{t('bgMaskFeather')} ({Math.round(ed.background.maskFeather * 100)}%)
                <input type="range" min={0} max={1} step={0.05} value={ed.background.maskFeather}
                  onChange={e => patchQuiet({ background: { ...ed.background, maskFeather: +e.target.value } })} /></label>
              <label>{t('bgEdgeAdjust')} ({ed.background.edgeAdjust > 0 ? '+' : ''}{Math.round(ed.background.edgeAdjust * 100)}%)
                <input type="range" min={-1} max={1} step={0.05} value={ed.background.edgeAdjust}
                  onChange={e => patchQuiet({ background: { ...ed.background, edgeAdjust: +e.target.value } })} /></label>
              <label>{t('bgHairProtect')} ({Math.round(ed.background.hairProtect * 100)}%)
                <input type="range" min={0} max={1} step={0.05} value={ed.background.hairProtect}
                  onChange={e => patchQuiet({ background: { ...ed.background, hairProtect: +e.target.value } })} /></label>
              <p className="muted">{t('bgEdgeNote')}</p>
              <label>{t('bgReplacement')}
                <select value={ed.background.replacement}
                  onChange={e => patchQuiet({ background: { ...ed.background, replacement: e.target.value as BackgroundSettings['replacement'] } })}>
                  <option value="transparent">{t('bgReplTransparent')}</option>
                  <option value="color">{t('bgReplColor')}</option>
                  <option value="blur">{t('bgReplBlur')}</option>
                  <option value="image">{t('bgReplImage')}</option>
                </select></label>
              {ed.background.replacement === 'color' &&
                <label>{t('bgColor')}<input type="color" value={ed.background.bgColor}
                  onChange={e => patchQuiet({ background: { ...ed.background, bgColor: e.target.value } })} /></label>}
              {ed.background.replacement === 'image' &&
                <label className="row">{t('bgUploadImage')}
                  <input type="file" accept="image/*" onChange={e => {
                    const f = e.target.files?.[0]; if (!f) return;
                    const url = URL.createObjectURL(f);
                    const img = new Image(); img.src = url; bgImageRef.current = img;
                    patchQuiet({ background: { ...ed.background, bgImageUrl: url } });
                  }} /></label>}
              <p className="muted">{t('bgChromaNote')}</p>
            </>}
            <h4>{t('reframeTitle')}</h4>
            <p className="muted">{t('reframeNote')}</p>
            <label>{t('reframeStrength')} ({Math.round(ed.background.reframeStrength * 100)}%)
              <input type="range" min={0} max={1} step={0.05} value={ed.background.reframeStrength}
                onChange={e => patchQuiet({ background: { ...ed.background, reframeStrength: +e.target.value } })} /></label>
            <div className="row">
              <button className="primary" disabled={reframeBusy || !source} onClick={runAutoReframe}>{t('reframeRun')}</button>
              {ed.background.reframeEnabled && <button onClick={disableReframe}>{t('reframeOff')}</button>}
            </div>
            {reframeStatus && <p className="muted">{reframeStatus}</p>}
          </div>}
          {leftTab === 'Titles' && <div>
            <h3>{t('titlesTitle')}</h3>
            <p className="muted">{t('titlesNote')}</p>
            <label>{t('titleStyle')}
              <select value={titleStyleId} onChange={e => setTitleStyleId(e.target.value)}>
                {TITLE_STYLES.map(st => <option key={st.id} value={st.id}>{lang === 'zh-CN' ? st.nameZh : lang === 'fil' ? st.nameFil : st.nameEn}</option>)}
              </select></label>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {TITLE_STYLES.map(st => (
                <button key={st.id} title={lang === 'zh-CN' ? st.nameZh : lang === 'fil' ? st.nameFil : st.nameEn}
                  onClick={() => setTitleStyleId(st.id)}
                  style={{ background: st.bannerColor, color: st.highlightColor, fontWeight: 900,
                    border: titleStyleId === st.id ? '2px solid #ff7ac0' : '1px solid #2c3350',
                    textShadow: `0 1px 0 ${st.strokeColor}` }}>Aa</button>))}
            </div>
            <h4>{t('titleCandidates')}</h4>
            <div className="row">
              <button className="primary" onClick={genTitles}>{t('titleGen')}</button>
              <button onClick={() => placeTitle(t('titleNewManual'), 'manual')}>{t('titleManual')}</button>
            </div>
            <p className="muted">{t('titleAiPending')}</p>
            {titleCands.map((c, i) => <div key={i} className="list-item">
              <span className="badge">{(TITLE_TYPES.find(x => x.id === c.type) || {} as any)[lang === 'zh-CN' ? 'labelZh' : lang === 'fil' ? 'labelFil' : 'labelEn'] || c.type}</span>
              <b>{c.text}</b>
              <div className="row"><button className="primary" onClick={() => placeTitle(c.text, 'generated', c.type)}>{t('titleUse')}</button></div>
            </div>)}
            <h4>{t('titleLibrary')} ({TITLE_LIBRARY.length})</h4>
            <input value={titleQuery} placeholder={t('titleSearch')} style={{ width: '100%' }}
              onChange={e => setTitleQuery(e.target.value)} />
            <div className="chip-row">
              <button className={titleCat === 'all' ? 'on' : ''} onClick={() => setTitleCat('all')}>{t('titleAllCats')}</button>
              {[...new Set(TITLE_LIBRARY.map(x => x.category))].map(cat =>
                <button key={cat} className={titleCat === cat ? 'on' : ''} onClick={() => setTitleCat(cat)}>{titleCategoryLabel(cat, lang)}</button>)}
            </div>
            {searchTitles(titleQuery, titleCat === 'all' ? undefined : titleCat).slice(0, 60).map(item => (
              <div key={item.id} className="list-item title-card"
                style={{ background: titleStyleOf(titleStyleId).bannerColor }}
                onClick={() => placeTitle(item.text.replace('{topic}', 'Diyos'), 'library', item.type)}>
                <b style={{ color: titleStyleOf(titleStyleId).textColor,
                  textShadow: `0 2px 0 ${titleStyleOf(titleStyleId).strokeColor}` }}>{item.text}</b>
                <br /><small>{titleCategoryLabel(item.category, lang)} · {(TITLE_TYPES.find(x => x.id === item.type) || {} as any)[lang === 'zh-CN' ? 'labelZh' : lang === 'fil' ? 'labelFil' : 'labelEn'] || item.type}</small>
              </div>))}
            <h4>{t('titlePlaced')} ({ed.titles.length})</h4>
            {ed.titles.map(ti => <div key={ti.id} className="list-item">
              <textarea rows={2} style={{ width: '100%' }} value={ti.text}
                onChange={e => patch({ titles: ed.titles.map(x => x.id === ti.id ? { ...x, text: e.target.value } : x) })} />
              <div className="row">
                <select value={ti.styleId} onChange={e => patch({ titles: ed.titles.map(x => x.id === ti.id ? { ...x, styleId: e.target.value } : x) })}>
                  {TITLE_STYLES.map(st => <option key={st.id} value={st.id}>{lang === 'zh-CN' ? st.nameZh : lang === 'fil' ? st.nameFil : st.nameEn}</option>)}
                </select>
                <button onClick={() => seek(ti.start)}>▶</button>
                <button onClick={() => patch({ titles: ed.titles.filter(x => x.id !== ti.id) })}>{t('delete')}</button>
              </div>
              <div className="row">
                <label>{t('titleStart')}<input type="number" step={0.1} min={0} value={ti.start.toFixed(1)} style={{ width: 64 }}
                  onChange={e => patch({ titles: ed.titles.map(x => x.id === ti.id ? { ...x, start: +e.target.value } : x) })} /></label>
                <label>{t('titleEnd')}<input type="number" step={0.1} min={0} value={ti.end.toFixed(1)} style={{ width: 64 }}
                  onChange={e => patch({ titles: ed.titles.map(x => x.id === ti.id ? { ...x, end: +e.target.value } : x) })} /></label>
                <label>{t('titleY')}<input type="range" min={6} max={85} value={ti.yPct}
                  onChange={e => patch({ titles: ed.titles.map(x => x.id === ti.id ? { ...x, yPct: +e.target.value } : x) })} /></label>
                <label>{t('titleScale')}<input type="range" min={0.5} max={1.6} step={0.05} value={ti.scale}
                  onChange={e => patch({ titles: ed.titles.map(x => x.id === ti.id ? { ...x, scale: +e.target.value } : x) })} /></label>
              </div>
            </div>)}
          </div>}
          {leftTab === 'ASR' && <div>
            <h3>{t('asrTitle')}</h3>
            <div className="row">
              <span className="badge ok">{asr.provider === 'local' ? t('localWhisperBadge', { model: asr.localModel, device: asr.localDevice }) : t('cloudBadge', { model: asr.cloudModel })}</span>
              <button onClick={() => setView('settings')}>{t('changeInSettings')}</button>
            </div>
            <label>{t('spokenLanguage')}<select value={asr.languageMode} onChange={e => setAsr({ ...asr, languageMode: e.target.value as AsrSettings['languageMode'] })}>
              {LANGUAGE_MODES.map(m => <option key={m.id} value={m.id}>{langModeLabel(t, m.id)}</option>)}</select></label>
            <p className="muted">{langModeNote(t, asr.languageMode)}</p>
            {asr.provider === 'local' && !desktop &&
              <p className="muted"><span className="badge warn">{t('desktopRequired')}</span> {t('desktopRequiredBody')}</p>}
            <div className="row">
              <button className="primary" onClick={runTranscription} disabled={asrJob.running || !source}>
                {asrJob.running ? t('transcribing') : t('transcribeBtn')}</button>
              {asrJob.running && <button onClick={cancelTranscription}>{t('cancel')}</button>}
              <button onClick={startDictation}>{t('experimentalDictation')}</button>
            </div>
            {!source && <p className="muted">{t('importVideoFirst')}</p>}
            {(asrJob.running || asrJob.stage) && <div>
              <progress value={asrJob.pct} max={100} />
              <p className="muted">{localizeStage(t, asrJob.stage)} {asrJob.running ? t('elapsed', { pct: asrJob.pct, sec: asrElapsed }) : ''}</p>
            </div>}
            {asrJob.error && <p className="muted"><span className="badge warn">{t('asrError')}</span> {asrJob.error}</p>}
            {transcript && <div className="list-item">
              <b>{t('transcript')}</b> <span className="badge">{transcript.provider} · {transcript.model}</span>
              <span className="badge">{t('detectedLanguage', { lang: transcript.language || t('unknown') })}
                {transcript.languageProbability ? ` ${Math.round(transcript.languageProbability * 100)}%` : ''}</span>
              <span className="badge">{t('segmentsWords', { seg: transcript.segments.length, words: transcript.words.length })}</span>
              <span className="badge warn">{t('cuesNeedReview', { n: ed.cues.filter(c => c.lowConfidence).length })}</span>
              <p style={{ margin: '6px 0' }}>{transcript.text}</p>
              <div className="row">
                <button onClick={() => { setLeftTab('Subtitles'); setReviewOnly(true); }}>{t('reviewLowConf')}</button>
                <button onClick={() => download('transcript.json', new Blob([JSON.stringify(transcript, null, 2)], { type: 'application/json' }))}>{t('downloadTranscriptJson')}</button>
              </div>
            </div>}
            {suggestions.filter(x => !dismissedSug.has(x.id)).length > 0 && <div>
              <h4>{t('suggestionsTitle')}</h4>
              <p className="muted">{t('suggestionsNote')}</p>
              {suggestions.filter(x => !dismissedSug.has(x.id)).slice(0, 40).map(sug => (
                <div key={sug.id} className="list-item">
                  <span className="badge">{suggestionKindLabel(t, sug.kind)}</span> <b>{sug.text}</b> <small>{fmt(sug.start)} → {fmt(sug.end)}</small>
                  <br /><small>{suggestionReason(t, sug.kind, sug.text)}</small>
                  <div className="row">
                    <button onClick={() => auditionRange(sug.start, sug.end)}>{t('audition')}</button>
                    <button onClick={() => applySuggestionCut(sug)}>{t('applyCut')}</button>
                    <button onClick={() => setDismissedSug(prev => new Set(prev).add(sug.id))}>{t('dismiss')}</button>
                  </div>
                </div>))}
            </div>}
          </div>}
        </div>

        <div className="stage">
          <div className="frame" style={{ width: frameW, height: frameH,
            ...(ed.cardFrame ? { background: ed.cardColor, padding: '7% 6%', boxSizing: 'border-box' } : {}) }}>
            {source ? <>
              <div style={{ width: '100%', height: '100%', overflow: 'hidden',
                borderRadius: ed.cardFrame ? 22 : 0, position: 'relative',
                transform: `scale(${transform.scale}) translate(${transform.x}px, ${transform.y}px)`, ...transitionStyle,
                filter: [filterCss(ed.filter), beautyCss(ed.beauty)].filter(Boolean).join(' ') || undefined,
                opacity: fadeAlpha(ed.filter, playhead, total) }}>
                <video ref={videoRef} className="main" src={source.url} onTimeUpdate={onTimeUpdate}
                  style={ed.background.mode !== 'none' ? { opacity: 0 } : undefined}
                  onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
                  onError={() => { setPlaying(false); setPlayProblem(true);
                    setNotice(t('playError', { code: videoRef.current?.error?.code ?? '?' })); }}
                  onLoadedMetadata={e => { e.currentTarget.muted = false; e.currentTarget.volume = volume; }}
                  playsInline />
              </div>
              {ed.background.mode !== 'none' &&
                <canvas ref={bgCanvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />}
              {beautyActive(ed.beauty) && ed.beauty.smoothing > 0 &&
                <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none',
                  backdropFilter: `blur(${(ed.beauty.smoothing * 2.2).toFixed(1)}px) brightness(${(1 + ed.beauty.brighten * 0.06).toFixed(3)})`,
                  opacity: ed.beauty.smoothing * 0.65 }} />}
              {ed.filter.vignette > 0 &&
                <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none',
                  background: `radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,${(ed.filter.vignette * 0.75).toFixed(2)}) 100%)` }} />}
              {ed.stickers.filter(st => stickerActiveAt(st, playhead)).map(st => {
                const ent = stickerEntrance(st, playhead);
                return <div key={st.id} className="sticker-overlay"
                  style={{ left: `${st.x}%`, top: `${st.y + ent.dyPct}%`, opacity: ent.opacity,
                    transform: `translate(-50%,-50%) scale(${st.scale * ent.scaleMul}) rotate(${st.rotation}deg)`,
                    outline: selSticker === st.id ? '1.5px dashed #ff7ac0' : 'none' }}
                  onPointerDown={e => {
                    setSelSticker(st.id);
                    const frame = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
                    const move = (ev: PointerEvent) => updateSticker(st.id, {
                      x: Math.min(98, Math.max(2, (ev.clientX - frame.left) / frame.width * 100)),
                      y: Math.min(98, Math.max(2, (ev.clientY - frame.top) / frame.height * 100)),
                    });
                    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
                    window.addEventListener('pointermove', move);
                    window.addEventListener('pointerup', up);
                  }}>
                  {st.imageUrl ? <img src={st.imageUrl} alt="" style={{ width: 72, height: 72, objectFit: 'contain' }} />
                    : <span style={{ fontSize: 54, lineHeight: 1 }}>{st.glyph}</span>}
                </div>;
              })}
              {(() => { const pip = media.find(m => m.id === pipId); return pip ? (pip.kind === 'image'
                ? <img className="pip" src={pip.url} alt="" /> : <video className="pip" src={pip.url} autoPlay muted loop />) : null; })()}
              {activeBroll && brollImageUrl(activeBroll) && (activeBroll.layout === 'full'
                ? <img src={brollImageUrl(activeBroll)} alt={activeBroll.label}
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
                : activeBroll.layout === 'card'
                ? <img src={brollImageUrl(activeBroll)} alt={activeBroll.label}
                    style={{ position: 'absolute', left: '6%', right: '6%', top: '5%', height: '52%',
                      width: '88%', objectFit: 'cover', borderRadius: 22,
                      border: `10px solid ${ed.cardColor}`, boxSizing: 'border-box' }} />
                : <img src={brollImageUrl(activeBroll)} alt={activeBroll.label}
                    style={{ position: 'absolute', left: 0, right: 0, top: 0, height: '40%',
                      width: '100%', objectFit: 'cover', borderBottom: '3px solid rgba(255,255,255,.85)' }} />)}
              {activeCue && (() => {
                const preset = activeCue.style === 'emphasis' ? SUBTITLE_PRESETS.emphasis
                  : (activeCue.style === 'viral' || ed.subStyle === 'viral') ? SUBTITLE_PRESETS.viral : null;
                return <div className="subtitle" style={preset
                  ? { bottom: `${preset.bottomPct}%`, fontSize: preset.sizePx, color: preset.color,
                      fontFamily: preset.fontFamily, fontWeight: preset.fontWeight,
                      WebkitTextStroke: `${preset.strokeWidth}px ${preset.stroke}`,
                      paintOrder: 'stroke fill', textShadow: '0 3px 8px rgba(0,0,0,.8)' } as React.CSSProperties
                  : { bottom: `${ed.subBottom}%`, fontSize: ed.subSize, color: ed.subColor }}>{renderActiveCue()}</div>;
              })()}
              {activeTitle && (() => { const st = titleStyleOf(activeTitle.styleId); return (
                <div className="title-overlay" style={{ top: `${activeTitle.yPct}%`,
                  fontSize: Math.round(30 * activeTitle.scale) }}>
                  <div style={{ display: 'inline-block', maxWidth: '94%', padding: '8px 14px',
                    borderRadius: st.decoration === 'cloud' ? 28 : 12,
                    background: st.decoration === 'plain' ? 'transparent'
                      : st.decoration === 'flame' ? `linear-gradient(180deg,#7a1a05,${st.bannerColor})`
                      : st.decoration === 'cloud' ? `radial-gradient(ellipse at 50% 40%, #ffffff55, ${st.bannerColor})`
                      : st.bannerColor,
                    boxShadow: '0 4px 18px rgba(0,0,0,.45)' }}>
                    {st.decoration === 'bible' && <span>📖 </span>}
                    {splitTitleLines(activeTitle.text).map((line, li) => (
                      <span key={li} className="tl-line">
                        {titleTokens(line).map((tk, i) => (
                          <span key={i} style={{ color: tk.emphasis ? st.highlightColor : st.textColor,
                            WebkitTextStroke: `1.5px ${st.strokeColor}`, paintOrder: 'stroke fill',
                            textShadow: '0 3px 8px rgba(0,0,0,.8)' } as React.CSSProperties}>{tk.word} </span>))}
                      </span>))}
                  </div>
                </div>); })()}
            </> : <div style={{ padding: 30, textAlign: 'center' }} className="muted">
              <p style={{ fontSize: 40 }}>🎬</p><p>{t('importToBegin')}<br />{t('shareProject')}</p>
              <input type="file" accept="video/*" onChange={e => e.target.files?.[0] && importVideo(e.target.files[0])} /></div>}
          </div>
          <div className="controls">
            <button onClick={() => seek(0)}>⏮</button>
            <button className="primary" onClick={togglePlay} disabled={!source}>{playing ? t('pauseBtn') : t('playBtn')}</button>
            <span>{fmt(playhead)} / {fmt(total)}</span>
            <input type="range" className="scrub-slider" min={0} max={Math.max(0.1, total)} step={0.05} value={playhead} style={{ width: 220 }}
              onChange={e => scrubSeek(+e.target.value)}
              onPointerUp={e => scrubSeek(+(e.target as HTMLInputElement).value, true)} />
            <label>{t('volume')}<input type="range" min={0} max={1} step={0.05} value={volume}
              onChange={e => { setVolume(+e.target.value); if (videoRef.current) { videoRef.current.muted = false; videoRef.current.volume = +e.target.value; } }} /></label>
            {playProblem && desktop?.transcodePreview &&
              <button className="primary" onClick={transcodeFix}>{t('transcodeFixBtn')}</button>}
            <span className="row" style={{ margin: 0 }} role="group" aria-label={t('reviewSpeed', { v: playbackRate })}>
              {REVIEW_SPEEDS.map(r =>
                <button key={r} className={playbackRate === r ? 'primary' : ''}
                  onClick={() => setRate(r)}>{r}×</button>)}
            </span>
            <button className={previewCut ? 'primary' : ''} onClick={() => setPreviewCut(!previewCut)}>
              {previewCut ? t('previewCutOn') : t('previewCutOff')}</button>
            {!reviewMode
              ? <button className="primary" disabled={!source} onClick={() => enterReview()}>🎬 {t('reviewEnter')}</button>
              : <button onClick={exitReview}>{t('reviewExit')}</button>}
            <button onClick={() => videoRef.current?.requestFullscreen?.()}>{t('fullscreen')}</button>
            {(['9:16', '16:9', '1:1'] as Aspect[]).map(a =>
              <button key={a} className={ed.aspect === a ? 'primary' : ''} onClick={() => patch({ aspect: a })}>{a}</button>)}
          </div>
          {source && !ed.cues.length && !transcript && (
            <div className="qikou-card" style={{ maxWidth: 640, margin: '8px auto' }}>
              <b>{t('asrPromptTitle')}</b>
              <p className="muted" style={{ margin: '4px 0' }}>{t('asrPromptBody')}</p>
              <div className="row">
                <label>{t('spokenLanguage')}<select value={asr.languageMode}
                  onChange={e => setAsr({ ...asr, languageMode: e.target.value as AsrSettings['languageMode'] })}>
                  {LANGUAGE_MODES.map(m => <option key={m.id} value={m.id}>{langModeLabel(t, m.id)}</option>)}</select></label>
                <button className="qikou-primary" disabled={asrJob.running}
                  onClick={() => void runTranscription()}>
                  {asrJob.running ? `${t('transcribing')} ${asrJob.pct}%` : t('asrPromptBtn')}</button>
              </div>
              {asrJob.running && <progress value={asrJob.pct} max={100} style={{ width: '100%' }} />}
              {asrJob.error && <p className="draft-dirty">{asrJob.error}</p>}
            </div>)}
          {transcript?.words?.length ? (
            <p className="muted" style={{ textAlign: 'center' }}>
              {t('asrWordTimesReady', { n: transcript.words.length })}</p>) : null}
          {reviewMode && (() => {
            const sum = reviewSummary(reviewSegs);
            const curIdx = reviewIndexAt(reviewSegs, sourceTime);
            const cur = curIdx >= 0 ? reviewSegs[curIdx] : null;
            return (
              <div className="qikou-card" style={{ maxWidth: 760, margin: '8px auto' }}>
                <b>{t('reviewTitle')}</b>{' '}
                <span className="badge">{t('reviewSpeed', { v: playbackRate })}</span>{' '}
                {cur && <span className="badge">{t('reviewSegment', { n: cur.index + 1, total: reviewSegs.length })} · {fmt(cur.start)}–{fmt(cur.end)}</span>}
                <p className="muted" style={{ margin: '4px 0' }}>{t('reviewNote')}</p>
                <p className="muted" style={{ margin: '4px 0' }}>
                  {t('reviewSummary', { pass: sum.pass, fail: sum.fail, pending: sum.pending, total: sum.total })}
                  {sum.allPassed ? ` ${t('reviewAllPass')}` : ''}</p>
                <div className="row">
                  {REVIEW_SPEEDS.map(r =>
                    <button key={r} className={playbackRate === r ? 'primary' : ''}
                      onClick={() => setRate(r)}>{r}×</button>)}
                </div>
                <div className="row">
                  <button className="qikou-primary" disabled={!cur} onClick={() => reviewVerdict('pass')}>{t('reviewPass')}</button>
                  <button disabled={!cur} onClick={() => reviewVerdict('fail')}>{t('reviewFail')}</button>
                  <button onClick={() => { undo(); }}>{t('reviewUndoCut')}</button>
                  {reviewBatchId && <button onClick={() => {
                    const items = batchItemsRef.current;
                    const at = items.findIndex(i => i.id === reviewBatchId);
                    const nextItem = items.slice(at + 1).find(i => i.kept.length || i.duration);
                    if (nextItem) { openBatchInEditor(nextItem); setTimeout(() => enterReview(nextItem.id), 600); }
                  }}>{t('reviewNextBatch')}</button>}
                  <button onClick={exitReview}>{t('reviewExit')}</button>
                </div>
                <div className="row" style={{ flexWrap: 'wrap' }}>
                  {reviewSegs.map(seg => (
                    <button key={seg.index}
                      className={cur?.index === seg.index ? 'primary' : ''}
                      style={seg.verdict === 'pass' ? { borderColor: '#2a8a5a' }
                        : seg.verdict === 'fail' ? { borderColor: '#c0392b' } : undefined}
                      onClick={() => { if (videoRef.current) { fadeJump(); videoRef.current.currentTime = seg.start; void safePlay(); } }}>
                      {seg.index + 1}. {fmt(seg.start)}–{fmt(seg.end)}
                      {seg.verdict === 'pass' ? ' ✅' : seg.verdict === 'fail' ? ' ❌' : ''}</button>))}
                </div>
              </div>);
          })()}
          {notice && <p className="muted" style={{ maxWidth: 640, textAlign: 'center' }}>{notice}</p>}
          {busy && <p className="muted">{busy}</p>}
        </div>

        <div className="panel right">
          <div className="tabs">{([['Quick', t('tabQuick')], ['Silence', t('tabSilence')], ['Effects', t('tabEffects')], ['Audio', t('tabAudio')], ['Keyframes', t('tabKeyframes')], ['Clip', t('tabClip')], ['Export', t('tabExport')]] as [string, string][]).map(([id, label]) =>
            <button key={id} className={rightTab === id ? 'on' : ''} onClick={() => setRightTab(id)}>{label}</button>)}</div>
          {rightTab === 'Quick' && <div>
            <h4>{t('cutFx')}</h4>
            <label className="row" style={{ flexDirection: 'row', alignItems: 'center' }}>
              <input type="checkbox" checked={quickDraft.cutFx}
                onChange={e => setQuickDraft(d => ({ ...d, cutFx: e.target.checked }))} />
              {t('cutFx')}</label>
            <div className="row">
              <button onClick={() => { commit(applyCutFx()); setNotice(t('cutFxDone', { n: Math.max(0, ed.clips.length - 1) })); }}
                disabled={ed.clips.length < 2}>{t('cutFxApply')}</button>
            </div>
            <label className="row" style={{ flexDirection: 'row', alignItems: 'center' }}>
              <input type="checkbox" checked={ed.cardFrame}
                onChange={e => patch({ cardFrame: e.target.checked })} />
              {t('cardFrameOn')}
              <input type="color" value={ed.cardColor} title={t('cardColor')}
                onChange={e => patchQuiet({ cardColor: e.target.value })} /></label>
            <h4>{t('brollTitle')}</h4>
            <p className="muted">{t('brollPlanNote')}</p>
            <div className="row">
              <button onClick={makeBrollPlan} disabled={!ed.cues.length}>{t('brollPlan')}</button>
              {brollPlan.length > 0 && <button className="primary" onClick={() => applyBrollPlan()}>{t('brollApplyAll')} ({brollPlan.length})</button>}
            </div>
            {brollPlan.map(b => <div key={b.id} className="list-item">
              <b>{b.label}</b> <span className="badge">{b.theme}</span>{' '}
              <small>{fmt(b.start)} → {fmt(b.end)} · {b.layout === 'split' ? t('brollLayoutSplit') : t('brollLayoutFull')}</small>
              <br /><small className="muted">{b.lineText}</small>
              <div className="row">
                <button onClick={() => seek(b.start)}>▶</button>
                <button onClick={() => setBrollPlan(prev => prev.map(x => x.id === b.id
                  ? { ...x, layout: x.layout === 'split' ? 'full' : x.layout === 'full' ? 'card' : 'split' } : x))}>
                  {b.layout === 'split' ? t('brollLayoutSplit') : b.layout === 'full' ? t('brollLayoutFull') : t('brollLayoutCard')}</button>
                <button onClick={() => applyBrollPlan([b])}>{t('sceneInsertSplit')}</button>
                <button disabled={imgGenBusy === b.id} onClick={() => generateAiForBroll(b, true)}>{t('imgGenGenerate')}</button>
                <button onClick={() => setBrollPlan(prev => prev.filter(x => x.id !== b.id))}>{t('delete')}</button>
              </div>
              {b.imageUrl && <img src={b.imageUrl} alt="" style={{ width: '100%', borderRadius: 6 }} />}
            </div>)}
            {!imgGen.enabled && <p className="muted">{t('imgGenPending')}</p>}
            <h3>{t('quickEdit')}</h3>
            <p className="muted">{t('quickBody')}</p>
            <h4>{t('quickStep1')}</h4>
            <div className="row">{(['gentle', 'standard', 'strong'] as const).map(k =>
              <button key={k} className={qikouDraft.minPauseSec === QIKOU_PRESETS[k].minPauseSec ? 'primary' : ''}
                onClick={() => setQikou(QIKOU_PRESETS[k])}>{t(k === 'gentle' ? 'qikouPresetGentle' : k === 'standard' ? 'qikouPresetStandard' : 'qikouPresetStrong')}</button>)}</div>
            {qikouPreviewBox}
            <div className="row"><button onClick={analyzeQikouRun}>{t('analyzeSilences')}</button>
              <button className="primary" onClick={applyQikou} disabled={!source}>{t('qikouApply')}</button>
              {qikouApplied && <button onClick={() => { undo(); setQikouApplied(false); }}>{t('undo')}</button>}</div>
            {qikouAnalysis && qikouAnalysis.silence.length <= 2 && <p className="muted">{t('qikouFewHint')}</p>}
            <h4>{t('quickStep2')}</h4>
            <div className="row">{([[t('tplBoldYellow'), '#ffe600', 36], [t('tplCleanWhite'), '#ffffff', 28], [t('tplNeonPink'), '#ff7ac0', 34]] as [string, string, number][]).map(([n, c, sz]) =>
              <button key={n} className={quickDraft.subColor === c && quickDraft.subSize === sz ? 'primary' : ''}
                onClick={() => setQuickDraft(d => ({ ...d, subColor: c, subSize: sz }))}>{n}</button>)}</div>
            <p className="muted">{t('quickAsrNote')}</p>
            <button onClick={() => setLeftTab('ASR')}>{t('openAsrTab')}</button>
            <h4>{t('quickStep3')}</h4>
            <label className="row" style={{ flexDirection: 'row', alignItems: 'center' }}>
              <input type="checkbox" checked={quickDraft.dynZoomEnabled}
                onChange={e => setQuickDraft(d => ({ ...d, dynZoomEnabled: e.target.checked }))} />
              {t('dynZoomOn')}</label>
            <label>{t('dynZoomIntensity')} {quickDraft.dynZoomIntensity.toFixed(1)}×
              <input type="range" min={0.5} max={1.5} step={0.1} value={quickDraft.dynZoomIntensity}
                onChange={e => setQuickDraft(d => ({ ...d, dynZoomIntensity: +e.target.value }))} /></label>
            <div className="draft-box">
              {quickDirty
                ? <p className="draft-dirty">{t('draftDirty')}</p>
                : quickApplied ? <p className="draft-applied">{t('quickApplied')}</p> : null}
              <div className="row">
                <button className="qikou-primary" onClick={applyQuick} disabled={!source}>{t('quickApply')}</button>
                {quickApplied && <button onClick={() => { undo(); setQuickApplied(null); }}>{t('undo')}</button>}
              </div>
            </div>
            <h4>{t('quickStep4')}</h4>
            <button className="primary" onClick={() => setRightTab('Export')}>{t('goExport')}</button>
          </div>}
          {rightTab === 'Silence' && <div>
            {!qikouOpen && <button className="primary" onClick={() => setQikouOpen(true)}>{t('qikouOpen')}</button>}
            <div className="qikou-card">
              <h3 style={{ margin: '0 0 4px' }}>{t('adaptiveTitle')}</h3>
              <p className="muted">{t('adaptiveNote')}</p>
              <div className="row">
                <button className="primary" onClick={runAdaptive} disabled={!source}>{t('adaptiveRun')}</button>
                {adaptive && <button className="qikou-primary" onClick={applyAdaptiveRec}>{t('adaptiveApply')}</button>}
              </div>
              {asrJob.running && <div>
                <progress value={asrJob.pct} max={100} style={{ width: '100%' }} />
                <p className="muted">{t('adaptiveAutoAsr')} {asrJob.pct}%</p></div>}
              {adaptive && <>
                {adaptive.speech.wordCount > 0
                  ? <p className="muted">{t('adaptiveDetail', {
                      wpm: Math.round(adaptive.speech.wpm),
                      cpm: Math.round(adaptive.speech.charsPerSec * 60),
                      sps: adaptive.speech.syllablesPerSec.toFixed(1),
                      sp: adaptive.speech.sentencePauseMedian.toFixed(2),
                      ip: adaptive.speech.intraPauseMedian.toFixed(2),
                      pm: adaptive.speech.pauseMedian.toFixed(2),
                      p90: adaptive.speech.pauseP90.toFixed(2),
                      tone: t(adaptive.tone.intensity === 'strong' ? 'toneStrong' : adaptive.tone.intensity === 'soft' ? 'toneSoft' : 'toneNormal'),
                      dyn: adaptive.tone.dynamicRangeDb.toFixed(0),
                      drop: adaptive.tone.sentenceEndDropDb.toFixed(1) })}</p>
                  : adaptive.energy && <p className="muted">{t('adaptiveEnergyEstimate', {
                      onsets: adaptive.energy.onsetsPerMin,
                      voiced: Math.round(adaptive.energy.voicedRatio * 100),
                      pauses: adaptive.energy.pauseCount,
                      pauseMed: adaptive.energy.pauseMedianSec.toFixed(2) })}</p>}
                <p className="muted">{t('adaptiveRecommend', {
                  min: adaptive.rec.minPauseSec.toFixed(2), pad: adaptive.rec.breathingPaddingSec.toFixed(2),
                  sens: adaptive.rec.noiseSensitivity })}</p>
                <p className="muted">{t('adaptiveReasons', { reasons: adaptiveReasonText(adaptive.rec.reasons) })}</p>
              </>}
            </div>
            <div className="qikou-card">
              <h3 style={{ margin: '0 0 4px' }}>{t('retakeTitle')}</h3>
              <p className="muted">{t('retakeNote')}</p>
              <div className="row">
                <button className="primary" disabled={!source} onClick={runRetakeDetect}>{t('retakeDetect')}</button>
                {!ed.cues.length && !transcript &&
                  <button className="qikou-primary" disabled={asrJob.running || !source}
                    onClick={async () => { const tr = await runTranscription(); if (tr) setTimeout(runRetakeDetect, 50); }}>
                    {asrJob.running ? `${t('transcribing')} ${asrJob.pct}%` : t('retakeGoAsr')}</button>}
              </div>
              {retakeInterpolated && retakes.length > 0 && <p className="muted">{t('retakeInterpolated')}</p>}
              {retakeRan && retakes.length === 0 && <p className="muted">
                {ed.cues.length || transcript ? t('retakeNone') : t('retakeNeedAsr')}</p>}
              {retakes.map(r => (
                <div key={r.id} className="list-item">
                  <label className="row" style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                    <input type="checkbox" checked={retakeChecked.has(r.id)} style={{ marginTop: 3 }}
                      onChange={e => setRetakeChecked(prev => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(r.id); else next.delete(r.id);
                        return next;
                      })} />
                    <span>
                      <span className="badge warn">{retakeKindLabel(r.kind)}</span>{' '}
                      <small>{fmt(r.start)} → {fmt(r.end)}（{(r.end - r.start).toFixed(1)}s）</small><br />
                      <span style={{ textDecoration: 'line-through', opacity: 0.75 }}>
                        {t('retakeDelete')}：{r.deleteText}</span><br />
                      <span>{t('retakeKeep')}：{r.keepText}</span>
                    </span>
                  </label>
                  <div className="row">
                    <button onClick={() => {
                      const tl = sourceToTimeline(Math.max(0, r.start - 0.6));
                      if (tl !== null) { seek(tl); void safePlay(); }
                      else if (videoRef.current) { videoRef.current.currentTime = Math.max(0, r.start - 0.6); void safePlay(); }
                    }}>▶ {t('auditionPlain')}</button>
                  </div>
                </div>))}
              {retakes.length > 0 && (
                <div className="draft-box">
                  <button className="qikou-primary" disabled={!retakeChecked.size} onClick={applyRetakes}>
                    {t('retakeApply', { n: retakeChecked.size })}</button>
                </div>)}
            </div>
            {qikouOpen && <div className="qikou-card">
              <div className="qikou-head"><span className="qikou-scissors">✂️</span>
                <div><h3 style={{ margin: 0 }}>{t('qikouTitle')}</h3>
                <p className="muted" style={{ margin: '4px 0 0' }}>{t('qikouSubtitle')}</p></div>
              </div>
              {([
                { label: t('qikouMinPause'), hint: t('qikouMinPauseHint'), value: qikouDraft.minPauseSec,
                  display: t('qikouSeconds', { v: qikouDraft.minPauseSec.toFixed(2) }),
                  min: 0.2, max: 2.5, step: 0.05, def: 0.8,
                  set: (v: number) => setQikou({ minPauseSec: v }) },
                { label: t('qikouPadding'), hint: t('qikouPaddingHint'), value: qikouDraft.breathingPaddingSec,
                  display: t('qikouSeconds', { v: qikouDraft.breathingPaddingSec.toFixed(2) }),
                  min: 0, max: 0.6, step: 0.01, def: 0.15,
                  set: (v: number) => setQikou({ breathingPaddingSec: v }) },
                { label: t('qikouSensitivity'), hint: t('qikouSensitivityHint'), value: qikouDraft.noiseSensitivity,
                  display: `${qikouDraft.noiseSensitivity}%`,
                  min: 0, max: 100, step: 1, def: 65,
                  set: (v: number) => setQikou({ noiseSensitivity: v }) },
              ]).map(row => (
                <div key={row.label} className="qikou-row">
                  <div className="qikou-row-head"><span>{row.label}</span><b>{row.display}</b></div>
                  <div className="qikou-slider">
                    <button aria-label="-" onClick={() => row.set(Math.max(row.min, +(row.value - row.step).toFixed(3)))}>−</button>
                    <input type="range" min={row.min} max={row.max} step={row.step} value={row.value}
                      onChange={e => row.set(+e.target.value)} />
                    <input type="number" min={row.min} max={row.max} step={row.step} value={row.value}
                      style={{ width: 72 }} aria-label={row.label}
                      onChange={e => { const v = +e.target.value; if (Number.isFinite(v)) row.set(Math.max(row.min, Math.min(row.max, v))); }} />
                    <button aria-label="+" onClick={() => row.set(Math.min(row.max, +(row.value + row.step).toFixed(3)))}>+</button>
                    <button title={t('qikouReset')} onClick={() => row.set(row.def)}>↺</button>
                  </div>
                  <p className="muted qikou-hint">{row.hint}</p>
                </div>))}
              <div className="row">{(['gentle', 'standard', 'strong'] as const).map(k =>
                <button key={k} className={qikouDraft.minPauseSec === QIKOU_PRESETS[k].minPauseSec ? 'primary' : ''}
                  onClick={() => setQikou(QIKOU_PRESETS[k])}>{t(k === 'gentle' ? 'qikouPresetGentle' : k === 'standard' ? 'qikouPresetStandard' : 'qikouPresetStrong')}</button>)}</div>
              {/* v0.7.4: 应用裁切 bar directly under the manual sliders/presets,
                  sticky so it is never below the fold of the narrow panel. */}
              <div className="qikou-apply-bar">
                {qikouPreviewBox}
                <div className="row" style={{ marginTop: 6 }}>
                  <button className={`qikou-primary${qikouDirty ? ' qikou-apply-dirty' : ''}`} onClick={applyQikou} disabled={!source}>✂️ {t('qikouApply')}</button>
                  {qikouApplied && <button onClick={() => { undo(); setQikouApplied(false); }}>{t('undo')}</button>}
                </div>
              </div>
              <label className="row" style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                <input type="checkbox" checked={qikouDraft.syncSubtitleGaps} style={{ marginTop: 3 }}
                  onChange={e => setQikou({ syncSubtitleGaps: e.target.checked })} />
                <span>{t('qikouSyncSubs')}<br /><small className="muted">{t('qikouSyncSubsHint')}</small></span>
              </label>
              <details className="qikou-davinci" open={qikouDraft.davinciEnabled}
                onToggle={e => setQikou({ davinciEnabled: (e.target as HTMLDetailsElement).open })}>
                <summary>{t('qikouDavinci')}</summary>
                <p className="muted">{t('qikouDavinciHint')}</p>
                <div className="row">
                  <label>{t('qikouThresholdDb')}
                    <input type="number" step={1} min={-70} max={-10} style={{ width: 84 }}
                      value={qikouDraft.thresholdDbOverride ?? ''} placeholder="—"
                      onChange={e => setQikou({ thresholdDbOverride: e.target.value === '' ? null : +e.target.value })} /></label>
                  <label>{t('qikouPreFrames')}
                    <input type="number" step={1} min={0} max={120} style={{ width: 84 }}
                      value={qikouDraft.preRollFrames ?? ''} placeholder="—"
                      onChange={e => setQikou({ preRollFrames: e.target.value === '' ? null : +e.target.value })} /></label>
                  <label>{t('qikouPostFrames')}
                    <input type="number" step={1} min={0} max={120} style={{ width: 84 }}
                      value={qikouDraft.postRollFrames ?? ''} placeholder="—"
                      onChange={e => setQikou({ postRollFrames: e.target.value === '' ? null : +e.target.value })} /></label>
                  <label>{t('qikouMinClipFrames')}
                    <input type="number" step={1} min={0} max={300} style={{ width: 84 }}
                      value={qikouDraft.minClipFrames ?? ''} placeholder="—"
                      onChange={e => setQikou({ minClipFrames: e.target.value === '' ? null : +e.target.value })} /></label>
                  <label>{t('qikouFps')}
                    <input type="number" step={1} min={12} max={120} style={{ width: 84 }}
                      value={qikouDraft.fps}
                      onChange={e => setQikou({ fps: +e.target.value || 30 })} /></label>
                </div>
              </details>
              {qikouAnalysis && qikouAnalysis.silence.length <= 2 && <p className="muted">{t('qikouFewHint')}</p>}
              <div className="qikou-footer">
                <button onClick={() => setQikouOpen(false)}>{t('qikouClose')}</button>
                <span style={{ flex: 1 }} />
                {qikouApplied && <button onClick={() => { undo(); setQikouApplied(false); }}>{t('undo')}</button>}
                <button onClick={analyzeQikouRun}>{t('qikouReanalyze')}</button>
                <button className={`qikou-primary${qikouDirty ? ' qikou-apply-dirty' : ''}`} onClick={applyQikou} disabled={!source}>✂️ {t('qikouApply')}</button>
              </div>
            </div>}
            <h3>{t('silenceTitle')}</h3>
            <p className="muted">{t('silenceBody')}</p>
            <div className="row">{Object.entries(PRESETS).map(([k, p]) =>
              <button key={k} title={presetDesc(t, k)} onClick={() => setSilParams({ thresholdDb: p.thresholdDb, minSilence: p.minSilence, prePadding: p.prePadding, postPadding: p.postPadding })}>{presetLabel(t, k)}</button>)}</div>
            <label>{t('thresholdLabel', { db: silParams.thresholdDb })}<input type="range" min={-60} max={-20} step={1} value={silParams.thresholdDb}
              onChange={e => setSilParams({ ...silParams, thresholdDb: +e.target.value })} /></label>
            <label>{t('minSilenceLabel', { sec: silParams.minSilence.toFixed(2) })}<input type="range" min={0.15} max={2} step={0.05} value={silParams.minSilence}
              onChange={e => setSilParams({ ...silParams, minSilence: +e.target.value })} /></label>
            <label>{t('prePaddingLabel', { sec: silParams.prePadding.toFixed(2) })}<input type="range" min={0} max={0.6} step={0.01} value={silParams.prePadding}
              onChange={e => setSilParams({ ...silParams, prePadding: +e.target.value })} /></label>
            <label>{t('postPaddingLabel', { sec: silParams.postPadding.toFixed(2) })}<input type="range" min={0} max={0.6} step={0.01} value={silParams.postPadding}
              onChange={e => setSilParams({ ...silParams, postPadding: +e.target.value })} /></label>
            <div className="row"><button className="primary" onClick={analyzeSilence}>{t('oneClickAnalyze')}</button>
              <button onClick={applySilenceCuts} disabled={!silResult}>{t('applyCuts')}</button>
              <button onClick={undo}>{t('undoPlain')}</button></div>
            <label className="row" style={{ flexDirection: 'row', alignItems: 'center' }}>
              <input type="checkbox" checked={skipRemoved} onChange={e => setSkipRemoved(e.target.checked)} />
              {t('skipRemoved')}</label>
            <label className="row" style={{ flexDirection: 'row', alignItems: 'center' }}>
              <input type="checkbox" checked={protectEndings} onChange={e => setProtectEndings(e.target.checked)} />
              {t('protectEndings')}</label>
            {protectEndings && !transcript && <p className="muted">{t('protectNote')}</p>}
            {silResult && <div><p className="muted">{t('silenceStats', { n: silResult.silence.length })} <b>{savedSec.toFixed(1)}s</b></p>
              {silResult.silence.slice(0, 30).map((s, i) => <div key={i} className="list-item">
                🔇 {fmt(s.start)} → {fmt(s.end)} <small>({(s.end - s.start).toFixed(2)}s)</small>
                <button style={{ float: 'right' }} onClick={() => { if (videoRef.current) { videoRef.current.currentTime = Math.max(0, s.start - 1); videoRef.current.play(); } }}>{t('auditionPlain')}</button></div>)}</div>}
            <p className="muted">{t('silenceFooter')}</p>
          </div>}
          {rightTab === 'Effects' && <div>
            <h3>{t('effectsTitle')}</h3>
            <label>{t('filterPreset')}
              <select value={ed.filter.preset}
                onChange={e => patchQuiet({ filter: applyFilterPreset(ed.filter, e.target.value) })}>
                {([['none', t('fpNone')], ['clean', t('fpClean')], ['vivid', t('fpVivid')], ['warm', t('fpWarm')],
                  ['cool', t('fpCool')], ['mono', t('fpMono')], ['cinematic', t('fpCinematic')], ['soft', t('fpSoft')]] as [string, string][])
                  .map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select></label>
            {([
              ['brightness', t('fxBrightness'), 0.5, 1.5, 0.01],
              ['contrast', t('fxContrast'), 0.5, 1.5, 0.01],
              ['saturation', t('fxSaturation'), 0, 2, 0.01],
              ['temperature', t('fxTemperature'), -50, 50, 1],
              ['sharpness', t('fxSharpness'), -50, 50, 1],
              ['vignette', t('fxVignette'), 0, 1, 0.05],
              ['fadeIn', t('fxFadeIn'), 0, 3, 0.1],
              ['fadeOut', t('fxFadeOut'), 0, 3, 0.1],
            ] as [keyof FilterSettings, string, number, number, number][]).map(([key, label, min, max, step]) => (
              <label key={key}>{label} ({typeof ed.filter[key] === 'number' ? (ed.filter[key] as number).toFixed(step < 1 ? 2 : 0) : ed.filter[key]})
                <input type="range" min={min} max={max} step={step} value={ed.filter[key] as number}
                  onChange={e => patchQuiet({ filter: { ...ed.filter, [key]: +e.target.value, preset: 'custom' } })} /></label>))}
            <p className="muted">{t('effectsNote')}</p>
            <h4>{t('beautyTitle')}</h4>
            <p className="muted">{t('beautyNote')}</p>
            <label className="row" style={{ flexDirection: 'row', alignItems: 'center' }}>
              <input type="checkbox" checked={ed.beauty.enabled}
                onChange={e => patchQuiet({ beauty: { ...ed.beauty, enabled: e.target.checked } })} />
              {t('beautyBeforeAfter')}</label>
            {([
              ['smoothing', t('beautySmoothing')],
              ['brighten', t('beautyBrighten')],
              ['warm', t('beautyWarm')],
              ['glow', t('beautyGlow')],
            ] as [keyof BeautySettings, string][]).map(([key, label]) => (
              <label key={key}>{label} ({Math.round((ed.beauty[key] as number) * 100)}%)
                <input type="range" min={0} max={1} step={0.05} value={ed.beauty[key] as number}
                  onChange={e => patchQuiet({ beauty: { ...ed.beauty, [key]: +e.target.value } })} /></label>))}
          </div>}
          {rightTab === 'Audio' && <div>
            <h3>{t('denoiseTitle')}</h3>
            <p className="muted">{t('denoiseNote')}</p>
            <div className="row">{(['light', 'standard', 'strong'] as const).map(lv =>
              <button key={lv} className={audioDraft.denoiseLevel === lv ? 'primary' : ''}
                onClick={() => setAudioFx({ denoiseLevel: lv,
                  denoiseStrength: lv === 'light' ? 30 : lv === 'strong' ? 90 : 60 })}>
                {t(lv === 'light' ? 'denoiseLight' : lv === 'strong' ? 'denoiseStrong' : 'denoiseStandard')}</button>)}</div>
            <label>{t('denoiseStrength')} ({audioDraft.denoiseStrength}%)
              <input type="range" min={0} max={100} step={1} value={audioDraft.denoiseStrength}
                onChange={e => setAudioFx({ denoiseStrength: +e.target.value })} /></label>
            <div className="row">
              <button className={abMode === 'original' ? 'primary' : ''} onClick={() => setAb('original')}>{t('denoiseABOriginal')}</button>
              <button className={abMode === 'processed' ? 'primary' : ''} onClick={() => setAb('processed')}>{t('denoiseABProcessed')}</button>
              {desktopBridge()?.denoisePreview &&
                <button disabled={!source || denoiseRendering} onClick={() => void renderDenoisePreview()}>
                  {denoiseRendering ? t('denoiseRendering') : t('denoiseRenderPreview')}</button>}
            </div>
            <p className="muted">{t('denoiseAbNote')}</p>
            {(() => {
              const st = estimatedDenoiseStats();
              if (!st || !source) return null;
              const f = (n: number) => n.toFixed(1);
              const delta = st.after.noiseDb - st.before.noiseDb;
              return <p className="muted">{t('denoiseStats', {
                noiseBefore: f(st.before.noiseDb), noiseAfter: f(st.after.noiseDb),
                noiseDelta: `${delta <= 0 ? '−' : '+'}${Math.abs(delta).toFixed(1)} dB`,
                loudBefore: f(st.before.loudDb), loudAfter: f(st.after.loudDb),
                meanBefore: f(st.before.meanDb), meanAfter: f(st.after.meanDb),
              })}{st.measured ? '' : ` ${t('denoiseStatsEstimate')}`}</p>;
            })()}
            <label className="row" style={{ flexDirection: 'row', alignItems: 'center' }}>
              <input type="checkbox" checked={audioDraft.volumeStabilize}
                onChange={e => setAudioFx({ volumeStabilize: e.target.checked })} />
              {t('volumeStabilize')}</label>
            <p className="muted">{t('volumeStabilizeNote')}</p>
            {(() => {
              const st = estimatedDenoiseStats();
              if (!st || !source) return null;
              return <p className="muted">{t('volumeSpread', {
                before: st.before.spreadDb.toFixed(1),
                after: st.after.spreadDb.toFixed(1),
              })}{st.measured ? '' : ` ${t('denoiseStatsEstimate')}`}</p>;
            })()}
            <div className="draft-box">
              {audioDirty
                ? <p className="draft-dirty">{t('draftDirty')}</p>
                : ed.audioFx.enabled ? <p className="draft-applied">{t('denoiseAppliedState')}</p> : null}
              <div className="row">
                <button className="qikou-primary" onClick={applyDenoise} disabled={!source}>{t('denoiseApply')}</button>
                {ed.audioFx.enabled && <button onClick={disableDenoise}>{t('denoiseOff')}</button>}
                {ed.audioFx.enabled && !audioDirty && <button onClick={() => { undo(); }}>{t('undo')}</button>}
              </div>
            </div>
            <h4>{t('audioTitle')}</h4>
            <p className="muted">{t('audioNote')}</p>
            <label className="row" style={{ flexDirection: 'row', alignItems: 'center' }}>
              <input type="checkbox" checked={audioDraft.highPass}
                onChange={e => setAudioFx({ highPass: e.target.checked })} />
              {t('audioHighPass')}</label>
            <label>{t('audioHum')}
              <select value={audioDraft.humNotch} onChange={e => setAudioFx({ humNotch: +e.target.value as 0 | 50 | 60 })}>
                <option value={0}>{t('audioHumOff')}</option>
                <option value={50}>50 Hz</option>
                <option value={60}>60 Hz</option>
              </select></label>
            <label>{t('audioNoiseReduction')} ({Math.round(audioDraft.noiseReduction * 100)}%)
              <input type="range" min={0} max={1} step={0.05} value={audioDraft.noiseReduction}
                onChange={e => setAudioFx({ noiseReduction: +e.target.value })} /></label>
            <label>{t('audioVoicePreset')}
              <select value={audioDraft.voicePreset}
                onChange={e => setAudioFx({ voicePreset: e.target.value as AudioFxSettings['voicePreset'] })}>
                <option value="none">{t('vpNone')}</option>
                <option value="clear">{t('vpClear')}</option>
                <option value="warm">{t('vpWarm')}</option>
                <option value="broadcast">{t('vpBroadcast')}</option>
              </select></label>
            <label>{t('audioCompressor')} ({Math.round(audioDraft.compressor * 100)}%)
              <input type="range" min={0} max={1} step={0.05} value={audioDraft.compressor}
                onChange={e => setAudioFx({ compressor: +e.target.value })} /></label>
            <label>{t('audioDeEsser')} ({Math.round(audioDraft.deEsser * 100)}%)
              <input type="range" min={0} max={1} step={0.05} value={audioDraft.deEsser}
                onChange={e => setAudioFx({ deEsser: +e.target.value })} /></label>
            <label className="row" style={{ flexDirection: 'row', alignItems: 'center' }}>
              <input type="checkbox" checked={audioDraft.normalize}
                onChange={e => setAudioFx({ normalize: e.target.checked })} />
              {t('audioNormalize')}</label>
            <label>{t('audioTarget')} ({audioDraft.targetLoudnessDb} dB)
              <input type="range" min={-24} max={-8} step={1} value={audioDraft.targetLoudnessDb}
                onChange={e => setAudioFx({ targetLoudnessDb: +e.target.value })} /></label>
            <button onClick={measureLoudness}>{t('audioMeasure')}</button>
            <label>{t('audioDucking')} ({Math.round(audioDraft.bgmDucking * 100)}%)
              <input type="range" min={0} max={1} step={0.05} value={audioDraft.bgmDucking}
                onChange={e => setAudioFx({ bgmDucking: +e.target.value })} /></label>
            <p className="muted">{t('audioDuckingNote')}</p>
          </div>}
          {rightTab === 'Keyframes' && <div>
            <h3>{t('keyframesTitle')}</h3>
            <div className="row">{([[t('zoomNormal'), 1], [t('zoomSlight'), 1.1], [t('zoomMedium'), 1.15], [t('zoomStrong'), 1.2]] as [string, number][]).map(([n, sc]) =>
              <button key={n} onClick={() => addKeyframe(sc)}>{n}</button>)}</div>
            <p className="muted">{t('keyframesNote')}</p>
            <label>{t('scaleAtPlayhead', { pct: Math.round(transform.scale * 100) })}<input type="range" min={1} max={1.6} step={0.01} value={transform.scale}
              onChange={e => addKeyframe(+e.target.value, transform.x, transform.y)} /></label>
            <label>{t('xOffset')}<input type="range" min={-120} max={120} value={transform.x} onChange={e => addKeyframe(transform.scale, +e.target.value, transform.y)} /></label>
            <label>{t('yOffset')}<input type="range" min={-120} max={120} value={transform.y} onChange={e => addKeyframe(transform.scale, transform.x, +e.target.value)} /></label>
            {[...ed.keyframes].sort((a, b) => a.time - b.time).map(k => <div key={k.id} className="list-item">
              ◆ {fmt(k.time)} · {Math.round(k.scale * 100)}% · x{k.x} y{k.y}
              <button style={{ float: 'right' }} onClick={() => patch({ keyframes: ed.keyframes.filter(x => x.id !== k.id) })}>{t('delete')}</button></div>)}
            <p className="muted">{t('faceTrackingNote')}</p>
          </div>}
          {rightTab === 'Clip' && <div>
            <h3>{t('clipProperties')}</h3>
            {sel ? <div>
              <p className="muted">{sel.name}<br />{t('sourceRange', { from: fmt(sel.in), to: fmt(sel.out), sec: (sel.out - sel.in).toFixed(2) })}</p>
              <label>{t('trimIn')}<input type="number" step={0.1} min={0} value={sel.in.toFixed(2)}
                onChange={e => updateClip(sel.id, { in: Math.min(+e.target.value, sel.out - 0.1) })} /></label>
              <label>{t('trimOut')}<input type="number" step={0.1} value={sel.out.toFixed(2)}
                onChange={e => updateClip(sel.id, { out: Math.max(+e.target.value, sel.in + 0.1) })} /></label>
              <label>{t('transition')}<select value={sel.transition} onChange={e => updateClip(sel.id, { transition: e.target.value })}>
                {TRANSITIONS.map(tr => <option key={tr} value={tr}>{transitionLabel(t, tr)}</option>)}</select></label>
              <div className="row"><button onClick={() => moveClip(sel.id, -1)}>{t('moveLeft')}</button>
                <button onClick={() => moveClip(sel.id, 1)}>{t('moveRight')}</button>
                <button onClick={() => deleteClip(sel.id)}>{t('deleteClip')}</button></div>
            </div> : <p className="muted">{t('clipHint')}</p>}
            <h4>{t('projectFile')}</h4>
            <div className="row">
              <button onClick={() => download(`${projectName}.project.json`, new Blob([JSON.stringify({ projectId, projectName, createdAt, ed }, null, 2)], { type: 'application/json' }))}>{t('exportProjectJson')}</button>
              <label>{t('importJson')}<input type="file" accept=".json" onChange={async e => { const f = e.target.files?.[0]; if (!f) return;
                if (f.size > 20_000_000) { setNotice(t('projectTooLarge')); return; } const j = JSON.parse(await f.text()); setProjectName(typeof j.projectName === 'string' ? j.projectName.slice(0, 200) : t('importedProject')); patch(mergeEditable(j.ed)); }} /></label>
            </div>
          </div>}
          {rightTab === 'Export' && <div>
            <h3>{t('exportMp4Title')}</h3>
            <p className="muted">{t('exportMp4Body')}</p>
            <label>{t('exportAspect')}
              <span className="row">{(['9:16', '16:9', '1:1'] as Aspect[]).map(a =>
                <button key={a} className={ed.aspect === a ? 'primary' : ''} onClick={() => patch({ aspect: a })}>{a}</button>)}</span>
            </label>
            <label>{t('exportResolution')}
              <span className="row">{(['720p', '1080p', '1440p'] as ExportResolution[]).map(r =>
                <button key={r} className={exportRes === r ? 'primary' : ''} onClick={() => setExportRes(r)}>
                  {r} ({EXPORT_SIZES[ed.aspect][r][0]}×{EXPORT_SIZES[ed.aspect][r][1]})</button>)}</span>
            </label>
            {desktopBridge()?.ffmpegExportJob
              ? <div className="row">
                  <button className="qikou-primary" onClick={exportMp4} disabled={mp4Busy || !source}>
                    {mp4Busy ? t('exportMp4Busy', { pct: mp4Pct }) : t('exportMp4Btn')}</button>
                </div>
              : <p className="muted">{t('exportDesktopOnly')}</p>}
            <p className="muted">{t('exportEncoderUsed', {
              enc: ENCODER_LABEL[encoderInfo?.preferred || 'libx264'] })}
              {mp4Busy && mp4Eta !== null ? ` · ${mp4Pct}% · ${t('exportEta', { sec: Math.ceil(mp4Eta) })}` : ''}</p>
            {mp4Busy && <progress value={mp4Pct} max={100} />}
            {mp4Path && <div className="list-item">
              <p className="muted" style={{ wordBreak: 'break-all' }}>{t('exportMp4Done', { path: mp4Path })}</p>
              <button className="primary" onClick={() => desktopBridge()?.showInFolder?.(mp4Path)}>{t('exportOpenFolder')}</button>
            </div>}
            <h4>{t('exportWebmTitle')}</h4>
            <p className="muted">{t('exportBody', { aspect: ed.aspect })}</p>
            <p className="muted">{t('exportWebmDiff')}</p>
            <div className="row"><button className="primary" onClick={exportWebM} disabled={exporting || !source}>{t('exportWebm')}</button>
              {exporting && <button onClick={() => { cancelExportRef.current = true; }}>{t('cancel')}</button>}</div>
            {exporting && <progress value={exportPct} max={100} />}
            {exportUrl && <div className="list-item"><video src={exportUrl} controls style={{ width: '100%' }} />
              <a href={exportUrl} download={`${projectName}.webm`}><button className="primary">{t('downloadWebm')}</button></a></div>}
          </div>}
        </div>
      </div>

      <div className="timeline">
        <div className="row" style={{ margin: 0 }}>
          <b>{t('timeline')}</b><span className="badge">{t('clipsCount', { n: ed.clips.length })}</span><span className="badge">{fmt(total)}</span>
          <button onClick={splitAtPlayhead}>{t('splitAtPlayhead')}</button>
          <button onClick={() => sel && deleteClip(sel.id)} disabled={!sel}>{t('deleteSelected')}</button>
          <button onClick={deleteSelectedPlacement} disabled={!selPlacement}>{t('soundDeleteSelected')}</button>
          {selPlacement && <span className="badge">{t('soundSelected', { name: ed.placements.find(x => x.id === selPlacement)?.name || '' })}</span>}
          <label style={{ flexDirection: 'row', alignItems: 'center' }}>{t('zoomLabel')}<input type="range" min={8} max={140} value={pxPerSec} onChange={e => setPxPerSec(+e.target.value)} /></label>
          <span className="muted">{t('timelineHint')}</span>
        </div>
        <div className="scrub-ruler" style={{ width: Math.max(600, total * pxPerSec) }}
          onPointerDown={e => { const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
            (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
            setScrubbing(true); scrubSeek((e.clientX - r.left) / pxPerSec); }}
          onPointerMove={e => { if (!scrubbing) return;
            const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
            scrubSeek((e.clientX - r.left) / pxPerSec); }}
          onPointerUp={e => { const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
            scrubSeek((e.clientX - r.left) / pxPerSec, true); setScrubbing(false); }}>
          <div className="scrub-handle" style={{ left: playhead * pxPerSec }} title={fmt(playhead)}>
            {scrubbing && <span className="scrub-bubble">{fmt(playhead)}</span>}
          </div>
          <div className="playhead" style={{ left: playhead * pxPerSec }} />
        </div>
        <div className="track" style={{ width: Math.max(600, total * pxPerSec) }}
          onClick={e => { const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect(); scrubSeek((e.clientX - r.left) / pxPerSec, true); }}>
          {ed.clips.map((c, i) => {
            const slice = source && peaks.length ? peaks.slice(Math.floor(c.in / source.duration * peaks.length), Math.ceil(c.out / source.duration * peaks.length)) : [];
            const bars = slice.filter((_, j) => j % Math.max(1, Math.floor(slice.length / 60)) === 0);
            const inReview = reviewMode && reviewSegs.some(seg =>
              seg.start >= c.in - 0.01 && seg.end <= c.out + 0.01
              && sourceTime >= seg.start && sourceTime < seg.end);
            return <div key={c.id} className={`clip ${selClip === c.id ? 'sel' : ''}`}
              style={{ left: clipStarts[i] * pxPerSec, width: Math.max(24, (c.out - c.in) * pxPerSec),
                ...(inReview ? { outline: '3px solid #ffd166', zIndex: 2 } : {}) }}
              onClick={e => { e.stopPropagation(); setSelClip(c.id); seek(clipStarts[i]); }}>
              <div className="wave">{bars.map((p, j) => <i key={j} style={{ height: `${Math.max(8, p * 100)}%` }} />)}</div>
              <span style={{ position: 'relative' }}>{i + 1}. {fmt(c.in)}–{fmt(c.out)}{c.transition !== 'None' ? ` · ${transitionLabel(t, c.transition)}` : ''}</span>
            </div>;
          })}
          {retakes.filter(r => retakeChecked.has(r.id)).map(r => {
            const a = sourceToTimeline(r.start);
            if (a === null) return null;
            const b = sourceToTimeline(Math.max(r.start, r.end - 0.001));
            const end = b === null ? a + 0.2 : Math.max(a + 0.05, b);
            return <div key={`retake-${r.id}`} className="qikou-mark"
              style={{ left: a * pxPerSec, width: Math.max(3, (end - a) * pxPerSec), background: 'rgba(255,140,0,.85)' }}
              title={`${retakeKindLabel(r.kind)} ${fmt(r.start)}–${fmt(r.end)}`}>🔁</div>;
          })}
          {(qikouAnalysis?.silence || []).map((seg, i) => {
            const a = sourceToTimeline(seg.start); const b = sourceToTimeline(Math.max(seg.start, seg.end - 0.001));
            if (a === null) return null;
            const end = b === null ? a + 0.2 : Math.max(a + 0.05, b);
            return <div key={`qikou-${i}`} className="qikou-mark"
              style={{ left: a * pxPerSec, width: Math.max(3, (end - a) * pxPerSec) }}
              title={`${fmt(seg.start)}–${fmt(seg.end)}`}>✂</div>;
          })}
          <div className="playhead" style={{ left: playhead * pxPerSec }} />
        </div>
        <div className="track" style={{ height: 34, width: Math.max(600, total * pxPerSec) }}
          onClick={e => { const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect(); scrubSeek((e.clientX - r.left) / pxPerSec, true); }}>
          {ed.cues.map(c => { const tt = ed.cuesTimeline ? c.start : sourceToTimeline(c.start); if (tt === null) return null;
            return <div key={c.id} className="clip" style={{ left: tt * pxPerSec, width: Math.max(20, (c.end - c.start) * pxPerSec), height: 22, top: 5, background: c.lowConfidence ? '#5a3a12' : '#14402a', borderColor: c.lowConfidence ? '#c98a2a' : '#2a8a5a' }}
            onClick={() => seek(tt)}>💬 {c.text.slice(0, 24)}</div>; })}
          {ed.placements.map(p => <div key={p.id} className={`clip ${selPlacement === p.id ? 'sel' : ''}`}
            style={{ left: p.start * pxPerSec, width: 70, height: 22, top: 5, background: selPlacement === p.id ? '#7a4a12' : '#5a3a12', borderColor: selPlacement === p.id ? '#ffd166' : '#c98a2a' }}
            onClick={e => { e.stopPropagation(); setSelPlacement(p.id); seek(p.start); }}>🔊 {p.name.slice(0, 14)}</div>)}
          <div className="playhead" style={{ left: playhead * pxPerSec }} />
        </div>
        {ed.broll.length > 0 && <div className="track" style={{ height: 30, width: Math.max(600, total * pxPerSec) }}>
          {ed.broll.map(b => <div key={b.id} className="clip"
            style={{ left: b.start * pxPerSec, width: Math.max(24, (b.end - b.start) * pxPerSec), height: 20, top: 5, background: '#14402a', borderColor: '#2a8a5a' }}
            onClick={() => seek(b.start)}>🎞 {b.label}</div>)}
          <div className="playhead" style={{ left: playhead * pxPerSec }} />
        </div>}
        {ed.titles.length > 0 && <div className="track" style={{ height: 30, width: Math.max(600, total * pxPerSec) }}>
          {ed.titles.map(ti => <div key={ti.id} className="clip"
            style={{ left: ti.start * pxPerSec, width: Math.max(24, (ti.end - ti.start) * pxPerSec), height: 20, top: 5, background: '#5a2a12', borderColor: '#ffb02a' }}
            onClick={() => { setLeftTab('Titles'); seek(ti.start); }}>🏷 {ti.text.slice(0, 18)}</div>)}
          <div className="playhead" style={{ left: playhead * pxPerSec }} />
        </div>}
        {ed.stickers.length > 0 && <div className="track" style={{ height: 30, width: Math.max(600, total * pxPerSec) }}>
          {ed.stickers.map(st => <div key={st.id} className="clip"
            style={{ left: st.start * pxPerSec, width: Math.max(24, (st.end - st.start) * pxPerSec), height: 20, top: 5, background: '#3a2a5a', borderColor: '#b18cff' }}
            onClick={() => { setSelSticker(st.id); seek(st.start); }}>{st.imageUrl ? '🖼️' : st.glyph}</div>)}
          <div className="playhead" style={{ left: playhead * pxPerSec }} />
        </div>}
      </div>
    </div>
  </div>);
}
