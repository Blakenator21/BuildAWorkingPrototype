// TEST PAGE: one job on one screen. The building is drawn from the fab schedule, a click opens an elevation beside it,
// and sequences are dragged onto shop weeks. Everything saves to the same record as the other Projects pages.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { Button } from './App';
import { IMPORT_HELP, dueOf, madeOf, planSchedule, releasedOf, sentOf } from './FabSchedule';
import { doors as seedDoors, sticks as seedSticks } from './inv-odoo-data';
import { useModel } from './inventory-model-store';
import { useLabor } from './Labor';
import { seedProjects, type Elevation, type Project, type Sequence } from './project-data';
import { FilesButton, useProjectRecord, type ProjectRecord } from './ProjectsRecord';
import { ImportDialog } from './SpreadsheetImport';
import { addDays, TODAY } from './today';
import './JobLive.css';

type Stage = 'sheet' | 'ready' | 'shop' | 'made' | 'sent';
type Line = { s: Sequence; e: Elevation; stage: Stage; due: string; late: boolean };
const STAGES: [Stage, string][] = [['sheet', 'Needs fab sheet'], ['ready', 'Ready to release'], ['shop', 'In the shop'], ['made', 'Fabricated'], ['sent', 'Delivered']];
const stageOf = (s: Sequence, e: Elevation): Stage => sentOf(s, e) || s.status === 'Shipped' || s.status === 'Installed' ? 'sent' : madeOf(s, e) ? 'made' : releasedOf(s, e) > 0 ? 'shop' : e.fabSheet ? 'ready' : 'sheet';
const monday = (iso: string) => addDays(iso, -((new Date(`${iso}T12:00:00`).getDay() + 6) % 7));
const day = (iso: string) => iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'no date';
const byNumber = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
const go = (to: string) => window.dispatchEvent(new CustomEvent('portal-navigate', { detail: to }));
const read = <T,>(k: string, f: T): T => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? f } catch { return f } };
const allProjects = (): Project[] => [...seedProjects, ...read<Project[]>('projects.extra.v1', [])].map(p => { const e = read<{ sequences?: Sequence[]; fields?: Partial<Project> }>(`projects.record.${p.id}`, {}); return { ...p, ...e.fields, sequencesList: e.sequences || p.sequencesList } });
const framesIn = (s: Sequence) => s.elevations.reduce((a, e) => a + (['made', 'sent'].includes(stageOf(s, e)) ? 0 : e.qty), 0);

function Frame({ e, big }: { e: Elevation; big?: boolean }) {
  const cols = Math.min(12, Math.max(1, e.panels)), rows = Math.min(6, Math.max(1, e.rows));
  return <span className={`jl-frame${big ? ' big' : ''}`} style={{ '--c': cols, '--r': rows } as CSSProperties}>{Array.from({ length: cols * rows }, (_, i) => <i key={i} />)}</span>;
}

export function JobLive({ id, onPick, onView }: { id: string; onPick: (id: string) => void; onView: (v: 'overview' | 'list' | 'documents') => void }) {
  const rec = useProjectRecord(id);
  // Wide page: the side menu narrows to its icons while this is open, like every full-width page.
  useEffect(() => { document.body.classList.add('wide-on'); return () => document.body.classList.remove('wide-on') }, []);
  return rec ? <Job key={id} rec={rec} onPick={onPick} onView={onView} /> : null;
}

