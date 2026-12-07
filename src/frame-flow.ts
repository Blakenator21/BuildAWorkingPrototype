// Finished Frames follow the real work, like 1CG's Odoo frame.unit (checked 12/4/2026):
// Draft → Assembled (MO done) → QC (frames passed QC) → Stage for Delivery (on a truck load) → Loaded → Delivered.
// Each frame comes from its MO's frame list. A stage set by hand is kept when it is further along.
import type { Rec } from './inv-odoo-data';
import { FRAME_STATES } from './inv-odoo-data';
import { buildTasks, jobOf, moDetail, seedMOs, type MO, type Task } from './production-data';
import { readMOEdits } from './mo-store';
import { readLoads } from './InventoryExtras';

function read<T>(k: string, f: T): T { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? f } catch { return f } }
/** MOs as every page sees them: seed + new ones, with edits and stage changes. */
export function liveMOs(): MO[] {
  const extra = read<MO[]>('mo.extra.v1', []), states = read<Record<string, MO['state']>>('mo.state.v1', {}), edits = readMOEdits();
  return [...seedMOs, ...extra].map(m => ({ ...m, ...edits[m.id], state: states[m.id] || m.state }));
}
export function liveTasks(mos = liveMOs()): Task[] { const ch = read<Record<string, Task>>('production.tasks.v2', {}); return buildTasks(mos).map(t => ch[t.id] ?? t) }

const rank = (s: unknown) => Math.max(0, FRAME_STATES.indexOf(String(s)));
const isFrameMO = (m: MO) => m.product !== 'Aluminum Door Slab' && !m.product.includes('PP & FC') && m.state !== 'cancelled';

/** One row per frame on every frame MO, with the stage worked out from the MO, QC and truck loads. */
function fromMOs(mos: MO[]): Rec[] {
  const tasks = liveTasks(mos), loads = readLoads();
  return mos.filter(isFrameMO).flatMap(m => {
    const job = jobOf(m.jobId), mine = tasks.filter(t => t.moId === m.id), qcTask = mine.filter(t => t.qc && t.unit === 'frames').at(-1);
    const passed = qcTask?.passed ?? 0, load = loads.filter(l => l.jobId === m.jobId && l.sequence === m.sequence).sort((a, b) => b.date.localeCompare(a.date))[0];
    return moDetail(m).frames.map((f, i) => {
      // Frames pass QC in order; the first `passed` frames have passed.
      let st = m.state === 'done' ? 'Assembled' : 'Draft';
      if (i < passed) st = 'QC';
      if (load && (m.state === 'done' || i < passed)) st = load.status === 'Delivered' ? 'Delivered' : load.status === 'Loaded' || load.status === 'On the road' ? 'Loaded' : 'Stage for Delivery';
      const loaded = st === 'Loaded' || st === 'Delivered' ? f.qty : 0;
      return { id: `frm-${m.id}-${f.id}`, name: `FRM-${m.id}-${i + 1}`, frame_number: f.name, job: `${job.number} - ${job.name}`, system: m.system, qty: f.qty, location: st === 'Draft' ? 'Assembly' : st === 'QC' ? 'QC Area' : st === 'Delivered' ? 'Jobsite' : 'Post-Production', state: st, mo: m.ref, seq_line: `Seq ${m.sequence}`, load_list: load && rank(st) >= 3 ? load.ref : '', allocated: rank(st) >= 3 ? f.qty : 0, available: rank(st) >= 3 ? 0 : f.qty, loaded } as Rec;
    });
  });
}
/** Seed for the frames store: the frames the MOs have today. */
export const frameSeed = (): Rec[] => fromMOs(liveMOs());
/** What Finished Frames shows: live frames, with a stage set by hand winning when it is further along. Frames added by hand stay. */
export function deriveFrames(stored: Rec[]): Rec[] {
  const live = fromMOs(liveMOs()), byId = new Map(stored.map(r => [r.id, r]));
  const merged = live.map(f => { const s = byId.get(f.id); return s && rank(s.state) > rank(f.state) ? { ...f, ...s, state: s.state } : s ? { ...s, ...f } : f });
  return [...merged, ...stored.filter(r => !live.some(f => f.id === r.id) && !String(r.id).startsWith('frm-'))];
}
