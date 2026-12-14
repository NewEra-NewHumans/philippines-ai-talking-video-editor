import type { Cue } from './types';
const ts = (s: number) => { const h = Math.floor(s/3600), m = Math.floor(s%3600/60), sec = Math.floor(s%60), ms = Math.round((s%1)*1000); return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')},${String(ms).padStart(3,'0')}`; };
const parseTs = (t: string) => { const m = t.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/); if (!m) return 0; return +m[1]*3600 + +m[2]*60 + +m[3] + +m[4]/1000; };
export function cuesToSrt(cues: Cue[]): string {
  return [...cues].sort((a,b)=>a.start-b.start).map((c,i)=>`${i+1}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}\n`).join('\n');
}
export function parseSrt(text: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of text.replace(/\r/g,'').split(/\n\n+/)) {
    const lines = block.split('\n').filter(l=>l.trim()!=='');
    const ti = lines.findIndex(l=>l.includes('-->'));
    if (ti < 0) continue;
    const [a,b] = lines[ti].split('-->');
    cues.push({ id: Math.random().toString(36).slice(2,10), start: parseTs(a), end: parseTs(b), text: lines.slice(ti+1).join('\n') });
  }
  return cues;
}
