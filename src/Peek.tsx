// Hover previews ("peeks"), ported from the original 1CG Portal (src/components/system/peek.tsx),
// plus GlobalPeek (Cam 12/1: "click on everything"): anywhere in the portal, a job number, MO number
// or person's name in a table shows its card on hover and opens on click, without each page wiring it.
// GlobalPeek only listens to the mouse; it never changes the page's own DOM except a data attribute.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { buildTasks, jobs, people, seedMOs, type Job, type MO } from './production-data';
import { readMOEdits } from './mo-store';
import { seedProjects } from './project-data';
import { seedEmployees } from './employee-data';
import './Peek.css';

const OPEN_DELAY = 350, CLOSE_DELAY = 160, W = 300;
const OPEN_STATES = ['Planned', 'Ready', 'Running', 'Paused', 'Blocked', 'Awaiting QC'];
const fmt = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
function goTo(target: string) { window.dispatchEvent(new CustomEvent('portal-navigate', { detail: target })) }
let tasksCache: ReturnType<typeof buildTasks> | null = null;
const seedTasks = () => (tasksCache ??= buildTasks(seedMOs));
const allMOs = (): MO[] => { const edits = readMOEdits(); try { return [...seedMOs, ...(JSON.parse(localStorage.getItem('mo.extra.v1') || '[]') as MO[])].map(m => ({ ...m, ...edits[m.id] })) } catch { return seedMOs } };
function Row({ k, children }: { k: string; children: ReactNode }) { return <div className="peek-row"><span>{k}</span><span>{children}</span></div> }

/* ---------- cards ---------- */

function JobCard({ job, close }: { job: Job; close: () => void }) {
  const p = seedProjects.find(x => x.id === job.id);
  const mos = allMOs().filter(m => m.jobId === job.id && m.state !== 'done' && m.state !== 'cancelled');
  const tasks = seedTasks().filter(t => t.jobId === job.id && OPEN_STATES.includes(t.state));
  const blocked = tasks.filter(t => t.state === 'Blocked').length;
  const next = p?.sequencesList.filter(s => s.status !== 'Shipped' && s.status !== 'Installed' && s.status !== 'Not released').sort((a, b) => a.shipDate.localeCompare(b.shipDate))[0];
  return <>
    <div className="peek-head"><small>{job.number}</small><strong>{job.name}</strong><small>{job.gc}{p ? `, ${p.address.split(',').slice(-2, -1)[0]?.trim() ?? ''}` : ''}</small></div>
    <div className="peek-body">{p && <Row k="PM">{p.pm}</Row>}<Row k="Color">{job.color}</Row><Row k="Open MOs">{mos.length}</Row><Row k="Open work orders">{tasks.length}{blocked ? <b className="peek-red">, {blocked} blocked</b> : ''}</Row>{next && <Row k="Next to ship">Seq {next.name}, {fmt(next.shipDate)}</Row>}</div>
    <div className="peek-foot"><button className="strong" onClick={() => { openJob(job.id); close() }}>Open project →</button><button onClick={() => { close(); goTo('production:orders') }}>MOs</button></div>
  </>;
}
const STATE_LABEL: Record<MO['state'], string> = { draft: 'Draft', confirmed: 'Confirmed', planned: 'Planned', progress: 'In progress', done: 'Done', cancelled: 'Cancelled' };
function MOCard({ mo, close }: { mo: MO; close: () => void }) {
  const job = jobs.find(j => j.id === mo.jobId) ?? jobs[0];
  const states = (() => { try { return JSON.parse(localStorage.getItem('mo.state.v1') || '{}') as Record<string, MO['state']> } catch { return {} } })();
  const wos = seedTasks().filter(t => t.moId === mo.id), done = wos.filter(w => w.state === 'Complete').length, current = wos.find(w => w.state === 'Running' || w.state === 'Ready');
  return <>
    <div className="peek-head peek-split"><div><strong>{mo.ref}</strong><small>{job.number} {job.name}, seq {mo.sequence}</small></div><span className="status neutral"><span className="status-dot" />{STATE_LABEL[states[mo.id] ?? mo.state]}</span></div>
    <div className="peek-body"><Row k="Product">{mo.product}</Row><Row k="Frames">{mo.frames}</Row><Row k="Dates">{fmt(mo.start)} to {fmt(mo.due)}</Row><Row k="Work orders">{done} of {wos.length} done</Row>{current && <Row k="Now at">{current.dept}</Row>}</div>
    <div className="peek-foot"><button className="strong" onClick={() => { close(); goTo('production:orders') }}>Open MOs →</button></div>
  </>;
}
const STATUS_TEXT: Record<string, string> = { In: 'Clocked in', Late: 'Clocked in late', Out: 'Clocked out', Missing: 'Not clocked in', Off: 'Off today' };
function PersonCard({ name, close }: { name: string; close: () => void }) {
  const emp = seedEmployees.find(e => e.name === name);
  const initials = emp?.initials ?? name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
  return <>
    <div className="peek-head peek-person"><span className="avatar">{initials}</span><div><strong>{name}</strong><small>{emp ? `${emp.title}, ${emp.dept}` : 'Office'}</small></div></div>
    <div className="peek-body">{emp ? <><Row k="Company">{emp.company}</Row><Row k="Today"><span className={emp.today.status === 'Missing' || emp.today.status === 'Late' ? 'peek-red' : ''}>{STATUS_TEXT[emp.today.status] ?? emp.today.status}{emp.today.in ? `, ${emp.today.in}` : ''}</span></Row>{emp.today.job && <Row k="On">{emp.today.job}</Row>}</> : <Row k="Company">First Choice Glass</Row>}</div>
    <div className="peek-foot"><button className="strong" onClick={() => { close(); goTo(emp ? 'employees:attendance' : 'contacts:directory') }}>{emp ? 'Attendance →' : 'Directory →'}</button></div>
  </>;
}
function openJob(id: string) { localStorage.setItem('projects.selected', id); goTo('projects:overview') }

