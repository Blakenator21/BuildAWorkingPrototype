// Home, customizable (Cam 12/1: "click on everything, move things, give it life").
// Every section is a widget: drag to reorder, pick its width, hide it, add it back, reset.
// Every number and row is clickable and goes to the place it describes. Layout is saved per person.
import { longDay, shortDay, TODAY, workday } from './today';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon } from './App';
import { SkylineArt } from './Art';
import { LiveFeed, useEvents } from './LiveShopEngine';
import { useProduction } from './production-store';
import { seedTransfers, type Transfer } from './inventory-data';
import { COMPANY_HOLIDAYS, seedPunches } from './employee-data';
import type { PortalTarget } from './CollaborationModule';
import { ago, openVisit, readVisits, VISITS_EVENT, type Visit } from './recent';
import './HomeCustom.css';

type WidgetId = 'glance' | 'recent' | 'live' | 'today' | 'week' | 'news';
type Size = 1 | 2 | 3;
interface Layout { order: WidgetId[]; hidden: WidgetId[]; size: Partial<Record<WidgetId, Size>> }
const KEY = 'home.layout.v2';
const DEFAULT: Layout = { order: ['glance', 'recent', 'live', 'today', 'week', 'news'], hidden: [], size: { glance: 3, recent: 3, live: 3, today: 1, week: 1, news: 1 } };
const NAMES: Record<WidgetId, string> = { glance: 'Shop at a glance', recent: 'Recently visited', live: 'On the floor right now', today: 'For you today', week: 'This week', news: 'Announcements' };
const read = <T,>(k: string, f: T): T => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? f } catch { return f } };

