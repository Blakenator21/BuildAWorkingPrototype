// The live shop demo, ported from the original 1CG Portal (src/components/shell/live-shop.tsx):
// a "Live" switch in the app bar (on/off + Reset demo data), an engine that makes a real store change
// every 9-16 s (crews log pieces, stations start jobs, QC passes, trucks check in, Teams notes) with a
// toast you can click through, and the Home "On the floor right now" feed.
// Demo-only: remove before going live.
import { stampNow, TODAY } from './today';
import { useEffect, useReducer, useRef, useState } from 'react';
import { deptInfo, jobs, type Task } from './production-data';
import { startTask, useProduction } from './production-store';
import { seedTransfers, type Transfer } from './inventory-data';
import './LiveShopEngine.css';

const LIVE_KEY = 'demo.live.v1', EVENTS_KEY = 'portal.events.v1', LIVE_EVENT = 'demo-live-change', EVENTS_EVENT = 'portal-events-change';
export interface PortalEvent { id: string; at: string; kind: 'production' | 'qc' | 'inventory'; text: string; who: string; jobId: string }
const read = <T,>(k: string, f: T): T => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? f } catch { return f } };
const realNow = () => new Date();
const stamp = stampNow;
// Demo only: crews whose timer was open on an earlier day stopped at 3:00 PM and started again this morning.
// Without this every demo timer would be flagged as left overnight. WO 00333 stays flagged on purpose.
if (read(LIVE_KEY, true)) {
  const saved = read<Record<string, Task>>('production.tasks.v2', {});
  let changed = false;
  for (const t of Object.values(saved)) {
    const open = t.state === 'Running' && t.moId !== '00333' ? t.segments.find(s => !s.end && s.start.slice(0, 10) < TODAY) : undefined;
    if (!open) continue;
    const end = `${open.start.slice(0, 10)}T15:00`;
    t.segments = [...t.segments.map(s => (s === open ? { ...s, end: end > s.start ? end : s.start } : s)), { start: `${TODAY}T07:15`, crew: open.crew }];
    changed = true;
  }
  if (changed) localStorage.setItem('production.tasks.v2', JSON.stringify(saved));
}

export function useLive() {
  const [live, setLiveState] = useState<boolean>(() => read(LIVE_KEY, true));
  useEffect(() => { const sync = () => setLiveState(read(LIVE_KEY, true)); window.addEventListener(LIVE_EVENT, sync); return () => window.removeEventListener(LIVE_EVENT, sync) }, []);
  const setLive = (v: boolean) => { localStorage.setItem(LIVE_KEY, JSON.stringify(v)); window.dispatchEvent(new Event(LIVE_EVENT)) };
  return [live, setLive] as const;
}
export function useEvents() {
  const [events, setEvents] = useState<PortalEvent[]>(() => read(EVENTS_KEY, []));
  useEffect(() => { const sync = () => setEvents(read(EVENTS_KEY, [])); window.addEventListener(EVENTS_EVENT, sync); window.addEventListener('storage', sync); return () => { window.removeEventListener(EVENTS_EVENT, sync); window.removeEventListener('storage', sync) } }, []);
  return events;
}
export function logEvent(e: Omit<PortalEvent, 'id' | 'at'>) {
  const all = read<PortalEvent[]>(EVENTS_KEY, []);
  localStorage.setItem(EVENTS_KEY, JSON.stringify([{ ...e, id: `ev${Date.now()}${Math.floor(Math.random() * 999)}`, at: stamp() }, ...all].slice(0, 200)));
  window.dispatchEvent(new Event(EVENTS_EVENT));
}

/* ---------- the engine ---------- */

type Ev = { text: string; sub: string; target: string; apply: () => void; jobId: string; who: string; kind: PortalEvent['kind'] };
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const jobIdOf = (number: string) => jobs.find(j => j.number === number)?.id ?? 'j1';
const NOTES: [string, string][] = [['Silvia', 'Truck from Oldcastle is 20 minutes out.'], ['Luis Ortega', 'Team 1 is on break, back at 9:15.'], ['Marcus Webb', 'Blade change on the Rhino 1350 done.'], ['Mariano', 'The glass rack zone is full. Moving spandrel to rack G.'], ['Cameron', 'Reminder: safety meeting Friday at 6:45 in the break room.']];
const lead = (t: Task) => deptInfo[t.dept]?.lead ?? 'The crew';
const one = (t: Task, n: number) => (n === 1 ? t.unit.replace(/s$/, '') : t.unit);