function Job({ rec, onPick, onView }: { rec: ProjectRecord; onPick: (id: string) => void; onView: (v: 'overview' | 'list' | 'documents') => void }) {
  const p = rec.project, [open, setOpen] = useState(''), [stage, setStage] = useState<Stage[]>([]), [hot, setHot] = useState<string[]>([]), [more, setMore] = useState(false), [importing, setImporting] = useState(false);
  const lines = useMemo<Line[]>(() => p.sequencesList.flatMap(s => s.elevations.map(e => { const st = stageOf(s, e), due = dueOf(s, e); return { s, e, stage: st, due, late: st !== 'sent' && !!due && due < TODAY } })), [p.sequencesList]);
  const hasFloors = lines.some(l => l.e.floor), floors = useMemo(() => { const m = new Map<string, Line[]>(); lines.forEach(l => { const k = hasFloors ? l.e.floor || 'No floor' : `Seq ${l.s.name}`; (m.get(k) ?? m.set(k, []).get(k)!).push(l) }); return [...m].sort((a, b) => a[0] === 'No floor' ? 1 : b[0] === 'No floor' ? -1 : byNumber(b[0], a[0])) }, [lines, hasFloors]);
  const write = (fn: (all: Sequence[]) => Sequence[], note: string) => rec.update(e => ({ ...e, sequences: fn(e.sequences || p.sequencesList) }), note);
  const patch = (ids: string[], fn: (e: Elevation, s: Sequence) => Partial<Elevation>, note: string) => { const set = new Set(ids); write(all => all.map(s => ({ ...s, elevations: s.elevations.map(e => set.has(e.id) ? { ...e, ...fn(e, s) } : e) })), note) };
  const frames = (list: Line[]) => list.reduce((a, l) => a + l.e.qty, 0), total = frames(lines), current = lines.find(l => l.e.id === open);
  const shown = floors.flatMap(([, l]) => l), step = (n: number) => { const i = shown.findIndex(l => l.e.id === open); if (i >= 0) setOpen(shown[(i + n + shown.length) % shown.length].e.id) };

  // What is holding the job up, worst first. Every line carries the step that clears it.
  const issues = useMemo(() => {
    const out: { text: string; button: string; run: () => void; rank: string }[] = [];
    [...p.sequencesList].forEach(s => {
      const mine = lines.filter(l => l.s.id === s.id), first = (list: Line[]) => [...list].sort((a, b) => (a.due || '9').localeCompare(b.due || '9'))[0];
      const noSheet = mine.filter(l => l.stage === 'sheet'), ready = mine.filter(l => l.stage === 'ready'), late = mine.filter(l => l.late && (l.stage === 'shop' || l.stage === 'made'));
      const when = (l: Line) => l.due ? l.late ? `was due ${day(l.due)}` : `due ${day(l.due)}` : 'no delivery date';
      if (noSheet.length) { const f = first(noSheet); out.push({ text: `Sequence ${s.name} is missing ${noSheet.length} fab sheet${noSheet.length > 1 ? 's' : ''}, ${when(f)}`, button: 'Show them', rank: `${f.due || '9'}0`, run: () => { setStage(['sheet']); setHot([s.id]); setOpen(f.e.id) } }) }
      if (ready.length) { const f = first(ready); out.push({ text: `Sequence ${s.name} has ${frames(ready)} frame${frames(ready) > 1 ? 's' : ''} ready to release, ${when(f)}`, button: 'Release to the shop', rank: `${f.due || '9'}1`, run: () => patch(ready.map(l => l.e.id), e => ({ released: e.qty }), `Sequence ${s.name}: ${frames(ready)} frames released to the shop`) }) }
      if (late.length) { const f = first(late); out.push({ text: `Sequence ${s.name} has ${frames(late)} frame${frames(late) > 1 ? 's' : ''} not delivered, ${when(f)}`, button: 'Show them', rank: `${f.due}2`, run: () => { setStage([]); setHot([s.id]); setOpen(f.e.id) } }) }
    });
    return out.sort((a, b) => a.rank.localeCompare(b.rank));
  }, [lines, p.sequencesList]); // eslint-disable-line react-hooks/exhaustive-deps

  const keys = (e: KeyboardEvent) => { if (!current || (e.target as HTMLElement).closest('input,select,textarea,.jl-chip')) return; if (e.key === 'Escape') setOpen(''); if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1) };
  return <div className="jl" onKeyDown={keys}>
    <header className="jl-top"><label>Job<select value={p.id} onChange={e => onPick(e.target.value)}>{allProjects().map(x => <option key={x.id} value={x.id}>{x.number} {x.name}</option>)}</select></label>
      <nav><button onClick={() => setImporting(true)}>Import fab schedule</button></nav></header>

    <section className="jl-hero"><div><h1>{p.name}</h1><p>{p.number}, {p.color}</p></div>
      <div className="jl-count"><strong>{frames(lines.filter(l => l.stage === 'sent'))}</strong><span>of {total} frames delivered</span></div></section>

    {issues.length > 0 ? <section className={`jl-now${issues[0].text.includes('was due') ? ' bad' : ''}`}><ul>{(more ? issues : issues.slice(0, 1)).map(i => <li key={i.text}><strong>{i.text}</strong><button onClick={i.run}>{i.button}</button></li>)}</ul>{issues.length > 1 && <button className="jl-more" onClick={() => setMore(m => !m)}>{more ? 'Show less' : `${issues.length - 1} more`}</button>}</section>
      : lines.length > 0 && <section className="jl-now"><strong>Nothing is holding this job up.</strong></section>}

    {!lines.length ? <section className="jl-none"><h2>No fab schedule yet</h2><p>Import the Excel and the building draws itself.</p><Button onClick={() => setImporting(true)}>Import fab schedule</Button></section> : <>
      <div className="jl-legend" role="group" aria-label="Show one stage">{STAGES.map(([k, l]) => { const n = frames(lines.filter(x => x.stage === k)); return <button key={k} className={`${k}${stage.includes(k) ? ' on' : ''}`} aria-pressed={stage.includes(k)} disabled={!n} onClick={() => setStage(s => s.includes(k) ? s.filter(x => x !== k) : [...s, k])}><i />{l} <b>{n}</b></button> })}{(stage.length > 0 || hot.length > 0) && <button className="jl-clear" onClick={() => { setStage([]); setHot([]) }}>Show all</button>}</div>
      <div className={`jl-stage${current ? ' with' : ''}`}>
        <div className="jl-building">{floors.map(([name, list]) => <div className="jl-floor" key={name}><span className="jl-level">{hasFloors && /^\d/.test(name) ? `Level ${name}` : name}</span><div className="jl-wall">
          {list.map(l => <button key={l.e.id} className={`jl-el ${l.stage}${open === l.e.id ? ' open' : ''}${(stage.length && !stage.includes(l.stage)) || (hot.length && !hot.includes(l.s.id)) ? ' dim' : ''}`} aria-label={`${l.e.name}, ${l.e.qty} frames, ${STAGES.find(x => x[0] === l.stage)![1]}${l.late ? ', late' : ''}`} onClick={() => setOpen(o => o === l.e.id ? '' : l.e.id)}>
            <span className="jl-frames">{Array.from({ length: Math.min(l.e.qty, 8) }, (_, i) => <Frame key={i} e={l.e} />)}{l.e.qty > 8 && <em>+{l.e.qty - 8}</em>}</span><small>{l.e.name}{l.late && <b>late</b>}</small></button>)}
        </div></div>)}<div className="jl-ground" /></div>
        {current && <Panel key={current.e.id} line={current} rec={rec} patch={patch} step={step} close={() => setOpen('')} />}
      </div>
      <Weeks p={p} hot={hot} setHot={setHot} move={(s, week) => write(all => all.map(x => x.id === s.id ? { ...x, fabStart: week } : x), `Sequence ${s.name} fab week ${week ? day(week) : 'cleared'}`)} /></>}
    {importing && <ImportDialog<Sequence> title="Import the fab schedule" instructions={IMPORT_HELP} buildPlan={sheet => planSchedule(p.id, p.sequencesList, sheet)} onClose={() => setImporting(false)} onImport={list => { write(() => list, 'Fab schedule imported from Excel'); setImporting(false) }} />}
  </div>;
}

