import { FrameArt } from './LiveArt';
import { addDays, TODAY } from './today';
import { createPortal } from 'react-dom';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Icon, PageHead, Status } from './App';
import { celebrate } from './LiveShop';
import { editMO, nextMONumber, parseTakeoffCsv, readMOEdits } from './mo-store';
import { keepFile, openFile, pickFile } from './Shared';
import { StationTrack, currentStation } from './StationTrack';
import { fmtMinutes, stationTimes, type MOKind } from './standard-times';
import { jobOf, jobs, moDetail, moKind, moTimes, people, personOf, seedMOs, type MO, type MOFrame, type MOLine, type MOState, type Product, type SystemType, type Task, type TaskState } from './production-data';
import { nowStamp, pauseTask, startTask } from './production-store';
import { MOSticks } from './MOSticks';
import { LabelsDialog } from './Labels';
import { useFrameCounts } from './ShopStation';
import { DOOR_STATES, doors as seedDoors, sticks as seedSticks, type Rec } from './inv-odoo-data';
import { useModel } from './inventory-model-store';
import { consumedBy, findSequence, linkMOToSequence, pullPickList, shortText } from './mo-flow';

export interface ManufacturingData {
  mos: MO[];
  extra: MO[];
  setExtra: (next: MO[] | ((current: MO[]) => MO[])) => void;
  states: Record<string, MOState>;
  setStates: (next: Record<string, MOState> | ((current: Record<string, MOState>) => Record<string, MOState>)) => void;
  tasks: Task[];
  saveTask: (task: Task) => void;
  saveTasks: (tasks: Task[]) => void;
}

const stateLabel: Record<MOState, string> = { draft: 'Draft', confirmed: 'Confirmed', planned: 'Planned', progress: 'In progress', done: 'Done', cancelled: 'Cancelled' };
const stateRank: Record<MOState, number> = { draft: 0, confirmed: 1, planned: 2, progress: 3, done: 4, cancelled: 5 };
const steps: MOState[] = ['draft', 'confirmed', 'planned', 'progress', 'done'];
const short = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
const friendly = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

function logEvent(text: string, mo: MO) {
  const key = 'portal.events.v1';
  try {
    const events = JSON.parse(localStorage.getItem(key) || '[]');
    localStorage.setItem(key, JSON.stringify([{ id: crypto.randomUUID(), kind: 'mo', text, jobId: mo.jobId, seq: mo.sequence, moId: mo.id, at: new Date().toISOString() }, ...(Array.isArray(events) ? events : [])]));
    window.dispatchEvent(new Event('portal-events-change'));
  } catch { /* storage may be unavailable */ }
}

function printDocument(title: string, content: string) {
  const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const html = `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:14px system-ui;margin:40px;color:#171717}h1{font-size:22px;border-bottom:2px solid #c8252c;padding-bottom:12px}pre{font:13px system-ui;white-space:pre-wrap;line-height:1.7}</style><h1>${esc(title)}</h1><pre>${esc(content)}</pre><script>window.onload=()=>window.print()</script>`;
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  window.open(url, '_blank', 'noopener,noreferrer');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

type SortKey = 'ref' | 'start' | 'job' | 'seq' | 'product' | 'frames' | 'due' | 'state';

export function OrdersView({ data, onOpen, onNew }: { data: ManufacturingData; onOpen: (id: string) => void; onNew: () => void }) {
  const [view, setViewState] = useState<'list' | 'board'>(() => localStorage.getItem('mo.view') === 'board' ? 'board' : 'list');
  const [filters, setFilters] = useState({ ref: '', job: '', seq: '', state: '', from: '', to: '' });
  const [sort, setSort] = useState<{ key: SortKey; direction: 1 | -1 }>({ key: 'start', direction: -1 });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<{ text: string; undo?: () => void } | null>(null);
  const setView = (next: 'list' | 'board') => { setViewState(next); localStorage.setItem('mo.view', next); };
  const visible = useMemo(() => {
    const filtered = data.mos.filter(mo =>
      (!filters.ref || mo.ref.toLowerCase().includes(filters.ref.trim().toLowerCase())) &&
      (!filters.job || mo.jobId === filters.job) &&
      (!filters.seq || mo.sequence.toLowerCase() === filters.seq.trim().toLowerCase()) &&
      (!filters.state || mo.state === filters.state) &&
      (!filters.from || mo.start >= filters.from) &&
      (!filters.to || mo.start <= filters.to));
    const value = (mo: MO): string | number => sort.key === 'job' ? jobOf(mo.jobId).name : sort.key === 'frames' ? mo.frames : sort.key === 'state' ? stateRank[mo.state] : sort.key === 'seq' ? mo.sequence.padStart(6, '0') : mo[sort.key];
    return [...filtered].sort((a, b) => (value(a) > value(b) ? 1 : value(a) < value(b) ? -1 : 0) * sort.direction);
  }, [data.mos, filters, sort]);
  const clear = () => setFilters({ ref: '', job: '', seq: '', state: '', from: '', to: '' });
  const move = (mo: MO, state: MOState) => {
    const previous = data.states;
    data.setStates({ ...data.states, [mo.id]: state });
    logEvent(`${mo.ref} moved to ${stateLabel[state]}`, mo);
    setNotice({ text: `${mo.ref} moved to ${stateLabel[state]}`, undo: () => data.setStates(previous) });
  };
  const bulkPlan = () => {
    const previous = data.states;
    const next = { ...data.states };
    let count = 0;
    data.mos.forEach(mo => {
      if (selected.has(mo.id) && (mo.state === 'draft' || mo.state === 'confirmed')) { next[mo.id] = 'planned'; count++; }
    });
    data.setStates(next);
    setSelected(new Set());
    setNotice(count ? { text: `Planned ${count} order${count === 1 ? '' : 's'}`, undo: () => data.setStates(previous) } : { text: 'Nothing changed. Only draft or confirmed orders can be planned.' });
  };
  const sortBy = (key: SortKey) => setSort(current => ({ key, direction: current.key === key ? (current.direction === 1 ? -1 : 1) : 1 }));
  const allSelected = visible.length > 0 && visible.every(mo => selected.has(mo.id));
  return <div className="page production-page mo-orders">
    <PageHead title="Manufacturing orders" subtitle="Filter, open and manage every fabrication order." actions={<Button icon="plus" onClick={onNew}>New</Button>} />
    <div className="mo-list-top"><span>{visible.length === data.mos.length ? `1–${data.mos.length} / ${data.mos.length}` : `${visible.length} of ${data.mos.length} shown`}</span><div className="view-switch" role="group" aria-label="View"><button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')} title="List">List</button><button className={view === 'board' ? 'active' : ''} onClick={() => setView('board')} title="Board">Board</button></div></div>
    <div className="mo-filter-grid">
      <Filter label="Reference"><input value={filters.ref} onChange={e => setFilters({ ...filters, ref: e.target.value })} placeholder="WH/MO/00332" /></Filter>
      <Filter label="Job"><select value={filters.job} onChange={e => setFilters({ ...filters, job: e.target.value })}><option value="">All jobs</option>{jobs.map(job => <option value={job.id} key={job.id}>{job.number} - {job.name}</option>)}</select></Filter>
      <Filter label="Seq"><input value={filters.seq} onChange={e => setFilters({ ...filters, seq: e.target.value })} placeholder="5A" /></Filter>
      <Filter label="State"><select value={filters.state} onChange={e => setFilters({ ...filters, state: e.target.value })}><option value="">All states</option>{Object.entries(stateLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Filter>
      <Filter label="Start date"><span className="date-range"><input type="date" value={filters.from} onChange={e => setFilters({ ...filters, from: e.target.value })} aria-label="Start date from" /><i>to</i><input type="date" value={filters.to} onChange={e => setFilters({ ...filters, to: e.target.value })} aria-label="Start date to" /></span></Filter>
      {Object.values(filters).some(Boolean) && <button className="clear-filters" onClick={clear}>× Clear filters</button>}
    </div>
    {notice && <div className="mo-inline-notice"><span>{notice.text}</span>{notice.undo && <button onClick={() => { notice.undo?.(); setNotice(null); }}>Undo</button>}<button aria-label="Dismiss" onClick={() => setNotice(null)}>×</button></div>}
    {view === 'board' ? <MOBoard rows={visible} onOpen={onOpen} onMove={move} /> : <section className="table-panel mo-list-table"><div className="table-wrap"><table><thead><tr>
      <th><input type="checkbox" checked={allSelected} onChange={e => setSelected(e.target.checked ? new Set(visible.map(m => m.id)) : new Set())} aria-label="Select all" /></th>
      {([['ref', 'Reference'], ['start', 'Start date'], ['job', 'Job'], ['seq', 'Seq'], ['product', 'Product'], ['frames', 'Frames']] as [SortKey, string][]).map(([key, label]) => <th key={key}><button onClick={() => sortBy(key)}>{label}{sort.key === key ? (sort.direction === 1 ? ' ↑' : ' ↓') : ''}</button></th>)}<th>Responsible</th>{([['due', 'Deadline'], ['state', 'State']] as [SortKey, string][]).map(([key, label]) => <th key={key}><button onClick={() => sortBy(key)}>{label}{sort.key === key ? (sort.direction === 1 ? ' ↑' : ' ↓') : ''}</button></th>)}
    </tr></thead><tbody>{visible.map(mo => <tr key={mo.id} className={selected.has(mo.id) ? 'selected' : ''} onClick={() => onOpen(mo.id)}>
      <td onClick={e => e.stopPropagation()}><input type="checkbox" checked={selected.has(mo.id)} onChange={() => setSelected(current => { const next = new Set(current); next.has(mo.id) ? next.delete(mo.id) : next.add(mo.id); return next; })} aria-label={`Select ${mo.ref}`} /></td>
      <td><MOPeek mo={mo} data={data} onOpen={onOpen}><strong>{mo.ref}</strong></MOPeek></td><td>{short(mo.start)}</td><td><strong>{jobOf(mo.jobId).number}</strong> {jobOf(mo.jobId).name}</td><td><strong>{mo.sequence}</strong></td><td>{mo.product}</td><td>{mo.frames}</td><td>{personOf(mo.assignee)}</td><td className={mo.due < TODAY && !['done', 'cancelled'].includes(mo.state) ? 'late' : ''}>{short(mo.due)}</td><td><Status>{stateLabel[mo.state]}</Status></td>
    </tr>)}</tbody></table></div>
      {!visible.length && <div className="empty-tab"><strong>No manufacturing orders match these filters</strong><button onClick={clear}>Clear filters</button></div>}
      {!!selected.size && <div className="bulk-bar"><strong>{selected.size} selected</strong><button onClick={bulkPlan}>Plan</button><button onClick={() => printDocument(`Pick lists, ${selected.size} orders`, data.mos.filter(m => selected.has(m.id)).map(m => `${m.ref} · ${jobOf(m.jobId).number} seq ${m.sequence} · ${m.product}\n${moDetail(m).components.map(component => `  ${component.code} · ${component.description} · ${component.color} · ____ / ${component.qty}`).join('\n')}`).join('\n\n'))}>Print pick lists</button><button onClick={() => setSelected(new Set())} aria-label="Clear selection">×</button></div>}
    </section>}
  </div>;
}

function Filter({ label, children }: { label: string; children: ReactNode }) { return <label className="prod-field"><span>{label}</span>{children}</label>; }

function MOBoard({ rows, onOpen, onMove }: { rows: MO[]; onOpen: (id: string) => void; onMove: (mo: MO, state: MOState) => void }) {
  const [drag, setDrag] = useState<MO | null>(null);
  const [over, setOver] = useState<MOState | null>(null);
  return <div className="mo-board">{steps.map(state => {
    const column = rows.filter(mo => mo.state === state);
    return <section key={state} className={over === state ? 'over' : ''} onDragOver={event => { if (drag && drag.state !== state) { event.preventDefault(); setOver(state); } }} onDragLeave={() => setOver(null)} onDrop={event => { event.preventDefault(); if (drag && drag.state !== state) onMove(drag, state); setDrag(null); setOver(null); }}>
      <header><Status>{stateLabel[state]}</Status><span>{column.length} MOs · {column.reduce((sum, mo) => sum + mo.frames, 0)} frames</span></header>
      <div>{column.map(mo => <article key={mo.id} draggable onDragStart={() => setDrag(mo)} onDragEnd={() => { setDrag(null); setOver(null); }} role="button" tabIndex={0} onClick={() => onOpen(mo.id)} onKeyDown={event => event.key === 'Enter' && onOpen(mo.id)}>
        <p><strong>{mo.ref}</strong><span className={mo.due < TODAY && mo.state !== 'done' ? 'late' : ''}>Due {friendly(mo.due).replace(/^[A-Za-z]+, /, '')}</span></p>
        <h3>{jobOf(mo.jobId).number} {jobOf(mo.jobId).name}</h3><small>Seq {mo.sequence} · {mo.frames} frames <i>{personOf(mo.assignee).split(' ')[0]}</i></small>
      </article>)}{!column.length && <div className="board-empty">Drop an MO here</div>}</div>
    </section>;
  })}</div>;
}

type DetailTab = 'components' | 'workorders' | 'frames' | 'worksheets' | 'misc' | 'takeoff' | 'sticks' | 'doors';

/** Click-to-edit value: saves on Enter or when you leave it, Esc puts it back. */
function Edit({ value, onSave, label, type = 'text', min = 0, disabled, wide }: { value: string | number; onSave: (value: string) => void; label: string; type?: 'text' | 'number' | 'date'; min?: number; disabled?: boolean; wide?: boolean }) {
  const [draft, setDraft] = useState(String(value));
  const cancel = useRef(false);
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const next = draft.trim();
    if (cancel.current || next === String(value) || (type === 'number' && (next === '' || !(Number(next) >= min))) || (type === 'date' && !next)) { cancel.current = false; setDraft(String(value)); return; }
    onSave(next);
  };
  return <input className={`mo-edit${wide ? ' wide' : ''}`} type={type} min={type === 'number' ? min : undefined} aria-label={label} title={label} disabled={disabled} value={draft} onClick={event => event.stopPropagation()} onChange={event => setDraft(event.target.value)} onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { event.stopPropagation(); cancel.current = true; event.currentTarget.blur(); } }} />;
}

