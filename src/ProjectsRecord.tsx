// Projects laid out like Odoo's Project app, ported from the original 1CG Portal
// (src/components/projects/projects-app.tsx, src/lib/project-store.ts, components/odoo/odoo-kit.tsx).
//  - ProjectsKanban: project cards (favorite star, customer, tags, dates, status bubble, PM),
//    a list view, search, filters and group by stage.
//  - ProjectForm: control panel with pager, action buttons and clickable stage bar, smart buttons,
//    click-to-edit fields, notebook tabs (Fab schedule, Pricing, Labor budget, Team) and the chatter,
//    where every change is logged as old -> new.
import { FabSchedule } from './FabSchedule';
import { DoorSchedule, type DoorLine } from './DoorSchedule';
import { field, headerKey, ImportDialog, type ImportPlan, type SheetRow } from './SpreadsheetImport';
import { exportPlain } from './DataIO';
import { HoursLink, LaborEntries, useLabor, type LaborPick } from './Labor';
import { addDays, liveSeed, stampNow, TODAY, workday } from './today';
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, Icon } from './App';
import { people as basePeople } from './production-data';
import { releaseStatuses, seedProjects, type Contact, type Elevation, type Project, type ProjectStage, type ReleaseStatus, type Sequence } from './project-data';
import { ProjectFacade } from './Art';
import './ProjectsRecord.css';

/* ---------- store (same localStorage keys as the original) ---------- */

export type Health = 'On track' | 'At risk' | 'Off track' | 'On hold';
export const HEALTH: Health[] = ['On track', 'At risk', 'Off track', 'On hold'];
export const STAGES: ProjectStage[] = ['Bidding', 'Preconstruction', 'Fabrication', 'Installation', 'Closeout'];
export interface ChangeOrder { id: string; number: string; description: string; amount: number; status: 'Pending' | 'Approved' | 'Rejected'; date: string }
export interface PayApp { id: string; number: number; period: string; pctComplete: number; amount: number; status: 'Draft' | 'Submitted' | 'Paid' }
export interface ChatMsg { id: string; at: string; who: string; kind: 'note' | 'message' | 'tracking'; text: string }
/** Edits saved per project in `projects.record.<id>`. `sequences`, `fields`, `favorite`, `health` and `notes` are shared with the other Projects pages. */
export interface ProjectEdits {
  fields?: Partial<Project> & { superintendent?: string };
  favorite?: boolean;
  health?: Health;
  sequences?: Sequence[];
  doors?: DoorLine[];
  notes?: string[];
  changeOrders?: ChangeOrder[];
  payApps?: PayApp[];
  budget?: Record<string, number>;
  chatter?: ChatMsg[];
}
export const LABOR_RATE = 30; // $ per man-hour, Cam's labor budget handoff
export const RETAINAGE = 0.1;
const EVENT = 'projects-edits-change';
const key = (id: string) => `projects.record.${id}`;
const readEdits = (id: string): ProjectEdits => { try { return JSON.parse(localStorage.getItem(key(id)) || '{}') || {} } catch { return {} } };
const writeEdits = (id: string, fn: (e: ProjectEdits) => ProjectEdits) => { localStorage.setItem(key(id), JSON.stringify(fn(readEdits(id)))); window.dispatchEvent(new Event(EVENT)) };
const readExtra = (): Project[] => { try { return JSON.parse(localStorage.getItem('projects.extra.v1') || '[]') } catch { return [] } };
const now = stampNow;
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Re-render whenever any project edit is saved (from this page or another). */
function useEditsVersion() {
  const [v, setV] = useState(0);
  useEffect(() => { const bump = () => setV(x => x + 1); window.addEventListener(EVENT, bump); window.addEventListener('storage', bump); return () => { window.removeEventListener(EVENT, bump); window.removeEventListener('storage', bump) } }, []);
  return v;
}
export function useAllProjects() {
  const v = useEditsVersion();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => [...seedProjects, ...readExtra()], [v]);
}
const apply = (p: Project, e: ProjectEdits): Project => ({ ...p, ...e.fields, sequencesList: e.sequences || p.sequencesList });

function seedPricing(p: Project) {
  const h = hash(p.id);
  const changeOrders: ChangeOrder[] = [
    { id: `${p.id}-co1`, number: 'CO-001', description: 'Add 2 storefront openings at the main entry', amount: Math.round(p.contractValue * 0.012), status: 'Approved', date: '2026-09-18' },
    { id: `${p.id}-co2`, number: 'CO-002', description: 'Upgrade spandrel glass to shadow box', amount: Math.round(p.contractValue * 0.021), status: h % 2 ? 'Approved' : 'Pending', date: '2026-10-22' },
    { id: `${p.id}-co3`, number: 'CO-003', description: 'Credit: delete sunshades on the north elevation', amount: -Math.round(p.contractValue * 0.006), status: 'Pending', date: '2026-11-16' },
  ];
  const shipped = p.sequencesList.length ? p.sequencesList.filter(s => s.status === 'Shipped' || s.status === 'Installed').length / p.sequencesList.length : 0;
  const target = p.stage === 'Closeout' ? 1 : p.stage === 'Bidding' || p.stage === 'On hold' ? 0 : Math.max(0.1, shipped * 0.9 + 0.1);
  const months = ['Aug 2026', 'Sep 2026', 'Oct 2026', 'Nov 2026'];
  const payApps: PayApp[] = []; let prev = 0;
  months.forEach((m, i) => { const pct = Math.round(target * ((i + 1) / months.length) * 100); if (pct <= prev) return; payApps.push({ id: `${p.id}-pa${i + 1}`, number: payApps.length + 1, period: m, pctComplete: pct, amount: Math.round((p.contractValue * (pct - prev)) / 100), status: i < months.length - 1 ? 'Paid' : 'Submitted' }); prev = pct });
  return { changeOrders, payApps };
}
// Odoo's cost codes, with a demo share of the hours for each.
const DEPTS: [string, string, number][] = [['1001', 'Fabrication 1001', 0.86], ['1004', 'Door Fabrication 1004', 0.08], ['1005', 'Custom Metal 1005', 0], ['1092', 'Sheet Metal Fabrication 1092', 0], ['1093', 'Panel Fabrication 1093', 0], ['1094', 'Panel Crating 1094', 0], ['MISC', 'Miscellaneous', 0.06]];
/** Labor budget by cost code (job.budget.line), sized from the contract like the original workflow mock. */
function seedBudget(p: Project) {
  const notStarted = p.stage === 'Bidding' || p.stage === 'On hold', closed = p.stage === 'Closeout';
  const total = Math.round(p.contractValue / 700);
  const delivered = p.sequencesList.filter(s => ['Shipped', 'Installed'].includes(s.status)).length;
  const progress = closed ? 1 : notStarted ? 0 : delivered / Math.max(1, p.sequencesList.length) + 0.12;
  return DEPTS.map(([code, dept, share], i) => { const b = Math.round(total * share), drift = closed ? [0.97, 1.03, 1, 1, 1, 1, 0.95][i] : 1; return { code, dept, budget: b, actual: Math.round(b * Math.min(1, progress) * drift) } });
}

