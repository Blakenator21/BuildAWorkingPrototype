// What an MO does to the rest of the portal, like 1CG's Odoo:
// - New MO: the frames come from the job's fab schedule (Projects > Fab schedule), and the MO is linked back to that sequence.
// - Confirming an MO is Odoo's "Confirm & Print Pick List": the QC-passed full sticks of the job, in the job's color, are
//   pulled and marked Consumed at once, oldest stick number first. What can't be found is reported as short.
// - Product on-hand counts (Product Variants, Stock) come from the stick records, so a pull lowers them right away.
import * as D from './inv-odoo-data';
import type { Rec } from './inv-odoo-data';
import { editModel } from './inventory-model-store';
import { jobOf, type MO, type MOLine } from './production-data';
import { seedProjects, type Sequence } from './project-data';
import { applyDiff, emptyDiff, type Diff } from './Shared';

const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
function readJSON<T>(k: string, f: T): T { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? f } catch { return f } }

/* ---------- fab schedule ---------- */

/** The job's sequences with the user's edits and imports (same data as the project's Fab schedule tab). */
export function jobSequences(jobId: string): Sequence[] {
  const base = [...seedProjects, ...readJSON<typeof seedProjects>('projects.extra.v1', [])].find(p => p.id === jobId);
  return readJSON<{ sequences?: Sequence[] }>(`projects.record.${jobId}`, {}).sequences ?? base?.sequencesList ?? [];
}
export function findSequence(jobId: string, name: string) {
  const n = norm(name); return n ? jobSequences(jobId).find(s => norm(s.name) === n) : undefined;
}
/** Put the MO on the sequence, so the fab schedule's MO column and the Sequences page show it. */
export function linkMOToSequence(jobId: string, name: string, ref: string) {
  const seq = findSequence(jobId, name); if (!seq) return false;
  const key = `projects.record.${jobId}`, edits = readJSON<Record<string, unknown> & { sequences?: Sequence[] }>(key, {});
  const list = (edits.sequences ?? jobSequences(jobId)).map(s => s.id === seq.id && !s.mos.some(m => m.ref === ref) ? { ...s, mos: [...s.mos, { id: ref.split('/').pop() || ref, ref }] } : s);
  localStorage.setItem(key, JSON.stringify({ ...edits, sequences: list })); window.dispatchEvent(new Event('projects-edits-change'));
  return true;
}

/* ---------- sticks ---------- */

export const liveSticks = (): Rec[] => applyDiff(D.sticks, readJSON<Diff>('inv1d.sticks', emptyDiff()));
const free = (r: Rec) => r.state === 'Full' && !r.is_drop && !r.mo && r.qc === 'Passed';

export type PickResult = { pulled: number; lines: { code: string; color: string; need: number; got: number }[] };
/** Pull every component still needed on the MO (Odoo's pick list). Already-pulled sticks count toward the need. */
export function pullPickList(mo: MO, components: MOLine[]): PickResult {
  const job = jobOf(mo.jobId).number, out: PickResult = { pulled: 0, lines: [] };
  editModel('sticks', D.sticks, rows => {
    const take = new Set<string>();
    const groups = new Map<string, { code: string; color: string; qty: number }>();
    components.filter(c => c.code && c.qty > 0).forEach(c => { const k = `${norm(c.code)}|${norm(c.color)}`, g = groups.get(k); if (g) g.qty += c.qty; else groups.set(k, { code: c.code, color: c.color, qty: c.qty }) });
    groups.forEach(g => {
      const same = (r: Rec) => norm(r.product) === norm(g.code) && norm(r.color) === norm(g.color);
      const have = rows.filter(r => r.mo === mo.ref && same(r)).length, need = Math.max(0, g.qty - have);
      const pick = rows.filter(r => same(r) && free(r) && !take.has(r.id) && String(r.job).startsWith(job))
        .sort((a, b) => (Number(String(a.name).replace(/\D/g, '')) || 0) - (Number(String(b.name).replace(/\D/g, '')) || 0)).slice(0, need);
      pick.forEach(r => take.add(r.id)); out.pulled += pick.length;
      out.lines.push({ code: g.code, color: g.color, need: g.qty, got: have + pick.length });
    });
    return rows.map(r => take.has(r.id) ? { ...r, mo: mo.ref, state: 'Consumed', was_state: r.state, was_remaining: r.remaining, remaining: 0 } as Rec : r);
  });
  return out;
}
export const shortText = (r: PickResult) => { const s = r.lines.filter(l => l.got < l.need); return s.length ? `Short: ${s.map(l => `${l.need - l.got} ${l.code}`).join(', ')}` : 'Every component is pulled' };

/** Sticks pulled for each component of an MO, for the Components tab's "Consumed" column. */
export function consumedBy(moRef: string, rows: Rec[], code: string, color: string) {
  return rows.filter(r => r.mo === moRef && norm(r.product) === norm(code) && norm(r.color) === norm(color)).length;
}

/* ---------- product on-hand ---------- */

/** On hand per product from the stick records: full sticks and drops in stock, not pulled for an MO. */
export function stickCounts(rows: Rec[] = liveSticks()) {
  const m = new Map<string, number>();
  rows.forEach(r => { if ((r.state === 'Full' || r.state === 'Drop / Remnant') && !r.mo) { const k = String(r.product).trim(); m.set(k, (m.get(k) ?? 0) + 1) } });
  return m;
}
/** Product Variants / Stock: extrusions get their on-hand from the sticks; forecast takes off what open MOs still need. */
export function withStickStock(rows: Rec[], needs: Map<string, number> = new Map()): Rec[] {
  const counts = stickCounts(), seen = new Set<string>();
  const out = rows.map(r => { const k = String(r.code).trim(); if (!/Extrusion/i.test(String(r.category)) && !counts.has(k)) return r; seen.add(k); const on = counts.get(k) ?? 0; return { ...r, on_hand: on, forecast: on - (needs.get(norm(k)) ?? 0) } });
  // Every stick product not yet listed as a variant gets its own row, like Odoo shows every stocked product.
  counts.forEach((on, k) => { if (!seen.has(k) && k) out.push({ id: `pv-stk-${norm(k)}`, code: k, name: k, category: 'All / Aluminum Extrusion', type: 'Goods', on_hand: on, forecast: on - (needs.get(norm(k)) ?? 0), unit: 'Units' } as Rec) });
  return out;
}
