// Test data for the 1:1 Odoo Inventory pages. Shapes, choices and names are read from 1CG's Odoo
// (12/2/2026): mullion.stick, door.unit, frame.unit, job.ready.ship.item, job.load.list, configuration.
import { addDays, TODAY } from './today';
import { jobs } from './production-data';
import { ALL_BAY_LOCATIONS } from './rack-data';
import { STICK_DATA } from './sticks-real';

export type Rec = { id: string; [k: string]: string | number | boolean };
let s = 20261202;
const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 };
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const pad = (n: number, w = 5) => String(n).padStart(w, '0');
const day = (d: number) => addDays(TODAY, d);
const J = jobs.map(j => j.number), jobColor = (n: string) => jobs.find(j => j.number === n)?.color ?? 'Class I Clear Anodized';
const racks = ALL_BAY_LOCATIONS.length ? ALL_BAY_LOCATIONS : ['HQ/Stock/RACK G4 BAY 1'];
const CW = ['WW-2660', 'WW-122', 'WW-536', 'WW-537', 'WW-548', 'E-5504', 'E-5506', 'E-PB1', 'E-FC1'], SF = ['451T-001', '451T-005', '451T-012', '451T-020'];

/* mullion.stick */
export const STICK_STATES = ['Full', 'Drop / Remnant', 'Consumed', 'Scrapped'], QC_STATES = ['Pending', 'Passed', 'Failed'];
// The real on-hand sticks from Odoo (11,704 on 12/2/2026), unpacked from sticks-real.ts.
const SD = STICK_DATA as unknown as { products: string[]; colors: string[]; jobs: string[]; racks: string[]; rows: [number, number, number, number, number, string, number, number, number, number, number, number, string][] };
export const sticks: Rec[] = SD.rows.map(r => ({ id: `stk${r[0]}`, name: `STK-${r[0]}`, barcode: r[12], is_drop: r[10] === 1, product: SD.products[r[1]], color: SD.colors[r[2]], system: r[3] ? 'Storefront' : 'Curtainwall', job: SD.jobs[r[4]], procore: r[5], rack: SD.racks[r[6]], original: r[7], remaining: r[8], qc: QC_STATES[r[9]], state: 'Full', below: r[11] === 1 }));
/* door.unit */
export const DOOR_STATES = ['Inventory', 'CNC Prep', 'Apply Hardware', 'Test / QC', 'Wrap', 'Stage for Delivery', 'Loaded', 'Delivered'];
const seededDoors: Rec[] = Array.from({ length: 28 }, (_, i) => { const job = pick(['S01376', 'S01547', 'L01610', 'S01645']), st = DOOR_STATES[Math.min(7, Math.floor(rnd() * 8))], hold = st === 'Test / QC' && rnd() < 0.5; return { id: `dor${i}`, name: `DOR-${pad(996 - i)}`, door_number: i > 22 ? '' : `${1 + (i >> 2)}-${1001 + (i % 4)}`, door_type: i % 2 ? 'Door Slab' : 'Door Frame', job, state: st, qc_hold: hold, qc_reason: hold ? 'Hinge prep off by 1/8"' : '', mo: `WH/MO/00${300 + (i % 12)}`, load_list: ['Loaded', 'Delivered'].includes(st) ? 'LL/0002' : '', log: Math.floor(rnd() * 4) } });
const doorMOExample: Rec[] = [
  ...[
    ['DOR-01075', 'C149-1', 'Door Frame'], ['DOR-01066', 'C149-1 Active', 'Door Slab'], ['DOR-01068', 'C149-1 Inactive', 'Door Slab'],
    ['DOR-01077', 'C149-2', 'Door Frame'], ['DOR-01070', 'C149-2 Active', 'Door Slab'], ['DOR-01072', 'C149-2 Inactive', 'Door Slab'],
  ].map(([name, door_number, door_type], i) => ({ id: `door320-stage-${i}`, name, door_number, door_type, job: 'L01587', state: 'Stage for Delivery', qc_hold: false, qc_reason: '', mo: 'WH/MO/00320', load_list: '', log: 0 })),
  ...Array.from({ length: 12 }, (_, i) => ({ id: `door320-cnc-${i}`, name: `DOR-${String(1100 + i)}`, door_number: `C149-${i + 3}${i % 2 ? ' Active' : ' Inactive'}`, door_type: i % 4 === 0 ? 'Door Frame' : 'Door Slab', job: 'L01587', state: 'CNC Prep', qc_hold: false, qc_reason: '', mo: 'WH/MO/00320', load_list: '', log: 0 })),
  ...Array.from({ length: 2 }, (_, i) => ({ id: `door320-new-${i}`, name: `DOR-${String(1112 + i)}`, door_number: '', door_type: i ? 'Door Slab' : 'Door Frame', job: 'L01587', state: 'Inventory', qc_hold: false, qc_reason: '', mo: '', load_list: '', log: 0 })),
];
export const doors: Rec[] = [...seededDoors, ...doorMOExample];