/* ---------- one elevation, beside the building ---------- */
function Panel({ line: { s, e, stage, late }, rec, patch, step, close }: { line: Line; rec: ProjectRecord; patch: (ids: string[], fn: (e: Elevation, s: Sequence) => Partial<Elevation>, note: string) => void; step: (n: number) => void; close: () => void }) {
  const p = rec.project, labor = useLabor(p.number), [sticks] = useModel('sticks', seedSticks), [units] = useModel('doors', seedDoors);
  const set = (x: Partial<Elevation>, note: string) => patch([e.id], () => x, `${e.name}: ${note}`), at = STAGES.findIndex(x => x[0] === stage);
  // Clicking a step moves the elevation to that step, forward or back.
  const steps: [string, Partial<Elevation>][] = [['Fab sheet', { fabSheet: true, released: 0, fabricated: false, actual: '' }], ['Released', { fabSheet: true, released: e.qty, fabricated: false, actual: '' }], ['Fabricated', { fabSheet: true, released: e.qty, fabricated: true, actual: '' }], ['Delivered', { fabSheet: true, released: e.qty, fabricated: true, actual: TODAY }]];
  const locked = s.status === 'Shipped' || s.status === 'Installed';
  const hours = rec.budget.flatMap(b => labor.entries(b.code)).filter(x => new RegExp(`sequence ${s.name.replace(/[^\w]/g, '\\$&')}$`, 'i').test(x.task)).reduce((a, x) => a + labor.hours(x), 0);
  const onJob = sticks.filter(r => String(r.job).startsWith(p.number) && !r.mo && (r.state === 'Full' || r.state === 'Drop / Remnant')).length;
  const doors = (rec.edits.doors ?? []).filter(d => d.elevation.trim().toLowerCase() === e.name.trim().toLowerCase()), doorState = (n: string) => units.find(u => String(u.job).startsWith(p.number) && String(u.door_number).toLowerCase() === n.toLowerCase())?.state;
  const count = (k: 'panels' | 'rows', label: string, max: number) => <div className="jl-num"><span>{label}</span><button aria-label={`Fewer ${label}`} disabled={e[k] <= 1} onClick={() => set({ [k]: e[k] - 1 }, `${label} ${e[k] - 1}`)}>−</button><b>{e[k]}</b><button aria-label={`More ${label}`} disabled={e[k] >= max} onClick={() => set({ [k]: e[k] + 1 }, `${label} ${e[k] + 1}`)}>+</button></div>;
  const openMO = (ref: string) => { sessionStorage.setItem('mo.selected', ref.split('/').pop() || ref); go('production:detail') };
  return <aside className="jl-panel" aria-label={e.name}>
    <header><div><h2>{e.name}</h2><p>Sequence {s.name}{e.floor ? `, level ${e.floor}` : ''}, {e.qty} frame{e.qty === 1 ? '' : 's'}{late ? ', late' : ''}</p></div><span><button aria-label="Previous elevation" onClick={() => step(-1)}>‹</button><button aria-label="Next elevation" onClick={() => step(1)}>›</button><button aria-label="Close" onClick={close}>×</button></span></header>
    <div className={`jl-draw ${stage}`}><Frame e={e} big /></div><div className="jl-nums">{count('panels', 'panels', 12)}{count('rows', 'rows', 6)}</div>
    <ol className="jl-steps">{steps.map(([label, x], i) => <li key={label} className={at > i ? 'done' : at === i ? 'next' : ''}><button disabled={locked} onClick={() => set(at === i + 1 && i === 0 ? { fabSheet: false } : x, at === i + 1 && i === 0 ? 'fab sheet removed' : label.toLowerCase())}><i />{label}</button></li>)}</ol>
    {locked && <p className="jl-hint">Sequence {s.name} is marked {s.status.toLowerCase()}, so its steps are set on the Sequences page.</p>}
    <div className="jl-fields"><label>Required delivery<input type="date" value={dueOf(s, e)} onChange={x => set({ required: x.target.value }, `required ${x.target.value}`)} /></label><label>Delivered<input type="date" value={sentOf(s, e)} onChange={x => set({ actual: x.target.value }, `delivered ${x.target.value}`)} /></label>
      <label className="wide">Comments<textarea key={e.comment} defaultValue={e.comment ?? ''} rows={2} onBlur={x => x.target.value !== (e.comment ?? '') && set({ comment: x.target.value }, 'comment changed')} /></label></div>
    <dl><div><dt>MO</dt><dd>{s.mos.length ? s.mos.map(m => <button key={m.ref} onClick={() => openMO(m.ref)}>{m.ref}</button>) : <button onClick={() => go('production:new')}>Make the MO</button>}</dd></div>
      <div><dt>Sequence {s.name} hours</dt><dd>{Math.round(hours).toLocaleString()} h from attendance</dd></div><div><dt>Sticks free on this job</dt><dd><button onClick={() => go('inventory:overview')}>{onJob.toLocaleString()}</button></dd></div>
      {doors.length > 0 && <div><dt>Doors</dt><dd>{doors.map(d => `${d.number}: ${doorState(d.number) ?? (d.door ? 'fabricated' : 'not started')}`).join(', ')}</dd></div>}
      <div><dt>Files</dt><dd><FilesButton storeKey={`files.elev:${e.id}`} title={`${p.number} ${p.name}, elevation ${e.name}`} /></dd></div></dl>
  </aside>;
}

