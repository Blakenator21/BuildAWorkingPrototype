import { TruckFill } from './LiveArt';
import { liveSeed, shortDay, TODAY, workday } from './today';
import { ODOO_RACK_SNAPSHOT, RACK_ZONES, bayLocation } from './rack-data';
// Inventory pages ported from the original 1CG Portal (src/components/inventory/views.tsx and extras.tsx,
// src/lib/mock/inventory.ts and inventory-extras.ts): job tracking, order confirmations, take offs,
// inspection reports, drops, supplies, truck loads, racks & locations and products.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, Icon, PageHead } from './App';
import { jobs } from './production-data';
import { FormModal } from './ProjectsRecord';
import { JobPeek, MOIdPeek } from './Peek';
import { useProduction } from './production-store';
import { addLists, exportList, findList, openImport } from './DataIO';
import { ask, postNotice } from './Shared';
import { ImportPhotos, ProductPhoto } from './ProductPhoto';
import { seedSupplies, type Supply } from './supplies-data';
import { csvTemplate, field, ImportDialog, type ImportPlan, type SheetRow } from './SpreadsheetImport';
import { logItem, openVendorDraft } from './buy-store';
import { businessContacts, directoryPeople, type BusinessContact } from './collaboration-data';
import { seedProjects, type Contact } from './project-data';
import { vendorSeed, type Vendor } from './purchase-data';
import { useModel } from './inventory-model-store';
import * as D from './inv-odoo-data';
import { addDoorsToLoad, moveLoadDoors, readyDoors } from './stock-flow';
import './ProductionExtras.css';
import './ProjectsRecord.css';

/* ---------- helpers ---------- */

function read<T>(k: string, f: T): T { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? f } catch { return f } }
function useStored<T>(k: string, init: T) {
  const [v, setV] = useState<T>(() => read(k, init));
  const save = (n: T | ((x: T) => T)) => setV(x => { const y = typeof n === 'function' ? (n as (x: T) => T)(x) : n; localStorage.setItem(k, JSON.stringify(y)); return y });
  return [v, save] as const;
}
function notify(message: string) { window.dispatchEvent(new CustomEvent('portal-notify', { detail: message })) }
function goTo(target: string) { window.dispatchEvent(new CustomEvent('portal-navigate', { detail: target })) }
const jobByNo = (n: string) => jobs.find(j => j.number === n);
const jobName = (n: string) => jobByNo(n)?.name ?? n;
const jobById = (id: string) => jobs.find(j => j.id === id) ?? jobs[0];
const fmtDate = (iso: string, o: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + 'T12:00:00').toLocaleDateString('en-US', o) : iso);
const ftIn = (inches: number) => `${Math.floor(inches / 12)}' ${(inches % 12).toFixed(inches % 1 ? 2 : 0).replace(/\.?0+$/, '')}"`;
function draftEmail(to: string, subject: string, body: string) { window.location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` }
function printDoc(title: string, sub: string, fields: [string, string][], table?: { columns: string[]; rows: string[][] }) {
  const esc = (s: string) => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
  const html = `<!doctype html><title>${esc(title)}</title><style>body{font:13px system-ui;margin:40px;color:#171717}h1{font-size:20px;margin:0}p{color:#666;margin:4px 0 20px}dl{display:grid;grid-template-columns:140px 1fr;gap:6px;border-top:2px solid #c8252c;padding-top:14px}dt{color:#777}table{width:100%;border-collapse:collapse;margin-top:22px}th,td{text-align:left;padding:7px 8px;border-bottom:1px solid #ddd}th{font-size:11px;color:#777}</style><h1>${esc(title)}</h1><p>${esc(sub)}</p>${fields.length ? `<dl>${fields.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}${table ? `<table><thead><tr>${table.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${table.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : ''}<script>window.onload=()=>window.print()</script>`;
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' })); window.open(url, '_blank'); setTimeout(() => URL.revokeObjectURL(url), 60000);
}
/** Who to write to: a vendor from Purchase or Contacts, the customer's contact on a job, or someone at 1CG. */
const vendorEmail = (name: string) => read<Vendor[]>('purchase.vendors.v1', vendorSeed).find(v => v.name === name)?.email || [...businessContacts, ...read<BusinessContact[]>('contacts.added.v1', [])].find(c => c.name === name)?.people[0]?.email || '';
const siteEmail = (job: string) => { const p = seedProjects.find(x => x.number === job); return p ? [...read<Contact[]>(`projects.contacts.${p.id}`, []), ...p.contacts].find(c => c.company !== 'First Choice Glass' && c.email)?.email ?? '' : '' };
const staffEmail = (name: string) => directoryPeople.find(p => p.name === name)?.email ?? '';
/** Opens a draft in the person's own mail app. Nothing is sent. */
function draftTo(to: string, who: string, where: string, subject: string, body: string) { if (!to) notify(`No email on file for ${who}. Add it in ${where}, or type it in the draft.`); draftEmail(to, subject, body) }
type StoredFile = { name: string; url: string };
function pickFiles(bucket: string, accept: string, done: (files: StoredFile[]) => void) {
  const input = document.createElement('input'); input.type = 'file'; input.accept = accept; input.multiple = true;
  input.onchange = () => { const list = [...(input.files || [])]; const out: StoredFile[] = []; list.forEach(f => { const r = new FileReader(); r.onload = () => { out.push({ name: f.name, url: String(r.result) }); if (out.length === list.length) { try { localStorage.setItem(bucket, JSON.stringify([...read<StoredFile[]>(bucket, []), ...out])) } catch { notify('Those files are too big to keep in this demo.') } done(out) } }; r.readAsDataURL(f) }) };
  input.click();
}
function openStored(f: StoredFile) { const w = window.open(); if (w) w.document.write(`<title>${f.name}</title><iframe src="${f.url}" style="border:0;position:fixed;inset:0;width:100%;height:100%"></iframe>`) }
function openOrAttach(bucket: string, name: string | undefined, accept: string) { const f = read<StoredFile[]>(`files.${bucket}`, []).find(x => !name || x.name === name); if (f) openStored(f); else pickFiles(`files.${bucket}`, accept, files => files[0] && openStored(files[0])) }

type Tone = 'gray' | 'blue' | 'amber' | 'green' | 'red' | 'violet';
function Pill({ tone, children }: { tone: Tone; children: ReactNode }) { return <span className={`status pe-${tone}`}><span className="status-dot" />{children}</span> }
function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, string, number?][] }) { return <div className="dept-tabs px-inline-tabs">{items.map(([k, l, n]) => <button key={k} className={value === k ? 'active' : ''} onClick={() => onChange(k)}>{l}{n !== undefined && <b>{n}</b>}</button>)}</div> }
function Aside({ title, badge, sub, onClose, children }: { title: string; badge?: ReactNode; sub?: string; onClose: () => void; children: ReactNode }) { return <aside className="task-panel px-aside"><header><span><strong>{title} {badge}</strong>{sub && <small>{sub}</small>}</span><button onClick={onClose} aria-label="Close"><Icon name="close" /></button></header>{children}</aside> }
function Section({ title, right, children }: { title?: string; right?: ReactNode; children: ReactNode }) { return <section className="px-section">{(title || right) && <div className="px-section-head"><h3>{title}</h3>{right}</div>}{children}</section> }
function KV({ rows }: { rows: [string, ReactNode][] }) { return <dl className="px-kv">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> }
function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="prod-field"><span>{label}</span>{children}</label> }
function Select({ value, onChange, all, options }: { value: string; onChange: (v: string) => void; all: string; options: (string | [string, string])[] }) { return <select value={value} onChange={e => onChange(e.target.value)}><option value="">{all}</option>{options.map(o => (Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o}>{o}</option>))}</select> }
function Card({ title, right, children }: { title?: string; right?: ReactNode; children: ReactNode }) { return <section className="table-panel pe-card">{(title || right) && <div className="table-title">{title && <h2>{title}</h2>}{right && <span>{right}</span>}</div>}{children}</section> }
function useUndo() {
  const [u, setU] = useState<{ text: string; sub?: string; undo: () => void; id: number } | null>(null);
  const show = (text: string, undo: () => void, sub?: string) => { const id = Date.now(); setU({ text, sub, undo, id }); setTimeout(() => setU(x => (x?.id === id ? null : x)), 6000) };
  const node = u && <div className="toast px-undo"><span><Icon name="check" size={15} /></span><div><strong>{u.text}</strong>{u.sub && <small>{u.sub}</small>}</div><button onClick={() => { u.undo(); setU(null) }}>Undo</button><button onClick={() => setU(null)} aria-label="Dismiss"><Icon name="close" size={14} /></button></div>;
  return { show, node };
}
/** Sortable table headers. */
function useSort<T>(rows: T[], keys: Record<string, (x: T) => string | number>) {
  const [sort, setSort] = useState<{ k: string; dir: 1 | -1 } | null>(null);
  const sorted = sort ? [...rows].sort((a, b) => { const x = keys[sort.k](a), y = keys[sort.k](b); return (x < y ? -1 : x > y ? 1 : 0) * sort.dir }) : rows;
  const toggle = (k: string) => setSort(s => (s?.k === k ? (s.dir === 1 ? { k, dir: -1 } : null) : { k, dir: 1 }));
  return { sorted, sort, toggle };
}
function SortTh({ k, sort, toggle, right, children }: { k: string; sort: { k: string; dir: 1 | -1 } | null; toggle: (k: string) => void; right?: boolean; children: ReactNode }) {
  return <th className={right ? 'px-right' : ''}><button className="ie-sort" onClick={() => toggle(k)}>{children}{sort?.k === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}</button></th>;
}

/* ---------- data (from the original mocks) ---------- */

type QC = 'Pass' | 'Pending' | 'Fail';
type Usability = 'Usable' | 'Restricted' | 'Unusable';
interface StockLine { id: string; part: string; description: string; color: string; job: string; location: string; onHand: number; reserved: number; unit: string; qc: QC; usability: Usability; updated: string }
const PARTS: [string, string, string][] = [['WW-2660', 'Mullion, 2-1/2 x 6', 'sticks'], ['WW-122', 'Horizontal, 2-1/2 x 6', 'sticks'], ['WW-2661', 'Jamb mullion', 'sticks'], ['WW-133', 'Sill horizontal', 'sticks'], ['WW-500', 'Pressure plate', 'sticks'], ['WW-810', 'Face cap, snap-on', 'sticks'], ['451T-005', 'Storefront jamb, 2 x 4-1/2', 'sticks'], ['451T-001', 'Storefront head', 'sticks'], ['RCS208', 'Cassette perimeter frame', 'sticks'], ['IGU-SB70', 'IGU, Solarban 70, 1 in.', 'lites'], ['SB-4', 'Setting blocks, 4 in.', 'boxes']];
const RACK_LOCS = ['HQ/Stock/RACK D2 BAY 1', 'HQ/Stock/RACK E4 BAY 3', 'HQ/Stock/RACK F3 BAY 2', 'HQ/Stock/RACK K5 BAY 3', 'HQ/Stock/RACK H4 BAY 2', 'HQ/Stock/RACK G3 BAY 1'];
let seed = 5; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 };
const stock: StockLine[] = (() => {
  const out: StockLine[] = [];
  ['j1', 'j2', 'j3', 'j4', 'j5'].forEach(jid => {
    const j = jobById(jid), isSF = jid === 'j4' || jid === 'j5';
    PARTS.filter(([p]) => (isSF ? p.startsWith('451T') || p === 'SB-4' || p === 'IGU-SB70' : !p.startsWith('451T') && (jid === 'j2' || !p.startsWith('RCS')))).forEach(([part, description, unit], i) => {
      const onHand = unit === 'boxes' ? 2 + Math.floor(rnd() * 6) : unit === 'lites' ? 8 + Math.floor(rnd() * 30) : 4 + Math.floor(rnd() * 40), held = jid === 'j1' && part === 'WW-122';
      out.push({ id: `${jid}-${part}`, part, description, color: unit === 'sticks' ? j.color : '', job: j.number, location: held ? 'HQ/QC' : unit === 'lites' ? 'HQ/Glass Rack Zone' : unit === 'boxes' ? 'HQ/Stock/Supplies cage' : RACK_LOCS[(i + jid.length * 3) % RACK_LOCS.length], onHand, reserved: Math.min(onHand, Math.floor(onHand * rnd() * 0.8)), unit, qc: held ? 'Pending' : 'Pass', usability: held ? 'Restricted' : 'Usable', updated: liveSeed(['Today', 'Yesterday', 'Nov 20', 'Nov 18'][Math.floor(rnd() * 4)]) });
    });
  });
  out.push({ id: 'pit-1', part: 'WW-2660', description: 'Mullion, 2-1/2 x 6', color: 'Class I Clear Anodized', job: 'L01583', location: 'HQ/Pit Zone', onHand: 60, reserved: 0, unit: 'sticks', qc: 'Pending', usability: 'Restricted', updated: 'Today' });
  out.push({ id: 'pit-2', part: 'WW-122', description: 'Horizontal, 2-1/2 x 6', color: 'Class I Clear Anodized', job: 'L01583', location: 'HQ/Pit Zone', onHand: 24, reserved: 0, unit: 'sticks', qc: 'Pending', usability: 'Restricted', updated: 'Today' });
  return out;
})();