export function MODetailView({ mo, data, onBack, onDuplicate }: { mo: MO; data: ManufacturingData; onBack: () => void; onDuplicate: (id: string) => void }) {
  const base = moDetail(mo);
  const isDoor = mo.product === 'Aluminum Door Slab';
  const [doorRows, setDoorRows] = useModel('doors', seedDoors);
  const [stickRows, setStickRows] = useModel('sticks', seedSticks);
  const tasks = data.tasks.filter(task => task.moId === mo.id && task.operation !== 'Load to deliver');
  const [tab, setTab] = useState<DetailTab>('components');
  const components = base.components.map(component => ({ ...component, consumed: mo.state === 'done' ? component.qty : consumedBy(mo.ref, stickRows, component.code, component.color) }));
  const worksheets = base.worksheets;
  const locked = mo.state === 'done' || mo.state === 'cancelled';
  const started = locked || mo.state === 'progress';
  const [takeoffFile, setTakeoffFile] = useState<File | null>(null);
  const [takeoffError, setTakeoffError] = useState('');
  const [more, setMore] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [frameOpen, setFrameOpen] = useState<(typeof base.frames)[number] | null>(null);
  const [note, setNote] = useState('');
  const history = mo.history ?? [
    { id: 'h1', who: 'Anthony', when: 'Today, 9:14 AM', kind: 'change', text: `${mo.ref} opened for ${jobOf(mo.jobId).name}, sequence ${mo.sequence}` },
    { id: 'h2', who: 'Chase', when: 'Yesterday, 3:42 PM', kind: 'note', text: 'Verify the finish against Job Tracking before releasing material.' },
  ];
  const mismatch = components.filter(component => component.color !== jobOf(mo.jobId).color || !component.size).length;
  const missingSheets = worksheets.filter(sheet => !sheet.file).length;
  const standardTimes = moTimes(mo);
  const kind = moKind(mo);
  const detailTabs: [DetailTab, string][] = [['components', 'Components'], ['workorders', 'Work Orders'], ['frames', 'Frames'], ['misc', 'Miscellaneous'], ['takeoff', 'Takeoff Import'], ['sticks', 'CNC Sticks'], ['worksheets', 'Station Worksheets']];
  if (isDoor) detailTabs.push(['doors', 'Doors']);
  const plannedMinutes = standardTimes.reduce((sum, time) => sum + time.minutes, 0);
  const actualMinutes = tasks.reduce((sum, task) => sum + task.segments.reduce((total, segment) => total + Math.max(0, (new Date(`${segment.end ?? nowStamp()}:00`).getTime() - new Date(`${segment.start}:00`).getTime()) / 60000), 0), 0);
  const blocked = mo.state === 'draft' && (mismatch > 0 || missingSheets > 0);
  const addHistory = (text: string, kind = 'change') => {
    const when = new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    editMO(mo.id, { history: [{ id: crypto.randomUUID(), who: 'Anthony', when, kind, text }, ...(readMOEdits()[mo.id]?.history ?? history)] });
  };
  const save = (patch: Partial<MO>, text: string) => { editMO(mo.id, patch); addHistory(text); };
  const plainLines = (): MOLine[] => components.map(({ consumed: _consumed, ...line }) => line);
  const plainFrames = (): MOFrame[] => base.frames.map(({ stage: _stage, ...frame }) => frame);
  const setLine = (id: string, patch: Partial<MOLine>, text: string) => save({ lines: plainLines().map(line => line.id === id ? { ...line, ...patch } : line) }, text);
  const setFrames = (frameList: MOFrame[], text: string) => save({ frameList, frames: frameList.length }, text);
  const setFrame = (id: string, patch: Partial<MOFrame>, text: string) => setFrames(plainFrames().map(frame => frame.id === id ? { ...frame, ...patch } : frame), text);
  const setTime = (key: (typeof standardTimes)[number]['key'], patch: { minutes?: number; workers?: number }, text: string) => save({ times: { ...mo.times, [key]: { ...mo.times?.[key], ...patch } } }, text);
  const attach = async (index: number) => {
    const file = await pickFile('.pdf');
    if (!file) return;
    await keepFile(`mo:${mo.id}:${worksheets[index].center}`, file);
    save({ sheets: worksheets.map((item, itemIndex) => itemIndex === index ? { ...item, file: file.name } : item) }, `Attached ${file.name} to ${worksheets[index].center}`);
  };
  const importCsv = async () => {
    if (!takeoffFile) return;
    const result = parseTakeoffCsv(await takeoffFile.text(), jobOf(mo.jobId).color);
    if (result.error) { setTakeoffError(result.error); return; }
    setTakeoffError('');
    await keepFile(`mo:${mo.id}:csv`, takeoffFile);
    save({ lines: result.lines, stockLengths: result.sticks, csvName: takeoffFile.name, csvAt: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) }, `Imported ${result.lines.length} components, ${result.sticks} stock lengths, from ${takeoffFile.name}. Color set to ${jobOf(mo.jobId).color}${result.unusual.length ? `. Set the size by hand on ${result.unusual.join(', ')}: not close to 290 in` : ', size 24'}`);
    setTakeoffFile(null);
    setTab('components');
  };
  const next: Partial<Record<MOState, { state: MOState; label: string }>> = { draft: { state: 'confirmed', label: 'Confirm' }, confirmed: { state: 'planned', label: 'Plan' }, planned: { state: 'progress', label: 'Start production' }, progress: { state: 'done', label: 'Mark as done' } };
  const advance = () => {
    const target = next[mo.state]; if (!target) return;
    data.setStates(current => ({ ...current, [mo.id]: target.state }));
    if (target.state === 'planned' && tasks[0]?.state === 'Planned') data.saveTask({ ...tasks[0], state: 'Ready' });
    if (target.state === 'progress' && tasks[0] && tasks[0].state !== 'Complete') data.saveTask(startTask(tasks[0]));
    if (target.state === 'done') {
      data.saveTasks(data.tasks.filter(task => task.moId === mo.id).map(task => task.operation === 'Load to deliver' ? { ...task, state: task.state === 'Complete' ? task.state : 'Ready' } : { ...task, state: 'Complete' as TaskState, done: task.required, passed: task.qc ? task.required - task.held : task.passed, segments: task.segments.map(segment => segment.end ? segment : { ...segment, end: nowStamp() }) }));
      celebrate(`${mo.ref} done`);
    }
    addHistory(`State changed to ${stateLabel[target.state]}`);
    // Odoo "Confirm & Print Pick List": the job's sticks are pulled and consumed as the MO is confirmed.
    if (target.state === 'confirmed' && !isDoor && components.length) {
      const pick = pullPickList(mo, plainLines()), text = `Pick list: ${pick.pulled} stick${pick.pulled === 1 ? '' : 's'} pulled and consumed. ${shortText(pick)}`;
      addHistory(text); window.dispatchEvent(new CustomEvent('portal-notify', { detail: text }));
    }
    logEvent(`${mo.ref} ${stateLabel[target.state].toLowerCase()}`, mo);
  };
  const setTask = (task: Task, action: 'start' | 'pause' | 'done') => {
    const changed = action === 'start' ? startTask(task) : action === 'pause' ? pauseTask(task) : { ...task, state: task.qc ? 'Awaiting QC' as TaskState : 'Complete' as TaskState, done: task.required, segments: task.segments.map(segment => segment.end ? segment : { ...segment, end: nowStamp() }) };
    data.saveTask(changed);
    addHistory(`${action === 'start' ? 'Started' : action === 'pause' ? 'Paused' : 'Finished'} ${task.operation}`);
    if (action === 'start' && mo.state !== 'progress') data.setStates(current => ({ ...current, [mo.id]: 'progress' }));
  };
  const sticks = stickRows.filter(row => row.mo === mo.ref);
  const frameCounts = useFrameCounts(mo, tasks), [labels, setLabels] = useState(false);
  return <div className="page production-page mo-detail-page">
    {labels && <LabelsDialog title={`Frame labels ${mo.ref}`} prefix={`${jobOf(mo.jobId).number.replace(/^[A-Z]0?/, '')}-`} codes={base.frames.flatMap(frame => Array(frame.qty || 1).fill(frame.name.replace(/ /g, '')))} onClose={() => setLabels(false)} />}
    <div className="detail-back"><button onClick={onBack}>Manufacturing orders</button><Icon name="arrow" size={12} /><span>{mo.ref}</span></div>
    <div className="mo-actionbar">
      {next[mo.state] && <Button onClick={advance} disabled={blocked}>{next[mo.state]?.label}</Button>}{blocked && <span className="mo-why" role="note">{mismatch > 0 ? `Set color and size on ${mismatch} component${mismatch === 1 ? '' : 's'} first` : `Attach ${missingSheets} station worksheet${missingSheets === 1 ? '' : 's'} first`}</span>}
      <Button secondary onClick={() => printDocument(`Pick list ${mo.ref}`, components.map(component => `${component.code} · ${component.description} · ${component.color} · ____ / ${component.qty}`).join('\n'))}>Print pick list</Button>
      <div className="detail-more"><Button secondary onClick={() => setMore(!more)}>More</Button>{more && <div className="detail-more-menu"><button onClick={() => { setMore(false); onDuplicate(mo.id); }}>Duplicate</button><button onClick={() => { setMore(false); setLabels(true); }}>Print frame labels</button><button className="danger" onClick={() => { setMore(false); setConfirmCancel(true); }}>Cancel order</button></div>}</div>
      <span className="spacer" />
      {mo.state === 'cancelled' ? <Status>Cancelled</Status> : <ol className="mo-statebar">{steps.map((state, index) => <li className={mo.state === state ? 'current' : steps.indexOf(mo.state) > index ? 'done' : ''} key={state}>{steps.indexOf(mo.state) > index && '✓ '}{stateLabel[state]}</li>)}</ol>}
    </div>
    <div className="mo-detail-layout"><article className="mo-sheet">
      {mo.state === 'draft' && (mismatch > 0 || missingSheets > 0) && <div className="mo-warnings">
        {mismatch > 0 && <div><span>!</span><p><strong>{mismatch} components still have the takeoff color or no size.</strong> Job Tracking says {jobOf(mo.jobId).color}.</p><button onClick={() => save({ lines: plainLines().map(line => ({ ...line, color: jobOf(mo.jobId).color, size: line.size || '24' })) }, `Set Color/Finish to ${jobOf(mo.jobId).color} and size 24 on ${components.length} components`)}>Set all to {jobOf(mo.jobId).color}, size 24</button></div>}
        {missingSheets > 0 && <div><span>!</span><p><strong>{missingSheets} station worksheets are missing.</strong> S&amp;R needs the takeoff. Rhino and Assembly need the prep fab sheet.</p><button onClick={() => setTab('worksheets')}>Add worksheets</button></div>}
      </div>}
      {!isDoor && <div className="smart-buttons">
        <button onClick={() => setTab('workorders')}><b>{tasks.length}</b><span>Work orders</span></button>
        <button onClick={() => setTab('frames')}><b>{base.frames.length}</b><span>Frames</span></button>
        <button onClick={() => setTab('sticks')}><b>{sticks.length}</b><span>Sticks</span></button>
        <button onClick={() => setTab('worksheets')}><b>{worksheets.length - missingSheets}</b><span>Worksheets</span></button>
      </div>}
      <div className="mo-title"><span>{mo.ref}{mo.sequence && `, Seq ${mo.sequence}`}</span><h1>{jobOf(mo.jobId).name}</h1></div>
      <div className="mo-detail-fields">
        <dl><dt>Product</dt><dd>{mo.product}</dd><dt>System type</dt><dd>{mo.system === 'Mixed' ? 'Mixed' : mo.system === 'Curtainwall' ? 'Curtain wall' : mo.frontSet ? 'Storefront, front set' : 'Storefront'}</dd><dt>Job</dt><dd>{jobOf(mo.jobId).number} - {jobOf(mo.jobId).name}</dd><dt>Sequence #</dt><dd><Edit label="Sequence" value={mo.sequence} disabled={locked} onSave={value => value && save({ sequence: value }, `Sequence: ${mo.sequence} → ${value}`)} /></dd><dt>Color / Finish</dt><dd>{jobOf(mo.jobId).color}</dd></dl>
        <dl><dt>Scheduled date</dt><dd><Edit type="date" label="Scheduled date" value={mo.start} disabled={locked} onSave={value => save({ start: value }, `Scheduled date: ${friendly(mo.start)} → ${friendly(value)}`)} /></dd><dt>Deadline</dt><dd><Edit type="date" label="Deadline" value={mo.due} disabled={locked} onSave={value => save({ due: value }, `Deadline: ${friendly(mo.due)} → ${friendly(value)}`)} /></dd><dt>Responsible</dt><dd><select className="mo-edit wide" aria-label="Responsible" disabled={locked} value={mo.assignee} onChange={event => save({ assignee: event.target.value }, `Responsible: ${personOf(mo.assignee)} → ${personOf(event.target.value)}`)}>{people.map(person => <option value={person.id} key={person.id}>{person.name}</option>)}</select></dd><dt>Components from</dt><dd>HQ/Stock</dd><dt>Finished to</dt><dd>HQ/Post-Production</dd></dl>
      </div>
      {!isDoor && <div className="shop-progress"><p><strong>Progress through the shop</strong><span>{fmtMinutes(Math.round(actualMinutes))} worked of {fmtMinutes(plannedMinutes)} planned</span></p><StationTrack tasks={tasks} size="lg" /></div>}
      <nav className="tabs mo-tabs">{detailTabs.map(([value, label]) => <button className={tab === value ? 'active' : ''} onClick={() => setTab(value)} key={value}>{label}</button>)}</nav>
      <div className="mo-tab">
        {tab === 'components' && <>{!components.length ? <div className="empty-tab"><strong>{isDoor ? 'Door units are tracked in the Doors tab.' : 'No components yet'}</strong>{!isDoor && <p>Import the takeoff CSV, or add a line by hand.</p>}</div> : <div className="table-wrap"><table><thead><tr>{['Product', 'Description', 'Color / Finish', 'Size (ft)', 'To consume', 'Consumed', ''].map(head => <th key={head}>{head}</th>)}</tr></thead><tbody>{components.map(line => <tr key={line.id}>
          <td><Edit label="Product" value={line.code} disabled={locked} onSave={value => setLine(line.id, { code: value }, `Product: ${line.code || 'New line'} → ${value}`)} /></td>
          <td><Edit wide label="Description" value={line.description} disabled={locked} onSave={value => setLine(line.id, { description: value }, `${line.code} description: ${value}`)} /></td>
          <td className={line.color !== jobOf(mo.jobId).color ? 'warning-text' : ''}><Edit wide label="Color / Finish" value={line.color} disabled={locked} onSave={value => setLine(line.id, { color: value }, `${line.code} color: ${line.color} → ${value}`)} /></td>
          <td className={line.size ? '' : 'mo-missing'}><Edit type="number" min={1} label="Size in feet" value={line.size} disabled={locked} onSave={value => setLine(line.id, { size: value }, `${line.code} size: ${line.size || 'not set'} → ${value} ft`)} /></td>
          <td><Edit type="number" min={1} label="To consume" value={line.qty} disabled={locked} onSave={value => setLine(line.id, { qty: Number(value) }, `${line.code} to consume: ${line.qty} → ${value}`)} /></td>
          <td>{line.consumed}</td>
          <td>{!locked && <button className="row-action" onClick={() => save({ lines: plainLines().filter(item => item.id !== line.id) }, `Removed component ${line.code}`)}>Remove</button>}</td></tr>)}</tbody></table></div>}
          {!locked && !isDoor && <button className="row-action mo-add" onClick={() => save({ lines: [...plainLines(), { id: crypto.randomUUID(), code: '', description: '', color: jobOf(mo.jobId).color, size: '24', qty: 1 }] }, 'Added a component line')}>+ Add a line</button>}</>}
        {tab === 'workorders' && isDoor && <div className="empty-tab"><strong>Door-by-door progress is tracked in the Doors tab.</strong><p>No frame work-order times are configured for this door order.</p></div>}
        {tab === 'workorders' && !isDoor && <><div className="mo-counts">
          <label>Stock lengths<Edit type="number" label="Stock lengths" value={mo.stockLengths} disabled={started} onSave={value => save({ stockLengths: Number(value) }, `Stock lengths: ${mo.stockLengths} → ${value}`)} /></label>
          {kind === 'curtainwall' && <label>Horizontals<Edit type="number" label="Horizontals (heads and sills)" value={mo.horizontals} disabled={started} onSave={value => save({ horizontals: Number(value) }, `Horizontals: ${mo.horizontals} → ${value}`)} /></label>}
          {kind === 'pbfc' ? <label>Vinyl (lf)<Edit type="number" label="Linear feet of vinyl" value={mo.vinylFeet} disabled={started} onSave={value => save({ vinylFeet: Number(value) }, `Vinyl: ${mo.vinylFeet} → ${value} lf`)} /></label> : <label>Joints<Edit type="number" label="Joints" value={mo.joints} disabled={started} onSave={value => save({ joints: Number(value) }, `Joints: ${mo.joints} → ${value}`)} /></label>}
          {(kind === 'storefront' || kind === 'frontset') && <label className="mo-check"><input type="checkbox" checked={!!mo.frontSet} disabled={started} onChange={event => save({ frontSet: event.target.checked }, event.target.checked ? 'Set to front set storefront' : 'Set to standard storefront')} />Front set</label>}
          {mo.times && !locked && <button className="row-action" onClick={() => save({ times: undefined }, 'Back to the standard times')}>Use standard times</button>}
        </div><div className="table-wrap"><table><thead><tr><th>Operation</th><th>Workers</th><th>Expected (min)</th><th>Actual</th><th>Status</th><th /></tr></thead><tbody>{tasks.map((task, index) => {
          const standard = standardTimes[index];
          const actual = task.segments.reduce((sum, segment) => sum + Math.max(0, (new Date(`${segment.end ?? nowStamp()}:00`).getTime() - new Date(`${segment.start}:00`).getTime()) / 60000), 0);
          return <tr key={task.id}><td><strong>{index + 1}. {task.operation}</strong><small className="cell-sub">{task.dept}</small></td><td>{standard && <Edit type="number" min={1} label="Workers" value={standard.workers} disabled={locked} onSave={value => setTime(standard.key, { workers: Number(value) }, `${task.operation} workers: ${standard.workers} → ${value}`)} />}</td><td>{standard && <Edit type="number" label="Expected minutes" value={standard.minutes} disabled={locked} onSave={value => setTime(standard.key, { minutes: Number(value) }, `${task.operation} expected: ${standard.minutes} → ${value} min`)} />}<small className="cell-sub">{standard && `${fmtMinutes(standard.minutes)}. `}{standard?.formula}</small></td><td className={actual > (standard?.minutes ?? Infinity) ? 'late' : ''}>{actual ? fmtMinutes(Math.round(actual)) : ''}</td><td><Status>{task.state}</Status></td><td>{['planned', 'progress'].includes(mo.state) && task.state === 'Ready' && <button className="row-action" onClick={() => setTask(task, 'start')}>Start</button>}{task.state === 'Running' && <><button className="row-action" onClick={() => setTask(task, 'pause')}>Pause</button> <button className="row-action" onClick={() => setTask(task, 'done')}>Done</button></>}</td></tr>;
        })}</tbody><tfoot><tr><td colSpan={2}>Standard times include the 20% cushion, rounded up. Shipping and receiving is a flat 120 min.</td><td><strong>{fmtMinutes(plannedMinutes)} total</strong></td><td colSpan={3} /></tr></tfoot></table></div></>}
        {tab === 'frames' && <>{!isDoor && <FrameArt frames={base.frames} tasks={tasks} onTask={() => setTab('workorders')} />}{!base.frames.length ? <div className="empty-tab"><strong>{isDoor ? 'Door slabs and frames are listed in the Doors tab.' : 'No frames yet'}</strong>{!isDoor && <p>Add them from the fabrication schedule, named like the fab sheets.</p>}</div> : <div className="table-wrap"><table><thead><tr><th>Frame (seq / elevation)</th><th>Qty</th><th>Notes</th><th>Where it is</th><th /></tr></thead><tbody>{base.frames.map(frame => <tr key={frame.id}>
          <td><Edit label="Frame name" value={frame.name} disabled={locked} onSave={value => value && setFrame(frame.id, { name: value }, `Frame ${frame.name} → ${value}`)} /></td>
          <td><Edit type="number" min={1} label="Quantity" value={frame.qty} disabled={locked} onSave={value => setFrame(frame.id, { qty: Number(value) }, `Frame ${frame.name} qty: ${frame.qty} → ${value}`)} /></td>
          <td><Edit wide label="Notes" value={frame.notes ?? ''} disabled={locked} onSave={value => setFrame(frame.id, { notes: value }, `Frame ${frame.name} note: ${value || 'cleared'}`)} /></td>
          <td><Status>{frameCounts.where(frame)}</Status></td><td><button className="row-action" onClick={() => setFrameOpen(frame)}>Details</button> {!locked && <button className="row-action" onClick={() => setFrames(plainFrames().filter(item => item.id !== frame.id), `Removed frame ${frame.name}`)}>Remove</button>}</td></tr>)}</tbody></table></div>}
          {!locked && <button className="row-action mo-add" onClick={() => setFrames([...plainFrames(), { id: crypto.randomUUID(), name: `${mo.sequence} / New`, qty: 1 }], 'Added a frame')}>+ Add a frame</button>}</>}
        {tab === 'worksheets' && (isDoor ? <div className="empty-tab"><strong>No station worksheets are configured for this door MO.</strong></div> : <div className="worksheet-grid">{worksheets.map((sheet, index) => <article key={`${sheet.center}-${index}`}><header><strong>{sheet.center}</strong><small>{sheet.name}</small></header>{sheet.file ? <><button onClick={() => openFile(`mo:${mo.id}:${sheet.center}`, sheet.file)}><Icon name="file" /><span><strong>{sheet.file}</strong><small>Open the PDF</small></span></button>{!locked && <button onClick={() => attach(index)}><Icon name="plus" /><span>Replace with another PDF</span></button>}</> : <button onClick={() => attach(index)}><Icon name="plus" /><span><strong>Upload {sheet.name.toLowerCase()}</strong><small>PDF from the Teams sequence folder</small></span></button>}</article>)}</div>)}
        {tab === 'misc' && <dl className="misc-fields"><dt>Job name</dt><dd>{jobOf(mo.jobId).name}</dd><dt>Source</dt><dd>{jobOf(mo.jobId).number} - {jobOf(mo.jobId).name} | Seq {mo.sequence}</dd><dt>Component location</dt><dd>HQ/Stock</dd><dt>Finished product location</dt><dd>HQ/Post-Production</dd><dt>General contractor</dt><dd>{jobOf(mo.jobId).gc}</dd><dt>Company</dt><dd>1st Choice Glass</dd></dl>}
        {tab === 'takeoff' && (isDoor ? <div className="empty-tab"><strong>Takeoff CSV import is not used for this door MO.</strong><p>Manage the individual slabs and frames in the Doors tab.</p></div> : <div className="takeoff-grid"><label className="takeoff-drop"><Icon name="file" /><strong>{takeoffFile?.name || 'Choose the takeoff CSV from Chase'}</strong><small>Color and length in the CSV are ignored. Importing replaces the components and sets the stock lengths.</small><input type="file" accept=".csv" disabled={started} onChange={event => { setTakeoffFile(event.target.files?.[0] ?? null); setTakeoffError(''); }} /></label><section><h3>Last import</h3>{!mo.csvName ? <p>Nothing imported yet.</p> : <dl><dt>File</dt><dd><button className="row-action" onClick={() => openFile(`mo:${mo.id}:csv`, mo.csvName!)}>{mo.csvName}</button></dd><dt>Components</dt><dd>{components.length}</dd><dt>Imported</dt><dd>{mo.csvAt}</dd></dl>}{takeoffError && <p className="warning-text" role="alert">{takeoffError}</p>}{started && <p>Production has started, so the takeoff can't be replaced.</p>}<Button disabled={!takeoffFile || started} onClick={importCsv}>Import components from CSV</Button></section></div>)}
        {tab === 'sticks' && (isDoor ? <div className="empty-tab"><strong>Door units do not use CNC sticks.</strong></div> : <MOSticks key={mo.id} mo={mo} job={jobOf(mo.jobId).number} components={components} rows={stickRows} setRows={setStickRows} locked={locked} onNote={text => save({}, text)} />)}
        {tab === 'doors' && isDoor && <DoorMOSection key={mo.id} mo={mo} rows={doorRows} setRows={setDoorRows} />}
      </div>
    </article>
    <aside className="mo-chatter"><header>History and notes</header><div className="chatter-compose"><textarea value={note} onChange={event => setNote(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && note.trim()) { addHistory(note.trim(), 'note'); setNote(''); } }} placeholder="Log a note for the shop…" /><p><span>Ctrl + Enter to post</span><button disabled={!note.trim()} onClick={() => { addHistory(note.trim(), 'note'); setNote(''); }}>Log note</button></p></div><ol>{history.map(entry => <li key={entry.id}><span className="avatar">{entry.who.slice(0, 2).toUpperCase()}</span><div><p><strong>{entry.who}</strong><small>{entry.when}</small></p><span className={entry.kind === 'note' ? 'note' : ''}>{entry.text}</span></div></li>)}</ol></aside></div>
    {confirmCancel && <Modal title="Cancel manufacturing order" onClose={() => setConfirmCancel(false)}><p>This removes {mo.ref} from active production queues. Its history remains available.</p><div className="modal-actions"><Button secondary onClick={() => setConfirmCancel(false)}>Keep order</Button><button className="danger-button" onClick={() => { data.setStates(current => ({ ...current, [mo.id]: 'cancelled' })); data.saveTasks(data.tasks.filter(task => task.moId === mo.id).map(task => ({ ...task, state: 'Canceled' }))); addHistory('Cancelled the order'); setConfirmCancel(false); }}>Cancel order</button></div></Modal>}
    {frameOpen && <Modal title={frameOpen.name} onClose={() => setFrameOpen(null)}><dl className="frame-record"><dt>Job</dt><dd>{jobOf(mo.jobId).number} - {jobOf(mo.jobId).name}</dd><dt>Sequence / elevation</dt><dd>{frameOpen.name}</dd><dt>Quantity</dt><dd>{frameOpen.qty}</dd>{frameOpen.panels !== undefined && <><dt>Panels</dt><dd>{frameOpen.panels}</dd><dt>Rows</dt><dd>{frameOpen.rows}</dd></>}{frameOpen.notes && <><dt>Notes</dt><dd>{frameOpen.notes}</dd></>}<dt>Current stage</dt><dd><Status>{frameCounts.where(frameOpen)}</Status></dd></dl></Modal>}
  </div>;
}

type DoorHistoryEntry = { id: string; who: string; when: string; action: string; detail: string };
const doorHistory=(row:Rec):DoorHistoryEntry[]=>{try{const value=JSON.parse(String(row.history||'[]'));return Array.isArray(value)?value:[]}catch{return[]}};
const doorStageLabel=(stage:string)=>stage==='Apply Hardware'?'Hardware':stage==='Stage for Delivery'?'Staged':stage;
const doorCountStages:[string,string][]=[['Inventory','Inventory'],['CNC Prep','CNC Prep'],['Apply Hardware','Hardware'],['Test / QC','Test / QC'],['Wrap','Wrap'],['Stage for Delivery','Staged']];

function DoorMOSection({mo,rows,setRows}:{mo:MO;rows:Rec[];setRows:(fn:(rows:Rec[])=>Rec[])=>void}){
  const job=jobOf(mo.jobId),linked=rows.filter(row=>row.mo===mo.ref),[stage,setStage]=useState(''),[selected,setSelected]=useState(new Set<string>()),[addOpen,setAddOpen]=useState(false),[availableSelected,setAvailableSelected]=useState(new Set<string>()),[numberOpen,setNumberOpen]=useState(false),[numberDrafts,setNumberDrafts]=useState<{id:string;name:string;number:string}[]>([]),[holdTarget,setHoldTarget]=useState<Rec|null>(null),[holdReason,setHoldReason]=useState(''),[historyTarget,setHistoryTarget]=useState<Rec|null>(null),[removeTarget,setRemoveTarget]=useState<Rec|null>(null),[message,setMessage]=useState('');
  const available=rows.filter(row=>row.job===job.number&&!row.mo);
  const visible=linked.filter(row=>!stage||row.state===stage);
  const record=(row:Rec,action:string,detail:string,patch:Partial<Rec>)=>{
    const entry:DoorHistoryEntry={id:crypto.randomUUID(),who:'Anthony',when:new Date().toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}),action,detail};
    const history=[entry,...doorHistory(row)];
    return {...row,...patch,history:JSON.stringify(history),log:history.length};
  };
  const update=(row:Rec,action:string,detail:string,patch:Partial<Rec>)=>setRows(all=>all.map(item=>item.id===row.id?record(row,action,detail,patch):item));
  const openAdd=()=>{setAvailableSelected(new Set(available.map(row=>row.id)));setAddOpen(true)};
  const addSelectedDoors=()=>{
    const ids=availableSelected;let count=0;
    setRows(all=>all.map(row=>{if(!ids.has(row.id)||row.job!==job.number||row.mo)return row;count++;return record(row,'Linked to MO',`Added to ${mo.ref}`,{mo:mo.ref})}));
    setMessage(`Added ${count} door unit${count===1?'':'s'} to ${mo.ref}.`);setSelected(new Set());setAddOpen(false);
  };
  const openNumbering=()=>{
    setMessage('');
    const unnumbered=linked.filter(row=>!String(row.door_number||'').trim());
    if(!unnumbered.length){setMessage('All doors on this MO already have numbers.');return;}
    setNumberDrafts(unnumbered.map(row=>({id:row.id,name:String(row.name),number:String(row.door_number||'')})));setNumberOpen(true);
  };
  const saveNumbers=()=>{
    const numbers=numberDrafts.map(item=>item.number.trim());
    if(numbers.some(number=>!number)){setMessage('Enter a door number for each selected unit.');return;}
    const unique=new Set(numbers.map(number=>number.toLowerCase()));
    const alreadyUsed=new Set(rows.filter(row=>row.job===job.number&&!numberDrafts.some(item=>item.id===row.id)).map(row=>String(row.door_number||'').trim().toLowerCase()).filter(Boolean));
    if(unique.size!==numbers.length||numbers.some(number=>alreadyUsed.has(number.toLowerCase()))){setMessage('Door numbers must be unique within the job.');return;}
    const draftById=new Map(numberDrafts.map(item=>[item.id,item.number.trim()]));
    setRows(all=>all.map(row=>{const number=draftById.get(row.id);return number===undefined?row:record(row,'Door number assigned',`${String(row.door_number||'Unnumbered')} -> ${number}`,{door_number:number})}));
    setMessage(`Assigned numbers to ${numberDrafts.length} door units.`);setNumberOpen(false);setNumberDrafts([]);
  };
  const advanceSelected=()=>{
    if(!selected.size)return;
    let advanced=0,held=0,finished=0;
    setRows(all=>all.map(row=>{
      if(!selected.has(row.id))return row;
      if(row.qc_hold){held++;return row;}
      const at=DOOR_STATES.indexOf(String(row.state));
      if(at<0||at>=DOOR_STATES.length-1){finished++;return row;}
      const next=DOOR_STATES[at+1];advanced++;
      return record(row,'Stage advanced',`${String(row.state)} -> ${next}`,{state:next});
    }));
    setMessage(`Advanced ${advanced} door${advanced===1?'':'s'}${held?`; ${held} on QC hold skipped`:''}${finished?`; ${finished} already at the last stage`:''}.`);setSelected(new Set());
  };
  // Blake 12/4: in Odoo passing doors is select, push, select, push, one stage per click. Here: jump straight to a stage,
  // or pass every door at a stage in one tap. Doors on QC hold are skipped (and said so).
  const moveTo=(ids:Set<string>,target:string)=>{
    if(!ids.size||!target)return;let moved=0,held=0;
    setRows(all=>all.map(row=>{if(!ids.has(row.id)||row.state===target)return row;if(row.qc_hold){held++;return row}moved++;return record(row,'Stage changed',`${String(row.state)} -> ${target}`,{state:target})}));
    setMessage(`Moved ${moved} door${moved===1?'':'s'} to ${doorStageLabel(target)}${held?`; ${held} on QC hold skipped`:''}.`);setSelected(new Set());
  };
  const nextStage=stage?DOOR_STATES[DOOR_STATES.indexOf(stage)+1]:undefined,passable=visible.filter(row=>!row.qc_hold);
  const saveHold=()=>{if(!holdTarget||!holdReason.trim())return;update(holdTarget,'QC hold added',holdReason.trim(),{qc_hold:true,qc_reason:holdReason.trim()});setHoldTarget(null);setHoldReason('');setMessage(`${String(holdTarget.name)} put on QC hold.`)};
  const releaseHold=(row:Rec)=>{update(row,'QC hold released',String(row.qc_reason||'Reason not recorded'),{qc_hold:false,qc_reason:''});setMessage(`${String(row.name)} released from QC hold.`)};
  const removeFromMO=(row:Rec)=>{update(row,'Removed from MO',`Unlinked from ${mo.ref}`,{mo:''});setSelected(all=>{const next=new Set(all);next.delete(row.id);return next});setRemoveTarget(null);setMessage(`${String(row.name)} removed from this MO; the door record remains in All Doors.`)};
  const toggleSelection=(id:string)=>setSelected(current=>{const next=new Set(current);next.has(id)?next.delete(id):next.add(id);return next});
      const allVisible=visible.length>0&&visible.every(row=>selected.has(row.id));
  return <div className="door-mo-section">
    <div className="door-stage-counts">{doorCountStages.map(([value,label])=>{const count=linked.filter(row=>row.state===value).length;return <button type="button" className={`door-stage-count${stage===value?' active':''}`} key={value} onClick={()=>{setStage(current=>current===value?'':value);setSelected(new Set())}} aria-pressed={stage===value}><strong>{count}</strong><span>{label}</span></button>})}</div>
    <div className="door-toolbar"><div><Button secondary onClick={openAdd} disabled={mo.state==='done'||mo.state==='cancelled'}>Add Job Doors</Button><Button secondary onClick={openNumbering}>Assign Door Numbers</Button><Button onClick={advanceSelected} disabled={!selected.size||mo.state==='done'||mo.state==='cancelled'}>Advance Selected Doors{selected.size?` (${selected.size})`:''}</Button><select className="door-move" aria-label="Move selected doors straight to a stage" value="" disabled={!selected.size||mo.state==='cancelled'} onChange={event=>moveTo(selected,event.target.value)}><option value="">Move selected to…</option>{DOOR_STATES.map(s=><option key={s} value={s}>{doorStageLabel(s)}</option>)}</select>{stage&&nextStage&&passable.length>0&&mo.state!=='cancelled'&&<Button onClick={()=>moveTo(new Set(passable.map(row=>row.id)),nextStage)}>Pass all {passable.length} {doorStageLabel(stage)} to {doorStageLabel(nextStage)}</Button>}</div><span>{linked.length} door units on this MO</span></div>
    {message&&<div className="door-message" role="status"><span>{message}</span><button type="button" onClick={()=>setMessage('')} aria-label="Dismiss">×</button></div>}
    <div className="table-panel door-table-panel"><div className="table-wrap"><table className="door-mo-table"><thead><tr><th><input type="checkbox" aria-label="Select visible doors" checked={allVisible} onChange={event=>setSelected(current=>{const next=new Set(current);visible.forEach(row=>event.target.checked?next.add(row.id):next.delete(row.id));return next})}/></th><th>Reference</th><th>Door / Frame #</th><th>Type</th><th>Stage</th><th>QC Hold</th><th>Hold Reason</th><th>Log</th><th/></tr></thead><tbody>{visible.map(row=><tr key={row.id} className={selected.has(row.id)?'selected':''}><td><input type="checkbox" aria-label={`Select ${row.name}`} checked={selected.has(row.id)} onChange={()=>toggleSelection(row.id)}/></td><td><strong>{String(row.name)}</strong></td><td><Edit label={`Door or frame number for ${row.name}`} value={String(row.door_number||'')} onSave={value=>update(row,'Door number changed',`${String(row.door_number||'Unnumbered')} -> ${value}`,{door_number:value})}/></td><td><Status>{String(row.door_type||'Door Slab')}</Status></td><td><Status>{doorStageLabel(String(row.state||'Inventory'))}</Status></td><td><button type="button" className={`door-qc-switch${row.qc_hold?' on':''}`} role="switch" aria-checked={!!row.qc_hold} aria-label={`${row.qc_hold?'Release':'Put'} ${row.name} ${row.qc_hold?'from':'on'} QC hold`} onClick={()=>row.qc_hold?releaseHold(row):(setHoldReason(''),setHoldTarget(row))}><span/></button></td><td>{row.qc_hold?String(row.qc_reason||'Reason not entered'):'—'}</td><td><button type="button" className="door-log-link" onClick={()=>setHistoryTarget(row)}>{Number(row.log)||0}</button></td><td><button type="button" className="row-action danger" title={`Remove ${row.name} from this MO`} aria-label={`Remove ${row.name} from this MO`} onClick={()=>setRemoveTarget(row)}>⌫</button></td></tr>)}{!visible.length&&<tr><td colSpan={9} className="empty">{stage?'No doors at this stage.':'No door units linked yet. Add the job doors to start tracking them.'}</td></tr>}</tbody></table></div></div>
    {addOpen&&<Modal title={`Add Job Doors · ${job.number}`} onClose={()=>setAddOpen(false)}><p className="door-modal-note">Select unassigned door units for {job.name}. They will be linked to {mo.ref} and remain visible in Job Tracking → All Doors.</p>{available.length?<div className="door-modal-list">{available.map(row=><label key={row.id}><input type="checkbox" checked={availableSelected.has(row.id)} onChange={()=>setAvailableSelected(current=>{const next=new Set(current);next.has(row.id)?next.delete(row.id):next.add(row.id);return next})}/><span><strong>{String(row.name)}</strong><small>{String(row.door_number||'No door number')} · {String(row.door_type)} · {String(row.state)}</small></span></label>)}</div>:<div className="empty-tab"><strong>No unassigned door units for this job.</strong><p>Add the units in Job Tracking → All Doors, then return here.</p><Button secondary onClick={()=>{setAddOpen(false);window.dispatchEvent(new CustomEvent('portal-navigate',{detail:'inventory:doors'}))}}>Open All Doors</Button></div>}<div className="modal-actions"><Button secondary onClick={()=>setAddOpen(false)}>Cancel</Button><Button disabled={!availableSelected.size||!available.length} onClick={addSelectedDoors}>Add {availableSelected.size} selected</Button></div></Modal>}
    {numberOpen&&<Modal title="Assign Door Numbers" onClose={()=>setNumberOpen(false)}><p className="door-modal-note">Enter the door or frame number for each unnumbered unit on this MO.</p><div className="door-number-list">{numberDrafts.map(item=><label key={item.id}><span>{item.name}</span><input value={item.number} onChange={event=>setNumberDrafts(current=>current.map(row=>row.id===item.id?{...row,number:event.target.value}:row))} placeholder="C149-3 Active"/></label>)}</div>{message&&<p className="door-modal-error" role="alert">{message}</p>}<div className="modal-actions"><Button secondary onClick={()=>setNumberOpen(false)}>Cancel</Button><Button onClick={saveNumbers}>Save numbers</Button></div></Modal>}
    {holdTarget&&<Modal title={`QC hold · ${String(holdTarget.name)}`} onClose={()=>{setHoldTarget(null);setHoldReason('')}}><p className="door-modal-note">Enter why this door is being held. Held doors cannot advance to the next stage.</p><label className="door-hold-field"><span>Hold reason</span><textarea autoFocus value={holdReason} onChange={event=>setHoldReason(event.target.value)} /></label><div className="modal-actions"><Button secondary onClick={()=>{setHoldTarget(null);setHoldReason('')}}>Cancel</Button><Button disabled={!holdReason.trim()} onClick={saveHold}>Put on QC hold</Button></div></Modal>}
    {historyTarget&&<Modal title={`Door log · ${String(historyTarget.name)}`} onClose={()=>setHistoryTarget(null)}>{doorHistory(historyTarget).length?<ol className="door-history-list">{doorHistory(historyTarget).map(entry=><li key={entry.id}><strong>{entry.action}</strong><span>{entry.detail}</span><small>{entry.who} · {entry.when}</small></li>)}</ol>:<div className="empty-tab">No history has been recorded for this door yet.</div>}</Modal>}
    {removeTarget&&<Modal title="Remove door from this MO" onClose={()=>setRemoveTarget(null)}><p>{String(removeTarget.name)} will be unlinked from {mo.ref}. Its door record stays in All Doors and can be added again.</p><div className="modal-actions"><Button secondary onClick={()=>setRemoveTarget(null)}>Keep it</Button><button className="danger-button" onClick={()=>removeFromMO(removeTarget)}>Remove from MO</button></div></Modal>}
  </div>;
}

