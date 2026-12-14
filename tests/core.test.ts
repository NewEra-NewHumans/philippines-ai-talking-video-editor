import { describe, it, expect } from 'vitest';
import { detectSilence, PRESETS } from '../src/lib/silence';
import { parseSrt, cuesToSrt } from '../src/lib/srt';
import { buildFfmpegCommand, heuristicCategory } from '../src/lib/ffmpeg';

function toneWithGaps() {
  const sr = 16000, s = new Float32Array(sr * 6);
  const fill = (a: number, b: number, amp = 0.5) => { for (let i = a*sr; i < b*sr; i++) s[i] = amp * Math.sin(2*Math.PI*220*i/sr); };
  fill(0, 2); fill(3.5, 6); // 1.5s silence between 2.0 and 3.5
  return { s, sr };
}
describe('silence detection', () => {
  it('finds the long gap and keeps speech', () => {
    const { s, sr } = toneWithGaps();
    const { silence, kept } = detectSilence(s, sr, PRESETS.standard);
    expect(silence.length).toBe(1);
    expect(silence[0].start).toBeGreaterThan(2.0); expect(silence[0].end).toBeLessThan(3.5);
    expect(kept.length).toBe(2);
    const keptDur = kept.reduce((a,k)=>a+k.end-k.start,0);
    expect(keptDur).toBeLessThan(5.2); expect(keptDur).toBeGreaterThan(4.2);
  });
  it('gentle preset keeps more than aggressive', () => {
    const { s, sr } = toneWithGaps();
    const g = detectSilence(s, sr, PRESETS.gentle).kept.reduce((a,k)=>a+k.end-k.start,0);
    const a = detectSilence(s, sr, PRESETS.aggressive).kept.reduce((a,k)=>a+k.end-k.start,0);
    expect(g).toBeGreaterThan(a);
  });
  it('no silence in continuous tone', () => {
    const sr = 16000, s = new Float32Array(sr*2).map((_,i)=>0.5*Math.sin(i/10));
    expect(detectSilence(s, sr, PRESETS.standard).silence.length).toBe(0);
  });
});
describe('SRT', () => {
  it('round-trips cues', () => {
    const cues = [{ id:'a', start: 1.5, end: 3.25, text: 'Kumusta kayo!' }, { id:'b', start: 4, end: 6, text: 'Welcome to my channel' }];
    const back = parseSrt(cuesToSrt(cues));
    expect(back.length).toBe(2); expect(back[0].text).toBe('Kumusta kayo!');
    expect(Math.abs(back[0].start-1.5)).toBeLessThan(0.01); expect(Math.abs(back[1].end-6)).toBeLessThan(0.01);
  });
  it('parses CRLF and multiline text', () => {
    const back = parseSrt('1\r\n00:00:01,000 --> 00:00:02,500\r\nLine one\r\nline two\r\n');
    expect(back[0].text).toContain('line two');
  });
});
describe('ffmpeg builder + heuristic category', () => {
  it('builds concat command with trims', () => {
    const cmd = buildFfmpegCommand('in.mp4', [{id:'1',name:'a',in:0,out:5,transition:'Fade',transitionDur:0.4},{id:'2',name:'b',in:8,out:12,transition:'Fade',transitionDur:0.4}], '9:16', 'subs.srt', 'out.mp4');
    const joined = cmd.join(' ');
    expect(joined).toContain('concat=n=2'); expect(joined).toContain('1080:1920'); expect(joined).toContain('libx264');
  });
  it('heuristic category from filename', () => {
    expect(heuristicCategory('funny-laugh.mp3').category).toBe('Funny');
    expect(heuristicCategory('random123.wav').category).toBe('Uncategorized');
  });
});