/* frame.unit */
export const FRAME_STATES = ['Draft', 'Assembled', 'QC', 'Stage for Delivery', 'Loaded', 'Delivered'];
export const frames: Rec[] = Array.from({ length: 22 }, (_, i) => { const job = pick(['L01583', 'L01513', 'L01610']), st = FRAME_STATES[Math.floor(rnd() * 6)], qty = 1 + Math.floor(rnd() * 2), loaded = ['Loaded', 'Delivered'].includes(st) ? qty : 0; return { id: `frm${i}`, name: `FRM-${pad(66 + i)}`, frame_number: `${1 + (i % 5)} / ${'ABCDE'[i % 5]}${10 + i}`, job, system: job === 'L01610' ? 'Storefront' : 'Curtainwall', qty, location: st === 'Draft' ? 'Assembly' : st === 'QC' ? 'QC Area' : st === 'Delivered' ? 'Jobsite' : 'Post-Production', state: st, mo: `WH/MO/00${330 + (i % 9)}`, seq_line: `Seq ${1 + (i % 5)}`, load_list: loaded ? 'LL/0001' : '', allocated: st === 'Stage for Delivery' ? qty : loaded, available: st === 'Stage for Delivery' ? 0 : qty - loaded, loaded } });

/* job.ready.ship.item */
export const READY_STATES = ['Draft', 'Inventory', 'CNC Prep', 'Apply Hardware', 'Test / QC', 'Wrap', 'Assembled', 'QC', 'Stage for Delivery', 'Loaded', 'Delivered'];
export const readyItems: Rec[] = [...frames.slice(0, 12).map((f, i) => ({ id: `rs${i}`, item_type: 'Frame', item: String(f.frame_number), job: f.job, stage: f.state, load_list: f.load_list, qty: f.qty, allocated: f.allocated, available: f.available, loaded: f.loaded, delivered: f.state === 'Delivered' ? f.qty : 0, system: f.system, qc_hold: false, notes: '', source: f.name })),
  ...doors.slice(0, 8).map((d, i) => ({ id: `rsd${i}`, item_type: 'Door', item: String(d.door_number || d.name), job: d.job, stage: d.state, load_list: d.load_list, qty: 1, allocated: d.load_list ? 1 : 0, available: d.load_list ? 0 : 1, loaded: d.state === 'Loaded' || d.state === 'Delivered' ? 1 : 0, delivered: d.state === 'Delivered' ? 1 : 0, system: 'Storefront', qc_hold: d.qc_hold, notes: d.qc_reason, source: d.name }))] as Rec[];

/* job.load.list (0 in Odoo today; three examples so the page isn't empty) */
export const LOAD_STATES = ['Draft', 'Loaded', 'Sent', 'Delivered'];
export const loadLists: Rec[] = [
  { id: 'll1', name: 'LL/0001', project: 'L01583', ship_date: day(1), state: 'Loaded', loaded_by: 'Jamal Pierce', trailer: '48 ft flatbed', lines: 6, total: 14, loaded: 14, delivered: 0, sent_on: '', delivered_on: '' },
  { id: 'll2', name: 'LL/0002', project: 'S01547', ship_date: day(-2), state: 'Delivered', loaded_by: 'Mariano', trailer: '26 ft box', lines: 4, total: 8, loaded: 8, delivered: 8, sent_on: day(-3), delivered_on: day(-2) },
  { id: 'll3', name: 'LL/0003', project: 'L01610', ship_date: day(5), state: 'Draft', loaded_by: '', trailer: '', lines: 3, total: 8, loaded: 0, delivered: 0, sent_on: '', delivered_on: '' },
];

