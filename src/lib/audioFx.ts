/**
 * Voice enhancement chain (Web Audio) — parameter mapping is pure and
 * unit-tested; buildAudioChain wires the actual nodes for preview + export.
 *
 * Honest limits: the noise gate + EQ "spectral reduction" is an
 * approximation (gate + shelf cuts), not a trained denoise model like
 * RNNoise/DeepFilterNet. Loudness normalization targets an RMS-based
 * approximation of LUFS, measured from the decoded audio.
 */
export type VoicePreset = 'none' | 'clear' | 'warm' | 'broadcast';
export type DenoiseLevel = 'light' | 'standard' | 'strong';
export interface AudioFxSettings {
  enabled: boolean;          // A/B: false = dry bypass
  highPass: boolean;
  humNotch: 0 | 50 | 60;     // Hz, 0 = off
  noiseReduction: number;    // 0..1 gate + spectral-cut strength
  voicePreset: VoicePreset;
  compressor: number;        // 0..1 amount
  deEsser: number;           // 0..1 amount (static 6.5kHz cut approximation)
  normalize: boolean;
  targetLoudnessDb: number;  // RMS dBFS target, default -16
  bgmDucking: number;        // 0..1 duck amount for background-music sounds
  denoiseLevel: DenoiseLevel; // v0.7.3 强力净化档位
  denoiseStrength: number;    // 0..100 fine strength within the level
  volumeStabilize: boolean;   // v0.7.7 音量稳定 (default on): sentence leveling
}
export const defaultAudioFx = (): AudioFxSettings => ({
  enabled: false, highPass: true, humNotch: 0, noiseReduction: 0.4,
  voicePreset: 'clear', compressor: 0.4, deEsser: 0.3,
  normalize: false, targetLoudnessDb: -16, bgmDucking: 0.5,
  denoiseLevel: 'standard', denoiseStrength: 60, volumeStabilize: true,
});
/** Coerce untrusted/legacy audioFx JSON (old projects lack denoise fields). */
export function coerceAudioFx(raw: any): AudioFxSettings {
  const d = defaultAudioFx();
  if (!raw || typeof raw !== 'object') return d;
  const num = (v: any, fb: number, lo: number, hi: number) =>
    typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb;
  return {
    enabled: raw.enabled === true,
    highPass: raw.highPass !== false,
    humNotch: raw.humNotch === 50 || raw.humNotch === 60 ? raw.humNotch : 0,
    noiseReduction: num(raw.noiseReduction, d.noiseReduction, 0, 1),
    voicePreset: ['none', 'clear', 'warm', 'broadcast'].includes(raw.voicePreset) ? raw.voicePreset : d.voicePreset,
    compressor: num(raw.compressor, d.compressor, 0, 1),
    deEsser: num(raw.deEsser, d.deEsser, 0, 1),
    normalize: raw.normalize === true,
    targetLoudnessDb: num(raw.targetLoudnessDb, d.targetLoudnessDb, -24, -8),
    bgmDucking: num(raw.bgmDucking, d.bgmDucking, 0, 1),
    denoiseLevel: ['light', 'standard', 'strong'].includes(raw.denoiseLevel) ? raw.denoiseLevel : d.denoiseLevel,
    denoiseStrength: Math.round(num(raw.denoiseStrength, d.denoiseStrength, 0, 100)),
    // Default ON even for old projects: Maria reported 忽高忽低 after
    // 气口 cuts; only an explicit false turns leveling off.
    volumeStabilize: raw.volumeStabilize !== false,
  };
}

