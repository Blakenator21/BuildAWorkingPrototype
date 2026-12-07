// Shop floor laid out like Odoo's 1CG Shop Floor: stations on top, work orders in the middle, and everything
// about the one you clicked on the right, with its frames, checks, files and buttons. The job name is the big text.
import { useEffect, useReducer, useState } from 'react';
import { deptInfo, jobOf, moDetail, people, type MO, type MOFrame, type Task } from './production-data';
import { QUALITY_STEPS, type QStep } from './quality-steps';
import { ask, openFile, sure } from './Shared';
import { controls, logEvent, readyQty, shownState, previousName, type FloorActions } from './ShopFloorView';
import { FrameLine, StationArt } from './ShopArt';
import { ProductPhoto } from './ProductPhoto';
import './ShopStation.css';

export const STATIONS = ['Shipping and Receiving', 'Rhino 1350', 'Rhino 9700', 'Door Hardware Installation', 'Wrapping Station', 'Specialty', 'Assembly Team 1', 'Assembly Team 2', 'Crating', 'ACM Panel', 'Pre Glazed Systems', 'CMF'];
/** The station bar, grouped the way the shop is split up, so it wraps into short rows instead of scrolling sideways. */
export const STATION_GROUPS: [string, string[]][] = [
  ['Receiving', ['Shipping and Receiving']],
  ['Cutting', ['Rhino 1350', 'Rhino 9700']],
  ['Assembly', ['Assembly Team 1', 'Assembly Team 2', 'Door Hardware Installation', 'Pre Glazed Systems']],
  ['Finishing', ['Specialty', 'Wrapping Station', 'Crating']],
  ['Panels', ['ACM Panel', 'CMF']],
];

