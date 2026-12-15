import { describe, expect, it, vi } from 'vitest';
import {
  VIRAL_RECIPE, SUBTITLE_PRESETS, shortPhraseCues, isEmphasisCue,
  SCENE_ASSETS, sceneSvgDataUrl, BGM_TRACKS, renderBgmSamples, renderSfxSamples,
  encodeWavMono, scoreThemes, planBroll, imagePromptFor, suggestCutTransitions,
  defaultImageGenSettings, buildImageRequest, parseImageResponse, generateImage,
} from '../src/lib/viral';
import { sanitizeEditable } from '../src/lib/projectImport';
import type { Cue } from '../src/lib/types';

const cue = (start: number, text: string, words?: Cue['words']): Cue =>
  ({ id: `c${start}`, start, end: start + 3, text, words });

describe('P0 viral recipe + dual subtitles', () => {
  it('recipe matches reference-film parameters', () => {
    expect(VIRAL_RECIPE.qikou.minPauseSec).toBe(0.4);
    expect(VIRAL_RECIPE.qikou.breathingPaddingSec).toBe(0.15); // measured: 0.08 over-cuts
    expect(VIRAL_RECIPE.baseScale).toBe(1.2);
    expect(VIRAL_RECIPE.targetLoudnessDb).toBe(-16);
    expect(SUBTITLE_PRESETS.viral.color).toBe('#ffe600');
    expect(100 - SUBTITLE_PRESETS.viral.bottomPct).toBeGreaterThanOrEqual(65);
    expect(100 - SUBTITLE_PRESETS.viral.bottomPct).toBeLessThanOrEqual(75);
    expect(SUBTITLE_PRESETS.emphasis.fontFamily).toMatch(/Georgia|serif/);
  });
  it('short-phrase mode: 2–4 words per cue, emphasis sentence stays whole', () => {
    const words = 'ang unang gawin mo ay manalangin sa Diyos araw araw'.split(' ')
      .map((word, i) => ({ word, start: i * 0.35, end: i * 0.35 + 0.3 }));
    const out = shortPhraseCues([
      cue(0, words.map(w => w.word).join(' '), words),
      cue(10, 'Ano ba ang ibig sabihin ng tunay na pakikipag-usap sa Diyos?'),
    ]);
    const viral = out.filter(c => c.style === 'viral');
    expect(viral.length).toBeGreaterThanOrEqual(3);
    for (const c of viral) expect(c.text.split(/\s+/).length).toBeLessThanOrEqual(4);
    const emph = out.filter(c => c.style === 'emphasis');
    expect(emph).toHaveLength(1);
    expect(emph[0].text).toContain('Ano ba ang ibig sabihin');
    expect(isEmphasisCue('Mahal ka ni Jesus!')).toBe(true);
    expect(isEmphasisCue('tapos pumunta kami sa palengke kahapon ng umaga')).toBe(false);
  });
});

describe('P1 built-in assets (procedural, royalty-free)', () => {
  it('at least 12 scene assets, SVG data URLs render', () => {
    expect(SCENE_ASSETS.length).toBeGreaterThanOrEqual(12);
    const themes = new Set(SCENE_ASSETS.map(s => s.theme));
    for (const th of ['prayer', 'sermon', 'family', 'nature', 'city', 'light'])
      expect(themes.has(th)).toBe(true);
    const url = sceneSvgDataUrl(SCENE_ASSETS[0]);
    expect(url.startsWith('data:image/svg+xml')).toBe(true);
    expect(decodeURIComponent(url)).toContain(SCENE_ASSETS[0].emoji);
  });
  it('at least 6 BGM tracks synthesize non-silent loops + WAV header', () => {
    expect(BGM_TRACKS.length).toBeGreaterThanOrEqual(6);
    for (const tr of BGM_TRACKS) {
      const s = renderBgmSamples(tr, 2, 8000);
      expect(s.length).toBe(16000);
      expect(Math.max(...Array.from(s.slice(4000, 8000)).map(Math.abs))).toBeGreaterThan(0.02);
    }
    const wav = encodeWavMono(renderSfxSamples('sfx-whoosh', 8000), 8000);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(renderSfxSamples('sfx-pop', 8000).length).toBeGreaterThan(0);
    expect(renderSfxSamples('sfx-chime', 8000).length).toBeGreaterThan(0);
  });
});