/** The project with the user's edits applied, plus everything the record needs. */
export function useProjectRecord(id: string) {
  useEditsVersion();
  const base = [...seedProjects, ...readExtra()].find(p => p.id === id);
  if (!base) return null;
  const edits = readEdits(id);
  const project = apply(base, edits);
  const seeded = seedPricing(base);
  const changeOrders = edits.changeOrders ?? seeded.changeOrders;
  const payApps = edits.payApps ?? seeded.payApps;
  const budget = seedBudget(base).map(b => ({ ...b, budget: edits.budget?.[b.code] ?? b.budget }));
  const health: Health = edits.health ?? (project.stage === 'On hold' ? 'On hold' : budget.some(b => b.actual > b.budget) ? 'At risk' : 'On track');
  const log = (text: string, kind: ChatMsg['kind'] = 'tracking'): ChatMsg => ({ id: `m${Date.now()}${Math.floor(Math.random() * 999)}`, at: now(), who: 'Anthony', kind, text });
  /** Save a change and record it in the history like Odoo field tracking. */
  const update = (fn: (e: ProjectEdits) => ProjectEdits, note?: string) => writeEdits(id, e => { const next = fn(e); return note ? { ...next, chatter: [log(note), ...(next.chatter ?? [])] } : next });
  const post = (text: string, kind: 'note' | 'message') => writeEdits(id, e => ({ ...e, chatter: [log(text, kind), ...(e.chatter ?? [])] }));
  return { project, edits, changeOrders, payApps, budget, health, update, post, chatter: edits.chatter ?? [] };
}
export type ProjectRecord = NonNullable<ReturnType<typeof useProjectRecord>>;

/* ---------- helpers ---------- */

const PEOPLE = [...new Set(['Tasha Greene', 'Cameron', ...basePeople.map(p => p.name)])];
const initials = (name: string) => name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
export const money = (n: number, compact = false) => compact && Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const fmt = (iso: string, o: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }) => (iso ? new Date(iso + 'T12:00:00').toLocaleDateString('en-US', o) : '');
const HEALTH_CLS: Record<Health, string> = { 'On track': 'green', 'At risk': 'amber', 'Off track': 'red', 'On hold': 'gray' };
const REL_CLS: Record<ReleaseStatus, string> = { 'Not released': 'gray', 'Fab sheets in review': 'violet', Released: 'blue', 'In production': 'amber', Shipped: 'green', Installed: 'dark' };
const floorsOf = (p: Project) => p.sequencesList.map(s => (s.status === 'Shipped' || s.status === 'Installed' ? 'done' : s.status === 'In production' ? 'active' : 'todo') as 'done' | 'active' | 'todo');
function notify(message: string) { window.dispatchEvent(new CustomEvent('portal-notify', { detail: message })) }
import { celebrate } from './LiveShop';
/** Ask the app shell to go to another app (handled in App.tsx). */
function goTo(target: string) { window.dispatchEvent(new CustomEvent('portal-navigate', { detail: target })) }

/** One floor per sequence: dark = shipped, red = in production, light = not yet (the original ProjectFacade). */
function Building({ seed, floors, height = 92, title }: { seed: string; floors: ('done' | 'active' | 'todo')[]; height?: number; title?: string }) {
  return <ProjectFacade seed={seed} floors={floors} title={title} className={height > 100 ? 'pr-art-fig' : 'pr-art-card'} />;
}

/* ---------- Odoo kit (control panel, status bar, smart buttons, notebook, field, chatter) ---------- */

function ControlPanel({ crumbs, onNew, newLabel = 'New', pager, views, search }: { crumbs: { label: string; onClick?: () => void }[]; onNew?: () => void; newLabel?: string; pager?: { index: number; total: number; prev: () => void; next: () => void }; views?: { value: 'kanban' | 'list'; onChange: (v: 'kanban' | 'list') => void }; search?: ReactNode }) {
  return <div className="pr-cp">
    <div className="pr-cp-left">{onNew && <Button onClick={onNew}>{newLabel}</Button>}<nav className="pr-crumbs">{crumbs.map((c, i) => <Fragment key={i}>{i > 0 && <span>/</span>}{c.onClick ? <button onClick={c.onClick}>{c.label}</button> : <strong>{c.label}</strong>}</Fragment>)}</nav></div>
    {search && <div className="pr-cp-search">{search}</div>}
    <div className="pr-cp-right">{pager && <span className="pr-pager"><span>{pager.index} / {pager.total}</span><button onClick={pager.prev} aria-label="Previous record">‹</button><button onClick={pager.next} aria-label="Next record">›</button></span>}
      {views && <span className="pr-views"><button className={views.value === 'kanban' ? 'active' : ''} onClick={() => views.onChange('kanban')} aria-label="Kanban view" title="Kanban"><Icon name="grid" size={15} /></button><button className={views.value === 'list' ? 'active' : ''} onClick={() => views.onChange('list')} aria-label="List view" title="List"><Icon name="menu" size={15} /></button></span>}</div>
  </div>;
}
function StatusBar<T extends string>({ stages, value, onChange }: { stages: T[]; value: T; onChange?: (s: T) => void }) {
  const at = stages.indexOf(value);
  return <ol className="pr-statusbar">{stages.map((s, i) => <li key={s}><button type="button" disabled={!onChange} onClick={() => onChange?.(s)} className={s === value ? 'current' : i < at ? 'done' : ''}>{s}</button></li>)}</ol>;
}
function SmartButton({ icon, value, label, onClick }: { icon: Parameters<typeof Icon>[0]['name']; value: ReactNode; label: string; onClick?: () => void }) {
  return <button className="pr-smart" onClick={onClick}><Icon name={icon} size={18} /><span><b>{value}</b><small>{label}</small></span></button>;
}
function Notebook<T extends string>({ tabs, value, onChange }: { tabs: [T, string, number?][]; value: T; onChange: (t: T) => void }) {
  return <div className="pr-notebook" role="tablist">{tabs.map(([k, l, n]) => <button key={k} role="tab" aria-selected={value === k} className={value === k ? 'active' : ''} onClick={() => onChange(k)}>{l}{n !== undefined && <span>{n}</span>}</button>)}</div>;
}
/** Odoo form field row: label on the left, value on the right. Click the value to edit it. */
function Field({ label, value, onSave, type = 'text', options, display }: { label: string; value: string; onSave?: (v: string) => void; type?: 'text' | 'date' | 'select' | 'number'; options?: string[]; display?: ReactNode }) {
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState(value);
  const commit = (v = draft) => { setEditing(false); if (v !== value) onSave?.(v) };
  return <div className="pr-field"><span>{label}</span>
    {editing && onSave ? (type === 'select' ? <select autoFocus value={draft} onChange={e => commit(e.target.value)} onBlur={() => commit()}>{options!.map(o => <option key={o}>{o}</option>)}</select>
      : <input autoFocus type={type} value={draft} onChange={e => setDraft(e.target.value)} onBlur={() => commit()} onKeyDown={e => (e.key === 'Enter' ? commit() : e.key === 'Escape' && setEditing(false))} />)
      : <button type="button" disabled={!onSave} title={onSave ? 'Click to edit' : undefined} onClick={() => { setDraft(value); setEditing(true) }}>{display ?? (value || <span className="pr-muted">Not set</span>)}</button>}
  </div>;
}
function Chatter({ messages, onPost, followers = 3, attachments = 0 }: { messages: ChatMsg[]; onPost: (text: string, kind: 'note' | 'message') => void; followers?: number; attachments?: number }) {
  const [mode, setMode] = useState<null | 'note' | 'message'>(null), [text, setText] = useState('');
  const send = () => { if (!text.trim() || !mode) return; onPost(text.trim(), mode); setText(''); setMode(null) };
  const when = (at: string) => { const d = new Date(at + ':00'); return at.slice(0, 10) === TODAY ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) };
  return <aside className="pr-chatter">
    <div className="pr-chatter-bar"><button className={mode === 'message' ? 'active' : ''} onClick={() => setMode(mode === 'message' ? null : 'message')}>Send message</button><button className={mode === 'note' ? 'active' : ''} onClick={() => setMode(mode === 'note' ? null : 'note')}>Log note</button><span className="pr-chatter-meta"><span title="Attachments"><Icon name="file" size={14} /> {attachments}</span><span title="Followers"><Icon name="users" size={14} /> {followers}</span></span></div>
    {mode && <div className="pr-chatter-compose"><textarea autoFocus rows={3} value={text} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && send()} placeholder={mode === 'note' ? 'Log an internal note...' : 'Send a message to followers...'} /><div><Button disabled={!text.trim()} onClick={send}>{mode === 'note' ? 'Log' : 'Send'}</Button><small>Ctrl + Enter</small></div></div>}
    <ol className="pr-chatter-list">{messages.length === 0 && <li className="pr-muted">No messages yet. Changes you make on this record are logged here.</li>}
      {messages.map(m => <li key={m.id}><span className="avatar">{initials(m.who)}</span><div><div className="pr-chatter-head"><strong>{m.who}</strong><small>{when(m.at)}</small>{m.kind === 'note' && <small>Note</small>}</div><p className={m.kind}>{m.text}</p></div></li>)}</ol>
  </aside>;
}

