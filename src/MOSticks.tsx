// CNC Sticks on an MO. These are the same records as Inventory > All Sticks.
// Like 1CG's Odoo (checked 12/4/2026): "Confirm & Print Pick List" marks the pulled sticks Consumed right away;
// "Return Drops from CNC" makes each drop its own stick; "Return Unused Sticks" puts unused ones back as they were.
// Only QC-passed sticks can be pulled.
import { useState } from 'react';
import { Button } from './App';
import type { Rec } from './inv-odoo-data';
import type { MO } from './production-data';
import { ask, todayISO } from './Shared';
import './Labor.css';

const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const tell = (m: string) => window.dispatchEvent(new CustomEvent('portal-notify', { detail: m }));
const SAME = 'Same rack as before';
const onHand = (r: Rec) => r.state === 'Full' || r.state === 'Drop / Remnant';
/** Pulled for this MO and not yet returned or cut into a drop. */
// (Sticks pulled before 12/4 stayed Full while out; they still count as open so they can be returned.)
const open = (r: Rec) => (r.state === 'Consumed' && !r.drop_made) || onHand(r);

export function MOSticks({ mo, job, components, rows, setRows, locked, onNote }: { mo: MO; job: string; components: { code: string; color: string; qty: number }[]; rows: Rec[]; setRows: (fn: (rows: Rec[]) => Rec[]) => void; locked: boolean; onNote: (text: string) => void }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const pulled = rows.filter(r => r.mo === mo.ref), out = pulled.filter(open), drops = rows.filter(r => r.source_mo === mo.ref), chosen = out.filter(r => picked.has(r.id));
  const racks = [...new Set(rows.map(r => String(r.rack)).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const free = (r: Rec) => onHand(r) && !r.mo && r.qc === 'Passed';
  const needs = [...new Map(components.filter(c => c.code).map(c => [`${norm(c.code)}|${norm(c.color)}`, c])).values()].map(c => {
    const same = (r: Rec) => norm(r.product) === norm(c.code), qty = components.filter(x => norm(x.code) === norm(c.code) && norm(x.color) === norm(c.color)).reduce((a, x) => a + x.qty, 0);
    const mine = rows.filter(r => same(r) && r.state === 'Full' && !r.mo && String(r.job).startsWith(job)), onJob = mine.filter(free), right = onJob.filter(r => norm(r.color) === norm(c.color));
    return { ...c, qty, right, other: onJob.length - right.length, pending: mine.filter(r => r.qc !== 'Passed' && norm(r.color) === norm(c.color)).length, have: pulled.filter(r => same(r) && norm(r.color) === norm(c.color)).length };
  });
  const change = (ids: string[], patch: (r: Rec) => Partial<Rec>, added: Rec[] = []) => { const set = new Set(ids); setRows(all => [...added, ...all.map(r => set.has(r.id) ? { ...r, ...patch(r) } as Rec : r)]); setPicked(new Set()) };
  const done = (text: string) => { onNote(text); tell(text) };
  // Consumed now, but remember how it was so "Return unused" can undo it.
  const consume = (r: Rec): Partial<Rec> => ({ mo: mo.ref, state: 'Consumed', was_state: r.state, was_remaining: r.remaining, remaining: 0 });

  const pull = async (n: typeof needs[number]) => {
    const max = n.right.length, left = Math.max(1, n.qty - n.have), answer = await ask({ title: `Pull ${n.code} for the pick list`, text: `${max} QC-passed full sticks in ${n.color} are on this job, first from ${String(n.right[0]?.rack)}. Pulled sticks are marked consumed, like Odoo's pick list.`, label: 'How many sticks', type: 'number', value: String(Math.min(left, max)), ok: 'Pull and consume', check: v => Number.isInteger(Number(v)) && Number(v) > 0 && Number(v) <= max ? undefined : `Enter 1 to ${max}.` });
    if (answer === null) return;
    const take = n.right.slice(0, Number(answer)); change(take.map(r => r.id), consume); done(`Pick list: ${take.length} ${n.code} consumed`);
  };
  /** Odoo's whole pick list in one go: every profile still short, oldest stick first. */
  const pullAll = () => {
    let total = 0; const ids: string[] = [], short: string[] = [];
    needs.forEach(n => { const take = n.right.slice(0, Math.max(0, n.qty - n.have)); total += take.length; ids.push(...take.map(r => r.id)); if (n.have + take.length < n.qty) short.push(`${n.qty - n.have - take.length} ${n.code}`) });
    if (!ids.length) return; change(ids, consume); done(`Pick list: ${total} sticks pulled and consumed${short.length ? `. Short: ${short.join(', ')}` : '. Every component is pulled'}`);
  };
  const scan = async () => {
    const find = (v: string) => rows.find(r => norm(r.name) === norm(v) || norm(r.name) === `stk${norm(v)}` || (!!r.barcode && norm(r.barcode) === norm(v)));
    const answer = await ask({ title: 'Add one stick', text: 'Type or scan the stick ID or barcode. It is marked consumed on this MO.', label: 'Stick', ok: 'Add', check: v => { const r = find(v); return !r ? 'No stick has that ID.' : r.mo ? `Already on ${r.mo}.` : !onHand(r) ? `That stick is ${String(r.state).toLowerCase()}.` : r.qc === 'Failed' ? 'That stick failed QC.' : r.qc !== 'Passed' ? 'That stick has not passed QC yet. Pass it in All Sticks first.' : r.job && !String(r.job).startsWith(job) ? `That stick belongs to ${r.job}. Assign it to this job first.` : undefined } });
    const r = answer === null ? undefined : find(answer); if (!r) return;
    change([r.id], consume); done(`Pulled ${r.name}, ${r.product}`);
  };
  const askRack = (title: string, text: string) => ask({ title, text, label: 'Rack', value: SAME, options: [SAME, ...racks], ok: 'Return' });
  const giveBack = async () => {
    const list = chosen, rack = await askRack(`Return ${list.length} unused stick${list.length > 1 ? 's' : ''}`, 'They go back to stock as they were, still on the same job.'); if (rack === null) return;
    change(list.map(r => r.id), r => ({ mo: '', state: String(r.was_state || 'Full'), remaining: Number(r.was_remaining) || Number(r.original), was_state: '', was_remaining: '', rack: rack === SAME ? r.rack : rack })); done(`Returned ${list.length} unused: ${list.slice(0, 4).map(r => r.name).join(', ')}${list.length > 4 ? ' and more' : ''}`);
  };
  const returnDrop = async (r: Rec) => {
    const length = Number(r.was_remaining) || Number(r.original), feet = await ask({ title: `Return the drop from ${r.name}`, text: 'The drop gets its own stick ID.', label: 'Feet left on the drop', type: 'number', ok: 'Next', check: v => Number(v) > 0 && Number(v) < length ? undefined : `Enter more than 0 and less than ${length} ft.` }); if (feet === null) return;
    const rack = await askRack(`Where does the ${feet} ft drop go?`, Number(feet) < 2 ? 'Under 2 ft, so it also shows in Small Drops / Scrap Review.' : ''); if (rack === null) return;
    const name = `STK-${Math.max(0, ...rows.map(x => Number(String(x.name).replace(/\D/g, '')) || 0)) + 1}`;
    const drop = { ...r, id: `sticks-${Date.now()}`, name, barcode: '', is_drop: true, state: 'Drop / Remnant', remaining: Number(feet), below: Number(feet) < 2, rack: rack === SAME ? r.rack : rack, mo: '', was_state: '', was_remaining: '', parent: r.name, source_mo: mo.ref, returned: todayISO() } as Rec;
    change([r.id], () => ({ drop_made: name }), [drop]); done(`Returned a ${feet} ft drop from ${r.name} as ${name}`);
  };

  return <div className="ms">
    {!locked && <><div className="ms-head"><h3>Pick list</h3><span><Button disabled={mo.state === 'draft' || !needs.some(n => n.have < n.qty && n.right.length)} onClick={pullAll}>Pull all still needed</Button> <Button secondary disabled={mo.state === 'draft'} onClick={() => void scan()}>Add one stick by ID</Button></span></div>
      {mo.state === 'draft' ? <p>Confirm the MO before pulling sticks.</p> : !needs.length ? <p>No components yet. Import the takeoff first.</p> : <div className="table-wrap"><table><thead><tr>{['Profile', 'Color / Finish', 'Needed', 'Pulled', 'Passed on this job', ''].map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>
        {needs.map(n => <tr key={n.code + n.color}><td><strong>{n.code}</strong></td><td>{n.color}</td><td>{n.qty}</td><td>{n.have}</td><td>{n.right.length}{n.other > 0 && <small> and {n.other} in another color</small>}{n.pending > 0 && <small> · {n.pending} waiting on QC</small>}</td><td><button className="row-action" disabled={!n.right.length} onClick={() => void pull(n)}>Pull</button></td></tr>)}
      </tbody></table></div>}</>}
    <div className="ms-head"><h3>Sticks on this MO ({pulled.length})</h3><span><Button secondary disabled={!chosen.length} onClick={() => void giveBack()}>Return unused</Button></span></div>
    {!pulled.length ? <p>No sticks pulled yet.</p> : <div className="table-wrap"><table><thead><tr><th><input type="checkbox" aria-label="Select all pulled sticks" checked={out.length > 0 && chosen.length === out.length} onChange={e => setPicked(new Set(e.target.checked ? out.map(r => r.id) : []))} /></th>{['Stick', 'Profile', 'Color / Finish', 'Feet', 'From rack', 'QC', 'State', ''].map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>
      {pulled.map(r => <tr key={r.id}><td>{open(r) && <input type="checkbox" aria-label={`Select ${r.name}`} checked={picked.has(r.id)} onChange={() => setPicked(s => { const n = new Set(s); if (!n.delete(r.id)) n.add(r.id); return n })} />}</td><td><strong>{r.name}</strong></td><td>{r.product}</td><td>{r.color}</td><td>{Number(r.was_remaining) || r.original}</td><td>{r.rack}</td><td>{r.qc}</td><td>{r.drop_made ? `Consumed, drop ${r.drop_made}` : r.state}</td><td>{open(r) && <button className="row-action" onClick={() => void returnDrop(r)}>Return drop</button>}</td></tr>)}
    </tbody></table></div>}
    {drops.length > 0 && <><div className="ms-head"><h3>Drops returned ({drops.length})</h3></div><div className="table-wrap"><table><thead><tr>{['Drop', 'From stick', 'Profile', 'Feet', 'Rack', 'Returned', 'State'].map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{drops.map(r => <tr key={r.id}><td><strong>{r.name}</strong></td><td>{r.parent}</td><td>{r.product}</td><td>{r.remaining}</td><td>{r.rack}</td><td>{r.returned}</td><td>{r.state}</td></tr>)}</tbody></table></div></>}
  </div>;
}