export const verifications: Rec[] = [
  { id: 'mv1', name: 'MV/0002', project: 'L01513', date: day(-1), requested_by: 'Cameron', lines: 9, shortage_lines: 2, state: 'Checked' },
  { id: 'mv2', name: 'MV/0001', project: 'L01583', date: day(-8), requested_by: 'Tasha Greene', lines: 12, shortage_lines: 0, state: 'Done' },
];
export const workOrders: Rec[] = [
  { id: 'wo1', name: 'WO - Atrium Pineville punch list', customer: 'Turner Construction', planned: day(3), allocated: 24, effective: 6, remaining: 18, pm: 'Cameron', stage: 'In progress' },
  { id: 'wo2', name: 'WO - MUSC replace 2 lites', customer: 'Brasfield & Gorrie', planned: day(8), allocated: 12, effective: 0, remaining: 12, pm: 'Tasha Greene', stage: 'To do' },
  { id: 'wo3', name: 'WO - HUB Raleigh door adjust', customer: 'Clancy & Theys', planned: day(-6), allocated: 6, effective: 7.5, remaining: -1.5, pm: 'Cameron', stage: 'Done' },
];

/* standard Odoo models */
export const variants: Rec[] = [...CW, ...SF, 'IGU-SB70', 'SB-4', '795-BLK', 'RCS208', 'RCS207'].map((c, i) => ({ id: `pv${i}`, code: c, name: c, category: c.startsWith('IGU') ? 'All / Glass' : c.length < 6 || c.startsWith('795') ? 'All / Glazing Accessories' : 'All / Aluminum Extrusion', type: 'Goods', on_hand: Math.floor(rnd() * 90), forecast: Math.floor(rnd() * 120), unit: c.startsWith('IGU') ? 'Units' : c.startsWith('SB') ? 'Boxes' : 'Units' }));
export const lots: Rec[] = [...new Set(['L01583', 'L01513', 'L01610', 'S01376', 'S01547', 'S01645', 'L01598'])].flatMap((j, a) => CW.slice(0, 2 + (a % 3)).map((p, b) => ({ id: `lot${a}-${b}`, name: j, ref: jobColor(j), product: p, created: day(-30 + a * 3), transfer_to: '', qty: Math.floor(10 + rnd() * 60) })));
export const batches: Rec[] = [], waves: Rec[] = [], scraps: Rec[] = [];
export const replenish: Rec[] = ['WW-2660', 'WW-122', 'E-5504', '451T-005', 'SB-4', '795-BLK'].map((p, i) => ({ id: `rp${i}`, product: p, location: 'HQ/Stock', on_hand: [38, 22, 6, 36, 1, 48][i], forecast: [24, 14, -4, 20, -2, 30][i], min: [20, 10, 10, 12, 4, 24][i], max: [60, 40, 40, 48, 10, 72][i], route: 'Buy', vendor: p.startsWith('E-') ? 'Efco, LLC' : p.startsWith('451') ? 'Kawneer Company, Inc.' : p.startsWith('WW') ? 'Oldcastle BuildingEnvelope' : 'Tremco Sealants', to_order: 0 })).map(r => ({ ...r, reserved: r.on_hand - r.forecast, to_order: Number(r.forecast) < Number(r.min) ? Number(r.max) - Number(r.forecast) : 0 }));
export const moveLines: Rec[] = Array.from({ length: 40 }, (_, i) => { const p = pick([...CW, ...SF]), t = pick(['in', 'int', 'mo']), job = pick(J); return { id: `ml${i}`, date: `${day(-Math.floor(i / 2))} ${pad(7 + (i % 9), 2)}:${pad((i * 7) % 60, 2)}`, reference: t === 'in' ? `WH/IN/${pad(900 - i)}` : t === 'int' ? `WH/INT/${pad(200 - i)}` : `WH/MO/${pad(339 - (i % 8))}`, product: p, lot: job, from: t === 'in' ? 'Partners/Vendors' : t === 'int' ? 'HQ/Pit Zone' : pick(racks), to: t === 'in' ? 'HQ/Pit Zone' : t === 'int' ? pick(racks) : 'Virtual/Production', qty: 2 + Math.floor(rnd() * 30), unit: 'Units', done_by: pick(['Silvia', 'Mariano', 'Marcus Webb', 'Omar Haddad']), status: 'Done' } });
export const valuation: Rec[] = variants.map((v, i) => ({ id: `val${i}`, date: day(-i), product: v.code, qty: v.on_hand, unit_value: 0, total: 0, reference: moveLines[i % moveLines.length].reference }));

