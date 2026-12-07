// Missed and late days worked out from the real check-ins, like Odoo would from the working schedule
// (Odoo 12/4/2026: everyone is on "Standard 40 hours/week", Mon to Fri, 7:00 to 3:30 with lunch 12:00 to 12:30).
// Late = first check-in of a weekday after the start time (+ grace). Missed = a weekday with no check-in,
// unless it is a company holiday or approved time off.
import { addDays, mondayOf, TODAY } from './today';
import { COMPANY_HOLIDAYS, SHOP_START, toMin, type Employee, type Punch } from './employee-data';

export type TimeOff = { id: string; empId: string; from: string; to: string; kind: string; reason?: string };
const read = <T,>(k: string, f: T): T => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? f } catch { return f } };
export const TIMEOFF_KEY = 'employees.timeoff.v1', RULES_KEY = 'attendance.rules.v1';
export const readTimeOff = () => read<TimeOff[]>(TIMEOFF_KEY, []);
export function addTimeOff(t: TimeOff) { localStorage.setItem(TIMEOFF_KEY, JSON.stringify([t, ...readTimeOff()])); window.dispatchEvent(new Event('attendance-change')) }
export type Rules = { start: string; grace: number };
export const readRules = (): Rules => ({ start: SHOP_START, grace: 0, ...read<Partial<Rules>>(RULES_KEY, {}) });
export function saveRules(r: Rules) { localStorage.setItem(RULES_KEY, JSON.stringify(r)); window.dispatchEvent(new Event('attendance-change')) }

const holidays = new Set(COMPANY_HOLIDAYS.map(([d]) => `${d.slice(6)}-${d.slice(0, 2)}-${d.slice(3, 5)}`));
const weekday = (d: string) => { const n = new Date(`${d}T12:00:00`).getDay(); return n > 0 && n < 6 };
const usToIso = (v: string) => { const [m, d, y] = v.split('/'); return y && m && d ? `${y}-${m}-${d}` : v };

export type Period = 'thisweek' | 'lastweek' | 'last4' | 'all';
export const PERIODS: [Period, string][] = [['thisweek', 'This week'], ['lastweek', 'Last week'], ['last4', 'Last 4 weeks'], ['all', 'All records']];
/** Work days in a period, up to yesterday (today isn't over yet), starting no earlier than the first attendance record. */
export function workDays(p: Period, punches: Punch[]): string[] {
  const first = punches.reduce((a, x) => x.date < a ? x.date : a, TODAY), mon = mondayOf(TODAY);
  const [from, to] = p === 'thisweek' ? [mon, addDays(TODAY, -1)] : p === 'lastweek' ? [addDays(mon, -7), addDays(mon, -1)] : p === 'last4' ? [addDays(mon, -21), addDays(TODAY, -1)] : [first, addDays(TODAY, -1)];
  const out: string[] = []; for (let d = from < first ? first : from; d <= to; d = addDays(d, 1)) if (weekday(d) && !holidays.has(d)) out.push(d); return out;
}
export type DayMark = { date: string; kind: 'Missed' | 'Late' | 'Time off'; detail: string };
/** Every missed and late day for one employee in the given days. */
export function marks(e: Employee, days: string[], punches: Punch[], off = readTimeOff(), rules = readRules()): DayMark[] {
  const hired = usToIso(e.hired), mine = punches.filter(p => p.empId === e.id), limit = toMin(rules.start) + rules.grace, out: DayMark[] = [];
  days.filter(d => d >= hired).forEach(d => {
    const ins = mine.filter(p => p.date === d).sort((a, b) => a.in.localeCompare(b.in)), away = off.find(t => t.empId === e.id && t.from <= d && d <= t.to);
    if (away) { if (!ins.length) out.push({ date: d, kind: 'Time off', detail: away.kind }); return }
    if (!ins.length) { out.push({ date: d, kind: 'Missed', detail: 'No check-in' }); return }
    const first = toMin(ins[0].in); if (first > limit) out.push({ date: d, kind: 'Late', detail: `In at ${ins[0].in}, ${first - toMin(rules.start)} min late` });
  });
  return out;
}
