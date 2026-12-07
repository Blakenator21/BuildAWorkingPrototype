// Budget hours from attendance. Used = starting hours (from before the attendance list begins) + punches
// for this job and cost code. Clicking a number opens the entries behind it.
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './App';
import { exportPlain } from './DataIO';
import { ALL_COST_CODES, fmtTime, seedEmployees, seedPunches, useAttendance, worked, type Punch } from './employee-data';
import { shortDay, weekOf } from './today';
import './Labor.css';

// Odoo's cost codes. MISC is Miscellaneous, the overhead line.
export const costCode = (code: string) => code === 'MISC' ? 'Miscellaneous' : ALL_COST_CODES.find(c => c.endsWith(` ${code}`)) ?? code;
const weekLabel = (iso: string) => `W${weekOf(iso).week}`;
const nameOf = (id: string) => seedEmployees.find(e => e.id === id)?.name ?? id;

export function useLabor(number: string) {
  const { punches, now } = useAttendance();
  return useMemo(() => {
    const mine = (list: Punch[], code: string) => list.filter(p => p.job.startsWith(number) && p.costCode === costCode(code));
    const sum = (list: Punch[]) => list.reduce((a, p) => a + worked(p, now), 0);
    const entries = (code: string, week?: string) => mine(punches, code).filter(p => !week || weekLabel(p.date) === week).sort((a, b) => (b.date + b.in).localeCompare(a.date + a.in));
    // Starting hours stay fixed, so adding, fixing or deleting a punch moves the budget.
    const opening = (code: string, actual: number) => Math.max(0, Math.round(actual - sum(mine(seedPunches, code).filter(p => p.out))));
    return { entries, opening, hours: (p: Punch) => worked(p, now), week: (code: string, w: string) => Math.round(sum(entries(code, w))), used: (code: string, actual: number) => Math.round(opening(code, actual) + sum(entries(code))) };
  }, [punches, now, number]);
}
export type Labor = ReturnType<typeof useLabor>;
export type LaborPick = { code: string; dept: string; actual: number; week?: string };

export function HoursLink({ value, onClick }: { value: number; onClick: () => void }) {
  return value ? <button type="button" className="labor-link" title="Show the entries behind this number" onClick={onClick}>{value.toLocaleString()}</button> : null;
}

export function LaborEntries({ labor, pick, number, close }: { labor: Labor; pick: LaborPick; number: string; close: () => void }) {
  const [q, setQ] = useState('');
  const rows = labor.entries(pick.code, pick.week).filter(p => `${nameOf(p.empId)} ${p.task} ${p.date}`.toLowerCase().includes(q.toLowerCase()));
  const start = pick.week || q ? 0 : labor.opening(pick.code, pick.actual), total = start + rows.reduce((a, p) => a + labor.hours(p), 0);
  return createPortal(<div className="labor-back" onMouseDown={e => e.target === e.currentTarget && close()} onKeyDown={e => e.key === 'Escape' && close()}>
    <section className="labor-box" role="dialog" aria-modal="true" aria-label={`${pick.dept} hours`}>
      <header><div><strong>{pick.dept} hours{pick.week ? `, ${pick.week}` : ''}</strong><small>{number} · {costCode(pick.code)} · {rows.length} entries · {total.toFixed(1)} h</small></div><input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Person, task or date" aria-label="Search entries" /></header>
      <div className="labor-scroll"><table><thead><tr><th>Date</th><th>Employee</th><th>Task</th><th>In</th><th>Out</th><th className="px-right">Hours</th></tr></thead><tbody>
        {rows.map(p => <tr key={p.id}><td>{shortDay(p.date)}</td><td>{nameOf(p.empId)}</td><td>{p.task}</td><td>{fmtTime(p.in)}</td><td>{p.out ? fmtTime(p.out) : 'Still in'}</td><td className="px-right">{labor.hours(p).toFixed(1)}</td></tr>)}
        {start > 0 && <tr className="labor-start"><td colSpan={5}>Starting hours, from before the attendance list begins (demo number)</td><td className="px-right">{start.toLocaleString()}</td></tr>}
        {!rows.length && !start && <tr><td colSpan={6}>No attendance entries for this yet.</td></tr>}
      </tbody></table></div>
      <footer><Button secondary onClick={() => { close(); window.dispatchEvent(new CustomEvent('portal-navigate', { detail: 'employees:attendance' })) }}>Open Attendance</Button><Button secondary onClick={() => exportPlain(`${number} ${pick.dept} hours`, rows.map(p => ({ Date: p.date, Employee: nameOf(p.empId), Task: p.task, In: p.in, Out: p.out ?? '', Hours: Number(labor.hours(p).toFixed(2)) })))}>Export</Button><Button onClick={close}>Close</Button></footer>
    </section>
  </div>, document.body);
}
