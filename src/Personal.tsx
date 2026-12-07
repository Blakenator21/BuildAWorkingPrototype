// Make it yours: Ctrl+K finds any record or page (a barcode scanner types into it too), pinned pages,
// a starting Home per role, row spacing and simple alert rules. Saved in this browser.
import { useEffect, useMemo, useState } from 'react';
import { Button, Icon } from './App';
import { buyItems, isLow, readOrders } from './buy-store';
import { seedEmployees } from './employee-data';
import { doors, sticks } from './inv-odoo-data';
import { useExtraMOs } from './mo-store';
import { NAV } from './Nav';
import { jobOf, jobs, seedMOs } from './production-data';
import { useProduction } from './production-store';
import { ALL_BAY_LOCATIONS } from './rack-data';
import { postNotice, sure } from './Shared';
import { TODAY } from './today';
import './Personal.css';

const read = <T,>(k: string, f: T): T => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? f } catch { return f } };
const goTo = (t: string) => window.dispatchEvent(new CustomEvent('portal-navigate', { detail: t }));
const APP: Record<string, string> = { projects: 'Projects', production: 'Production', inventory: 'Inventory', purchase: 'Purchase', employees: 'Employees', teams: 'Teams', contacts: 'Contacts' };
const PAGES = Object.entries(NAV).flatMap(([app, groups]) => groups.flatMap(g => g.views.map(([v, label]) => ({ target: `${app}:${v}`, label, app: APP[app] ?? app }))));
const pageLike = (app: string, label: RegExp) => PAGES.find(p => p.target.startsWith(app) && label.test(p.label))?.target ?? app;

/* ---------- pinned pages ---------- */
const PINS = 'portal.pins.v1';
function usePins() {
  const [pins, set] = useState<string[]>(() => read(PINS, []));
  useEffect(() => { const f = () => set(read(PINS, [])); window.addEventListener('portal-pins', f); window.addEventListener('portal-remount', f); return () => { window.removeEventListener('portal-pins', f); window.removeEventListener('portal-remount', f) } }, []);
  const save = (next: string[]) => { localStorage.setItem(PINS, JSON.stringify(next)); window.dispatchEvent(new Event('portal-pins')) };
  return { pins, save, toggle: (t: string) => save(pins.includes(t) ? pins.filter(x => x !== t) : [...pins, t]) };
}
export function PinnedPages() {
  const { pins } = usePins(), list = pins.map(t => PAGES.find(p => p.target === t)).filter(p => !!p);
  return list.length ? <div className="pz-pins"><small>PINNED</small>{list.map(p => <button key={p.target} title={p.app} onClick={() => goTo(p.target)}><span>{p.label}</span></button>)}</div> : null;
}

/* ---------- find anything ---------- */
type Hit = { key: string; kind: string; title: string; sub: string; run: () => void; exact?: string[]; page?: string };
const inList = (target: string, text: string) => () => { goTo(target); window.setTimeout(() => window.dispatchEvent(new CustomEvent('inv-find', { detail: text })), 300) };
const openMO = (id: string) => () => { sessionStorage.setItem('mo.selected', id); goTo('production:detail') };
const openJob = (id: string) => () => { localStorage.setItem('projects.selected', id); goTo('projects:overview') };
const openPO = (id: string) => () => { localStorage.setItem('purchase.selected', id); goTo('purchase:po') };

