// Counts (Odoo Physical Inventory): count a rack bay, type what's really there, apply. The difference
// becomes a stock adjustment, lot = job, like the rack counts entered into Odoo per bay.
import { useState } from 'react';
import { Button, Icon, PageHead } from './App';
import { rackBays, seedStock } from './inventory-data';
import './Purchase.css';

type Count = { id: string; at: string; location: string; by: string; lines: { part: string; job: string; before: number; counted: number }[] };
type Row = { key: string; part: string; job: string; onHand: number; counted: number | ''; isNew?: boolean };
function read<T>(k: string, f: T): T { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? f } catch { return f } }
const k3 = (part: string, loc: string, job: string) => `${part}|${loc}|${job}`;

export function CountsView({ deltas, setDeltas }: { deltas: Record<string, number>; setDeltas: (fn: (x: Record<string, number>) => Record<string, number>) => void }) {
  const [location, setLocation] = useState(() => localStorage.getItem('inventory.count.loc') || 'HQ/Pit Zone');
  const [history, setHistoryState] = useState<Count[]>(() => read('inventory.counts.v1', []));
  const setHistory = (h: Count[]) => { setHistoryState(h); localStorage.setItem('inventory.counts.v1', JSON.stringify(h)) };
  const onHandAt = (loc: string) => {
    const map = new Map<string, { part: string; job: string; onHand: number }>();
    seedStock.filter(s => s.location === loc).forEach(s => map.set(k3(s.part, loc, s.job), { part: s.part, job: s.job, onHand: s.onHand }));
    Object.entries(deltas).forEach(([k, v]) => { const [part, l, job] = k.split('|'); if (l !== loc) return; const old = map.get(k); map.set(k, { part, job, onHand: (old?.onHand ?? 0) + v }) });
    return [...map.entries()].filter(([, x]) => x.onHand !== 0).map(([key, x]) => ({ key, ...x }));
  };
  const fresh = (loc: string): Row[] => onHandAt(loc).map(x => ({ ...x, counted: '' as const }));
  const [rows, setRows] = useState<Row[]>(() => fresh(location));
  const pick = (loc: string) => { setLocation(loc); localStorage.setItem('inventory.count.loc', loc); setRows(fresh(loc)) };
  const set = (key: string, patch: Partial<Row>) => setRows(r => r.map(x => x.key === key ? { ...x, ...patch } : x));
  const counted = rows.filter(r => r.counted !== '' && r.part.trim());
  const changes = counted.filter(r => Number(r.counted) !== r.onHand);
  const apply = () => {
    if (!counted.length) return;
    setDeltas(d => { const n = { ...d }; changes.forEach(r => { const k = k3(r.part.trim().toUpperCase(), location, r.job.trim().toUpperCase() || 'General'); n[k] = (n[k] || 0) + Number(r.counted) - r.onHand }); return n });
    setHistory([{ id: `c${Date.now()}`, at: new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), location, by: 'Anthony', lines: counted.map(r => ({ part: r.part.toUpperCase(), job: r.job.toUpperCase() || 'General', before: r.onHand, counted: Number(r.counted) })) }, ...history]);
    window.dispatchEvent(new CustomEvent('portal-notify', { detail: `${location}: ${counted.length} lines counted, ${changes.length} adjusted` }));
    setTimeout(() => setRows(fresh(location)), 0);
  };
  return <div className="page"><PageHead eyebrow="Inventory" title="Physical Inventory" subtitle="Count a rack bay and apply it. Differences become stock adjustments, by job lot." actions={<Button icon="check" disabled={!counted.length} onClick={apply}>Apply {counted.length ? `${counted.length} counts` : 'counts'}</Button>} />
    <div className="mo-filters"><label className="prod-field"><span>Rack bay</span><select value={location} onChange={e => pick(e.target.value)}>{rackBays.map(b => <option key={b}>{b}</option>)}</select></label>
      <Button secondary onClick={() => setRows(r => r.map(x => ({ ...x, counted: x.onHand })))}>Set all to on hand</Button>
      <span className="spacer" /><span className="record-count">{rows.length} lines, {changes.length} different</span></div>
    <section className="table-panel"><div className="table-wrap"><table className="cnt-table"><thead><tr><th>Part</th><th>Job (lot)</th><th>On hand</th><th>Counted</th><th>Difference</th><th /></tr></thead><tbody>
      {rows.map(r => { const diff = r.counted === '' ? null : Number(r.counted) - r.onHand; return <tr key={r.key}>
        <td>{r.isNew ? <input value={r.part} placeholder="WW-2660" onChange={e => set(r.key, { part: e.target.value.toUpperCase() })} /> : <strong>{r.part}</strong>}</td>
        <td>{r.isNew ? <input value={r.job} placeholder="L01583" onChange={e => set(r.key, { job: e.target.value.toUpperCase() })} /> : r.job}</td>
        <td>{r.onHand}</td>
        <td><input className="po-num" type="number" min={0} value={r.counted} placeholder="—" onChange={e => set(r.key, { counted: e.target.value === '' ? '' : Math.max(0, Number(e.target.value)) })} /></td>
        <td className={diff ? (diff > 0 ? 'cnt-diff-pos' : 'cnt-diff-neg') : ''}>{diff === null ? '' : diff > 0 ? `+${diff}` : diff}</td>
        <td className="po-line-actions">{r.isNew && <button title="Remove line" onClick={() => setRows(x => x.filter(y => y.key !== r.key))}><Icon name="close" size={13} /></button>}</td></tr> })}
      {rows.length === 0 && <tr><td colSpan={6} className="po-empty">Nothing on hand here. Add what you find.</td></tr>}
    </tbody></table></div>
      <div className="po-add"><button onClick={() => setRows(r => [...r, { key: `new${Date.now()}`, part: '', job: '', onHand: 0, counted: '', isNew: true }])}><Icon name="plus" size={14} /> Add a part found here</button></div></section>
    <section className="table-panel"><div className="table-title"><h2>Count history</h2><span>Newest first</span></div><div className="table-wrap"><table><thead><tr><th>When</th><th>Rack bay</th><th>By</th><th>Lines</th><th>Adjusted</th></tr></thead><tbody>
      {history.map(h => <tr key={h.id}><td>{h.at}</td><td>{h.location}</td><td>{h.by}</td><td>{h.lines.length}</td><td>{h.lines.filter(l => l.counted !== l.before).map(l => `${l.part} ${l.job} ${l.counted - l.before > 0 ? '+' : ''}${l.counted - l.before}`).join(', ') || 'No differences'}</td></tr>)}
      {history.length === 0 && <tr><td colSpan={5} className="po-empty">No counts yet.</td></tr>}
    </tbody></table></div></section></div>;
}