/** A small modal form (the original's openForm). */
type FormField = { name: string; label: string; type?: 'text' | 'number' | 'date' | 'select' | 'email' | 'tel'; options?: string[]; initial?: string | number; required?: boolean; placeholder?: string; help?: string; full?: boolean };
export function FormModal({ title, description, submitLabel, fields, onClose, onSubmit }: { title: string; description?: string; submitLabel: string; fields: FormField[]; onClose: () => void; onSubmit: (v: Record<string, string>) => void }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(f => [f.name, String(f.initial ?? (f.type === 'select' ? f.options?.[0] ?? '' : ''))])));
  const missing = fields.some(f => f.required && !v[f.name]?.trim());
  return <div className="overlay" onMouseDown={onClose}><div className="modal pr-modal" onMouseDown={e => e.stopPropagation()}>
    <div className="modal-head"><div><span>CREATE</span><h2>{title}</h2></div><button onClick={onClose}><Icon name="close" /></button></div>
    {description && <p className="pr-modal-desc">{description}</p>}
    <div className="form pr-form">{fields.map(f => <label key={f.name} className={f.full ? 'pr-full' : ''}><span>{f.label}{f.required ? ' *' : ''}</span>
      {f.type === 'select' ? <select value={v[f.name]} onChange={e => setV({ ...v, [f.name]: e.target.value })}>{f.options!.map(o => <option key={o}>{o}</option>)}</select>
        : <input type={f.type || 'text'} value={v[f.name]} placeholder={f.placeholder} onChange={e => setV({ ...v, [f.name]: e.target.value })} />}{f.help && <small className="pr-muted">{f.help}</small>}</label>)}</div>
    <div className="modal-actions"><Button secondary onClick={onClose}>Cancel</Button><Button disabled={missing} onClick={() => onSubmit(v)}>{submitLabel}</Button></div>
  </div></div>;
}

/* ======================================================================
   Kanban / list of projects
   ====================================================================== */

const FILTERS = ['Favorites', 'Active', 'Bidding', 'Closeout'] as const;
type FilterKey = (typeof FILTERS)[number];