/* ---------- small saved stores ---------- */
function useSaved<T extends object>(key: string) {
  const load = (): T => { try { return JSON.parse(localStorage.getItem(key) || '{}') ?? {} } catch { return {} as T } };
  const [value, setValue] = useState<T>(load);
  useEffect(() => { const sync = () => setValue(load()), names = [`${key}-change`, 'storage', 'portal-remount']; names.forEach(n => window.addEventListener(n, sync)); return () => names.forEach(n => window.removeEventListener(n, sync)) }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (fn: (v: T) => T) => { const next = fn(load()); localStorage.setItem(key, JSON.stringify(next)); setValue(next); window.dispatchEvent(new Event(`${key}-change`)) };
  return [value, save] as const;
}

/* ---------- frames through the shop: Odoo's five counts ---------- */
const STAGES = [['inventory', 'Inventory'], ['cutting', 'Cutting'], ['assembly', 'Assembly'], ['shipping', 'Shipping'], ['site', 'Job Site']] as const;
type Counts = Record<typeof STAGES[number][0], number>;
// Until someone counts a frame by hand, its numbers follow the finished work orders.
function countsOf(frame: MOFrame, tasks: Task[], saved?: Partial<Counts>): Counts {
  const done = (test: RegExp) => { const list = tasks.filter(t => test.test(t.operation)); return list.length > 0 && list.every(t => t.state === 'Complete') };
  const base = { inventory: done(/take off/i), cutting: done(/^cut /i), assembly: done(/^assemble/i), shipping: done(/load to deliver/i), site: false };
  return Object.fromEntries(STAGES.map(([k]) => [k, saved?.[k] ?? (base[k] ? frame.qty : 0)])) as Counts;
}
export function useFrameCounts(mo: MO | undefined, tasks: Task[]) {
  const [all, save] = useSaved<Record<string, Partial<Counts>>>('mo.frameStages.v1'), key = (f: MOFrame) => `${mo?.id}:${f.id}`;
  const of = (f: MOFrame) => countsOf(f, tasks, all[key(f)]);
  return { of, where: (f: MOFrame) => { const c = of(f), last = [...STAGES].reverse().find(([k]) => c[k] >= f.qty); return last ? last[1] : 'Not started' }, set: (changes: [MOFrame, Counts][]) => save(v => ({ ...v, ...Object.fromEntries(changes.map(([f, c]) => [key(f), c])) })) };
}
/** The drawn line for one MO. Moving a frame forward passes it through every stop in between; back takes it off them. */
function Line({ mo, t, tasks }: { mo: MO; t: Task; tasks: Task[] }) {
  const frames = moDetail(mo).frames, counts = useFrameCounts(mo, tasks), names = ['Not started', ...STAGES.map(([, l]) => l)];
  const here = (f: MOFrame) => { const c = counts.of(f), v = [f.qty, ...STAGES.map(([k]) => c[k])]; return v.map((n, i) => Math.max(0, n - (v[i + 1] ?? 0))) };
  if (!frames.length) return null;
  return <FrameLine frames={frames} here={here} live={tasks.filter(x => x.state === 'Running').map(x => ['rack', 'saw', 'table', 'truck'][myStage(x)] ?? '')} move={(list, to) => {
    const next = new Map<string, [MOFrame, Counts]>();
    list.forEach(({ f, from }) => { const n = here(f)[from], c = { ...(next.get(f.id)?.[1] ?? counts.of(f)) }; STAGES.forEach(([k], i) => { const stop = i + 1; if (stop > from && stop <= to) c[k] += n; if (stop > to && stop <= from) c[k] -= n }); next.set(f.id, [f, c]) });
    counts.set([...next.values()]); logEvent(t, `${[...new Set(list.map(x => x.f.name))].join(', ')} moved to ${names[to]}`) }} />;
}
const myStage = (t: Task) => /take off/i.test(t.operation) ? 0 : t.dept.startsWith('Rhino') ? 1 : /load to deliver/i.test(t.operation) ? 3 : t.dept.startsWith('Assembly') ? 2 : -1;

function Frames({ mo, t, tasks }: { mo: MO; t: Task; tasks: Task[] }) {
  const frames = moDetail(mo).frames, counts = useFrameCounts(mo, tasks), mine = myStage(t), [picked, setPicked] = useState<string[]>([]), [to, setTo] = useState(mine < 0 ? 0 : mine);
  const room = (f: MOFrame, i: number) => { const c = counts.of(f); return (i ? c[STAGES[i - 1][0]] : f.qty) - c[STAGES[i][0]] };
  const bump = async (f: MOFrame, i: number) => {
    const c = counts.of(f), [k, label] = STAGES[i];
    if (room(f, i) > 0) { counts.set([[f, { ...c, [k]: c[k] + 1 }]]); logEvent(t, `${f.name}: ${c[k] + 1} of ${f.qty} ${label}`); return }
    const next = STAGES[i + 1]; if (!c[k] || (next && c[next[0]] >= c[k])) return;
    if (await sure(`Take one back from ${label}?`, `${f.name} goes from ${c[k]} to ${c[k] - 1}.`, 'Take back')) { counts.set([[f, { ...c, [k]: c[k] - 1 }]]); logEvent(t, `${f.name}: ${label} corrected to ${c[k] - 1}`) }
  };
  const chosen = frames.filter(f => picked.includes(f.id)), can = chosen.filter(f => room(f, to) > 0), pass = () => {
    const [k, label] = STAGES[to]; counts.set(can.map(f => { const c = counts.of(f); return [f, { ...c, [k]: c[k] + room(f, to) }] as [MOFrame, Counts] }));
    logEvent(t, `${can.map(f => f.name).join(', ')} passed to ${label}`); setPicked([]);
  };
  if (!frames.length) return <p className="sf-muted">No frames on this MO yet.</p>;
  const why = (f: MOFrame) => { const c = counts.of(f), i = STAGES.findIndex(([k]) => c[k] < f.qty); return i < 0 ? 'On the job site.' : i === 0 ? 'Waiting for material.' : `Next: ${STAGES[i][1]}, ${f.qty - c[STAGES[i][0]]} to go.` };
  return <><div className="sf-passbar"><label><input type="checkbox" checked={picked.length === frames.length} onChange={e => setPicked(e.target.checked ? frames.map(f => f.id) : [])} /> All</label><select aria-label="Pass frames to" value={to} onChange={e => setTo(Number(e.target.value))}>{STAGES.map(([k, l], i) => <option key={k} value={i}>{l}</option>)}</select><button className="sf-dark" disabled={!can.length} onClick={pass}>{can.length ? `Pass ${can.length} to ${STAGES[to][1]}` : 'Pass frames'}</button></div>
    {chosen.length > can.length && <p className="sf-warn">{chosen.length - can.length} picked {chosen.length - can.length === 1 ? "frame isn't" : "frames aren't"} ready for {STAGES[to][1]}, or already there.</p>}
    <ul className="sf-frames">{frames.map(f => { const c = counts.of(f); return <li key={f.id}><label><input type="checkbox" checked={picked.includes(f.id)} onChange={() => setPicked(p => p.includes(f.id) ? p.filter(x => x !== f.id) : [...p, f.id])} /><strong>{f.name}</strong><span>Qty {f.qty}</span></label>
      <div>{STAGES.map(([k, l], i) => <button key={k} className={`${i === mine ? 'mine' : ''}${c[k] >= f.qty ? ' full' : ''}`} disabled={room(f, i) <= 0 && !c[k]} aria-label={`${f.name} ${l} ${c[k]} of ${f.qty}`} onClick={() => void bump(f, i)}><b>{c[k]}/{f.qty}</b>{l}</button>)}</div><small>{why(f)}</small></li> })}</ul></>;
}

/* ---------- quality checks, the shop's own steps ---------- */
type Check = { ok: boolean; at: string; who: string };
const stepsFor = (t: Task, mo?: MO): QStep[] => { const cassette = mo?.product === 'Cassette Unit Fabrication', name = cassette && t.operation.startsWith('Cut') ? 'Cut Cassette Material' : cassette && t.operation.startsWith('Assemble') ? 'Assemble Cassette' : ({ 'Cut Storefront': 'Cut Storefront Material', 'Vinyl & Bundling': 'Vinyl and Bundling' } as Record<string, string>)[t.operation] ?? t.operation; return QUALITY_STEPS[name] ?? [] };
const operatorName = () => localStorage.getItem('shopfloor.operator.v1') || 'Anthony';
function Checks({ t, steps, saved, set, block }: { t: Task; steps: QStep[]; saved: Record<string, Check>; set: (i: number, c?: Check) => void; block: (reason: string) => void }) {
  if (!steps.length) return <p className="sf-muted">No quality steps are set up for this operation.</p>;
  const mark = (i: number, ok: boolean) => { set(i, { ok, at: new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), who: operatorName() }); logEvent(t, `${steps[i].title}: ${ok ? 'passed' : 'failed'}`) };
  const fail = async (i: number) => { const why = await ask({ title: `${steps[i].title} failed`, text: 'This blocks the work order until it is started again.', label: 'What is wrong', ok: 'Fail and block' }); if (why) { mark(i, false); block(`${steps[i].title}: ${why}`) } };
  return <ul className="sf-checks">{steps.map((s, i) => { const c = saved[i]; return <li key={i} className={c ? c.ok ? 'ok' : 'bad' : ''}><strong>{s.title}</strong>{s.how.map(h => <p key={h}>{h.split(' / ').map((x, n) => <span key={n}>{x}</span>)}</p>)}
    <footer>{c ? <><small>{c.ok ? s.passFail ? 'Passed' : 'Done' : 'Failed'} by {c.who}, {c.at}</small><button onClick={() => set(i)}>Undo</button></> : <><small>To do</small>{s.passFail && <button onClick={() => void fail(i)}>Fail</button>}<button className="sf-dark" onClick={() => mark(i, true)}>{s.passFail ? 'Pass' : 'Done'}</button></>}</footer></li> })}</ul>;
}

