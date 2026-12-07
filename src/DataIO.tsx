// One Import and one Export for the whole portal. Each list describes itself once (a `List`), and the two
// windows, the templates, the import history and the Data Center page all work from that description.
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import { excelDate, fromCsv, readSheets, saveBlob, toCsv, toXlsx, type Cell, type Sheet } from './Sheets';
import './DataIO.css';

export type Row = { id: string; [k: string]: string | number | boolean | undefined };
/** `ro` columns are exported but never imported. `also` holds other names the column goes by in people's files. */
export type Field = { k: string; l: string; t?: 'text' | 'num' | 'date' | 'time' | 'bool' | 'sel'; o?: string[]; ro?: boolean; need?: boolean; also?: string[] };
export type List = {
  id: string; group: string; title: string; page: string; fields: Field[];
  /** The columns that together say which record a row is. */
  keys: string[];
  /** Key columns that only count when the file has them. */
  soft?: string[];
  rows: () => Row[];
  /** Saves the whole list. Leave it out for lists that can only be exported. */
  write?: (rows: Row[]) => void;
  /** What a new row starts with. `values` is what the file says about it. */
  blank?: (rows: Row[], values: Partial<Row>) => Partial<Row>;
  /** A problem with one row that the column types can't catch. */
  check?: (row: Partial<Row>) => string | undefined;
  note?: string;
};
export type ImportEntry = { id: string; list: string; title: string; file: string; at: string; added: Row[]; changed: { id: string; before: Partial<Row>; after: Partial<Row> }[]; undone?: string };
export type ExportJob = { title: string; cols: { k: string; l: string }[]; shown: Row[]; all?: Row[]; selected?: Row[] };