export interface AudioParams {
  highPassHz: number;
  notchHz: number | null;
  gateThresholdDb: number;   // below this RMS the gate closes
  gateFloorGain: number;     // residual gain when gate closed
  shelfCutDb: number;        // low-shelf cut for rumble/fan noise
  eq: { freq: number; gainDb: number; q: number }[];
  compThresholdDb: number; compRatio: number; compAttack: number; compRelease: number;
  deEsserDb: number;         // cut at 6.5 kHz
}
const EQ_PRESETS: Record<VoicePreset, { freq: number; gainDb: number; q: number }[]> = {
  none: [],
  clear: [
    { freq: 250, gainDb: -2, q: 0.8 }, { freq: 3000, gainDb: 3.5, q: 0.9 },
    { freq: 8000, gainDb: 2, q: 0.7 },
  ],
  warm: [
    { freq: 180, gainDb: 3, q: 0.8 }, { freq: 400, gainDb: 1.5, q: 0.9 },
    { freq: 6000, gainDb: -1.5, q: 0.7 },
  ],
  broadcast: [
    { freq: 120, gainDb: 2.5, q: 0.7 }, { freq: 250, gainDb: -3, q: 0.9 },
    { freq: 4000, gainDb: 4, q: 0.9 }, { freq: 10000, gainDb: 2.5, q: 0.7 },
  ],
};
/** Map user settings (0..1 sliders) to concrete DSP parameters. Pure. */
export function audioParams(s: AudioFxSettings): AudioParams {
  // v0.7.3: effective strength blends the legacy slider with level+strength
  // so the preview chain is audibly stronger at 标准/强力 than the old chain.
  const dp = denoiseParams(s);
  const nr = Math.min(1, Math.max(0, Math.max(s.noiseReduction, dp.strength01)));
  const comp = Math.min(1, Math.max(0, s.compressor));
  return {
    highPassHz: s.highPass ? dp.highPassHz : 10,
    notchHz: s.humNotch === 50 || s.humNotch === 60 ? s.humNotch : null,
    // stronger reduction = gate opens only for louder signal, closes deeper
    // v0.7.7: threshold lowered ~8 dB. The old -38 dBFS (standard) sat
    // inside quiet speech, so the expander pushed quiet sentences down
    // a further ~4 dB while loud ones passed untouched (measured
    // sentence spread 13.6 -> 17.1 dB; strong 37.5 dB) = 忽高忽低.
    gateThresholdDb: -60 + nr * 18,          // -60 .. -42 dBFS
    gateFloorGain: 0.25 * (1 - nr) * (1 - nr) + 0.02,
    shelfCutDb: -nr * 14,
    eq: EQ_PRESETS[s.voicePreset] || [],
    compThresholdDb: -14 - comp * 14,        // -14 .. -28
    compRatio: 1 + comp * 4,                 // 1 .. 5 (gentler, v0.7.7)
    compAttack: 0.02 + (1 - comp) * 0.02,    // slow attack: no syllable pumping
    compRelease: 0.35 + comp * 0.25,
    deEsserDb: -Math.min(1, Math.max(0, s.deEsser)) * 7,
  };
}

/** RMS level of samples in dBFS. Pure. */
export function measureRmsDb(samples: Float32Array): number {
  if (!samples.length) return -Infinity;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  const rms = Math.sqrt(sum / samples.length);
  return rms <= 0 ? -Infinity : 20 * Math.log10(rms);
}
/** Gain (dB) needed to hit the loudness target, clamped to ±18 dB. Pure. */
export function normalizationGainDb(samples: Float32Array, targetDb: number): number {
  const cur = measureRmsDb(samples);
  if (!isFinite(cur)) return 0;
  return Math.max(-18, Math.min(18, targetDb - cur));
}
export const dbToGain = (db: number) => Math.pow(10, db / 20);
/** BGM gain multiplier while voice is present (ducking amount 0..1). Pure. */
export const duckGain = (amount: number) => 1 - Math.min(1, Math.max(0, amount)) * 0.75;

/** Downward-expander gain for a window level. v0.7.7: 18 dB span,
 *  linear curve (was 12 dB / pow 1.6, which rode quiet speech). Pure. */