function nextEvent(tasks: Task[], transfers: Transfer[], save: (t: Task) => void, saveT: (t: Transfer) => void): Ev | null {
  const running = tasks.filter(t => t.state === 'Running' && t.done < t.required);
  const startable = tasks.filter(t => (t.state === 'Ready' || t.state === 'Paused') && t.done < t.required && !tasks.some(x => x.dept === t.dept && x.state === 'Running' && x.id !== t.id && x.order === t.order));
  const qc = tasks.filter(t => t.qc && t.done - t.passed - t.held > 0);
  const arriving = transfers.filter(t => t.type === 'receipt' && t.state === 'waiting');
  const options: (() => Ev)[] = [];
  if (running.length) options.push(
    () => { const t = pick(running), n = Math.min(t.required - t.done, 1 + Math.floor(Math.random() * 3)); return { text: `${lead(t)}'s crew finished ${n} ${one(t, n)}`, sub: `${t.operation}, ${t.order}. ${t.done + n} of ${t.required} done.`, target: 'production:shop', apply: () => save({ ...t, done: t.done + n }), jobId: t.jobId, who: lead(t), kind: 'production' } },
    () => { const t = pick(running); return { text: `${lead(t)} logged 1 more on ${t.operation.toLowerCase()}`, sub: `${t.order}, ${t.done + 1} of ${t.required} ${t.unit}`, target: 'production:shop', apply: () => save({ ...t, done: t.done + 1 }), jobId: t.jobId, who: lead(t), kind: 'production' } },
  );
  if (startable.length) options.push(() => { const t = pick(startable); return { text: `${lead(t)} started ${t.operation}`, sub: `${t.order} at ${t.dept}`, target: 'production:shop', apply: () => save(startTask(t)), jobId: t.jobId, who: lead(t), kind: 'production' } });
  if (qc.length) options.push(() => { const t = pick(qc), n = t.done - t.passed - t.held, after: Task = { ...t, passed: t.passed + n, state: t.done >= t.required && t.passed + n + t.held >= t.done ? 'Complete' : t.state }; return { text: `QC passed ${n} ${one(t, n)}`, sub: `${t.operation}, ${t.order}. They move on to the next station.`, target: 'production:shop', apply: () => save(after), jobId: t.jobId, who: 'Cameron', kind: 'qc' } });
  if (arriving.length) options.push(() => { const t = pick(arriving); return { text: `${t.partner} truck checked in at the dock`, sub: `${t.ref} is ready to receive (${t.origin}).`, target: 'inventory:receipts', apply: () => saveT({ ...t, state: 'ready', log: [{ at: new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), who: 'Silvia', text: 'Truck checked in at the dock: ready to receive' }, ...t.log] }), jobId: jobIdOf(t.job), who: 'Silvia', kind: 'inventory' } });
  // A Teams note is only posted if it isn't already among the recent updates, so the feed never repeats itself.
  const recent = read<PortalEvent[]>(EVENTS_KEY, []).slice(0, 12).map(e => e.text), fresh = NOTES.filter(([who, text]) => !recent.includes(`${who}: ${text}`));
  if (fresh.length) options.push(() => { const [who, text] = pick(fresh); return { text: `${who}: ${text}`, sub: 'Posted in Teams', target: 'teams:channels', apply: () => {}, jobId: 'j2', who, kind: 'production' } });
  return options.length ? pick(options)() : null;
}

