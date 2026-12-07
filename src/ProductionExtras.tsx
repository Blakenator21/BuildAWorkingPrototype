// Planning, Work centers and CMF quotes, ported from the original 1CG Portal
// (src/components/production/extras.tsx and src/lib/mock/production-extras.ts).
import { liveSeed, TODAY, workday } from './today';
import { Fragment, useState, type ReactNode } from 'react';
import { Button, Icon, PageHead, Status } from './App';
import { deptInfo, jobOf, jobs, type Task } from './production-data';
import { COMPANY_HOLIDAYS } from './employee-data';
import { JobPeek } from './Peek';
import './ProductionExtras.css';
import './ProjectsRecord.css';

type Data = { tasks: Task[]; saveTask: (t: Task) => void };

const OPEN = ['Planned', 'Ready', 'Running', 'Paused', 'Blocked', 'Awaiting QC'];
const DEPTS = Object.keys(deptInfo);
const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const fmtDate = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function read<T>(key: string, fallback: T): T { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback } catch { return fallback } }
function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => read(key, initial));
  const save = (next: T | ((v: T) => T)) => setValue(old => { const v = typeof next === 'function' ? (next as (v: T) => T)(old) : next; localStorage.setItem(key, JSON.stringify(v)); return v });
  return [value, save] as const;
}
function notify(message: string) { window.dispatchEvent(new CustomEvent('portal-notify', { detail: message })) }