describe('P2 semantic B-roll planning (local lexicon)', () => {
  it('scores Tagalog themes', () => {
    expect(scoreThemes('manalangin tayo sa Diyos')[0].theme).toBe('prayer');
    expect(scoreThemes('ang pamilya ko ay mahal ko')[0].theme).toBe('family');
    expect(scoreThemes('pagod na ako sa trabaho')[0].theme).toBe('work');
    expect(scoreThemes('liwanag at pag-asa sa umaga')[0].theme).toBe('light');
  });
  it('plan respects gap, alternates layouts, 3–5s, carries prompt', () => {
    const cues: Cue[] = [];
    const lines = [
      'manalangin tayo sa Diyos ngayon', 'ang pamilya ay nagdasal sa hapag',
      'pagod sa trabaho buong araw', 'liwanag ng umaga at pag-asa',
      'binabasa ang Biblia araw araw', 'mahal ka ni Jesus kapatid',
      'gabi na at kailangan ng pahinga', 'sa simbahan tayo magsamba',
    ];
    lines.forEach((text, i) => cues.push(cue(5 + i * 14, text)));
    // dense duplicate hits must be thinned by the gap rule
    cues.push(cue(6, 'manalangin manalangin dasal'));
    const plan = planBroll(cues, 140);
    expect(plan.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < plan.length; i++)
      expect(plan[i].start - plan[i - 1].start).toBeGreaterThanOrEqual(8);
    for (const b of plan) {
      expect(b.end - b.start).toBeGreaterThanOrEqual(3);
      expect(b.end - b.start).toBeLessThanOrEqual(5);
      expect(b.prompt).toContain('9:16');
      expect(b.source).toBe('builtin');
      expect(b.imageUrl).toBe(''); // built-in asset, not a faked AI image
    }
    expect(plan[0].layout).toBe('split');
    expect(plan[1].layout).toBe('full');
    expect(imagePromptFor('prayer', 'manalangin')).toMatch(/praying/i);
  });
  it('cut transitions alternate and first clip is None', () => {
    expect(suggestCutTransitions(5)).toEqual(['None', 'Fade', 'Zoom', 'Fade', 'Cinematic']);
  });
});

describe('P2 AI image API layer (mock, no real key)', () => {
  it('default off; refuses without key / non-https', async () => {
    const s = defaultImageGenSettings();
    expect(s.enabled).toBe(false);
    await expect(generateImage(s, 'x')).rejects.toThrow(/待接入/);
    await expect(generateImage({ ...s, enabled: true }, 'x')).rejects.toThrow(/待接入/);
    await expect(generateImage({ ...s, enabled: true, apiKey: 'k', endpoint: 'http://x' }, 'x'))
      .rejects.toThrow(/https/);
  });
  it('builds OpenAI-compatible request and parses b64/url/error', async () => {
    const s = { ...defaultImageGenSettings(), enabled: true, apiKey: 'sk-test' };
    const { url, init } = buildImageRequest(s, 'a prayer scene');
    expect(url).toContain('/images/generations');
    expect((init.headers as any).Authorization).toBe('Bearer sk-test');
    expect(JSON.parse(init.body as string)).toMatchObject({ model: s.model, n: 1 });
    expect(parseImageResponse({ data: [{ b64_json: 'AAA' }] })).toBe('data:image/png;base64,AAA');
    expect(parseImageResponse({ data: [{ url: 'https://cdn.example/a.png' }] }))
      .toBe('https://cdn.example/a.png');
    expect(() => parseImageResponse({ error: { message: 'bad model' } })).toThrow('bad model');
    const okFetch = vi.fn(async () => ({ ok: true, status: 200,
      json: async () => ({ data: [{ b64_json: 'BBB' }] }) })) as any;
    await expect(generateImage(s, 'p', okFetch)).resolves.toContain('BBB');
    const errFetch = vi.fn(async () => ({ ok: false, status: 401,
      json: async () => ({ error: { message: 'invalid key' } }) })) as any;
    await expect(generateImage(s, 'p', errFetch)).rejects.toThrow(/401.*invalid key/);
  });
  it('imported project broll: remote image URLs stripped, builtin kept', () => {
    const s = sanitizeEditable({
      broll: [
        { id: 'a', start: 1, end: 5, layout: 'split', assetId: 'scene-prayer', theme: 'prayer',
          label: 'Prayer', imageUrl: 'https://evil.example/track.png', prompt: 'p', lineText: 'l', source: 'ai' },
        { id: 'b', start: 9, end: 13, layout: 'full', assetId: '', theme: 'light',
          label: 'Light', imageUrl: 'data:image/png;base64,AAA', prompt: '', lineText: '', source: 'ai' },
      ],
      subStyle: 'viral', cardFrame: true, cardColor: '#f6c9d4',
      cues: [{ id: 'c', start: 0, end: 1, text: 'x', style: 'viral' }],
    });
    expect(s.broll[0].imageUrl).toBe('');
    expect(s.broll[0].assetId).toBe('scene-prayer');
    expect(s.broll[1].imageUrl).toContain('data:image');
    expect(s.subStyle).toBe('viral');
    expect(s.cardFrame).toBe(true);
    expect(s.cues[0].style).toBe('viral');
  });
});
