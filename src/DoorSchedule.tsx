// The job's door tracker, like Odoo's Door Fabrication tab. The Excel is matched by its headings, never by position,
// and the shop stage comes from the door units with the same door number.
import { useState } from 'react';
import { Button } from './App';
import { exportPlain } from './DataIO';
import { isoDate } from './FabSchedule';
import { doors as seedDoors, type Rec } from './inv-odoo-data';
import { useModel } from './inventory-model-store';
import type { ProjectRecord } from './ProjectsRecord';
import { sure } from './Shared';
import { csvTemplate, field, headerKey, ImportDialog, type ImportPlan, type SheetRow } from './SpreadsheetImport';
import './Labor.css';

export interface DoorLine { id: string; level: string; number: string; sequence: string; elevation: string; type: string; frame: boolean; door: boolean; required: string; actual: string; comments: string }
const HEADS = ['Level', 'Door #', 'Sequence', 'Elevation', 'Single or Double', 'DF Fabricated', 'Door Fabricated', 'Required Delivery Date', 'Actual Delivery Date', 'Comments'];
const NAMES = {
  level: ['Level', 'Floor', 'Floor #', 'Floor / Level'], number: ['Door #', 'Door Number', 'Door No', 'Door No.', 'Door', 'Door Mark', 'Mark'], sequence: ['Sequence', 'Sequence #', 'Seq', 'Seq #'],
  elevation: ['Elevation', 'Elevation Name', 'Frame Elevation'], type: ['Single or Double', 'Single/Double', 'Door Type', 'Type'], frame: ['DF Fabricated', 'Door Frame Fabricated', 'Frame Fabricated', 'DF Fab'],
  door: ['Door Fabricated', 'Doors Fabricated', 'Door Fab', 'Fabricated'], required: ['Required Delivery Date', 'Required Delivery', 'Required Date'], actual: ['Actual Delivery Date', 'Actual Delivery', 'Delivered'], comments: ['Comments', 'Comment', 'Notes'],
};
const WANT = Object.values(NAMES).flat();

export function planDoors(current: DoorLine[], sheet: SheetRow[]): ImportPlan<DoorLine> {
  const next = current.map(d => ({ ...d })), used = new Set<string>(), skipped: string[] = [], preview: string[][] = []; let added = 0, updated = 0;
  sheet.forEach((row, i) => {
    const get = (k: keyof typeof NAMES) => field(row, ...NAMES[k]), number = get('number'), level = get('level'), notes: string[] = [];
    if (!number) { if (Object.values(row).filter(v => v.trim()).length > 1) skipped.push(`Line ${i + 1} under the headings: no door number.`); return }
    const same = next.filter(d => !used.has(d.id) && headerKey(d.number) === headerKey(number)), old = same.find(d => headerKey(d.level) === headerKey(level)) ?? (level ? same.find(d => !d.level) : same[0]);
    const date = (text: string, what: string) => { const d = text ? isoDate(text) : ''; if (d >= '2000') return d; if (text && !/^(n\/?a|tbd|-)$/i.test(text)) notes.push(`${what}: ${text}`); return '' };
    const yes = (text: string, was: boolean, what: string) => { if (!text) return was; if (/^(yes|y|true|1|x|done|complete|completed|fabricated)$/i.test(text)) return true; if (!/^(no|n|false|0|n\/?a|not started)$/i.test(text)) notes.push(`${what}: ${text}`); return false };
    const line: DoorLine = { id: old?.id ?? `door-${Date.now()}-${i}`, number, level: level || old?.level || '', sequence: get('sequence') || old?.sequence || '', elevation: get('elevation') || old?.elevation || '', type: get('type') || old?.type || '', frame: yes(get('frame'), old?.frame ?? false, 'Door frame'), door: yes(get('door'), old?.door ?? false, 'Door'), required: date(get('required'), 'Required delivery') || old?.required || '', actual: date(get('actual'), 'Actual delivery') || old?.actual || '', comments: '' };
    line.comments = [get('comments'), ...notes].filter(Boolean).join('; ') || old?.comments || '';
    used.add(line.id);
    if (old) { next[next.indexOf(old)] = line; updated++ } else { next.push(line); added++ }
    if (preview.length < 8) preview.push([line.level, number, line.sequence, line.elevation, line.type, line.frame ? 'Yes' : 'No', line.door ? 'Yes' : 'No', line.required, line.actual, line.comments]);
  });
  return { rows: next, headers: HEADS, preview, added, updated, skipped };
}

