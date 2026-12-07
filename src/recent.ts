// Recently visited, from real visits: each entry remembers the exact record and how to open it again.
export type Visit = { key: string; kind: 'project' | 'mo' | 'page'; id: string; title: string; sub: string; target: string; at: number };
const KEY = 'home.recent.v1', EVENT = 'home-recent-change';

export function readVisits(): Visit[] {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]') } catch { return [] }
}

/** Call when a record or page is opened. The newest visit goes first; one entry per record. */
export function rememberVisit(v: Omit<Visit, 'at' | 'key'>) {
  const key = `${v.kind}:${v.id}`, list = readVisits().filter(x => x.key !== key);
  localStorage.setItem(KEY, JSON.stringify([{ ...v, key, at: Date.now() }, ...list].slice(0, 12)));
  window.dispatchEvent(new Event(EVENT));
}

/** Put the record back in place (the same keys the pages read), then go to it. */
export function openVisit(v: Visit) {
  if (v.kind === 'project') localStorage.setItem('projects.selected', v.id);
  if (v.kind === 'mo') sessionStorage.setItem('mo.selected', v.id);
  window.dispatchEvent(new CustomEvent('portal-navigate', { detail: v.target }));
}

export const VISITS_EVENT = EVENT;

export function ago(at: number) {
  const m = Math.round((Date.now() - at) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h ago` : h < 48 ? 'yesterday' : `${Math.floor(h / 24)} days ago`;
}
