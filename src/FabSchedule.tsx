// The job's fab schedule as one list, like Odoo's Fabrication Schedule tab, and the reader for 1CG's
// "Fabrication_Sequence Schedule" Excel. The Sequences page uses the same reader.
import { useState } from 'react';
import { Button } from './App';
import { exportPlain } from './DataIO';
import { seedMOs } from './production-data';
import { useExtraMOs } from './mo-store';
import { releaseStatuses, type Elevation, type ReleaseStatus, type Sequence } from './project-data';
import { FilesButton, type ProjectRecord } from './ProjectsRecord';
import { sure } from './Shared';
import { csvTemplate, field, headerKey, ImportDialog, type ImportPlan, type SheetRow } from './SpreadsheetImport';
import './Labor.css';

const HEADS = ['Floor #', 'Sequence', 'Elevation', 'QTY', 'fab sheet provided', 'Fabricated', 'Required Delivery date', 'Actual delivery date', 'Comments', 'System', 'Released'];
const out = ['Released', 'In production', 'Shipped', 'Installed'], gone = ['Shipped', 'Installed'];
export const releasedOf = (s: Sequence, e: Elevation) => e.released ?? (out.includes(s.status) ? e.qty : 0);
export const madeOf = (s: Sequence, e: Elevation) => e.fabricated ?? gone.includes(s.status);
export const dueOf = (s: Sequence, e: Elevation) => e.required ?? s.requiredDelivery ?? s.shipDate;
export const sentOf = (s: Sequence, e: Elevation) => e.actual ?? s.actualDelivery ?? '';
/** Odoo works this out from the quantities; nobody types it. */
const statusOf = (s: Sequence, e: Elevation) => { const r = releasedOf(s, e); return gone.includes(s.status) || sentOf(s, e) ? 'Shipped' : madeOf(s, e) ? 'Fabricated' : r <= 0 ? 'Planned' : r < e.qty ? 'Partially released' : 'In production' };

export const isoDate = (v: string) => {
  if (/^\d+(\.\d+)?$/.test(v)) return new Date(Date.UTC(1899, 11, 30) + Math.round(Number(v) * 86400000)).toISOString().slice(0, 10);
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(v); if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : '';
};