/* ---------- Job tracking ---------- */

export function JobTrackingView() {
  const [job, setJob] = useState('L01513'), [q, setQ] = useState('');
  const j = jobByNo(job)!;
  // Live from the stick records (All Sticks), so receipts, MO pulls and returns show here at once.
  const [stickRows] = useModel('sticks', D.sticks);
  const onJob = stickRows.filter(r => String(r.job).startsWith(job));
  const profiles = [...new Set(onJob.map(r => String(r.product)))].sort().filter(p => !q || p.toLowerCase().includes(q.toLowerCase())).map(part => {
    const mine = onJob.filter(r => String(r.product) === part), inStock = mine.filter(r => (r.state === 'Full' || r.state === 'Drop / Remnant') && !r.mo);
    return { part, color: String(mine[0]?.color || j.color), onHand: inStock.length, reserved: mine.filter(r => r.mo && r.state === 'Consumed').length, pending: inStock.filter(r => r.qc !== 'Passed').length };
  });
  return <div className="page production-page">
    <PageHead title="Job tracking" subtitle="Use these colors on MO components, not the takeoff color" />
    <div className="mo-filters"><Field label="Job"><select value={job} onChange={e => setJob(e.target.value)}>{jobs.map(x => <option key={x.id} value={x.number}>{x.number} - {x.name}</option>)}</select></Field><Field label="Profile"><input value={q} onChange={e => setQ(e.target.value)} placeholder="WW-2660" /></Field><span className="spacer" /><span className="ie-chip">Job color: <strong>{j.color}</strong></span></div>
    <section className="table-panel"><div className="table-wrap"><table><thead><tr><th>Profile</th><th>Color / Finish</th><th className="px-right">On hand (sticks + drops)</th><th className="px-right">Waiting on QC</th><th className="px-right">Pulled for MOs</th></tr></thead><tbody>
      {profiles.length === 0 && <tr><td colSpan={5} className="px-empty">No sticks on hand for this job.</td></tr>}
      {profiles.map(s => <tr key={s.part}><td><strong>{s.part}</strong></td><td><strong>{s.color}</strong></td><td className="px-right">{s.onHand}</td><td className="px-right px-muted">{s.pending || ''}</td><td className="px-right px-muted">{s.reserved || ''}</td></tr>)}
    </tbody></table></div></section>
  </div>;
}

/* ---------- Order confirmations (S&R verify task) ---------- */

type OCStatus = 'Waiting on acknowledgment' | 'Acknowledged' | 'Verify on arrival' | 'Verified' | 'Discrepancy';
interface OrderConfirmation { id: string; po: string; vendor: string; job: string; sequence: string; placed: string; placedBy: string; ackReceived?: string; shipDate?: string; status: OCStatus; lines: number; receipt?: string; task?: { assignee: string; state: 'Open' | 'Done'; note?: string } }
const confirmations: OrderConfirmation[] = liveSeed([
  { id: 'oc1', po: 'PO-2291', vendor: 'Oldcastle BuildingEnvelope', job: 'L01583', sequence: '3', placed: 'Nov 12', placedBy: 'Tasha Greene', ackReceived: 'Nov 13', shipDate: 'Nov 23', status: 'Discrepancy', lines: 2, receipt: 'WH/IN/00912', task: { assignee: 'Silvia', state: 'Done', note: '60 of 100 mullions on the truck. 40 on backorder, 5 bent.' } },
  { id: 'oc2', po: 'PO-2297', vendor: 'Kawneer', job: 'L01610', sequence: '2', placed: 'Nov 10', placedBy: 'Derek Hayes', ackReceived: 'Nov 11', shipDate: 'Nov 24', status: 'Verify on arrival', lines: 3, receipt: 'WH/IN/00913', task: { assignee: 'Mariano', state: 'Open' } },
  { id: 'oc3', po: 'PO-2284', vendor: 'Vitro Glass', job: 'L01513', sequence: '2', placed: 'Oct 28', placedBy: 'Tasha Greene', ackReceived: 'Oct 29', shipDate: 'Nov 23', status: 'Verified', lines: 1, receipt: 'WH/IN/00910', task: { assignee: 'Mariano', state: 'Done', note: '18 of 18 lites, outside visual inspection only.' } },
  { id: 'oc4', po: 'PO-2301', vendor: 'C.R. Laurence', job: 'S01376', sequence: '5', placed: 'Nov 20', placedBy: 'Derek Hayes', ackReceived: 'Nov 21', shipDate: 'Nov 25', status: 'Acknowledged', lines: 2, receipt: 'WH/IN/00914', task: { assignee: 'Silvia', state: 'Open' } },
  { id: 'oc5', po: 'PO-2304', vendor: 'Tremco Sealants', job: 'L01513', sequence: '6', placed: 'Nov 23', placedBy: 'Tasha Greene', status: 'Waiting on acknowledgment', lines: 1 },
  { id: 'oc6', po: 'PO-2305', vendor: 'Southern Anodizing', job: 'L01583', sequence: '4', placed: 'Nov 23', placedBy: 'Tasha Greene', status: 'Waiting on acknowledgment', lines: 3 },
  { id: 'oc7', po: 'PO-2279', vendor: 'CMF Metals', job: 'L01583', sequence: '3', placed: 'Nov 9', placedBy: 'Caleb', ackReceived: 'Nov 10', shipDate: 'Nov 23', status: 'Verified', lines: 1, receipt: 'WH/IN/00908', task: { assignee: 'Silvia', state: 'Done' } },
  { id: 'oc8', po: 'PO-2276', vendor: 'Oldcastle BuildingEnvelope', job: 'L01513', sequence: '2', placed: 'Oct 30', placedBy: 'Tasha Greene', ackReceived: 'Oct 31', shipDate: 'Nov 18', status: 'Verify on arrival', lines: 1, receipt: 'WH/IN/00905', task: { assignee: 'Silvia', state: 'Open', note: `Late. Vendor says ships ${liveSeed('Nov 30')}.` } },
]);
const OC_TONE: Record<OCStatus, Tone> = { 'Waiting on acknowledgment': 'gray', Acknowledged: 'blue', 'Verify on arrival': 'amber', Verified: 'green', Discrepancy: 'red' };
type OCMark = { status?: OCStatus; ack?: string; note?: string; verified?: boolean };

export function ConfirmationsView() {
  const [tab, setTab] = useState<'all' | 'ack' | 'verify' | 'issue' | 'done'>('all'), [sel, setSel] = useState<string | null>('oc2'), [disc, setDisc] = useState<OrderConfirmation | null>(null);
  const [marks, setMarks] = useStored<Record<string, OCMark>>('confirmations.marks.v1', {});
  const status = (c: OrderConfirmation): OCStatus => marks[c.id]?.status ?? (marks[c.id]?.verified ? 'Verified' : marks[c.id]?.ack && c.status === 'Waiting on acknowledgment' ? 'Acknowledged' : c.status);
  const taskDone = (c: OrderConfirmation) => c.task?.state === 'Done' || !!marks[c.id]?.verified || marks[c.id]?.status === 'Discrepancy';
  const uploadAck = () => { const c0 = confirmations.find(x => x.id === sel); if (!c0) return notify('Pick the order confirmation first, then upload its acknowledgment.'); pickFiles(`files.ack:${c0.po}`, '.pdf,.msg,.eml,image/*', files => { if (!files.length) return; setMarks(m => ({ ...m, [c0.id]: { ...m[c0.id], ack: shortDay(TODAY) } })); notify(`Acknowledgment saved on ${c0.po}: ${files.map(f => f.name).join(', ')}`) }) };
  const rows = confirmations.filter(c => { const st = status(c); return tab === 'all' || (tab === 'ack' && st === 'Waiting on acknowledgment') || (tab === 'verify' && (st === 'Verify on arrival' || st === 'Acknowledged')) || (tab === 'issue' && st === 'Discrepancy') || (tab === 'done' && st === 'Verified') });
  const c = confirmations.find(x => x.id === sel);
  const steps: [string, string, boolean][] = c ? [['Order placed', `${c.placed}, ${c.placedBy}`, true], ['Vendor acknowledgment', c.ackReceived ?? marks[c.id]?.ack ?? 'Waiting', !!(c.ackReceived || marks[c.id]?.ack)], ['Arrived', c.receipt && !['Acknowledged', 'Waiting on acknowledgment'].includes(status(c)) ? c.receipt : 'Not yet', ['Verified', 'Discrepancy'].includes(status(c)) || (status(c) === 'Verify on arrival' && c.receipt === 'WH/IN/00913')], ['S&R verified', status(c) === 'Verified' ? c.task?.assignee ?? '' : status(c) === 'Discrepancy' ? 'Done, with a discrepancy' : 'Open task', ['Verified', 'Discrepancy'].includes(status(c))]] : [];
  return <div className="page production-page">
    <PageHead title="Order confirmations" subtitle={`${confirmations.filter(x => x.task?.state === 'Open' && !marks[x.id]?.verified).length} open S&R tasks`} actions={<Button secondary onClick={uploadAck}>Upload acknowledgment</Button>} />
    <div className="mo-filters"><Tabs value={tab} onChange={setTab} items={[['all', 'All'], ['ack', 'Waiting on acknowledgment'], ['verify', 'To verify'], ['issue', 'Discrepancy'], ['done', 'Verified']]} /></div>
    <div className="workorder-layout">
      <section className="table-panel"><div className="table-wrap"><table><thead><tr><th>PO</th><th>Vendor</th><th>Job</th><th>Seq</th><th>Placed</th><th>Acknowledged</th><th>Ships</th><th>Status</th><th>S&R task</th></tr></thead><tbody>
        {rows.map(x => <tr key={x.id} className={sel === x.id ? 'selected-row' : ''} onClick={() => setSel(x.id)}><td><strong>{x.po}</strong></td><td>{x.vendor}</td><td><JobPeek number={x.job} /></td><td>{x.sequence}</td><td className="px-muted">{x.placed}, {x.placedBy.split(' ')[0]}</td><td className="px-muted">{x.ackReceived ?? marks[x.id]?.ack ?? ''}</td><td className="px-muted">{x.shipDate ?? ''}</td><td><Pill tone={OC_TONE[status(x)]}>{status(x)}</Pill></td><td className="px-muted">{x.task ? `${x.task.assignee}, ${taskDone(x) ? 'done' : 'open'}` : ''}</td></tr>)}
      </tbody></table></div></section>
      {c && <Aside title={`${c.po}, ${c.vendor}`} sub={`${c.job} ${jobName(c.job)}, sequence ${c.sequence}`} onClose={() => setSel(null)}>
        <Section title="Progress"><ol className="ie-steps">{steps.map(([t, d, done]) => <li key={t} className={done ? 'done' : ''}><span>{done ? '✓' : ''}</span><div><strong>{t}</strong><small>{d}</small></div></li>)}</ol></Section>
        <Section title="S&R verification task">{c.task ? <div className="ie-task"><div><span>Assigned to {c.task.assignee}</span><Pill tone={taskDone(c) ? 'green' : 'amber'}>{taskDone(c) ? 'Done' : 'Open'}</Pill></div>{(marks[c.id]?.note || c.task.note) && <p className="px-small">{marks[c.id]?.note ?? c.task.note}</p>}
          {!taskDone(c) && <div className="px-actions"><Button icon="check" onClick={() => { setMarks(m => ({ ...m, [c.id]: { ...m[c.id], verified: true } })); notify(`${c.po} verified. Quantities match the acknowledgment. Receipt recorded.`) }}>Verify receipt</Button><Button secondary onClick={() => setDisc(c)}>Discrepancy</Button></div>}{status(c) === 'Discrepancy' && <div className="px-actions"><Button secondary onClick={() => draftTo(staffEmail(c.placedBy), c.placedBy, 'the company directory', `Discrepancy on ${c.po}, ${c.vendor}`, `Hello ${c.placedBy.split(' ')[0]},\n\nThere is a discrepancy on ${c.po} from ${c.vendor} for ${c.job} ${jobName(c.job)}, sequence ${c.sequence}.\n\n${marks[c.id]?.note ?? c.task?.note ?? ''}\n\nBest regards,\nAnthony`)}>Draft email to {c.placedBy}</Button></div>}</div>
          : <p className="px-small">The task opens when the vendor acknowledges the order.</p>}</Section>
        <Section><KV rows={[['Lines', c.lines], ['Ship date', c.shipDate ?? 'Not given'], ['Receipt', c.receipt ? <button className="px-link" onClick={() => goTo('inventory:receipts')}>{c.receipt}</button> : 'None yet']]} /></Section>
      </Aside>}
    </div>
    {disc && <FormModal title={`Discrepancy on ${disc.po}`} submitLabel="Report" onClose={() => setDisc(null)} onSubmit={v => { setMarks(m => ({ ...m, [disc.id]: { ...m[disc.id], status: 'Discrepancy', note: `${v.kind}: ${v.detail}` } })); setDisc(null); postNotice(`Discrepancy on ${disc.po}`, `${disc.vendor}, ${disc.job}. ${v.kind}: ${v.detail}`, 'inventory:confirmations'); notify('Discrepancy recorded and added to Notifications. Nobody was emailed.') }} fields={[{ name: 'kind', label: 'What is wrong', type: 'select', options: ['Short', 'Damaged', 'Wrong part', 'Wrong finish', 'Extra'] }, { name: 'detail', label: 'Details', required: true, placeholder: '40 of 100 mullions missing, 5 bent', full: true }]} />}
  </div>;
}

