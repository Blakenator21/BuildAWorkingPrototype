// Things every page shares: the real clock, real attached files, and one "are you sure / type a value" window.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

const tell = (message: string) => window.dispatchEvent(new CustomEvent('portal-notify', { detail: message }));

/** Put a real entry under the bell. `target` is the page it opens, such as 'inventory:confirmations'. It doesn't email anyone. */
export const postNotice = (title: string, body: string, target: string) => window.dispatchEvent(new CustomEvent('portal-notice', { detail: { title, body, target } }));

/* ---------- clock: this computer's local date and time (not UTC, which is a day ahead in the evening) ---------- */
const two = (n: number) => String(n).padStart(2, '0');
export const dayOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const todayISO = () => dayOf(new Date());
export const nowISO = () => { const d = new Date(); return `${dayOf(d)}T${two(d.getHours())}:${two(d.getMinutes())}` };

/* ---------- big lists: only the changes are saved (edits, new and removed records) ---------- */
type Rec = { id: string; [k: string]: string | number | boolean };
export type Diff = { patch: Record<string, Partial<Rec>>; added: Rec[]; removed: string[] };
export const emptyDiff = (): Diff => ({ patch: {}, added: [], removed: [] });
export function applyDiff(seed: Rec[], d: Diff): Rec[] { const gone = new Set(d.removed); return [...d.added, ...seed.filter(r => !gone.has(r.id)).map(r => d.patch[r.id] ? { ...r, ...d.patch[r.id] } as Rec : r)] }
export function makeDiff(seed: Rec[], next: Rec[]): Diff {
  const byId = new Map(seed.map(r => [r.id, r])), seen = new Set<string>(), d = emptyDiff();
  next.forEach(r => { const o = byId.get(r.id); if (!o) { d.added.push(r); return } seen.add(r.id); const p: Partial<Rec> = {}; let any = false; for (const k in r) if (r[k] !== o[k]) { p[k] = r[k]; any = true } if (any) d.patch[r.id] = p });
  seed.forEach(r => { if (!seen.has(r.id)) d.removed.push(r.id) });
  return d;
}

/* ---------- files: kept in this browser (IndexedDB) until the portal has shared storage ---------- */
// `place` says what the file belongs to, such as "mo:339:Rhino 1350". Misa: swap keepFile and getFile for the server.
const memory = new Map<string, File>();
const keyOf = (place: string, name: string) => `${place}/${name}`;
function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('1cg-portal-files', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('files', mode), request = run(tx.objectStore('files'));
      tx.oncomplete = () => { db.close(); resolve(request.result) };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error) };
    };
  });
}

/** Keep the real file. Returns false when the browser could only hold it until the page reloads. */
export async function keepFile(place: string, file: File): Promise<boolean> {
  try { await store('readwrite', s => s.put(file, keyOf(place, file.name))); return true }
  catch { memory.set(keyOf(place, file.name), file); tell(`${file.name} couldn't be saved in this browser. It stays open until you reload.`); return false }
}
export async function getFile(place: string, name: string): Promise<File | undefined> {
  const held = memory.get(keyOf(place, name));
  if (held) return held;
  try { return (await store('readonly', s => s.get(keyOf(place, name)))) as File | undefined } catch { return undefined }
}

export type KeptFile = { key: string; place: string; file: File };
/** Every file kept in this browser. */
export async function allFiles(): Promise<KeptFile[]> {
  const keys = (await store('readonly', s => s.getAllKeys())) as string[], files = (await store('readonly', s => s.getAll())) as File[];
  return keys.map((key, i) => ({ key, place: key.slice(0, key.lastIndexOf('/')), file: files[i] }));
}
/** Used by Restore only. */
export const putRawFile = (key: string, file: File) => store('readwrite', s => s.put(file, key));

/** Ask the person for one file. Nothing comes back if they cancel. */
export const pickFile = (accept: string) => new Promise<File | undefined>(resolve => {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = accept;
  input.onchange = () => resolve(input.files?.[0]);
  input.oncancel = () => resolve(undefined);
  input.click();
});

/** Open the kept file. PDFs, pictures and text open in a tab; anything else downloads. */
export async function openFile(place: string, name: string) {
  const file = await getFile(place, name);
  if (!file) { tell(`${name} is only a name here. The file itself hasn't been uploaded in this browser.`); return }
  const url = URL.createObjectURL(file);
  if (/^(application\/pdf|image\/(png|jpeg|gif|webp)|text\/plain)$/.test(file.type)) window.open(url, '_blank', 'noopener,noreferrer');
  else { const a = document.createElement('a'); a.href = url; a.download = name; a.click() }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/* ---------- ask: one window instead of the browser's own pop-ups ---------- */
export type Question = { title: string; text?: string; ok?: string; label?: string; value?: string; type?: 'text' | 'number'; /** Pick one of these instead of typing. */ options?: string[]; check?: (value: string) => string | undefined };
type Pending = Question & { answer: (value: string | null) => void };
let show: ((question: Pending) => void) | null = null;

/** Null means cancelled. Without a label it only asks yes or no, and yes gives back ''. */
export const ask = (question: Question) => new Promise<string | null>(resolve => { if (show) show({ ...question, answer: resolve }); else resolve(null) });
export const sure = async (title: string, text?: string, ok = 'Remove') => (await ask({ title, text, ok })) !== null;

export function AskHost() {
  const [question, setQuestion] = useState<Pending | null>(null), [value, setValue] = useState('');
  useEffect(() => { show = next => { setQuestion(old => { old?.answer(null); return next }); setValue(next.value ?? '') }; return () => { show = null } }, []);
  if (!question) return null;
  const problem = question.label ? (value.trim() ? question.check?.(value.trim()) : 'empty') : undefined;
  const close = (answer: string | null) => { setQuestion(null); question.answer(answer) };
  return createPortal(<div className="overlay" onMouseDown={() => close(null)}>
    <form className="modal" role="dialog" aria-modal="true" aria-label={question.title} onMouseDown={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close(null) } }} onSubmit={e => { e.preventDefault(); if (!problem) close(value.trim()) }}>
      <div className="modal-head"><h2>{question.title}</h2></div>
      <div className="form">{question.text && <p>{question.text}</p>}{question.label && <label><span>{question.label}</span>{question.options ? <select autoFocus value={value} onChange={e => setValue(e.target.value)}>{!question.value && <option value="">Choose</option>}{question.options.map(o => <option key={o}>{o}</option>)}</select> : <input autoFocus type={question.type ?? 'text'} step="any" value={value} onChange={e => setValue(e.target.value)} />}{problem && problem !== 'empty' && <small role="alert">{problem}</small>}</label>}</div>
      <div className="modal-actions"><button type="button" className="button secondary" autoFocus={!question.label} onClick={() => close(null)}>Cancel</button><button type="submit" className="button" disabled={!!problem}>{question.ok ?? 'OK'}</button></div>
    </form></div>, document.body);
}
