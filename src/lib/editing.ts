/**
 * v0.7.3 shared editing helpers: drag-drop import validation, draft/applied
 * dirty checks, timeline sound deletion guard. Pure and unit-tested.
 */
export const VIDEO_EXTS = ['mp4', 'mov', 'webm', 'mkv', 'm4v', 'avi', 'mpg', 'mpeg', 'wmv', 'flv', 'ts', 'mts'];
export function isVideoFile(name: string, type = ''): boolean {
  if (type.startsWith('video/')) return true;
  const ext = String(name || '').split('.').pop()?.toLowerCase() || '';
  return VIDEO_EXTS.includes(ext);
}
export interface DropClassification<T> { videos: T[]; rejected: T[]; }
export function classifyDrop<T extends { name: string; type?: string }>(files: ArrayLike<T> | T[]): DropClassification<T> {
  const videos: T[] = []; const rejected: T[] = [];
  for (const f of Array.from(files as ArrayLike<T>))
    (isVideoFile(f.name, f.type || '') ? videos : rejected).push(f);
  return { videos, rejected };
}

/** Deep-equal via JSON for plain settings objects (draft vs applied). */
export function settingsEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
export const isDirty = (draft: unknown, applied: unknown) => !settingsEqual(draft, applied);

/** True when keyboard focus is in a text-editing element (Delete must not
 *  delete timeline items while the user edits text/numbers). */
export function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.isContentEditable === true
    || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName.toUpperCase());
}
export function isDeleteKey(key: string): boolean {
  return key === 'Delete' || key === 'Backspace';
}
/** Remove a sound placement by id; returns a new array (undoable via commit). */
export function removePlacement<T extends { id: string }>(list: T[], id: string | null): T[] {
  if (!id) return list;
  return list.filter(p => p.id !== id);
}