export function ProjectsKanban({ onOpen }: { onOpen: (id: string) => void }) {
  const all = useAllProjects();
  const [view, setViewState] = useState<'kanban' | 'list'>(() => (localStorage.getItem('projects.view.v1')?.includes('kanban') ? 'kanban' : 'list'));
  const setView = (v: 'kanban' | 'list') => { setViewState(v); localStorage.setItem('projects.view.v1', JSON.stringify(v)) };
  const [q, setQ] = useState(''), [filters, setFilters] = useState<FilterKey[]>([]), [groupByStage, setGroupByStage] = useState(false), [menu, setMenu] = useState(false), [creating, setCreating] = useState(false);
  const rows = all.map(base => { const e = readEdits(base.id), p = apply(base, e); return { p, fav: !!e.favorite, health: (e.health ?? (p.stage === 'On hold' ? 'On hold' : 'On track')) as Health } })
    .filter(({ p, fav }) => {
      if (q && !`${p.number} ${p.name} ${p.gc} ${p.pm}`.toLowerCase().includes(q.toLowerCase())) return false;
      if (filters.includes('Favorites') && !fav) return false;
      const sf = filters.filter(f => f !== 'Favorites');
      if (sf.length && !sf.some(f => (f === 'Active' ? ['Fabrication', 'Installation', 'Preconstruction'].includes(p.stage) : p.stage === f))) return false;
      return true;
    }).sort((a, b) => Number(b.fav) - Number(a.fav) || a.p.number.localeCompare(b.p.number));
  const toggle = (f: FilterKey) => setFilters(fs => (fs.includes(f) ? fs.filter(x => x !== f) : [...fs, f]));
  const facets = [...filters, ...(groupByStage ? ['Group by: Stage'] : [])];
  const write = writeEdits;
  const create = (v: Record<string, string>) => {
    const id = `px${Date.now()}`;
    const np: Project = { ...seedProjects[0], id, number: v.number.toUpperCase(), name: v.name, gc: v.gc, color: v.color || 'TBD', pm: v.pm, stage: v.stage as ProjectStage, address: v.address, architect: v.architect, owner: v.owner, contractValue: Number(v.contract) || 0, start: v.start, finish: v.finish, systems: v.systems ? v.systems.split(',').map(s => s.trim()).filter(Boolean) : ['Storefront'], sequencesList: [], documents: { id: `${id}-root`, name: `${v.number} ${v.name}`, folders: [], files: [] }, contacts: [], companies: [] };
    localStorage.setItem('projects.extra.v1', JSON.stringify([...readExtra(), np])); window.dispatchEvent(new Event(EVENT));
    setCreating(false); celebrate(`${np.number} created`); onOpen(id);
  };

  return <div className="pr-app">
    <ControlPanel crumbs={[{ label: 'Projects' }]} onNew={() => setCreating(true)} views={{ value: view, onChange: setView }} search={
      <div className="pr-search"><Icon name="search" size={14} />{facets.map(f => <span key={f} className="pr-facet">{f}<button aria-label={`Remove ${f}`} onClick={() => (f.startsWith('Group by') ? setGroupByStage(false) : toggle(f as FilterKey))}>×</button></span>)}
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search projects, job numbers, customers..." />
        <span className="pr-search-menu"><button onClick={() => setMenu(m => !m)} aria-label="Filters and grouping"><Icon name="filter" size={14} /></button>
          {menu && <div className="pr-dropdown" onMouseLeave={() => setMenu(false)}><div><h4>Filters</h4>{FILTERS.map(f => <label key={f}><input type="checkbox" checked={filters.includes(f)} onChange={() => toggle(f)} />{f === 'Active' ? 'Active (precon, fab, install)' : f}</label>)}</div><div><h4>Group by</h4><label><input type="checkbox" checked={groupByStage} onChange={() => setGroupByStage(g => !g)} />Stage</label></div></div>}</span>
      </div>} />
    <div className="pr-body">
      {view === 'list' ? <ProjectListTable rows={rows} onOpen={onOpen} onFav={id => write(id, e => ({ ...e, favorite: !e.favorite }))} />
        : groupByStage ? <div className="pr-columns">{[...STAGES, 'On hold' as const].map(s => { const col = rows.filter(r => r.p.stage === s); return <section key={s}><h2>{s} <span>{col.length}</span></h2><div className="pr-col-cards">{col.map(r => <ProjectCard key={r.p.id} {...r} onOpen={onOpen} />)}</div></section> })}</div>
          : <div className="pr-grid">{rows.map(r => <ProjectCard key={r.p.id} {...r} onOpen={onOpen} />)}</div>}
      {rows.length === 0 && <p className="pr-empty">No projects match. Remove a filter or change the search.</p>}
    </div>
    {creating && <FormModal title="New project" description="Usually created from the won bid. You can fill in the rest on the project page." submitLabel="Create project" onClose={() => setCreating(false)} onSubmit={create} fields={[
      { name: 'number', label: 'Job number', required: true, placeholder: 'L01650' }, { name: 'stage', label: 'Stage', type: 'select', options: ['Preconstruction', 'Bidding', 'Fabrication'] },
      { name: 'name', label: 'Project name', required: true, placeholder: 'Duke Health Tower', full: true },
      { name: 'gc', label: 'Customer (GC)', required: true }, { name: 'pm', label: 'Project manager', type: 'select', options: PEOPLE, initial: 'Tasha Greene' },
      { name: 'address', label: 'Jobsite address', full: true },
      { name: 'architect', label: 'Architect' }, { name: 'owner', label: 'Owner' },
      { name: 'start', label: 'Start date', type: 'date', initial: TODAY }, { name: 'finish', label: 'Finish date', type: 'date', initial: addDays(TODAY, 270) },
      { name: 'contract', label: 'Contract value ($)', type: 'number', required: true }, { name: 'color', label: 'Color / finish', placeholder: 'Clear anodized' },
      { name: 'systems', label: 'Systems', placeholder: 'Curtain wall, Storefront', help: 'Separate with commas.', full: true },
    ]} />}
  </div>;
}

function ProjectCard({ p, fav, health, onOpen }: { p: Project; fav: boolean; health: Health; onOpen: (id: string) => void }) {
  const [menu, setMenu] = useState(false);
  const mos = p.sequencesList.reduce((a, s) => a + s.mos.length, 0);
  return <article className="pr-card" tabIndex={0} onClick={() => onOpen(p.id)} onKeyDown={e => e.key === 'Enter' && onOpen(p.id)}>
    <div className="pr-card-art"><Building seed={p.id} floors={floorsOf(p)} title={`${p.sequencesList.length} sequences, one floor each. Dark = shipped, red = in production.`} /></div>
    <div className="pr-card-head"><button className={`pr-star ${fav ? 'on' : ''}`} aria-label={fav ? 'Remove from favorites' : 'Add to favorites'} onClick={e => { e.stopPropagation(); writeEdits(p.id, x => ({ ...x, favorite: !x.favorite })) }}>{fav ? '★' : '☆'}</button><div><h3>{p.name}</h3><p>{p.gc}</p></div></div>
    <div className="pr-tags"><span className="pr-tag dark">{p.number}</span>{p.systems.map(s => <span key={s} className="pr-tag">{s}</span>)}</div>
    <dl className="pr-card-meta"><div><Icon name="clock" size={13} />{fmt(p.start, { month: 'short', day: 'numeric' })} to {fmt(p.finish)}</div><div><span><b>{p.sequencesList.length}</b> sequences</span><span><b>{mos}</b> MOs</span></div></dl>
    <footer><span className="pr-health-wrap"><button className="pr-health" title="Change the project status" onClick={e => { e.stopPropagation(); setMenu(m => !m) }}><span className={`pr-dot ${HEALTH_CLS[health]}`} /><span>{health}<span className="pr-muted">, {p.stage}</span></span></button>
      {menu && <ul className="pr-health-menu" onMouseLeave={() => setMenu(false)}>{HEALTH.map(h => <li key={h}><button onClick={e => { e.stopPropagation(); writeEdits(p.id, x => ({ ...x, health: h })); setMenu(false) }}><span className={`pr-dot ${HEALTH_CLS[h]}`} />{h}</button></li>)}</ul>}</span>
      <span className="avatar small" title={`Project manager: ${p.pm}`}>{initials(p.pm)}</span></footer>
  </article>;
}