/* configuration (real names from Odoo) */
export const warehouses: Rec[] = [{ id: 'wh', name: '1ST Choice Glass Indian Trail Warehouse', code: 'HQ', address: 'Indian Trail, NC', company: '1st Choice Glass' }];
export const opTypes: Rec[] = [['Receipts', 'Receipt', 'IN', 'Partners/Vendors', 'HQ/Pit Zone'], ['Internal Transfers', 'Internal Transfer', 'INT', 'HQ/Pit Zone', 'HQ/Stock'], ['Delivery Orders', 'Delivery', 'OUT', 'HQ/Post-Production', 'Partners/Customers'], ['Manufacturing', 'Manufacturing', 'MO', 'HQ/Stock', 'HQ/Post-Production']].map((x, i) => ({ id: `ot${i}`, name: x[0], type: x[1], code: x[2], warehouse: '1ST Choice Glass Indian Trail Warehouse', src: x[3], dest: x[4] }));
export const locationsCfg: Rec[] = ['HQ', 'HQ/Stock', 'HQ/Pit Zone', 'HQ/QC Area', 'HQ/Pre-Production', 'HQ/Post-Production', 'HQ/Stock/Remnant Rack', 'HQ/Glass Rack Zone', 'HQ/Stock/Break Metal Racks', ...racks].map((n, i) => ({ id: `loc${i}`, name: n, type: n === 'HQ' ? 'View' : 'Internal Location', company: '1st Choice Glass', scrap: false }));
export const routes: Rec[] = ['Receive Door Slabs at HQ', 'Move from QC to Stock', 'Receive Extrusions at HQ', 'Buy', '1ST Choice Glass Indian Trail Warehouse: Receive in 1 step (stock)', 'Manufacture', '1ST Choice Glass Indian Trail Warehouse: Deliver in 1 step (ship)'].map((n, i) => ({ id: `rt${i}`, name: n, products: i !== 1, warehouses: i > 2, active: true }));
export const rules: Rec[] = ['WH: Stock → Customers', 'WH: Input → Output', 'WH: Stock → Customers (MTO)', 'WH: Stock (Production)', 'WH: Stock → Production (MTO)', 'WH: False → Customers', 'WH: Stock (Buy)', 'Receive Door Slabs', 'Receive at Bay 33', 'Store Materials', 'Receive at Pit Zone', 'Move from Pit Zone to QC', 'Move from Bay 33 to QC'].map((n, i) => ({ id: `ru${i}`, name: n, action: n.includes('Buy') || n.startsWith('Receive') ? 'Buy' : n.includes('Production') ? 'Manufacture' : 'Pull From', operation: n.startsWith('Receive') ? 'Receipts' : n.includes('Customers') ? 'Delivery Orders' : 'Internal Transfers', route: n.includes('Door') ? 'Receive Door Slabs at HQ' : n.includes('QC') ? 'Move from QC to Stock' : n.startsWith('Receive') ? 'Receive Extrusions at HQ' : 'Manufacture' }));
export const storageCats: Rec[] = [], putaway: Rec[] = [];
export const categories: Rec[] = ['All', 'All / ACM Material', 'All / Aluminum Extrusion', 'All / Custom Metal Fabrication', 'All / Deliveries', 'All / Door Frames', 'All / Door Hardware', 'All / Doors', 'All / Expenses', 'All / Finished CW', 'All / Finished Cassette Units', 'All / Finished SF', 'All / Fleet', 'All / Glass', 'All / Glazing Accessories', 'All / HILTI', 'All / Install Supplies', 'All / Job Phases', 'All / Loaner Tools', 'All / MO Templates', 'All / Saleable', 'All / Saleable / Booking Fees', 'All / Saleable / Events', 'All / Testing'].map((n, i) => ({ id: `cat${i}`, name: n, costing: 'Standard Price', valuation: 'Manual' }));
export const attributes: Rec[] = ['Brand', 'color', 'gender', 'material', 'pattern', 'manufacturer', 'brand', 'size', 'age group', 'Door Thickness', 'Handing', 'Type', 'Finish Type'].map((n, i) => ({ id: `at${i}`, name: n, display: 'Radio', creation: 'Instantly' }));
export const uomCats: Rec[] = ['Unit', 'Weight', 'Working Time', 'Length', 'Distance', 'Surface', 'Volume'].map((n, i) => ({ id: `uc${i}`, name: n, units: ['Units, Dozens', 'kg, lb, oz', 'Hours, Days', 'm, ft, in', 'km, mi', 'm², ft²', 'L, gal, ft³'][i] }));
export const carriers: Rec[] = [['Standard delivery', 'Fixed Price'], ['Fedex International', 'FedEx'], ['Fedex US', 'FedEx']].map((x, i) => ({ id: `dc${i}`, name: x[0], provider: x[1], published: i === 0 }));
