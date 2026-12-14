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
}
export const defaultAudioFx = (): AudioFxSettings => ({
  enabled: false, highPass: true, humNotch: 0, noiseReduction: 0.4,
  voicePreset: 'clear', compressor: 0.4, deEsser: 0.3,
  normalize: false, targetLoudnessDb: -16, bgmDucking: 0.5,
});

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
  const nr = Math.min(1, Math.max(0, s.noiseReduction));
  const comp = Math.min(1, Math.max(0, s.compressor));
  return {
    highPassHz: s.highPass ? 80 : 10,
    notchHz: s.humNotch === 50 || s.humNotch === 60 ? s.humNotch : null,
    // stronger reduction = gate opens only for louder signal, closes deeper
    gateThresholdDb: -52 + nr * 22,          // -52 .. -30 dBFS
    gateFloorGain: 0.25 * (1 - nr) + 0.02,   // 0.27 .. 0.02
    shelfCutDb: -nr * 9,
    eq: EQ_PRESETS[s.voicePreset] || [],
    compThresholdDb: -12 - comp * 18,        // -12 .. -30
    compRatio: 1 + comp * 7,                 // 1 .. 8
    compAttack: 0.003 + (1 - comp) * 0.01,
    compRelease: 0.18 + comp * 0.15,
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

/* ---------------- Web Audio chain ---------------- */
export interface AudioChain {
  input: GainNode;
  output: GainNode;
  setSettings: (s: AudioFxSettings, normGainDb: number) => void;
  dispose: () => void;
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
  const gate = ctx.createGain();
  const analyser = ctx.createAnalyser(); analyser.fftSize = 1024;
  const shelf = ctx.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = 220;
  const eqNodes = [0, 1, 2, 3].map(() => { const f = ctx.createBiquadFilter(); f.type = 'peaking'; return f; });
  const deEss = ctx.createBiquadFilter(); deEss.type = 'peaking'; deEss.frequency.value = 6500; deEss.Q.value = 1.6;
  const comp = ctx.createDynamicsCompressor();
  const norm = ctx.createGain();
  const output = ctx.createGain();
  input.connect(hp); hp.connect(notch); notch.connect(gate);
  gate.connect(shelf); gate.connect(analyser);
  let node: AudioNode = shelf;
  for (const f of eqNodes) { node.connect(f); node = f; }
  node.connect(deEss); deEss.connect(comp); comp.connect(norm); norm.connect(output);

  let params = audioParams(initial);
  let raf = 0; let disposed = false;
  const buf = new Float32Array(analyser.fftSize);
  const gateLoop = () => {
    if (disposed) return;
    analyser.getFloatTimeDomainData(buf as Float32Array<ArrayBuffer>);
    const db = measureRmsDb(buf);
    const open = db > params.gateThresholdDb;
    const target = open ? 1 : params.gateFloorGain;
    gate.gain.setTargetAtTime(target, ctx.currentTime, open ? 0.008 : 0.09);
    raf = requestAnimationFrame(gateLoop);
  };
  gateLoop();

  const setSettings = (s: AudioFxSettings, normGainDb: number) => {
    params = audioParams(s);
    hp.frequency.value = params.highPassHz;
    notch.frequency.value = params.notchHz ?? 50;
    notch.gain.value = params.notchHz ? -38 : 0;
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
    norm.gain.value = s.normalize ? dbToGain(normGainDb) : 1;
  };
  setSettings(initial, 0);
  return {
    input, output, setSettings,
    dispose: () => { disposed = true; cancelAnimationFrame(raf); try { input.disconnect(); output.disconnect(); } catch { /* noop */ } },
  };
}
