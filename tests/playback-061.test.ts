import { describe, it, expect } from 'vitest';
import { newStallState, stallTick } from '../src/lib/playback';
import { pickInstalledModel } from '../src/lib/asr';

describe('playback stall watchdog (v0.6.1)', () => {
  it('advancing clock is ok and resets recoveries', () => {
    const s = { lastTime: 10, lastAdvanceAt: 0, recoveries: 1 };
    const r = stallTick(s, 1000, true, false, 11);
    expect(r.verdict).toBe('ok');
    expect(r.state.recoveries).toBe(0);
  });
  it('UI playing but element paused recovers once, then gives up after stall window', () => {
    let s = newStallState(0, 89.14);
    let r = stallTick(s, 1000, true, true, 89.14);
    expect(r.verdict).toBe('recover');
    s = r.state;
    r = stallTick(s, 2000, true, true, 89.14);
    expect(r.verdict).toBe('ok'); // within grace window after recovery
    r = stallTick(s, 4500, true, true, 89.14);
    expect(r.verdict).toBe('give-up');
  });
  it('frozen clock while not paused recovers then gives up', () => {
    let s = newStallState(0, 5);
    expect(stallTick(s, 2000, true, false, 5).verdict).toBe('ok');
    let r = stallTick(s, 3100, true, false, 5);
    expect(r.verdict).toBe('recover');
    r = stallTick(r.state, 6500, true, false, 5);
    expect(r.verdict).toBe('give-up');
  });
  it('not playing never stalls', () => {
    const s = newStallState(0, 5);
    expect(stallTick(s, 99999, false, true, 5).verdict).toBe('ok');
  });
});

describe('pickInstalledModel (v0.6.1)', () => {
  it('keeps selected when installed', () => {
    expect(pickInstalledModel('small', ['small', 'medium'])).toBe('small');
  });
  it('falls back to downloaded medium when default small missing (Maria case)', () => {
    expect(pickInstalledModel('small', ['medium'])).toBe('medium');
  });
  it('prefers largest installed', () => {
    expect(pickInstalledModel('small', ['tiny', 'base'])).toBe('base');
  });
  it('null when nothing installed', () => {
    expect(pickInstalledModel('small', [])).toBeNull();
  });
});