/** A number that counts up to its value, and flashes when it changes. */
function Count({ value }: { value: number }) {
  const [shown, setShown] = useState(0), prev = useRef(0), [flash, setFlash] = useState(false);
  useEffect(() => {
    const from = prev.current, to = value, start = performance.now(), dur = from === 0 ? 700 : 350;
    if (from !== 0 && from !== to) { setFlash(true); window.setTimeout(() => setFlash(false), 700) }
    let raf = 0; const step = (t: number) => { const k = Math.min(1, (t - start) / dur), e = 1 - Math.pow(1 - k, 3); setShown(Math.round(from + (to - from) * e)); if (k < 1) raf = requestAnimationFrame(step); else prev.current = to };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(to); prev.current = to } else raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className={`hc-count ${flash ? 'flash' : ''}`}>{shown}</span>;
}

export function HomeCustom({ navigate }: { navigate: (t: PortalTarget) => void }) {
  const [layout, setLayoutState] = useState<Layout>(() => ({ ...DEFAULT, ...read<Partial<Layout>>(KEY, {}) }));
  const setLayout = (next: Layout) => { setLayoutState(next); localStorage.setItem(KEY, JSON.stringify(next)) };
  const [editing, setEditing] = useState(false), [drag, setDrag] = useState<WidgetId | null>(null), [over, setOver] = useState<WidgetId | null>(null);
  const shown = layout.order.filter(w => !layout.hidden.includes(w));
  const move = (from: WidgetId, to: WidgetId) => { if (from === to) return; const o = layout.order.filter(x => x !== from), i = o.indexOf(to); o.splice(i, 0, from); setLayout({ ...layout, order: o }) };
  /** Swap a section with its visible neighbor above or below. */
  const nudge = (w: WidgetId, d: -1 | 1) => { const j = shown.indexOf(w) + d; if (j < 0 || j >= shown.length) return; const other = shown[j], o = [...layout.order], a = o.indexOf(w), b = o.indexOf(other); [o[a], o[b]] = [o[b], o[a]]; setLayout({ ...layout, order: o }) };
  const hide = (w: WidgetId) => setLayout({ ...layout, hidden: [...layout.hidden, w] });
  const unhide = (w: WidgetId) => setLayout({ ...layout, hidden: layout.hidden.filter(x => x !== w) });
  const resize = (w: WidgetId, s: Size) => setLayout({ ...layout, size: { ...layout.size, [w]: s } });
  const hour = new Date().getHours(), greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const apps: [string, Parameters<typeof Icon>[0]['name'], PortalTarget, string][] = [['Production', 'factory', 'production', 'Orders and shop floor'], ['Projects', 'briefcase', 'projects', 'Jobs, schedules and budgets'], ['Inventory', 'boxes', 'inventory', 'Stock, receipts and deliveries'], ['Employees', 'users', 'employees', 'Attendance and team records']];

  const widget = (w: WidgetId): ReactNode => w === 'glance' ? <Glance navigate={navigate} /> : w === 'recent' ? <Recent navigate={navigate} /> : w === 'live' ? <LiveFeed onOpen={() => navigate('production:shop')} /> : w === 'today' ? <Today navigate={navigate} /> : w === 'week' ? <Week navigate={navigate} /> : <News navigate={navigate} />;

  return <div className="home hc">
    <section className="hero"><SkylineArt className="home-skyline" /><div className="hero-content"><span className="eyebrow">{longDay().toUpperCase()}</span><h1>{greet}, Anthony.</h1><p>Here's what's moving through the shop today.</p>
      <div className="launcher">{apps.map(([label, icon, target, sub]) => <button key={label} onClick={() => navigate(target)}><span className="app-icon"><Icon name={icon} /></span><strong>{label}</strong><small>{sub}</small></button>)}</div>
      <div className="home-more-apps"><button onClick={() => navigate('teams')}>Teams</button><button onClick={() => navigate('contacts')}>Contacts</button><button onClick={() => navigate('mywork')}>My work</button></div></div></section>
    <div className="home-body">
      <div className="hc-bar">{editing ? <><span>Drag sections to move them. Pick a width. Hide what you don't use.</span><span className="spacer" />{layout.hidden.length > 0 && <span className="hc-add">Add back: {layout.hidden.map(w => <button key={w} onClick={() => unhide(w)}>+ {NAMES[w]}</button>)}</span>}<button className="hc-link" onClick={() => setLayout(DEFAULT)}>Reset layout</button><button className="button" onClick={() => setEditing(false)}>Done</button></>
        : <><span className="spacer" /><button className="hc-link" onClick={() => setEditing(true)}><Icon name="grid" size={14} /> Customize home</button></>}</div>
      <div className={`hc-grid ${editing ? 'editing' : ''}`}>
        {shown.map(w => <div key={w} className={`hc-w s${layout.size[w] ?? DEFAULT.size[w]} ${drag === w ? 'dragging' : ''} ${over === w && drag !== w ? 'over' : ''}`}
          draggable={editing} onDragStart={e => { setDrag(w); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', w) }} onDragEnd={() => { setDrag(null); setOver(null) }}
          onDragOver={e => { if (!drag) return; e.preventDefault(); setOver(w) }} onDrop={e => { e.preventDefault(); if (drag) move(drag, w); setDrag(null); setOver(null) }}>
          {editing && <div className="hc-tools"><span className="hc-grip" title="Drag to move">⋮⋮</span><strong>{NAMES[w]}</strong><span className="spacer" />
            <button aria-label="Move up" onClick={() => nudge(w, -1)}>↑</button><button aria-label="Move down" onClick={() => nudge(w, 1)}>↓</button>
            <span className="hc-sizes">{([1, 2, 3] as Size[]).map(s => <button key={s} className={(layout.size[w] ?? DEFAULT.size[w]) === s ? 'on' : ''} onClick={() => resize(w, s)} title={['Narrow', 'Medium', 'Full width'][s - 1]}>{['S', 'M', 'L'][s - 1]}</button>)}</span>
            <button aria-label={`Hide ${NAMES[w]}`} onClick={() => hide(w)}>Hide</button></div>}
          <div className={editing ? 'hc-inert' : ''}>{widget(w)}</div>
        </div>)}
        {shown.length === 0 && <div className="hc-empty">Everything is hidden. <button className="hc-link" onClick={() => setLayout(DEFAULT)}>Reset layout</button></div>}
      </div>
    </div>
  </div>;
}

/* ---------- widgets (every number and row is a link) ---------- */

function Glance({ navigate }: { navigate: (t: PortalTarget) => void }) {
  const { tasks } = useProduction();
  const events = useEvents();
  const transfers = useMemo(() => read<Transfer[]>('inventory.transfers.v1', seedTransfers), [events.length]);
  const running = tasks.filter(t => t.state === 'Running').length, qc = tasks.filter(t => t.state === 'Awaiting QC').length, blocked = tasks.filter(t => t.state === 'Blocked').length;
  const receipts = transfers.filter(t => t.type === 'receipt' && (t.state === 'ready' || t.state === 'waiting')).length;
  const inNow = new Set(seedPunches.filter(p => p.date === TODAY && !p.out).map(p => p.empId)).size;
  const tiles: [string, number, string, PortalTarget, boolean?][] = [['Timers running', running, 'On the shop floor now', 'production:shop'], ['Waiting on QC', qc, 'Work orders to check', 'production:workorders'], ['Blocked', blocked, 'Need someone to unblock', 'production:workorders', blocked > 0], ['Receipts to process', receipts, 'Trucks in or on the way', 'inventory:receipts'], ['Clocked in', inNow, 'People working today', 'employees:attendance']];
  return <section className="panel hc-glance"><div className="panel-head"><h2>Shop at a glance</h2><span className="hc-muted">Live. Click any number.</span></div>
    <div className="hc-tiles">{tiles.map(([label, n, sub, target, alert]) => <button key={label} className={`hc-tile ${alert ? 'alert' : ''}`} onClick={() => navigate(target)}><b><Count value={n} /></b><strong>{label}</strong><small>{sub}</small></button>)}</div></section>;
}

// Real visits: each card opens the exact job or MO it names (12/3 fix: it used to open whatever was last selected).
function Recent({ navigate }: { navigate: (t: PortalTarget) => void }) {
  const [visits, setVisits] = useState<Visit[]>(readVisits);
  useEffect(() => { const sync = () => setVisits(readVisits()); window.addEventListener(VISITS_EVENT, sync); return () => window.removeEventListener(VISITS_EVENT, sync) }, []);
  const list = visits.slice(0, 6);
  return <section className="hc-recent"><div className="section-title"><h2>Recently visited</h2><button onClick={() => navigate('mywork')}>View my work</button></div>
    {list.length ? <div className="recent-grid home-recent-six">{list.map(v => <button className="recent-card" key={v.key} onClick={() => openVisit(v)}><span className="recent-icon"><Icon name={v.kind === 'project' ? 'briefcase' : 'file'} /></span><span><strong>{v.title}</strong><small>{v.sub}, {ago(v.at)}</small></span><Icon name="arrow" size={15} /></button>)}</div>
      : <p className="hc-muted">Jobs and manufacturing orders you open show up here.</p>}</section>;
}

const COUNTERS: [string, string, string, PortalTarget][] = [['mo', 'Production', 'draft MOs are waiting to be set up', 'production:orders'], ['qc', 'Production', 'work orders need QC approval', 'production:workorders'], ['receipt', 'Inventory', 'receipts need to be received', 'inventory:receipts'], ['blocked', 'Production', 'work orders are blocked', 'production:workorders']];
function Today({ navigate }: { navigate: (t: PortalTarget) => void }) {
  const { tasks } = useProduction();
  const [done, setDone] = useState<string[]>(() => read('home.today.done.v1', []));
  const toggle = (k: string) => { const n = done.includes(k) ? done.filter(x => x !== k) : [...done, k]; setDone(n); localStorage.setItem('home.today.done.v1', JSON.stringify(n)) };
  const draftMOs = read<{ state: string }[]>('mo.extra.v1', []).filter(m => m.state === 'draft').length + 2;
  const n: Record<string, number> = { mo: draftMOs, qc: tasks.filter(t => t.state === 'Awaiting QC').length, receipt: read<Transfer[]>('inventory.transfers.v1', seedTransfers).filter(t => t.type === 'receipt' && t.state !== 'done' && t.state !== 'cancel').length, blocked: tasks.filter(t => t.state === 'Blocked').length };
  const rows = COUNTERS.filter(c => n[c[0]] > 0);
  return <section className="panel"><div className="panel-head"><h2>For you today</h2><span className="hc-muted">{rows.filter(r => !done.includes(r[0])).length} to do</span></div>
    <div className="hc-today">{rows.map(([k, app, text, target]) => <div key={k} className={done.includes(k) ? 'done' : ''}><button className="hc-check" aria-label={done.includes(k) ? 'Mark not done' : 'Mark done'} onClick={() => toggle(k)}>{done.includes(k) ? '✓' : ''}</button><button className="hc-row" onClick={() => navigate(target)}><span><strong><Count value={n[k]} /> {text}</strong><small>{app}</small></span><Icon name="arrow" size={15} /></button></div>)}
      {rows.length === 0 && <p className="hc-muted hc-pad">Nothing waiting on you.</p>}</div></section>;
}

function Week({ navigate }: { navigate: (t: PortalTarget) => void }) {
  // The next four working days: a holiday, or the trucks and deliveries scheduled that day.
  const days: [string, string, string, string, PortalTarget][] = [0, 1, 2, 3].map(i => {
    const iso = workday(TODAY, i), d = new Date(`${iso}T12:00:00`), holiday = COMPANY_HOLIDAYS.find(([h]) => h === `${iso.slice(5, 7)}/${iso.slice(8)}/${iso.slice(0, 4)}`);
    const trucks = read<Transfer[]>('inventory.transfers.v1', seedTransfers).filter(t => (t.type === 'receipt' || t.type === 'delivery') && t.scheduled.slice(0, 10) === iso && t.state !== 'done' && t.state !== 'cancel').sort((a, b) => a.scheduled.localeCompare(b.scheduled));
    const first = trucks[0], text = holiday ? 'Shop closed' : first ? `${first.partner.split(',')[0]} ${first.type === 'receipt' ? 'delivery' : 'truck'}, ${new Date(first.scheduled).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}${trucks.length > 1 ? ` and ${trucks.length - 1} more` : ''}` : 'No trucks scheduled';
    return [d.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase(), String(d.getDate()), holiday ? holiday[1] : i === 0 ? 'Today' : shortDay(iso), text, holiday ? 'teams:calendar' : first?.type === 'delivery' ? 'inventory:loads' : 'inventory:receipts'];
  });
  return <section className="panel"><div className="panel-head"><h2>This week</h2><button onClick={() => navigate('teams:calendar')}>Calendar</button></div>
    <div className="calendar-list">{days.map(d => <button key={d[1]} onClick={() => navigate(d[4])}><span className={d[2] === 'Today' ? 'date active' : 'date'}><small>{d[0]}</small><b>{d[1]}</b></span><span><strong>{d[2]}</strong><small>{d[3]}</small></span></button>)}</div></section>;
}

// An announcement about a date drops off once that date has passed (`until`, an ISO day).
interface Notice { id: string; title: string; text: string; by: string; when: string; until?: string }
const SEED_NEWS: Notice[] = [{ id: 'a1', title: 'Closed for Thanksgiving', text: 'Shop and office closed Thursday and Friday.', by: 'Cameron', when: 'Nov 20', until: '2026-11-27' }, { id: 'a2', title: 'Safety meeting, Dec 4', text: 'Lockout/tagout on the Rhino 1350.', by: 'Cameron', when: 'Dec 2', until: '2026-12-04' }];
const current = (n: Notice) => { const until = n.until ?? SEED_NEWS.find(s => s.id === n.id)?.until; return !until || until >= TODAY };
function News({ navigate }: { navigate: (t: PortalTarget) => void }) {
  const [all, setNewsState] = useState<Notice[]>(() => read('home.news.v1', SEED_NEWS)), news = all.filter(current);
  const setNews = (n: Notice[]) => { setNewsState(n); localStorage.setItem('home.news.v1', JSON.stringify(n)) };
  const [adding, setAdding] = useState(false), [title, setTitle] = useState(''), [text, setText] = useState('');
  return <section className="panel"><div className="panel-head"><h2>Announcements</h2><button onClick={() => setAdding(a => !a)}>{adding ? 'Cancel' : '+ Post'}</button></div>
    {adding && <div className="hc-post"><input autoFocus value={title} onChange={e => setTitle(e.target.value)} placeholder="Headline" /><textarea value={text} onChange={e => setText(e.target.value)} placeholder="What everyone should know" rows={2} /><button className="button" disabled={!title.trim()} onClick={() => { setNews([{ id: `a${Date.now()}`, title: title.trim(), text: text.trim(), by: 'Anthony', when: 'Just now' }, ...news]); setTitle(''); setText(''); setAdding(false) }}>Post</button></div>}
    <div className="home-announcements">{news.map(a => <div key={a.id} className="hc-news"><button onClick={() => navigate('teams:channels')}><strong>{a.title}</strong><span>{a.text}</span><small>{a.by}, {a.when}</small></button>{a.by === 'Anthony' && <button className="hc-x" aria-label={`Remove ${a.title}`} onClick={() => setNews(news.filter(x => x.id !== a.id))}>×</button>}</div>)}</div></section>;
}