function ProjectListTable({ rows, onOpen, onFav }: { rows: { p: Project; fav: boolean; health: Health }[]; onOpen: (id: string) => void; onFav: (id: string) => void }) {
  return <section className="table-panel"><div className="table-wrap"><table className="pr-list"><thead><tr><th /><th aria-label="Building" /><th>Project</th><th>Shipped</th><th>Job #</th><th>Customer</th><th>Project manager</th><th>Start</th><th>End</th><th>Stage</th><th>Status</th><th className="pr-right">Contract</th></tr></thead><tbody>
    {rows.map(({ p, fav, health }) => { const f = floorsOf(p), shipped = f.filter(x => x === 'done').length, making = f.filter(x => x === 'active').length; return <tr key={p.id} onClick={() => onOpen(p.id)}><td><button className={`pr-star ${fav ? 'on' : ''}`} aria-label="Favorite" onClick={e => { e.stopPropagation(); onFav(p.id) }}>{fav ? '★' : '☆'}</button></td><td className="pr-thumb">{f.length ? <Building seed={p.id} floors={f} title={`${f.length} sequences. Dark = shipped, red = in production.`} /> : null}</td><td><strong>{p.name}</strong></td>
      <td className="pr-ship">{f.length ? <><i><b style={{ width: `${shipped / f.length * 100}%` }} /><em style={{ width: `${making / f.length * 100}%` }} /></i><small>{shipped} of {f.length} seq{making ? `, ${making} in shop` : ''}</small></> : <small className="pr-muted">No sequences yet</small>}</td><td>{p.number}</td><td>{p.gc}</td><td>{p.pm}</td><td>{fmt(p.start)}</td><td>{fmt(p.finish)}</td><td>{p.stage}</td><td><span className="pr-inline"><span className={`pr-dot ${HEALTH_CLS[health]}`} />{health}</span></td><td className="pr-right">{money(p.contractValue)}</td></tr> })}
  </tbody></table></div></section>;
}

/* ======================================================================
   Project record (form view)
   ====================================================================== */

type Tab = 'schedule' | 'doors' | 'pricing' | 'budget' | 'team';

export function ProjectForm({ id, onOpen, onBack, onView }: { id: string; onOpen: (id: string) => void; onBack: () => void; onView: (v: 'workflow' | 'documents' | 'schedule' | 'live') => void }) {
  const rec = useProjectRecord(id);
  const all = useAllProjects();
  const [tab, setTabState] = useState<Tab>(() => { try { return JSON.parse(localStorage.getItem('projects.form.tab.v1') || '"schedule"') } catch { return 'schedule' } });
  const setTab = (t: Tab) => { setTabState(t); localStorage.setItem('projects.form.tab.v1', JSON.stringify(t)) };
  if (!rec) return <p className="pr-empty">Project not found.</p>;
  const { project: p, update, health } = rec;
  const idx = all.findIndex(x => x.id === id);
  const go = (i: number) => onOpen(all[(i + all.length) % all.length].id);
  const set = (k: keyof Project, label: string) => (v: string) => update(e => ({ ...e, fields: { ...e.fields, [k]: v } }), `${label}: ${String(p[k] ?? '')} → ${v}`);
  const elevs = p.sequencesList.flatMap(s => s.elevations), mos = p.sequencesList.flatMap(s => s.mos);
  const revised = p.contractValue + rec.changeOrders.filter(c => c.status === 'Approved').reduce((a, c) => a + c.amount, 0);
  const budgetH = rec.budget.reduce((a, b) => a + b.budget, 0), burnedH = rec.budget.reduce((a, b) => a + b.actual, 0);
  const shopLead = rec.edits.fields?.superintendent ?? 'Luis Ortega';
  const team = [...p.contacts, ...readStored<Contact[]>(`projects.contacts.${p.id}`, [])];

  return <div className="pr-app">
    <ControlPanel crumbs={[{ label: 'Projects', onClick: onBack }, { label: `${p.number} ${p.name}` }]} pager={{ index: idx + 1, total: all.length, prev: () => go(idx - 1), next: () => go(idx + 1) }} />
    <div className="pr-actions"><div className="pr-actions-left"><Button onClick={() => goTo('production:new')}>New MO</Button><Button secondary onClick={() => onView('workflow')}>Workflow</Button>
      <select className="pr-select" aria-label="Project status" value={health} onChange={e => update(x => ({ ...x, health: e.target.value as Health }), `Status: ${health} → ${e.target.value}`)}>{HEALTH.map(h => <option key={h}>{h}</option>)}</select></div>
      <StatusBar stages={STAGES} value={STAGES.includes(p.stage) ? p.stage : 'Fabrication'} onChange={s => update(e => ({ ...e, fields: { ...e.fields, stage: s } }), `Stage: ${p.stage} → ${s}`)} /></div>
    <div className="pr-form-layout">
      <div className="pr-sheet-wrap"><div className="pr-sheet">
        <div className="pr-smarts">
          <SmartButton icon="boxes" value={p.sequencesList.length} label="Sequences" onClick={() => setTab('schedule')} />
          <SmartButton icon="file" value={`${elevs.filter(e => e.fabSheet).length} / ${elevs.length}`} label="Fab sheets in" onClick={() => setTab('schedule')} />
          <SmartButton icon="factory" value={mos.length} label="Manufacturing orders" onClick={() => goTo('production:orders')} />
          <SmartButton icon="briefcase" value={money(revised, true)} label="Revised contract" onClick={() => setTab('pricing')} />
          <SmartButton icon="clock" value={`${Math.round(burnedH)} / ${Math.round(budgetH)} h`} label="Labor hours used" onClick={() => setTab('budget')} />
          <SmartButton icon="file" value="Files" label="Documents" onClick={() => onView('documents')} />
        </div>
        <div className="pr-sheet-head">
          <div><div className="pr-muted">Project {p.number}</div><InlineTitle value={p.name} onSave={set('name', 'Name')} /><div className="pr-inline pr-muted"><span className={`pr-dot ${HEALTH_CLS[health]}`} />{health}, {p.stage}</div></div>
          <figure className="pr-figure"><Building seed={p.id} floors={floorsOf(p)} height={112} title="One floor per sequence" /><figcaption>{p.sequencesList.filter(s => s.status === 'Shipped' || s.status === 'Installed').length} of {p.sequencesList.length} sequences shipped. Each floor is a sequence.</figcaption></figure>
        </div>
        <div className="pr-fields">
          <div><Field label="Customer (GC)" value={p.gc} onSave={set('gc', 'Customer')} /><Field label="Architect" value={p.architect} onSave={set('architect', 'Architect')} /><Field label="Owner" value={p.owner} onSave={set('owner', 'Owner')} /><Field label="Address" value={p.address} onSave={set('address', 'Address')} /><Field label="Color / finish" value={p.color} onSave={set('color', 'Color / finish')} /></div>
          <div><Field label="Project manager" type="select" options={PEOPLE} value={p.pm} onSave={set('pm', 'Project manager')} /><Field label="Shop lead" type="select" options={PEOPLE} value={shopLead} onSave={v => update(e => ({ ...e, fields: { ...e.fields, superintendent: v } }), `Shop lead: ${shopLead} → ${v}`)} /><Field label="Start date" type="date" value={p.start} display={fmt(p.start)} onSave={set('start', 'Start date')} /><Field label="Finish date" type="date" value={p.finish} display={fmt(p.finish)} onSave={set('finish', 'Finish date')} /><Field label="Systems" value={p.systems.join(', ')} /></div>
        </div>
        <div className="pr-pad"><Notebook value={tab} onChange={setTab} tabs={[['schedule', 'Fab schedule', p.sequencesList.reduce((a, s) => a + s.elevations.length, 0)], ['doors', 'Door tracker', rec.edits.doors?.length ?? 0], ['pricing', 'Pricing'], ['budget', 'Labor budget'], ['team', 'Team', team.length]]} /></div>
        <div className="pr-pad pr-tab">{tab === 'schedule' && <FabSchedule rec={rec} />}{tab === 'doors' && <DoorSchedule rec={rec} />}{tab === 'pricing' && <Pricing rec={rec} revised={revised} />}{tab === 'budget' && <LaborBudget rec={rec} />}{tab === 'team' && <Team p={p} />}</div>
      </div></div>
      <Chatter messages={[...rec.chatter, ...(rec.edits.notes ?? []).map((n, i) => ({ id: `n${i}`, at: '2026-11-24T08:00', who: 'Anthony', kind: 'note' as const, text: n })), { id: 'seed1', at: liveSeed('2026-11-20T09:12'), who: p.pm, kind: 'message', text: `Sequence schedule for ${p.name} updated after the coordination meeting.` }, { id: 'seed0', at: liveSeed('2026-11-18T14:30'), who: 'Cameron', kind: 'note', text: 'Labor budget issued. Watch Assembly hours on the curtain wall sequences.' }]} onPost={(t, k) => rec.post(t, k)} followers={team.length} attachments={12} />
    </div>
  </div>;
}
function readStored<T>(k: string, f: T): T { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? f } catch { return f } }