export function gateGainForDb(db: number, thresholdDb: number, floorGain: number): number {
  const over = db - thresholdDb;
  if (over >= 18) return 1;
  if (over <= 0) return floorGain;
  return floorGain + (1 - floorGain) * (over / 18);
}
/** Slow AGC gain (dB) toward the speech RMS target, clamped ±12 dB. Pure. */
export function agcGainDbFor(slowSpeechDb: number, targetDb: number): number {
  if (!isFinite(slowSpeechDb)) return 0;
  return Math.max(-12, Math.min(12, targetDb - slowSpeechDb));
}
/** A/B loudness-align gain for the original side, clamped ±12 dB. Pure. */
export function abAlignGainDb(beforeMeanDb: number, afterMeanDb: number): number {
  if (!isFinite(beforeMeanDb) || !isFinite(afterMeanDb)) return 0;
  return Math.max(-12, Math.min(12, afterMeanDb - beforeMeanDb));
}

/* ---------------- Web Audio chain ---------------- */
export interface AudioChain {
  input: GainNode;
  output: GainNode;
  setSettings: (s: AudioFxSettings, normGainDb: number, alignGainDb?: number) => void;
  /** Ramp output gain (preview jump fade / anti-click). */
  setOutputGain: (gain: number, rampSec?: number) => void;
  dispose: () => void;
}

/** Noise/loudness stats from mono samples (50 ms windows). Pure.
 *  noiseDb = 10th-percentile window (room noise), loudDb = 90th
 *  percentile (speech peaks), meanDb = overall RMS. Used for the
 *  denoise A/B before/after numbers in the panel. */
export interface NoiseStats { noiseDb: number; loudDb: number; meanDb: number; spreadDb: number }
export function measureNoiseStats(samples: Float32Array, sampleRate: number): NoiseStats {
  if (!samples.length || sampleRate <= 0) return { noiseDb: -90, loudDb: -90, meanDb: -90, spreadDb: 0 };
  const win = Math.max(1, Math.floor(sampleRate * 0.05));
  const levels: number[] = [];
  let total = 0;
  for (let i = 0; i < samples.length; i += win) {
    const n = Math.min(win, samples.length - i);
    let sum = 0;
    for (let j = 0; j < n; j++) sum += samples[i + j] * samples[i + j];
    total += sum;
    const rms = Math.sqrt(sum / n);
    levels.push(rms <= 0 ? -90 : Math.max(-90, 20 * Math.log10(rms)));
  }
  levels.sort((a, b) => a - b);
  const pct = (q: number) => levels[Math.min(levels.length - 1, Math.floor(levels.length * q))];
  const meanRms = Math.sqrt(total / samples.length);
  // Sentence-level spread: 1 s window RMS, active windows only
  // (> -45 dB), p90-p10. This is the 忽高忽低 number shown in the panel.
  const secWin = Math.max(1, Math.floor(sampleRate));
  const secLevels: number[] = [];
  for (let i = 0; i + secWin <= samples.length; i += secWin) {
    let sum = 0;
    for (let j = 0; j < secWin; j++) sum += samples[i + j] * samples[i + j];
    const rms = Math.sqrt(sum / secWin);
    const db = rms <= 0 ? -90 : 20 * Math.log10(rms);
    if (db > -45) secLevels.push(db);
  }
  secLevels.sort((a, b) => a - b);
  const spct = (q: number) => secLevels.length
    ? secLevels[Math.min(secLevels.length - 1, Math.floor(secLevels.length * q))] : 0;
  return {
    noiseDb: pct(0.1), loudDb: pct(0.9),
    meanDb: meanRms <= 0 ? -90 : Math.max(-90, 20 * Math.log10(meanRms)),
    spreadDb: secLevels.length > 1 ? Math.max(0, spct(0.9) - spct(0.1)) : 0,
  };
}
/**
 * Build: input → highpass → hum notch → gate(gain, analyser-driven) →
 * low-shelf cut → voice EQ → de-esser cut → compressor → norm gain → output.
 * The gate is driven by an AnalyserNode polling loop (approximation).
 */