const tell = (m: string) => window.dispatchEvent(new CustomEvent('portal-notify', { detail: m }));
const read = <T,>(k: string, f: T): T => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? f } catch { return f } };
const norm = (s: string) => s.toLowerCase().replace(/#/g, 'number').replace(/[^a-z0-9]/g, '');
const HISTORY = 'dataio.history.v1', MAPS = 'dataio.maps.v1', KEEP = 20;

/* ---------- the lists ---------- */
const providers: (() => List[])[] = [];
/** Pages add their lists here when they load. The function runs each time, so projects added later are included. */
export const addLists = (fn: () => List[]) => { providers.push(fn) };
// A page module loaded twice (hot reload, or two chunks) must not list its lists twice: the last one wins.
export const allLists = () => [...new Map(providers.flatMap(fn => fn()).map(l => [l.id, l])).values()];
export const findList = (id: string) => allLists().find(l => l.id === id);
/** Redraw every open page from what was just saved. */
const redraw = () => ['production-change', 'projects-edits-change', 'attendance-change', 'portal-remount'].forEach(n => window.dispatchEvent(new Event(n)));

/* ---------- open the windows from anywhere ---------- */
let showExport: ((j: ExportJob) => void) | null = null, showImport: ((l: List) => void) | null = null;
export const openExport = (job: ExportJob) => showExport?.(job);
export const openImport = (list: List | string) => { const l = typeof list === 'string' ? findList(list) : list; if (l?.write) showImport?.(l) };
/** For pages that already build simple rows, such as { Vendor: 'Kawneer', Qty: 4 }. */
export function exportPlain(title: string, shown: Record<string, Cell>[], more: { all?: Record<string, Cell>[]; selected?: Record<string, Cell>[] } = {}) {
  const first = shown[0] ?? more.selected?.[0] ?? more.all?.[0];
  if (!first) { tell('There is nothing to export here.'); return }
  const ids = (l?: Record<string, Cell>[]) => l?.map((r, i) => ({ ...r, id: String(i) }) as Row);
  openExport({ title, cols: Object.keys(first).map(k => ({ k, l: k })), shown: ids(shown)!, all: ids(more.all), selected: ids(more.selected) });
}
export const exportList = (l: List) => openExport({ title: l.title, cols: l.fields, shown: l.rows() });
/** An empty Excel file with the right column names. */
export function template(l: List) {
  const cols = l.fields.filter(f => !f.ro);
  saveBlob(`${l.title} template.xlsx`, toXlsx(l.title, [cols.map(f => f.l)])); tell(`${l.title} template downloaded`);
}

/* ---------- export ---------- */
function printRows(title: string, rows: Cell[][]) {
  const esc = (s: Cell) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const html = `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title><style>@page{size:landscape;margin:12mm}body{font:11px system-ui;color:#171717;margin:24px}h1{font-size:18px;margin:0 0 2px}p{color:#666;margin:0 0 12px;padding-bottom:10px;border-bottom:2px solid #c8252c}table{width:100%;border-collapse:collapse}th,td{padding:4px 6px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}thead{display:table-header-group}tr{break-inside:avoid}button{float:right;padding:8px 14px;border:0;border-radius:5px;background:#c8252c;color:#fff;font:600 12px system-ui}@media print{button{display:none}body{margin:0}}</style><button onclick="print()">Print or save as PDF</button><h1>${esc(title)}</h1><p>First Choice Glass, ${esc(new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }))}, ${rows.length - 1} rows</p><table><thead><tr>${rows[0].map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  if (!window.open(url, '_blank')) tell('The browser blocked the print page. Allow pop-ups here, or export to Excel.');
  setTimeout(() => URL.revokeObjectURL(url), 300000);
}
function ExportWindow({ job, close }: { job: ExportJob; close: () => void }) {
  type Which = 'selected' | 'shown' | 'all';
  const choices = ([['selected', 'Selected rows', job.selected], ['shown', job.all ? 'Rows in the current filter' : 'All rows', job.shown], ['all', 'All rows', job.all]] as [Which, string, Row[] | undefined][]).filter(c => c[2]?.length);
  const [which, setWhich] = useState<Which>(choices[0]?.[0] ?? 'shown'), [kind, setKind] = useState<'xlsx' | 'csv' | 'print'>('xlsx'), [off, setOff] = useState(new Set<string>());
  const rows = choices.find(c => c[0] === which)?.[2] ?? [], cols = job.cols.filter(c => !off.has(c.k));
  const go = () => {
    const grid: Cell[][] = [cols.map(c => c.l), ...rows.map(r => cols.map(c => { const v = r[c.k]; return v === true ? 'Yes' : v === false ? 'No' : v ?? '' }))], d = new Date(), name = `${job.title} ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (kind === 'print') printRows(job.title, grid); else { saveBlob(`${name}.${kind}`, kind === 'xlsx' ? toXlsx(job.title, grid) : new Blob([toCsv(grid)], { type: 'text/csv' })); tell(`${rows.length.toLocaleString()} rows exported`) }
    close();
  };
  return <Frame title={`Export ${job.title}`} close={close}>
    <div className="dio-body">
      {choices.length === 0 ? <p>There are no rows to export.</p> : <>
        <fieldset><legend>Rows</legend>{choices.map(([k, l, r]) => <label key={k}><input type="radio" name="dio-rows" checked={which === k} onChange={() => setWhich(k)} />{l} <b>{r!.length.toLocaleString()}</b></label>)}</fieldset>
        <fieldset><legend>File</legend>{([['xlsx', 'Excel'], ['csv', 'CSV'], ['print', 'Print or PDF']] as const).map(([k, l]) => <label key={k}><input type="radio" name="dio-kind" checked={kind === k} onChange={() => setKind(k)} />{l}</label>)}</fieldset>
        <fieldset className="dio-cols"><legend>Columns <button type="button" onClick={() => setOff(off.size ? new Set() : new Set(job.cols.slice(1).map(c => c.k)))}>{off.size ? 'Pick all' : 'Pick only the first'}</button></legend>{job.cols.map(c => <label key={c.k}><input type="checkbox" checked={!off.has(c.k)} onChange={() => setOff(o => { const n = new Set(o); if (!n.delete(c.k)) n.add(c.k); return n })} />{c.l}</label>)}</fieldset></>}
    </div>
    <footer><button className="button secondary" onClick={close}>Cancel</button><button className="button" disabled={!rows.length || !cols.length} onClick={go}>{kind === 'print' ? 'Open print page' : `Export ${rows.length.toLocaleString()} ${rows.length === 1 ? 'row' : 'rows'}`}</button></footer>
  </Frame>;
}