/** Counts for the Inventory Overview cards: receiving checks still open, and upcoming truck loads. */
/** Supplies below their minimum, worst first (for the Overview's "Running low" list). */
export function lowSupplies() {
  const list = read<Supply[]>('inventory.supplies.v2', seedSupplies);
  return list.filter(s => s.min > 0 && s.onHand <= s.min).sort((a, b) => a.onHand / a.min - b.onHand / b.min);
}
export function receivingCounts() {
  const marks = read<Record<string, OCMark>>('confirmations.marks.v1', {});
  const status = (c: OrderConfirmation): OCStatus => marks[c.id]?.status ?? (marks[c.id]?.verified ? 'Verified' : c.status);
  const loads = read<Load[]>('inventory.loads.v3', seedLoads).filter(l => l.status !== 'Delivered').sort((a, b) => a.date.localeCompare(b.date));
  return { verify: confirmations.filter(c => ['Verify on arrival', 'Acknowledged'].includes(status(c))).length, issues: confirmations.filter(c => status(c) === 'Discrepancy').length, loads: loads.length, loadsToday: loads.filter(l => l.date === loads[0]?.date).length };
}

/* ---------- Take offs ---------- */

interface TakeoffLine { part: string; description: string; qty: number; length: string; available: number }
interface Takeoff { id: string; job: string; sequence: string; pdf: string; csv: string; from: string; received: string; imported?: string; lines: TakeoffLine[] }
function toLines(jid: string, n: number): TakeoffLine[] {
  const isSF = jid === 'j4' || jid === 'j5', jn = jobById(jid).number;
  return PARTS.filter(([p, , u]) => u === 'sticks' && (isSF ? p.startsWith('451T') : !p.startsWith('451T') && !p.startsWith('RCS'))).slice(0, n).map(([part, description], i) => ({ part, description, qty: 4 + Math.floor(rnd() * 30), length: i % 3 === 0 ? '290 in.' : i % 3 === 1 ? '288 in.' : '24 ft', available: stock.filter(x => x.part === part && x.job === jn && x.usability === 'Usable').reduce((a, x) => a + x.onHand - x.reserved, 0) }));
}
const takeoffs: Takeoff[] = liveSeed([
  { id: 't1', job: 'L01513', sequence: '6', pdf: 'L01513 Seq 6 Takeoff.pdf', csv: 'L01513_Seq6_takeoff.csv', from: 'Chase', received: 'Today 8:12 AM', lines: toLines('j2', 6) },
  { id: 't2', job: 'L01583', sequence: '4', pdf: 'L01583 Seq 4 Takeoff.pdf', csv: 'L01583_Seq4_takeoff.csv', from: 'Chase', received: 'Nov 20', imported: 'WH/MO/00339', lines: toLines('j1', 6) },
  { id: 't3', job: 'S01547', sequence: '1', pdf: 'S01547 Seq 1 Takeoff.pdf', csv: 'S01547_Seq1_takeoff.csv', from: 'Chase', received: 'Nov 19', imported: 'WH/MO/00337', lines: toLines('j4', 2) },
  { id: 't4', job: 'L01513', sequence: '5A', pdf: 'L01513 Seq 5A Takeoff.pdf', csv: 'L01513_Seq5A_takeoff.csv', from: 'Chase', received: 'Nov 18', imported: 'WH/MO/00332', lines: toLines('j2', 4) },
  { id: 't5', job: 'S01376', sequence: '6', pdf: 'S01376 Seq 6 Takeoff.pdf', csv: 'S01376_Seq6_takeoff.csv', from: 'Chase', received: 'Nov 17', imported: 'WH/MO/00328', lines: toLines('j3', 6) },
  { id: 't6', job: 'L01610', sequence: '2', pdf: 'L01610 Seq 2 Takeoff.pdf', csv: 'L01610_Seq2_takeoff.csv', from: 'Chase', received: 'Nov 14', imported: 'WH/MO/00338', lines: toLines('j5', 2) },
]);

export function TakeoffsView() {
  const [uploads, setUploads] = useState<StoredFile[]>(() => read('files.takeoffs-inbox', []));
  const [sel, setSel] = useState<string | null>('t1');
  const t = takeoffs.find(x => x.id === sel);
  return <div className="page production-page">
    <PageHead title="Take offs" subtitle={`${takeoffs.filter(x => !x.imported).length} not imported yet`} actions={<Button secondary onClick={() => pickFiles('files.takeoffs-inbox', '.pdf,.csv', f => { setUploads(read('files.takeoffs-inbox', [])); if (f.length) notify(`${f.length} file${f.length === 1 ? '' : 's'} uploaded. Listed under Uploaded files on the right.`) })}>Upload takeoff</Button>} />
    <div className="workorder-layout">
      <section className="table-panel"><div className="table-wrap"><table><thead><tr><th>Job</th><th>Seq</th><th>Takeoff</th><th>From</th><th>Received</th><th className="px-right">Lines</th><th className="px-right">Short</th><th>MO</th></tr></thead><tbody>
        {takeoffs.map(x => { const short = x.lines.filter(l => l.available < l.qty).length; return <tr key={x.id} className={sel === x.id ? 'selected-row' : ''} onClick={() => setSel(x.id)}><td><strong>{x.job}</strong><small className="cell-sub">{jobName(x.job)}</small></td><td><strong>{x.sequence}</strong></td><td className="px-muted">{x.pdf}</td><td>{x.from}</td><td className="px-muted">{x.received}</td><td className="px-right">{x.lines.length}</td><td className={`px-right ${short ? 'px-late' : ''}`}>{short || ''}</td><td>{x.imported ?? <Pill tone="amber">Not imported</Pill>}</td></tr> })}
      </tbody></table></div></section>
      {t && <Aside title={`${t.job} sequence ${t.sequence}`} sub={jobName(t.job)} onClose={() => setSel(null)}>
        <Section><div className="ie-files"><button onClick={() => openOrAttach(`takeoff:${t.id}`, t.pdf, '.pdf')}><Icon name="file" size={15} /> {t.pdf}</button><button onClick={() => openOrAttach(`takeoff:${t.id}`, t.csv, '.csv')}><Icon name="file" size={15} /> {t.csv}</button></div>
          {uploads.length > 0 && <div className="ie-uploaded"><small className="px-muted">Uploaded files</small>{uploads.map((f, i) => <button key={i} className="px-link" onClick={() => openStored(f)}>{f.name}</button>)}</div>}
          <p className="px-note">The takeoff says Clear. Components will use the job color, {jobByNo(t.job)?.color}, and 24 ft stock.</p></Section>
        <Section title="Lines and stock"><table className="ie-mini"><thead><tr><th>Part</th><th className="px-right">Need</th><th className="px-right">In stock</th></tr></thead><tbody>{t.lines.map(l => <tr key={l.part}><td><strong>{l.part}</strong><small>{l.description}, {l.length}</small></td><td className="px-right">{l.qty}</td><td className={`px-right ${l.available < l.qty ? 'px-late' : 'px-muted'}`}>{l.available < l.qty ? `${l.available}, short ${l.qty - l.available}` : l.available}</td></tr>)}</tbody></table></Section>
        <Section>{t.imported ? <button className="px-link" onClick={() => goTo('production:orders')}>Imported into {t.imported} <Icon name="arrow" size={13} /></button> : <Button onClick={() => goTo('production:new')}>Create MO from this takeoff</Button>}</Section>
      </Aside>}
    </div>
  </div>;
}

/* ---------- Inspection reports ---------- */

interface Inspection { id: string; ref: string; date: string; kind: 'Receipt' | 'Glass (visual)' | 'QC hold' | 'Finished goods'; source: string; job: string; inspector: string; inspected: number; passed: number; held: number; unit: string; result: 'Pass' | 'Partial' | 'Fail'; photos: number; notes: string }
const seedInspections: Inspection[] = liveSeed([
  { id: 'i1', ref: 'INS-0142', date: 'Today 11:02 AM', kind: 'Receipt', source: 'WH/IN/00912', job: 'L01583', inspector: 'Silvia', inspected: 84, passed: 79, held: 5, unit: 'sticks', result: 'Partial', photos: 4, notes: '5 mullions bent at one end, tagged QC hold in the Pit Zone. Vendor notified. 40 more on backorder.' },
  { id: 'i2', ref: 'INS-0141', date: 'Today 8:40 AM', kind: 'Glass (visual)', source: 'WH/IN/00910', job: 'L01513', inspector: 'Mariano', inspected: 18, passed: 18, held: 0, unit: 'lites', result: 'Pass', photos: 6, notes: 'Outside visual inspection on arrival only. Crates intact, no breakage.' },
  { id: 'i3', ref: 'INS-0140', date: 'Nov 23', kind: 'Receipt', source: 'WH/IN/00908', job: 'L01583', inspector: 'Silvia', inspected: 1, passed: 1, held: 0, unit: 'crate', result: 'Pass', photos: 2, notes: 'Crate counted, back pans stored in Rack F3, bay 2.' },
  { id: 'i4', ref: 'INS-0139', date: 'Nov 22', kind: 'QC hold', source: 'WH/MO/00334', job: 'L01583', inspector: 'Luis Ortega', inspected: 14, passed: 13, held: 1, unit: 'frames', result: 'Partial', photos: 3, notes: `One frame out of square by 3/16 in. Reworked and passed ${liveSeed('Nov 23')}.` },
  { id: 'i5', ref: 'INS-0138', date: 'Nov 21', kind: 'Finished goods', source: 'WH/MO/00326', job: 'S01376', inspector: 'Luis Ortega', inspected: 11, passed: 11, held: 0, unit: 'bundles', result: 'Pass', photos: 2, notes: 'PB and FC bundles labeled and staged for the truck.' },
  { id: 'i6', ref: 'INS-0137', date: 'Nov 19', kind: 'Receipt', source: 'WH/IN/00901', job: 'S01376', inspector: 'Mariano', inspected: 30, passed: 0, held: 30, unit: 'sticks', result: 'Fail', photos: 5, notes: 'Wrong finish shipped (Clear instead of Black Anodized). Whole lot rejected, return authorized.' },
]);
const RES_TONE = { Pass: 'green', Partial: 'amber', Fail: 'red' } as const;

