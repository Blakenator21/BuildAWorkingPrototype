// The shop drawn as a floor plan, filled from today's clock-ins: everyone who is checked in stands in
// their department's area, and that area's machine runs while someone is there. Click a person to open
// their attendance; click an area to spotlight it.
import { useState } from 'react';
import { StationArt } from './ShopArt';
import { TODAY, fmtTime, seedEmployees, useAttendance, type Department } from './employee-data';
import './ShopMap.css';

const AREAS: { dept: Department; label: string; kind: string; area: string }[] = [
  { dept: 'Shipping & Receiving', label: 'Shipping & Receiving', kind: 'truck', area: 'sr' },
  { dept: 'Cutting & Programming', label: 'Cutting', kind: 'saw', area: 'cut' },
  { dept: 'Assembly', label: 'Assembly', kind: 'table', area: 'asm' },
  { dept: 'Specialty', label: 'Specialty', kind: 'wrap', area: 'spec' },
  { dept: 'Doors', label: 'Doors', kind: 'door', area: 'door' },
  { dept: 'ACM', label: 'ACM', kind: 'panel', area: 'acm' },
  { dept: 'CMF', label: 'CMF', kind: 'brake', area: 'cmf' },
  { dept: 'Office', label: 'Office', kind: 'wait', area: 'off' },
];

export function ShopMap({ open }: { open: (id: string) => void }) {
  const { punches } = useAttendance(), [focus, setFocus] = useState<Department | null>(null);
  const here = punches.filter(p => p.date === TODAY && !p.out).map(p => ({ p, e: seedEmployees.find(e => e.id === p.empId) })).filter((x): x is { p: typeof x.p; e: NonNullable<typeof x.e> } => !!x.e);
  const total = here.length, out = seedEmployees.filter(e => !here.some(h => h.e.id === e.id));
  return <section className="sm" aria-label="Who is in the shop right now">
    <div className="sm-head"><h2>In the shop now</h2><span><b>{total}</b> checked in · <b>{out.length}</b> not in</span>{focus && <button className="px-link" onClick={() => setFocus(null)}>Show every area</button>}</div>
    <div className="sm-plan">{AREAS.map(a => {
      const ppl = here.filter(h => h.e.dept === a.dept);
      return <div key={a.dept} className={`sm-area${ppl.length ? ' busy' : ''}${focus && focus !== a.dept ? ' dim' : ''}${focus === a.dept ? ' on' : ''}`} style={{ gridArea: a.area }}>
        <button className="sm-label" onClick={() => setFocus(focus === a.dept ? null : a.dept)} aria-pressed={focus === a.dept}><StationArt kind={a.kind} live={ppl.length > 0} /><span>{a.label}</span><b>{ppl.length}</b></button>
        <div className="sm-people">{ppl.map(({ p, e }, i) => <button key={p.id} className="sm-person" style={{ animationDelay: `${i * 40}ms` }} onClick={() => open(p.id)} title={`${e.name}, in at ${fmtTime(p.in)}${p.job ? `, ${p.job}` : ''}`} aria-label={`${e.name}, in at ${fmtTime(p.in)}`}>{e.initials}</button>)}</div>
      </div>;
    })}</div>
  </section>;
}