function DataTable({ heads, rows }: { heads: string[]; rows: ReactNode[][] }) {
  return <div className="table-wrap"><table><thead><tr>{heads.map(head => <th key={head}>{head}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cellIndex === 0 ? <strong>{cell}</strong> : cell}</td>)}</tr>)}</tbody></table></div>;
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => { const key = (event: KeyboardEvent) => event.key === 'Escape' && onClose(); window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [onClose]);
  return createPortal(<div className="overlay mo-modal" onMouseDown={onClose}><div role="dialog" aria-modal="true" aria-label={title} onMouseDown={event => event.stopPropagation()}><header><h2>{title}</h2><button onClick={onClose} aria-label="Close">×</button></header>{children}</div></div>, document.body);
}

export function NewMOForm({ data, copyId, onCancel, onSaved, onOpen }: { data: ManufacturingData; copyId?: string | null; onCancel: () => void; onSaved: (id: string) => void; onOpen: (id: string) => void }) {
  const copy = [...seedMOs, ...data.extra].find(mo => mo.id === copyId);
  const [product, setProduct] = useState<Product>(copy?.product ?? 'CW Frame Fabrication');
  const [system, setSystem] = useState<SystemType>(copy?.system ?? 'Curtainwall');
  const [jobId, setJobId] = useState(copy?.jobId ?? jobs[1]?.id ?? '');
  const [sequence, setSequence] = useState(copy?.sequence ?? '');
  const [responsible, setResponsible] = useState(copy?.assignee ?? 'p1');
  const [frames, setFrames] = useState<Set<string>>(new Set());
  const [files, setFiles] = useState({ takeoff: '', fab: '', csv: '' });
  const [numbers, setNumbers] = useState({ stockLengths: copy?.stockLengths ?? 18, horizontals: copy?.horizontals ?? 12, joints: copy?.joints ?? 34, vinylFeet: copy?.vinylFeet ?? 0, frontSet: copy?.frontSet ?? false });
  const [csv, setCsv] = useState<{ lines: MOLine[]; note: string; error?: boolean } | null>(null);
  const picked = useRef<{ takeoff?: File; fab?: File; csv?: File }>({});
  const csvText = useRef('');
  const readCsv = (text: string, color: string) => {
    csvText.current = text;
    const result = parseTakeoffCsv(text, color);
    if (result.error) { setCsv({ lines: [], note: result.error, error: true }); return; }
    setCsv({ lines: result.lines, note: `${result.lines.length} components, ${result.sticks} stock lengths. Color ${color}${result.unusual.length ? `. Set the size by hand on ${result.unusual.join(', ')}` : ', size 24 ft'}.` });
    setNumbers(current => ({ ...current, stockLengths: result.sticks }));
  };
  const [formError, setFormError] = useState('');
  const job = jobOf(jobId);
  const duplicate = data.mos.find(mo => mo.jobId === jobId && mo.sequence.toLowerCase() === sequence.trim().toLowerCase() && mo.product === product && mo.id !== copy?.id);
  const isDoor = product === 'Aluminum Door Slab';
  const kind: MOKind = isDoor ? 'door' : product === 'CW Frames Fabrication PP & FC' ? 'pbfc' : system === 'Curtainwall' ? 'curtainwall' : numbers.frontSet ? 'frontset' : 'storefront';
  const times = stationTimes({ kind, ...numbers });
  const total = times.reduce((sum, time) => sum + time.minutes, 0);
  // Frames come from the job's fab schedule (Projects > the job > Fab schedule, or its Excel import).
  const scheduleSeq = sequence.trim() ? findSequence(jobId, sequence) : undefined;
  const scheduleLines = scheduleSeq?.elevations ?? [];
  const scheduleFrames = scheduleLines.map(e => `${e.name.includes('/') ? e.name : `${scheduleSeq!.name} / ${e.name}`}${e.floor ? ` (floor ${e.floor})` : ''}`);
  const scheduleQty = new Map(scheduleLines.map((e, i) => [scheduleFrames[i], e]));
  const checks = isDoor ? [
    { ok: !!job && !duplicate, label: 'Job set, no existing door MO' },
  ] : [
    { ok: !!job && !!sequence.trim() && !duplicate, label: 'Job and sequence set, no existing MO' },
    { ok: frames.size > 0, label: 'Frames added from the fab schedule' },
    { ok: !!files.takeoff && (product === 'CW Frames Fabrication PP & FC' || !!files.fab), label: 'Station worksheets attached' },
    { ok: !!csv && !csv.error, label: 'Takeoff CSV read' },
  ];
  const save = (confirm: boolean) => {
    if (!isDoor && !sequence.trim()) { setFormError('Pick a job and enter the sequence first.'); return; }
    setFormError('');
    const id = nextMONumber(data.extra);
    const due = addDays(TODAY, 7);
    const mo: MO = { id, ref: `WH/MO/${id}`, product, system, jobId, sequence: sequence.trim(), state: confirm ? 'confirmed' : 'draft', frames: isDoor ? 0 : frames.size, stockLengths: isDoor ? 0 : numbers.stockLengths, horizontals: isDoor ? 0 : numbers.horizontals, joints: isDoor ? 0 : numbers.joints, vinylFeet: isDoor ? 0 : numbers.vinylFeet, progress: 0, start: TODAY, due, assignee: responsible, workCenter: isDoor ? 'Cutting and Door Department' : 'Shipping and Receiving',
      frontSet: kind === 'frontset' || undefined,
      frameList: isDoor ? [] : scheduleFrames.filter(name => frames.has(name)).map((name, index) => { const e = scheduleQty.get(name); return { id: `n${index}`, name, qty: e?.qty || 1, panels: e?.panels, rows: e?.rows } }),
      lines: isDoor ? [] : (csv?.lines ?? []).map(line => ({ ...line, color: job.color })),
      csvName: csv && !csv.error ? files.csv : undefined,
      csvAt: csv && !csv.error ? new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : undefined,
      sheets: isDoor ? [] : [{ center: 'Shipping and Receiving', name: 'Take Off', file: files.takeoff }, ...(kind === 'pbfc' ? [] : [{ center: 'Rhino 1350', name: 'Prepped Fab Sheets', file: files.fab }, { center: 'Assembly Team 1', name: 'Prepped Fab Sheets', file: files.fab }])],
      history: [{ id: crypto.randomUUID(), who: 'Anthony', when: new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), kind: 'change', text: confirm ? 'Created and confirmed' : 'Created as draft' }] };
    const { takeoff, fab, csv: csvFile } = picked.current;
    if (takeoff) void keepFile(`mo:${id}:Shipping and Receiving`, takeoff);
    if (fab && kind !== 'pbfc') ['Rhino 1350', 'Assembly Team 1'].forEach(center => void keepFile(`mo:${id}:${center}`, fab));
    if (csvFile && csv && !csv.error) void keepFile(`mo:${id}:csv`, csvFile);
    data.setExtra(current => [...current, mo]);
    if (!isDoor) linkMOToSequence(jobId, sequence, mo.ref);
    if (confirm && !isDoor && mo.lines?.length) { const pick = pullPickList(mo, mo.lines); window.dispatchEvent(new CustomEvent('portal-notify', { detail: `Pick list: ${pick.pulled} sticks pulled and consumed. ${shortText(pick)}` })); mo.history = [{ id: crypto.randomUUID(), who: 'Anthony', when: mo.history![0].when, kind: 'change', text: `Pick list: ${pick.pulled} sticks pulled and consumed. ${shortText(pick)}` }, ...mo.history!]; data.setExtra(current => current.map(x => x.id === mo.id ? mo : x)); }
    logEvent(`${mo.ref} ${confirm ? 'created and confirmed' : 'saved as draft'} for ${job.name}, sequence ${sequence.trim()}`, mo);
    celebrate(confirm ? `${mo.ref} confirmed` : `${mo.ref} saved`);
    onSaved(id);
  };
  const products: { value: Product; hint: string }[] = [
    { value: 'CW Frame Fabrication', hint: 'Back members, or back members with PB/FC' },
    { value: 'SF Frame Fabrication', hint: 'Storefront frames' },
    { value: 'CW Frames Fabrication PP & FC', hint: 'Only pressure bar and face cap' },
    { value: 'Cassette Unit Fabrication', hint: 'Cassette units' },
    { value: 'Aluminum Door Slab', hint: 'Door slabs and frames, tracked through shop stages' },
  ];
  return <div className="page production-page new-mo-page"><PageHead title="New manufacturing order" subtitle="Use the takeoff PDF, prep fab sheet and CSV from Chase's email. Save them to the Teams sequence folder first." />
    <div className="new-mo-layout"><main className="new-mo-form">
      <FormSection n="1" title="Order" description="Pick the product from what is being made. System type comes from the email.">
        <div className="product-options">{products.map(option => <button className={product === option.value ? 'active' : ''} key={option.value} onClick={() => { setProduct(option.value); if (option.value === 'Aluminum Door Slab') setSystem('Mixed'); else if (option.value === 'SF Frame Fabrication') setSystem('Storefront'); else setSystem('Curtainwall'); }}><strong>{option.value}</strong><small>{option.hint}</small></button>)}</div>
        <div className="form-grid"><Filter label="Job"><select value={jobId} onChange={event => { setJobId(event.target.value); if (csvText.current) readCsv(csvText.current, jobOf(event.target.value).color); }}>{jobs.map(item => <option value={item.id} key={item.id}>{item.number} - {item.name}</option>)}</select></Filter><Filter label="Sequence #"><input value={sequence} onChange={event => { setSequence(event.target.value); setFrames(new Set()); }} placeholder="5A" /></Filter></div>
        {duplicate && <div className="duplicate-warning"><span>!</span><p>{duplicate.ref} already exists for this job and sequence.</p><button onClick={() => onOpen(duplicate.id)}>Open it</button></div>}{formError && <div className="duplicate-warning"><span>!</span><p>{formError}</p></div>}
        <div className="form-grid"><Filter label="System type">{isDoor ? <div className="segmented"><button className="active" disabled>Mixed</button></div> : <div className="segmented">{(['Curtainwall', 'Storefront'] as SystemType[]).map(value => <button className={system === value ? 'active' : ''} key={value} onClick={() => setSystem(value)}>{value === 'Curtainwall' ? 'Curtain wall' : value}</button>)}</div>}</Filter><Filter label="Responsible"><select value={responsible} onChange={event => setResponsible(event.target.value)}>{people.map(person => <option value={person.id} key={person.id}>{person.name}</option>)}</select></Filter></div>
        {!isDoor && <p className="job-color-note">Job Tracking color for this job: <strong>{job.color}</strong>. Components will use this, not the takeoff color.</p>}
      </FormSection>
      {!isDoor ? <FormSection n="2" title="Frames" description="Add the frames from the fabrication schedule. Names match the elevations on the fab sheets.">
        {!scheduleFrames.length ? <div className="empty-tab">{!sequence.trim() ? 'Enter a sequence to load its frames from the fab schedule.' : <>{scheduleSeq ? `Sequence ${scheduleSeq.name} has no lines on the fab schedule yet.` : `Sequence ${sequence.trim()} is not on ${job.name}'s fab schedule.`} Import the Fabrication_Sequence Schedule Excel or add the lines on the project's Fab schedule. <button className="pr-link" onClick={() => { localStorage.setItem('projects.selected', jobId); window.dispatchEvent(new CustomEvent('portal-navigate', { detail: 'projects:overview' })); }}>Open the project</button></>}</div> : <div className="frame-options"><header><span>Fab schedule for sequence {sequence}</span><button onClick={() => setFrames(frames.size === scheduleFrames.length ? new Set() : new Set(scheduleFrames))}>{frames.size === scheduleFrames.length ? 'Clear' : 'Add all'}</button></header><div>{scheduleFrames.map(frame => <label key={frame}><input type="checkbox" checked={frames.has(frame)} onChange={() => setFrames(current => { const next = new Set(current); next.has(frame) ? next.delete(frame) : next.add(frame); return next; })} />{frame}</label>)}</div></div>}
      </FormSection> : <FormSection n="2" title="Door units" description="Save the order, then add this job's door slabs and frames in the Doors tab."><div className="empty-tab">Door numbering and shop stages are tracked per unit on the MO.</div></FormSection>}
      {!isDoor && <FormSection n="3" title="Files" description="Station worksheets go to the stations. The CSV fills in the components.">
        <div className="file-grid"><FileDrop label="Takeoff PDF (Shipping and Receiving)" accept=".pdf" value={files.takeoff} onChange={value => setFiles(current => ({ ...current, takeoff: value }))} onFile={file => { picked.current.takeoff = file; }} />{product !== 'CW Frames Fabrication PP & FC' && <FileDrop label="Prep fab sheet (Rhino 1350 and Assembly)" accept=".pdf" value={files.fab} onChange={value => setFiles(current => ({ ...current, fab: value }))} onFile={file => { picked.current.fab = file; }} />}<FileDrop label="Takeoff CSV" accept=".csv" value={files.csv} onChange={value => setFiles(current => ({ ...current, csv: value }))} onFile={file => { picked.current.csv = file; file.text().then(text => readCsv(text, job.color)); }} /></div>{csv && <p className={csv.error ? 'warning-text' : 'job-color-note'} role="status">{csv.note}</p>}
      </FormSection>}
      {!isDoor && <FormSection n="4" title="Work order times" description="Enter the counts from the fab sheet. Minutes are figured from the 1CG standard times.">
        <div className="form-grid four"><NumberField label="Stock lengths" value={numbers.stockLengths} onChange={value => setNumbers(current => ({ ...current, stockLengths: value }))} />{kind === 'curtainwall' && <NumberField label="Horizontals" hint="Heads and sills" value={numbers.horizontals} onChange={value => setNumbers(current => ({ ...current, horizontals: value }))} />}<NumberField label={kind === 'pbfc' ? 'Vinyl (linear ft)' : 'Joints'} value={kind === 'pbfc' ? numbers.vinylFeet : numbers.joints} onChange={value => setNumbers(current => kind === 'pbfc' ? { ...current, vinylFeet: value } : { ...current, joints: value })} />{system === 'Storefront' && kind !== 'pbfc' && <label className="front-set"><input type="checkbox" checked={numbers.frontSet} onChange={event => setNumbers(current => ({ ...current, frontSet: event.target.checked }))} /> Front set</label>}</div>
        <DataTable heads={['Operation', 'Work center', 'Workers', 'Figured as', 'Minutes']} rows={times.map(time => [time.operation, time.workCenter, time.workers, time.formula, time.minutes])} /><div className="time-total">Total <strong>{fmtMinutes(total)}</strong></div>
      </FormSection>}
    </main>
    <aside className="new-summary"><h2>Summary</h2><dl><dt>Job</dt><dd>{job.name}</dd><dt>Sequence</dt><dd>{sequence || 'Not set'}</dd>{isDoor ? <><dt>Door units</dt><dd>Added after saving</dd></> : <><dt>Frames</dt><dd>{frames.size}</dd><dt>Planned time</dt><dd><strong>{fmtMinutes(total)}</strong></dd></>}</dl><h2>Before you confirm</h2><ul>{checks.map(check => <li className={check.ok ? 'done' : ''} key={check.label}><span>{check.ok ? '✓' : ''}</span>{check.label}</li>)}</ul><div className="summary-actions"><Button disabled={!checks.every(check => check.ok)} onClick={() => save(true)}>Save and confirm</Button><Button secondary onClick={() => save(false)}>Save as draft</Button><button onClick={onCancel}>Cancel</button></div></aside></div>
  </div>;
}

function FormSection({ n, title, description, children }: { n: string; title: string; description: string; children: ReactNode }) { return <section className="form-section"><header><span>{n}</span><div><h2>{title}</h2><p>{description}</p></div></header><div>{children}</div></section>; }
function NumberField({ label, hint, value, onChange }: { label: string; hint?: string; value: number; onChange: (value: number) => void }) { return <label className="prod-field"><span>{label}</span><input type="number" min="0" value={value} onChange={event => onChange(+event.target.value)} />{hint && <small>{hint}</small>}</label>; }
function FileDrop({ label, accept, value, onChange, onFile }: { label: string; accept: string; value: string; onChange: (value: string) => void; onFile?: (file: File) => void }) { return <label className="file-drop"><Icon name="file" /><span><strong>{label}</strong><small>{value || 'Choose file'}</small></span>{value && <b>✓</b>}<input type="file" accept={accept} onChange={event => { const file = event.target.files?.[0]; if (file) { onChange(file.name); onFile?.(file); } }} /></label>; }

export function MOPeek({ mo, data, onOpen, children }: { mo: MO; data: ManufacturingData; onOpen: (id: string) => void; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const openTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [position, setPosition] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const show = () => { clearTimeout(closeTimer.current); openTimer.current = setTimeout(() => { const rect = ref.current?.getBoundingClientRect(); if (rect) { const left = Math.max(8, Math.min(rect.left, window.innerWidth - 308)); setPosition(rect.bottom > window.innerHeight * .62 ? { left, bottom: window.innerHeight - rect.top + 6 } : { left, top: rect.bottom + 6 }); } }, 350); };
  const hide = () => { clearTimeout(openTimer.current); closeTimer.current = setTimeout(() => setPosition(null), 160); };
  useEffect(() => () => { clearTimeout(openTimer.current); clearTimeout(closeTimer.current); }, []);
  const tasks = data.tasks.filter(task => task.moId === mo.id);
  const current = currentStation(tasks);
  return <><span ref={ref} className="peek-trigger" tabIndex={0} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onKeyDown={event => event.key === 'Escape' && setPosition(null)}>{children}</span>{position && createPortal(<div className="mo-peek" role="dialog" style={position} onMouseEnter={() => clearTimeout(closeTimer.current)} onMouseLeave={hide} onClick={event => event.stopPropagation()}><header><span><strong>{mo.ref}</strong><small>{jobOf(mo.jobId).number} {jobOf(mo.jobId).name}, seq {mo.sequence}</small></span><Status>{stateLabel[mo.state]}</Status></header><dl><dt>Product</dt><dd>{mo.product}</dd><dt>Frames</dt><dd>{mo.frames}</dd><dt>Dates</dt><dd>{friendly(mo.start)} to {friendly(mo.due)}</dd><dt>Work orders</dt><dd>{tasks.filter(task => task.state === 'Complete').length} of {tasks.length} done</dd>{current && <><dt>Now at</dt><dd>{current.dept}</dd></>}</dl><footer><button onClick={() => { setPosition(null); onOpen(mo.id); }}>Open MO →</button></footer></div>, document.body)}</>;
}
