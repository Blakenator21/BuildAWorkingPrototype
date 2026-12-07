// Drawings driven by live records. Every one also says its numbers in words, and each part can be clicked.
import type { MOFrame, Task } from './production-data';
import type { PurchaseOrder } from './purchase-data';
import { shortDay, TODAY } from './today';
import './LiveArt.css';

const INK = '#242424', RED = '#c8252c', OFF = '#d9d9d5';
const share = (list: Task[], of: (t: Task) => number) => { const need = list.reduce((a, t) => a + t.required, 0); return need ? Math.min(1, list.reduce((a, t) => a + of(t), 0) / need) : 0 };

/** One frame of the MO. Verticals fill in with cutting, horizontals with assembly, glass openings with QC. */
export function FrameArt({ frames, tasks, onTask }: { frames: MOFrame[]; tasks: Task[]; onTask: (id?: string) => void }) {
  const f = frames[0]; if (!f) return null;
  const cols = Math.min(8, Math.max(1, f.panels ?? 2)), rows = Math.min(5, Math.max(1, f.rows ?? 1)), W = 150, H = 84;
  const cutting = tasks.filter(t => /^cut/i.test(t.operation)), assembly = tasks.filter(t => /^assembl/i.test(t.operation));
  const parts = [{ name: 'Cut', list: cutting, v: share(cutting, t => t.done) }, { name: 'Assembled', list: assembly, v: share(assembly, t => t.done) }, { name: 'QC passed', list: assembly, v: share(assembly, t => t.passed) }];
  const lit = (i: number, n: number, v: number) => n > 0 && i < Math.round(v * n) ? INK : OFF;
  return <div className="la-row"><svg viewBox={`-4 -4 ${W + 8} ${H + 8}`} className="la-frame" role="img" aria-label={`Frame ${f.name}: ${parts.map(p => `${p.name} ${Math.round(p.v * 100)}%`).join(', ')}`}>
    {Array.from({ length: cols * rows }, (_, i) => <rect key={i} x={(i % cols) * W / cols} y={Math.floor(i / cols) * H / rows} width={W / cols} height={H / rows} fill={i < Math.round(parts[2].v * cols * rows) ? '#e4eaec' : '#fff'} />)}
    {Array.from({ length: rows + 1 }, (_, i) => <line key={`h${i}`} x1={0} x2={W} y1={i * H / rows} y2={i * H / rows} stroke={lit(i, rows + 1, parts[1].v)} strokeWidth={4} />)}
    {Array.from({ length: cols + 1 }, (_, i) => <line key={`v${i}`} y1={-2} y2={H + 2} x1={i * W / cols} x2={i * W / cols} stroke={lit(i, cols + 1, parts[0].v)} strokeWidth={5} />)}
  </svg><div className="la-words"><strong>{frames.length > 1 ? `${f.name} and ${frames.length - 1} more` : f.name}</strong>{parts.map(p => <button key={p.name} disabled={!p.list.length} onClick={() => onTask(p.list[0]?.id)}><span>{p.name}</span><i><b style={{ width: `${p.v * 100}%` }} /></i><em>{p.list.length ? `${Math.round(p.v * 100)}%` : 'No work order'}</em></button>)}</div></div>;
}

/** Trailer that fills from the front as load lines are ticked. */
export function TruckFill({ lines }: { lines: { item: string; qty: number; loaded: number }[] }) {
  const total = lines.reduce((a, l) => a + l.qty, 0), on = lines.reduce((a, l) => a + Math.min(l.qty, l.loaded), 0);
  let x = 0;
  return <div className="la-truck"><svg viewBox="0 0 300 82" role="img" aria-label={`${on} of ${total} on the truck`}>
    <rect x="62" y="8" width="230" height="50" fill="#fff" stroke={INK} strokeWidth="2" />
    {lines.map((l, i) => { const w = total ? (l.qty / total) * 226 : 0, at = 64 + x; x += w; return <g key={i}><title>{`${l.item}: ${l.loaded} of ${l.qty}`}</title><rect x={at} y="10" width={w} height="46" fill="#f3f3f0" stroke="#fff" /><rect x={at} y="10" width={l.qty ? w * Math.min(1, l.loaded / l.qty) : 0} height="46" fill={INK} stroke="#fff" /></g> })}
    <path d="M58 58H8V36l12-16h38z" fill={on >= total && total > 0 ? INK : RED} /><path d="M22 24h18v12H14z" fill="#fff" />
    {[28, 92, 238, 264].map(c => <circle key={c} cx={c} cy="64" r="9" fill={INK} stroke="#fff" strokeWidth="2" />)}
  </svg><small>{on} of {total} pieces on the truck</small></div>;
}

/** Ordered, confirmed, expected, received. Late is red and says so. */
export function PoTimeline({ order: p, onReceipt }: { order: PurchaseOrder; onReceipt: () => void }) {
  const need = p.lines.reduce((a, l) => a + l.qty, 0), got = p.lines.reduce((a, l) => a + l.received, 0), full = need > 0 && got >= need, due = p.expected.slice(0, 10);
  const late = p.state === 'purchase' && !full && !!due && due < TODAY;
  const steps = [{ name: 'Written', on: true, note: p.ordered ? shortDay(p.ordered.slice(0, 10)) : '' }, { name: 'Confirmed', on: p.state === 'purchase', note: p.state === 'purchase' ? 'Yes' : 'Not yet' }, { name: late ? 'Late' : 'Expected', on: full || (p.state === 'purchase' && !!due && due <= TODAY), note: due ? shortDay(due) : 'No date', late }, { name: 'Received', on: full, note: `${got} of ${need}` }];
  if (p.state === 'cancel') return null;
  return <div className="la-time" aria-label="Order progress">{steps.map(s => <button key={s.name} className={`${s.on ? 'on' : ''} ${s.late ? 'late' : ''}`} disabled={p.state !== 'purchase'} onClick={onReceipt} title="Open the receipt"><i /><strong>{s.name}</strong><small>{s.note}</small></button>)}</div>;
}

/** The floor in station order. Red means something there is blocked. */
export function ShopMap({ stations, current, pick }: { stations: { name: string; tasks: Task[] }[]; current: string; pick: (name: string) => void }) {
  return <div className="la-shop" aria-label="Shop floor map">{stations.map(s => {
    const run = s.tasks.filter(t => t.state === 'Running').length, stop = s.tasks.filter(t => t.state === 'Blocked').length, open = s.tasks.filter(t => t.state !== 'Complete' && t.state !== 'Canceled').length;
    return <button key={s.name} className={`${stop ? 'stop' : run ? 'run' : ''} ${current === s.name ? 'current' : ''}`} onClick={() => pick(current === s.name ? 'all' : s.name)}><strong>{s.name}</strong><span>{stop ? `${stop} blocked` : run ? `${run} running` : open ? `${open} waiting` : 'Clear'}</span><i>{Array.from({ length: Math.min(8, open) }, (_, i) => <b key={i} className={i < run ? 'go' : ''} />)}</i></button>;
  })}</div>;
}