/* ---------- import: turn a file's text into the right kind of value ---------- */
const two = (n: number) => String(n).padStart(2, '0');
function toValue(f: Field, text: string): { v?: string | number | boolean; bad?: string } {
  const s = text.trim();
  if (f.t === 'num') { const n = Number(s.replace(/[$,%\s]/g, '')); return Number.isFinite(n) ? { v: n } : { bad: 'Needs a number' } }
  if (f.t === 'bool') return /^(yes|y|true|1|x|✓)$/i.test(s) ? { v: true } : /^(no|n|false|0)$/i.test(s) ? { v: false } : { bad: 'Needs Yes or No' };
  if (f.t === 'time') { const m = /^(?:.*[ T])?(\d{1,2}):(\d\d)(?::\d\d)?\s*([ap]m)?$/i.exec(s); if (!m) return { bad: 'Needs a time, like 6:30 AM' }; const h = m[3] ? (Number(m[1]) % 12) + (/p/i.test(m[3]) ? 12 : 0) : Number(m[1]); return h < 24 && Number(m[2]) < 60 ? { v: `${two(h)}:${m[2]}` } : { bad: 'Not a real time' } }
  if (f.t === 'date') {
    if (/^\d{5}(\.\d+)?$/.test(s)) return { v: excelDate(Math.floor(Number(s))) };
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s), us = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})\b/.exec(s);
    const p = iso ? [iso[1], iso[2], iso[3]] : us ? [us[3].length === 2 ? `20${us[3]}` : us[3], us[1], us[2]] : null; if (!p) return { bad: 'Needs a date, like 12/2/2026' };
    const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); return d.getMonth() === Number(p[1]) - 1 ? { v: `${p[0]}-${two(Number(p[1]))}-${two(Number(p[2]))}` } : { bad: 'Not a real date' };
  }
  if (f.t === 'sel' && f.o) { const hit = f.o.find(o => norm(o) === norm(s)) ?? f.o.find(o => o.toLowerCase() === s.toLowerCase()); return hit !== undefined ? { v: hit } : { bad: f.o.length > 8 ? 'Not in the portal\'s list' : `Use ${f.o.filter(Boolean).join(', ')}` } }
  return { v: s };
}
type Status = 'New' | 'Changed' | 'Same' | 'Repeat' | 'Problem';
type Plan = { status: Status; why?: string; bad: Record<number, string>; diff: Record<number, string>; values: Partial<Row>; id?: string };
const matchField = (l: List, head: string, saved: Record<string, string>) => {
  const h = norm(head), ok = l.fields.filter(f => !f.ro); if (!h) return '';
  if (h in saved) return ok.some(f => f.k === saved[h]) ? saved[h] : '';
  return (ok.find(f => norm(f.l) === h) ?? ok.find(f => norm(f.k) === h || f.also?.some(a => norm(a) === h)))?.k ?? '';
};
/** Spaces around a value (Odoo has parts like "RCS-104 ") don't make it a change. */
const differs = (a: Row[string], b: Row[string]) => String(a ?? '').trim() !== String(b ?? '').trim();
const keyOf = (keys: string[], r: Partial<Row>) => keys.map(k => String(r[k] ?? '').trim().toLowerCase()).join('|');
export function makePlan(l: List, rows: string[][], map: string[], now: Row[]): Plan[] {
  const keys = l.keys.filter(k => !l.soft?.includes(k) || map.includes(k)), byKey = new Map<string, Row[]>(); now.forEach(r => { const k = keyOf(keys, r); (byKey.get(k) ?? byKey.set(k, []).get(k)!).push(r) });
  const fields = map.map(k => l.fields.find(f => f.k === k)), seen = new Set<string>(), missing = keys.filter(k => !map.includes(k));
  return rows.map(cells => {
    const p: Plan = { status: 'New', bad: {}, diff: {}, values: {} };
    // An empty cell leaves the record's own value alone.
    fields.forEach((f, c) => { const text = cells[c] ?? ''; if (!f || text === '') return; const { v, bad } = toValue(f, text); if (bad) p.bad[c] = bad; else p.values[f.k] = v });
    const fail = (why: string) => { p.status = 'Problem'; p.why = why; return p };
    if (missing.length) return fail(`Match a column to ${missing.map(k => l.fields.find(f => f.k === k)?.l).join(' and ')}`);
    if (l.keys.every(k => p.values[k] === undefined || p.values[k] === '')) return fail(`${l.fields.find(f => f.k === l.keys[0])?.l} is empty`);
    if (Object.keys(p.bad).length) return fail(Object.values(p.bad)[0]);
    const key = keyOf(keys, p.values), hits = byKey.get(key) ?? [];
    if (hits.length > 1) return fail(`${hits.length} records already match this row`);
    if (seen.has(key)) { p.status = 'Repeat'; p.why = 'Already in this file, so it is left out'; return p }
    seen.add(key);
    const why = l.check?.(hits[0] ? { ...hits[0], ...p.values } : p.values); if (why) return fail(why);
    const lacks = hits.length === 0 && l.fields.find(f => f.need && (p.values[f.k] === undefined || p.values[f.k] === '')); if (lacks) return fail(`${lacks.l} is needed for a new record`);
    if (hits[0]) { p.id = hits[0].id; fields.forEach((f, c) => { if (f && p.values[f.k] !== undefined && differs(p.values[f.k], hits[0][f.k])) p.diff[c] = String(hits[0][f.k] ?? '') || 'empty' }); p.status = Object.keys(p.diff).length ? 'Changed' : 'Same' }
    return p;
  });
}