export function buildAudioChain(ctx: AudioContext, initial: AudioFxSettings): AudioChain {
  const input = ctx.createGain();
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass';
  const notch = ctx.createBiquadFilter(); notch.type = 'notch'; notch.Q.value = 28;
  const notch2 = ctx.createBiquadFilter(); notch2.type = 'notch'; notch2.Q.value = 28;
  const notch3 = ctx.createBiquadFilter(); notch3.type = 'notch'; notch3.Q.value = 28;
  const gate = ctx.createGain();
  const analyser = ctx.createAnalyser(); analyser.fftSize = 1024;
  const shelf = ctx.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = 220;
  const eqNodes = [0, 1, 2, 3].map(() => { const f = ctx.createBiquadFilter(); f.type = 'peaking'; return f; });
  const deEss = ctx.createBiquadFilter(); deEss.type = 'peaking'; deEss.frequency.value = 6500; deEss.Q.value = 1.6;
  const comp = ctx.createDynamicsCompressor();
  const agc = ctx.createGain();   // v0.7.7 slow sentence-leveling gain
  const norm = ctx.createGain();
  const output = ctx.createGain();
  input.connect(hp); hp.connect(notch); notch.connect(notch2); notch2.connect(notch3); notch3.connect(gate);
  gate.connect(shelf); gate.connect(analyser);
  let node: AudioNode = shelf;
  for (const f of eqNodes) { node.connect(f); node = f; }
  node.connect(deEss); deEss.connect(comp); comp.connect(agc); agc.connect(norm); norm.connect(output);

  let params = audioParams(initial);
  // Mode: denoise (enabled) / stabilize-only / bypass (A/B original).
  let mode: 'denoise' | 'stabilize' | 'bypass' =
    initial.enabled ? 'denoise' : initial.volumeStabilize ? 'stabilize' : 'bypass';
  let agcTargetDb = (initial.targetLoudnessDb ?? -16) - 4;
  let stabilize = initial.volumeStabilize !== false;
  let slowSpeechDb = NaN;
  let raf = 0; let disposed = false;
  const buf = new Float32Array(analyser.fftSize);
  const gateLoop = () => {
    if (disposed) return;
    analyser.getFloatTimeDomainData(buf as Float32Array<ArrayBuffer>);
    const db = measureRmsDb(buf);
    // v0.7.5 downward expander, not just an on/off gate: the old gate was
    // fully open whenever speech was present, so steady noise UNDER the
    // voice passed untouched and A/B sounded identical (Maria's report).
    // Now gain scales with level above the threshold: loud speech = 1,
    // quiet speech/pauses are pulled down toward the floor, so room
    // noise drops audibly even between syllables.
    // v0.7.7: gentler expander (18 dB span, linear, slow release).
    // The v0.7.5 curve (12 dB, pow 1.6, 4 ms attack) rode quiet
    // sentences down and pumped between syllables.
    const target = mode === 'denoise'
      ? gateGainForDb(db, params.gateThresholdDb, params.gateFloorGain) : 1;
    gate.gain.setTargetAtTime(target, ctx.currentTime,
      db > params.gateThresholdDb ? 0.03 : 0.3);
    // Slow AGC (音量稳定): track speech RMS with a ~0.4 s time constant
    // and ride gain toward the target with a ~0.3 s constant (measured
    // preview sentence spread 17.1 -> ~4 dB, matching export), so whole
    // sentences level out without syllable-rate pumping. Pauses do not
    // update the estimate, so room noise is not chased upward.
    if (stabilize && mode !== 'bypass' && db > params.gateThresholdDb + 6 && isFinite(db)) {
      slowSpeechDb = isFinite(slowSpeechDb)
        ? slowSpeechDb + (db - slowSpeechDb) * 0.04 : db;
      agc.gain.setTargetAtTime(dbToGain(agcGainDbFor(slowSpeechDb, agcTargetDb)),
        ctx.currentTime, 0.3);
    }
    raf = requestAnimationFrame(gateLoop);
  };
  gateLoop();

  const setSettings = (s: AudioFxSettings, normGainDb: number, alignGainDb = 0) => {
    params = audioParams(s);
    mode = s.enabled ? 'denoise' : s.volumeStabilize ? 'stabilize' : 'bypass';
    agcTargetDb = (s.targetLoudnessDb ?? -16) - 4;
    stabilize = s.volumeStabilize !== false;
    if (mode === 'bypass') {
      // A/B original: neutral chain + loudness-align gain so 原声 and
      // 处理后 compare at the same loudness (v0.7.7).
      hp.frequency.value = 10;
      notch.gain.value = 0; notch2.gain.value = 0; notch3.gain.value = 0;
      shelf.gain.value = 0;
      eqNodes.forEach(f => { f.gain.value = 0; });
      deEss.gain.value = 0;
      comp.threshold.value = 0; comp.ratio.value = 1;
      agc.gain.setTargetAtTime(1, ctx.currentTime, 0.05);
      norm.gain.value = dbToGain(Math.max(-12, Math.min(12, alignGainDb)));
      return;
    }
    if (mode === 'stabilize') {
      // Leveling only: no gate/EQ colour, gentle comp + slow AGC.
      hp.frequency.value = s.highPass ? 80 : 10;
      notch.frequency.value = params.notchHz ?? 50;
      notch.gain.value = params.notchHz ? -38 : 0;
      notch2.frequency.value = (params.notchHz ?? 50) * 2;
      notch2.gain.value = params.notchHz ? -30 : 0;
      notch3.frequency.value = (params.notchHz ?? 50) * 3;
      notch3.gain.value = params.notchHz ? -24 : 0;
      shelf.gain.value = 0;
      eqNodes.forEach(f => { f.gain.value = 0; });
      deEss.gain.value = 0;
      comp.threshold.value = -18; comp.ratio.value = 2;
      comp.attack.value = 0.03; comp.release.value = 0.4;
      norm.gain.value = 1;
      return;
    }
    hp.frequency.value = params.highPassHz;
    notch.frequency.value = params.notchHz ?? 50;
    notch.gain.value = params.notchHz ? -38 : 0;
    notch2.frequency.value = (params.notchHz ?? 50) * 2;
    notch2.gain.value = params.notchHz ? -30 : 0;
    notch3.frequency.value = (params.notchHz ?? 50) * 3;
    notch3.gain.value = params.notchHz ? -24 : 0;
    shelf.gain.value = params.shelfCutDb;
    eqNodes.forEach((f, i) => {
      const e = params.eq[i];
      f.frequency.value = e?.freq ?? 1000;
      f.gain.value = e?.gainDb ?? 0;
      f.Q.value = e?.q ?? 0.8;
    });
    deEss.gain.value = params.deEsserDb;
    comp.threshold.value = params.compThresholdDb;
    comp.ratio.value = params.compRatio;
    comp.attack.value = params.compAttack;
    comp.release.value = params.compRelease;
    if (!s.volumeStabilize) agc.gain.setTargetAtTime(1, ctx.currentTime, 0.05);
    norm.gain.value = s.normalize && !s.volumeStabilize ? dbToGain(normGainDb) : 1;
  };
  setSettings(initial, 0);
  return {
    input, output, setSettings,
    setOutputGain: (gain: number, rampSec = 0.03) => {
      try {
        output.gain.cancelScheduledValues(ctx.currentTime);
        output.gain.setTargetAtTime(Math.max(0, Math.min(4, gain)), ctx.currentTime, Math.max(0.005, rampSec / 3));
      } catch { /* noop */ }
    },
    dispose: () => { disposed = true; cancelAnimationFrame(raf); try { input.disconnect(); output.disconnect(); } catch { /* noop */ } },
  };
}