/** Runs the live shop and shows its toasts. Mounted once in the app shell. */
export function LiveShopEngine({ navigate }: { navigate: (target: string) => void }) {
  const [live] = useLive();
  const { tasks, save } = useProduction();
  const latest = useRef({ tasks, save, navigate });
  useEffect(() => { latest.current = { tasks, save, navigate } });
  const [toast, setToast] = useState<{ ev: Ev; id: number } | null>(null);
  useEffect(() => {
    if (!live) return;
    let timer: number;
    const tick = () => {
      timer = window.setTimeout(tick, 9000 + Math.random() * 7000);
      if (document.hidden) return;
      const transfers = read<Transfer[]>('inventory.transfers.v1', seedTransfers);
      const saveT = (t: Transfer) => localStorage.setItem('inventory.transfers.v1', JSON.stringify(transfers.map(x => (x.id === t.id ? t : x))));
      const ev = nextEvent(latest.current.tasks, transfers, latest.current.save, saveT);
      if (!ev) return;
      // The demo's own changes aren't the person's edits, so Undo skips them.
      window.__liveWrite = true;
      try { ev.apply(); logEvent({ kind: ev.kind, text: ev.text, jobId: ev.jobId, who: ev.who }) } finally { window.__liveWrite = false }
      // The pop-up only shows where the shop is the subject (Home, shop floor); elsewhere it would cover the work.
      if (!document.querySelector('.hc, .sf')) return;
      const id = Date.now(); setToast({ ev, id }); window.setTimeout(() => setToast(x => (x?.id === id ? null : x)), 4500);
    };
    timer = window.setTimeout(tick, 5000);
    return () => window.clearTimeout(timer);
  }, [live]);
  return toast ? <div className="ls-toast" role="status"><div><strong>{toast.ev.text}</strong><small>{toast.ev.sub}</small></div><button onClick={() => { latest.current.navigate(toast.ev.target); setToast(null) }}>View</button></div> : null;
}

/* ---------- Live switch in the app bar ---------- */

const DEMO_KEYS = ['production.tasks.v2', 'inventory.transfers.v1', 'inventory.deltas.v1', EVENTS_KEY, 'mo.state.v1'];
export function LivePill() {
  const [live, setLive] = useLive();
  const [open, setOpen] = useState(false);
  return <span className="ls-pill-wrap">
    <button type="button" className={`ls-pill ${live ? 'on' : ''}`} title="Live shop demo" onClick={() => setOpen(o => !o)}><span className="ls-dot">{live && <i />}<b /></span>Live</button>
    {open && <div className="ls-pop" onMouseLeave={() => setOpen(false)}>
      <label><span><strong>Live shop</strong><small>Crews log pieces, stations start jobs, QC passes frames and trucks check in on their own every few seconds.</small></span><input type="checkbox" checked={live} onChange={() => setLive(!live)} /></label>
      <button type="button" onClick={() => { DEMO_KEYS.forEach(k => localStorage.removeItem(k)); Object.keys(localStorage).filter(k => k.startsWith('projects.record.')).forEach(k => localStorage.removeItem(k)); location.reload() }}>↺ Reset demo data</button>
    </div>}
  </span>;
}

/* ---------- live feed (Home) ---------- */

export function LiveFeed({ onOpen }: { onOpen: () => void }) {
  // Newest first, one line per message: an older copy of the same text is left out.
  const events = useEvents().filter((e, i, all) => all.findIndex(x => x.text === e.text) === i).slice(0, 6);
  const [live] = useLive();
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => { const t = window.setInterval(force, 30000); return () => window.clearInterval(t) }, []);
  const ago = (at: string) => { const m = Math.round((realNow().getTime() - new Date(at + ':00').getTime()) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago` };
  return <section className="panel ls-feed">
    <div className="panel-head"><h2><span className={`ls-dot ${live ? '' : 'off'}`}>{live && <i />}<b /></span> On the floor right now</h2><button onClick={onOpen}>Open the shop floor</button></div>
    {events.length === 0 ? <p className="ls-empty">{live ? 'Waiting for the first update from the floor...' : 'Turn on Live in the top bar to watch the shop work.'}</p>
      : <ul>{events.map(e => <li key={e.id} className="ls-feed-in"><span className={`ls-kind ${e.kind}`} /><span className="ls-text">{e.text}</span><small>{ago(e.at)}</small></li>)}</ul>}
  </section>;
}