/* ---------- import: save, history, undo ---------- */
export const importHistory = () => read<ImportEntry[]>(HISTORY, []);
/** Keeps the newest imports. When the browser is full, older ones go first. */
function saveHistory(list: ImportEntry[]): boolean {
  for (let n = Math.min(KEEP, list.length); n > 0; n--) { try { localStorage.setItem(HISTORY, JSON.stringify(list.slice(0, n))); return true } catch { /* try with fewer */ } }
  return false;
}
function runImport(l: List, plans: Plan[], file: string): ImportEntry | string {
  const now = l.rows(), t = Date.now(), byId = new Map(now.map(r => [r.id, r])), added: Row[] = [], changed: ImportEntry['changed'] = [];
  plans.forEach((p, i) => {
    if (p.status === 'New') added.push({ ...l.blank?.([...added, ...now], p.values), ...p.values, id: `imp-${t}-${i}` });
    if (p.status === 'Changed' && p.id) { const old = byId.get(p.id)!, before: Partial<Row> = {}, after: Partial<Row> = {}; Object.entries(p.values).forEach(([k, v]) => { if (differs(v, old[k])) { before[k] = old[k] ?? ''; after[k] = v } }); changed.push({ id: p.id, before, after }) }
  });
  const entry: ImportEntry = { id: `i${t}`, list: l.id, title: l.title, file, at: new Date().toISOString(), added, changed }, past = importHistory(), patch = new Map(changed.map(c => [c.id, c.after]));
  if (!saveHistory([entry, ...past])) return 'This browser has no room left to keep an undo for this import, so nothing was imported. Make a backup in the Data Center, then import fewer rows.';
  try { l.write!([...added, ...now.map(r => patch.has(r.id) ? { ...r, ...patch.get(r.id) } as Row : r)]) }
  catch { try { l.write!(now) } catch { /* the old list is still saved */ } saveHistory(past); return 'This browser has no room left for these rows, so nothing was imported. Import fewer rows at a time.' }
  redraw(); return entry;
}
/** Puts a whole import back. Anything a person changed after the import is left alone and counted. */
export function undoImport(entry: ImportEntry): string {
  const l = findList(entry.list); if (!l?.write) return 'That list isn\'t in the portal any more.';
  const now = l.rows(), same = (r: Row, v: Partial<Row>) => Object.entries(v).every(([k, x]) => String(r[k] ?? '') === String(x ?? ''));
  const added = new Map(entry.added.map(r => [r.id, r])), changed = new Map(entry.changed.map(c => [c.id, c])); let back = 0, kept = 0;
  const next = now.flatMap(r => {
    const a = added.get(r.id), c = changed.get(r.id);
    if (a) { if (same(r, a)) { back++; return [] } kept++; return [r] }
    if (c) { if (same(r, c.after)) { back++; return [{ ...r, ...c.before } as Row] } kept++ }
    return [r];
  });
  try { l.write(next); saveHistory(importHistory().map(h => h.id === entry.id ? { ...h, undone: new Date().toISOString(), added: [], changed: [] } : h)) } catch { return 'The browser couldn\'t save the undo. Nothing was changed.' }
  redraw(); return `${back} ${back === 1 ? 'row' : 'rows'} put back${kept ? `. ${kept} changed after the import, so ${kept === 1 ? 'it was' : 'they were'} left alone` : ''}.`;
}

