import { useEffect, useState } from 'react';
import { seedMOs, type MO, type MOLine } from './production-data';

export const EXTRA_MO_KEY = 'mo.extra.v1';
const EVENT = 'mo-extra-change';

function readExtra(): MO[] {
  try {
    const value = JSON.parse(localStorage.getItem(EXTRA_MO_KEY) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function useExtraMOs() {
  const [extra, setExtraState] = useState<MO[]>(readExtra);
  useEffect(() => {
    const sync = () => setExtraState(readExtra());
    const storage = (event: StorageEvent) => event.key === EXTRA_MO_KEY && sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', storage);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', storage);
    };
  }, []);
  const setExtra = (next: MO[] | ((current: MO[]) => MO[])) => {
    const value = typeof next === 'function' ? next(readExtra()) : next;
    localStorage.setItem(EXTRA_MO_KEY, JSON.stringify(value));
    setExtraState(value);
    window.dispatchEvent(new Event(EVENT));
  };
  return [extra, setExtra] as const;
}

export function nextMONumber(extra: MO[]) {
  const number = Math.max(0, ...[...seedMOs, ...extra].map((mo) => Number(mo.id) || 0)) + 1;
  return String(number).padStart(5, '0');
}

// Edits made on an MO (fields, frames, components, times, notes), saved per MO so every page sees them.
const EDITS_KEY = 'mo.edits.v1';
const EDITS_EVENT = 'mo-edits-change';
export type MOEdits = Record<string, Partial<MO>>;
export function readMOEdits(): MOEdits {
  try {
    const value = JSON.parse(localStorage.getItem(EDITS_KEY) || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}
export function editMO(id: string, patch: Partial<MO>) {
  const all = readMOEdits();
  localStorage.setItem(EDITS_KEY, JSON.stringify({ ...all, [id]: { ...all[id], ...patch } }));
  window.dispatchEvent(new Event(EDITS_EVENT));
}
export function useMOEdits() {
  const [edits, setEdits] = useState<MOEdits>(readMOEdits);
  useEffect(() => {
    const sync = () => setEdits(readMOEdits());
    const names = [EDITS_EVENT, 'storage', 'portal-remount'];
    names.forEach((name) => window.addEventListener(name, sync));
    return () => names.forEach((name) => window.removeEventListener(name, sync));
  }, []);
  return edits;
}

/** Reads Chase's takeoff CSV. Color and length are ignored: color comes from Job Tracking, size is the standard 24 ft. */
export function parseTakeoffCsv(text: string, jobColor: string): { lines: MOLine[]; sticks: number; unusual: string[]; error?: string } {
  const split = (row: string) => {
    const out: string[] = [];
    let cell = '', quoted = false;
    for (let i = 0; i < row.length; i++) {
      const c = row[i];
      if (c === '"') { if (quoted && row[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
      else if (c === ',' && !quoted) { out.push(cell); cell = ''; }
      else cell += c;
    }
    return [...out, cell].map((value) => value.replace(/[^\x20-\x7e]/g, '').trim());
  };
  const rows = text.split(/\r?\n/).filter((row) => row.trim()).map(split);
  const head = rows[0] ?? [];
  const at = (name: string) => head.indexOf(name);
  const none = { lines: [], sticks: 0, unusual: [] };
  if (at('ProductCode') < 0 || at('Quantity') < 0) return { ...none, error: 'This is not a takeoff CSV: the ProductCode and Quantity columns are missing.' };
  const good = rows.slice(1).filter((row) => row[at('ProductCode')]);
  if (!good.length) return { ...none, error: 'This CSV has no components in it.' };
  const bad = good.find((row) => !(Number(row[at('Quantity')]) > 0));
  if (bad) return { ...none, error: `${bad[at('ProductCode')]} has no quantity. Fix the CSV and import it again.` };
  const unusual: string[] = [];
  const lines = good.map((row, index) => {
    const inches = Number(row[at('PatternLength')]);
    const standard = !inches || (inches >= 280 && inches <= 296);
    if (!standard) unusual.push(row[at('ProductCode')]);
    return { id: `csv${index}`, code: row[at('ProductCode')], description: row[at('Stick_Function')] || '', color: jobColor, size: standard ? '24' : '', qty: Number(row[at('Quantity')]) };
  });
  return { lines, sticks: lines.reduce((sum, line) => sum + line.qty, 0), unusual };
}