export function DoorSchedule({ rec }: { rec: ProjectRecord }) {
  const p = rec.project, list = rec.edits.doors ?? [], [q, setQ] = useState(''), [importing, setImporting] = useState(false), [units] = useModel('doors', seedDoors);
  const mine = units.filter(u => String(u.job).startsWith(p.number) && u.door_number);
  // "C149-1", "C149-1 Active" and "C149-1 Inactive" are all door C149-1.
  const unitsOf = (d: DoorLine): Rec[] => { const n = d.number.trim().toLowerCase(); return n ? mine.filter(u => { const x = String(u.door_number).trim().toLowerCase(); return x === n || x.startsWith(`${n} `) }) : [] };
  const stageOf = (d: DoorLine) => { const c = new Map<string, number>(); unitsOf(d).forEach(u => { const s = u.qc_hold ? 'QC hold' : String(u.state); c.set(s, (c.get(s) ?? 0) + 1) }); return [...c].map(([s, n]) => n > 1 ? `${s} (${n})` : s).join(', ') };
  const write = (fn: (all: DoorLine[]) => DoorLine[], note: string) => rec.update(e => ({ ...e, doors: fn(e.doors ?? []) }), note);
  const set = (d: DoorLine, patch: Partial<DoorLine>) => write(all => all.map(x => x.id === d.id ? { ...x, ...patch } : x), `Door ${d.number || 'without a number'}: ${Object.entries(patch).map(([k, v]) => `${k === 'frame' ? 'door frame fabricated' : k === 'door' ? 'door fabricated' : k} ${v === true ? 'yes' : v === false ? 'no' : v || 'cleared'}`).join(', ')}`);
  const add = () => { setQ(''); write(all => [...all, { id: `door-${Date.now()}`, level: '', number: '', sequence: '', elevation: '', type: '', frame: false, door: false, required: '', actual: '', comments: '' }], 'Door added to the door tracker') };
  const drop = async (d: DoorLine) => { if (await sure(`Remove door ${d.number}?`, 'Ctrl+Z brings it back.')) write(all => all.filter(x => x.id !== d.id), `Door ${d.number} removed from the door tracker`) };
  const rows = list.filter(d => !q || `${Object.values(d).join(' ')} ${stageOf(d)}`.toLowerCase().includes(q.toLowerCase()));
  const text = (d: DoorLine, k: 'level' | 'number' | 'sequence' | 'elevation' | 'type' | 'required' | 'actual' | 'comments', label: string, type = 'text') => <input key={d[k]} className="fs-in" aria-label={`${label}, door ${d.number}`} title={d[k]} type={type} defaultValue={d[k]} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} onBlur={e => { const v = e.target.value.trim(); if (v !== d[k]) set(d, { [k]: v }) }} />;
  const exportRows = () => exportPlain(`${p.number} door tracker`, list.map(d => ({ Level: d.level, 'Door #': d.number, Sequence: d.sequence, Elevation: d.elevation, 'Single or Double': d.type, 'DF Fabricated': d.frame ? 'Yes' : 'No', 'Door Fabricated': d.door ? 'Yes' : 'No', 'Required Delivery Date': d.required, 'Actual Delivery Date': d.actual, Comments: d.comments, 'Shop stage': stageOf(d) })));
  return <div>
    <div className="pr-tab-head"><p className="pr-muted"><strong>{list.length} doors, {list.filter(d => d.frame).length} frames and {list.filter(d => d.door).length} doors fabricated.</strong> Shop stage comes from Door Units.</p><div><input className="fs-find" aria-label="Find a door" placeholder="Find" value={q} onChange={e => setQ(e.target.value)} /><Button secondary onClick={() => csvTemplate('Door Tracker.csv', HEADS)}>Template</Button><Button secondary onClick={exportRows}>Export</Button><Button onClick={() => setImporting(true)}>Import door tracker</Button></div></div>
    <div className="pr-table fs-wrap"><table className="fs"><thead><tr>{['Level', 'Door number', 'Sequence', 'Elevation', 'Single or double', 'DF fabricated', 'Door fabricated', 'Shop stage', 'Required delivery', 'Actual delivery', 'Comments', ''].map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>
      {rows.map(d => <tr key={d.id}><td>{text(d, 'level', 'Level')}</td><td className="fs-name">{text(d, 'number', 'Door number')}</td><td>{text(d, 'sequence', 'Sequence')}</td><td>{text(d, 'elevation', 'Elevation')}</td><td>{text(d, 'type', 'Single or double')}</td>
        <td><input type="checkbox" aria-label={`Door frame fabricated, ${d.number}`} checked={d.frame} onChange={() => set(d, { frame: !d.frame })} /></td><td><input type="checkbox" aria-label={`Door fabricated, ${d.number}`} checked={d.door} onChange={() => set(d, { door: !d.door })} /></td>
        <td className="fs-state">{stageOf(d) || <span className="pr-muted">No units</span>}</td><td>{text(d, 'required', 'Required delivery', 'date')}</td><td>{text(d, 'actual', 'Actual delivery', 'date')}</td><td className="fs-note">{text(d, 'comments', 'Comments')}</td><td><button className="pr-link" aria-label={`Remove door ${d.number}`} onClick={() => void drop(d)}>×</button></td></tr>)}
    </tbody></table>{!rows.length && <div className="pr-empty">{list.length ? 'No door matches.' : 'No doors yet. Import the door tracker or add a door.'}</div>}</div>
    <p className="pr-mb"><button className="pr-link" onClick={add}>+ Add a door</button></p>
    {importing && <ImportDialog<DoorLine> title="Import the door tracker" want={WANT} instructions="The sheet needs a Door # column. Columns are matched by their headings, in any order. Doors already here are updated and nothing is removed." buildPlan={sheet => planDoors(list, sheet)} onClose={() => setImporting(false)} onImport={all => { write(() => all, 'Door tracker imported from Excel'); setImporting(false) }} />}
  </div>;
}