/* ---------- import window ---------- */
const LIMIT = 200;
function ImportWindow({ list: l, close }: { list: List; close: () => void }) {
  const [sheets, setSheets] = useState<Sheet[]>([]), [file, setFile] = useState(''), [tab, setTab] = useState(0), [grid, setGrid] = useState<string[][]>([]), [head, setHead] = useState(0), [map, setMap] = useState<string[]>([]);
  const [off, setOff] = useState(new Set<number>()), [only, setOnly] = useState<Status | ''>(''), [error, setError] = useState(''), [over, setOver] = useState(false), [done, setDone] = useState<ImportEntry | null>(null), [note, setNote] = useState('');
  const picker = useRef<HTMLInputElement>(null), [now, setNow] = useState(() => l.rows());
  const use = (rows: string[][], at?: number) => {
    const saved = read<Record<string, Record<string, string>>>(MAPS, {})[l.id] ?? {}, score = (r: string[]) => r.filter(c => matchField(l, c, saved)).length;
    const best = at ?? rows.slice(0, 10).reduce((b, r, i) => score(r) > score(rows[b]) ? i : b, 0), wide = Math.max(0, ...rows.map(r => r.length)), used = new Set<string>();
    setGrid(rows); setHead(best); setOff(new Set()); setOnly(''); setError('');
    setMap(Array.from({ length: wide }, (_, c) => { const k = matchField(l, rows[best]?.[c] ?? '', saved); if (!k || used.has(k)) return ''; used.add(k); return k }));
  };
  const take = (s: Sheet[], name: string) => { if (!s.length || s[0].rows.length < 2) { setError('That has no rows under its column names.'); return } setSheets(s); setFile(name); setTab(0); use(s[0].rows) };
  const load = (f?: File) => { if (f) readSheets(f).then(s => take(s, f.name)).catch((e: Error) => setError(e.message || 'That file could not be read.')) };
  const paste = (e: ClipboardEvent) => { if (grid.length) return; const text = e.clipboardData.getData('text/plain'); if (e.clipboardData.files[0]) load(e.clipboardData.files[0]); else if (text) take([{ name: 'Pasted', rows: fromCsv(text) }], 'Pasted rows'); e.preventDefault() };
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); load(e.dataTransfer.files[0]) };
  const rows = useMemo(() => grid.slice(head + 1), [grid, head]), plans = useMemo(() => grid.length ? makePlan(l, rows, map, now) : [], [l, grid, rows, map, now]);
  const count = (s: Status) => plans.filter(p => p.status === s).length, go = plans.map((p, i) => off.has(i) ? { ...p, status: 'Same' as Status } : p), ready = go.filter(p => p.status === 'New' || p.status === 'Changed').length;
  const pick = (c: number, k: string) => setMap(m => m.map((x, i) => i === c ? k : k && x === k ? '' : x));
  const fix = (r: number, c: number, v: string) => setGrid(g => g.map((x, i) => i === head + 1 + r ? Array.from({ length: Math.max(x.length, c + 1) }, (_, j) => j === c ? v : x[j] ?? '') : x));
  const run = () => {
    const maps = read<Record<string, Record<string, string>>>(MAPS, {}); // remember this match for next time
    try { localStorage.setItem(MAPS, JSON.stringify({ ...maps, [l.id]: { ...maps[l.id], ...Object.fromEntries((grid[head] ?? []).map((h, c) => [norm(h), map[c] ?? '']).filter(([h]) => h)) } })) } catch { /* the import still works */ }
    const result = runImport(l, go, file); if (typeof result === 'string') setError(result); else setDone(result);
  };
  const list = plans.map((p, i) => ({ p, i })).filter(x => !only || x.p.status === only), fields = l.fields.filter(f => !f.ro);
  if (done) return <Frame title={`Import ${l.title}`} close={close}><div className="dio-body"><h3>{note || `${done.added.length} added, ${done.changed.length} changed`}</h3><p>{note ? 'The import is undone.' : `From ${done.file}. You can also undo it later in the Data Center.`}</p></div>
    <footer>{!note && <button className="button secondary" onClick={() => setNote(undoImport(done))}>Undo this import</button>}<button className="button" onClick={close}>Done</button></footer></Frame>;
  return <Frame title={`Import ${l.title}`} close={close} wide={grid.length > 0} onPaste={paste}>
    {grid.length === 0 ? <div className="dio-body">
      <div className={`dio-drop${over ? ' over' : ''}`} tabIndex={0} onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}>
        <strong>Drop an Excel or CSV file here</strong><span>or copy rows in Excel, with their column names, and press Ctrl+V</span>
        <button className="button" onClick={() => picker.current?.click()}>Choose a file</button><input ref={picker} type="file" hidden accept=".xlsx,.xlsm,.csv,.tsv,.txt" onChange={e => { load(e.target.files?.[0]); e.target.value = '' }} /></div>
      {error && <p className="dio-error" role="alert">{error}</p>}
      <p>A row updates the record with the same <b>{l.keys.map(k => l.fields.find(f => f.k === k)?.l).join(' + ')}</b>. Other rows are added. Nothing is ever removed. {l.note}</p>
      <button className="po-link" onClick={() => template(l)}>Download an empty template</button>
    </div> : <>
      <div className="dio-bar">
        <span><b>{file}</b></span>{sheets.length > 1 && <label>Sheet <select value={tab} onChange={e => { const n = Number(e.target.value); setTab(n); use(sheets[n].rows) }}>{sheets.map((s, i) => <option key={i} value={i}>{s.name}</option>)}</select></label>}
        <label>Column names are in row <select value={head} onChange={e => use(grid, Number(e.target.value))}>{grid.slice(0, 10).map((_, i) => <option key={i} value={i}>{i + 1}</option>)}</select></label>
        <button className="po-link" onClick={() => { setGrid([]); setSheets([]); setNow(l.rows()) }}>Use another file</button>
        <span className="dio-chips"><button className={!only ? 'active' : ''} onClick={() => setOnly('')}>All <b>{plans.length}</b></button>{(['New', 'Changed', 'Same', 'Repeat', 'Problem'] as Status[]).filter(count).map(s => <button key={s} className={`${only === s ? 'active' : ''} ${s === 'Problem' ? 'bad' : ''}`} onClick={() => setOnly(only === s ? '' : s)}>{s} <b>{count(s)}</b></button>)}</span>
      </div>
      <div className="dio-grid"><table><thead><tr><th /><th>Result</th>{map.map((k, c) => <th key={c}><small>{grid[head]?.[c] || `Column ${c + 1}`}</small><select aria-label={`Goes to, column ${c + 1}`} className={k ? '' : 'none'} value={k} onChange={e => pick(c, e.target.value)}><option value="">Don't import</option>{fields.map(f => <option key={f.k} value={f.k}>{f.l}{l.keys.includes(f.k) ? ' *' : ''}</option>)}</select></th>)}</tr></thead>
        <tbody>{list.slice(0, LIMIT).map(({ p, i }) => <tr key={i} className={off.has(i) ? 'off' : ''}>
          <td><input type="checkbox" aria-label="Import this row" disabled={p.status !== 'New' && p.status !== 'Changed'} checked={!off.has(i) && (p.status === 'New' || p.status === 'Changed')} onChange={() => setOff(o => { const n = new Set(o); if (!n.delete(i)) n.add(i); return n })} /></td>
          <td className={`dio-${p.status.toLowerCase()}`}><b>{p.status}</b>{p.why && <small>{p.why}</small>}</td>
          {map.map((k, c) => <td key={c} className={p.bad[c] ? 'bad' : p.diff[c] !== undefined ? 'diff' : k ? '' : 'none'} title={p.bad[c] ?? (p.diff[c] !== undefined ? `Was: ${p.diff[c]}` : undefined)}><input aria-label={grid[head]?.[c] || `Column ${c + 1}`} value={rows[i][c] ?? ''} onChange={e => fix(i, c, e.target.value)} />{p.diff[c] !== undefined && <small>was {p.diff[c]}</small>}</td>)}</tr>)}</tbody></table>
        {list.length > LIMIT && <p>Showing the first {LIMIT} of {list.length.toLocaleString()} rows. All of them are checked and imported.</p>}</div>
      {error && <p className="dio-error" role="alert">{error}</p>}
      <footer><span>Click any cell to fix it. Empty cells leave the record as it is. Columns with * say which record it is.</span><button className="button secondary" onClick={close}>Cancel</button><button className="button" disabled={!ready} onClick={run}>{ready ? `Import ${ready.toLocaleString()} ${ready === 1 ? 'row' : 'rows'}` : 'Nothing to import'}</button></footer></>}
  </Frame>;
}

/* ---------- the frame both windows use, and the host in App.tsx ---------- */
export function Frame({ title, close, wide, onPaste, children }: { title: string; close: () => void; wide?: boolean; onPaste?: (e: ClipboardEvent) => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const back = document.activeElement as HTMLElement | null; box.current?.focus(); return () => back?.focus?.() }, []);
  return createPortal(<div className="overlay dio-overlay"><div ref={box} tabIndex={-1} className={`modal dio${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onPaste={onPaste} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
    <div className="modal-head"><h2>{title}</h2><button onClick={close} aria-label="Close">×</button></div>{children}</div></div>, document.body);
}
export function DataHost() {
  const [job, setJob] = useState<ExportJob | null>(null), [list, setList] = useState<List | null>(null);
  useEffect(() => { showExport = setJob; showImport = setList; return () => { showExport = null; showImport = null } }, []);
  return <>{job && <ExportWindow job={job} close={() => setJob(null)} />}{list && <ImportWindow list={list} close={() => setList(null)} />}</>;
}