export function InspectionsView() {
  const [sel, setSel] = useState<string | null>('i1'), [kind, setKind] = useState(''), [form, setForm] = useState<null | 'new' | 'release'>(null);
  const [added, setAdded] = useStored<Inspection[]>('inspections.added.v1', []);
  const [changes, setChanges] = useStored<Record<string, Partial<Inspection>>>('inspections.changes.v1', {});
  const inspections = [...added, ...seedInspections].map(x => ({ ...x, ...changes[x.id] }));
  const rows = inspections.filter(i => !kind || i.kind === kind), i = inspections.find(x => x.id === sel);
  const create = (v: Record<string, string>) => { const n = Number(v.inspected) || 0, h = Math.min(n, Number(v.held) || 0); const rec: Inspection = { id: `ix${Date.now()}`, ref: `INSP/${String(40 + added.length).padStart(4, '0')}`, date: shortDay(TODAY), kind: v.kind as Inspection['kind'], source: v.source, job: v.job, inspector: 'Anthony', inspected: n, passed: n - h, held: h, unit: v.unit, result: h === 0 ? 'Pass' : h >= n ? 'Fail' : 'Partial', photos: 0, notes: v.notes }; setAdded(a => [rec, ...a]); setSel(rec.id); setForm(null); notify(`${rec.ref} saved: ${rec.passed} passed${h ? `, ${h} on hold` : ''}`) };
  const release = (v: Record<string, string>) => { if (!i) return; const q = Math.min(i.held, Math.max(0, Number(v.qty) || 0)); setChanges(c => ({ ...c, [i.id]: { ...c[i.id], held: i.held - q, passed: i.passed + q, result: i.held - q === 0 ? 'Pass' : 'Partial', notes: `${i.notes} Released ${q} ${i.unit} (${v.by}): ${v.reason}` } })); setForm(null); notify(`${q} ${i.unit} released, approved by ${v.by}`) };
  return <div className="page production-page">
    <PageHead title="Inspection reports" subtitle={`${inspections.reduce((a, x) => a + x.held, 0)} items on hold`} actions={<Button onClick={() => setForm('new')}>New inspection</Button>} />
    <div className="mo-filters"><Field label="Type"><Select value={kind} onChange={setKind} all="All types" options={['Receipt', 'Glass (visual)', 'QC hold', 'Finished goods']} /></Field></div>
    <div className="workorder-layout">
      <section className="table-panel"><div className="table-wrap"><table><thead><tr><th>Report</th><th>Date</th><th>Type</th><th>Source</th><th>Job</th><th>Inspector</th><th className="px-right">Passed / held</th><th>Result</th></tr></thead><tbody>
        {rows.map(x => <tr key={x.id} className={sel === x.id ? 'selected-row' : ''} onClick={() => setSel(x.id)}><td><strong>{x.ref}</strong></td><td className="px-muted">{x.date}</td><td>{x.kind}</td><td className="px-muted">{x.source}</td><td><JobPeek number={x.job} /></td><td>{x.inspector}</td><td className="px-right">{x.passed} / <span className={x.held > 0 ? 'px-late' : ''}>{x.held}</span> <small className="px-muted">{x.unit}</small></td><td><Pill tone={RES_TONE[x.result]}>{x.result}</Pill></td></tr>)}
      </tbody></table></div></section>
      {i && <Aside title={i.ref} sub={`${i.kind}, ${i.source}`} onClose={() => setSel(null)}>
        <Section><div className="ie-stats">{([['Inspected', i.inspected], ['Passed', i.passed], ['Held', i.held]] as [string, number][]).map(([k, v]) => <div key={k}><b className={k === 'Held' && v > 0 ? 'px-late' : ''}>{v}</b><small>{k}, {i.unit}</small></div>)}</div></Section>
        <Section><KV rows={[['Result', <Pill key="r" tone={RES_TONE[i.result]}>{i.result}</Pill>], ['Job', `${i.job} ${jobName(i.job)}`], ['Inspector', i.inspector], ['Date', i.date]]} /></Section>
        <Section title="Notes"><p className="px-text">{i.notes}</p></Section>
        <Section title={`Photos, ${i.photos}`}><div className="ie-photos">{Array.from({ length: i.photos }).map((_, k) => <button key={k} aria-label={`Photo ${k + 1}`} onClick={() => openOrAttach(`inspection:${i.id}:${k}`, undefined, 'image/*')}><Icon name="file" size={18} /></button>)}</div></Section>
        {i.held > 0 && <Section><p className="px-small">Held material can't be used until someone with authority releases it, with the reason recorded.</p><div className="px-actions"><Button secondary onClick={() => setForm('release')}>Release hold</Button>{i.notes.includes('Marked for return to vendor') ? <Button secondary onClick={() => draftTo(staffEmail('Silvia'), 'Silvia', 'the company directory', `Return to vendor: ${i.ref}`, `Hello Silvia,\n\n${i.held} ${i.unit} from ${i.source} for ${i.job} ${jobName(i.job)} need to go back to the vendor (${i.ref}).\n\n${i.notes}\n\nBest regards,\nAnthony`)}>Draft email to S&R</Button> : <Button secondary onClick={() => { setChanges(c => ({ ...c, [i.id]: { ...c[i.id], notes: `${i.notes} Marked for return to vendor (${i.held} ${i.unit}).` } })); postNotice(`Return to vendor: ${i.ref}`, `${i.held} ${i.unit}, ${i.source}, ${i.job}`, 'inventory:inspections'); notify('Marked for return and added to Notifications. Nobody was emailed.') }}>Return to vendor</Button>}</div></Section>}
      </Aside>}
    </div>
    {form === 'new' && <FormModal title="New inspection" submitLabel="Save inspection" onClose={() => setForm(null)} onSubmit={create} fields={[{ name: 'kind', label: 'Kind', type: 'select', options: ['Receipt', 'Glass (visual)', 'QC hold', 'Finished goods'] }, { name: 'source', label: 'Receipt or MO', required: true, placeholder: 'WH/IN/00913' }, { name: 'job', label: 'Job', type: 'select', options: jobs.map(j => j.number) }, { name: 'unit', label: 'Unit', type: 'select', options: ['sticks', 'pcs', 'lites', 'frames', 'boxes'] }, { name: 'inspected', label: 'Inspected', type: 'number', required: true }, { name: 'held', label: 'Held', type: 'number', initial: 0 }, { name: 'notes', label: 'Notes', full: true }]} />}
    {form === 'release' && i && <FormModal title={`Release held material on ${i.ref}`} description="Needs Cameron or Mirelis. The reason is recorded." submitLabel="Release" onClose={() => setForm(null)} onSubmit={release} fields={[{ name: 'by', label: 'Approved by', type: 'select', options: ['Cameron', 'Mirelis'] }, { name: 'qty', label: `Quantity (${i.unit})`, type: 'number', initial: i.held }, { name: 'reason', label: 'Reason', required: true, full: true }]} />}
  </div>;
}

/* ---------- Drops ---------- */

type DropStatus = 'Available' | 'Reserved' | 'Used' | 'Scrapped';
interface Drop { id: string; tag: string; part: string; color: string; length: number; location: string; sourceMo: string; job: string; cut: string; status: DropStatus; reservedFor?: string }
const COLORS = ['Class I Clear Anodized', 'Sunstorm Pewter', 'Black Anodized', 'Kynar Bone White', 'Champagne Anodized'];
const DROP_PARTS = ['WW-2660', 'WW-122', 'WW-2661', 'WW-133', 'WW-810', '451T-005', '451T-001'];
const DROP_MIN = 24;
function seeded(n: number) { let s = n; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 } }
const seedDrops: Drop[] = (() => { const r = seeded(77); return Array.from({ length: 42 }, (_, i) => { const job = jobs[Math.floor(r() * 5)], status: DropStatus = i < 6 ? 'Reserved' : r() < 0.15 ? 'Used' : r() < 0.06 ? 'Scrapped' : 'Available'; return { id: `d${i}`, tag: `DRP-${3120 + i}`, part: DROP_PARTS[Math.floor(r() * DROP_PARTS.length)], color: job.color, length: Math.round((30 + r() * 190) * 4) / 4, location: `HQ/Drops/Remnant Rack`, sourceMo: `WH/MO/00${324 + Math.floor(r() * 12)}`, job: job.number, cut: `2026-11-${String(2 + Math.floor(r() * 21)).padStart(2, '0')}`, status, reservedFor: status === 'Reserved' ? `WH/MO/00${336 + (i % 4)}` : undefined } }) })();
const DROP_TONE: Record<DropStatus, Tone> = { Available: 'green', Reserved: 'blue', Used: 'gray', Scrapped: 'gray' };

export function DropsView() {
  const [list, setList] = useStored<Drop[]>('inventory.drops.v2', seedDrops);
  const [tab, setTab] = useState<'Available' | 'Reserved' | 'all'>('Available'), [part, setPart] = useState(''), [color, setColor] = useState(''), [minLen, setMinLen] = useState(''), [sel, setSel] = useState<string | null>(null), [logging, setLogging] = useState(false);
  const undo = useUndo();
  const printTag = (d0: Drop) => printDoc(`Drop tag ${d0.tag}`, `${d0.part}, ${d0.color}`, [['Tag', d0.tag], ['Part', d0.part], ['Color', d0.color], ['Length', `${Math.floor(d0.length / 12)} ft ${d0.length % 12} in (${d0.length} in)`], ['Location', d0.location], ['From', `${d0.sourceMo}, job ${d0.job}`], ['Cut', fmtDate(d0.cut)]]);
  const rows = list.filter(d => (tab === 'all' || d.status === tab) && (!part || d.part === part) && (!color || d.color === color) && (!minLen || d.length >= Number(minLen) * 12)).sort((a, b) => b.length - a.length);
  const { sorted, sort, toggle } = useSort(rows, { tag: x => x.tag, part: x => x.part, color: x => x.color, length: x => x.length, location: x => x.location, status: x => x.status });
  const d = list.find(x => x.id === sel);
  const setStatus = (id: string, patch: Partial<Drop>, msg: string) => { const prev = list; setList(l => l.map(x => (x.id === id ? { ...x, ...patch } : x))); undo.show(msg, () => setList(prev)) };
  const log = (v: Record<string, string>) => { const len = Number(v.length) || 0; if (len < DROP_MIN) return notify(`Too short to keep. Drops under ${DROP_MIN} in. go to scrap.`); const d0: Drop = { id: `dx${Date.now()}`, tag: `DR-${String(900 + list.length).padStart(4, '0')}`, part: v.part, color: v.color, length: len, location: v.location, sourceMo: v.sourceMo || 'None', job: v.job, cut: TODAY, status: 'Available' }; setList(all => [d0, ...all]); setLogging(false); printTag(d0) };
  return <div className="page production-page">
    <PageHead title="Drops" subtitle={`Pieces under ${DROP_MIN} in are scrap, not drops`} actions={<Button secondary icon="plus" onClick={() => setLogging(true)}>Log drop</Button>} />
    <div className="mo-filters"><Tabs value={tab} onChange={setTab} items={[['Available', 'Available', list.filter(x => x.status === 'Available').length], ['Reserved', 'Reserved', list.filter(x => x.status === 'Reserved').length], ['all', 'All', list.length]]} /><Field label="Part"><Select value={part} onChange={setPart} all="All parts" options={[...new Set(seedDrops.map(x => x.part))].sort()} /></Field><Field label="Color"><Select value={color} onChange={setColor} all="All colors" options={COLORS} /></Field><Field label="At least (ft)"><input className="ie-short" value={minLen} onChange={e => setMinLen(e.target.value.replace(/[^\d.]/g, ''))} placeholder="0" /></Field></div>
    <div className="workorder-layout">
      <section className="table-panel"><div className="table-wrap"><table><thead><tr><SortTh k="tag" sort={sort} toggle={toggle}>Tag</SortTh><SortTh k="part" sort={sort} toggle={toggle}>Part</SortTh><SortTh k="color" sort={sort} toggle={toggle}>Color / finish</SortTh><SortTh k="length" sort={sort} toggle={toggle} right>Length</SortTh><SortTh k="location" sort={sort} toggle={toggle}>Location</SortTh><th>Cut from</th><SortTh k="status" sort={sort} toggle={toggle}>Status</SortTh></tr></thead><tbody>
        {sorted.map(x => <tr key={x.id} className={sel === x.id ? 'selected-row' : ''} onClick={() => setSel(x.id)}><td><strong>{x.tag}</strong></td><td>{x.part}</td><td className="px-muted">{x.color}</td><td className="px-right"><strong>{ftIn(x.length)}</strong></td><td className="px-muted">{x.location.replace('HQ/Drops/', '')}</td><td className="px-muted"><MOIdPeek id={x.sourceMo} /></td><td><Pill tone={DROP_TONE[x.status]}>{x.status}</Pill></td></tr>)}
        {rows.length === 0 && <tr><td colSpan={7} className="px-empty">No drops match.</td></tr>}
      </tbody></table></div></section>
      {d && <Aside title={`${d.tag}, ${d.part}`} badge={<Pill tone={DROP_TONE[d.status]}>{d.status}</Pill>} sub={`${ftIn(d.length)}, ${d.color}`} onClose={() => setSel(null)}>
        <Section><KV rows={[['Length', `${ftIn(d.length)} (${d.length} in)`], ['Color / finish', d.color], ['Location', d.location], ['Cut from', `${d.sourceMo}, ${fmtDate(d.cut)}`], ['Job lot', `${d.job} ${jobName(d.job)}`], ['Reserved for', d.reservedFor ?? 'Nothing']]} /></Section>
        <Section><div className="px-actions">{d.status === 'Available' && <Button onClick={async () => { const mo = (await ask({ title: `Reserve ${d.tag}`, text: `${ftIn(d.length)} ${d.part}, ${d.color}. Which MO is it for?`, label: 'MO', ok: 'Reserve' }))?.trim(); if (mo) setStatus(d.id, { status: 'Reserved', reservedFor: /^\d+$/.test(mo) ? `WH/MO/${mo.padStart(5, '0')}` : mo.toUpperCase() }, `${d.tag} reserved for ${mo}`) }}>Reserve for an MO</Button>}{d.status === 'Reserved' && <><Button icon="check" onClick={() => setStatus(d.id, { status: 'Used' }, `${d.tag} marked used`)}>Mark used</Button><Button secondary onClick={() => setStatus(d.id, { status: 'Available', reservedFor: undefined }, `${d.tag} released, back to available`)}>Release</Button></>}<Button secondary onClick={() => printTag(d)}>Print tag</Button>{d.status !== 'Scrapped' && d.status !== 'Used' && <Button secondary onClick={() => setStatus(d.id, { status: 'Scrapped' }, `${d.tag} scrapped`)}>Scrap</Button>}</div></Section>
      </Aside>}
    </div>
    {logging && <FormModal title="Log a drop" description={`Only drops of ${DROP_MIN} in. or longer are kept.`} submitLabel="Save and print tag" onClose={() => setLogging(false)} onSubmit={log} fields={[{ name: 'part', label: 'Part', type: 'select', options: PRODUCTS.map(p => p.code) }, { name: 'color', label: 'Color / finish', type: 'select', options: COLORS }, { name: 'length', label: 'Length (inches)', type: 'number', required: true }, { name: 'location', label: 'Rack and bay', initial: 'HQ/Drops/Remnant Rack' }, { name: 'job', label: 'Job', type: 'select', options: jobs.map(j => j.number) }, { name: 'sourceMo', label: 'Cut on MO', placeholder: 'WH/MO/00331' }]} />}
    {undo.node}
  </div>;
}

