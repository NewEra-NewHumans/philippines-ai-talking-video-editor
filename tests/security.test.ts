import { describe, it, expect } from 'vitest';
import { sanitizeEditable } from '../src/lib/projectImport';

describe('project import sanitization (untrusted JSON)', () => {
  it('strips remote sticker URLs so imported projects cannot phone home', () => {
    const s = sanitizeEditable({ stickers: [
      { id: 'a', imageUrl: 'https://evil.example.com/track.png', start: 0, end: 1 },
      { id: 'b', imageUrl: 'data:image/png;base64,AAAA', start: 0, end: 1 },
      { id: 'c', imageUrl: 'javascript:alert(1)', start: 0, end: 1 },
    ] });
    expect(s.stickers[0].imageUrl).toBe('');
    expect(s.stickers[1].imageUrl).toContain('data:image/');
    expect(s.stickers[2].imageUrl).toBe('');
  });
  it('clamps numbers, caps arrays, validates aspect/color', () => {
    const s = sanitizeEditable({
      aspect: 'evil', subColor: 'red; background:url(x)', subSize: 99999,
      clips: Array.from({ length: 9999 }, () => ({ in: -5, out: 1e12, transitionDur: 99 })),
      cues: [{ start: 'x', end: null, text: 'hi' }],
    });
    expect(s.aspect).toBe('9:16');
    expect(s.subColor).toBe('#ffffff');
    expect(s.subSize).toBeLessThanOrEqual(80);
    expect(s.clips.length).toBeLessThanOrEqual(5000);
    expect(s.clips[0].in).toBe(0);
    expect(s.clips[0].out).toBeLessThanOrEqual(86400);
    expect(s.cues[0].text).toBe('hi');
  });
  it('drops prototype-pollution keys and non-scalar settings', () => {
    const raw = JSON.parse('{"filter":{"__proto__":{"polluted":true},"brightness":1.2,"nested":{"x":1}}}');
    const s = sanitizeEditable(raw);
    expect(({} as any).polluted).toBeUndefined();
    expect(s.filter.brightness).toBe(1.2);
    expect(s.filter.nested).toBeUndefined();
  });
  it('handles garbage input', () => {
    expect(sanitizeEditable(null).clips).toEqual([]);
    expect(sanitizeEditable('nope').cues).toEqual([]);
    expect(sanitizeEditable({ clips: 'x' }).clips).toEqual([]);
  });
});