export function FindAnything({ open, close }: { open: boolean; close: () => void }) {
  const [q, setQ] = useState(''), [at, setAt] = useState(0), [extra] = useExtraMOs(), { pins, toggle } = usePins();
  useEffect(() => { if (open) { setQ(''); setAt(0) } }, [open]);
  const all = useMemo<Hit[]>(() => !open ? [] : [
    { key: 'a1', kind: 'Action', title: 'New manufacturing order', sub: 'Production', run: () => goTo('production:new') },
    { key: 'a2', kind: 'Action', title: 'Import or export a list', sub: 'Data Center', run: () => goTo('data') },
    { key: 'a3', kind: 'Action', title: 'See what needs ordering', sub: 'Purchase', run: () => goTo('purchase:needs') },
    { key: 'a4', kind: 'Action', title: 'Settings', sub: 'Home, spacing, pins and alerts', run: () => window.dispatchEvent(new Event('portal-settings')) },
    ...PAGES.map(p => ({ key: p.target, kind: 'Page', title: p.label, sub: p.app, page: p.target, run: () => goTo(p.target) })),
    ...jobs.map(j => ({ key: `j${j.id}`, kind: 'Job', title: `${j.number} ${j.name}`, sub: j.gc, exact: [j.number], run: openJob(j.id) })),
    ...[...seedMOs, ...extra].map(m => ({ key: `m${m.id}`, kind: 'MO', title: m.ref, sub: `${jobOf(m.jobId).number} seq ${m.sequence} ${m.product}`, exact: [m.ref, m.id], run: openMO(m.id) })),
    ...readOrders().map(p => ({ key: `p${p.id}`, kind: 'PO', title: p.ref, sub: `${p.vendor} ${p.job}`, exact: [p.ref], run: openPO(p.id) })),
    ...seedEmployees.map(e => ({ key: `e${e.id}`, kind: 'Person', title: e.name, sub: `${e.company}, ${e.dept}`, run: () => goTo('employees:attendance') })),
    ...ALL_BAY_LOCATIONS.map(b => ({ key: `r${b}`, kind: 'Rack', title: b, sub: 'Sticks in this bay', exact: [b], run: inList('inventory:overview', b) })),
    ...doors.map(d => ({ key: `d${d.id}`, kind: 'Door', title: String(d.name), sub: `${d.door_number ?? ''} ${d.job ?? ''}`, exact: [String(d.name)], run: inList(pageLike('inventory', /all doors/i), String(d.name)) })),
    ...sticks.map(s => ({ key: s.id, kind: 'Stick', title: String(s.name), sub: `${s.product} ${s.job} ${s.rack}`, exact: [String(s.name), String(s.barcode || s.name)], run: inList('inventory:overview', String(s.name)) })),
  ], [open, extra]);
  const hits = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean), code = q.trim().toLowerCase();
    if (!words.length) return all.filter(h => h.kind === 'Action' || (h.page && pins.includes(h.page))).slice(0, 12);
    const exact = all.filter(h => h.exact?.some(x => x.toLowerCase() === code));
    const rest: Hit[] = [], per: Record<string, number> = {};
    for (const h of all) { if (exact.includes(h) || (per[h.kind] ?? 0) >= 5) continue; const text = `${h.kind} ${h.title} ${h.sub}`.toLowerCase(); if (words.every(w => text.includes(w))) { per[h.kind] = (per[h.kind] ?? 0) + 1; rest.push(h) } }
    return [...exact, ...rest].slice(0, 24);
  }, [all, q, pins]);
  if (!open) return null;
  const pick = (h?: Hit) => { if (!h) return; close(); h.run() };
  return <div className="overlay" onMouseDown={close}><div className="palette" role="dialog" aria-label="Find anything" onMouseDown={e => e.stopPropagation()}>
    <div className="palette-search"><Icon name="search" /><input autoFocus value={q} onChange={e => { setQ(e.target.value); setAt(0) }} placeholder="Find a job, MO, PO, stick, rack, door or page. Or scan a barcode." onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt(a => Math.min(hits.length - 1, a + 1)) } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(a => Math.max(0, a - 1)) } else if (e.key === 'Enter') { e.preventDefault(); pick(hits[at]) } else if (e.key === 'Escape') close() }} /><kbd>ESC</kbd></div>
    <div className="pz-hits">{hits.map((h, i) => <div key={h.key} className={i === at ? 'on' : ''} onMouseEnter={() => setAt(i)}><button onClick={() => pick(h)}><em>{h.kind}</em><strong>{h.title}</strong><small>{h.sub}</small></button>{h.page && <button className="pz-pin" onClick={() => toggle(h.page!)}>{pins.includes(h.page) ? 'Unpin' : 'Pin'}</button>}</div>)}{!hits.length && <p>Nothing matches "{q}".</p>}</div>
  </div></div>;
}