/* ---------- Supplies ---------- */


addLists(() => [{
  id: 'supplies', group: 'Inventory', title: 'Supplies', page: 'inventory:supplies', keys: ['name'],
  fields: [{ k: 'name', l: 'Item', also: ['Supply', 'Item name'] }, { k: 'category', l: 'Category' }, { k: 'location', l: 'Location', also: ['Area'] }, { k: 'unit', l: 'Unit' }, { k: 'onHand', l: 'On hand', t: 'num', also: ['Last count', 'Count', 'Qty', 'Quantity'] }, { k: 'min', l: 'Minimum', t: 'num', also: ['Min', 'Reorder at (min)', 'Reorder at'] }, { k: 'max', l: 'Maximum', t: 'num', also: ['Max', 'Fill to (max)', 'Fill to'] }, { k: 'part', l: 'Part #', also: ['Part # / link'] }, { k: 'vendor', l: 'Vendor' }, { k: 'used30', l: 'Used, 30 days', t: 'num', also: ['Taken last 30 days'] }],
  rows: () => read<Supply[]>('inventory.supplies.v2', seedSupplies).map(s => ({ ...s })), write: rows => { localStorage.setItem('inventory.supplies.v2', JSON.stringify(rows)); window.dispatchEvent(new Event('purchase-change')) },
  blank: () => ({ category: 'Shop', location: '', unit: 'ea', onHand: 0, min: 0, vendor: '', used30: 0 }),
}]);
export function SuppliesView() {
  const [list, setList] = useStored<Supply[]>('inventory.supplies.v2', seedSupplies);
  useEffect(() => { const r = () => setList(read<Supply[]>('inventory.supplies.v2', seedSupplies)); window.addEventListener('purchase-change', r); return () => window.removeEventListener('purchase-change', r) }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const isLow = (x: Supply) => x.min > 0 && x.onHand <= x.min;
  const [cat, setCat] = useState(''), [q, setQ] = useState(''), [low, setLow] = useState(false), [sel, setSel] = useState<string | null>(null), [qty, setQty] = useState(1);
  const undo = useUndo();
  const rows = list.filter(s => (!cat || s.category === cat) && (!low || isLow(s)) && (!q || s.name.toLowerCase().includes(q.toLowerCase())));
  const { sorted, sort, toggle } = useSort(rows, { name: x => x.name, category: x => x.category, location: x => x.location, onHand: x => x.onHand, short: x => x.onHand - x.min, used: x => x.used30 });
  const s = list.find(x => x.id === sel), lowCount = list.filter(isLow).length;
  const change = (id: string, by: number) => { const prev = list, item = list.find(x => x.id === id)!; setList(l => l.map(x => (x.id === id ? { ...x, onHand: Math.max(0, x.onHand + by) } : x))); logItem(id, by > 0 ? `Added ${by} ${item.unit}.` : `Took ${-by} ${item.unit}.`); undo.show(by > 0 ? `Added ${by} ${item.unit}` : `Took ${-by} ${item.unit}`, () => setList(prev), `${item.name}. Recorded with your name and the time.`) };
  return <div className="page production-page">
    <PageHead title="Supplies" subtitle={`${lowCount} at or below minimum`} actions={<><Button secondary onClick={() => openImport('supplies')}>Import</Button><Button secondary onClick={() => exportList(findList('supplies')!)}>Export</Button></>} />
    <div className="mo-filters"><Field label="Find"><input value={q} onChange={e => setQ(e.target.value)} placeholder="Blades, gloves..." /></Field><Field label="Category"><Select value={cat} onChange={setCat} all="All categories" options={[...new Set(list.map(x => x.category))]} /></Field><label className="ie-check"><input type="checkbox" checked={low} onChange={e => setLow(e.target.checked)} /> At or below minimum only</label></div>
    <div className="workorder-layout">
      <section className="table-panel"><div className="table-wrap"><table><thead><tr><SortTh k="name" sort={sort} toggle={toggle}>Item</SortTh><SortTh k="category" sort={sort} toggle={toggle}>Category</SortTh><SortTh k="location" sort={sort} toggle={toggle}>Location</SortTh><SortTh k="onHand" sort={sort} toggle={toggle} right>On hand</SortTh><SortTh k="short" sort={sort} toggle={toggle} right>Minimum</SortTh><SortTh k="used" sort={sort} toggle={toggle} right>Used, 30 days</SortTh><th className="px-right">Quick</th></tr></thead><tbody>
        {sorted.map(x => <tr key={x.id} className={sel === x.id ? 'selected-row' : ''} onClick={() => { setSel(x.id); setQty(1) }}><td><strong>{x.name}</strong></td><td className="px-muted">{x.category}</td><td className="px-muted">{x.location}</td><td className={`px-right ${isLow(x) ? 'px-late' : ''}`}><strong>{x.onHand}</strong> <small className="px-muted">{x.unit}</small></td><td className="px-right px-muted">{x.min}</td><td className="px-right px-muted">{x.used30}</td>
          <td className="px-right" onClick={e => e.stopPropagation()}><span className="ie-quick"><button aria-label={`Take one ${x.name}`} onClick={() => change(x.id, -1)}>−</button><button aria-label={`Add one ${x.name}`} onClick={() => change(x.id, 1)}>+</button></span></td></tr>)}
        {rows.length === 0 && <tr><td colSpan={7} className="px-empty">Nothing matches.</td></tr>}
      </tbody></table></div></section>
      {s && <Aside title={s.name} sub={`${s.category}, ${s.location}`} onClose={() => setSel(null)}>
        <Section><div className="ie-count"><b className={isLow(s) ? 'px-late' : ''}>{s.onHand}</b><small>{s.unit} on hand, minimum {s.min}</small></div>
          <div className="ie-stepper"><button aria-label="Less" onClick={() => setQty(v => Math.max(1, v - 1))}>−</button><b>{qty}</b><button aria-label="More" onClick={() => setQty(v => v + 1)}>+</button></div>
          <div className="ie-take"><button onClick={() => change(s.id, -qty)}>Take {qty}</button><button className="add" onClick={() => change(s.id, qty)}>Add {qty}</button></div></Section>
        <Section><KV rows={[['Vendor', s.vendor], ['Used, last 30 days', `${s.used30} ${s.unit}`], ['Location', s.location]]} /></Section>
        {isLow(s) && <Section><p className="px-small">At or below minimum. Both open a draft. Nothing is ordered or sent until you do it.</p><div className="px-actions"><Button disabled={!s.vendor} onClick={() => { if (openVendorDraft(s.vendor)) goTo('purchase:po') }}>Open draft order</Button><Button secondary onClick={() => draftTo(vendorEmail(s.vendor), s.vendor, 'Contacts', `Reorder: ${s.name}`, `Hello,\n\nPlease send a quote and lead time for ${Math.max(s.min * 2 - s.onHand, 1)} ${s.unit} of ${s.name} for First Choice Glass.\n\nWe are at ${s.onHand} ${s.unit} with a minimum of ${s.min}.\n\nBest regards,\nAnthony`)}>Draft reorder</Button></div></Section>}
      </Aside>}
    </div>
    {undo.node}
  </div>;
}

/* ---------- Truck loads ---------- */

type LoadStatus = 'Planning' | 'Loading' | 'Loaded' | 'On the road' | 'Delivered';
interface LoadLine { item: string; qty: number; unit: string; loaded: number; frames?: boolean }
interface Load { id: string; ref: string; jobId: string; sequence: string; date: string; window: string; truck: string; driver: string; status: LoadStatus; destination: string; lines: LoadLine[]; notes?: string }
/** Truck loads as saved, for pages outside this one (Finished Frames follows them). */
export const readLoads = (): Load[] => read('inventory.loads.v3', seedLoads);
/** Move a truck load to a status from another page (Load Lists). Loaded also counts everything on as loaded. */
export function setLoadStatus(ref: string, status: LoadStatus) {
  const next = readLoads().map(l => l.ref === ref ? { ...l, status, lines: status === 'Planning' ? l.lines : l.lines.map(x => ({ ...x, loaded: x.qty })) } : l);
  localStorage.setItem('inventory.loads.v3', JSON.stringify(next)); moveLoadDoors(ref, status); window.dispatchEvent(new Event('inv1-change'));
}
const seedLoads: Load[] = liveSeed([
  { id: 'ld2', ref: 'WH/OUT/00432', jobId: 'j1', sequence: '3', date: '2026-11-25', window: '8 AM to 2 PM', truck: 'Truck 2, 48 ft flatbed', driver: 'Jamal Pierce', status: 'Planning', destination: 'MUSC Clemson, 200 Patrick Square Blvd', lines: [{ item: 'CW frames, sequence 3', qty: 14, unit: 'frames', loaded: 0, frames: true }, { item: 'Face caps and pressure plates, bundled', qty: 6, unit: 'bundles', loaded: 0 }, { item: 'Back pans BP-1 to BP-64', qty: 4, unit: 'crates', loaded: 0 }], notes: 'Frames are waiting on QC. Load once they pass.' },
  { id: 'ld5', ref: 'WH/OUT/00433', jobId: 'j5', sequence: '2', date: '2026-11-30', window: '7 AM to 12 PM', truck: 'Truck 1, 26 ft box', driver: 'Mariano', status: 'Planning', destination: 'Wake Tech RTP Hall B, Morrisville', lines: [{ item: 'SF frames, sequence 2', qty: 8, unit: 'frames', loaded: 0, frames: true }, { item: 'Doors D101 to D112', qty: 12, unit: 'doors', loaded: 0 }] },
  { id: 'ld1', ref: 'WH/OUT/00434', jobId: 'j3', sequence: '5', date: '2026-12-02', window: '7 AM to 11 AM', truck: 'Truck 2, 48 ft flatbed', driver: 'Jamal Pierce', status: 'Planning', destination: 'HUB Raleigh, 301 Hillsborough St', lines: [{ item: 'CW frames, sequence 5', qty: 11, unit: 'frames', loaded: 0, frames: true }, { item: 'Setting blocks and shims', qty: 2, unit: 'boxes', loaded: 0 }], notes: 'GC crane Tuesday and Thursday only. Call super 30 min out.' },
  { id: 'ld3', ref: 'WH/OUT/00429', jobId: 'j7', sequence: '9', date: '2026-11-20', window: '6 AM to 10 AM', truck: 'Third party, Carolina Freight', driver: 'Carolina Freight', status: 'Delivered', destination: 'Atrium Pineville Tower', lines: [{ item: 'CW frames, sequence 9', qty: 5, unit: 'frames', loaded: 5, frames: true }], notes: 'Signed by GC super.' },
  { id: 'ld4', ref: 'WH/OUT/00426', jobId: 'j7', sequence: '8', date: '2026-11-13', window: '7 AM to 2 PM', truck: 'Truck 2, 48 ft flatbed', driver: 'Jamal Pierce', status: 'Delivered', destination: 'Atrium Pineville Tower', lines: [{ item: 'CW frames, sequence 8', qty: 8, unit: 'frames', loaded: 8, frames: true }] },
]);
const LOAD_TONE: Record<LoadStatus, Tone> = { Planning: 'gray', Loading: 'amber', Loaded: 'blue', 'On the road': 'violet', Delivered: 'green' };
const NEXT_LOAD: Partial<Record<LoadStatus, [LoadStatus, string]>> = { Planning: ['Loading', 'Start loading'], Loading: ['Loaded', 'Mark loaded'], Loaded: ['On the road', 'Truck left'], 'On the road': ['Delivered', 'Mark delivered'] };

/** Where and how each job takes deliveries. Saved per job, filled into every new load for that job. */
type Site = { address?: string; contact?: string; phone?: string; hours?: string; notes?: string };
const siteInfo = (): Record<string, Site> => { try { return JSON.parse(localStorage.getItem('inventory.jobsite.v1') || '{}') } catch { return {} } };
function SiteInfo({ jobId, onSaved }: { jobId: string; onSaved: () => void }) {
  const s = siteInfo()[jobId] ?? {}, rows: [keyof Site, string][] = [['address', 'Jobsite address'], ['contact', 'Site contact'], ['phone', 'Phone'], ['hours', 'Receiving hours'], ['notes', 'Delivery notes']];
  const edit = async (k: keyof Site, label: string) => { const v = await ask({ title: `${jobById(jobId).name}: ${label.toLowerCase()}`, label, value: s[k] ?? '', ok: 'Save' }); if (v === null) return; const all = siteInfo(); all[jobId] = { ...all[jobId], [k]: v.trim() || undefined }; localStorage.setItem('inventory.jobsite.v1', JSON.stringify(all)); onSaved() };
  return <dl className="ie-site">{rows.map(([k, l]) => <div key={k}><dt>{l}</dt><dd><button onClick={() => void edit(k, l)}>{s[k] || <span className="px-muted">Add</span>}</button></dd></div>)}</dl>;
}

export function LoadsView() {
  const [list, setList] = useStored<Load[]>('inventory.loads.v3', seedLoads), [, refresh] = useState(0);
  const [tab, setTab] = useState<'upcoming' | 'Delivered' | 'all'>('upcoming'), [sel, setSel] = useState<string | null>('ld2'), [creating, setCreating] = useState(false);
  // Frames can only go on the truck once they pass QC: count QC-passed frames on the sequence's MOs.
  const { tasks } = useProduction();
  const qcPassed = (ld: Load) => tasks.filter(t => t.jobId === ld.jobId && t.sequence === ld.sequence && t.qc && t.unit === 'frames').reduce((a, t) => a + t.passed, 0);
  const undo = useUndo();
  const rows = list.filter(l => (tab === 'all' ? true : tab === 'upcoming' ? l.status !== 'Delivered' : l.status === 'Delivered')).sort((a, b) => a.date.localeCompare(b.date));
  const l = list.find(x => x.id === sel);
  const update = (id: string, fn: (x: Load) => Load) => setList(all => all.map(x => (x.id === id ? fn(x) : x)));
  const advance = (ld: Load) => { const nx = NEXT_LOAD[ld.status]![0]; if (nx === 'Loaded' && ld.lines.some(x => x.loaded < x.qty)) return notify('Not everything is on the truck yet.'); const prev = list; update(ld.id, x => ({ ...x, status: nx })); const d = moveLoadDoors(ld.ref, nx); undo.show(`${ld.ref}: ${nx}${d ? `, ${d} doors ${nx === 'Delivered' ? 'delivered' : 'loaded'}` : ''}`, () => { setList(prev); moveLoadDoors(ld.ref, ld.status) }, nx === 'Delivered' ? 'The frames and doors show as Delivered.' : undefined) };
  // Odoo "Add Ready Doors": staged doors of this job go on this truck as a doors line.
  const [doorRows] = useModel('doors', D.doors);
  const addDoors = (ld: Load) => { const num = jobById(ld.jobId).number, n = addDoorsToLoad(num, ld.ref); if (!n) return notify('No staged doors for this job. Advance them to Stage for Delivery on the door MO first.'); update(ld.id, x => { const line = x.lines.find(y => y.unit === 'doors' && y.item.startsWith('Staged doors')); return { ...x, lines: line ? x.lines.map(y => y === line ? { ...y, qty: y.qty + n } : y) : [...x.lines, { item: 'Staged doors (from All Doors)', qty: n, unit: 'doors', loaded: 0 }] } }); notify(`${n} doors added to ${ld.ref}`) };
  // Frames that passed QC but aren't on any load yet, per job and sequence: the shipping lead drafts a load from these in one tap.
  const ready = (() => {
    const m = new Map<string, { jobId: string; sequence: string; passed: number }>();
    tasks.filter(t => t.qc && t.unit === 'frames' && t.passed > 0 && t.sequence).forEach(t => { const k = `${t.jobId}|${t.sequence}`, cur = m.get(k) ?? { jobId: t.jobId, sequence: t.sequence!, passed: 0 }; cur.passed += t.passed; m.set(k, cur) });
    const shipped = (r: { jobId: string; sequence: string }) => tasks.filter(t => t.jobId === r.jobId && t.sequence === r.sequence && /load to deliver/i.test(t.operation)).reduce((a, t) => a + t.done, 0);
    return [...m.values()].map(r => ({ ...r, free: r.passed - shipped(r) - list.filter(x => x.jobId === r.jobId && x.sequence === r.sequence).reduce((a, x) => a + x.lines.filter(y => y.frames).reduce((b, y) => b + y.qty, 0), 0) })).filter(r => r.free > 0);
  })();
  const draft = (r: { jobId: string; sequence: string; free: number }) => { const j = jobById(r.jobId), nums = list.map(x => Number(x.ref.split('/').pop()) || 0), prev = list; const ld: Load = { id: `ldx${Date.now()}`, ref: `WH/OUT/${String(Math.max(0, ...nums) + 1).padStart(5, '0')}`, jobId: r.jobId, sequence: r.sequence, date: workday(TODAY, 2), truck: 'Truck 2, 48 ft flatbed', driver: 'Jamal Pierce', status: 'Planning', destination: siteInfo()[r.jobId]?.address || `${j.name} jobsite`, window: siteInfo()[r.jobId]?.hours || '7 AM to 12 PM', lines: [{ item: `Frames, sequence ${r.sequence} (passed QC)`, qty: r.free, unit: 'frames', loaded: 0, frames: true }], notes: [siteInfo()[r.jobId]?.notes, 'Drafted from frames that passed QC. Check the date, truck and anything else going on it.'].filter(Boolean).join(' ') }; setList(all => [ld, ...all]); setSel(ld.id); undo.show(`${ld.ref} drafted, ${r.free} frames`, () => setList(prev)) };
  const create = (v: Record<string, string>) => { const job = jobs.find(j => v.job.startsWith(j.number))!, nums = list.map(x => Number(x.ref.split('/').pop()) || 0), frames = v.item.toLowerCase().includes('frame'); const ld: Load = { id: `ldx${Date.now()}`, ref: `WH/OUT/${String(Math.max(...nums) + 1).padStart(5, '0')}`, jobId: job.id, sequence: v.sequence, date: v.date, window: v.window, truck: v.truck, driver: v.driver, status: 'Planning', destination: v.destination, lines: [{ item: v.item, qty: Number(v.qty) || 1, unit: frames ? 'frames' : 'pcs', loaded: 0, frames }] }; setList(all => [ld, ...all]); setSel(ld.id); setCreating(false); notify(`${ld.ref} created`) };
  return <div className="page production-page">
    <PageHead title="Truck loads" subtitle="Load lists, trucks and deliveries" actions={<Button icon="plus" onClick={() => setCreating(true)}>New load</Button>} />
    <div className="mo-filters"><Tabs value={tab} onChange={setTab} items={[['upcoming', 'Upcoming', list.filter(x => x.status !== 'Delivered').length], ['Delivered', 'Delivered', list.filter(x => x.status === 'Delivered').length], ['all', 'All', list.length]]} /></div>
    {ready.length > 0 && <div className="ie-ready"><strong>Ready to ship, not on a truck yet</strong>{ready.map(r => { const j = jobById(r.jobId); return <span key={`${r.jobId}${r.sequence}`}>{j.number} {j.name}, seq {r.sequence}: <b>{r.free} frames</b> passed QC <Button secondary onClick={() => draft(r)}>Draft load</Button></span> })}</div>}
    <div className="workorder-layout">
      <section className="table-panel"><div className="table-wrap"><table><thead><tr><th>Reference</th><th>Date</th><th>Job</th><th>Truck</th><th>Driver</th><th className="px-right">Loaded</th><th>Status</th></tr></thead><tbody>
        {rows.map(x => { const q = x.lines.reduce((a, y) => a + y.qty, 0), ld = x.lines.reduce((a, y) => a + y.loaded, 0), j = jobById(x.jobId); return <tr key={x.id} className={sel === x.id ? 'selected-row' : ''} onClick={() => setSel(x.id)}><td><strong>{x.ref}</strong></td><td>{fmtDate(x.date, { weekday: 'short', month: 'short', day: 'numeric' })}<small className="cell-sub">{x.window}</small></td><td>{j.number} seq {x.sequence}<small className="cell-sub">{j.name}</small></td><td className="px-muted">{x.truck}</td><td>{x.driver}</td><td className="px-right">{ld}/{q}</td><td><Pill tone={LOAD_TONE[x.status]}>{x.status}</Pill></td></tr> })}
        {rows.length === 0 && <tr><td colSpan={7} className="px-empty">No loads here.</td></tr>}
      </tbody></table></div></section>
      {l && <Aside title={l.ref} badge={<Pill tone={LOAD_TONE[l.status]}>{l.status}</Pill>} sub={`${jobById(l.jobId).number} ${jobById(l.jobId).name}, sequence ${l.sequence}`} onClose={() => setSel(null)}>
        <Section><KV rows={[['Date', `${fmtDate(l.date, { weekday: 'short', month: 'short', day: 'numeric' })}, ${l.window}`], ['Truck', l.truck], ['Driver', l.driver], ['Deliver to', l.destination]]} />{l.notes && <p className="px-note">{l.notes}</p>}</Section>
        <Section title="Jobsite" right={<small className="px-muted">Saved for every load to this job</small>}><SiteInfo key={l.jobId} jobId={l.jobId} onSaved={() => refresh(n => n + 1)} /></Section>
        <Section><TruckFill lines={l.lines} /></Section>
        <Section title="Load list" right={<small className="px-muted">Tap a line when it's on the truck</small>}><ul className="ie-load">{l.lines.map((ln, i) => { const full = ln.loaded >= ln.qty, readyN = ln.frames ? Math.min(ln.qty, qcPassed(l)) : ln.qty; return <li key={i}><button disabled={l.status === 'Delivered' || (ln.frames && !full && readyN === 0)} title={ln.frames && readyN < ln.qty ? `${readyN} of ${ln.qty} frames have passed QC` : undefined} onClick={() => { const prev = list, amount = full ? 0 : readyN; update(l.id, x => ({ ...x, lines: x.lines.map((y, k) => (k === i ? { ...y, loaded: amount } : y)) })); if (ln.frames) undo.show(full ? 'Frames taken off the truck' : `${amount} frames loaded`, () => setList(prev), amount < ln.qty && !full ? `Only ${readyN} of ${ln.qty} have passed QC.` : undefined) }}><span className={full ? 'on' : ''}>{full ? '✓' : ''}</span><span className="ie-load-item">{ln.item}</span><span className="px-muted ie-load-qty">{ln.loaded}/{ln.qty} {ln.unit}{ln.frames && l.status !== 'Delivered' && readyN < ln.qty && <small className="ie-qc-note">{readyN} passed QC</small>}</span></button></li> })}</ul></Section>
        <Section><div className="px-actions">{NEXT_LOAD[l.status] && <Button onClick={() => advance(l)}>{NEXT_LOAD[l.status]![1]}</Button>}{(l.status === 'Planning' || l.status === 'Loading') && <Button secondary onClick={() => addDoors(l)}>Add staged doors ({readyDoors(doorRows, jobById(l.jobId).number).length})</Button>}<Button secondary onClick={() => goTo('inventory:deliveries')}>Delivery order</Button>
          <Button secondary onClick={() => printDoc(`Load list ${l.ref}`, `${jobById(l.jobId).number} ${jobById(l.jobId).name}, sequence ${l.sequence}`, [['Deliver to', l.destination], ['Date', `${fmtDate(l.date)}, ${l.window}`], ['Truck', l.truck], ['Driver', l.driver], ...(l.notes ? [['Notes', l.notes] as [string, string]] : [])], { columns: ['Item', 'Qty', 'Loaded'], rows: l.lines.map(x => [x.item, `${x.qty} ${x.unit}`, `____ / ${x.qty}`]) })}>Print load list</Button>
          <Button secondary onClick={() => draftTo(siteEmail(jobById(l.jobId).number), jobById(l.jobId).name, 'the project directory', `Delivery ${fmtDate(l.date)}: ${jobById(l.jobId).name}, sequence ${l.sequence}`, `Hello,\n\n${l.ref} for ${jobById(l.jobId).name} sequence ${l.sequence} is scheduled for ${fmtDate(l.date)}, ${l.window}, on ${l.truck} with ${l.driver}.\n\nOn the truck:\n${l.lines.map(x => `- ${x.qty} ${x.unit}, ${x.item}`).join('\n')}\n\nPlease confirm someone will be on site to receive it.\n\nBest regards,\nAnthony`)}>Notify</Button></div></Section>
      </Aside>}
    </div>
    {creating && <FormModal title="New load" submitLabel="Create load" onClose={() => setCreating(false)} onSubmit={create} fields={[{ name: 'job', label: 'Job', type: 'select', options: jobs.map(j => `${j.number} ${j.name}`) }, { name: 'sequence', label: 'Sequence', required: true }, { name: 'date', label: 'Delivery date', type: 'date', initial: workday(TODAY, 5) }, { name: 'window', label: 'Window', initial: '7 AM to 12 PM' }, { name: 'truck', label: 'Truck', type: 'select', options: ['Truck 1, 26 ft box', 'Truck 2, 48 ft flatbed', 'Third party, Carolina Freight'] }, { name: 'driver', label: 'Driver', initial: 'Jamal Pierce' }, { name: 'destination', label: 'Destination', required: true, full: true }, { name: 'item', label: 'First line', initial: 'Frames' }, { name: 'qty', label: 'Quantity', type: 'number', initial: 1 }]} />}
    {undo.node}
  </div>;
}

/* ---------- Racks & locations ---------- */

/** The sticks on one rack arm, drawn from the real count: more pieces, a taller bundle. */
function Sticks({ qty, max }: { qty: number; max: number }) {
  const n = qty ? Math.max(1, Math.round((qty / max) * 12)) : 0;
  return <svg className="rk-art" viewBox="0 0 200 26" preserveAspectRatio="none" aria-hidden="true"><path className="rk-arm" d="M2 23.5h196" />{Array.from({ length: n }, (_, i) => { const row = Math.floor(i / 3), col = i % 3; return <rect key={i} className="rk-stick" style={{ animationDelay: `${i * 25}ms` }} x={4 + col * 2 + row * 3} y={19.5 - row * 4} width={188 - row * 8 - col * 3} height={3} rx={0.6} /> })}</svg>;
}

/** One bay on the rack map: the real Odoo snapshot plus anything the portal has put there since. */
interface BayInfo { loc: string; label: string; jobs: string[]; lines: number; qty: number }
function bayInfo(loc: string, label: string): BayInfo {
  const snap = ODOO_RACK_SNAPSHOT[loc], here = stock.filter(s => s.location === loc);
  return { loc, label, jobs: [...new Set([...(snap?.jobs ?? []), ...here.map(s => s.job)])], lines: (snap?.lines ?? 0) + here.length, qty: (snap?.qty ?? 0) + here.reduce((a, s) => a + s.onHand, 0) };
}
const OTHER_LOCATIONS = [{ name: 'HQ/Pit Zone', use: 'Just received, not inspected yet', items: 9 }, { name: 'HQ/QC hold', use: 'On hold until QC passes', items: 3 }, { name: 'HQ/Glass Rack Zone', use: 'Glass and spandrel lites', items: 5 }, { name: 'HQ/Stock/Break Metal Racks', use: 'Break metal and flashing', items: 7 }, { name: 'Remnant Rack', use: 'Drops and remnants', items: 42 }, { name: 'HQ/Post-Production', use: 'Finished frames waiting to load', items: 6 }];

export function LocationsView() {
  const [sel, setSel] = useState<string | null>('HQ/Stock/RACK K5 BAY 3');
  const [q, setQ] = useState(''), [usedOnly, setUsedOnly] = useState(false), [pin, setPin] = useState<string | null>(null), [peek, setPeek] = useState<string | null>(null), hot = peek ?? pin;
  const all = RACK_ZONES.flatMap(z => z.racks.flatMap(rk => [...(rk.floor ? [0] : []), ...Array.from({ length: rk.bays }, (_, i) => i + 1)].map(n => bayInfo(bayLocation(rk, n), n === 0 ? `${rk.label}, floor` : `${rk.label}, bay ${n}`))));
  const used = all.filter(b => b.lines > 0), maxQty = Math.max(1, ...used.map(b => b.qty));
  const b = all.find(x => x.loc === sel), contents = b ? stock.filter(s => s.location === b.loc) : [], snap = b && ODOO_RACK_SNAPSHOT[b.loc];
  const match = (x: BayInfo) => !q || x.label.toLowerCase().includes(q.toLowerCase()) || x.jobs.some(j => j.toLowerCase().includes(q.toLowerCase()));
  return <div className="page production-page">
    <PageHead title="Racks & locations" subtitle={`The shop's real racks from Odoo: ${RACK_ZONES.reduce((a, z) => a + z.racks.length, 0)} racks, ${all.length} bays. ${used.length} bays have material. Click a bay to see what's in it.`} />
    <div className="mo-filters"><Field label="Find a rack or job"><input value={q} onChange={e => setQ(e.target.value)} placeholder="K5, L01583..." /></Field><label className="ie-check"><input type="checkbox" checked={usedOnly} onChange={e => setUsedOnly(e.target.checked)} /> Only bays with material</label></div>
    <div className="rk-jobs" role="group" aria-label="Show a job on the racks"><span>Show a job</span>{[...new Set(used.flatMap(x => x.jobs))].sort().map(j => { const n = used.filter(x => x.jobs.includes(j)); return <button key={j} className={pin === j ? 'on' : ''} aria-pressed={pin === j} onClick={() => setPin(pin === j ? null : j)}>{j}<small>{n.length} {n.length === 1 ? 'bay' : 'bays'}, {n.reduce((a, x) => a + x.qty, 0)} pcs</small></button> })}</div>
    <div className="workorder-layout"><div className="pe-stack ie-grow">
      {RACK_ZONES.map(z => {
        const racks = z.racks.filter(rk => { const bs = all.filter(x => x.loc.includes(rk.id.startsWith('WALL ') ? `WALL RACK ${rk.id.slice(5)} ` : `RACK ${rk.id} `) || (rk.floor && x.loc === bayLocation(rk, 0))); return bs.some(x => match(x) && (!usedOnly || x.lines > 0)) });
        if (!racks.length) return null;
        return <Card key={z.name} title={z.name} right={z.note}><div className="rk-zone">{racks.map(rk => {
          const ns = [...Array.from({ length: rk.bays }, (_, i) => rk.bays - i), ...(rk.floor ? [0] : [])];
          return <div key={rk.id} className="rk-rack"><strong className="rk-name">{rk.label}</strong><div className="rk-frame">{ns.map(n => {
            const x = all.find(y => y.loc === bayLocation(rk, n))!, dim = (q && !match(x)) || (usedOnly && !x.lines), lit = !!hot && x.jobs.includes(hot);
            return <button key={n} className={`rk-level${n === 0 ? ' floor' : ''}${sel === x.loc ? ' on' : ''}${x.lines ? ' used' : ''}${dim ? ' dim' : ''}${lit ? ' lit' : ''}`} aria-label={`${x.label}${x.lines ? `, ${x.qty} pieces, job ${x.jobs.join(', ')}` : ', empty'}`} onClick={() => setSel(x.loc)} onMouseEnter={() => x.jobs[0] && setPeek(x.jobs[0])} onMouseLeave={() => setPeek(null)}>
              <span className="rk-n">{n === 0 ? 'Floor' : n}</span><Sticks qty={x.qty} max={maxQty} /><small>{x.lines ? <>{x.jobs[0]}{x.jobs.length > 1 ? ` +${x.jobs.length - 1}` : ''} <b>{x.qty}</b></> : 'Empty'}</small>
            </button>;
          })}</div></div>;
        })}</div></Card>;
      })}
      <Card title="Other locations"><div className="table-wrap"><table><tbody>{OTHER_LOCATIONS.map(o => <tr key={o.name}><td><strong>{o.name}</strong></td><td className="px-muted">{o.use}</td><td className="px-right">{o.items} lines</td></tr>)}</tbody></table></div></Card>
    </div>
      {b && <Aside title={b.label} sub={b.lines ? `Job lots ${b.jobs.join(', ')}` : 'Empty'} onClose={() => setSel(null)}>
        <Section><KV rows={[['Odoo location', b.loc], ['Lines', b.lines], ['Total quantity', b.qty]]} /></Section>
        <Section title="In this bay">
          {snap && <p className="px-small">Odoo count on Dec 1: {snap.lines} lines, {snap.qty} pieces, job {snap.jobs.join(', ')}.</p>}
          {contents.length > 0 && <ul className="ie-bay">{contents.map(s => <li key={s.id}><span><strong>{s.part}</strong> <span className="px-muted">{s.color}</span><small>{s.job}</small></span><span>{s.onHand} {s.unit}</span></li>)}</ul>}
          {!snap && contents.length === 0 && <p className="px-small">Nothing stored here.</p>}
        </Section>
        <Section><div className="px-actions"><Button secondary icon="file" onClick={() => printDoc(`Count sheet, ${b.label}`, 'Count what is in the bay, then enter it as an inventory adjustment.', [], { columns: ['Part', 'Color', 'Job', 'System qty', 'Counted'], rows: contents.map(s => [s.part, s.color, s.job, `${s.onHand} ${s.unit}`, '______']).concat(Array.from({ length: 8 }, () => ['', '', '', '', '______'])) })}>Count sheet</Button><button className="px-link" onClick={() => { goTo('inventory:overview'); window.setTimeout(() => window.dispatchEvent(new CustomEvent('inv-find', { detail: b.loc })), 300) }}>See the sticks in this bay</button><button className="px-link" onClick={() => goTo('inventory:stock')}>Open in Stock</button></div></Section>
      </Aside>}
    </div>
  </div>;
}

/* ---------- Products & profiles ---------- */

interface Product { code: string; description: string; system: string; vendor: string; unit: string; stockLength?: string; weight?: string; finishes: string; tracked: 'By job lot' | 'General stock' }
const PRODUCTS: Product[] = [
  { code: 'WW-2660', description: 'Mullion, 2-1/2 x 6', system: 'Curtain wall', vendor: 'Oldcastle BuildingEnvelope', unit: 'stick', stockLength: '24 ft', weight: '2.31 lb/ft', finishes: 'Any job finish', tracked: 'By job lot' }, { code: 'WW-2661', description: 'Jamb mullion', system: 'Curtain wall', vendor: 'Oldcastle BuildingEnvelope', unit: 'stick', stockLength: '24 ft', weight: '2.48 lb/ft', finishes: 'Any job finish', tracked: 'By job lot' },
  { code: 'WW-122', description: 'Horizontal, 2-1/2 x 6', system: 'Curtain wall', vendor: 'Oldcastle BuildingEnvelope', unit: 'stick', stockLength: '24 ft', weight: '1.92 lb/ft', finishes: 'Any job finish', tracked: 'By job lot' }, { code: 'WW-133', description: 'Sill horizontal', system: 'Curtain wall', vendor: 'Oldcastle BuildingEnvelope', unit: 'stick', stockLength: '24 ft', weight: '2.05 lb/ft', finishes: 'Any job finish', tracked: 'By job lot' },
  { code: 'WW-500', description: 'Pressure plate', system: 'Curtain wall', vendor: 'Oldcastle BuildingEnvelope', unit: 'stick', stockLength: '24 ft', weight: '0.62 lb/ft', finishes: 'Mill', tracked: 'By job lot' }, { code: 'WW-810', description: 'Face cap, snap-on', system: 'Curtain wall', vendor: 'Oldcastle BuildingEnvelope', unit: 'stick', stockLength: '24 ft', weight: '0.55 lb/ft', finishes: 'Any job finish', tracked: 'By job lot' },
  { code: '451T-005', description: 'Jamb, 2 x 4-1/2', system: 'Storefront', vendor: 'Kawneer', unit: 'stick', stockLength: '24 ft', weight: '1.71 lb/ft', finishes: 'Any job finish', tracked: 'By job lot' }, { code: '451T-001', description: 'Head, 2 x 4-1/2', system: 'Storefront', vendor: 'Kawneer', unit: 'stick', stockLength: '24 ft', weight: '1.48 lb/ft', finishes: 'Any job finish', tracked: 'By job lot' }, { code: '451T-002', description: 'Sill, 2 x 4-1/2', system: 'Storefront', vendor: 'Kawneer', unit: 'stick', stockLength: '24 ft', weight: '1.52 lb/ft', finishes: 'Any job finish', tracked: 'By job lot' },
  { code: 'RCS208', description: 'Cassette perimeter frame', system: 'Cassette', vendor: 'Oldcastle BuildingEnvelope', unit: 'stick', stockLength: '24 ft', finishes: 'Any job finish', tracked: 'By job lot' }, { code: 'RCS207', description: 'Cassette intermediate', system: 'Cassette', vendor: 'Oldcastle BuildingEnvelope', unit: 'stick', stockLength: '24 ft', finishes: 'Any job finish', tracked: 'By job lot' }, { code: 'RCS104', description: 'Cassette sill', system: 'Cassette', vendor: 'Oldcastle BuildingEnvelope', unit: 'stick', stockLength: '24 ft', finishes: 'Any job finish', tracked: 'By job lot' },
  { code: 'IGU-SB70', description: 'IGU, Solarban 70, 1 in', system: 'Glass', vendor: 'Vitro Glass', unit: 'lite', finishes: 'Clear / low-e', tracked: 'By job lot' }, { code: 'SPN-4', description: 'Spandrel, opacified', system: 'Glass', vendor: 'Vitro Glass', unit: 'lite', finishes: 'Per job', tracked: 'By job lot' },
  { code: 'ACM-4MM', description: 'ACM sheet, 4 mm, 62 x 196', system: 'ACM', vendor: 'Alucobond', unit: 'sheet', finishes: 'Per job', tracked: 'By job lot' }, { code: 'GALV-20', description: 'Galvanized sheet, 20 ga, 48 x 120', system: 'CMF', vendor: 'CMF Metals', unit: 'sheet', finishes: 'Galvanized', tracked: 'General stock' }, { code: 'AL-040', description: 'Aluminum coil, .040', system: 'CMF', vendor: 'CMF Metals', unit: 'coil', finishes: 'Painted, per job', tracked: 'By job lot' },
  { code: 'SB-4', description: 'Setting blocks, 4 in', system: 'Sealants & accessories', vendor: 'C.R. Laurence', unit: 'box', finishes: '', tracked: 'General stock' }, { code: '795-BLK', description: 'Dow 795 silicone, black', system: 'Sealants & accessories', vendor: 'Tremco Sealants', unit: 'tube', finishes: '', tracked: 'General stock' },
];

export function ProductsView() {
  const [addedProducts, setAddedProducts] = useStored<Product[]>('products.added.v2', []);
  const products = useMemo(() => {
    const baseCodes = new Set(PRODUCTS.map(p => p.code.toUpperCase()));
    const overrides = new Map(addedProducts.map(p => [p.code.toUpperCase(), p]));
    return [...PRODUCTS.map(p => overrides.get(p.code.toUpperCase()) ?? p), ...addedProducts.filter(p => !baseCodes.has(p.code.toUpperCase()))];
  }, [addedProducts]);
  const [sys, setSys] = useState(''), [q, setQ] = useState(''), [sel, setSel] = useState<string | null>(null), [creating, setCreating] = useState(false), [importing, setImporting] = useState(false);
  const productPlan = (sheet: SheetRow[]): ImportPlan<Product> => {
    const current = new Map(products.map(p => [p.code.toUpperCase(), p]));
    const seen = new Set<string>(), imports: Product[] = [], skipped: string[] = [], preview: string[][] = [];
    for (const [i, row] of sheet.entries()) {
      const code = field(row, 'Code', 'Internal Reference', 'Internal Ref', 'SKU').toUpperCase();
      const description = field(row, 'Description', 'Name', 'Product Name');
      if (!code || !description) { skipped.push(`Row ${i + 2}: Code and Description are required.`); continue; }
      if (seen.has(code)) { skipped.push(`Row ${i + 2}: Duplicate code ${code} in this file.`); continue; }
      seen.add(code);
      const old = current.get(code);
      const trackedText = field(row, 'Tracked', 'Tracking');
      const tracked = /general|none|no/i.test(trackedText) ? 'General stock' : /job|lot/i.test(trackedText) ? 'By job lot' : old?.tracked ?? 'By job lot';
      const product: Product = {
        code, description,
        system: field(row, 'System', 'System Type') || old?.system || 'Curtain wall',
        vendor: field(row, 'Vendor', 'Supplier') || old?.vendor || '',
        unit: field(row, 'Unit', 'UOM', 'Unit of Measure') || old?.unit || 'stick',
        stockLength: field(row, 'Stock Length', 'Stock Length (ft)') || old?.stockLength,
        weight: field(row, 'Weight') || old?.weight,
        finishes: field(row, 'Finishes', 'Finish') || old?.finishes || 'Any job finish',
        tracked: tracked as Product['tracked'],
      };
      imports.push(product);
      if (preview.length < 8) preview.push([product.code, product.description, product.system, product.vendor, product.unit, product.stockLength ?? '', product.tracked]);
    }
    const updated = imports.filter(p => current.has(p.code)).length;
    return { rows: imports, headers: ['Code', 'Description', 'System', 'Vendor', 'Unit', 'Stock length', 'Tracked'], preview, added: imports.length - updated, updated, skipped, importCount: imports.length };
  };
  const onHand = (code: string) => stock.filter(s => s.part === code).reduce((a, s) => a + s.onHand, 0);
  const rows = products.filter(p => (!sys || p.system === sys) && (!q || `${p.code} ${p.description} ${p.vendor}`.toLowerCase().includes(q.toLowerCase())));
  const { sorted, sort, toggle } = useSort(rows, { code: x => x.code, description: x => x.description, system: x => x.system, vendor: x => x.vendor, onHand: x => onHand(x.code) });
  const p = products.find(x => x.code === sel);
  const applyProducts = (imports: Product[]) => {
    const byCode = new Map(addedProducts.map(x => [x.code.toUpperCase(), x]));
    imports.forEach(x => byCode.set(x.code.toUpperCase(), x));
    setAddedProducts([...byCode.values()]);
    notify(`${imports.length} product rows imported`);
  };
  const create = (v: Record<string, string>) => { setAddedProducts(a => [...a, { code: v.code.toUpperCase(), description: v.description, system: v.system, vendor: v.vendor, unit: v.unit, stockLength: v.stockLength || undefined, finishes: 'Any job finish', tracked: v.tracked as Product['tracked'] }]); setSel(v.code.toUpperCase()); setCreating(false); notify(`${v.code.toUpperCase()} created`) };
  return <div className="page production-page">
    <PageHead title="Products" subtitle="Profiles, glass, supplies and fabrication materials" actions={<><Button secondary onClick={() => csvTemplate('1CG products import template.csv', ['Code', 'Description', 'System', 'Vendor', 'Unit', 'Stock length', 'Weight', 'Finishes', 'Tracked'])}>Download template</Button><ImportPhotos codes={products.map(x => x.code)} /><Button secondary onClick={() => setImporting(true)}>Import Excel / CSV</Button><Button icon="plus" onClick={() => setCreating(true)}>New</Button></>} />
    <div className="mo-filters"><Field label="Search"><input value={q} onChange={e => setQ(e.target.value)} placeholder="Code, description, vendor" /></Field><Field label="System"><Select value={sys} onChange={setSys} all="All systems" options={[...new Set(products.map(x => x.system))]} /></Field></div>
    <div className="workorder-layout">
      <section className="table-panel"><div className="table-wrap"><table><thead><tr><th className="pp-cell">Photo</th><SortTh k="code" sort={sort} toggle={toggle}>Code</SortTh><SortTh k="description" sort={sort} toggle={toggle}>Description</SortTh><SortTh k="system" sort={sort} toggle={toggle}>System</SortTh><SortTh k="vendor" sort={sort} toggle={toggle}>Vendor</SortTh><th>Unit</th><th>Stock length</th><SortTh k="onHand" sort={sort} toggle={toggle} right>On hand</SortTh></tr></thead><tbody>
        {sorted.map(x => <tr key={x.code} className={sel === x.code ? 'selected-row' : ''} onClick={() => setSel(x.code)}><td className="pp-cell"><ProductPhoto code={x.code} /></td><td><strong>{x.code}</strong></td><td>{x.description}</td><td className="px-muted">{x.system}</td><td className="px-muted">{x.vendor}</td><td className="px-muted">{x.unit}</td><td className="px-muted">{x.stockLength ?? ''}</td><td className="px-right">{onHand(x.code) || ''}</td></tr>)}
        {rows.length === 0 && <tr><td colSpan={8} className="px-empty">No products match.</td></tr>}
      </tbody></table></div></section>
      {p && <Aside title={p.code} sub={p.description} onClose={() => setSel(null)}><Section><KV rows={[['System', p.system], ['Vendor', p.vendor], ['Unit', p.unit], ['Stock length', p.stockLength ?? 'Not a profile'], ['Weight', p.weight ?? ''], ['Finishes', p.finishes || 'None'], ['Tracked', p.tracked], ['On hand, all jobs', `${onHand(p.code)} ${p.unit}s`]]} /></Section><Section><p className="px-small">Color on MOs always comes from Job tracking, not the takeoff. Standard stock length is 24 ft.</p></Section></Aside>}
    </div>
    {creating && <FormModal title="New product" submitLabel="Create product" onClose={() => setCreating(false)} onSubmit={create} fields={[{ name: 'code', label: 'Code', required: true, placeholder: 'WW-2662' }, { name: 'system', label: 'System', type: 'select', options: ['Curtain wall', 'Storefront', 'Cassette', 'Glass', 'Sealants & accessories', 'ACM', 'CMF'] }, { name: 'description', label: 'Description', required: true, full: true }, { name: 'vendor', label: 'Vendor', required: true }, { name: 'unit', label: 'Unit', type: 'select', options: ['stick', 'pc', 'lite', 'box', 'sheet', 'tube', 'coil'] }, { name: 'stockLength', label: 'Stock length', placeholder: '24 ft' }, { name: 'tracked', label: 'Tracked', type: 'select', options: ['By job lot', 'General stock'] }]} />}
    {importing && <ImportDialog title="Import products" instructions="Use the template headers. Code and Description are required. Matching codes update products; new codes are added. Blank optional cells keep existing values." buildPlan={productPlan} onClose={() => setImporting(false)} onImport={applyProducts} />}
  </div>;
}