export function planSchedule(projectId: string, current: Sequence[], sheet: SheetRow[]): ImportPlan<Sequence> {
  const next = current.map(s => ({ ...s, mos: [...s.mos], elevations: s.elevations.map(e => ({ ...e })) }));
  const used = new Set<string>(), skipped: string[] = [], preview: string[][] = []; let added = 0, updated = 0, serial = 0, lastSequence = '';
  sheet.forEach((row, i) => {
    const line = `Line ${i + 1} under the headings`, elevation = field(row, 'Elevation', 'Elevation Name', 'Frame'), qtyText = field(row, 'Qty', 'Quantity', 'Frame Qty'), qty = Number(qtyText);
    const sequence = field(row, 'Sequence', 'Sequence #', 'Sequence Name'); if (sequence) lastSequence = sequence;
    if (!elevation && !qtyText) return; // the blank lines at the bottom of the template
    const name = sequence || lastSequence;
    if (!name || !elevation || !qtyText || !Number.isFinite(qty) || qty < 0) { skipped.push(`${line}: needs a sequence, an elevation and a quantity.`); return }
    const dueText = field(row, 'Required Delivery date', 'Required Delivery', 'Ship Date', 'Planned Delivery to Field'), sentText = field(row, 'Actual delivery date', 'Actual Delivery', 'Actual Delivery to Field'), startText = field(row, 'Fab Start', 'Fabrication Start');
    const notes: string[] = [], date = (text: string, what: string) => { const d = text && isoDate(text); if (text && !d && !/^(n\/?a|tbd|-)$/i.test(text)) notes.push(`${what}: ${text}`); return d || '' };
    const due = date(dueText, 'Required delivery'), sent = date(sentText, 'Actual delivery'), fabStart = date(startText, 'Fab start');
    const floor = field(row, 'Floor', 'Floor #', 'Floor / Level', 'Level');
    let seq = next.find(s => headerKey(s.name) === headerKey(name));
    // The same elevation can be on two floors, or twice on one floor, so a saved line is matched once only.
    const same = seq?.elevations.filter(e => !used.has(e.id) && headerKey(e.name) === headerKey(elevation)) ?? [];
    const old = same.find(e => (e.floor ?? '').trim().toLowerCase() === floor.toLowerCase()) ?? (floor ? same.find(e => !e.floor) : same[0]);
    const yes = (text: string, was: boolean, what: string) => { if (!text) return was; if (/^(yes|y|true|1|x|in|received|signed|fabricated|complete|completed|done)$/i.test(text)) return true; if (!/^(no|n|false|0|missing|out|n\/?a|not started)$/i.test(text)) notes.push(`${what}: ${text}`); return false };
    const fabSheet = yes(field(row, 'fab sheet provided', 'Fab Sheet', 'Fab Sheet Received', 'Fab Sheet Signed?'), old?.fabSheet ?? false, 'Fab sheet'), fabricated = yes(field(row, 'Fabricated', 'Fabrication Complete', 'Fabrication Status'), old?.fabricated ?? false, 'Fabricated');
    const sys = field(row, 'System', 'System Type'), system: Elevation['system'] = /store|^sf$/i.test(sys) ? 'Storefront' : /curtain|^cw$/i.test(sys) ? 'Curtain wall' : old?.system ?? (/^\s*(sf|isf|esf)/i.test(elevation) ? 'Storefront' : 'Curtain wall');
    const relText = field(row, 'Released', 'Released Qty'), released = relText ? Number(relText) : fabricated ? qty : old?.released ?? 0;
    if (!Number.isFinite(released) || released < 0 || released > qty) { skipped.push(`${line}: released is more than the quantity (${elevation}).`); return }
    const statusText = field(row, 'Status', 'Release Status'), status = releaseStatuses.find(s => headerKey(s) === headerKey(statusText));
    if (!seq) { seq = { id: `${projectId}-import-${Date.now()}-${serial++}`, name, area: '', status: 'Not released' as ReleaseStatus, fabStart: '', shipDate: '', elevations: [], mos: [] }; next.push(seq) }
    const area = field(row, 'Area', 'Sequence Area'); if (area) seq.area = area; if (status) seq.status = status; if (fabStart) seq.fabStart = fabStart; if (due && !seq.shipDate) seq.shipDate = due;
    const mo = field(row, 'MO', 'Manufacturing Order', 'Manufacturing Orders'); if (mo) for (const ref of mo.split(/[;,\s]+/).filter(Boolean)) if (!seq.mos.some(m => m.ref === ref)) seq.mos.push({ id: ref.split('/').pop() || ref, ref });
    const comment = [field(row, 'Comments', 'Comment', "Comments / Door #'s", 'Elevation Comments', 'Notes / Hold-Up'), ...notes].filter(Boolean).join('; ');
    const elev: Elevation = { id: old?.id ?? `${seq.id}-e-import-${Date.now()}-${serial++}`, name: elevation, system, qty, panels: Number(field(row, 'Panels')) || old?.panels || 2, rows: Number(field(row, 'Rows', 'Grid Rows')) || old?.rows || 1, fabSheet, fabricated, released, floor: floor || old?.floor, required: due || old?.required, actual: sent || old?.actual, comment: comment || old?.comment };
    used.add(elev.id);
    if (old) { seq.elevations = seq.elevations.map(e => e.id === old.id ? elev : e); updated++ } else { seq.elevations.push(elev); added++ }
    if (preview.length < 8) preview.push([floor, name, elevation, String(qty), fabSheet ? 'Yes' : 'No', fabricated ? 'Yes' : 'No', due, sent, comment, system]);
  });
  return { rows: next, headers: HEADS.slice(0, 10), preview, added, updated, skipped, importCount: added + updated };
}
export const IMPORT_HELP = "Use the Fabrication_Sequence Schedule Excel. The title rows at the top are fine. Lines already here are updated, new lines are added, and nothing is removed.";