/* ---------- alert rules ---------- */
type When = 'blocked' | 'hold' | 'late' | 'low';
type Rule = { id: string; when: When; who: string; on: boolean };
const RULES = 'portal.rules.v1', SEEN = 'portal.rules.seen.v1';
const WHEN: Record<When, string> = { blocked: 'A work order is blocked', hold: 'Pieces are on QC hold', late: 'A purchase order is late', low: 'A stocked item is low' };

export function RuleWatch() {
  const { tasks } = useProduction();
  useEffect(() => {
    const check = () => {
      const rules = read<Rule[]>(RULES, []).filter(r => r.on); if (!rules.length) return;
      const seen = read<string[]>(SEEN, []), now: string[] = [];
      const find: Record<When, () => [string, string, string][]> = {
        blocked: () => tasks.filter(t => t.state === 'Blocked').map(t => [t.id, `${t.order} ${t.operation}`, 'production:workorders']),
        hold: () => tasks.filter(t => t.held > 0).map(t => [t.id, `${t.order}: ${t.held} ${t.unit} on hold`, 'production:workorders']),
        late: () => readOrders().filter(p => p.state === 'purchase' && p.expected.slice(0, 10) < TODAY && p.lines.some(l => l.received < l.qty)).map(p => [p.id, `${p.ref} from ${p.vendor}`, 'purchase:toreceive']),
        low: () => buyItems().filter(isLow).map(i => [i.id, i.name, 'purchase:needs']),
      };
      rules.forEach(r => { const hits = find[r.when](); hits.forEach(h => now.push(`${r.id}|${h[0]}`)); const fresh = hits.filter(h => !seen.includes(`${r.id}|${h[0]}`)); if (fresh.length) postNotice(`${r.who ? `For ${r.who}: ` : ''}${WHEN[r.when]}`, fresh.slice(0, 3).map(h => h[1]).join(', ') + (fresh.length > 3 ? ` and ${fresh.length - 3} more` : ''), fresh[0][2]) });
      if (JSON.stringify(now) !== JSON.stringify(seen)) localStorage.setItem(SEEN, JSON.stringify(now));
    };
    check(); const t = window.setInterval(check, 30000); window.addEventListener('portal-rules', check);
    return () => { window.clearInterval(t); window.removeEventListener('portal-rules', check) };
  }, [tasks]);
  return null;
}

/* ---------- settings ---------- */
const HOME = 'home.layout.v2', ORDER = ['glance', 'recent', 'live', 'today', 'week', 'news'];
const first = (...w: string[]) => [...w, ...ORDER.filter(x => !w.includes(x))];
const ROLES: { name: string; note: string; home: object; pins: string[] }[] = [
  { name: 'Office and PMs', note: 'Your day, then the jobs', home: { order: first('today', 'week', 'recent'), hidden: ['live'], size: { today: 2, week: 1, recent: 3, glance: 3, news: 3 } }, pins: ['projects:schedule', 'projects:budgets', 'purchase:orders'] },
  { name: 'Shipping and receiving', note: 'Receipts, sticks and trucks', home: { order: first('today', 'glance'), hidden: ['news', 'live'], size: { today: 3, glance: 3, recent: 2, week: 1 } }, pins: ['inventory:receipts', 'inventory:overview', 'inventory:loads'] },
  { name: 'Shop lead', note: 'The floor first', home: { order: first('live', 'glance'), hidden: ['news', 'week'], size: { live: 3, glance: 3, today: 2, recent: 1 } }, pins: ['production:shop', 'production:workorders', 'production:todo'] },
  { name: 'Whole company', note: 'Everything at a glance', home: { order: first('glance', 'live', 'week'), hidden: [], size: { glance: 3, live: 3, week: 1, today: 1, news: 1, recent: 3 } }, pins: ['production:shop', 'projects:budgets', 'purchase:needs'] },
];