/** Print a simple document in a new window (the original's printDocument). */
function printDoc(title: string, sub: string, fields: [string, string][], table?: { columns: string[]; rows: string[][] }, total?: string) {
  const esc = (s: string) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
  const html = `<!doctype html><title>${esc(title)}</title><style>body{font:13px system-ui;margin:40px;color:#171717}h1{font-size:20px;margin:0}p{color:#666;margin:4px 0 20px}dl{display:grid;grid-template-columns:140px 1fr;gap:6px;border-top:2px solid #c8252c;padding-top:14px}dt{color:#777}table{width:100%;border-collapse:collapse;margin-top:22px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #ddd}th{font-size:11px;color:#777}.total{margin-top:18px;font-size:16px;font-weight:700;text-align:right}</style><h1>${esc(title)}</h1><p>${esc(sub)}</p><dl>${fields.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${table ? `<table><thead><tr>${table.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${table.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : ''}${total ? `<div class="total">Total ${esc(total)}</div>` : ''}<script>window.onload=()=>window.print()</script>`;
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="prod-field"><span>{label}</span>{children}</label> }
function DeptSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <Field label="Department"><select value={value} onChange={e => onChange(e.target.value)}><option value="">All departments</option>{DEPTS.map(d => <option key={d}>{d}</option>)}</select></Field>;
}
function KV({ rows }: { rows: [string, ReactNode][] }) { return <dl className="px-kv">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> }
function Aside({ title, badge, sub, onClose, children }: { title: string; badge?: ReactNode; sub: string; onClose: () => void; children: ReactNode }) {
  return <aside className="task-panel px-aside"><header><span><strong>{title} {badge}</strong><small>{sub}</small></span><button onClick={onClose} aria-label="Close"><Icon name="close" /></button></header>{children}</aside>;
}
function Section({ title, right, children }: { title?: string; right?: ReactNode; children: ReactNode }) {
  return <section className="px-section">{(title || right) && <div className="px-section-head"><h3>{title}</h3>{right}</div>}{children}</section>;
}

/** A small modal form, the original's openForm(). */
type FormField = { name: string; label: string; type?: 'text' | 'number' | 'date' | 'select' | 'textarea'; options?: string[]; initial?: string | number; required?: boolean; placeholder?: string };
function FormModal({ title, submitLabel, fields, onClose, onSubmit }: { title: string; submitLabel: string; fields: FormField[]; onClose: () => void; onSubmit: (v: Record<string, string>) => void }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(f => [f.name, String(f.initial ?? (f.type === 'select' ? f.options?.[0] ?? '' : ''))])));
  const missing = fields.some(f => f.required && !v[f.name]?.trim());
  return <div className="overlay" onMouseDown={onClose}><div className="modal" onMouseDown={e => e.stopPropagation()}>
    <div className="modal-head"><div><span>CREATE</span><h2>{title}</h2></div><button onClick={onClose}><Icon name="close" /></button></div>
    <div className="form px-form">{fields.map(f => <label key={f.name} className={f.type === 'textarea' ? 'px-full' : ''}><span>{f.label}{f.required ? ' *' : ''}</span>
      {f.type === 'select' ? <select value={v[f.name]} onChange={e => setV({ ...v, [f.name]: e.target.value })}>{f.options!.map(o => <option key={o}>{o}</option>)}</select>
        : f.type === 'textarea' ? <textarea value={v[f.name]} onChange={e => setV({ ...v, [f.name]: e.target.value })} />
          : <input type={f.type || 'text'} value={v[f.name]} placeholder={f.placeholder} onChange={e => setV({ ...v, [f.name]: e.target.value })} />}</label>)}</div>
    <div className="modal-actions"><Button secondary onClick={onClose}>Cancel</Button><Button disabled={missing} onClick={() => onSubmit(v)}>{submitLabel}</Button></div>
  </div></div>;
}

/** Toast with an Undo button. */
function UndoToast({ text, sub, onUndo, onDone }: { text: string; sub?: string; onUndo: () => void; onDone: () => void }) {
  return <div className="toast px-undo"><span><Icon name="check" size={15} /></span><div><strong>{text}</strong>{sub && <small>{sub}</small>}</div><button onClick={() => { onUndo(); onDone() }}>Undo</button><button onClick={onDone} aria-label="Dismiss"><Icon name="close" size={14} /></button></div>;
}
function useUndo() {
  const [u, setU] = useState<{ text: string; sub?: string; undo: () => void; id: number } | null>(null);
  const show = (text: string, undo: () => void, sub?: string) => { const id = Date.now(); setU({ text, sub, undo, id }); setTimeout(() => setU(x => (x?.id === id ? null : x)), 6000) };
  const node = u && <UndoToast text={u.text} sub={u.sub} onUndo={u.undo} onDone={() => setU(null)} />;
  return { show, node };
}

/* ---------- CMF quotes ---------- */

type CmfType = 'Steel clips' | 'Tap plates' | 'Box pans' | 'Shadow boxes' | 'Break metal';
const CMF_TYPES: CmfType[] = ['Steel clips', 'Tap plates', 'Box pans', 'Shadow boxes', 'Break metal'];
type CmfOption = 'Insulated' | 'Welded corners' | 'Splices' | 'Paint';
interface CmfLine { id: string; type: CmfType; mark: string; description: string; qty: number; unit: 'pcs' | 'lf'; size: string; material: string; options: CmfOption[]; laborEach: number; materialEach: number }
type QuoteStatus = 'Requested' | 'Quoting' | 'Sent to PM' | 'Accepted' | 'In production';
interface CmfQuote { id: string; jobId: string; sequence: string; requestedBy: string; quotedBy: string; requested: string; due: string; status: QuoteStatus; lines: CmfLine[]; orders?: string[]; notes?: string }
const LABOR_RATE = 68;

const ROUTES: Record<CmfType, { dept: string; work: string; ops?: string[] }[]> = {
  'Steel clips': [{ dept: 'Shipping and Receiving', work: 'Receive steel' }, { dept: 'CMF', work: 'Make clips', ops: ['Cut to length', 'Punch or drill holes', 'Galvanize or paint if specified'] }],
  'Tap plates': [{ dept: 'Shipping and Receiving', work: 'Receive plate' }, { dept: 'CMF', work: 'Make tap plates', ops: ['Cut plates', 'Drill and tap', 'Deburr'] }],
  'Box pans': [{ dept: 'Shipping and Receiving', work: 'Receive sheet' }, { dept: 'CMF', work: 'Make pans', ops: ['Shear blanks', 'Notch corners', 'Brake legs', 'Weld corners if specified', 'Splice if specified', 'Insulate if specified', 'Paint if specified'] }, { dept: 'Assembly Team 1', work: 'Install on frames' }],
  'Shadow boxes': [{ dept: 'Shipping and Receiving', work: 'Receive sheet' }, { dept: 'CMF', work: 'Make pans', ops: ['Shear blanks', 'Notch corners', 'Brake legs', 'Weld corners if specified', 'Splice if specified', 'Insulate if specified', 'Paint if specified'] }, { dept: 'Assembly Team 1', work: 'Install on frames' }],
  'Break metal': [{ dept: 'Shipping and Receiving', work: 'Receive coil' }, { dept: 'CMF', work: 'Break profiles', ops: ['Shear blanks', 'Brake to profile', 'Hem, mark and bundle'] }],
};
const OPTION_FOR: Record<string, CmfOption> = { 'Weld corners if specified': 'Welded corners', 'Splice if specified': 'Splices', 'Insulate if specified': 'Insulated', 'Paint if specified': 'Paint', 'Galvanize or paint if specified': 'Paint' };
/** The tasks a quote line turns into: its route, with the "if specified" steps kept only when the option is on. */
const lineTasks = (l: CmfLine) => ROUTES[l.type].map(s => ({ dept: s.dept, work: s.work, ops: (s.ops ?? []).filter(o => !OPTION_FOR[o] || l.options.includes(OPTION_FOR[o])).map(o => o.replace(/ if specified$/, '')) }));
const linePrice = (l: CmfLine) => l.qty * (l.laborEach * LABOR_RATE + l.materialEach);

let ln = 1;
const L = (type: CmfType, mark: string, description: string, qty: number, unit: CmfLine['unit'], size: string, material: string, options: CmfOption[], laborEach: number, materialEach: number): CmfLine => ({ id: `l${ln++}`, type, mark, description, qty, unit, size, material, options, laborEach, materialEach });
// j6 in the original is not in this prototype's job list, so that quote uses j7.
const seedQuotes: CmfQuote[] = liveSeed([
  { id: 'Q-CMF-0155', jobId: 'j7', sequence: '1', requestedBy: 'Tasha Greene', quotedBy: 'Caleb', requested: '2026-11-23', due: '2026-11-30', status: 'Requested', lines: [L('Shadow boxes', 'SB', 'Shadow boxes at spandrel, typical', 36, 'pcs', '48 x 30 x 4 in', '18 ga galvanized', ['Insulated', 'Welded corners'], 0.9, 42)], notes: 'Waiting on spandrel glass dims from the architect before pricing.' },
  { id: 'Q-CMF-0153', jobId: 'j1', sequence: '5', requestedBy: 'Tasha Greene', quotedBy: 'Caleb', requested: '2026-11-20', due: '2026-11-26', status: 'Quoting', lines: [L('Steel clips', 'SC', 'Sunshade outrigger clips', 96, 'pcs', 'L 4 x 4 x 3/8 x 6 in', 'A36 steel', ['Paint'], 0.12, 9.5), L('Break metal', 'CT', 'Coping trim, 3 bends', 260, 'lf', '14 in girth', '.040 aluminum, Class I Clear', [], 0.04, 3.2)] },
  { id: 'Q-CMF-0152', jobId: 'j5', sequence: '3', requestedBy: 'Cameron', quotedBy: 'Caleb', requested: '2026-11-17', due: '2026-11-21', status: 'Sent to PM', lines: [L('Box pans', 'BP', 'Back pans at spandrel', 48, 'pcs', '60 x 24 x 2 in', '20 ga galvanized', ['Insulated', 'Splices'], 0.3, 31), L('Break metal', 'HF', 'Head flashing', 220, 'lf', '9 in girth', '.040 aluminum, Champagne', ['Paint'], 0.03, 2.6)] },
  { id: 'Q-CMF-0149', jobId: 'j3', sequence: '6', requestedBy: 'Cameron', quotedBy: 'Caleb', requested: '2026-11-10', due: '2026-11-14', status: 'In production', orders: ['CMF-0121'], lines: [L('Tap plates', 'TP', 'Tap plates for anchor clips', 40, 'pcs', '4 x 6 x 1/2 in', 'A36 steel', [], 0.12, 7.8)] },
  { id: 'Q-CMF-0147', jobId: 'j4', sequence: '2', requestedBy: 'Tasha Greene', quotedBy: 'Caleb', requested: '2026-11-06', due: '2026-11-11', status: 'In production', orders: ['CMF-0118'], lines: [L('Steel clips', 'C', 'Anchor clips, typical', 180, 'pcs', 'L 3 x 3 x 1/4 x 4 in', 'A36 steel', ['Paint'], 0.05, 4.1)] },
  { id: 'Q-CMF-0144', jobId: 'j2', sequence: '4', requestedBy: 'Tasha Greene', quotedBy: 'Caleb', requested: '2026-10-30', due: '2026-11-05', status: 'In production', orders: ['CMF-0115', 'CMF-0120'], lines: [L('Shadow boxes', 'SB', 'Shadow boxes at level 2 spandrel', 22, 'pcs', '54 x 36 x 4 in', '18 ga galvanized', ['Insulated', 'Welded corners', 'Paint'], 0.8, 48), L('Break metal', 'SF', 'Sill flashing and head trims', 340, 'lf', '11 in girth', '.040 aluminum, Sunstorm Pewter', [], 0.03, 2.9)] },
  { id: 'Q-CMF-0141', jobId: 'j1', sequence: '3', requestedBy: 'Tasha Greene', quotedBy: 'Caleb', requested: '2026-10-27', due: '2026-10-31', status: 'In production', orders: ['CMF-0112'], lines: [L('Box pans', 'BP', 'Back pans, typical spandrel', 64, 'pcs', '60 x 30 x 2 in', '20 ga galvanized', ['Insulated', 'Welded corners'], 0.25, 33)] },
]);
const NEXT: Partial<Record<QuoteStatus, [QuoteStatus, string]>> = { Requested: ['Quoting', 'Start quote'], Quoting: ['Sent to PM', 'Send to PM'], 'Sent to PM': ['Accepted', 'Mark accepted'], Accepted: ['In production', 'Create CMF orders'] };

export function CmfQuotesView({ onOpenGroups }: { onOpenGroups: () => void }) {
  const [quotes, setQuotes] = useStored<CmfQuote[]>('cmf.quotes.v1', seedQuotes);
  const [tab, setTab] = useState<'open' | QuoteStatus | 'all'>('open');
  const [sel, setSel] = useState<string | null>('Q-CMF-0152');
  const [q, setQ] = useState('');
  const [form, setForm] = useState(false);
  const undo = useUndo();
  const rows = quotes.filter(x => (tab === 'all' ? true : tab === 'open' ? x.status !== 'In production' : x.status === tab) && (!q || `${x.id} ${jobOf(x.jobId).number} ${jobOf(x.jobId).name} ${x.lines.map(l => l.type).join(' ')}`.toLowerCase().includes(q.toLowerCase())));
  const s = quotes.find(x => x.id === sel);
  const total = (x: CmfQuote) => x.lines.reduce((a, l) => a + linePrice(l), 0);
  const advance = (x: CmfQuote) => {
    const nx = NEXT[x.status]; if (!nx) return;
    const orders = nx[0] === 'In production' ? x.lines.map((_, i) => `CMF-0${130 + quotes.indexOf(x) * 3 + i}`) : x.orders;
    const prev = quotes;
    setQuotes(all => all.map(y => (y.id === x.id ? { ...y, status: nx[0], orders } : y)));
    undo.show(`${x.id}: ${nx[0]}`, () => setQuotes(prev), nx[0] === 'In production' ? `${x.lines.length} CMF ${x.lines.length === 1 ? 'order' : 'orders'} created, tasks sent to S&R and CMF.` : nx[0] === 'Sent to PM' ? `Emailed to ${x.requestedBy} for approval.` : undefined);
  };
  const create = (v: Record<string, string>) => {
    const job = jobs.find(j => v.job.startsWith(j.number))!;
    const id = `Q-CMF-0${160 + quotes.length}`;
    setQuotes(all => [{ id, jobId: job.id, sequence: v.sequence, requestedBy: v.requestedBy, quotedBy: 'Caleb', requested: TODAY, due: v.due, status: 'Requested', lines: [{ id: `${id}-1`, type: v.type as CmfType, mark: v.mark, description: `${v.type}, ${v.mark}`, qty: Number(v.qty) || 1, unit: v.type === 'Break metal' ? 'lf' : 'pcs', size: v.size, material: v.material, options: [], laborEach: Number(v.laborEach) || 0, materialEach: Number(v.materialEach) || 0 }] }, ...all]);
    setSel(id); setForm(false); notify(`${id} created`);
  };
  const tabs: [typeof tab, string, number?][] = [['open', 'Open', quotes.filter(x => x.status !== 'In production').length], ['Requested', 'Requested', quotes.filter(x => x.status === 'Requested').length], ['Quoting', 'Quoting', quotes.filter(x => x.status === 'Quoting').length], ['Sent to PM', 'Sent to PM', quotes.filter(x => x.status === 'Sent to PM').length], ['In production', 'In production', quotes.filter(x => x.status === 'In production').length], ['all', 'All']];

  return <div className="page production-page">
    <PageHead title="CMF quotes" subtitle="Each line becomes a CMF task with the steps its options need." actions={<Button icon="plus" onClick={() => setForm(true)}>New quote</Button>} />
    <div className="mo-filters"><div className="dept-tabs px-inline-tabs">{tabs.map(([k, l, n]) => <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}{n !== undefined && <b>{n}</b>}</button>)}</div><span className="spacer" /><Field label="Search"><input value={q} onChange={e => setQ(e.target.value)} placeholder="Quote, job, type" /></Field></div>
    <div className="workorder-layout">
      <section className="table-panel"><div className="table-wrap"><table><thead><tr><th>Quote</th><th>Job</th><th>What</th><th>Requested by</th><th>Due</th><th className="px-right">Total</th><th>Status</th></tr></thead><tbody>
        {rows.map(x => <tr key={x.id} className={sel === x.id ? 'selected-row' : ''} onClick={() => setSel(x.id)}><td><strong>{x.id}</strong></td><td><strong><JobPeek number={jobOf(x.jobId).number} /></strong> seq {x.sequence}<small className="cell-sub">{jobOf(x.jobId).name}</small></td><td>{x.lines.map(l => <div key={l.id}>{l.type} <small className="px-muted">{l.qty} {l.unit}</small></div>)}</td><td>{x.requestedBy}</td><td className={x.due < TODAY && x.status !== 'In production' && x.status !== 'Accepted' ? 'px-late' : ''}>{fmtDate(x.due)}</td><td className="px-right"><strong>{money(total(x))}</strong></td><td><Status>{x.status}</Status></td></tr>)}
        {rows.length === 0 && <tr><td colSpan={7} className="px-empty">No quotes here.</td></tr>}
      </tbody></table></div></section>
      {s && <Aside title={s.id} badge={<Status>{s.status}</Status>} sub={`${jobOf(s.jobId).number} ${jobOf(s.jobId).name}, sequence ${s.sequence}`} onClose={() => setSel(null)}>
        <Section><KV rows={[['Requested by', `${s.requestedBy}, ${fmtDate(s.requested)}`], ['Quoted by', s.quotedBy], ['Due', fmtDate(s.due)], ...(s.orders?.length ? [['CMF orders', s.orders.join(', ')] as [string, string]] : [])]} />{s.notes && <p className="px-note">{s.notes}</p>}</Section>
        {s.lines.map(l => <Section key={l.id} title={`${l.mark}, ${l.type}`} right={<strong>{money(linePrice(l))}</strong>}>
          <p className="px-text">{l.description}</p><p className="px-small">{l.qty} {l.unit}, {l.size}, {l.material}</p>
          <div className="px-chips">{l.options.length === 0 ? <span className="px-small">No options</span> : l.options.map(o => <span key={o}>{o}</span>)}</div>
          <div className="px-route"><div className="px-small">Tasks this line creates</div><ol>{lineTasks(l).map((t, i) => <li key={i}><span className="px-num">{i + 1}</span><span><strong>{t.dept}</strong>: {t.work}{t.ops.length > 0 && <small>{t.ops.join(', ')}</small>}</span></li>)}</ol></div>
          <p className="px-small">{(l.laborEach * l.qty).toFixed(1)} labor h at {money(LABOR_RATE)}/h, material {money(l.materialEach * l.qty)}</p>
        </Section>)}
        <Section><div className="px-total"><span>Quote total</span><strong>{money(total(s))}</strong></div>
          <div className="px-actions">{NEXT[s.status] && <Button onClick={() => advance(s)}>{NEXT[s.status]![1]}</Button>}<Button secondary icon="file" onClick={() => printDoc(`CMF quote ${s.id}`, `${jobOf(s.jobId).number} ${jobOf(s.jobId).name}, sequence ${s.sequence}`, [['Requested by', s.requestedBy], ['Quoted by', s.quotedBy], ['Due', fmtDate(s.due)], ['Status', s.status]], { columns: ['Mark', 'Type', 'Qty', 'Size', 'Material', 'Price'], rows: s.lines.map(l => [l.mark, l.type, `${l.qty} ${l.unit}`, l.size, l.material, money(linePrice(l))]) }, money(total(s)))}>Quote PDF</Button>{s.status === 'In production' && <button className="px-link" onClick={onOpenGroups}>See in production <Icon name="arrow" size={13} /></button>}</div>
        </Section>
      </Aside>}
    </div>
    {form && <FormModal title="New CMF quote" submitLabel="Create quote" onClose={() => setForm(false)} onSubmit={create} fields={[
      { name: 'job', label: 'Job', type: 'select', options: jobs.map(j => `${j.number} ${j.name}`) },
      { name: 'sequence', label: 'Sequence', required: true },
      { name: 'requestedBy', label: 'Requested by', initial: 'Tasha Greene' },
      { name: 'due', label: 'Due', type: 'date', initial: workday(TODAY, 6) },
      { name: 'type', label: 'Type', type: 'select', options: [...CMF_TYPES] },
      { name: 'mark', label: 'Mark', required: true, placeholder: 'BP-1 to BP-40' },
      { name: 'qty', label: 'Quantity', type: 'number', required: true },
      { name: 'size', label: 'Size', placeholder: '48 x 96' },
      { name: 'material', label: 'Material', placeholder: '0.040 aluminum' },
      { name: 'laborEach', label: 'Labor hours each', type: 'number', initial: 0.25 },
      { name: 'materialEach', label: 'Material $ each', type: 'number', initial: 12 },
    ]} />}
    {undo.node}
  </div>;
}

/* ---------- Planning (department load by day) ---------- */

const PLAN_DAYS = Array.from({ length: 10 }, (_, i) => workday(TODAY, i - 1));
const CLOSED: Record<string, string> = Object.fromEntries(COMPANY_HOLIDAYS.map(([d, name]) => [`${d.slice(6)}-${d.slice(0, 2)}-${d.slice(3, 5)}`, name]));
/** People per department, for capacity. */
const HEADCOUNT: Record<string, number> = { 'Shipping and Receiving': 2, 'Rhino 1350': 2, 'Door Hardware Installation': 3, Specialty: 2, 'Assembly Team 1': 4, 'Assembly Team 2': 4, 'ACM Panel': 3, 'Pre Glazed Systems': 3, CMF: 4 };
const headcount = (d: string) => HEADCOUNT[d] ?? 2;

export function PlanningView({ data, onOpenTask }: { data: Data; onOpenTask: (id: string) => void }) {
  const [dept, setDept] = useState('');
  const [drag, setDrag] = useState<Task | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const undo = useUndo();
  const open = data.tasks.filter(t => OPEN.includes(t.state));
  // Work lands on its due day; past-due work shows on today.
  const dayOf = (t: Task) => (t.due < TODAY ? TODAY : t.due);
  const rows = DEPTS.filter(d => !dept || d === dept);
  const label = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const move = (t: Task, day: string) => { if (dayOf(t) === day) return; data.saveTask({ ...t, due: day }); undo.show(`${t.id} moved to ${label(day)}`, () => data.saveTask(t), `${t.operation}, ${jobOf(t.jobId).number} seq ${t.sequence}`) };
  const dot = (t: Task) => (t.state === 'Blocked' ? 'red' : t.state === 'Running' ? 'green' : t.state === 'Awaiting QC' ? 'violet' : 'gray');

  return <div className="page production-page">
    <PageHead title="Planning" subtitle="Drag work to another day. Capacity is people in the department × 8.5 h." />
    <div className="mo-filters"><DeptSelect value={dept} onChange={setDept} /></div>
    <section className="table-panel"><div className="table-wrap"><table className="px-plan"><thead><tr><th className="px-plan-dept">Department</th>{PLAN_DAYS.map(d => <th key={d} className={`${d === TODAY ? 'px-today' : ''} ${CLOSED[d] ? 'px-closed-col' : ''}`}>{new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric' })}</th>)}</tr></thead><tbody>
      {rows.map(d => {
        const cap = headcount(d) * 8.5;
        return <tr key={d}><td className="px-plan-dept"><strong>{d}</strong><small>{headcount(d)} people, {cap.toFixed(0)} h a day</small></td>
          {PLAN_DAYS.map(day => {
            if (CLOSED[day]) return <td key={day} className="px-closed">{CLOSED[day]}</td>;
            const cell = `${d}|${day}`;
            const due = open.filter(t => t.dept === d && dayOf(t) === day);
            const h = due.reduce((a, t) => a + t.plannedHours, 0);
            const canDrop = !!drag && drag.dept === d;
            const shown = expanded.has(cell) ? due : due.slice(0, 4);
            return <td key={day} className={`px-cell ${day === TODAY ? 'px-today-cell' : ''} ${canDrop ? 'px-can-drop' : ''} ${over === cell ? 'px-over' : ''}`}
              onDragOver={e => { if (!canDrop) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(cell) }}
              onDragLeave={() => setOver(o => (o === cell ? null : o))}
              onDrop={e => { e.preventDefault(); if (drag && canDrop) move(drag, day); setDrag(null); setOver(null) }}>
              {due.length > 0 && <div className={h > cap ? 'px-load px-over-cap' : 'px-load'}>{h.toFixed(0)} of {cap.toFixed(0)} h</div>}
              {shown.map(t => <button key={t.id} draggable title="Drag to another day, or click to open" className={`px-chip ${drag?.id === t.id ? 'px-dragging' : ''}`}
                onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); setDrag(t) }}
                onDragEnd={() => { setDrag(null); setOver(null) }} onClick={() => onOpenTask(t.id)}>
                <span className="px-chip-top"><span className={`px-dot ${dot(t)}`} /><strong>{jobOf(t.jobId).number}</strong><span className="px-muted">{t.plannedHours.toFixed(0)}h</span></span>
                <small>{t.operation}</small></button>)}
              {due.length > 4 && <button className="px-more" onClick={() => setExpanded(s => { const n = new Set(s); if (n.has(cell)) n.delete(cell); else n.add(cell); return n })}>{expanded.has(cell) ? 'Show less' : `${due.length - 4} more`}</button>}
            </td>;
          })}</tr>;
      })}
    </tbody></table></div></section>
    {undo.node}
  </div>;
}

/* ---------- Product groups (Cam's boards) ---------- */

type BoardDept = 'S&R' | 'Cutting' | 'Assembly' | 'Specialty' | 'Doors' | 'ACM' | 'Pre-glaze' | 'CMF';
const BOARD_DEPT: Record<BoardDept, { name: string; centers: string[] }> = {
  'S&R': { name: 'Shipping & Receiving', centers: ['Shipping and Receiving'] }, Cutting: { name: 'Cutting & Programming', centers: ['Rhino 1350'] },
  Assembly: { name: 'Assembly', centers: ['Assembly Team 1', 'Assembly Team 2'] }, Specialty: { name: 'Specialty', centers: ['Specialty'] },
  Doors: { name: 'Doors', centers: ['Door Hardware Installation'] }, ACM: { name: 'ACM', centers: ['ACM Panel'] },
  'Pre-glaze': { name: 'Pre-glazed', centers: ['Pre Glazed Systems'] }, CMF: { name: 'CMF', centers: ['CMF'] },
};
interface RouteStep { n: number; dept: BoardDept; work: string; ops?: string[]; unconfirmed?: string }
interface Route { key: string; name: string; steps: RouteStep[] }
type GroupKey = 'sf' | 'cw' | 'doors' | 'acm' | 'preglaze' | 'cmf';
interface ProductGroup { key: GroupKey; name: string; includes: string; routes: Route[]; note?: string }
const PULL: RouteStep = { n: 1, dept: 'S&R', work: 'Pull the take off' };
const LOAD: RouteStep = { n: 4, dept: 'Assembly', work: 'Load to deliver' };
const PRODUCT_GROUPS: ProductGroup[] = [
  { key: 'sf', name: 'Storefront & window wall', includes: 'Storefront and window wall frames', routes: [{ key: 'sf', name: 'Frames', steps: [PULL, { n: 2, dept: 'Cutting', work: 'Cut, drill holes' }, { n: 3, dept: 'Assembly', work: 'Assemble' }, LOAD] }] },
  { key: 'cw', name: 'Curtain wall', includes: 'Back members, face members (pressure bar and face cap) and sunshades', routes: [
    { key: 'cw-back', name: 'Back members', steps: [PULL, { n: 2, dept: 'Cutting', work: 'Cut' }, { n: 2, dept: 'Cutting', work: 'End mill' }, { n: 3, dept: 'Assembly', work: 'Assemble' }, LOAD] },
    { key: 'cw-face', name: 'Face members', steps: [PULL, { n: 2, dept: 'Cutting', work: 'Cut PP and FC' }, { n: 3, dept: 'Specialty', work: 'Prep (vinyl and bundle)' }, LOAD] },
    { key: 'cw-sun', name: 'Sunshades', steps: [PULL, { n: 2, dept: 'Specialty', work: 'Cut sunshades' }] },
  ] },
  { key: 'doors', name: 'Doors & door frames', includes: 'Doors, door frames and hardware', routes: [{ key: 'doors', name: 'Doors and frames', steps: [{ n: 1, dept: 'S&R', work: 'Receive doors, frames and hardware' }, { n: 2, dept: 'Doors', work: 'Door prep', ops: ['Unwrap and measure', 'Fit DDDT', 'Notch on machine', 'Install hardware', 'Wrap doors'] }, { n: 2, dept: 'Assembly', work: 'Assemble frames' }] }] },
  { key: 'acm', name: 'ACM panels', includes: 'ACM panels and their framing', routes: [{ key: 'acm', name: 'Panels', steps: [{ n: 1, dept: 'S&R', work: 'Receive sheets and extrusions' }, { n: 2, dept: 'ACM', work: 'Program, prep documents, cut panels', ops: ['Program panels', 'Prep documents', 'Cut panels'] }, { n: 2, dept: 'Cutting', work: 'Cut framing' }, { n: 3, dept: 'ACM', work: 'Fab panels, crate, deliver', ops: ['Fab panels', 'Crate', 'Stage for delivery'] }] }] },
  { key: 'preglaze', name: 'Pre-glazed units & cassette', includes: 'Pre-glazed units and cassette units', note: 'The production board numbers this 1, 2, 3, then Pre-glazed installs the glass. The product-group board lists Specialty instead of Assembly for step 3.', routes: [{ key: 'preglaze', name: 'Units', steps: [PULL, { n: 2, dept: 'Cutting', work: 'Cut' }, { n: 3, dept: 'Assembly', work: 'Assemble' }, { n: 4, dept: 'Pre-glaze', work: 'Install glass' }] }] },
  { key: 'cmf', name: 'CMF', includes: 'Steel clips, tap plates, box pans and shadow boxes, break metal flashing, trims and other profiles', note: 'The board says CMF needs a quote structure and tasks. Each quote line becomes a task with the steps its options need.', routes: [
    { key: 'cmf-clips', name: 'Steel clips', steps: [{ n: 1, dept: 'S&R', work: 'Receive steel' }, { n: 2, dept: 'CMF', work: 'Make clips', ops: ['Cut to length', 'Punch or drill holes', 'Galvanize or paint if specified'] }] },
    { key: 'cmf-tap', name: 'Tap plates', steps: [{ n: 1, dept: 'S&R', work: 'Receive plate' }, { n: 2, dept: 'CMF', work: 'Make tap plates', ops: ['Cut plates', 'Drill and tap', 'Deburr'] }] },
    { key: 'cmf-box', name: 'Box pans & shadow boxes', steps: [{ n: 1, dept: 'S&R', work: 'Receive sheet' }, { n: 2, dept: 'CMF', work: 'Make pans', ops: ['Shear blanks', 'Notch corners', 'Brake legs', 'Weld corners if specified', 'Splice if specified', 'Insulate if specified', 'Paint if specified'] }, { n: 3, dept: 'Assembly', work: 'Install on frames', unconfirmed: 'The product-group board says "Ass?". Confirm with Cam.' }] },
    { key: 'cmf-break', name: 'Break metal flashing & trims', steps: [{ n: 1, dept: 'S&R', work: 'Receive coil' }, { n: 2, dept: 'CMF', work: 'Break profiles', ops: ['Shear blanks', 'Brake to profile', 'Hem, mark and bundle'] }] },
  ] },
];
const STATE_TONE: Record<string, string> = { Planned: 'gray', Ready: 'blue', Running: 'green', Paused: 'amber', Blocked: 'red', 'Awaiting QC': 'violet', Complete: 'gray', Canceled: 'gray' };
/** Which board group and route a task belongs to (this prototype names groups by MO kind or order prefix). */
function groupOf(t: Task): GroupKey { const g = t.group ?? ''; return g === 'storefront' ? 'sf' : g === 'curtainwall' || g === 'pbfc' || g === 'sun' ? 'cw' : g === 'dr' ? 'doors' : g === 'acm' ? 'acm' : g === 'pg' ? 'preglaze' : 'cmf' }
function routeOf(t: Task): string {
  const g = t.group ?? '';
  if (g === 'curtainwall') return 'cw-back'; if (g === 'pbfc') return 'cw-face'; if (g === 'sun') return 'cw-sun'; if (g === 'storefront') return 'sf';
  if (g === 'cmf') { const i = t.item.toLowerCase(); return i.includes('clip') ? 'cmf-clips' : i.includes('tap') ? 'cmf-tap' : i.includes('flashing') || i.includes('trim') ? 'cmf-break' : 'cmf-box' }
  return g === 'dr' ? 'doors' : g === 'pg' ? 'preglaze' : g;
}
/** The board's step number (same number = done at the same time). */
function boardStep(t: Task): number {
  if (['curtainwall', 'storefront', 'pbfc'].includes(t.group ?? '')) { if (t.dept === 'Shipping and Receiving') return 1; if (t.dept === 'Rhino 1350') return 2; if (t.operation.toLowerCase().includes('load')) return 4; return 3 }
  return t.step;
}
const deptOfTask = (t: Task) => (Object.keys(BOARD_DEPT) as BoardDept[]).find(d => BOARD_DEPT[d].centers.includes(t.dept));
const OPEN_STATES = ['Planned', 'Ready', 'Running', 'Paused', 'Blocked', 'Awaiting QC'];

export function ProductGroupsView({ data, onOpenTask, onOpenMO, onOpenTodo }: { data: Data; onOpenTask: (id: string) => void; onOpenMO: (id: string) => void; onOpenTodo: () => void }) {
  const [key, setKey] = useState<GroupKey>('cw');
  const g = PRODUCT_GROUPS.find(x => x.key === key)!;
  const mine = data.tasks.filter(t => groupOf(t) === g.key);
  const maxN = Math.max(...g.routes.flatMap(r => r.steps.map(s => s.n)));
  const steps = Array.from({ length: maxN }, (_, i) => i + 1);
  const orders = [...new Set(mine.map(t => t.order))];
  const openCount = (k: GroupKey) => new Set(data.tasks.filter(t => groupOf(t) === k && OPEN_STATES.includes(t.state)).map(t => t.order)).size;
  const multi = g.routes.length > 1;
  return <div className="page production-page">
    <PageHead title="Product groups" subtitle="Numbers are the order work happens in. Same number means at the same time." />
    <div className="pg-layout">
      <aside className="pg-groups"><small>Product groups</small>{PRODUCT_GROUPS.map(x => <button key={x.key} className={key === x.key ? 'active' : ''} onClick={() => setKey(x.key)}><span>{x.name}</span><b>{openCount(x.key) || ''}</b></button>)}</aside>
      <div className="pg-main">
        <div className="pg-head"><div><h2>{g.name}</h2><p>{g.includes}</p></div><span>{openCount(g.key)} open {openCount(g.key) === 1 ? 'order' : 'orders'}</span></div>
        {g.note && <p className="pg-note">{g.note}</p>}
        <section className="table-panel pg-board"><div className="pg-grid" style={{ gridTemplateColumns: `${multi ? '170px ' : ''}repeat(${maxN}, minmax(170px, 1fr))` }}>
          {multi && <div className="pg-th">Product</div>}
          {steps.map(n => <div key={n} className="pg-th"><span className="px-num">{n}</span>Step {n}</div>)}
          {g.routes.map(r => <Fragment key={r.key}>
            {multi && <div className="pg-route">{r.name}</div>}
            {steps.map(n => <div key={n} className="pg-cell">{r.steps.filter(s => s.n === n).map(s => { const open = mine.filter(t => routeOf(t) === r.key && deptOfTask(t) === s.dept && boardStep(t) === s.n && OPEN_STATES.includes(t.state)).length; return <button key={s.dept + s.work} className={`pg-step ${s.unconfirmed ? 'unconfirmed' : ''}`} onClick={onOpenTodo}>
              <span className="pg-step-top"><strong>{BOARD_DEPT[s.dept].name}{s.unconfirmed && <em> ?</em>}</strong>{open > 0 && <small>{open} open</small>}</span>
              <span className="pg-work">{s.work}</span>
              {s.ops && <ul>{s.ops.map(o => <li key={o}>{o}</li>)}</ul>}
              {s.unconfirmed && <span className="pg-unconfirmed">{s.unconfirmed}</span>}
            </button> })}</div>)}
          </Fragment>)}
        </div></section>
        <section className="table-panel"><div className="table-title pe-card-title"><h2>Orders</h2><span>Click a status to open the work order</span></div><div className="table-wrap"><table><thead><tr><th>Order</th><th>Job</th><th>Item</th>{steps.map(n => <th key={n}>Step {n}</th>)}</tr></thead><tbody>
          {orders.map(o => { const ts = mine.filter(t => t.order === o), t0 = ts[0], route = g.routes.find(r => r.key === routeOf(t0)); return <tr key={o}>
            <td>{t0.moId ? <button className="px-link" onClick={() => onOpenMO(t0.moId!)}><strong>{o}</strong></button> : <strong>{o}</strong>}</td>
            <td>{jobOf(t0.jobId).number} seq {t0.sequence}</td>
            <td className="px-muted">{t0.item}{multi && route && <small className="cell-sub">{route.name}</small>}</td>
            {steps.map(n => { const st = ts.filter(t => boardStep(t) === n); return <td key={n}>{st.length === 0 ? <span className="px-muted">-</span> : <div className="pg-statuses">{st.map(t => <button key={t.id} className="pg-status" onClick={() => onOpenTask(t.id)}><span className={`status pe-${STATE_TONE[t.state] ?? 'gray'}`}><span className="status-dot" />{t.state}</span><small>{t.operation.toLowerCase().includes('end mill') ? 'End mill ' : st.length > 1 ? `${(deptOfTask(t) ? BOARD_DEPT[deptOfTask(t)!].name : t.dept).split(' ')[0]} ` : ''}{t.done}/{t.required}</small></button>)}</div>}</td> })}
          </tr> })}
          {orders.length === 0 && <tr><td colSpan={3 + maxN} className="px-empty">No orders in this group yet.</td></tr>}
        </tbody></table></div></section>
      </div>
    </div>
  </div>;
}

/* ---------- Work centers ---------- */

interface WorkCenter { id: string; name: string; dept: string; kind: 'Machine' | 'Station' | 'Team'; status: 'Running' | 'Idle' | 'Down'; people: number; hoursPerDay: number; note?: string; maintenance?: string }
const workCenters: WorkCenter[] = [
  { id: 'wc1', name: 'Shipping & receiving dock', dept: 'Shipping and Receiving', kind: 'Station', status: 'Running', people: 2, hoursPerDay: 8.5 },
  { id: 'wc2', name: 'Rhino 1350 saw', dept: 'Rhino 1350', kind: 'Machine', status: 'Running', people: 2, hoursPerDay: 8.5, maintenance: 'Blade change due Dec 1' },
  { id: 'wc3', name: 'End mill / router', dept: 'Rhino 1350', kind: 'Machine', status: 'Down', people: 1, hoursPerDay: 8.5, note: 'End mill bit broke, replacement ordered', maintenance: 'Bit on order' },
  { id: 'wc4', name: 'Drill station', dept: 'Rhino 1350', kind: 'Station', status: 'Idle', people: 1, hoursPerDay: 8.5 },
  { id: 'wc5', name: 'Assembly Team 1', dept: 'Assembly Team 1', kind: 'Team', status: 'Running', people: 4, hoursPerDay: 8.5 },
  { id: 'wc6', name: 'Assembly Team 2', dept: 'Assembly Team 2', kind: 'Team', status: 'Running', people: 4, hoursPerDay: 8.5 },
  { id: 'wc7', name: 'Loading bay', dept: 'Assembly Team 1', kind: 'Station', status: 'Idle', people: 3, hoursPerDay: 8.5 },
  { id: 'wc8', name: 'Specialty bench (vinyl and bundling)', dept: 'Specialty', kind: 'Station', status: 'Running', people: 2, hoursPerDay: 8.5 },
  { id: 'wc9', name: 'Sunshade saw', dept: 'Specialty', kind: 'Machine', status: 'Running', people: 2, hoursPerDay: 8.5 },
  { id: 'wc10', name: 'Door notcher', dept: 'Door Hardware Installation', kind: 'Machine', status: 'Running', people: 2, hoursPerDay: 8.5, maintenance: 'Lube and inspect Dec 5' },
  { id: 'wc11', name: 'Door hardware station', dept: 'Door Hardware Installation', kind: 'Station', status: 'Idle', people: 1, hoursPerDay: 8.5 },
  { id: 'wc12', name: 'ACM CNC router', dept: 'ACM Panel', kind: 'Machine', status: 'Idle', people: 1, hoursPerDay: 8.5, note: 'Waiting on revised panel layout' },
  { id: 'wc13', name: 'ACM fold and fab tables', dept: 'ACM Panel', kind: 'Station', status: 'Running', people: 2, hoursPerDay: 8.5 },
  { id: 'wc14', name: 'Pre-glaze line', dept: 'Pre Glazed Systems', kind: 'Station', status: 'Idle', people: 3, hoursPerDay: 8.5 },
  { id: 'wc15', name: 'CMF shear', dept: 'CMF', kind: 'Machine', status: 'Running', people: 1, hoursPerDay: 8.5 },
  { id: 'wc16', name: 'CMF press brake', dept: 'CMF', kind: 'Machine', status: 'Running', people: 2, hoursPerDay: 8.5, maintenance: 'Back gauge calibration Dec 8' },
  { id: 'wc17', name: 'CMF welder', dept: 'CMF', kind: 'Machine', status: 'Idle', people: 1, hoursPerDay: 8.5 },
];
type Issue = { id: string; wc: string; text: string; severity: string; at: string };
type MachineDoc = { name: string; url: string };

export function WorkCentersView({ data, onOpenTask }: { data: Data; onOpenTask: (id: string) => void }) {
  const [issues, setIssues] = useStored<Issue[]>('maintenance.issues.v1', []);
  const [docs, setDocs] = useStored<Record<string, MachineDoc[]>>('machine.docs.v1', {});
  const [dept, setDept] = useState('');
  const [sel, setSel] = useState<string | null>('wc3');
  const [reporting, setReporting] = useState<WorkCenter | null>(null);
  const rows = workCenters.filter(w => !dept || w.dept === dept);
  const w = workCenters.find(x => x.id === sel);
  const running = (d: string) => data.tasks.filter(t => t.dept === d && t.state === 'Running');
  const statusPill = (s: WorkCenter['status']) => <span className={`status ${s === 'Running' ? 'success' : s === 'Down' ? 'danger' : 'neutral'}`}><span className="status-dot" />{s}</span>;
  const report = (v: Record<string, string>) => {
    if (!reporting) return;
    setIssues(all => [{ id: `iss${Date.now()}`, wc: reporting.id, text: v.text, severity: v.severity, at: new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) }, ...all]);
    notify(`Issue reported. ${reporting.name} is flagged for Cameron to review.`);
    setReporting(null);
  };
  const attachDoc = (wc: WorkCenter) => {
    const input = document.createElement('input'); input.type = 'file'; input.accept = '.pdf,image/*';
    input.onchange = () => { const f = input.files?.[0]; if (!f) return; const reader = new FileReader(); reader.onload = () => { setDocs(all => ({ ...all, [wc.id]: [...(all[wc.id] ?? []), { name: f.name, url: String(reader.result) }] })); notify(`${f.name} attached to ${wc.name}`) }; reader.readAsDataURL(f) };
    input.click();
  };
  const openDoc = (d: MachineDoc) => { const win = window.open(); if (win) win.document.write(`<title>${d.name}</title><iframe src="${d.url}" style="border:0;position:fixed;inset:0;width:100%;height:100%"></iframe>`) };

  return <div className="page production-page">
    <PageHead title="Work centers" subtitle={`${workCenters.filter(x => x.status === 'Down').length} down, ${workCenters.filter(x => x.status === 'Running').length} running`} />
    <div className="mo-filters"><DeptSelect value={dept} onChange={setDept} /></div>
    <div className="workorder-layout">
      <section className="table-panel"><div className="table-wrap"><table><thead><tr><th>Work center</th><th>Department</th><th>Type</th><th className="px-right">People</th><th>Status</th><th>Maintenance</th></tr></thead><tbody>
        {rows.map(x => <tr key={x.id} className={sel === x.id ? 'selected-row' : ''} onClick={() => setSel(x.id)}><td><strong>{x.name}</strong></td><td>{x.dept}</td><td>{x.kind}</td><td className="px-right">{x.people}</td><td>{statusPill(x.status)}</td><td>{x.maintenance ?? ''}</td></tr>)}
      </tbody></table></div></section>
      {w && <Aside title={w.name} badge={statusPill(w.status)} sub={`${w.dept}, ${w.kind.toLowerCase()}`} onClose={() => setSel(null)}>
        <Section><KV rows={[['People', w.people], ['Hours a day', w.hoursPerDay], ['Capacity', `${(w.people * w.hoursPerDay).toFixed(1)} labor h a day`], ['Maintenance', w.maintenance ?? 'Nothing scheduled']]} />{w.note && <p className="px-note px-note-red">{w.note}</p>}</Section>
        <Section title={`Running in ${w.dept}`}>{running(w.dept).length === 0 ? <p className="px-small">Nothing running.</p> : <ul className="px-list">{running(w.dept).map(t => <li key={t.id}><button className="px-link" onClick={() => onOpenTask(t.id)}><strong>{t.id}</strong> {t.operation}, {jobOf(t.jobId).number} seq {t.sequence}</button></li>)}</ul>}</Section>
        <Section title="Machine docs">{(docs[w.id] ?? []).length === 0 ? <p className="px-small">No manuals or nameplate photos yet.</p> : <ul className="px-list">{docs[w.id].map((d, i) => <li key={i}><button className="px-link" onClick={() => openDoc(d)}><Icon name="file" size={14} /> {d.name}</button></li>)}</ul>}
          <div className="px-actions"><Button secondary icon="file" onClick={() => attachDoc(w)}>Attach doc</Button><Button secondary onClick={() => setReporting(w)}>Report an issue</Button></div>
          {issues.filter(x => x.wc === w.id).length > 0 && <ul className="px-issues">{issues.filter(x => x.wc === w.id).map(x => <li key={x.id}><div className={x.severity === 'Down' ? 'px-late' : 'px-small'}>{x.severity}, {x.at}</div>{x.text}<button className="px-link" onClick={() => setIssues(all => all.filter(y => y.id !== x.id))}>Mark fixed</button></li>)}</ul>}
        </Section>
      </Aside>}
    </div>
    {reporting && <FormModal title={`Report an issue: ${reporting.name}`} submitLabel="Report" onClose={() => setReporting(null)} onSubmit={report} fields={[{ name: 'text', label: 'What is wrong', type: 'textarea', required: true }, { name: 'severity', label: 'Can it still run?', type: 'select', options: ['Still running', 'Running slow', 'Down'] }]} />}
  </div>;
}