function Elapsed({ t }: { t: Task }) {
  const [, tick] = useReducer((x: number) => x + 1, 0), live = t.segments.some(s => !s.end);
  useEffect(() => { if (!live) return; const i = setInterval(tick, 1000); return () => clearInterval(i) }, [live]);
  const open = t.segments.find(x => !x.end), opens = open ? +new Date(`${open.start}:00`) : 0;
  // A shift that hasn't begun yet would sit at 00:00:00 and look broken; say when it starts instead.
  if (open && opens > Date.now()) return <>Starts {new Date(opens).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</>;
  if (!t.segments.length) return <>Not started</>;
  const s = Math.max(0, Math.floor(t.segments.reduce((a, x) => a + ((x.end ? +new Date(`${x.end}:00`) : Date.now()) - +new Date(`${x.start}:00`)), 0) / 1000)), p = (n: number) => String(n).padStart(2, '0');
  return <>{p(Math.floor(s / 3600))}:{p(Math.floor(s % 3600 / 60))}:{p(s % 60)}</>;
}

type Props = { station: string; tasks: Task[]; mos: MO[]; now: string; actions: FloorActions; match: (t: Task) => boolean; saveTask: (t: Task) => void; openMO: (id: string) => void; openOrder: (order: string) => void; openTask: (id: string) => void; setStation: (s: string) => void };
export function stationTasks(station: string, tasks: Task[], mos: MO[]) { const draft = new Set(mos.filter(m => m.state === 'draft' || m.state === 'cancelled').map(m => m.id)); return tasks.filter(t => (station === 'all' || station.split('|').includes(t.dept)) && t.state !== 'Complete' && t.state !== 'Canceled' && !draft.has(t.moId ?? '')) }

export function StationBoard({ station, tasks, mos, now, actions, match, saveTask, openMO, openOrder, openTask, setStation }: Props) {
  const [pick, setPick] = useState(''), [closed, setClosed] = useState<string[]>(['blocked']), [who, setWho] = useState(operatorName), [checks, saveChecks] = useSaved<Record<string, Record<string, Check>>>('mo.checks.v1'), [parts, setParts] = useState(false);
  useEffect(() => { document.body.classList.add('sf-on'); return () => document.body.classList.remove('sf-on') }, []);
  const list = stationTasks(station, tasks, mos).filter(match).sort((a, b) => a.due.localeCompare(b.due)), moOf = (t: Task) => mos.find(m => m.id === t.moId);
  const group = (t: Task) => { const s = shownState(t, tasks); return s === 'Running' || s === 'Paused' || s === 'Awaiting QC' ? 'run' : s === 'Ready' ? 'ready' : 'blocked' };
  const sections = [['run', 'Running / Paused', 'Active or stopped timers'], ['ready', 'Ready To Start', 'Can run at this station'], ['blocked', 'Blocked', 'Waiting on prior work or parts']] as const;
  const chosen = tasks.find(t => t.id === pick), t = chosen ?? list.find(x => group(x) === 'run') ?? list.find(x => group(x) === 'ready') ?? list[0], mo = t && moOf(t);
  const label = (x: Task) => { const s = shownState(x, tasks); return s === 'Planned' ? 'Waiting' : s === 'Awaiting QC' ? 'Quality check' : s === 'Complete' ? 'Done' : s };
  const due = (d: string) => new Date(`${d}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), late = (x: Task) => x.due < now.slice(0, 10);
  const sheetsOf = (x: Task) => { const m = moOf(x), all = m ? moDetail(m).worksheets.filter(w => w.file && (w.center === x.dept || (w.center.startsWith('Assembly') && x.dept.startsWith('Assembly')))) : []; return all.length ? all : x.worksheet ? [{ center: x.dept, name: 'Worksheet', file: x.worksheet }] : [] };
  const left = (x: Task) => stepsFor(x, moOf(x)).filter((_, i) => !checks[x.id]?.[i]?.ok).length;
  const c = t && controls(t, tasks, now, actions), finish = async () => { if (!t || !c?.done.run) return; const n = left(t); if (n && !await sure(`${n} quality ${n === 1 ? 'check is' : 'checks are'} not passed`, 'Mark it done anyway?', 'Mark done')) return; c.done.run() };
  const detail = mo && moDetail(mo), steps = t ? tasks.filter(x => x.order === t.order && x.state !== 'Canceled').sort((a, b) => a.step - b.step) : [], blocker = t?.blocker && (typeof t.blocker === 'string' ? t.blocker : `${t.blocker.reason} (${t.blocker.owner})`);
  return <div className="sf">
    <aside className="sf-who"><label>Operator<select value={who} onChange={e => { setWho(e.target.value); localStorage.setItem('shopfloor.operator.v1', e.target.value) }}>{people.map(p => <option key={p.id}>{p.name}</option>)}</select></label><p>Starts, passes and checks are saved under this name.</p></aside>
    <section className="sf-list">{t && <div className="sf-hero"><p><strong>{jobOf(t.jobId).name}</strong>{t.sequence && `, Seq ${t.sequence}`} <span>{mo ? 'Drag a frame to its next stop. Or tap a few, then tap where they go.' : t.item}</span></p>{mo && detail?.frames.length ? <Line key={mo.id} mo={mo} t={t} tasks={steps} /> : <div className="sa-line plain">{steps.map(x => <button key={x.id} className={x.id === t.id ? 'on' : ''} onClick={() => setPick(x.id)}><StationArt station={x.dept} live={x.state === 'Running'} /><span>{x.operation}</span><i><b style={{ width: `${x.required ? Math.min(100, x.done / x.required * 100) : 0}%` }} /></i><small>{x.done} / {x.required} {x.unit}</small></button>)}</div>}</div>}<header><h2>Work Orders</h2><span>{list.length} visible</span></header>
      {sections.map(([k, title, sub]) => { const rows = list.filter(x => group(x) === k), open = !closed.includes(k) || !!(rows.length && rows.length === list.length); return <section key={k} className={`sf-group ${k}`}><button aria-expanded={open} onClick={() => setClosed(v => v.includes(k) ? v.filter(x => x !== k) : [...v, k])}><span><strong>{title}</strong><small>{sub}</small></span><b>{rows.length}</b><i>{open ? '−' : '+'}</i></button>
        {open && rows.length > 0 && <div className="sf-cards">{rows.map(x => { const j = jobOf(x.jobId), m = moOf(x), q = stepsFor(x, m).length, s = sheetsOf(x).length, cx = controls(x, tasks, now, actions); return <article key={x.id} className={t?.id === x.id ? 'on' : ''} onClick={() => setPick(x.id)}>
          <div className="sf-line"><span>{x.order}</span><em className={k}>{label(x)}</em></div>
          <button className="sf-job" onClick={() => setPick(x.id)}>{j.name}</button><p className="sf-seq">{j.number}{x.sequence && `, Seq ${x.sequence}`}</p>
          <p>{m?.product ?? x.item}</p><p>{x.operation}, {x.dept}</p><p>{x.done} / {x.required} {x.unit}, <span className={late(x) ? 'sf-late' : ''}>due {due(x.due)}</span></p>
          <footer>{m && <span>{moDetail(m).frames.length} frames</span>}{s > 0 && <span>{s} {s === 1 ? 'sheet' : 'sheets'}</span>}{q > 0 && <span>{q} QC</span>}{(cx.running || cx.canStart) && <button onClick={e => { e.stopPropagation(); setPick(x.id); cx.toggle() }}>{cx.running ? 'Pause' : 'Start'}</button>}</footer></article> })}</div>}</section> })}
      {!list.length && <p className="sf-muted">Nothing at this station matches.</p>}</section>
    {t && c && <aside className={`sf-panel${chosen ? ' chosen' : ''}`} aria-label="Work order"><div className="sf-scroll" key={t.id}>
      <header><div><h2>{jobOf(t.jobId).name}</h2><p>{t.sequence && `Seq ${t.sequence}, `}{t.operation}</p><small>{t.order}</small></div><em className={group(t)}>{label(t)}</em><button className="sf-x" aria-label="Close" onClick={() => setPick('')}>×</button></header>
      {c.isStale && <p className="sf-warn">The timer was left on overnight. <button onClick={() => openTask(t.id)}>Fix it in the work order</button></p>}
      <dl className="sf-tiles">{[['Job', `${jobOf(t.jobId).number} - ${jobOf(t.jobId).name}`], ['MO', t.order], ['Sequence', t.sequence || 'Not set'], ['System', mo?.system ?? 'Not set'], ['Product', mo?.product ?? t.item], ['Work Center', t.dept], ['Quantity', `${t.done} / ${t.required} ${t.unit}`], ['Elapsed', <Elapsed key="e" t={t} />], ['Color / Finish', jobOf(t.jobId).color], ['Due', due(t.due)]].map(([k, v]) => <div key={String(k)}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <h3>Routing</h3><div className="sf-route">{steps.map(x => <button key={x.id} className={`${x.id === t.id ? 'on' : ''}${x.state === 'Complete' ? ' done' : ''}`} title={`${x.operation}: ${label(x)}`} onClick={() => { if (station !== 'all' && !station.split('|').includes(x.dept)) setStation(x.dept); setPick(x.id) }}>{x.state === 'Complete' && '✓ '}{x.dept}<small>{x.operation}</small></button>)}</div>
      <h3>Instructions</h3><p className={blocker ? 'sf-warn' : 'sf-muted'}>{blocker ? `Blocked: ${blocker}` : readyQty(t, tasks) < t.required ? `${readyQty(t, tasks)} of ${t.required} ${t.unit} handed over from ${previousName(t, tasks)}.` : `Everything is here from the step before. Planned ${t.plannedHours} labor hours${t.crew ? `, crew of ${t.crew}` : ''}.`}</p>
      <h3>Station Worksheets</h3>{sheetsOf(t).length ? <ul className="sf-files">{sheetsOf(t).map(w => <li key={w.center + w.file}><button onClick={() => openFile(`mo:${t.moId}:${w.center}`, w.file)}>{w.file}</button></li>)}</ul> : <p className="sf-muted">No sheet attached for this station.</p>}
      {mo && <><h3>Frames</h3><Frames mo={mo} t={t} tasks={steps} /></>}
      <h3>Quality Checks</h3><Checks t={t} steps={stepsFor(t, mo)} saved={checks[t.id] ?? {}} set={(i, v) => saveChecks(all => { const mine = { ...all[t.id] }; if (v) mine[i] = v; else delete mine[i]; return { ...all, [t.id]: mine } })} block={reason => saveTask({ ...t, state: 'Blocked', blocker: { reason, owner: deptInfo[t.dept]?.lead ?? operatorName() }, segments: t.segments.map(s => s.end ? s : { ...s, end: now }) })} />
      {detail && <><h3>Components <button className="sf-link" onClick={() => setParts(p => !p)}>{parts ? 'Hide' : `Show (${detail.components.length})`}</button></h3>{parts && <table><thead><tr><th>Photo</th><th>Profile</th><th>Color</th><th>Size</th><th>Qty</th></tr></thead><tbody>{detail.components.map(x => <tr key={x.id}><td><ProductPhoto code={x.code} /></td><td><strong>{x.code}</strong><small>{x.description}</small></td><td>{x.color}</td><td>{x.size && `${x.size} ft`}</td><td>{x.qty}</td></tr>)}</tbody></table>}</>}
    </div><footer className="sf-do"><button className="start" disabled={c.running || (!c.canStart && t.state !== 'Blocked')} onClick={() => actions.start(t)}>{t.state === 'Blocked' ? 'Unblock and start' : 'Start'}</button><button disabled={!c.running} onClick={() => actions.pause(t)}>Pause</button>{c.canPass > 0 && ['Running', 'Paused'].includes(t.state) && !c.isStale && <button onClick={() => actions.one(t)}>+1</button>}<button className="sf-dark" disabled={!c.done.run} onClick={() => void finish()}>{c.done.label === 'Blocked' ? 'Mark Done' : c.done.label.replace('Mark as Done', 'Mark Done')}</button><button className="sf-link" onClick={() => mo ? openMO(mo.id) : openOrder(t.order)}>{mo ? 'Open MO' : 'Open order'}</button><button className="sf-link" onClick={() => openTask(t.id)}>Work order</button></footer></aside>}
  </div>;
}