/* ---------- shop weeks: drag a sequence, see the load before letting go ---------- */
function Weeks({ p, hot, setHot, move }: { p: Project; hot: string[]; setHot: (ids: string[]) => void; move: (s: Sequence, week: string) => void }) {
  const [drag, setDrag] = useState<{ id: string; week: string | null; x: number; y: number } | null>(null), [limit, setLimit] = useState(() => read<number>('projects.framesPerWeek', 0)), start = useRef({ x: 0, y: 0, moved: false });
  const weeks = Array.from({ length: 12 }, (_, i) => addDays(monday(TODAY), (i - 1) * 7)), active = p.sequencesList.filter(s => framesIn(s) > 0);
  const others = useMemo(() => { const m = new Map<string, number>(); allProjects().filter(x => x.id !== p.id).forEach(x => x.sequencesList.forEach(s => { if (s.fabStart) { const w = monday(s.fabStart); m.set(w, (m.get(w) ?? 0) + framesIn(s)) } })); return m }, [p.id]);
  const weekOf = (s: Sequence) => drag && drag.id === s.id && drag.week !== null ? drag.week : s.fabStart ? monday(s.fabStart) : '', dueBy = (s: Sequence) => s.elevations.filter(e => !['made', 'sent'].includes(stageOf(s, e))).map(e => dueOf(s, e)).filter(Boolean).sort()[0] ?? '';
  const late = (s: Sequence, w: string) => !!w && !!dueBy(s) && addDays(w, 4) > dueBy(s);
  const mine = (w: string) => active.filter(s => weekOf(s) === w).reduce((a, s) => a + framesIn(s), 0), top = Math.max(limit, 1, ...weeks.map(w => mine(w) + (others.get(w) ?? 0)));
  const over = (x: number, y: number) => (document.elementsFromPoint(x, y) as HTMLElement[]).find(n => n.dataset?.week !== undefined)?.dataset.week ?? null;
  const pick = (s: Sequence) => setHot(hot.includes(s.id) ? hot.filter(x => x !== s.id) : [...hot, s.id]);
  const down = (s: Sequence) => (e: PointerEvent<HTMLButtonElement>) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); start.current = { x: e.clientX, y: e.clientY, moved: false }; setDrag({ id: s.id, week: null, x: 0, y: 0 }) };
  const moving = (e: PointerEvent) => { if (!drag) return; const x = e.clientX - start.current.x, y = e.clientY - start.current.y; if (Math.abs(x) + Math.abs(y) > 5) start.current.moved = true; if (start.current.moved) setDrag({ ...drag, week: over(e.clientX, e.clientY), x, y }) };
  const up = (s: Sequence) => (e: PointerEvent) => { if (!drag) return; const w = over(e.clientX, e.clientY); setDrag(null); if (!start.current.moved) pick(s); else if (w !== null && w !== (s.fabStart ? monday(s.fabStart) : '')) move(s, w) };
  const arrow = (s: Sequence) => (e: KeyboardEvent) => { const n = e.key === 'ArrowRight' ? 7 : e.key === 'ArrowLeft' ? -7 : 0; if (!n) return; e.preventDefault(); const now = s.fabStart ? monday(s.fabStart) : '', next = weeks.includes(now) ? addDays(now, n) : weeks[1]; if (weeks.includes(next)) move(s, next) };
  const chip = (s: Sequence) => { const w = weekOf(s), bad = late(s, w); return <button key={s.id} className={`jl-chip${bad ? ' bad' : ''}${hot.includes(s.id) ? ' on' : ''}${drag?.id === s.id && start.current.moved ? ' drag' : ''}`} title={bad ? `Due ${day(dueBy(s))}, before this week ends` : `Due ${day(dueBy(s))}`} style={drag?.id === s.id && start.current.moved ? { transform: `translate(${drag.x}px, ${drag.y}px)` } : undefined} onPointerDown={down(s)} onPointerMove={moving} onPointerUp={up(s)} onPointerCancel={() => setDrag(null)} onKeyDown={arrow(s)} onClick={e => { if (e.detail === 0) pick(s) }}><b>Seq {s.name}</b><small>{framesIn(s)} frames, due {day(dueBy(s))}</small></button> };
  // The card stays mounted in its saved week while it follows the pointer; only the load bars preview the new week.
  const savedWeek = (s: Sequence) => s.fabStart ? monday(s.fabStart) : '', loose = active.filter(s => !weeks.includes(savedWeek(s)));
  return <section className="jl-weeks"><header><div><h2>Shop weeks</h2><p>Drag a sequence to the week it gets fabricated. Click one to find it on the building.</p></div><label>Most frames the shop can make in a week<input type="number" min={0} value={limit || ''} placeholder="Not set" onChange={e => { const n = Math.max(0, Number(e.target.value) || 0); setLimit(n); localStorage.setItem('projects.framesPerWeek', JSON.stringify(n)) }} /></label></header>
    <div className="jl-scroll"><div className="jl-grid"><div className="jl-week tray" data-week=""><span className="jl-load" /><strong>No week yet</strong>{loose.map(chip)}</div>
      {weeks.map(w => { const a = mine(w), b = others.get(w) ?? 0, full = limit > 0 && a + b > limit; return <div key={w} data-week={w} className={`jl-week${full ? ' full' : ''}${w === monday(TODAY) ? ' now' : ''}${drag?.week === w ? ' over' : ''}`}>
        <span className="jl-load" title={`${a} from this job, ${b} from other jobs`}><u>{a + b || ''}</u><i className="me" style={{ height: `${a / top * 68}px` }} /><i style={{ height: `${b / top * 68}px` }} /></span><strong>{day(w)}</strong>{active.filter(s => savedWeek(s) === w).map(chip)}</div> })}
    </div></div><p className="jl-key"><i className="me" /> This job <i /> Other jobs. Counts are frames still to fabricate.</p></section>;
}