export function SettingsHost() {
  const [open, setOpen] = useState(false), [rules, setRulesState] = useState<Rule[]>(() => read(RULES, [])), [density, setDensity] = useState(() => localStorage.getItem('portal.density') || 'standard'), [role, setRole] = useState(() => localStorage.getItem('portal.role') || ''), { pins, save, toggle } = usePins();
  useEffect(() => { const f = () => setOpen(true); window.addEventListener('portal-settings', f); return () => window.removeEventListener('portal-settings', f) }, []);
  if (!open) return null;
  const setRules = (next: Rule[]) => { setRulesState(next); localStorage.setItem(RULES, JSON.stringify(next)); window.dispatchEvent(new Event('portal-rules')) };
  const edit = (id: string, patch: Partial<Rule>) => setRules(rules.map(r => r.id === id ? { ...r, ...patch } : r));
  const space = (v: string) => { setDensity(v); localStorage.setItem('portal.density', v); document.documentElement.dataset.density = v };
  const useRole = async (r: typeof ROLES[number]) => { if (localStorage.getItem(HOME) && !await sure(`Use the ${r.name} Home?`, 'It replaces your Home layout and pinned pages.', 'Use it')) return; localStorage.setItem(HOME, JSON.stringify(r.home)); localStorage.setItem('portal.role', r.name); setRole(r.name); save(r.pins.filter(t => PAGES.some(p => p.target === t))); window.dispatchEvent(new Event('portal-remount')) };
  const reset = async () => { if (!await sure('Reset your settings?', 'Home layout, pins, spacing and alert rules go back to the start. Records are not touched.', 'Reset')) return; [HOME, 'portal.role', SEEN].forEach(k => localStorage.removeItem(k)); setRole(''); save([]); setRules([]); space('standard'); window.dispatchEvent(new Event('portal-remount')) };
  return <div className="overlay" onMouseDown={() => setOpen(false)}><section className="pz-settings" role="dialog" aria-label="Settings" onMouseDown={e => e.stopPropagation()} onKeyDown={e => e.key === 'Escape' && setOpen(false)}>
    <header><h2>Settings</h2><Button onClick={() => setOpen(false)}>Done</Button></header>
    <h3>Home for your role</h3><div className="pz-roles">{ROLES.map(r => <button key={r.name} className={role === r.name ? 'on' : ''} onClick={() => void useRole(r)}><strong>{r.name}</strong><small>{r.note}</small></button>)}</div>
    <h3>Row spacing</h3><div className="pz-line">{['compact', 'standard', 'roomy'].map(v => <button key={v} className={density === v ? 'on' : ''} onClick={() => space(v)}>{v[0].toUpperCase() + v.slice(1)}</button>)}</div>
    <h3>Pinned pages</h3><div className="pz-line">{pins.map(t => <button key={t} title="Unpin" onClick={() => toggle(t)}>{PAGES.find(p => p.target === t)?.label ?? t} ×</button>)}<select aria-label="Pin a page" value="" onChange={e => e.target.value && toggle(e.target.value)}><option value="">Pin a page</option>{PAGES.filter(p => !pins.includes(p.target)).map(p => <option key={p.target} value={p.target}>{p.app}: {p.label}</option>)}</select></div>
    <h3>Alerts</h3><p>When this happens, the bell shows an alert with the person's name. It shows in this browser only. Nothing is emailed.</p>
    {rules.map(r => <div className="pz-rule" key={r.id}><input type="checkbox" aria-label="On" checked={r.on} onChange={() => edit(r.id, { on: !r.on })} /><select aria-label="When" value={r.when} onChange={e => edit(r.id, { when: e.target.value as When })}>{Object.entries(WHEN).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><input aria-label="Who to alert" value={r.who} placeholder="Who should know" onChange={e => setRulesState(rules.map(x => x.id === r.id ? { ...x, who: e.target.value } : x))} onBlur={() => setRules(rules)} /><button onClick={() => setRules(rules.filter(x => x.id !== r.id))}>Remove</button></div>)}
    <Button secondary onClick={() => setRules([...rules, { id: `r${Date.now()}`, when: 'blocked', who: '', on: true }])}>Add an alert</Button>
    <footer><button onClick={() => void reset()}>Reset to default</button></footer>
  </section></div>;
}