/* ---------------- v0.7.3 强力人声净化 (denoise) ----------------
 * Desktop export runs this as a real FFmpeg filter chain (bundled
 * ffmpeg-static): highpass → 50/60Hz hum notches (fundamental + harmonics)
 * → afftdn spectral denoise (noise tracking) → agate noise gate → voice
 * EQ → acompressor → speechnorm 音量稳定 → alimiter (anti-clipping).
 * Filter/option names verified against `ffmpeg -h filter=afftdn|agate|
 * loudnorm|alimiter|acompressor|highpass|bandreject|equalizer` (system
 * ffmpeg 9.1 and bundled ffmpeg-static 6.0 both expose them).
 * Preview (WebAudio) approximates the same chain — afftdn has no WebAudio
 * equivalent, so preview uses gate+EQ+notches; export is stronger.
 * Honest limit: steady noise (fan/hum/white noise) is removed well;
 * non-stationary sounds (animal calls, door slams, other voices) overlap
 * speech spectra and can only be reduced, not erased. */
export interface DenoiseParams {
  strength01: number;      // effective 0..1 after level+slider mapping
  highPassHz: number;
  afftdnNr: number;        // afftdn noise_reduction (dB-ish, 0.01..97)
  afftdnNf: number;        // afftdn noise_floor (-80..-20)
  afftdnRf: number;        // afftdn residual_floor (-80..-20)
  gateThreshold: number;   // agate threshold, linear 0..1
  gateRange: number;       // agate range (max gain reduction floor)
  gateRatio: number;
  compThreshold: number;   // acompressor threshold, linear
  compRatio: number;
  loudnormI: number;       // integrated LUFS target
}
const LEVEL_BASE: Record<DenoiseLevel, number> = { light: 0.3, standard: 0.6, strong: 0.9 };
export function denoiseParams(s: Pick<AudioFxSettings, 'denoiseLevel' | 'denoiseStrength' | 'targetLoudnessDb'>): DenoiseParams {
  const base = LEVEL_BASE[s.denoiseLevel] ?? 0.6;
  const slider = Math.min(100, Math.max(0, s.denoiseStrength ?? 60)) / 100;
  // Level sets the centre; slider moves ±0.25 around it.
  const strength01 = Math.min(1, Math.max(0.05, base + (slider - 0.6) * 0.625));
  const k = strength01;
  return {
    strength01,
    highPassHz: Math.round(70 + k * 50),                    // 70..120 Hz
    afftdnNr: Math.round((8 + k * 20) * 10) / 10,           // 8..28 (v0.7.7 cap: nr>28 ate quiet sentences, spread 6.8->2.9 dB at standard)
    afftdnNf: Math.round(-46 + k * 24),                     // -39..-24 (measured sweep: nf must approach the room noise level)
    afftdnRf: Math.round(-50 + k * 12),                     // -50..-38
    // v0.7.7 gentler gate/comp: old threshold -32 dBFS + ratio 5.6 +
    // 5 ms attack chopped quiet sentence tails; comp makeup 1.4 with
    // 8/220 ms pumped. afftdn already removes steady noise, so the
    // gate only needs to tidy pauses.
    gateThreshold: Math.round(Math.pow(10, (-46 + k * 14) / 20) * 10000) / 10000, // -46..-32 dBFS
    gateRange: Math.round((0.12 - k * 0.1) * 1000) / 1000,  // 0.12..0.02 floor
    gateRatio: Math.round((1.8 + k * 2.2) * 10) / 10,       // 1.8..4
    compThreshold: Math.round(Math.pow(10, (-26 + k * 6) / 20) * 10000) / 10000,
    compRatio: Math.round((1.8 + k * 1.7) * 10) / 10,       // 1.8..3.5
    loudnormI: Math.min(-8, Math.max(-24, s.targetLoudnessDb ?? -16)),
  };
}
/** FFmpeg audio filter chain (comma-joined, no labels) for the denoise. Pure. */
export function buildDenoiseFilterChain(s: AudioFxSettings): string {
  const p = denoiseParams(s);
  const parts: string[] = [];
  if (s.highPass) parts.push(`highpass=f=${p.highPassHz}:poles=2`);
  if (s.humNotch === 50 || s.humNotch === 60) {
    // fundamental + 2nd/3rd/4th harmonics, narrow Q so voice is untouched
    for (const mult of [1, 2, 3, 4])
      parts.push(`bandreject=f=${s.humNotch * mult}:width_type=q:width=28`);
  }
  // tn=0 measured: track_noise=1 defeats nf on ffmpeg 6.0 (noise unchanged)
  parts.push(`afftdn=nr=${p.afftdnNr}:nf=${p.afftdnNf}:rf=${p.afftdnRf}:tn=0:ad=0.7`);
  parts.push(`agate=threshold=${p.gateThreshold}:ratio=${p.gateRatio}:attack=20:release=350:range=${p.gateRange}:detection=rms`);
  // voice EQ: cut mud, presence lift, gentle air (preset-scaled)
  const eqScale = s.voicePreset === 'none' ? 0 : 1;
  if (eqScale) {
    parts.push('equalizer=f=250:width_type=q:width=0.8:g=-2.5');
    parts.push('equalizer=f=3200:width_type=q:width=0.9:g=3');
    parts.push(`equalizer=f=6500:width_type=q:width=1.6:g=${(-Math.min(1, Math.max(0, s.deEsser)) * 5).toFixed(1)}`);
    parts.push('equalizer=f=9000:width_type=q:width=0.7:g=1.5');
  }
  parts.push(`acompressor=threshold=${p.compThreshold}:ratio=${p.compRatio}:attack=30:release=400:knee=6:makeup=1`);
  // v0.7.7 音量稳定: speechnorm levels whole sentences (measured on a
  // 6-sentence sample, sentence RMS spread 6.8 -> 3.8 dB, pause noise
  // still -62 dB). Single-pass loudnorm is DYNAMIC: its gain depends
  // on history (same-level sentences got +15.3 vs +9.6 dB), which is
  // exactly the 忽高忽低 Maria reported, so it is gone from the chain.
  if (s.volumeStabilize !== false) parts.push('speechnorm=e=12:r=0.0001:l=1', 'volume=-2dB');
  else if (s.normalize) parts.push('speechnorm=e=6.25:r=0.0001:l=1', 'volume=-1dB');
  parts.push('alimiter=limit=0.89:attack=5:release=80:level=false');
  parts.push('aresample=48000');
  return parts.join(',');
}

/** Voice chain for MP4/batch export + denoise preview render. Pure.
 *  Denoise applied -> full chain; otherwise 音量稳定 alone (default on)
 *  still levels sentences after 气口 cuts; both off -> plain resample. */
export function buildVoiceFilterChain(s: AudioFxSettings): string {
  if (s.enabled) return buildDenoiseFilterChain(s);
  if (s.volumeStabilize === false) return 'aresample=48000';
  const parts = ['highpass=f=80:poles=2'];
  if (s.humNotch === 50 || s.humNotch === 60) {
    for (const mult of [1, 2, 3, 4])
      parts.push(`bandreject=f=${s.humNotch * mult}:width_type=q:width=28`);
  }
  // Light spectral tidy first so speechnorm does not lift pause hiss
  // (measured pause noise -25 dB without it, -36 dB with it).
  parts.push('afftdn=nr=8:nf=-42:rf=-48:tn=0:ad=0.7');
  parts.push('speechnorm=e=8:r=0.0001:l=1', 'volume=-3dB');
  parts.push('alimiter=limit=0.89:attack=5:release=80:level=false');
  parts.push('aresample=48000');
  return parts.join(',');
}
