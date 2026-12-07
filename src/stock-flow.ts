// How material moves between the stick records (Inventory > Job Tracking > All Sticks), like 1CG's Odoo (checked 12/4/2026):
// - Validating a receipt auto-creates one stick per piece in HQ/Pit Zone (Odoo: "Auto-Create Stick Records"), QC Passed.
//   Pieces held on the Receiving check go to HQ/QC Area as QC Pending instead.
// - After validating, "Assign to Racks" moves the receipt's sticks out of the Pit Zone into a rack bay.
// - Internal transfers move the sticks too, not only the quantities.
// - On an MO, confirming the pick list marks the sticks Consumed right away (see MOSticks.tsx).
import * as D from './inv-odoo-data';
import type { Rec } from './inv-odoo-data';
import { editModel } from './inventory-model-store';
import { jobs } from './production-data';
import type { Transfer, TransferLine } from './inventory-data';

export const PIT = 'HQ/Pit Zone', QC_AREA = 'HQ/QC Area';
// Only extrusion bought by the stick becomes stick records. Supplies (boxes, rolls, tubes) stay quantities only.
const isStickUnit = (u: string) => /stick/i.test(u || 'sticks');
const nextNum = (rows: Rec[]) => Math.max(37321, ...rows.map(r => Number(String(r.name).replace(/\D/g, '')) || 0)) + 1;

/** "L01583" → "L01583 - MUSC Clemson Medical Office" (the way sticks store the job), and its Procore number. */
export function stickJob(num: string): { job: string; procore: string } {
  const n = String(num || '').trim(); if (!n) return { job: '', procore: '' };
  const seen = D.sticks.find(s => String(s.job).startsWith(n));
  if (seen) return { job: String(seen.job), procore: String(seen.procore ?? '') };
  const j = jobs.find(x => x.number === n); return { job: j ? `${j.number} - ${j.name}` : n, procore: '' };
}

export type LineInfo = { color?: string; length?: number; system?: string };
/** Make the sticks a validated receipt brought in. `info` gives color / length / system per receipt line. */
export function sticksFromReceipt(t: Transfer, lines: TransferLine[], info: (l: TransferLine) => LineInfo = () => ({})) {
  let made = 0;
  editModel('sticks', D.sticks, rows => {
    let n = nextNum(rows); const { job, procore } = stickJob(t.job), add: Rec[] = [];
    lines.filter(l => isStickUnit(l.unit) && l.qty > 0 && !isDoorProduct(l.product, l.description)).forEach(l => {
      const i = info(l), len = Number(i.length) || 24, held = Math.min(l.qty, l.held || 0);
      const color = i.color || String(jobs.find(x => x.number === t.job)?.color ?? '');
      const system = /store/i.test(String(i.system)) ? 'Storefront' : 'Curtainwall';
      for (let k = 0; k < l.qty; k++) {
        const hold = k < held, rack = hold ? QC_AREA : (l.dest || t.dest || PIT);
        add.push({ id: `stk-${t.id}-${l.id}-${k}`, name: `STK-${n++}`, barcode: '', is_drop: false, product: l.product, color, system, job, procore, rack, original: len, remaining: len, qc: hold ? 'Pending' : 'Passed', state: 'Full', below: false, receipt: t.ref, po: t.origin } as Rec);
      }
    });
    made = add.length; return [...add, ...rows];
  });
  return made;
}

/** Odoo: a receipt of "Aluminum Door Slab" / "Aluminum Door Frame" makes one door.unit per piece, stage Inventory.
 *  They then get added to the door MO (Add Job Doors), numbered and advanced. */
export const isDoorProduct = (product: string, description = '') => /door\s*(slab|frame)/i.test(`${product} ${description}`);
export function doorsFromReceipt(t: Transfer, lines: TransferLine[]) {
  let made = 0;
  editModel('doors', D.doors, rows => {
    let n = Math.max(1200, ...rows.map(r => Number(String(r.name).replace(/\D/g, '')) || 0)) + 1; const add: Rec[] = [];
    lines.filter(l => l.qty > 0 && isDoorProduct(l.product, l.description)).forEach(l => {
      const type = /frame/i.test(`${l.product} ${l.description}`) ? 'Door Frame' : 'Door Slab', held = Math.min(l.qty, l.held || 0);
      for (let k = 0; k < l.qty; k++) add.push({ id: `dor-${t.id}-${l.id}-${k}`, name: `DOR-${String(n++).padStart(5, '0')}`, door_number: '', door_type: type, job: t.job, state: 'Inventory', qc_hold: k < held, qc_reason: k < held ? `Held at receiving (${t.ref})` : '', mo: '', load_list: '', log: 0, receipt: t.ref } as Rec);
    });
    made = add.length; return [...add, ...rows];
  });
  return made;
}

/** Odoo load list "Add Ready Doors": staged doors of the job that aren't on a truck and aren't on QC hold. */
export const readyDoors = (rows: Rec[], jobNum: string) => rows.filter(r => r.job === jobNum && r.state === 'Stage for Delivery' && !r.load_list && !r.qc_hold);
export function addDoorsToLoad(jobNum: string, ref: string) {
  let n = 0; editModel('doors', D.doors, rows => { const ids = new Set(readyDoors(rows, jobNum).map(r => r.id)); n = ids.size; return rows.map(r => ids.has(r.id) ? { ...r, load_list: ref } : r) }); return n;
}
/** Doors on a truck follow it: Loaded when it's loaded or on the road, Delivered when delivered, back to Staged if it's set back. */
export function moveLoadDoors(ref: string, status: string) {
  const to = status === 'Delivered' ? 'Delivered' : status === 'Loaded' || status === 'On the road' ? 'Loaded' : 'Stage for Delivery';
  let n = 0; editModel('doors', D.doors, rows => rows.map(r => { if (r.load_list !== ref || r.state === to) return r; n++; return { ...r, state: to } })); return n;
}

/** Sticks from this receipt still sitting in the Pit Zone, per product. */
export function inPit(rows: Rec[], ref: string) {
  const m = new Map<string, Rec[]>(); rows.filter(r => r.receipt === ref && r.rack === PIT && r.state === 'Full').forEach(r => m.set(String(r.product), [...(m.get(String(r.product)) ?? []), r])); return m;
}
/** Odoo "Assign to Racks": move this receipt's sticks of a product from the Pit Zone to a rack. */
export function assignToRack(ref: string, product: string, rack: string, count: number) {
  let moved = 0;
  editModel('sticks', D.sticks, rows => { const take = new Set(rows.filter(r => r.receipt === ref && r.product === product && r.rack === PIT && r.state === 'Full').slice(0, count).map(r => r.id)); moved = take.size; return rows.map(r => take.has(r.id) ? { ...r, rack } : r) });
  return moved;
}
/** An internal transfer moves real sticks: full ones of that product and job at the source, not on an MO. */
export function moveSticks(product: string, jobNum: string, from: string, to: string, count: number) {
  let moved = 0; const { job } = stickJob(jobNum);
  editModel('sticks', D.sticks, rows => { const take = new Set(rows.filter(r => r.product === product && r.rack === from && r.state === 'Full' && !r.mo && (!job || r.job === job)).slice(0, count).map(r => r.id)); moved = take.size; return rows.map(r => take.has(r.id) ? { ...r, rack: to } : r) });
  return moved;
}