export function FabSchedule({ rec }: { rec: ProjectRecord }) {
  const p = rec.project, [q, setQ] = useState(''), [importing, setImporting] = useState(false), [extraMOs] = useExtraMOs();
  const write = (fn: (all: Sequence[]) => Sequence[], note: string) => rec.update(e => ({ ...e, sequences: fn(e.sequences || p.sequencesList) }), note);
  const set = (id: string, patch: Partial<Elevation>, note: string) => write(all => all.map(s => ({ ...s, elevations: s.elevations.map(e => e.id === id ? { ...e, ...patch } : e) })), note);
  const blank = (name: string): Sequence => ({ id: `${p.id}-sx${Date.now()}`, name, area: '', status: 'Not released', fabStart: '', shipDate: '', elevations: [], mos: [] });
  /** Typing another sequence number moves the line there, and makes the sequence if it's new. */
  const move = (e: Elevation, from: Sequence, name: string) => write(all => { const list = all.some(s => s.name === name) ? all : [...all, blank(name)]; return list.map(s => s.id === from.id ? { ...s, elevations: s.elevations.filter(x => x.id !== e.id) } : s.name === name ? { ...s, elevations: [...s.elevations, { ...e, released: releasedOf(from, e), fabricated: madeOf(from, e), required: dueOf(from, e), actual: sentOf(from, e) }] } : s) }, `${e.name} moved from sequence ${from.name} to ${name}`);
  const add = () => { setQ(''); write(all => { const list = all.length ? all : [blank('1')], last = list[list.length - 1]; return list.map(s => s === last ? { ...s, elevations: [...s.elevations, { id: `${s.id}-ex${Date.now()}`, name: 'New elevation', system: 'Curtain wall' as const, qty: 1, panels: 2, rows: 1, fabSheet: false, released: 0, fabricated: false }] } : s) }, 'Line added to the fab schedule') };
  const drop = async (e: Elevation) => { if (await sure(`Remove ${e.name}?`, 'Ctrl+Z brings it back.', 'Remove')) write(all => all.map(s => ({ ...s, elevations: s.elevations.filter(x => x.id !== e.id) })), `${e.name} removed from the fab schedule`) };
  const all = p.sequencesList.flatMap(s => s.elevations.map(e => ({ s, e }))), rows = all.filter(({ s, e }) => !q || `${e.floor ?? ''} ${s.name} ${e.name} ${e.comment ?? ''} ${e.system} ${statusOf(s, e)} ${s.mos.map(m => m.ref).join(' ')}`.toLowerCase().includes(q.toLowerCase()));
  const openMO = (ref: string) => { const m = [...seedMOs, ...extraMOs].find(x => x.ref === ref || x.id === ref); if (m) sessionStorage.setItem('mo.selected', m.id); window.dispatchEvent(new CustomEvent('portal-navigate', { detail: m ? 'production:detail' : 'production:orders' })) };
  const text = (label: string, value: string, save: (v: string) => void, type = 'text') => <input key={value} className="fs-in" aria-label={label} title={value} type={type} min={type === 'number' ? 0 : undefined} defaultValue={value} onKeyDown={ev => ev.key === 'Enter' && ev.currentTarget.blur()} onBlur={ev => { const v = ev.target.value.trim(); if (v !== value) save(v) }} />;
  const exportRows = () => exportPlain(`${p.number} fabrication schedule`, all.map(({ s, e }) => ({ 'Floor #': e.floor ?? '', Sequence: s.name, Elevation: e.name, QTY: e.qty, 'fab sheet provided': e.fabSheet ? 'Yes' : 'No', Fabricated: madeOf(s, e) ? 'Yes' : 'No', 'Required Delivery date': dueOf(s, e), 'Actual delivery date': sentOf(s, e), Comments: e.comment ?? '', System: e.system, Released: releasedOf(s, e), Remaining: e.qty - releasedOf(s, e), 'Line status': statusOf(s, e), MO: s.mos.map(m => m.ref).join(' ') })));
  return <div>
    <div className="pr-tab-head"><p className="pr-muted"><strong>{all.length} lines, {all.reduce((a, x) => a + x.e.qty, 0)} frames, {all.reduce((a, x) => a + releasedOf(x.s, x.e), 0)} released.</strong> Click a cell to change it.</p><div><input className="fs-find" aria-label="Find a line" placeholder="Find" value={q} onChange={e => setQ(e.target.value)} /><Button secondary onClick={() => csvTemplate('Fabrication_Sequence Schedule.csv', HEADS)}>Template</Button><Button secondary onClick={exportRows}>Export</Button><Button onClick={() => setImporting(true)}>Import from Excel</Button></div></div>
    <div className="pr-table fs-wrap"><table className="fs"><thead><tr><th>Floor / level</th><th>Sequence</th><th>Elevation</th><th>Qty</th><th>Fab sheet</th><th>Status</th><th>MO</th><th>Released</th><th>Remaining</th><th>Fabricated</th><th>Required delivery</th><th>Actual delivery</th><th>System</th><th>Comments</th><th>Files</th><th /></tr></thead><tbody>
      {rows.map(({ s, e }) => { const r = releasedOf(s, e); return <tr key={e.id}>
        <td>{text(`Floor, ${e.name}`, e.floor ?? '', v => set(e.id, { floor: v }, `${e.name}: floor ${v}`))}</td><td>{text(`Sequence, ${e.name}`, s.name, v => v && move(e, s, v))}</td><td className="fs-name">{text('Elevation', e.name, v => v && set(e.id, { name: v }, `${e.name} renamed ${v}`))}</td>
        <td>{text(`Quantity, ${e.name}`, String(e.qty), v => set(e.id, { qty: Math.max(0, Math.round(Number(v) || 0)) }, `${e.name}: qty ${v}`), 'number')}</td>
        <td><input type="checkbox" aria-label={`Fab sheet, ${e.name}`} checked={e.fabSheet} onChange={() => set(e.id, { fabSheet: !e.fabSheet }, `${e.name}: fab sheet ${e.fabSheet ? 'removed' : 'provided'}`)} /></td>
        <td className="fs-state">{statusOf(s, e)}</td><td>{s.mos.map(m => <button key={m.ref} className="pr-link" onClick={() => openMO(m.ref)}>{m.ref.replace('WH/MO/', '')} </button>)}</td>
        <td>{text(`Released, ${e.name}`, String(r), v => set(e.id, { released: Math.max(0, Math.round(Number(v) || 0)) }, `${e.name}: released ${v}`), 'number')}</td><td className={e.qty < r ? 'pr-neg' : ''}>{e.qty - r}</td>
        <td><input type="checkbox" aria-label={`Fabricated, ${e.name}`} checked={madeOf(s, e)} onChange={() => set(e.id, { fabricated: !madeOf(s, e) }, `${e.name}: ${madeOf(s, e) ? 'not fabricated' : 'fabricated'}`)} /></td>
        <td>{text(`Required delivery, ${e.name}`, dueOf(s, e), v => set(e.id, { required: v }, `${e.name}: required ${v}`), 'date')}</td><td>{text(`Actual delivery, ${e.name}`, sentOf(s, e), v => set(e.id, { actual: v }, `${e.name}: delivered ${v}`), 'date')}</td>
        <td><select className="fs-in" aria-label={`System, ${e.name}`} value={e.system} onChange={ev => set(e.id, { system: ev.target.value as Elevation['system'] }, `${e.name}: ${ev.target.value}`)}><option>Curtain wall</option><option>Storefront</option></select></td>
        <td className="fs-note">{text(`Comments, ${e.name}`, e.comment ?? '', v => set(e.id, { comment: v }, `${e.name}: comment changed`))}</td><td><FilesButton storeKey={`files.elev:${e.id}`} title={`${p.number} ${p.name}, elevation ${e.name}`} /></td><td><button className="pr-link" aria-label={`Remove ${e.name}`} onClick={() => void drop(e)}>×</button></td></tr> })}
    </tbody></table>{!rows.length && <div className="pr-empty">{all.length ? 'No line matches.' : 'No lines yet. Import the Excel or add a line.'}</div>}</div>
    <p className="pr-mb"><button className="pr-link" onClick={add}>+ Add a line</button></p>
    {p.sequencesList.length > 0 && <details className="fs-files"><summary>Files by sequence</summary>{p.sequencesList.map(s => <span key={s.id}>Sequence {s.name}: <FilesButton storeKey={`files.seq:${s.id}`} title={`${p.number} ${p.name}, sequence ${s.name}`} /></span>)}</details>}
    {importing && <ImportDialog<Sequence> title="Import the fab schedule" instructions={IMPORT_HELP} buildPlan={sheet => planSchedule(p.id, p.sequencesList, sheet)} onClose={() => setImporting(false)} onImport={list => { write(() => list, 'Fab schedule imported from Excel'); setImporting(false) }} />}
  </div>;
}
