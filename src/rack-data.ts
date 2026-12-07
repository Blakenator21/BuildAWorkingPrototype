// The shop's real rack layout, from Odoo stock locations (read 12/1/2026): every rack, how many bays it has,
// and which racks have a floor slot. Locations are named like Odoo: HQ/Stock/RACK K5 BAY 3.
export interface RackDef { id: string; label: string; bays: number; floor?: boolean }
export interface RackZone { name: string; note: string; racks: RackDef[] }
const r = (id: string, bays: number, floor = false): RackDef => ({ id, label: `Rack ${id}`, bays, floor });
const w = (id: string, bays: number): RackDef => ({ id: `WALL ${id}`, label: `Wall rack ${id}`, bays, floor: true });
export const RACK_ZONES: RackZone[] = [
  { name: 'Racks A to D', note: '4 bays each, floor slot per letter', racks: [r('A1', 4, true), r('A2', 4), r('B1', 4, true), r('B2', 4), r('C1', 4, true), r('C2', 4), r('D1', 4, true), r('D2', 4)] },
  { name: 'Racks E to H', note: '3s have 4 bays, 4s have 6', racks: [r('E3', 4), r('E4', 6), r('F3', 4), r('F4', 6), r('G3', 4), r('G4', 6), r('H3', 6), r('H4', 6)] },
  { name: 'Racks I to L', note: '6 bays each, L6 has 9', racks: [r('I5', 6), r('I6', 6), r('J5', 6), r('J6', 6), r('K5', 6), r('K6', 6), r('L5', 6), r('L6', 9)] },
  { name: 'Racks M to P', note: 'M7 has 6 bays, the rest 5', racks: [r('M7', 6), r('N7', 5), r('O7', 5), r('P7', 5)] },
  { name: 'Racks Q and R', note: '5 bays each', racks: [r('Q9', 5), r('Q10', 5), r('R9', 5), r('R10', 5)] },
  { name: 'Wall racks', note: 'Along the wall, each with a floor slot', racks: [w('A', 5), w('B', 5), w('C', 3)] },
];
/** Odoo location name for a bay (0 = the floor slot). */
export function bayLocation(rack: RackDef, bay: number) {
  if (rack.id.startsWith('WALL ')) return `HQ/Stock/WALL RACK ${rack.id.slice(5)} ${bay === 0 ? 'FLOOR' : `BAY ${bay}`}`;
  if (bay === 0) return `HQ/Stock/RACK ${rack.id[0]} FLOOR`;
  return `HQ/Stock/RACK ${rack.id} BAY ${bay}`;
}
export const OTHER_RACK_LOCATIONS = ['HQ/Glass Rack Zone', 'HQ/Stock/Break Metal Racks', 'HQ/ACM/WALL RACK C BAY 1', 'Remnant Rack'];
/** What Odoo had in each rack bay on 12/1/2026 (lines, total quantity, job lots). Bays not listed were empty. */
export const ODOO_RACK_SNAPSHOT: Record<string, { lines: number; qty: number; jobs: string[] }> = {
  'HQ/Stock/RACK D2 BAY 1': { lines: 13, qty: 247, jobs: ['L01575'] },
  'HQ/Stock/RACK D2 BAY 2': { lines: 4, qty: 142, jobs: ['L01575'] },
  'HQ/Stock/RACK D2 BAY 3': { lines: 2, qty: 203, jobs: ['L01575'] },
  'HQ/Stock/RACK D2 BAY 4': { lines: 5, qty: 144, jobs: ['L01575'] },
  'HQ/Stock/RACK G4 BAY 2': { lines: 1, qty: 88, jobs: ['L01575'] },
  'HQ/Stock/RACK H3 BAY 3': { lines: 15, qty: 86, jobs: ['L01304'] },
  'HQ/Stock/RACK H4 BAY 5': { lines: 8, qty: 16, jobs: ['S01624'] },
  'HQ/Stock/RACK K5 BAY 1': { lines: 1, qty: 141, jobs: ['S01645'] },
  'HQ/Stock/RACK K5 BAY 2': { lines: 4, qty: 111, jobs: ['S01645'] },
  'HQ/Stock/RACK K5 BAY 3': { lines: 11, qty: 131, jobs: ['L01583'] },
  'HQ/Stock/RACK K5 BAY 5': { lines: 3, qty: 161, jobs: ['S01645'] },
  'HQ/Stock/RACK K5 BAY 6': { lines: 14, qty: 98, jobs: ['S01673'] },
  'HQ/Stock/WALL RACK C FLOOR': { lines: 20, qty: 258, jobs: ['S01712'] },
};
export const ALL_BAY_LOCATIONS: string[] = RACK_ZONES.flatMap(z => z.racks.flatMap(rk => [...(rk.floor ? [bayLocation(rk, 0)] : []), ...Array.from({ length: rk.bays }, (_, i) => bayLocation(rk, i + 1))]));