function InlineTitle({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [edit, setEdit] = useState(false), [v, setV] = useState(value);
  return edit ? <input className="pr-title-input" autoFocus value={v} onChange={e => setV(e.target.value)} onBlur={() => { setEdit(false); if (v.trim() && v !== value) onSave(v.trim()) }} onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
    : <button className="pr-title" title="Click to rename" onClick={() => { setV(value); setEdit(true) }}>{value}</button>;
}

/* ---------- Fab schedule tab (fab.sequence.line) ---------- */

// One list for the whole job: FabSchedule.tsx.

/** Files attached to a sequence or elevation: upload, list, open in a new tab. Stored in localStorage as data URLs. */
export function FilesButton({ storeKey, title }: { storeKey: string; title: string }) {
  const [files, setFiles] = useState<{ name: string; url: string }[]>(() => readStored(storeKey, []));
  const [open, setOpen] = useState(false);
  const save = (next: { name: string; url: string }[]) => { setFiles(next); try { localStorage.setItem(storeKey, JSON.stringify(next)) } catch { notify('That file is too big to keep in this demo.') } };
  const add = () => { const input = document.createElement('input'); input.type = 'file'; input.accept = '.pdf,image/*'; input.multiple = true; input.onchange = () => { [...(input.files || [])].forEach(f => { const r = new FileReader(); r.onload = () => save([...readStored<{ name: string; url: string }[]>(storeKey, []), { name: f.name, url: String(r.result) }]); r.readAsDataURL(f) }) }; input.click() };
  const view = (f: { name: string; url: string }) => { const w = window.open(); if (w) w.document.write(`<title>${f.name}</title><iframe src="${f.url}" style="border:0;position:fixed;inset:0;width:100%;height:100%"></iframe>`) };
  return <span className="pr-files"><button className="pr-link" title={title} onClick={() => (files.length ? setOpen(o => !o) : add())}>{files.length ? `${files.length} file${files.length === 1 ? '' : 's'}` : 'Add'}</button>
    {open && <div className="pr-files-pop" onMouseLeave={() => setOpen(false)}><strong>{title}</strong>{files.map((f, i) => <div key={i}><button className="pr-link" onClick={() => view(f)}>{f.name}</button><button aria-label={`Remove ${f.name}`} onClick={() => save(files.filter((_, j) => j !== i))}>×</button></div>)}<button className="pr-link" onClick={add}>+ Add files</button></div>}</span>;
}

/* ---------- Pricing tab ---------- */

function Pricing({ rec, revised }: { rec: ProjectRecord; revised: number }) {
  const p = rec.project, cos = rec.changeOrders, apps = rec.payApps;
  const approved = cos.filter(c => c.status === 'Approved').reduce((a, c) => a + c.amount, 0), pending = cos.filter(c => c.status === 'Pending').reduce((a, c) => a + c.amount, 0);
  const lastPct = apps.at(-1)?.pctComplete ?? 0, billed = apps.reduce((a, x) => a + x.amount, 0), retainage = Math.round(billed * RETAINAGE);
  const laborBudget$ = rec.budget.reduce((a, b) => a + b.budget, 0) * LABOR_RATE, laborSpent$ = rec.budget.reduce((a, b) => a + b.actual, 0) * LABOR_RATE;
  const material$ = Math.round(revised * 0.45), field$ = Math.round(revised * 0.3), margin = revised - material$ - laborBudget$ - field$;
  const setCOs = (fn: (c: ChangeOrder[]) => ChangeOrder[], note: string) => rec.update(e => ({ ...e, changeOrders: fn(e.changeOrders ?? cos) }), note);
  const setApps = (fn: (a: PayApp[]) => PayApp[], note: string) => rec.update(e => ({ ...e, payApps: fn(e.payApps ?? apps) }), note);
  const [newCO, setNewCO] = useState<{ description: string; amount: string } | null>(null), [newPct, setNewPct] = useState<string | null>(null);
  return <div className="pr-stack">
    <section className="pr-money"><div><h3>Where the money stands</h3><p className="pr-muted">{Math.round(lastPct)}% of the work is billed. {pending ? `Pending change orders (${money(pending)} net) are not counted until they are approved. ` : ''}{margin >= 0 ? `Expected margin is ${money(margin)} (${Math.round((margin / revised) * 100)}%).` : `The job is expected to lose ${money(-margin)}.`}</p>
      <div className="pr-bar" title={`${Math.round(lastPct)}% billed`}><i style={{ width: `${Math.min(100, lastPct)}%` }} /></div><div className="pr-bar-legend"><span>Billed {money(billed)}</span><span>Revised contract {money(revised)}</span></div></div>
      <dl className="pr-totals">{([['Original contract', money(p.contractValue)], ['Approved change orders', money(approved)], ['Revised contract', money(revised), true], ['Billed to date', money(billed)], [`Retainage held (${RETAINAGE * 100}%)`, money(retainage)], ['Left to bill', money(revised - billed), true]] as [string, string, boolean?][]).map(([k, v, s]) => <div key={k} className={s ? 'strong' : ''}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>
    <section><div className="pr-section-head"><h3>Change orders</h3><span className="pr-muted">Only approved change orders count toward the contract.</span></div>
      <div className="pr-table"><table><thead><tr><th>Number</th><th>Description</th><th>Date</th><th className="pr-right">Amount</th><th>Status</th><th /></tr></thead><tbody>
        {cos.map(c => <tr key={c.id}><td><strong>{c.number}</strong></td><td>{c.description}</td><td className="pr-muted">{fmt(c.date, { month: 'short', day: 'numeric' })}</td><td className={`pr-right ${c.amount < 0 ? 'pr-neg' : ''}`}>{money(c.amount)}</td>
          <td><select className={`pr-select ${c.status === 'Approved' ? 'pr-pos' : c.status === 'Rejected' ? 'pr-neg' : 'pr-warn'}`} value={c.status} onChange={e => setCOs(all => all.map(x => (x.id === c.id ? { ...x, status: e.target.value as ChangeOrder['status'] } : x)), `${c.number}: ${c.status} → ${e.target.value}`)}><option>Pending</option><option>Approved</option><option>Rejected</option></select></td>
          <td className="pr-right"><button className="pr-icon-btn" aria-label={`Delete ${c.number}`} onClick={() => setCOs(all => all.filter(x => x.id !== c.id), `${c.number} deleted`)}><Icon name="close" size={14} /></button></td></tr>)}
        {newCO && <tr className="pr-new-row"><td className="pr-muted">CO-{String(cos.length + 1).padStart(3, '0')}</td><td><input autoFocus className="pr-cell-edit" placeholder="What changed" value={newCO.description} onChange={e => setNewCO({ ...newCO, description: e.target.value })} /></td><td className="pr-muted">Today</td><td><input className="pr-cell-edit pr-right" type="number" placeholder="Amount" value={newCO.amount} onChange={e => setNewCO({ ...newCO, amount: e.target.value })} /></td>
          <td colSpan={2}><span className="pr-inline"><Button disabled={!newCO.description.trim() || !Number(newCO.amount)} onClick={() => { const n = `CO-${String(cos.length + 1).padStart(3, '0')}`; setCOs(all => [...all, { id: `${p.id}-co${Date.now()}`, number: n, description: newCO.description.trim(), amount: Number(newCO.amount), status: 'Pending', date: TODAY }], `${n} added: ${newCO.description.trim()}, ${money(Number(newCO.amount))}`); setNewCO(null) }}>Save</Button><Button secondary onClick={() => setNewCO(null)}>Discard</Button></span></td></tr>}
      </tbody></table>{!newCO && <button className="pr-add-row" onClick={() => setNewCO({ description: '', amount: '' })}>+ Add a change order</button>}</div></section>
    <section><div className="pr-section-head"><h3>Pay applications</h3><span className="pr-muted">Each one bills the work done since the last, less {RETAINAGE * 100}% retainage.</span></div>
      <div className="pr-table"><table><thead><tr><th>Pay app</th><th>Period</th><th className="pr-right">% complete</th><th className="pr-right">This period</th><th className="pr-right">Retainage</th><th className="pr-right">Payment due</th><th>Status</th></tr></thead><tbody>
        {apps.map(a => <tr key={a.id}><td><strong>#{a.number}</strong></td><td>{a.period}</td><td className="pr-right">{a.pctComplete}%</td><td className="pr-right">{money(a.amount)}</td><td className="pr-right pr-muted">{money(Math.round(a.amount * RETAINAGE))}</td><td className="pr-right"><strong>{money(Math.round(a.amount * (1 - RETAINAGE)))}</strong></td>
          <td><select className="pr-select" value={a.status} onChange={e => setApps(all => all.map(x => (x.id === a.id ? { ...x, status: e.target.value as PayApp['status'] } : x)), `Pay app #${a.number}: ${a.status} → ${e.target.value}`)}><option>Draft</option><option>Submitted</option><option>Paid</option></select></td></tr>)}
        {newPct !== null && <tr className="pr-new-row"><td className="pr-muted">#{apps.length + 1}</td><td>Dec 2026</td><td><input autoFocus className="pr-cell-edit pr-right" type="number" min={lastPct} max={100} placeholder={`Over ${lastPct}`} value={newPct} onChange={e => setNewPct(e.target.value)} /></td><td className="pr-right pr-muted">{Number(newPct) > lastPct ? money(Math.round((revised * (Number(newPct) - lastPct)) / 100)) : ''}</td>
          <td colSpan={3}><span className="pr-inline pr-end"><Button disabled={!(Number(newPct) > lastPct && Number(newPct) <= 100)} onClick={() => { const pct = Number(newPct), amount = Math.round((revised * (pct - lastPct)) / 100); setApps(all => [...all, { id: `${p.id}-pa${Date.now()}`, number: apps.length + 1, period: 'Dec 2026', pctComplete: pct, amount, status: 'Draft' }], `Pay app #${apps.length + 1} drafted: ${pct}% complete, ${money(amount)}`); setNewPct(null) }}>Save</Button><Button secondary onClick={() => setNewPct(null)}>Discard</Button></span></td></tr>}
      </tbody></table>{newPct === null && <button className="pr-add-row" onClick={() => setNewPct('')}>+ New pay application</button>}</div></section>
    <section><h3>Profitability</h3><div className="pr-table"><table><thead><tr><th /><th className="pr-right">Expected</th><th className="pr-right">To date</th></tr></thead><tbody>
      <tr><td><strong>Revenue (revised contract)</strong></td><td className="pr-right">{money(revised)}</td><td className="pr-right">{money(billed)}</td></tr>
      <tr><td>Material (estimate, 45%)</td><td className="pr-right pr-neg">{money(-material$)}</td><td className="pr-right pr-neg">{money(-Math.round(material$ * (lastPct / 100)))}</td></tr>
      <tr><td>Shop labor (${LABOR_RATE}/man-hour)</td><td className="pr-right pr-neg">{money(-laborBudget$)}</td><td className="pr-right pr-neg">{money(-laborSpent$)}</td></tr>
      <tr><td>Field install labor (estimate, 30%)</td><td className="pr-right pr-neg">{money(-field$)}</td><td className="pr-right pr-neg">{money(-Math.round(field$ * (lastPct / 100)))}</td></tr>
      <tr className="pr-total-row"><td>Margin</td><td className={`pr-right ${margin < 0 ? 'pr-neg' : ''}`}>{money(margin)}</td><td className="pr-right">{money(billed - Math.round((material$ + field$) * (lastPct / 100)) - laborSpent$)}</td></tr>
    </tbody></table></div></section>
  </div>;
}

/* ---------- Labor budget tab (job.budget.line by cost code) ---------- */

function LaborBudget({ rec }: { rec: ProjectRecord }) {
  const p = rec.project, labor = useLabor(p.number), [pick, setPick] = useState<LaborPick | null>(null), [importing, setImporting] = useState(false);
  // Dollars, added lines and the pay rate come from the same place as Projects > Labor budgets.
  const x = { cost: {} as Record<string, number>, added: [] as { code: string; dept: string; budget: number }[], removed: [] as string[], names: {} as Record<string, string>, payRate: 25.6, ...readStored<object>(`projects.budgetx.${p.id}`, {}) };
  const rows = [...rec.budget, ...x.added.map(a => ({ ...a, budget: rec.edits.budget?.[a.code] ?? a.budget, actual: 0 }))].filter(b => !x.removed.includes(b.code)).map(b => { const used = labor.used(b.code, b.actual); return { ...b, name: x.names[b.code] ?? b.dept, seed: b.actual, actual: used, cost: x.cost[b.code] ?? b.budget * LABOR_RATE, burned: Math.round(used * x.payRate) } });
  const t = rows.reduce((a, b) => ({ budget: a.budget + b.budget, actual: a.actual + b.actual, cost: a.cost + b.cost, burned: a.burned + b.burned }), { budget: 0, actual: 0, cost: 0, burned: 0 });
  const set = (code: string, name: string, v: number) => rec.update(e => ({ ...e, budget: { ...e.budget, [code]: v } }), `${name} budget: ${v} h`);
  const plan = (sheet: SheetRow[]): ImportPlan<[string, number]> => {
    const list: [string, number][] = [], skipped: string[] = [], preview: string[][] = [];
    sheet.forEach((r, i) => { const name = field(r, 'Cost Code', 'Code', 'Department'), h = field(r, 'Budgeted Hrs', 'Budgeted Hours', 'Budget Hours', 'Hours').replace(/,/g, ''); if (!name && !h || /^total/i.test(name)) return; const row = rows.find(b => headerKey(b.name) === headerKey(name) || headerKey(b.code) === headerKey(name)); if (!row || !h || !(Number(h) >= 0)) { skipped.push(`Line ${i + 1} under the headings: ${row ? 'the hours are not a number' : `"${name}" is not a cost code on this job`}.`); return } list.push([row.code, Number(h)]); preview.push([row.name, String(row.budget), h]) });
    return { rows: list, headers: ['Cost code', 'Now', 'New'], preview, added: 0, updated: list.length, skipped };
  };
  const left = (n: number, text: string) => <td className={`pr-right ${n < 0 ? 'pr-neg' : ''}`}><strong>{text}</strong></td>;
  return <div>
    <div className="pr-tab-head"><p><strong>Labor budget by cost code</strong> <span className="pr-muted">Hours burned come from attendance. Click a number to see the entries.</span></p><div><Button secondary onClick={() => exportPlain(`${p.number} labor budget by cost code`, rows.map(b => ({ 'Cost Code': b.name, 'Budgeted Hrs': b.budget, 'Budgeted ($)': b.cost, 'Hrs Burned': b.actual, 'Cost Burned ($)': b.burned, 'Hrs Remaining': b.budget - b.actual, 'Cost Remaining ($)': b.cost - b.burned })))}>Export</Button><Button onClick={() => setImporting(true)}>Import from Excel</Button></div></div>
    <div className="pr-table"><table><thead><tr><th>Cost code</th><th>Overhead</th><th className="pr-right">Budgeted hrs</th><th className="pr-right">Budgeted ($)</th><th className="pr-right">Hrs burned</th><th className="pr-right">Cost burned ($)</th><th className="pr-right">Hrs remaining</th><th className="pr-right">Cost remaining ($)</th></tr></thead><tbody>
      {rows.map(b => <tr key={b.code}><td><strong>{b.name}</strong></td><td>{b.code === 'MISC' ? 'Yes' : ''}</td>
        <td className="pr-right"><input key={b.budget} aria-label={`Budgeted hours, ${b.name}`} className="pr-cell-input pr-qty pr-w96" type="number" min={0} defaultValue={b.budget} onBlur={e => { const v = Math.max(0, Number(e.target.value) || 0); if (v !== b.budget) set(b.code, b.name, v) }} onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} /></td>
        <td className="pr-right">{money(b.cost)}</td><td className="pr-right">{b.actual ? <HoursLink value={b.actual} onClick={() => setPick({ code: b.code, dept: b.name, actual: b.seed })} /> : 0}</td><td className="pr-right">{money(b.burned)}</td>{left(b.budget - b.actual, (b.budget - b.actual).toLocaleString())}{left(b.cost - b.burned, money(b.cost - b.burned))}</tr>)}
    </tbody><tfoot><tr className="pr-total-row"><td>Total</td><td /><td className="pr-right">{t.budget.toLocaleString()}</td><td className="pr-right">{money(t.cost)}</td><td className="pr-right">{t.actual.toLocaleString()}</td><td className="pr-right">{money(t.burned)}</td>{left(t.budget - t.actual, (t.budget - t.actual).toLocaleString())}{left(t.cost - t.burned, money(t.cost - t.burned))}</tr></tfoot></table></div>
    {pick && <LaborEntries labor={labor} pick={pick} number={p.number} close={() => setPick(null)} />}
    {importing && <ImportDialog<[string, number]> title="Import the labor budget" instructions="The Excel needs a Cost Code column and a Budgeted Hrs column. Only the hours change." buildPlan={plan} onClose={() => setImporting(false)} onImport={list => { rec.update(e => ({ ...e, budget: { ...e.budget, ...Object.fromEntries(list) } }), 'Labor budget imported from Excel'); setImporting(false) }} />}
  </div>;
}

/* ---------- Team tab ---------- */

function Team({ p }: { p: Project }) {
  // Same list as Projects > Directory (key projects.contacts.<id>).
  const [added, setAddedState] = useState<Contact[]>(() => readStored(`projects.contacts.${p.id}`, []));
  const [form, setForm] = useState(false);
  const setAdded = (n: Contact[]) => { setAddedState(n); localStorage.setItem(`projects.contacts.${p.id}`, JSON.stringify(n)); window.dispatchEvent(new Event(EVENT)) };
  const list = [...p.contacts, ...added];
  return <div>
    <div className="pr-tab-head"><p className="pr-muted">{list.length} people on this job. Click a phone or email to call or write.</p><Button onClick={() => setForm(true)}>Add person</Button></div>
    <div className="pr-table"><table><thead><tr><th>Name</th><th>Role</th><th>Company</th><th>Phone</th><th>Email</th></tr></thead><tbody>
      {list.map(c => <tr key={c.id}><td><span className="pr-inline"><span className="avatar small">{c.initials}</span><strong>{c.name}</strong></span></td><td>{c.title}</td><td className="pr-muted">{c.company}</td><td><a href={`tel:${c.phone}`}>{c.phone}</a></td><td><a className="pr-link" href={`mailto:${c.email}`}>{c.email}</a></td></tr>)}
    </tbody></table></div>
    {form && <FormModal title={`Add someone to ${p.name}`} submitLabel="Add person" onClose={() => setForm(false)} onSubmit={v => { setAdded([...added, { id: `cx${Date.now()}`, name: v.name, initials: initials(v.name), company: v.company, title: v.title, email: v.email, phone: v.phone, permission: v.permission }]); setForm(false); notify(`${v.name} added to the project`) }} fields={[
      { name: 'name', label: 'Name', required: true }, { name: 'company', label: 'Company', required: true }, { name: 'title', label: 'Role', placeholder: 'Superintendent' }, { name: 'permission', label: 'Access', type: 'select', options: ['Standard', 'Read only', 'Admin'] }, { name: 'email', label: 'Email', type: 'email' }, { name: 'phone', label: 'Phone', type: 'tel' },
    ]} />}
  </div>;
}
