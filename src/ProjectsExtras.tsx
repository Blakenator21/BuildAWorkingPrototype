// Project pages from the main whiteboard, ported from the original 1CG Portal
// (src/components/projects/extras.tsx, src/lib/mock/project-extras.ts, src/lib/mock/workflow.ts):
// constructability review to-do list, labor budgets and tracking, completion / status log,
// order confirmations, packing lists, pictures and the fabrication issue log (F.I.L.).
import { addDays, TODAY, weekOf } from './today';
import { useMemo, useState, type ReactNode } from 'react';
import { Button, Icon, PageHead } from './App';
import { confirmations } from './inventory-data';
import { seedProjects, type Project } from './project-data';
import { costCode, HoursLink, LaborEntries, useLabor, type LaborPick } from './Labor';
import { FormModal, useProjectRecord } from './ProjectsRecord';
import { addLists, exportPlain, openImport } from './DataIO';
import { sure } from './Shared';
import './ProductionExtras.css';
import './ProjectsRecord.css';

const fmtDate = (iso: string, o: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', o);
function read<T>(k: string, f: T): T { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? f } catch { return f } }
function useStored<T>(k: string, init: T) {
  const [v, setV] = useState<T>(() => read(k, init));
  const save = (n: T | ((x: T) => T)) => setV(x => { const y = typeof n === 'function' ? (n as (x: T) => T)(x) : n; localStorage.setItem(k, JSON.stringify(y)); return y });
  return [v, save] as const;
}
function notify(message: string) { window.dispatchEvent(new CustomEvent('portal-notify', { detail: message })) }
function goTo(target: string) { window.dispatchEvent(new CustomEvent('portal-navigate', { detail: target })) }
function seeded(id: string) { let s = [...id].reduce((a, c) => (a * 37 + c.charCodeAt(0)) >>> 0, 5); return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 } }
const pad = (n: number) => String(n).padStart(2, '0');
const shift = (iso: string, d: number) => { const t = new Date(iso + 'T12:00:00'); t.setDate(t.getDate() + d); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}` };
const notFuture = (iso: string) => (iso > TODAY ? TODAY : iso);
type StoredFile = { name: string; url: string };
/** Pick files and keep them (as data URLs) under a bucket key. */
function pickFiles(bucket: string, accept: string, done: (files: StoredFile[]) => void) {
  const input = document.createElement('input'); input.type = 'file'; input.accept = accept; input.multiple = true;
  input.onchange = () => { const list = [...(input.files || [])]; const out: StoredFile[] = []; list.forEach(f => { const r = new FileReader(); r.onload = () => { out.push({ name: f.name, url: String(r.result) }); if (out.length === list.length) { const all = [...read<StoredFile[]>(bucket, []), ...out]; try { localStorage.setItem(bucket, JSON.stringify(all)) } catch { notify('Those files are too big to keep in this demo.') } done(out) } }; r.readAsDataURL(f) }) };
  input.click();
}
function openStored(f: StoredFile) { const w = window.open(); if (w) w.document.write(`<title>${f.name}</title><iframe src="${f.url}" style="border:0;position:fixed;inset:0;width:100%;height:100%"></iframe>`) }
/** Open a stored file with this name, or ask for one to attach. */
function openOrAttach(bucket: string, name: string, accept: string) { const f = read<StoredFile[]>(bucket, []).find(x => x.name === name); if (f) openStored(f); else pickFiles(bucket, accept, files => files[0] && openStored(files[0])) }

/* ---------- shared bits ---------- */

function Picker({ projects, value, onPick }: { projects: Project[]; value: string; onPick: (id: string) => void }) {
  return <label className="prod-field"><span>Project</span><select value={value} onChange={e => onPick(e.target.value)}>{projects.map(p => <option value={p.id} key={p.id}>{p.number} {p.name}</option>)}</select></label>;
}
function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, string, number?][] }) {
  return <div className="dept-tabs px-inline-tabs">{items.map(([k, l, n]) => <button key={k} className={value === k ? 'active' : ''} onClick={() => onChange(k)}>{l}{n !== undefined && <b>{n}</b>}</button>)}</div>;
}
function Aside({ title, badge, sub, onClose, children }: { title: string; badge?: ReactNode; sub: string; onClose?: () => void; children: ReactNode }) {
  return <aside className="task-panel px-aside"><header><span><strong>{title} {badge}</strong><small>{sub}</small></span>{onClose && <button onClick={onClose} aria-label="Close"><Icon name="close" /></button>}</header>{children}</aside>;
}
function Section({ title, children }: { title?: string; children: ReactNode }) { return <section className="px-section">{title && <div className="px-section-head"><h3>{title}</h3></div>}{children}</section> }
function KV({ rows }: { rows: [string, ReactNode][] }) { return <dl className="px-kv">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> }
function Pill({ tone, children }: { tone: 'gray' | 'blue' | 'amber' | 'green' | 'red' | 'violet'; children: ReactNode }) { return <span className={`status pe-${tone}`}><span className="status-dot" />{children}</span> }
function Card({ title, right, children }: { title?: string; right?: ReactNode; children: ReactNode }) { return <section className="table-panel pe-card">{(title || right) && <div className="table-title">{title && <h2>{title}</h2>}{right && <span>{right}</span>}</div>}{children}</section> }
function useUndo() {
  const [u, setU] = useState<{ text: string; undo: () => void; id: number } | null>(null);
  const show = (text: string, undo: () => void) => { const id = Date.now(); setU({ text, undo, id }); setTimeout(() => setU(x => (x?.id === id ? null : x)), 6000) };
  const node = u && <div className="toast px-undo"><span><Icon name="check" size={15} /></span><div><strong>{u.text}</strong></div><button onClick={() => { u.undo(); setU(null) }}>Undo</button><button onClick={() => setU(null)} aria-label="Dismiss"><Icon name="close" size={14} /></button></div>;
  return { show, node };
}
type PageProps = { project: Project; projects: Project[]; onPick: (id: string) => void };

/* ---------- Constructability review to-do list ---------- */

type ReviewStatus = 'Open' | 'Answered' | 'Closed';
interface ReviewComment { id: string; sheet: string; comment: string; category: string; by: string; status: ReviewStatus; response?: string }
const RC_TONE: Record<ReviewStatus, 'amber' | 'blue' | 'green'> = { Open: 'amber', Answered: 'blue', Closed: 'green' };
function reviewSeed(p: Project) {
  const notStarted = p.stage === 'Bidding' || p.stage === 'On hold';
  const comments: ReviewComment[] = [
    { id: 'CR-1', sheet: 'SD-210', comment: 'Mullion splice lands at the slab edge. Move it 6 in. above.', category: 'Fabrication', by: 'Luis Ortega', status: 'Closed', response: 'Moved per Rev 1.' },
    { id: 'CR-2', sheet: 'SD-200', comment: 'Stack joint length is 26 ft. Over 24 ft stock, needs a splice or special order.', category: 'Shipping', by: 'Marcus Webb', status: 'Closed', response: 'PM ordered 28 ft stock.' },
    { id: 'CR-3', sheet: 'A-601', comment: `Finish called out as Clear on the type sheet. Contract says ${p.color}.`, category: 'Finish', by: 'Cameron', status: 'Closed', response: `PM confirmed ${p.color}.` },
    { id: 'CR-4', sheet: 'D-102', comment: 'Anchor clip conflicts with the embed plate at the corners.', category: 'Anchorage', by: 'Mirelis', status: notStarted ? 'Open' : 'Closed', response: notStarted ? undefined : 'Shift clip 2 in. per engineer.' },
    { id: 'CR-5', sheet: 'SD-220', comment: 'Missing horizontal dimension on the right bay.', category: 'Dimensions', by: 'Chase', status: 'Closed', response: 'Added in Rev 1.' },
    { id: 'CR-6', sheet: 'GR-B', comment: 'Spandrel lites over 60 sq ft need a two-man lift.', category: 'Glass', by: 'Luis Ortega', status: notStarted ? 'Open' : 'Closed', response: notStarted ? undefined : 'Noted for the field crew.' },
  ];
  const checklist = ['All elevations dimensioned', 'Splice locations clear of slab edges', 'Lengths fit 24 ft stock or special order placed', 'Anchor and clip details buildable', 'Finish matches the contract and Job Tracking', 'Frames fit on the truck (max 8 ft 6 in wide)'].map(label => ({ label, ok: !notStarted }));
  return { revision: 'Shop drawings Rev 0', reviewers: 'Cameron and Mirelis', completed: notStarted ? undefined : 'Cameron, Sep 4', comments, checklist };
}

export function ReviewView({ project: p, projects, onPick }: PageProps) {
  const wf = useMemo(() => reviewSeed(p), [p]);
  // Stored separately from Workflow's checklist (which uses projects.review.<id>).
  const [comments, setComments] = useStored<ReviewComment[]>(`projects.review.comments.${p.id}`, wf.comments);
  const [tab, setTab] = useState<ReviewStatus | 'all'>(() => (comments.some(x => x.status === 'Open') ? 'Open' : 'all'));
  const [sel, setSel] = useState<string | null>(null), [reply, setReply] = useState(''), [adding, setAdding] = useState(false);
  const undo = useUndo();
  const rows = comments.filter(c => tab === 'all' || c.status === tab), c = comments.find(x => x.id === sel);
  const setStatus = (id: string, status: ReviewStatus, response?: string) => { const prev = comments; setComments(all => all.map(x => (x.id === id ? { ...x, status, response: response ?? x.response } : x))); undo.show(status === 'Closed' ? 'Comment closed' : status === 'Answered' ? 'Answer saved' : 'Comment reopened', () => setComments(prev)) };
  return <div className="page production-page">
    <PageHead title="Constructability review" subtitle={`${wf.revision}, reviewed by ${wf.reviewers}`} actions={<Button icon="plus" onClick={() => setAdding(true)}>Add comment</Button>} />
    <div className="mo-filters"><Picker projects={projects} value={p.id} onPick={onPick} /><Tabs value={tab} onChange={setTab} items={[['Open', 'To do', comments.filter(x => x.status === 'Open').length], ['Answered', 'Answered', comments.filter(x => x.status === 'Answered').length], ['Closed', 'Closed', comments.filter(x => x.status === 'Closed').length], ['all', 'All', comments.length]]} /></div>
    <div className="workorder-layout">
      <section className="table-panel"><div className="table-wrap"><table><thead><tr><th>Sheet</th><th>Comment</th><th>Category</th><th>From</th><th>Status</th></tr></thead><tbody>
        {rows.map(x => <tr key={x.id} className={sel === x.id ? 'selected-row' : ''} onClick={() => { setSel(x.id); setReply('') }}><td><strong>{x.sheet}</strong></td><td className="pe-wrap">{x.comment}{x.response && <small className="cell-sub">{x.response}</small>}</td><td>{x.category}</td><td>{x.by}</td><td><Pill tone={RC_TONE[x.status]}>{x.status}</Pill></td></tr>)}
        {rows.length === 0 && <tr><td colSpan={5} className="px-empty">{tab === 'Open' ? 'Nothing left to do on this review.' : 'Nothing here.'}</td></tr>}
      </tbody></table></div></section>
      {c ? <Aside title={`Sheet ${c.sheet}`} badge={<Pill tone={RC_TONE[c.status]}>{c.status}</Pill>} sub={`${c.category}, from ${c.by}`} onClose={() => setSel(null)}>
        <Section title="Comment"><p className="px-text">{c.comment}</p></Section>
        <Section title="Response">{c.response ? <p className="px-text">{c.response}</p> : <p className="px-small">No response yet.</p>}
          {c.status !== 'Closed' ? <><textarea className="pe-textarea" rows={3} value={reply} onChange={e => setReply(e.target.value)} placeholder="PM or architect answer" /><div className="px-actions"><Button secondary disabled={!reply.trim()} onClick={() => { setStatus(c.id, 'Answered', reply.trim()); setReply('') }}>Save answer</Button><Button icon="check" onClick={() => { setStatus(c.id, 'Closed', reply.trim() || undefined); setReply('') }}>Close</Button></div></>
            : <div className="px-actions"><Button secondary onClick={() => setStatus(c.id, 'Open')}>Reopen</Button></div>}</Section>
      </Aside> : <Aside title="Review checklist" sub={wf.completed ? `Completed by ${wf.completed}` : 'Not started'}>
        <Section><ul className="pe-checklist">{wf.checklist.map(i => <li key={i.label} className={i.ok ? 'ok' : ''}><span>{i.ok && '✓'}</span>{i.label}</li>)}</ul></Section>
        <Section><p className="px-small">Click a comment to answer or close it. The review is done when nothing is left to do and the checklist is complete.</p></Section>
      </Aside>}
    </div>
    {adding && <FormModal title="Add a review comment" submitLabel="Add comment" onClose={() => setAdding(false)} onSubmit={v => { setComments(all => [...all, { id: `rc${Date.now()}`, sheet: v.sheet, comment: v.comment, category: v.category, by: 'Anthony', status: 'Open' }]); setAdding(false); setTab('Open'); notify(`Comment added on ${v.sheet}`) }} fields={[{ name: 'sheet', label: 'Sheet', required: true, placeholder: 'A-501' }, { name: 'category', label: 'Category', type: 'select', options: ['Dimensions', 'Fabrication', 'Shipping', 'Finish', 'Anchorage', 'Glass'] }, { name: 'comment', label: 'Question or problem', required: true, full: true }]} />}
    {undo.node}
  </div>;
}

/* ---------- Labor budgets and tracking ---------- */

const LABOR_WEEKS = [21, 14, 7, 0].map(back => `W${weekOf(addDays(TODAY, -back)).week}`);

// Odoo job.budget.line: hours and dollars per cost code. Budget $ defaults to $30/h (what the real budgets use);
// used $ is used hours at the average shop pay rate. Lines can be added, renamed and removed.
type BudgetExtra = { cost: Record<string, number>; added: { code: string; dept: string; budget: number }[]; removed: string[]; names: Record<string, string>; payRate: number };
export function BudgetsView({ project: p, projects, onPick }: PageProps) {
  const rec = useProjectRecord(p.id), labor = useLabor(p.number), [pick, setPick] = useState<LaborPick | null>(null);
  const [x, setX] = useStored<BudgetExtra>(`projects.budgetx.${p.id}`, { cost: {}, added: [], removed: [], names: {}, payRate: 25.6 });
  const budget = [...(rec?.budget ?? []), ...x.added.map(a => ({ ...a, budget: rec?.edits.budget?.[a.code] ?? a.budget, actual: 0 }))].filter(b => !x.removed.includes(b.code)).map(b => ({ ...b, dept: x.names[b.code] ?? b.dept, seed: b.actual, actual: labor.used(b.code, b.actual) }));
  const issued = p.stage !== 'Bidding' && p.stage !== 'On hold';
  const trend = [1.06, 0.94, 1.09, 0.9, 1.03, 0.97];
  const [forecast, setForecast] = useStored<Record<string, number>>(`projects.forecast.${p.id}`, Object.fromEntries(budget.map((b, i) => [b.code, Math.max(0, Math.round((b.budget - b.actual) * trend[i % trend.length]))])));
  const fc = (code: string) => forecast[code] ?? 0;
  const cost = (b: { code: string; budget: number }) => x.cost[b.code] ?? b.budget * 30, used$ = (h: number) => Math.round(h * x.payRate);
  const tot = budget.reduce((a, b) => ({ budget: a.budget + b.budget, actual: a.actual + b.actual, fc: a.fc + fc(b.code), cost: a.cost + cost(b), used: a.used + used$(b.actual) }), { budget: 0, actual: 0, fc: 0, cost: 0, used: 0 });
  const left = tot.budget - tot.actual - tot.fc;
  const giveback = p.stage === 'Closeout' ? Math.max(0, tot.budget - tot.actual) : 0;
  const $ = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const setHours = (code: string, v: number) => rec?.update(e => ({ ...e, budget: { ...e.budget, [code]: v } }), `Budget ${code}: ${v} h`);
  const addLine = () => { const used = budget.map(b => Number(b.code) || 0), code = String(Math.max(1999, ...used) + 1); setX(o => ({ ...o, added: [...o.added, { code, dept: 'New cost code', budget: 0 }] })) };
  const removeLine = async (code: string, dept: string) => { if (await sure(`Remove ${dept} from this budget?`, 'Ctrl+Z brings it back.')) setX(o => ({ ...o, removed: [...o.removed, code] })) };
  return <div className="page production-page">
    <PageHead title="Labor budgets" subtitle={`${p.number} ${p.name}`} actions={<><Button secondary onClick={() => exportPlain(`${p.number} labor budget`, budget.map(b => ({ 'Cost code': b.code, Department: b.dept, 'Budget hours': b.budget, 'Used hours': Math.round(b.actual), 'Hours left': Math.round(b.budget - b.actual), 'Budget $': cost(b), 'Used $': used$(b.actual), 'Left $': cost(b) - used$(b.actual) })))}>Export</Button>{issued && <Button icon="plus" onClick={addLine}>Add cost code</Button>}</>} />
    <div className="mo-filters"><Picker projects={projects} value={p.id} onPick={onPick} /><label className="prod-field"><span>Average pay $/h (for used $)</span><input className="po-num" type="number" step="0.1" min={0} value={x.payRate} onChange={e => setX(o => ({ ...o, payRate: Number(e.target.value) || 0 }))} /></label></div>
    {!issued ? <Card><p className="px-empty">No labor budget yet. It's made at the turnover meeting, after the PM explains the scope.</p></Card> : <>
      <p className="pe-lead">Budget issued by Cameron, Sep 11. <strong>{tot.budget.toLocaleString()} h</strong> ({$(tot.cost)}) budgeted, <strong>{tot.actual.toLocaleString()} h</strong> ({$(tot.used)}) used, <strong>{tot.fc.toLocaleString()} h</strong> still expected. <strong className={left < 0 ? 'pr-neg' : ''}>{left < 0 ? `${Math.abs(left).toLocaleString()} h over` : `${left.toLocaleString()} h to spare`}</strong>{giveback ? `. ${giveback} h given back at closeout.` : '.'}</p>
      <Card title="By cost code" right="Used hours come from attendance. Click one to see its entries. Budget, name and still-expected can be edited.">
        <div className="table-wrap"><table className="po-edit-table"><thead><tr><th>Cost code</th><th>Department</th><th className="px-right">Budget h</th>{LABOR_WEEKS.map(w => <th key={w} className="px-right">{w}</th>)}<th className="px-right">Used h</th><th className="px-right">% used</th><th className="px-right">Still expected h</th><th className="px-right">Over / under</th><th className="px-right">Budget $</th><th className="px-right">Used $</th><th className="px-right">Left $</th><th /></tr></thead><tbody>
          {budget.map(b => { const weeks = LABOR_WEEKS.map(w => labor.week(b.code, w)), pct = b.budget ? Math.round(b.actual / b.budget * 100) : 0, show = (week?: string) => setPick({ code: b.code, dept: b.dept, actual: b.seed, week }), diff = b.budget - b.actual - fc(b.code), leftCost = cost(b) - used$(b.actual); return <tr key={b.code}><td><strong>{costCode(b.code)}</strong></td><td><input value={b.dept} onChange={e => setX(o => ({ ...o, names: { ...o.names, [b.code]: e.target.value } }))} /></td>
            <td className="px-right"><input key={`${b.code}-${b.budget}`} className="po-num" type="number" min={0} defaultValue={b.budget} onBlur={e => { const v = Math.max(0, Number(e.target.value) || 0); if (v !== b.budget) setHours(b.code, v) }} onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} /></td>{weeks.map((h, i) => <td key={i} className="px-right px-muted"><HoursLink value={h} onClick={() => show(LABOR_WEEKS[i])} /></td>)}<td className="px-right"><strong><HoursLink value={b.actual} onClick={() => show()} /></strong></td><td className={`px-right ${pct > 100 ? 'pr-neg' : ''}`}>{pct}%</td>
            <td className="px-right"><input className="pe-num" type="number" min={0} value={fc(b.code)} onChange={e => setForecast(f => ({ ...f, [b.code]: Math.max(0, Number(e.target.value) || 0) }))} /></td><td className={`px-right ${diff < 0 ? 'pr-neg' : ''}`}><strong>{diff < 0 ? `${Math.abs(diff)} over` : `${diff} under`}</strong></td>
            <td className="px-right"><input className="po-num" type="number" min={0} step={100} value={cost(b)} onChange={e => setX(o => ({ ...o, cost: { ...o.cost, [b.code]: Math.max(0, Number(e.target.value) || 0) } }))} /></td><td className="px-right">{$(used$(b.actual))}</td><td className={`px-right ${leftCost < 0 ? 'pr-neg' : ''}`}><strong>{$(leftCost)}</strong></td>
            <td className="po-line-actions"><button title="Remove cost code" onClick={() => removeLine(b.code, b.dept)}><Icon name="close" size={13} /></button></td></tr> })}
        </tbody><tfoot><tr className="pr-total-row"><td colSpan={2}>Total</td><td className="px-right">{tot.budget.toLocaleString()}</td>{LABOR_WEEKS.map(w => <td key={w} className="px-right">{budget.reduce((a, b) => a + labor.week(b.code, w), 0).toLocaleString()}</td>)}<td className="px-right">{tot.actual.toLocaleString()}</td><td className="px-right">{tot.budget ? Math.round(tot.actual / tot.budget * 100) : 0}%</td><td className="px-right">{tot.fc.toLocaleString()}</td><td className={`px-right ${left < 0 ? 'pr-neg' : ''}`}>{left < 0 ? `${Math.abs(left)} over` : `${left} under`}</td><td className="px-right">{$(tot.cost)}</td><td className="px-right">{$(tot.used)}</td><td className={`px-right ${tot.cost - tot.used < 0 ? 'pr-neg' : ''}`}>{$(tot.cost - tot.used)}</td><td /></tr></tfoot></table></div>
        {x.removed.length > 0 && <div className="po-add"><button onClick={() => setX(o => ({ ...o, removed: [] }))}>Bring back {x.removed.length} removed cost code{x.removed.length > 1 ? 's' : ''}</button></div>}
      </Card></>}
    {pick && <LaborEntries labor={labor} pick={pick} number={p.number} close={() => setPick(null)} />}
  </div>;
}

/* ---------- Completion / status log ---------- */

type Stage = 'Cut' | 'Assembled' | 'QC passed' | 'QC hold' | 'Loaded' | 'Delivered' | 'Installed';
interface StatusEntry { id: string; date: string; sequence: string; elevation: string; stage: Stage; qty: number; by: string; note?: string }
const STAGE_TONE: Record<Stage, 'gray' | 'blue' | 'green' | 'red' | 'violet'> = { Cut: 'gray', Assembled: 'blue', 'QC passed': 'green', 'QC hold': 'red', Loaded: 'violet', Delivered: 'green', Installed: 'green' };
const STAGES_SHOWN: Stage[] = ['Cut', 'Assembled', 'QC passed', 'Delivered', 'Installed'];
function statusLog(p: Project): StatusEntry[] {
  const r = seeded(p.id + 'log'), out: StatusEntry[] = [];
  const reach: Record<string, Stage[]> = { 'In production': ['Cut', 'Assembled', 'QC passed'], Shipped: ['Cut', 'Assembled', 'QC passed', 'Loaded', 'Delivered'], Installed: ['Cut', 'Assembled', 'QC passed', 'Loaded', 'Delivered', 'Installed'] };
  const BY: Record<Stage, string[]> = { Cut: ['Marcus Webb', 'Omar Haddad'], Assembled: ['Luis Ortega', 'Rafael Soto'], 'QC passed': ['Luis Ortega'], 'QC hold': ['Luis Ortega'], Loaded: ['Jamal Pierce', 'Silvia'], Delivered: ['Jamal Pierce'], Installed: ['Field crew'] };
  let n = 1;
  p.sequencesList.forEach(s => { const stages = reach[s.status] ?? []; s.elevations.forEach((e, ei) => {
    const partial = s.status === 'In production' && ei >= Math.ceil(s.elevations.length * 0.6), upto = partial ? stages.slice(0, 1 + Math.floor(r() * 2)) : stages;
    upto.forEach((st, k) => { const planned = shift(s.fabStart, k * 2 + Math.floor(r() * 2)), date = planned > TODAY ? shift(TODAY, -(upto.length - k) * 2 + 1) : planned, hold = st === 'QC passed' && r() < 0.08;
      out.push({ id: `${p.id}-s${n++}`, date, sequence: s.name, elevation: e.name, stage: hold ? 'QC hold' : st, qty: e.qty, by: BY[st][Math.floor(r() * BY[st].length)], note: hold ? 'Scratch on face cap, waiting on replacement' : st === 'Delivered' ? `Truck ${1 + Math.floor(r() * 3)}, signed by GC` : undefined }) });
  }) });
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

export function StatusLogView({ project: p, projects, onPick, onOpenSchedule }: PageProps & { onOpenSchedule: () => void }) {
  const log = useMemo(() => statusLog(p), [p]);
  const rec = useProjectRecord(p.id);
  const events = (rec?.chatter ?? []).slice(0, 20);
  const [seq, setSeq] = useState(''), [stage, setStage] = useState(''), [q, setQ] = useState('');
  const rows = log.filter(e => (!seq || e.sequence === seq) && (!stage || e.stage === stage) && (!q || e.elevation.toLowerCase().includes(q.toLowerCase())));
  const reached = (sname: string, elev: string, st: Stage) => { const order = ['Cut', 'Assembled', 'QC passed', 'Loaded', 'Delivered', 'Installed']; return log.some(e => e.sequence === sname && e.elevation === elev && order.indexOf(e.stage === 'QC hold' ? 'Assembled' : e.stage) >= order.indexOf(st)) };
  return <div className="page production-page">
    <PageHead title="Status log" subtitle="Filled in automatically when work orders are marked done" />
    <div className="mo-filters"><Picker projects={projects} value={p.id} onPick={onPick} />
      <label className="prod-field"><span>Sequence</span><select value={seq} onChange={e => setSeq(e.target.value)}><option value="">All sequences</option>{p.sequencesList.map(s => <option key={s.id} value={s.name}>Sequence {s.name}</option>)}</select></label>
      <label className="prod-field"><span>Stage</span><select value={stage} onChange={e => setStage(e.target.value)}><option value="">All stages</option>{Object.keys(STAGE_TONE).map(s => <option key={s}>{s}</option>)}</select></label>
      <label className="prod-field"><span>Elevation</span><input value={q} onChange={e => setQ(e.target.value)} placeholder="5 / B12" /></label></div>
    <div className="pe-stack">
      <Card title="Where each sequence is" right="Frames that reached each stage. Click a sequence to see its frames."><div className="table-wrap"><table><thead><tr><th>Sequence</th><th>Release</th>{STAGES_SHOWN.map(s => <th key={s} className="px-right">{s}</th>)}</tr></thead><tbody>
        {p.sequencesList.map(s => { const total = s.elevations.length; return <tr key={s.id} onClick={onOpenSchedule}><td><strong>Sequence {s.name}</strong></td><td className="px-muted">{s.status}</td>{STAGES_SHOWN.map(st => { const n = s.elevations.filter(e => reached(s.name, e.name, st)).length; return <td key={st} className={`px-right ${n === total && n > 0 ? 'pe-strong' : n ? '' : 'px-muted'}`}>{n ? `${n} of ${total}` : '-'}</td> })}</tr> })}
      </tbody></table></div></Card>
      {events.length > 0 && <Card title="Latest activity" right="Changes made on this project"><ul className="pe-events">{events.map(ev => <li key={ev.id}><span className="px-muted">{fmtDate(ev.at.slice(0, 10))}, {new Date(ev.at + ':00').toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span><span>{ev.text}</span><span className="px-muted">{ev.who}</span></li>)}</ul></Card>}
      <Card title="Log" right={`${rows.length} entries`}><div className="table-wrap"><table><thead><tr><th>Date</th><th>Sequence</th><th>Elevation</th><th>Stage</th><th className="px-right">Qty</th><th>By</th><th>Note</th></tr></thead><tbody>
        {rows.slice(0, 150).map(e => <tr key={e.id}><td className="px-muted">{fmtDate(e.date)}</td><td>{e.sequence}</td><td><strong>{e.elevation}</strong></td><td><Pill tone={STAGE_TONE[e.stage]}>{e.stage}</Pill></td><td className="px-right">{e.qty}</td><td>{e.by}</td><td className="px-muted">{e.note ?? ''}</td></tr>)}
        {rows.length === 0 && <tr><td colSpan={7} className="px-empty">Nothing logged yet for this job.</td></tr>}
      </tbody></table></div></Card>
    </div>
  </div>;
}

/* ---------- Order confirmations (project side) ---------- */

const OC_TONE: Record<string, 'gray' | 'blue' | 'amber' | 'green' | 'red'> = { 'Waiting on acknowledgment': 'gray', Acknowledged: 'blue', 'Verify on arrival': 'amber', Verified: 'green', Discrepancy: 'red' };
export function ProjectConfirmationsView({ project: p, projects, onPick }: PageProps) {
  const field = (c: (typeof confirmations)[number], k: string) => String(c.fields.find(([f]) => f === k)?.[1] ?? '');
  const rows = confirmations.filter(c => field(c, 'Job') === p.number);
  const [sel, setSel] = useState<string | null>(null), c = rows.find(x => x.id === sel);
  return <div className="page production-page">
    <PageHead title="Order confirmations" subtitle={`${p.number} ${p.name}`} actions={<Button secondary onClick={() => goTo('inventory:confirmations')}>All jobs in Inventory</Button>} />
    <div className="mo-filters"><Picker projects={projects} value={p.id} onPick={onPick} /></div>
    <div className="workorder-layout">
      <section className="table-panel"><div className="table-wrap"><table><thead><tr><th>PO</th><th>Vendor</th><th>Seq</th><th>Placed</th><th>Acknowledged</th><th>Ships</th><th>Status</th></tr></thead><tbody>
        {rows.map(x => <tr key={x.id} className={sel === x.id ? 'selected-row' : ''} onClick={() => setSel(x.id)}><td><strong>{x.title}</strong></td><td>{x.subtitle}</td><td>{field(x, 'Sequence')}</td><td className="px-muted">{field(x, 'Placed')}</td><td className="px-muted">{field(x, 'Acknowledgment')}</td><td className="px-muted">{field(x, 'Ship date')}</td><td><Pill tone={OC_TONE[x.status] ?? 'gray'}>{x.status}</Pill></td></tr>)}
        {rows.length === 0 && <tr><td colSpan={7} className="px-empty">No purchase orders for {p.number} yet.</td></tr>}
      </tbody></table></div></section>
      {c && <Aside title={`${c.title}, ${c.subtitle}`} badge={<Pill tone={OC_TONE[c.status] ?? 'gray'}>{c.status}</Pill>} sub={`Sequence ${field(c, 'Sequence')}`} onClose={() => setSel(null)}><Section><KV rows={c.fields.map(([k, v]) => [String(k), String(v)] as [string, string])} /></Section><Section><div className="px-actions"><Button secondary onClick={() => goTo('inventory:confirmations')}>Open in Inventory</Button></div></Section></Aside>}
    </div>
  </div>;
}

/* ---------- Packing lists ---------- */

interface PackingList { id: string; number: string; direction: 'Incoming' | 'Outgoing'; date: string; party: string; sequence: string; items: number; pieces: number; file: string; link: string; signedBy?: string; status: string }
const VENDORS = ['Oldcastle BuildingEnvelope', 'Kawneer', 'Vitro Glass', 'C.R. Laurence', 'Southern Anodizing', 'CMF Metals'];
function packingLists(p: Project): PackingList[] {
  const r = seeded(p.id + 'pl'), out: PackingList[] = []; let n = 1;
  p.sequencesList.forEach((s, i) => {
    if (s.status === 'Not released') return;
    const v = VENDORS[(i + Math.floor(r() * 3)) % VENDORS.length], inDate = notFuture(shift(s.fabStart, -3 - Math.floor(r() * 4))), partial = s.status === 'Released' && r() < 0.5;
    out.push({ id: `${p.id}-pl${n++}`, number: `${v.split(' ')[0].toUpperCase().slice(0, 4)}-${Math.floor(r() * 90000 + 10000)}`, direction: 'Incoming', date: inDate, party: v, sequence: s.name, items: 4 + Math.floor(r() * 10), pieces: 40 + Math.floor(r() * 160), file: `${v.split(' ')[0]} PL ${p.number}-${s.name}.pdf`, link: `WH/IN/00${880 + n}`, signedBy: partial ? undefined : r() < 0.5 ? 'Silvia' : 'Mariano', status: partial ? 'Partial' : 'Counted' });
    if (s.status === 'Shipped' || s.status === 'Installed') out.push({ id: `${p.id}-pl${n++}`, number: `LL-${p.number}-${s.name}`, direction: 'Outgoing', date: notFuture(s.shipDate), party: `1CG truck ${1 + Math.floor(r() * 3)}`, sequence: s.name, items: s.elevations.length, pieces: s.elevations.reduce((a, e) => a + e.qty, 0), file: `Load list ${p.number} seq ${s.name}.pdf`, link: `WH/OUT/00${410 + n}`, signedBy: 'GC super', status: 'Signed' });
  });
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

export function PackingListsView({ project: p, projects, onPick }: PageProps) {
  const all = useMemo(() => packingLists(p), [p]);
  const [tab, setTab] = useState<'all' | 'Incoming' | 'Outgoing'>('all'), [sel, setSel] = useState<string | null>(null);
  const rows = all.filter(x => tab === 'all' || x.direction === tab), x = all.find(r => r.id === sel), bucket = `files.packing:${p.id}`;
  return <div className="page production-page">
    <PageHead title="Packing lists" subtitle={`${p.number} ${p.name}`} actions={<Button secondary onClick={() => pickFiles(bucket, '.pdf,image/*', f => f.length && notify(`${f.length} packing list${f.length === 1 ? '' : 's'} uploaded: ${f.map(y => y.name).join(', ')}`))}>Upload</Button>} />
    <div className="mo-filters"><Picker projects={projects} value={p.id} onPick={onPick} /><Tabs value={tab} onChange={setTab} items={[['all', 'All', all.length], ['Incoming', 'From vendors', all.filter(r => r.direction === 'Incoming').length], ['Outgoing', 'Our load lists', all.filter(r => r.direction === 'Outgoing').length]]} /></div>
    <div className="workorder-layout">
      <section className="table-panel"><div className="table-wrap"><table><thead><tr><th>Number</th><th>Type</th><th>Date</th><th>From / on</th><th>Seq</th><th className="px-right">Pieces</th><th>Status</th><th>Signed by</th></tr></thead><tbody>
        {rows.map(r => <tr key={r.id} className={sel === r.id ? 'selected-row' : ''} onClick={() => setSel(r.id)}><td><strong>{r.number}</strong></td><td className="px-muted">{r.direction === 'Incoming' ? 'Vendor packing list' : 'Load list'}</td><td className="px-muted">{fmtDate(r.date)}</td><td>{r.party}</td><td>{r.sequence}</td><td className="px-right">{r.pieces}</td><td><Pill tone={r.status === 'Partial' ? 'amber' : 'green'}>{r.status}</Pill></td><td className="px-muted">{r.signedBy ?? ''}</td></tr>)}
        {rows.length === 0 && <tr><td colSpan={8} className="px-empty">No packing lists yet. They show up when material is received or a load ships.</td></tr>}
      </tbody></table></div></section>
      {x && <Aside title={x.number} badge={<Pill tone={x.status === 'Partial' ? 'amber' : 'green'}>{x.status}</Pill>} sub={`${x.direction === 'Incoming' ? 'From' : 'On'} ${x.party}, sequence ${x.sequence}`} onClose={() => setSel(null)}>
        <Section><div className="pe-paper"><div className="pe-paper-head"><span>{x.direction === 'Incoming' ? x.party : 'First Choice Glass'}</span><span>{x.direction === 'Incoming' ? 'PACKING LIST' : 'LOAD LIST'}</span></div><div className="pe-paper-sub"><span>{p.number} {p.name}</span><span>{fmtDate(x.date, { month: '2-digit', day: '2-digit', year: 'numeric' })}</span></div>{Array.from({ length: Math.min(6, x.items) }, (_, i) => <div key={i} className="pe-paper-line"><i /><i /><i /></div>)}<div className="pe-paper-foot">{x.pieces} pcs</div></div></Section>
        <Section><KV rows={[['File', x.file], ['Items', x.items], ['Pieces', x.pieces], [x.direction === 'Incoming' ? 'Receipt' : 'Delivery', x.link], ['Signed by', x.signedBy ?? 'Not yet']]} /></Section>
        <Section><div className="px-actions"><Button secondary icon="file" onClick={() => openOrAttach(bucket, x.file, '.pdf,image/*')}>Open PDF</Button><Button secondary onClick={() => openOrAttach(bucket, x.file, '.pdf,image/*')}>Download</Button></div></Section>
      </Aside>}
    </div>
  </div>;
}

/* ---------- Pictures ---------- */

type Album = 'Receiving' | 'Production' | 'QC' | 'Deliveries' | 'Jobsite';
const ALBUMS: Album[] = ['Receiving', 'Production', 'QC', 'Deliveries', 'Jobsite'];
interface Photo { id: string; album: Album; file: string; caption: string; date: string; by: string; sequence: string; cols: number; rows: number }
const CAPTIONS: Record<Album, string[]> = { Receiving: ['Pallets as delivered', 'Packing list on pallet', 'Crate damage, outside', 'Stored in Rack K5', 'Glass rack, outside visual'], Production: ['Frames on the table', 'Joint sealant applied', 'Cut list on the Rhino', 'Back members stacked', 'Face caps bundled'], QC: ['Square check', 'Scratch on face cap', 'Label and tag', 'Passed, ready to load', 'Corner seal close-up'], Deliveries: ['Loaded on truck', 'Strapped and blocked', 'Unloaded at site', 'Signed load list'], Jobsite: ['Frames staged on floor', 'Installed, level 2', 'Damaged sill, staged', 'Anchor clip at slab edge'] };
const PHOTO_BY: Record<Album, string[]> = { Receiving: ['Silvia', 'Mariano'], Production: ['Luis Ortega', 'Marcus Webb'], QC: ['Luis Ortega', 'Anthony'], Deliveries: ['Jamal Pierce'], Jobsite: ['Field super', 'Tasha Greene'] };
function pictures(p: Project): Photo[] {
  const r = seeded(p.id + 'ph'), out: Photo[] = []; let img = 6400 + Math.floor(r() * 200);
  p.sequencesList.forEach(s => { if (s.status === 'Not released') return; ALBUMS.forEach(a => {
    const ok = a === 'Receiving' || a === 'Production' || (a === 'QC' && s.status !== 'Released') || ((a === 'Deliveries' || a === 'Jobsite') && (s.status === 'Shipped' || s.status === 'Installed'));
    if (!ok) return;
    for (let i = 0, c = 1 + Math.floor(r() * 3); i < c; i++) { const d = shift(s.fabStart, a === 'Receiving' ? -3 : a === 'Production' ? 1 : a === 'QC' ? 3 : 6); out.push({ id: `${p.id}-ph${img}`, album: a, file: `IMG_${img++}.jpg`, caption: CAPTIONS[a][Math.floor(r() * CAPTIONS[a].length)], date: d > TODAY ? shift(TODAY, -Math.floor(r() * 12)) : d, by: PHOTO_BY[a][Math.floor(r() * PHOTO_BY[a].length)], sequence: s.name, cols: 2 + Math.floor(r() * 4), rows: 2 + Math.floor(r() * 3) }) }
  }) });
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
/** A simple frame line drawing on a muted background stands in for the photo. */
function PhotoArt({ ph }: { ph: Photo }) {
  const W = 160, H = 110, fx = 26, fy = 14, fw = W - 52, fh = H - 28;
  return <svg viewBox={`0 0 ${W} ${H}`} className={`pe-photo-art ${ph.album.toLowerCase()}`} aria-hidden><rect x={fx} y={fy} width={fw} height={fh} className="pe-glass" />{Array.from({ length: ph.cols - 1 }, (_, i) => <line key={`c${i}`} x1={fx + ((i + 1) * fw) / ph.cols} y1={fy} x2={fx + ((i + 1) * fw) / ph.cols} y2={fy + fh} className="pe-mull" />)}{Array.from({ length: ph.rows - 1 }, (_, i) => <line key={`r${i}`} x1={fx} y1={fy + ((i + 1) * fh) / ph.rows} x2={fx + fw} y2={fy + ((i + 1) * fh) / ph.rows} className="pe-mull thin" />)}<rect x="0" y={H - 10} width={W} height="10" className="pe-floorline" /></svg>;
}

export function PicturesView({ project: p, projects, onPick }: PageProps) {
  const all = useMemo(() => pictures(p), [p]);
  const bucket = `files.photos:${p.id}`;
  const [album, setAlbum] = useState<'all' | Album>('all'), [seq, setSeq] = useState(''), [open, setOpen] = useState<Photo | null>(null), [attach, setAttach] = useState(false);
  const [uploaded, setUploaded] = useState<StoredFile[]>(() => read(bucket, []));
  const [issues, setIssues] = useFieldIssues(p);
  const rows = all.filter(x => (album === 'all' || x.album === album) && (!seq || x.sequence === seq));
  return <div className="page production-page">
    <PageHead title="Pictures" subtitle={`${p.number} ${p.name}`} actions={<Button onClick={() => pickFiles(bucket, 'image/*,.heic', f => { setUploaded(read(bucket, [])); if (f.length) notify(`${f.length} photo${f.length === 1 ? '' : 's'} uploaded`) })}>Upload</Button>} />
    <div className="mo-filters"><Picker projects={projects} value={p.id} onPick={onPick} /><Tabs value={album} onChange={setAlbum} items={[['all', 'All', all.length], ...ALBUMS.map(a => [a, a, all.filter(x => x.album === a).length] as [Album, string, number])]} /><label className="prod-field"><span>Sequence</span><select value={seq} onChange={e => setSeq(e.target.value)}><option value="">All sequences</option>{p.sequencesList.map(s => <option key={s.id} value={s.name}>Sequence {s.name}</option>)}</select></label></div>
    {uploaded.length > 0 && <Card title="Uploaded photos"><ul className="pe-uploads">{uploaded.map((f, i) => <li key={i}><button onClick={() => openStored(f)}><Icon name="file" size={13} /> {f.name}</button></li>)}</ul></Card>}
    {rows.length === 0 ? <Card><p className="px-empty">No pictures yet for this job.</p></Card>
      : <ul className="pe-photos">{rows.map(ph => <li key={ph.id}><button onClick={() => setOpen(ph)}><PhotoArt ph={ph} /><span><strong>{ph.caption}</strong><small>Seq {ph.sequence}, {fmtDate(ph.date)}, {ph.by}</small></span></button></li>)}</ul>}
    {open && <div className="overlay pe-lightbox" onMouseDown={() => setOpen(null)}><div className="modal pe-photo-modal" onMouseDown={e => e.stopPropagation()}>
      <div className="modal-head"><div><h2>{open.caption}</h2><small className="px-muted">{open.file}, {open.album}, sequence {open.sequence}, {fmtDate(open.date, { month: 'short', day: 'numeric', year: 'numeric' })}, {open.by}</small></div><button onClick={() => setOpen(null)} aria-label="Close"><Icon name="close" /></button></div>
      <div className="pe-photo-big"><PhotoArt ph={open} /></div>
      <div className="modal-actions pe-left"><Button secondary onClick={() => openOrAttach(bucket, open.file, 'image/*')}>Download</Button><Button secondary disabled={!issues.length} onClick={() => setAttach(true)}>Attach to...</Button></div>
    </div></div>}
    {attach && <FormModal title="Attach to a fabrication issue" submitLabel="Attach" onClose={() => setAttach(false)} onSubmit={v => { const num = v.issue.split(':')[0]; setIssues(all2 => all2.map(x => (x.number === num ? { ...x, photos: x.photos + 1 } : x))); setAttach(false); notify(`Photo attached to ${num}`) }} fields={[{ name: 'issue', label: 'Fabrication issue', type: 'select', options: issues.map(x => `${x.number}: ${x.part}, ${x.description.slice(0, 44)}`), full: true }]} />}
  </div>;
}

/* ---------- Fabrication issue log (F.I.L.) ----------
   Follows the shop's Excel "Fabrication Issue Log.xlsx" (Teams > Shipping and Receiving > Resources > Templates):
   header (Job Name, Project Manager, General Super), tab "SF & CW", tab "Doors", tab "Impact Reports" (labor impact). */

type FilKind = 'SF & CW' | 'Doors';
interface FieldIssue {
  id: string; number: string; kind: FilKind; reportedBy: string; type: string; part: string; qty?: number; length?: string; color?: string;
  order: string; vendor: string; method: string; date: string; pictures: string; photos: number; description: string; waitingFor: string; updates: string;
}
interface ImpactLine { name: string; rate: number; hours: number }
interface ImpactReport { id: string; contractor: string; date: string; lines: ImpactLine[]; details: string }
interface FilHeader { superintendent: string }
const ISSUE_TYPES = ['Curved / Scratched', 'Scratched', 'Dented', 'Wrong color', 'Wrong length', 'Short shipped', 'Missing parts', 'Damaged in transit', 'Wrong part'];
const WAITING = ['Replacement material', 'Vendor response', 'Credit', 'PM decision', 'Resolved'];
const METHODS = ['Email', 'Phone', 'Teams', 'Vendor portal'];
const SEED_FIL: [FilKind, string, string, number, string, string, string, string][] = [
  ['SF & CW', 'Curved / Scratched', 'WW-400', 15, '290"', 'OBE', '13 mullions are curved and 2 have scratches', 'Replacement material'],
  ['SF & CW', 'Short shipped', 'TU24020', 6, '288"', 'Oldcastle', '6 pcs on the packing list were not on the truck', 'Vendor response'],
  ['SF & CW', 'Wrong color', 'EG-1100', 4, '24\'', 'Kawneer', 'Pressure bar came in clear, job is the finish below', 'Replacement material'],
  ['SF & CW', 'Dented', '451CG001', 2, '290"', 'Oldcastle', '2 pcs dented on the end, forklift damage at the vendor', 'Credit'],
  ['Doors', 'Scratched', '5120', 1, '', 'EFCO', '1 pc damaged inside the truck', 'Replacement material'],
  ['Doors', 'Dented', '1G64', 1, '', 'EFCO', '1 pc damaged', 'Replacement material'],
  ['Doors', 'Missing parts', 'CVR-36', 2, '', 'Kawneer', 'Door closers missing from the hardware box', 'Vendor response'],
];
function fieldIssues(p: Project): FieldIssue[] {
  const r = seeded(p.id + 'fil2'), out: FieldIssue[] = [];
  const doors = p.systems.includes('Entrances');
  SEED_FIL.forEach(([kind, type, part, qty, length, vendor, description, waitingFor], i) => {
    if (kind === 'Doors' && !doors) return;
    if (r() < 0.35) return;
    const d = shift(TODAY, -(3 + Math.floor(r() * 60)));
    out.push({ id: `${p.id}-fil${i}`, number: '', kind, reportedBy: r() < 0.7 ? 'Silvia' : 'Mariano', type, part, qty, length: length || undefined, color: kind === 'SF & CW' ? p.color : undefined,
      order: kind === 'Doors' ? `K${775000 + Math.floor(r() * 999)} RA` : String(809000 + Math.floor(r() * 999)), vendor, method: METHODS[Math.floor(r() * 2)], date: d,
      pictures: r() < 0.6 ? 'Link in the email' : '', photos: 1 + Math.floor(r() * 3), description, waitingFor: r() < 0.3 ? 'Resolved' : waitingFor,
      updates: r() < 0.5 ? `${fmtDate(shift(d, 3))}: vendor confirmed, replacement on order` : '' });
  });
  return out.sort((a, b) => b.date.localeCompare(a.date)).map((x, i, all) => ({ ...x, number: `FIL-${pad(all.length - i)}` }));
}
function impactReports(p: Project): ImpactReport[] {
  const r = seeded(p.id + 'imp');
  if (r() < 0.4) return [];
  return [{ id: `${p.id}-imp1`, contractor: p.gc, date: shift(TODAY, -(5 + Math.floor(r() * 20))), details: 'Re-glazed 4 lites and re-set 2 frames after the replacement mullions arrived.', lines: [{ name: 'Luis Ortega', rate: 32, hours: 6 }, { name: 'Marcus Webb', rate: 28, hours: 6 }, { name: 'Corey Vega', rate: 24, hours: 4 }] }];
}
addLists(() => [...seedProjects, ...read<Project[]>('projects.extra.v1', [])].map(p => {
  const key = `projects.fil2.${p.id}`;
  return {
    id: `fil.${p.id}`, group: 'Projects', title: `${p.number} Fabrication issues`, page: 'projects:issues', keys: ['number'], note: 'Every row needs its FIL number.',
    fields: [{ k: 'number', l: 'FIL #' }, { k: 'kind', l: 'Tab', t: 'sel', o: ['SF & CW', 'Doors'] }, { k: 'reportedBy', l: 'Person Reporting' }, { k: 'type', l: 'Type of issue' }, { k: 'part', l: 'Part #', need: true }, { k: 'qty', l: 'QTY', t: 'num' }, { k: 'length', l: 'Length' }, { k: 'color', l: 'Color' }, { k: 'order', l: 'Order Number' }, { k: 'vendor', l: 'Vendor' }, { k: 'method', l: 'Method' }, { k: 'date', l: 'Date Reported', t: 'date' }, { k: 'pictures', l: 'Link to Pictures' }, { k: 'description', l: 'Description' }, { k: 'waitingFor', l: 'Waiting For' }, { k: 'updates', l: 'Updates' }],
    rows: () => read<FieldIssue[]>(key, fieldIssues(p)).map(x => ({ ...x })), write: rows => localStorage.setItem(key, JSON.stringify(rows)),
    blank: () => ({ kind: 'SF & CW', reportedBy: '', type: '', part: '', order: '', vendor: '', method: '', date: TODAY, pictures: '', photos: 0, description: '', waitingFor: '', updates: '' }),
  };
}));
/** Issues for a project, shared by Pictures and the F.I.L. page. */
function useFieldIssues(p: Project) { return useStored<FieldIssue[]>(`projects.fil2.${p.id}`, fieldIssues(p)) }
const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const impactTotal = (x: ImpactReport) => x.lines.reduce((a, l) => a + l.rate * l.hours, 0);
const waitTone = (w: string): 'green' | 'amber' | 'red' => (w === 'Resolved' ? 'green' : w === 'Vendor response' || w === 'PM decision' ? 'amber' : 'red');

/** A field you can click and change in place; saves when you leave it. */
function EditField({ value, onSave, options, multiline, type = 'text' }: { value: string; onSave: (v: string) => void; options?: string[]; multiline?: boolean; type?: string }) {
  const [v, setV] = useState(value);
  if (options) return <select className="fil-edit" value={value} onChange={e => onSave(e.target.value)}>{[...new Set([value, ...options])].filter(Boolean).map(o => <option key={o}>{o}</option>)}</select>;
  const done = () => { if (v !== value) onSave(v) };
  return multiline ? <textarea className="fil-edit" rows={3} value={v} onChange={e => setV(e.target.value)} onBlur={done} />
    : <input className="fil-edit" type={type} value={v} onChange={e => setV(e.target.value)} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />;
}

export function FieldIssuesView({ project: p, projects, onPick }: PageProps & { onOpenSchedule: () => void }) {
  const [issues, setIssues] = useFieldIssues(p);
  const [reports, setReports] = useStored<ImpactReport[]>(`projects.impact.${p.id}`, impactReports(p));
  const [head, setHead] = useStored<FilHeader>(`projects.filhead.${p.id}`, { superintendent: p.contacts.find(c => /super/i.test(c.title))?.name ?? '' });
  const [tab, setTab] = useState<FilKind | 'Impact'>('SF & CW'), [open, setOpen] = useState(false);
  const [sel, setSel] = useState<string | null>(null), [adding, setAdding] = useState(false), [note, setNote] = useState('');
  const undo = useUndo();
  const rows = tab === 'Impact' ? [] : issues.filter(x => x.kind === tab && (!open || x.waitingFor !== 'Resolved'));
  const i = issues.find(x => x.id === sel), rep = reports.find(x => x.id === sel);
  const set = (id: string, patch: Partial<FieldIssue>, msg?: string) => { const prev = issues; setIssues(all => all.map(x => (x.id === id ? { ...x, ...patch } : x))); if (msg) undo.show(msg, () => setIssues(prev)) };
  const count = (k: FilKind) => issues.filter(x => x.kind === k && x.waitingFor !== 'Resolved').length;
  const exportCSV = () => tab === 'Impact'
    ? exportPlain(`${p.number} Impact Reports`, reports.flatMap(r => r.lines.map(l => ({ Contractor: r.contractor, Date: r.date, 'Employee Name': l.name, Rate: l.rate, Hours: l.hours, Amount: l.rate * l.hours }))))
    : exportPlain(`${p.number} Fabrication Issue Log ${tab}`, rows.map(x => ({ 'FIL #': x.number, 'Person Reporting': x.reportedBy, 'Type of issue': x.type, 'Part #': x.part, ...(tab === 'SF & CW' ? { QTY: x.qty ?? '', Length: x.length ?? '', Color: x.color ?? '' } : {}), 'Order Number': x.order, Vendor: x.vendor, 'Method / Date Reported': `${x.method} / ${fmtDate(x.date, { month: 'numeric', day: 'numeric', year: '2-digit' })}`, 'Link to Pictures': x.pictures, Description: x.description, 'Waiting For': x.waitingFor, Updates: x.updates })));
  const sfcw = tab === 'SF & CW';
  return <div className="page production-page">
    <PageHead title="Fabrication issue log" subtitle="Damaged, wrong or missing material, and the labor it cost. Same columns as the Excel log." actions={<>{tab !== 'Impact' && <Button secondary onClick={() => openImport(`fil.${p.id}`)}>Import</Button>}<Button secondary onClick={exportCSV}>Export</Button><Button icon="plus" onClick={() => setAdding(true)}>{tab === 'Impact' ? 'New impact report' : 'Log issue'}</Button></>} />
    <div className="fil-head">
      <Picker projects={projects} value={p.id} onPick={id => { setSel(null); onPick(id) }} />
      <dl><div><dt>Job name</dt><dd>{p.number} - {p.name}</dd></div><div><dt>Project manager</dt><dd>{p.pm}</dd></div><div><dt>General super</dt><dd><EditField key={p.id} value={head.superintendent} onSave={v => setHead({ superintendent: v })} /></dd></div></dl>
    </div>
    <div className="mo-filters">
      <Tabs value={tab} onChange={t => { setTab(t); setSel(null) }} items={[['SF & CW', 'SF & CW', count('SF & CW')], ['Doors', 'Doors', count('Doors')], ['Impact', 'Impact reports', reports.length]]} />
      {tab !== 'Impact' && <label className="ie-check"><input type="checkbox" checked={open} onChange={e => setOpen(e.target.checked)} /> Still waiting only</label>}
    </div>
    <div className="workorder-layout">
      {tab !== 'Impact' ? <section className="table-panel"><div className="table-title"><h2>{tab} issues</h2><span>{rows.length} shown. Click a row to edit it.</span></div><div className="table-wrap"><table className="fil-table"><thead><tr>
        <th>Person reporting</th><th>Type of issue</th><th>Part #</th>{sfcw && <><th>Qty</th><th>Length</th><th>Color</th></>}<th>Order #</th><th>Vendor</th><th>Method / date</th><th>Pictures</th><th>Description</th><th>Waiting for</th><th>Updates</th>
      </tr></thead><tbody>
        {rows.map(x => <tr key={x.id} className={sel === x.id ? 'selected-row' : ''} onClick={() => setSel(x.id)}>
          <td><strong>{x.reportedBy}</strong><small className="cell-sub">{x.number}</small></td><td>{x.type}</td><td><strong>{x.part}</strong></td>
          {sfcw && <><td>{x.qty ?? ''}</td><td>{x.length ?? ''}</td><td className="px-muted">{x.color ?? ''}</td></>}
          <td>{x.order}</td><td>{x.vendor}</td><td className="px-muted">{x.method} / {fmtDate(x.date, { month: 'numeric', day: 'numeric', year: '2-digit' })}</td>
          <td className="px-muted">{x.photos ? `${x.photos} photo${x.photos === 1 ? '' : 's'}` : x.pictures || 'None'}</td>
          <td className="pe-wrap fil-desc">{x.description}</td><td><Pill tone={waitTone(x.waitingFor)}>{x.waitingFor}</Pill></td><td className="pe-wrap fil-desc px-muted">{x.updates || 'None yet'}</td>
        </tr>)}
        {rows.length === 0 && <tr><td colSpan={sfcw ? 13 : 10} className="px-empty">{open ? 'Nothing waiting. Every issue on this tab is resolved.' : `No ${tab} issues logged for this job.`}</td></tr>}
      </tbody></table></div></section>
      : <section className="table-panel"><div className="table-title"><h2>Labor impact reports</h2><span>Extra labor caused by these issues, for back-charges.</span></div><div className="table-wrap"><table><thead><tr><th>Date</th><th>Contractor</th><th>Employees</th><th>Hours</th><th>Total impact cost</th></tr></thead><tbody>
        {reports.map(x => <tr key={x.id} className={sel === x.id ? 'selected-row' : ''} onClick={() => setSel(x.id)}><td><strong>{fmtDate(x.date)}</strong></td><td>{x.contractor}</td><td>{x.lines.map(l => l.name).join(', ')}</td><td>{x.lines.reduce((a, l) => a + l.hours, 0)} h</td><td><strong>{money(impactTotal(x))}</strong></td></tr>)}
        {reports.length === 0 && <tr><td colSpan={5} className="px-empty">No labor impact reports for this job.</td></tr>}
      </tbody></table></div></section>}

      {i && tab !== 'Impact' && <Aside title={`${i.part}, ${i.type}`} badge={<Pill tone={waitTone(i.waitingFor)}>{i.waitingFor}</Pill>} sub={`${i.number}, ${i.vendor}, order ${i.order}`} onClose={() => setSel(null)}>
        <Section title="Description"><EditField key={i.id + 'd'} multiline value={i.description} onSave={v => set(i.id, { description: v }, 'Description updated')} /></Section>
        <Section><dl className="px-kv fil-kv">
          <div><dt>Person reporting</dt><dd><EditField key={i.id + 'r'} value={i.reportedBy} onSave={v => set(i.id, { reportedBy: v }, 'Saved')} /></dd></div>
          <div><dt>Type of issue</dt><dd><EditField key={i.id + 't'} value={i.type} options={ISSUE_TYPES} onSave={v => set(i.id, { type: v }, 'Saved')} /></dd></div>
          <div><dt>Part #</dt><dd><EditField key={i.id + 'p'} value={i.part} onSave={v => set(i.id, { part: v }, 'Saved')} /></dd></div>
          {i.kind === 'SF & CW' && <><div><dt>Qty</dt><dd><EditField key={i.id + 'q'} type="number" value={String(i.qty ?? '')} onSave={v => set(i.id, { qty: Number(v) || undefined }, 'Saved')} /></dd></div>
            <div><dt>Length</dt><dd><EditField key={i.id + 'l'} value={i.length ?? ''} onSave={v => set(i.id, { length: v }, 'Saved')} /></dd></div>
            <div><dt>Color</dt><dd><EditField key={i.id + 'c'} value={i.color ?? ''} onSave={v => set(i.id, { color: v }, 'Saved')} /></dd></div></>}
          <div><dt>Order number</dt><dd><EditField key={i.id + 'o'} value={i.order} onSave={v => set(i.id, { order: v }, 'Saved')} /></dd></div>
          <div><dt>Vendor</dt><dd><EditField key={i.id + 'v'} value={i.vendor} onSave={v => set(i.id, { vendor: v }, 'Saved')} /></dd></div>
          <div><dt>Reported by</dt><dd><EditField key={i.id + 'm'} value={i.method} options={METHODS} onSave={v => set(i.id, { method: v }, 'Saved')} /></dd></div>
          <div><dt>Date reported</dt><dd><EditField key={i.id + 'dt'} type="date" value={i.date} onSave={v => set(i.id, { date: v }, 'Saved')} /></dd></div>
          <div><dt>Link to pictures</dt><dd><EditField key={i.id + 'pl'} value={i.pictures} onSave={v => set(i.id, { pictures: v }, 'Saved')} /></dd></div>
          <div><dt>Waiting for</dt><dd><EditField key={i.id + 'w'} value={i.waitingFor} options={WAITING} onSave={v => set(i.id, { waitingFor: v }, v === 'Resolved' ? `${i.number} resolved` : 'Saved')} /></dd></div>
        </dl></Section>
        <Section title="Updates">
          {i.updates ? <p className="px-text fil-updates">{i.updates}</p> : <p className="px-small">No updates yet.</p>}
          <div className="fil-note"><input value={note} placeholder="Add an update, then press Enter" onChange={e => setNote(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && note.trim()) { set(i.id, { updates: `${i.updates ? i.updates + '\n' : ''}${fmtDate(TODAY)}: ${note.trim()}` }, 'Update added'); setNote('') } }} /></div>
        </Section>
        <Section><div className="px-actions">{i.waitingFor !== 'Resolved' ? <Button icon="check" onClick={() => set(i.id, { waitingFor: 'Resolved' }, `${i.number} resolved`)}>Mark resolved</Button> : <Button secondary onClick={() => set(i.id, { waitingFor: 'Replacement material' }, `${i.number} reopened`)}>Reopen</Button>}<Button secondary onClick={() => goTo('projects:pictures')}>Pictures</Button></div></Section>
      </Aside>}

      {rep && tab === 'Impact' && <Aside title="Labor impact" badge={<strong>{money(impactTotal(rep))}</strong>} sub={`${rep.contractor}, ${fmtDate(rep.date, { month: 'short', day: 'numeric', year: 'numeric' })}`} onClose={() => setSel(null)}>
        <Section title="Employees"><table className="fil-impact"><thead><tr><th>Employee name</th><th>Rate</th><th>Hours</th><th>Amount</th></tr></thead><tbody>
          {rep.lines.map((l, n) => <tr key={n}><td>{n + 1}. {l.name}</td><td>{money(l.rate)}</td><td>{l.hours}</td><td>{money(l.rate * l.hours)}</td></tr>)}
          <tr className="fil-total"><td colSpan={3}>Total impact cost</td><td>{money(impactTotal(rep))}</td></tr>
        </tbody></table></Section>
        <Section title="Details for additional labor required"><EditField key={rep.id} multiline value={rep.details} onSave={v => setReports(all => all.map(x => (x.id === rep.id ? { ...x, details: v } : x)))} /></Section>
        <Section><KV rows={[['General superintendent', head.superintendent || 'Not set'], ['Project manager', p.pm]]} /></Section>
      </Aside>}
    </div>

    {adding && tab !== 'Impact' && <FormModal title={`Log a fabrication issue, ${tab}`} submitLabel="Log issue" onClose={() => setAdding(false)} onSubmit={v => {
      const n = `FIL-${pad(issues.length + 1)}`, fid = `fi${Date.now()}`;
      setIssues(all => [{ id: fid, number: n, kind: tab, reportedBy: v.reportedBy, type: v.type, part: v.part, qty: v.qty ? Number(v.qty) : undefined, length: v.length || undefined, color: v.color || undefined, order: v.order, vendor: v.vendor, method: v.method, date: v.date || TODAY, pictures: v.pictures, photos: 0, description: v.description, waitingFor: v.waitingFor, updates: '' }, ...all]);
      setSel(fid); setAdding(false); notify(`${n} logged`);
    }} fields={[
      { name: 'reportedBy', label: 'Person reporting', initial: 'Silvia', required: true }, { name: 'type', label: 'Type of issue', type: 'select', options: ISSUE_TYPES },
      { name: 'part', label: 'Part #', required: true }, ...(tab === 'SF & CW' ? [{ name: 'qty', label: 'Qty', type: 'number' as const }, { name: 'length', label: 'Length', placeholder: '290"' }, { name: 'color', label: 'Color', initial: p.color }] : []),
      { name: 'order', label: 'Order number' }, { name: 'vendor', label: 'Vendor', required: true }, { name: 'method', label: 'Method reported', type: 'select', options: METHODS }, { name: 'date', label: 'Date reported', type: 'date', initial: TODAY },
      { name: 'pictures', label: 'Link to pictures', full: true }, { name: 'description', label: 'Description', required: true, full: true }, { name: 'waitingFor', label: 'Waiting for', type: 'select', options: WAITING },
    ]} />}
    {adding && tab === 'Impact' && <FormModal title="New labor impact report" submitLabel="Save report" onClose={() => setAdding(false)} onSubmit={v => {
      const lines = [1, 2, 3].map(k => ({ name: v[`n${k}`], rate: Number(v[`r${k}`]) || 0, hours: Number(v[`h${k}`]) || 0 })).filter(l => l.name);
      const id = `imp${Date.now()}`; setReports(all => [{ id, contractor: v.contractor, date: v.date || TODAY, lines, details: v.details }, ...all]); setSel(id); setAdding(false); notify('Impact report saved');
    }} fields={[
      { name: 'contractor', label: 'Contractor', initial: p.gc, required: true }, { name: 'date', label: 'Date', type: 'date', initial: TODAY },
      ...[1, 2, 3].flatMap(k => [{ name: `n${k}`, label: `${k}. Employee name`, required: k === 1 }, { name: `r${k}`, label: 'Rate', type: 'number' as const }, { name: `h${k}`, label: 'Hours', type: 'number' as const }]),
      { name: 'details', label: 'Details for additional labor required', full: true },
    ]} />}
    {undo.node}
  </div>;
}