/* ---------- explicit peeks (wrap a value) ---------- */

function HoverPeek({ children, card }: { children: ReactNode; card: (close: () => void) => ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const openT = useRef<number>(undefined), closeT = useRef<number>(undefined);
  const show = () => { clearTimeout(closeT.current); clearTimeout(openT.current); openT.current = window.setTimeout(() => { const r = ref.current?.getBoundingClientRect(); if (r) setPos(place(r)) }, OPEN_DELAY) };
  const hide = () => { clearTimeout(openT.current); closeT.current = window.setTimeout(() => setPos(null), CLOSE_DELAY) };
  const close = () => { clearTimeout(openT.current); setPos(null) };
  useEffect(() => () => { clearTimeout(openT.current); clearTimeout(closeT.current) }, []);
  return <>
    <span ref={ref} tabIndex={0} className="peek-target" data-peeked="1" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onKeyDown={e => e.key === 'Escape' && close()}>{children}</span>
    {pos && createPortal(<div role="dialog" className="peek-card" style={{ width: W, ...pos }} onMouseEnter={() => clearTimeout(closeT.current)} onMouseLeave={hide} onClick={e => e.stopPropagation()}>{card(close)}</div>, document.body)}
  </>;
}
const place = (r: DOMRect) => { const left = Math.max(8, Math.min(r.left, window.innerWidth - W - 8)); return r.bottom > window.innerHeight * 0.62 ? { left, bottom: window.innerHeight - r.top + 6 } : { left, top: r.bottom + 6 } };

export function JobPeek({ number, children }: { number: string; children?: ReactNode }) {
  const job = jobs.find(j => j.number === number || j.id === number);
  if (!job) return <>{children ?? number}</>;
  return <HoverPeek card={close => <JobCard job={job} close={close} />}>{children ?? job.number}</HoverPeek>;
}
/** Preview an MO by id or reference (WH/MO/00332). */
export function MOIdPeek({ id, children }: { id: string; children?: ReactNode }) {
  const mo = allMOs().find(m => m.id === id || m.ref === id);
  if (!mo) return <>{children ?? id}</>;
  return <HoverPeek card={close => <MOCard mo={mo} close={close} />}>{children ?? mo.ref}</HoverPeek>;
}
export function PersonPeek({ name, children }: { name: string; children?: ReactNode }) {
  if (!seedEmployees.some(e => e.name === name) && !people.some(p => p.name === name)) return <>{children ?? name}</>;
  return <HoverPeek card={close => <PersonCard name={name} close={close} />}>{children ?? name}</HoverPeek>;
}

/* ---------- GlobalPeek: every job, MO and person in any table ---------- */

type Hit = { kind: 'job'; job: Job } | { kind: 'mo'; mo: MO } | { kind: 'person'; name: string };
const JOB_RE = /\b([LS]0\d{4})\b/, MO_RE = /\b(WH\/MO\/\d{5})\b/;
const NAMES = new Set([...seedEmployees.map(e => e.name), ...people.map(p => p.name).filter(n => n.includes(' '))]);
/** What a cell is about: a job number or MO at the start of its text, or a person's full name. */
function classify(el: HTMLElement): Hit | null {
  const text = (el.textContent || '').trim();
  if (!text || text.length > 60) return null;
  const mo = text.match(MO_RE); if (mo && text.indexOf(mo[1]) <= 2) { const m = allMOs().find(x => x.ref === mo[1]); if (m) return { kind: 'mo', mo: m } }
  const job = text.match(JOB_RE); if (job && text.indexOf(job[1]) <= 2) { const j = jobs.find(x => x.number === job[1]); if (j) return { kind: 'job', job: j } }
  if (NAMES.has(text)) return { kind: 'person', name: text };
  return null;
}
export function GlobalPeek() {
  const [state, setState] = useState<{ hit: Hit; pos: ReturnType<typeof place> } | null>(null);
  useEffect(() => {
    let openT: number | undefined, closeT: number | undefined, current: HTMLElement | null = null;
    const targetOf = (e: Event): { el: HTMLElement; hit: Hit } | null => {
      const t = e.target as HTMLElement | null;
      if (!t?.closest || t.closest('.peek-card, [data-peeked], input, select, textarea, button:not(td button)')) return null;
      const cell = t.closest('td, .cell-sub') as HTMLElement | null;
      if (!cell || !cell.closest('table')) return null;
      // The smallest element under the mouse inside the cell that names one thing.
      for (let el: HTMLElement | null = t; el && cell.contains(el); el = el.parentElement) { const hit = classify(el); if (hit) return { el, hit } }
      return null;
    };
    const over = (e: MouseEvent) => {
      const found = targetOf(e);
      if (!found) { if (current && !(e.target as HTMLElement)?.closest?.('.peek-card')) { clearTimeout(openT); closeT = window.setTimeout(() => setState(null), CLOSE_DELAY); current = null } return }
      if (found.el === current) return;
      current = found.el; found.el.dataset.peek = found.hit.kind;
      clearTimeout(openT); clearTimeout(closeT);
      openT = window.setTimeout(() => setState({ hit: found.hit, pos: place(found.el.getBoundingClientRect()) }), OPEN_DELAY);
    };
    const click = (e: MouseEvent) => {
      const found = targetOf(e);
      if (!found || !e.altKey) return; // Alt+click opens the record directly; a plain click keeps the row's own action.
      e.preventDefault(); e.stopPropagation();
      if (found.hit.kind === 'job') openJob(found.hit.job.id); else if (found.hit.kind === 'mo') goTo('production:orders'); else goTo('contacts:directory');
    };
    const keep = (e: MouseEvent) => { if ((e.target as HTMLElement)?.closest?.('.peek-card')) clearTimeout(closeT) };
    document.addEventListener('mouseover', over); document.addEventListener('mouseover', keep, true); document.addEventListener('click', click, true);
    const hideNow = () => setState(null); window.addEventListener('scroll', hideNow, true);
    return () => { document.removeEventListener('mouseover', over); document.removeEventListener('mouseover', keep, true); document.removeEventListener('click', click, true); window.removeEventListener('scroll', hideNow, true); clearTimeout(openT); clearTimeout(closeT) };
  }, []);
  if (!state) return null;
  const close = () => setState(null);
  return createPortal(<div role="dialog" className="peek-card" style={{ width: W, ...state.pos }} onMouseLeave={close} onClick={e => e.stopPropagation()}>
    {state.hit.kind === 'job' ? <JobCard job={state.hit.job} close={close} /> : state.hit.kind === 'mo' ? <MOCard mo={state.hit.mo} close={close} /> : <PersonCard name={state.hit.name} close={close} />}
  </div>, document.body);
}
