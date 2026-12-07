// The portal's real date. Everything that needs "today" reads it from here.
// The demo records were written around Nov 24, 2026. liveSeed() moves those dates to the same number of
// working days before or after the real today, so the demo shop always looks like this week.
// Real Odoo snapshots (sticks-real.ts, purchase-data.ts), contract dates and holidays are not moved.

const pad = (n: number) => String(n).padStart(2, '0');
export const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const TODAY = isoOf(new Date());
/** The real date and time, to the minute. */
export const stampNow = () => { const d = new Date(); return `${isoOf(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}` };

const noon = (iso: string) => new Date(`${iso}T12:00:00`);
export const addDays = (iso: string, n: number) => { const d = noon(iso); d.setDate(d.getDate() + n); return isoOf(d) };
const weekend = (iso: string) => noon(iso).getDay() % 6 === 0;
/** n working days (Monday to Friday) after a date, or before it when n is negative. */
export const workday = (iso: string, n: number) => { let d = iso; for (let left = Math.abs(n); left > 0;) { d = addDays(d, Math.sign(n)); if (!weekend(d)) left-- } return d };
export const mondayOf = (iso: string) => addDays(iso, -((noon(iso).getDay() + 6) % 7));
/** The Saturday before a date (a week back when the date is a Saturday). */
export const lastSaturday = (iso = TODAY) => addDays(iso, -((noon(iso).getDay() + 1) % 7 || 7));
/** The payroll week number and its year, for names like "Junior 2026 W47 TS". */
export const weekOf = (iso: string) => { const thu = addDays(mondayOf(iso), 3), year = Number(thu.slice(0, 4)); return { year, week: Math.floor(Math.round((noon(thu).getTime() - noon(`${year}-01-01`).getTime()) / 864e5) / 7) + 1 } };
export const shortDay = (iso: string) => noon(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
export const longDay = (iso = TODAY) => noon(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

/* ---------- demo records ---------- */

const DEMO_DAY = '2026-11-24';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A demo date moved to the real calendar. */
export const liveDay = (iso: string) => { let n = 0, d = DEMO_DAY; const step = iso > DEMO_DAY ? 1 : -1; while (d !== iso) { d = addDays(d, step); if (!weekend(d)) n += step } return workday(TODAY, n) };
const liveString = (s: string) => {
  const iso = /^(20\d\d-\d\d-\d\d)(T\d\d:\d\d)?$/.exec(s);
  if (iso) return liveDay(iso[1]) + (iso[2] ?? '');
  const text = /^([A-Z][a-z]{2}) (\d{1,2})(,? \d{1,2}:\d\d [AP]M)?$/.exec(s), month = text ? MONTHS.indexOf(text[1]) : -1;
  return text && month >= 0 ? shortDay(liveDay(`2026-${pad(month + 1)}-${pad(Number(text[2]))}`)) + (text[3] ?? '') : s;
};
/** Moves every value that is only a date ("2026-11-24", "2026-11-24T10:30", "Nov 24"). Sentences are left alone. */
export function liveSeed<T>(value: T): T {
  if (typeof value === 'string') return liveString(value) as T;
  if (Array.isArray(value)) return value.map(v => liveSeed(v)) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, liveSeed(v)])) as T;
  return value;
}

/* ---------- this browser ---------- */

// Once: demo work saved while the portal was stuck on Nov 24 moves along with the demo records.
if (!localStorage.getItem('portal.dates.v1')) {
  for (const key of ['production.tasks.v2', 'inventory.transfers.v1', 'portal.events.v1']) {
    try { const saved = JSON.parse(localStorage.getItem(key) || 'null'); if (saved) localStorage.setItem(key, JSON.stringify(liveSeed(saved))) } catch { /* not readable: leave it */ }
  }
  localStorage.setItem('portal.dates.v1', JSON.stringify(TODAY));
}

// A screen left open overnight starts the new day by itself: not within 10 minutes of someone using it,
// and never with a window or form open.
let lastUse = Date.now();
['pointerdown', 'keydown'].forEach(e => window.addEventListener(e, () => { lastUse = Date.now() }, true));
window.setInterval(() => {
  const at = document.activeElement as HTMLInputElement | null, typed = !!at && /^(INPUT|TEXTAREA)$/.test(at.tagName) && !!at.value;
  if (isoOf(new Date()) !== TODAY && Date.now() - lastUse > 600000 && !typed && !document.querySelector('.modal,[role=dialog],.new-mo-page')) location.reload();
}, 30000);
