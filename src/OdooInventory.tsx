// Inventory as a 1:1 copy of 1CG's Odoo Inventory (Cam, 12/2): same menus, pages, columns, filters and
// buttons, in the portal's look. One list engine draws every page; each page is a definition below.
// Every page can search, filter, group, select, add, change, duplicate and remove records.
import { ProductPhoto } from './ProductPhoto';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, Icon, PageHead, Status } from './App';
import { JobPeek } from './Peek';
import { jobs } from './production-data';
import { seedTransfers, type Transfer } from './inventory-data';
import * as D from './inv-odoo-data';
import type { Rec } from './inv-odoo-data';
import { addLists, openExport, openImport, type Field, type List } from './DataIO';
import { applyDiff, ask, emptyDiff, makeDiff, todayISO, type Diff, type Question } from './Shared';
import { useModel } from './inventory-model-store';
import { deriveFrames } from './frame-flow';
import { withStickStock } from './mo-flow';
import { readLoads, setLoadStatus } from './InventoryExtras';
import { buyItems, draftItems, isLow, left, setAlert, suggest } from './buy-store';
import { addDays } from './today';
import './Purchase.css';

/* ---------- store ---------- */
function read<T>(k: string, f: T): T { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? f } catch { return f } }
const notify = (m: string) => window.dispatchEvent(new CustomEvent('portal-notify', { detail: m }));
const goTo = (t: string) => window.dispatchEvent(new CustomEvent('portal-navigate', { detail: t }));
const today = todayISO;
const nextName = (rows: Rec[], prefix: string, w = 5) => `${prefix}${String(Math.max(0, ...rows.map(r => Number(String(r.name).replace(/\D/g, '')) || 0)) + 1).padStart(w, '0')}`;

/* ---------- page definitions ---------- */
type Col = { k: string; l: string; t?: 'text' | 'num' | 'date' | 'bool' | 'sel' | 'job' | 'state'; o?: string[]; ro?: boolean; /** Only on the record, not a column in the list. */ form?: boolean };
// `ask` is asked once, even when many records are selected. Its answer goes to every `run`.
type Act = { label: string; show?: (r: Rec) => boolean; ask?: (list: Rec[]) => Question; run: (r: Rec, answer: string) => Partial<Rec>; note?: (r: Rec) => string };
export type Def = { id: string; title: string; sub: string; store: string; seed: Rec[]; cols: Col[]; filter?: (r: Rec) => boolean; defaults?: (rows: Rec[]) => Partial<Rec>; acts?: Act[]; empty?: string; group?: string | string[]; noNew?: boolean; /** Columns worked out from live data each time, not saved. */ derive?: (rows: Rec[]) => Rec[]; tools?: (rows: Rec[], set: (fn: (r: Rec[]) => Rec[]) => void) => ReactNode };

const J = jobs.map(j => j.number);
const STICK: Col[] = [{ k: 'name', l: 'Stick ID' }, { k: 'barcode', l: 'Barcode' }, { k: 'is_drop', l: 'Drop', t: 'bool' }, { k: 'product', l: 'Mullion Profile' }, { k: 'color', l: 'Color / Finish' }, { k: 'system', l: 'System Type', t: 'sel', o: ['Curtainwall', 'Storefront'] }, { k: 'job', l: 'Job' }, { k: 'procore', l: 'Procore Job #' }, { k: 'rack', l: 'Rack' }, { k: 'original', l: 'Original (ft)', t: 'num' }, { k: 'remaining', l: 'Remaining (ft)', t: 'num' }, { k: 'qc', l: 'QC Status', t: 'sel', o: D.QC_STATES }, { k: 'state', l: 'State', t: 'state', o: D.STICK_STATES }, { k: 'below', l: 'Below Scrap Threshold', t: 'bool' }, { k: 'mo', l: 'Manufacturing Order', form: true }, { k: 'parent', l: 'Original Stick', form: true }];
const NO_JOB = 'No job', jobOfStick = (r: Rec) => String(r.job || NO_JOB);
const stickJobs = () => [NO_JOB, ...new Set([...D.sticks.map(r => String(r.job)).filter(Boolean), ...jobs.filter(j => !D.sticks.some(r => String(r.job).startsWith(j.number))).map(j => `${j.number} - ${j.name}`)].sort())];
const stickActs: Act[] = [
  { label: 'Assign to job', show: r => !r.mo && (r.state === 'Full' || r.state === 'Drop / Remnant'), ask: list => { const now = new Map<string, number>(); list.forEach(r => now.set(jobOfStick(r), (now.get(jobOfStick(r)) ?? 0) + 1)); return { title: `Assign ${list.length === 1 ? list[0].name : `${list.length} sticks`} to a job`, text: `Now on: ${[...now].map(([j, n]) => `${j} (${n})`).join(', ')}. Color: ${[...new Set(list.map(r => String(r.color || 'none')))].join(', ')}.`, label: 'Job', options: stickJobs(), ok: 'Assign' } }, run: (_r, answer) => ({ job: answer === NO_JOB ? '' : answer, procore: answer === NO_JOB ? '' : D.sticks.find(x => x.job === answer && x.procore)?.procore ?? '' }) },
  { label: 'Move to QC Area', show: r => r.rack !== 'HQ/QC Area', run: () => ({ rack: 'HQ/QC Area', qc: 'Pending' }) },
  { label: 'Pass QC', show: r => r.qc !== 'Passed', run: r => ({ qc: 'Passed', rack: r.rack === 'HQ/QC Area' ? 'HQ/Stock' : r.rack }) },
  { label: 'Fail QC', show: r => r.qc !== 'Failed', run: () => ({ qc: 'Failed' }) },
  { label: 'Cut: make it a drop', show: r => r.state === 'Full', ask: ([r]) => ({ title: `Cut ${r.name}`, text: 'The rest of the stick becomes a drop.', label: 'Feet left on the drop', type: 'number', ok: 'Make it a drop', check: v => Number(v) > 0 && Number(v) < Number(r.original) ? undefined : `Enter more than 0 and less than ${r.original} ft.` }), run: (r, answer) => { const left = Number(answer); return { is_drop: true, state: 'Drop / Remnant', remaining: left, below: left < 2, rack: r.job ? r.rack : 'HQ/Stock/Remnant Rack' } } },
  { label: 'Consume', show: r => r.state !== 'Consumed' && r.state !== 'Scrapped', run: () => ({ state: 'Consumed', remaining: 0 }) },
  { label: 'Scrap', show: r => r.state !== 'Scrapped', run: () => ({ state: 'Scrapped' }) },
];
const stickNew = (rows: Rec[]): Partial<Rec> => ({ name: `STK-${Math.max(35429, ...rows.map(r => Number(String(r.name).slice(4)) || 0)) + 1}`, is_drop: false, product: 'WW-2660', color: '', system: 'Curtainwall', job: '', rack: 'HQ/Pit Zone', original: 24, remaining: 24, qc: 'Pending', state: 'Full', below: false });
const DOOR: Col[] = [{ k: 'name', l: 'Name' }, { k: 'door_number', l: 'Door Number' }, { k: 'door_type', l: 'Door Type', t: 'sel', o: ['Door Slab', 'Door Frame'] }, { k: 'job', l: 'Job', t: 'job' }, { k: 'state', l: 'State', t: 'state', o: D.DOOR_STATES }, { k: 'qc_hold', l: 'QC Hold', t: 'bool' }, { k: 'qc_reason', l: 'QC Hold Reason' }, { k: 'mo', l: 'Manufacturing Order' }, { k: 'load_list', l: 'Load List' }, { k: 'log', l: 'Log', t: 'num', ro: true }];
const nextStage = (list: string[]): Act => ({ label: 'Next stage', show: r => list.indexOf(String(r.state)) < list.length - 1, run: r => ({ state: list[list.indexOf(String(r.state)) + 1] ?? r.state, log: (Number(r.log) || 0) + 1 }) });
const doorActs: Act[] = [nextStage(D.DOOR_STATES), { label: 'Put on QC hold', show: r => !r.qc_hold, ask: list => ({ title: list.length === 1 ? `Put ${list[0].name} on QC hold` : `Put ${list.length} doors on QC hold`, label: 'Why is it on hold?', ok: 'Put on hold' }), run: (_r, answer) => ({ qc_hold: true, qc_reason: answer }) }, { label: 'Release QC hold', show: r => !!r.qc_hold, run: () => ({ qc_hold: false, qc_reason: '' }) }];
const FRAME: Col[] = [{ k: 'name', l: 'Name' }, { k: 'frame_number', l: 'Frame Number' }, { k: 'job', l: 'Job', t: 'job' }, { k: 'system', l: 'System Type', t: 'sel', o: ['Storefront', 'Curtainwall', 'Mixed'] }, { k: 'qty', l: 'Qty', t: 'num' }, { k: 'location', l: 'Location' }, { k: 'state', l: 'State', t: 'state', o: D.FRAME_STATES }, { k: 'mo', l: 'Manufacturing Order' }, { k: 'seq_line', l: 'Sequence Line' }, { k: 'load_list', l: 'Load List' }, { k: 'allocated', l: 'Allocated Load Qty', t: 'num' }, { k: 'available', l: 'Available Load Qty', t: 'num' }, { k: 'loaded', l: 'Loaded Load Qty', t: 'num' }];
const LOC = (rows: Rec[]) => rows.map(r => String(r.name));

export const DEFS: Record<string, Def> = {
  /* Operations */
  batch: { id: 'batch', title: 'Batch Transfers', sub: 'Group several transfers to process them together.', store: 'batch', seed: D.batches, cols: [{ k: 'name', l: 'Batch Transfer' }, { k: 'description', l: 'Description' }, { k: 'scheduled', l: 'Scheduled Date', t: 'date' }, { k: 'user', l: 'Responsible' }, { k: 'vehicle_cat', l: 'Vehicle Category' }, { k: 'vehicle', l: 'Vehicle' }, { k: 'dock', l: 'Dock' }, { k: 'op_type', l: 'Operation Type', t: 'sel', o: ['Receipts', 'Internal Transfers', 'Delivery Orders'] }, { k: 'state', l: 'Status', t: 'state', o: ['Draft', 'In progress', 'Done', 'Cancelled'] }], defaults: r => ({ name: nextName(r, 'BATCH/'), scheduled: today(), user: 'Anthony', op_type: 'Internal Transfers', state: 'Draft' }), acts: [nextStage(['Draft', 'In progress', 'Done'])], empty: 'No batch transfers yet. Odoo has none either.' },
  wave: { id: 'wave', title: 'Wave Transfers', sub: 'Pick lines from many transfers in one walk.', store: 'wave', seed: D.waves, cols: [{ k: 'name', l: 'Wave Transfer' }, { k: 'description', l: 'Description' }, { k: 'scheduled', l: 'Scheduled Date', t: 'date' }, { k: 'user', l: 'Responsible' }, { k: 'op_type', l: 'Operation Type', t: 'sel', o: ['Receipts', 'Internal Transfers', 'Delivery Orders'] }, { k: 'state', l: 'Status', t: 'state', o: ['Draft', 'In progress', 'Done', 'Cancelled'] }], defaults: r => ({ name: nextName(r, 'WAVE/'), scheduled: today(), user: 'Anthony', op_type: 'Internal Transfers', state: 'Draft' }), acts: [nextStage(['Draft', 'In progress', 'Done'])], empty: 'No wave transfers yet. Odoo has none either.' },
  scrap: { id: 'scrap', title: 'Scrap Orders', sub: 'Take damaged material out of stock.', store: 'scrap', seed: D.scraps, cols: [{ k: 'name', l: 'Reference' }, { k: 'date', l: 'Date', t: 'date' }, { k: 'product', l: 'Product' }, { k: 'qty', l: 'Quantity', t: 'num' }, { k: 'unit', l: 'Unit' }, { k: 'from', l: 'Source Location' }, { k: 'to', l: 'Scrap Location' }, { k: 'state', l: 'Status', t: 'state', o: ['Draft', 'Done'] }], defaults: r => ({ name: nextName(r, 'SP/'), date: today(), qty: 1, unit: 'Units', from: 'HQ/Stock', to: 'Virtual Locations/Scrap', state: 'Draft' }), acts: [{ label: 'Validate', show: r => r.state === 'Draft', run: () => ({ state: 'Done' }) }], empty: 'No scrap orders yet.' },
  replenish: { id: 'replenish', title: 'Replenishment', sub: 'Below minimum → order. "Order once" makes a draft purchase order.', store: 'replenish', seed: D.replenish, cols: [{ k: 'product', l: 'Product' }, { k: 'location', l: 'Location' }, { k: 'on_hand', l: 'On Hand', t: 'num' }, { k: 'forecast', l: 'Forecast', t: 'num', ro: true }, { k: 'min', l: 'Min', t: 'num' }, { k: 'max', l: 'Max', t: 'num' }, { k: 'route', l: 'Route', t: 'sel', o: ['Buy', 'Manufacture'] }, { k: 'vendor', l: 'Vendor' }, { k: 'to_order', l: 'To Order', t: 'num', ro: true }], derive: withForecast, defaults: () => ({ product: '', location: 'HQ/Stock', on_hand: 0, forecast: 0, min: 0, max: 0, route: 'Buy', vendor: '', to_order: 0 }), acts: [{ label: 'Order once', show: r => Number(r.to_order) > 0 && !!r.vendor, run: r => { orderOnce(r); return {} } }, { label: 'Snooze vendor 1 week', show: r => !!r.vendor, run: r => { setAlert(String(r.vendor), { snooze: addDays(today(), 7) }); return {} } }] },
  /* Products */
  variants: { id: 'variants', title: 'Product Variants', sub: 'Every sellable / stockable variant.', store: 'variants', seed: D.variants, cols: [{ k: 'code', l: 'Internal Reference' }, { k: 'name', l: 'Name' }, { k: 'category', l: 'Product Category', t: 'sel', o: D.categories.map(c => String(c.name)) }, { k: 'type', l: 'Product Type', t: 'sel', o: ['Goods', 'Service', 'Combo'] }, { k: 'on_hand', l: 'On Hand', t: 'num', ro: true }, { k: 'forecast', l: 'Forecasted', t: 'num', ro: true }, { k: 'unit', l: 'Unit' }], derive: rows => withStickStock(rows), defaults: () => ({ code: '', name: 'New product', category: 'All / Aluminum Extrusion', type: 'Goods', on_hand: 0, forecast: 0, unit: 'Units' }) },
  lots: { id: 'lots', title: 'Lots / Serial Numbers', sub: 'At 1CG the lot is the job number. Reference holds the color.', store: 'lots', seed: D.lots, cols: [{ k: 'name', l: 'Lot/Serial Number', t: 'job' }, { k: 'ref', l: 'Internal Reference' }, { k: 'product', l: 'Product' }, { k: 'created', l: 'Created on', t: 'date' }, { k: 'transfer_to', l: 'Transfer to' }, { k: 'qty', l: 'Quantity', t: 'num' }], defaults: () => ({ name: '', ref: '', product: '', created: today(), qty: 0 }), group: 'name' },
  /* Job Tracking */
  sticks: { id: 'sticks', title: 'All Sticks', sub: 'Every full stick on hand, by rack.', store: 'sticks', seed: D.sticks, cols: STICK.filter(c => c.k !== 'below'), filter: r => r.state === 'Full' && !r.is_drop, defaults: stickNew, acts: stickActs, group: ['job', 'product', 'rack'] },
  qcarea: { id: 'qcarea', title: 'In QC Area', sub: 'Sticks sitting in the QC Area, not used or scrapped.', store: 'sticks', seed: D.sticks, cols: STICK, filter: r => r.rack === 'HQ/QC Area' && r.state !== 'Consumed' && r.state !== 'Scrapped', defaults: r => ({ ...stickNew(r), rack: 'HQ/QC Area' }), acts: stickActs },
  failedqc: { id: 'failedqc', title: 'Failed QC Material', sub: 'Sticks that failed QC and still need a decision.', store: 'sticks', seed: D.sticks, cols: STICK, filter: r => r.qc === 'Failed' && r.state !== 'Consumed' && r.state !== 'Scrapped', defaults: r => ({ ...stickNew(r), qc: 'Failed', rack: 'HQ/QC Area' }), acts: stickActs },
  dropsonhand: { id: 'dropsonhand', title: 'Drops on Hand', sub: 'Cut drops still tied to a job.', store: 'sticks', seed: D.sticks, cols: STICK, filter: r => !!r.is_drop && r.state === 'Drop / Remnant' && !!r.job, defaults: r => ({ ...stickNew(r), is_drop: true, state: 'Drop / Remnant', remaining: 8 }), acts: stickActs },
  remnant: { id: 'remnant', title: 'Remnant Rack', sub: 'Full sticks and drops with no job: free for anyone.', store: 'sticks', seed: D.sticks, cols: STICK, filter: r => !r.job && (r.state === 'Full' || r.state === 'Drop / Remnant'), defaults: r => ({ ...stickNew(r), job: '', rack: 'HQ/Stock/Remnant Rack' }), acts: stickActs },
  smalldrops: { id: 'smalldrops', title: 'Small Drops / Scrap Review', sub: 'Drops under the scrap length. Keep or scrap them.', store: 'sticks', seed: D.sticks, cols: STICK, filter: r => !!r.is_drop && !!r.below && r.state !== 'Scrapped' && r.state !== 'Consumed', defaults: r => ({ ...stickNew(r), is_drop: true, below: true, state: 'Drop / Remnant', remaining: 1 }), acts: stickActs },
  doors: { id: 'doors', title: 'Door Units', sub: 'Every door slab and frame and where it is in the shop.', store: 'doors', seed: D.doors, cols: DOOR, defaults: r => ({ name: nextName(r, 'DOR-'), door_number: '', door_type: 'Door Slab', job: '', state: 'Inventory', qc_hold: false, qc_reason: '', mo: '', load_list: '', log: 0 }), acts: doorActs, group: 'state' },
  doornumbers: { id: 'doornumbers', title: 'Unnumbered Doors', sub: 'Doors still missing a door number. Type it in the Door Number column.', store: 'doors', seed: D.doors, cols: DOOR, filter: r => !r.door_number, defaults: r => ({ name: nextName(r, 'DOR-'), door_number: '', door_type: 'Door Slab', job: '', state: 'Inventory', qc_hold: false, log: 0 }), acts: doorActs },
  workorders: { id: 'workorders', title: 'Work Orders', sub: 'Small jobs and service work (projects marked as work orders).', store: 'workorders', seed: D.workOrders, cols: [{ k: 'name', l: 'Name' }, { k: 'customer', l: 'Customer' }, { k: 'planned', l: 'Planned Date', t: 'date' }, { k: 'allocated', l: 'Allocated Hours', t: 'num' }, { k: 'effective', l: 'Hours Spent', t: 'num' }, { k: 'remaining', l: 'Remaining Hours', t: 'num' }, { k: 'pm', l: 'Project Manager' }, { k: 'stage', l: 'Stage', t: 'state', o: ['To do', 'In progress', 'Done', 'Cancelled'] }], defaults: () => ({ name: 'WO - ', customer: '', planned: today(), allocated: 0, effective: 0, remaining: 0, pm: 'Cameron', stage: 'To do' }), acts: [nextStage(['To do', 'In progress', 'Done'])] },
  loadlists: { id: 'loadlists', title: 'Load Lists', sub: 'What goes on each truck to the jobsite. Made and moved on Truck loads.', store: 'loadlists', seed: [], derive: loadListsFromLoads, noNew: true, cols: [{ k: 'name', l: 'Name' }, { k: 'project', l: 'Project', t: 'job' }, { k: 'ship_date', l: 'Ship Date', t: 'date' }, { k: 'state', l: 'Status', t: 'state', o: D.LOAD_STATES }, { k: 'loaded_by', l: 'Loaded By' }, { k: 'trailer', l: 'Trailer' }, { k: 'lines', l: 'Lines', t: 'num' }, { k: 'total', l: 'Total Qty', t: 'num' }, { k: 'loaded', l: 'Loaded Qty', t: 'num' }, { k: 'delivered', l: 'Delivered Qty', t: 'num' }, { k: 'sent_on', l: 'Sent On', t: 'date' }, { k: 'delivered_on', l: 'Delivered On', t: 'date' }], defaults: r => ({ name: nextName(r, 'LL/', 4), project: '', ship_date: today(), state: 'Draft', lines: 0, total: 0, loaded: 0, delivered: 0 }), acts: [{ label: 'Mark loaded', show: r => r.state === 'Draft', run: r => { setLoadStatus(String(r.name), 'Loaded'); return {} } }, { label: 'Send', show: r => r.state === 'Loaded', run: r => { setLoadStatus(String(r.name), 'On the road'); return {} } }, { label: 'Delivered', show: r => r.state === 'Sent', run: r => { setLoadStatus(String(r.name), 'Delivered'); return {} } }, { label: 'Open in Truck loads', run: () => { goTo('inventory:loads'); return {} } }] },
  readyship: { id: 'readyship', title: 'Ready to Ship', sub: 'Every frame and door that can go on a truck, and how much is loaded. Frames come from Finished Frames.', store: 'readyship', seed: [], derive: readyFromFrames, cols: [{ k: 'item_type', l: 'Item Type', t: 'sel', o: ['Door', 'Frame'] }, { k: 'item', l: 'Item / Mark' }, { k: 'job', l: 'Job', t: 'job' }, { k: 'stage', l: 'Stage', t: 'state', o: D.READY_STATES }, { k: 'load_list', l: 'Load List' }, { k: 'qty', l: 'Quantity', t: 'num' }, { k: 'allocated', l: 'Allocated', t: 'num' }, { k: 'available', l: 'Available', t: 'num' }, { k: 'loaded', l: 'Loaded', t: 'num' }, { k: 'delivered', l: 'Delivered', t: 'num' }, { k: 'system', l: 'System Type', t: 'sel', o: ['Storefront', 'Curtainwall', 'Mixed'] }, { k: 'qc_hold', l: 'QC Hold', t: 'bool' }, { k: 'notes', l: 'Notes' }, { k: 'source', l: 'Source' }], defaults: () => ({ item_type: 'Frame', item: '', job: '', stage: 'Stage for Delivery', qty: 1, allocated: 0, available: 1, loaded: 0, delivered: 0, system: 'Curtainwall', qc_hold: false }), acts: [{ label: 'Add to load list', show: r => !r.load_list, ask: list => ({ title: list.length === 1 ? `Add ${list[0].item} to a load list` : `Add ${list.length} items to a load list`, label: 'Load list', value: 'LL/0003', ok: 'Add' }), run: (r, answer) => ({ load_list: answer, allocated: r.qty, available: 0 }) }], group: 'job' },
  frames: { id: 'frames', title: 'Finished Frames', sub: 'Every frame on the MOs. The stage follows the MO, QC and the truck load.', store: 'frames', seed: [], derive: deriveFrames, cols: FRAME, defaults: r => ({ name: nextName(r, 'FRM-'), frame_number: '', job: '', system: 'Curtainwall', qty: 1, location: 'Assembly', state: 'Draft', allocated: 0, available: 1, loaded: 0 }), acts: [nextStage(D.FRAME_STATES)], group: 'state' },
  verifications: { id: 'verifications', title: 'Material Verifications', sub: 'Check that the material for a job is all here before it starts.', store: 'verifications', seed: D.verifications, cols: [{ k: 'name', l: 'Name' }, { k: 'project', l: 'Project', t: 'job' }, { k: 'date', l: 'Verification Date', t: 'date' }, { k: 'requested_by', l: 'Requested By' }, { k: 'lines', l: 'Lines', t: 'num' }, { k: 'shortage_lines', l: 'Shortage Lines', t: 'num' }, { k: 'state', l: 'Status', t: 'state', o: ['Draft', 'Checked', 'Done'] }], defaults: r => ({ name: nextName(r, 'MV/', 4), project: '', date: today(), requested_by: 'Anthony', lines: 0, shortage_lines: 0, state: 'Draft' }), acts: [nextStage(['Draft', 'Checked', 'Done'])] },
  /* Reporting */
  stockreport: { id: 'stockreport', title: 'Stock', sub: 'On hand and forecast by product. Extrusion counts come from the stick records, so MO pulls and receipts change them.', store: 'variants', seed: D.variants, cols: [{ k: 'code', l: 'Product' }, { k: 'category', l: 'Product Category' }, { k: 'on_hand', l: 'On Hand', t: 'num', ro: true }, { k: 'forecast', l: 'Forecasted', t: 'num', ro: true }, { k: 'unit', l: 'Unit' }], derive: rows => withStickStock(rows), noNew: true, group: 'category' },
  moves: { id: 'moves', title: 'Moves History', sub: 'Every done stock move line: what moved, from where to where, and who.', store: 'movelines', seed: D.moveLines, cols: [{ k: 'date', l: 'Date' }, { k: 'reference', l: 'Reference' }, { k: 'product', l: 'Product' }, { k: 'lot', l: 'Lot/Serial Number', t: 'job' }, { k: 'from', l: 'From' }, { k: 'to', l: 'To' }, { k: 'qty', l: 'Quantity', t: 'num' }, { k: 'unit', l: 'Unit' }, { k: 'done_by', l: 'Done By' }], noNew: true },
  analysis: { id: 'analysis', title: 'Moves Analysis', sub: 'The same moves, grouped to see totals.', store: 'movelines', seed: D.moveLines, cols: [{ k: 'product', l: 'Product' }, { k: 'reference', l: 'Reference' }, { k: 'from', l: 'From' }, { k: 'to', l: 'To' }, { k: 'qty', l: 'Quantity', t: 'num' }, { k: 'status', l: 'Status', t: 'state', o: ['Done'] }], noNew: true, group: 'product' },
  valuation: { id: 'valuation', title: 'Valuation', sub: 'Stock value. 1CG enters $0 costs, so values are 0 until costs are set.', store: 'valuation', seed: D.valuation, cols: [{ k: 'date', l: 'Date', t: 'date' }, { k: 'reference', l: 'Reference' }, { k: 'product', l: 'Product' }, { k: 'qty', l: 'Quantity', t: 'num' }, { k: 'unit_value', l: 'Unit Value', t: 'num' }, { k: 'total', l: 'Total Value', t: 'num' }], noNew: true },
  /* Configuration */
  warehouses: { id: 'warehouses', title: 'Warehouses', sub: 'Configuration', store: 'warehouses', seed: D.warehouses, cols: [{ k: 'name', l: 'Warehouse' }, { k: 'code', l: 'Short Name' }, { k: 'address', l: 'Address' }, { k: 'company', l: 'Company' }], defaults: () => ({ name: 'New warehouse', code: '', address: '', company: '1st Choice Glass' }) },
  optypes: { id: 'optypes', title: 'Operations Types', sub: 'Configuration', store: 'optypes', seed: D.opTypes, cols: [{ k: 'name', l: 'Operation Type' }, { k: 'type', l: 'Type of Operation', t: 'sel', o: ['Receipt', 'Delivery', 'Internal Transfer', 'Manufacturing'] }, { k: 'code', l: 'Sequence Prefix' }, { k: 'warehouse', l: 'Warehouse' }, { k: 'src', l: 'Default Source Location' }, { k: 'dest', l: 'Default Destination Location' }], defaults: () => ({ name: 'New operation', type: 'Internal Transfer', code: '', warehouse: '1ST Choice Glass Indian Trail Warehouse', src: 'HQ/Stock', dest: 'HQ/Stock' }) },
  locationscfg: { id: 'locationscfg', title: 'Locations', sub: 'Configuration: every location and rack bay.', store: 'locations', seed: D.locationsCfg, cols: [{ k: 'name', l: 'Location' }, { k: 'type', l: 'Location Type', t: 'sel', o: ['View', 'Internal Location', 'Vendor Location', 'Customer Location', 'Inventory Loss', 'Production', 'Transit Location'] }, { k: 'scrap', l: 'Is a Scrap Location?', t: 'bool' }, { k: 'company', l: 'Company' }], defaults: () => ({ name: 'HQ/Stock/RACK ', type: 'Internal Location', scrap: false, company: '1st Choice Glass' }) },
  routes: { id: 'routes', title: 'Routes', sub: 'Configuration', store: 'routes', seed: D.routes, cols: [{ k: 'name', l: 'Route' }, { k: 'products', l: 'Applicable on Product', t: 'bool' }, { k: 'warehouses', l: 'Applicable on Warehouse', t: 'bool' }, { k: 'active', l: 'Active', t: 'bool' }], defaults: () => ({ name: 'New route', products: true, warehouses: false, active: true }) },
  rules: { id: 'rules', title: 'Rules', sub: 'Configuration', store: 'rules', seed: D.rules, cols: [{ k: 'name', l: 'Rule' }, { k: 'action', l: 'Action', t: 'sel', o: ['Pull From', 'Push To', 'Pull & Push', 'Buy', 'Manufacture'] }, { k: 'operation', l: 'Operation Type' }, { k: 'route', l: 'Route' }], defaults: () => ({ name: 'New rule', action: 'Pull From', operation: 'Internal Transfers', route: '' }), group: 'route' },
  storagecats: { id: 'storagecats', title: 'Storage Categories', sub: 'Configuration', store: 'storagecats', seed: D.storageCats, cols: [{ k: 'name', l: 'Storage Category' }, { k: 'max_weight', l: 'Max Weight', t: 'num' }, { k: 'allow_new', l: 'Allow New Product', t: 'sel', o: ['If location is empty', 'If products are the same', 'Allow mixed products'] }], defaults: () => ({ name: 'New category', max_weight: 0, allow_new: 'Allow mixed products' }), empty: 'No storage categories. Odoo has none either.' },
  putaway: { id: 'putaway', title: 'Putaway Rules', sub: 'Configuration', store: 'putaway', seed: D.putaway, cols: [{ k: 'product', l: 'Product' }, { k: 'category', l: 'Product Category' }, { k: 'from', l: 'When product arrives in' }, { k: 'to', l: 'Store to sublocation' }], defaults: () => ({ product: '', category: '', from: 'HQ/Pit Zone', to: 'HQ/Stock' }), empty: 'No putaway rules. Odoo has none either.' },
  categories: { id: 'categories', title: 'Product Categories', sub: 'Configuration', store: 'categories', seed: D.categories, cols: [{ k: 'name', l: 'Product Category' }, { k: 'costing', l: 'Costing Method', t: 'sel', o: ['Standard Price', 'Average Cost (AVCO)', 'First In First Out (FIFO)'] }, { k: 'valuation', l: 'Inventory Valuation', t: 'sel', o: ['Manual', 'Automated'] }], defaults: () => ({ name: 'All / ', costing: 'Standard Price', valuation: 'Manual' }) },
  attributes: { id: 'attributes', title: 'Attributes', sub: 'Configuration', store: 'attributes', seed: D.attributes, cols: [{ k: 'name', l: 'Attribute' }, { k: 'display', l: 'Display Type', t: 'sel', o: ['Radio', 'Pills', 'Select', 'Color', 'Multi-checkbox'] }, { k: 'creation', l: 'Variant Creation', t: 'sel', o: ['Instantly', 'Dynamically', 'Never'] }], defaults: () => ({ name: 'New attribute', display: 'Radio', creation: 'Instantly' }) },
  uomcats: { id: 'uomcats', title: 'UoM Categories', sub: 'Configuration', store: 'uomcats', seed: D.uomCats, cols: [{ k: 'name', l: 'Unit of Measure Category' }, { k: 'units', l: 'Units' }], defaults: () => ({ name: 'New category', units: '' }) },
  carriers: { id: 'carriers', title: 'Delivery Methods', sub: 'Configuration', store: 'carriers', seed: D.carriers, cols: [{ k: 'name', l: 'Delivery Method' }, { k: 'provider', l: 'Provider', t: 'sel', o: ['Fixed Price', 'Based on Rules', 'FedEx', 'UPS'] }, { k: 'published', l: 'Published', t: 'bool' }], defaults: () => ({ name: 'New method', provider: 'Fixed Price', published: false }) },
};
void LOC;

/* ---------- import and export: one entry per saved list (Failed QC, Drops on Hand and so on are views of All Sticks) ---------- */
const listOf = (def: Def): List => {
  const now = () => applyDiff(def.seed, read<Diff>(`inv1d.${def.store}`, emptyDiff())); let keys: string[] | undefined;
  return {
    id: `inv.${def.store}`, group: 'Inventory', title: def.title, page: def.store === 'sticks' ? 'inventory:overview' : `inventory:${def.id}`, rows: () => def.derive ? def.derive(now()) : now(),
    // The first column says which record a row is. When it repeats, the next text columns are added until it doesn't.
    get keys() { if (!keys) { const text = def.cols.filter(c => !c.ro && c.t !== 'num' && c.t !== 'bool' && c.t !== 'state').map(c => c.k); keys = text.slice(0, 1); while (keys.length < Math.min(4, text.length) && new Set(def.seed.map(r => keys!.map(k => r[k]).join('|'))).size < def.seed.length) keys = text.slice(0, keys.length + 1) } return keys },
    get fields() { const rows = now(); return def.cols.map((c): Field => c.t === 'sel' || c.t === 'state' ? { k: c.k, l: c.l, ro: c.ro, t: c.o ? 'sel' : 'text', o: c.o && [...new Set([...c.o, ...rows.map(r => String(r[c.k] ?? ''))])].filter(Boolean) } : { k: c.k, l: c.l, ro: c.ro, t: c.t === 'job' ? 'text' : c.t }) },
    write: def.noNew ? undefined : rows => { localStorage.setItem(`inv1d.${def.store}`, JSON.stringify(makeDiff(def.seed, rows as Rec[]))); window.dispatchEvent(new Event('inv1-change')) },
    blank: rows => ({ ...Object.fromEntries(def.cols.map(c => [c.k, c.t === 'num' ? 0 : c.t === 'bool' ? false : ''])), ...(def.defaults?.(rows as Rec[]) ?? {}) }),
  };
};
const mainLists = Object.values(DEFS).filter((d, _i, all) => d === (all.find(x => x.store === d.store && !x.filter) ?? all.find(x => x.store === d.store)));
addLists(() => mainLists.map(listOf));

/** Forecast = on hand + on order - reserved, and what to order, from the same numbers as Purchase > Needs ordering. */
function withForecast(rows: Rec[]): Rec[] { const items = new Map(buyItems().map(i => [i.id, i])); return rows.map(r => { const i = items.get(r.id); return i ? { ...r, forecast: left(i), to_order: isLow(i) && !i.drafts.length ? suggest(i) : 0 } : r }) }
/** Replenishment "Order once": onto the vendor's draft purchase order, like Odoo. */
function orderOnce(r: Rec) { const i = buyItems().find(x => x.id === r.id); if (!i) return; const p = draftItems(i.vendor, [{ item: i, qty: suggest(i) }]); notify(`${i.name} is on ${p.ref}, a draft for ${i.vendor}`) }

/* ---------- the list engine (Odoo-style: nested groups with totals, pager, facets) ---------- */
const PAGE = 80;
const fmtNum = (n: number) => (Math.round(n * 1000) / 1000).toLocaleString('en-US', { maximumFractionDigits: 3 });
export function OdooList({ def, footer, title }: { def: Def; footer?: ReactNode; title?: string }) {
  // Stick pages look like Odoo's own list (user's screenshot, 12/2): one slim bar, then the list, full width.
  const plain = def.store === 'sticks', photos = def.id === 'variants', num = (n: number) => plain ? n.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : fmtNum(n);
  const [stored, setAll] = useModel(def.store, def.seed), [live, bump] = useState(0);
  useEffect(() => { if (!def.derive) return; const r = () => bump(x => x + 1); window.addEventListener('purchase-change', r); return () => window.removeEventListener('purchase-change', r) }, [def]);
  const all = useMemo(() => def.derive ? def.derive(stored) : stored, [stored, def, live]);
  const initGroup = def.group ? (Array.isArray(def.group) ? def.group : [def.group]) : [];
  useEffect(() => { const f = (e: Event) => { setQ((e as CustomEvent<string>).detail); setChip(''); setGroup([]) }; window.addEventListener('inv-find', f); return () => window.removeEventListener('inv-find', f) }, []);
  const [q, setQ] = useState(''), [chip, setChip] = useState(''), [group, setGroup] = useState<string[]>(initGroup), [sel, setSel] = useState<Set<string>>(new Set()), [open, setOpen] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set()), [shown, setShown] = useState<Record<string, number>>({}), [page, setPage] = useState(0);
  const cols = def.cols.filter(c => !c.form), stateCol = def.cols.find(c => c.t === 'state'), numCols = def.cols.filter(c => c.t === 'num' && !c.ro);
  const groupable = def.cols.filter(c => c.t === 'sel' || c.t === 'state' || c.t === 'job' || ['job', 'product', 'rack', 'location', 'vendor', 'route', 'category', 'customer', 'from', 'to', 'color', 'system', 'qc'].includes(c.k));
  const label = (k: string) => plain && k === 'product' ? 'Part Number' : def.cols.find(c => c.k === k)?.l ?? k;
  const base = useMemo(() => all.filter(r => !def.filter || def.filter(r)), [all, def]);
  const rows = useMemo(() => { const s = q.toLowerCase(); return base.filter(r => (!chip || String(r[stateCol?.k ?? '']) === chip) && (!s || def.cols.some(c => String(r[c.k] ?? '').toLowerCase().includes(s)))) }, [base, q, chip, def, stateCol]);
  // Rows a page works out live (frames from MOs) are saved the first time someone changes one.
  const withShown = (rs: Rec[], ids: Set<string>) => { const have = new Set(rs.map(r => r.id)); return [...rs, ...all.filter(r => ids.has(r.id) && !have.has(r.id))] };
  const save = (id: string, patch: Partial<Rec>) => setAll(rs => withShown(rs, new Set([id])).map(r => r.id === id ? { ...r, ...patch } as Rec : r));
  const add = () => { const r = { id: `${def.store}-${Date.now()}`, ...Object.fromEntries(def.cols.map(c => [c.k, c.t === 'num' ? 0 : c.t === 'bool' ? false : ''])), ...(def.defaults?.(all) ?? {}) } as Rec; setAll(rs => [r, ...rs]); setOpen(r.id) };
  const dup = (ids: string[]) => { const copies = all.filter(r => ids.includes(r.id)).map((r, i) => ({ ...r, id: `${def.store}-${Date.now()}${i}`, name: r.name ? `${r.name} (copy)` : r.name } as Rec)); setAll(rs => [...copies, ...rs]); notify(`${copies.length} copied`) };
  const del = (ids: string[]) => { const gone = new Set(ids); setAll(rs => rs.filter(r => !gone.has(r.id))); setSel(new Set()); setOpen(o => (o && gone.has(o) ? null : o)); notify(`${ids.length} removed. Ctrl+Z to undo.`) };
  const runAct = async (a: Act, picked: Rec[]) => {
    const list = picked.filter(r => !a.show || a.show(r));
    if (!list.length) { notify(`${a.label}: nothing to change`); return }
    const answer = a.ask ? await ask(a.ask(list)) : '';
    if (answer === null) return;
    const ids = new Set(list.map(r => r.id));
    // Run on what the page shows (live stage), then save it.
    const shown = new Map(list.map(r => [r.id, r]));
    setAll(rs => withShown(rs, ids).map(r => ids.has(r.id) ? { ...r, ...(shown.get(r.id) ?? {}), ...a.run(shown.get(r.id) ?? r, answer) } as Rec : r));
    notify(`${a.label}: ${list.length === 1 ? list[0][def.cols[0].k] : list.length}`);
  };
  const rec = open ? all.find(r => r.id === open) : undefined;
  const canImport = mainLists.some(d => d.store === def.store && !d.noNew), exportIt = () => openExport({ title: def.title, cols: def.cols.map(c => ({ k: c.k, l: label(c.k) })), shown: rows, all: rows.length < base.length ? base : undefined, selected: sel.size ? all.filter(r => sel.has(r.id)) : undefined });
  const counts = stateCol ? stateCol.o!.map(s => [s, base.filter(r => r[stateCol.k] === s).length] as const).filter(([, n]) => n) : [];
  const toggle = (k: string) => setExpanded(e => { const n = new Set(e); n.has(k) ? n.delete(k) : n.add(k); return n });
  const rowEl = (r: Rec, depth: number) => <tr key={r.id} className={open === r.id || sel.has(r.id) ? 'selected-row' : ''} onClick={() => setOpen(r.id)}>
    <td className="po-check" onClick={e => e.stopPropagation()}><input type="checkbox" checked={sel.has(r.id)} onChange={() => setSel(s => { const n = new Set(s); n.has(r.id) ? n.delete(r.id) : n.add(r.id); return n })} /></td>
    {photos && <td className="pp-cell"><ProductPhoto code={String(r.code || r.name)} /></td>}{cols.map((c, i) => <td key={c.k} style={i === 0 && depth && !plain ? { paddingLeft: 12 + depth * 18 } : undefined}>{plain && c.t === 'num' ? <span className="oi-feet">{num(Number(r[c.k]) || 0)}</span> : cell(c, r[c.k], i === 0)}</td>)}</tr>;
  // Odoo-style nested groups: each level shows "value (count)" and the sum of every number column.
  const renderLevel = (list: Rec[], level: number, path: string): ReactNode[] => {
    if (level >= group.length) { const lim = shown[path] ?? PAGE; return [...list.slice(0, lim).map(r => rowEl(r, level)), ...(list.length > lim ? [<tr key={path + '#more'}><td colSpan={def.cols.length + 1} style={{ paddingLeft: 12 + level * 18 }}><button className="po-link" onClick={() => setShown(s => ({ ...s, [path]: lim + PAGE * 4 }))}>Load {Math.min(PAGE * 4, list.length - lim)} more ({list.length - lim} left)</button></td></tr>] : [])] }
    const k = group[level], buckets = new Map<string, Rec[]>();
    list.forEach(r => { const v = String(r[k] === '' || r[k] === undefined || r[k] === false ? 'None' : r[k]); (buckets.get(v) ?? buckets.set(v, []).get(v)!).push(r) });
    return [...buckets.entries()].sort((a, b) => Number(a[0] === 'None') - Number(b[0] === 'None') || a[0].localeCompare(b[0], undefined, { numeric: true })).flatMap(([v, items]) => {
      const key = `${path}/${v}`, isOpen = expanded.has(key);
      return [<tr key={key} className="po-group oi-group" onClick={() => toggle(key)}>{!plain && <td className="po-check" />}{photos && <td />}<td colSpan={Math.max(1, cols.findIndex(c => numCols.includes(c))) + (plain ? 1 : 0)} style={{ paddingLeft: 8 + level * 18 }}><strong>{isOpen ? '▾' : '▸'} {v} ({plain ? items.length : items.length.toLocaleString()})</strong></td>
        {cols.slice(Math.max(1, cols.findIndex(c => numCols.includes(c)))).map(c => <td key={c.k} className="oi-sum">{numCols.includes(c) ? num(items.reduce((a, r) => a + (Number(r[c.k]) || 0), 0)) : ''}</td>)}</tr>,
        ...(isOpen ? renderLevel(items, level + 1, key) : [])];
    });
  };
  const flatPage = rows.slice(page * PAGE, page * PAGE + PAGE), pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const visible = group.length ? rows : flatPage, allSel = visible.length > 0 && visible.every(r => sel.has(r.id));
  const groupCount = group.length ? new Set(rows.map(r => String(r[group[0]] || 'None'))).size : 0;
  return <div className={`page${plain ? ' oi-plain' : ''}`}>{!plain && <PageHead eyebrow="Inventory" title={title ?? def.title} subtitle={def.sub} actions={<>{canImport && <Button secondary onClick={() => openImport(`inv.${def.store}`)}>Import</Button>}<Button secondary onClick={exportIt}>Export</Button>{!def.noNew && <Button icon="plus" onClick={add}>New</Button>}</>} />}
    <div className="mo-filters">
      {plain && <><Button onClick={add}>New</Button><h1 title={def.sub}>{title ?? def.title}</h1></>}
      <div className="oi-search"><Icon name="search" size={15} />{group.length > 0 && <span className="oi-facet" title="Group by"><b>≡</b>{group.map(label).join(' > ')}<button onClick={() => { setGroup([]); setPage(0) }} aria-label="Remove grouping">×</button></span>}<input value={q} onChange={e => { setQ(e.target.value); setPage(0) }} placeholder="Search..." /></div>
      {groupable.length > 0 && <label className="prod-field"><span>Add group</span><select value="" onChange={e => { if (e.target.value) setGroup(g => [...g.filter(x => x !== e.target.value), e.target.value]); setExpanded(new Set()) }}><option value="">Group by…</option>{groupable.map(c => <option key={c.k} value={c.k}>{c.l}</option>)}</select></label>}
      {counts.length > 1 && <div className="oi-chips"><button className={!chip ? 'active' : ''} onClick={() => setChip('')}>All <b>{base.length.toLocaleString()}</b></button>{counts.map(([s, n]) => <button key={s} className={chip === s ? 'active' : ''} onClick={() => setChip(chip === s ? '' : s)}>{s} <b>{n.toLocaleString()}</b></button>)}</div>}
      <span className="spacer" />
      {plain && <>{canImport && <Button secondary onClick={() => openImport(`inv.${def.store}`)}>Import</Button>}<Button secondary onClick={exportIt}>Export</Button></>}
      {group.length ? <span className="record-count">{plain ? `${groupCount ? 1 : 0}-${groupCount} / ${groupCount}` : `${rows.length.toLocaleString()} records`}</span> : <span className="oi-pager"><span className="record-count">{rows.length ? page * PAGE + 1 : 0}-{Math.min(rows.length, (page + 1) * PAGE)} / {rows.length.toLocaleString()}</span><button className="square-button" disabled={page === 0} onClick={() => setPage(p => p - 1)} aria-label="Previous page">‹</button><button className="square-button" disabled={page >= pages - 1} onClick={() => setPage(p => p + 1)} aria-label="Next page">›</button></span>}
    </div>
    {sel.size > 0 && <div className="po-bulk"><strong>{sel.size} selected</strong>{def.acts?.filter(a => !a.label.startsWith('Cut')).map(a => <Button key={a.label} secondary onClick={() => runAct(a, all.filter(r => sel.has(r.id)))}>{a.label}</Button>)}<Button secondary onClick={() => dup([...sel])}>Duplicate</Button><Button secondary onClick={exportIt}>Export</Button><Button secondary onClick={() => del([...sel])}>Delete</Button><button className="po-link" onClick={() => setSel(new Set())}>Clear</button></div>}
    <div className={`inventory-record-layout ${rec ? 'with-detail' : ''}`}>
      <section className="table-panel"><div className="table-wrap"><table><thead><tr><th className="po-check"><input type="checkbox" checked={allSel} onChange={() => setSel(allSel ? new Set() : new Set(visible.map(r => r.id)))} aria-label="Select all" /></th>{photos && <th className="pp-cell">Photo</th>}{cols.map(c => <th key={c.k} className={c.t === 'num' ? 'oi-num' : undefined}>{c.l}</th>)}</tr></thead>
        <tbody>{group.length ? renderLevel(rows, 0, '') : flatPage.map(r => rowEl(r, 0))}
        {rows.length === 0 && <tr><td colSpan={cols.length + 1} className="po-empty">{def.empty ?? 'Nothing here for this filter.'} {!def.noNew && <button className="po-link" onClick={add}>Create one</button>}</td></tr>}</tbody></table></div></section>
      {rec && <aside className="inventory-record-detail oi-form"><header><div><small>{def.title.toUpperCase()}</small><h2>{String(rec[def.cols[0].k] || 'New')}</h2></div><button onClick={() => setOpen(null)} aria-label="Close"><Icon name="close" /></button></header>
        {def.acts && <div className="oi-acts">{def.acts.filter(a => !a.show || a.show(rec)).map(a => <Button key={a.label} secondary onClick={() => runAct(a, [rec])}>{a.label}</Button>)}</div>}
        <div className="oi-fields">{def.cols.map(c => <label key={c.k}><span>{c.l}</span>{editor(c, rec[c.k], v => save(rec.id, { [c.k]: v }))}</label>)}</div>
        <div className="record-actions"><Button secondary onClick={() => dup([rec.id])}>Duplicate</Button><Button secondary onClick={() => del([rec.id])}>Delete</Button></div></aside>}
    </div>{footer}</div>;
}
function cell(c: Col, v: Rec[string] | undefined, first: boolean): ReactNode {
  if (c.t === 'bool') return v ? '✓' : '';
  if (c.t === 'state') return v ? <Status>{String(v)}</Status> : '';
  if (c.t === 'job') return v ? <strong><JobPeek number={String(v)} /></strong> : '';
  if (c.t === 'num') return <span className="tabular">{typeof v === 'number' ? Math.round(v * 100) / 100 : v}</span>;
  return first ? <strong>{String(v ?? '')}</strong> : String(v ?? '');
}
function editor(c: Col, v: Rec[string] | undefined, set: (v: string | number | boolean) => void): ReactNode {
  if (c.ro) return <strong>{String(v ?? '')}</strong>;
  if (c.t === 'bool') return <input type="checkbox" checked={!!v} onChange={e => set(e.target.checked)} />;
  if ((c.t === 'sel' || c.t === 'state') && c.o) return <select value={String(v ?? '')} onChange={e => set(e.target.value)}>{[...new Set([...c.o, String(v ?? '')])].map(o => <option key={o} value={o}>{o || '—'}</option>)}</select>;
  if (c.t === 'job') return <><input list="oi-jobs" value={String(v ?? '')} onChange={e => set(e.target.value.toUpperCase())} /><datalist id="oi-jobs">{J.map(j => <option key={j} value={j} />)}</datalist></>;
  if (c.t === 'num') return <input type="number" step="any" value={Number(v ?? 0)} onChange={e => set(Number(e.target.value) || 0)} />;
  if (c.t === 'date') return <input type="date" value={String(v ?? '')} onChange={e => set(e.target.value)} />;
  return <input value={String(v ?? '')} onChange={e => set(e.target.value)} />;
}

/* ---------- Overview: Odoo's operation-type cards ---------- */
export function OdooOverview({ onView }: { onView: (v: string) => void }) {
  const tr = read<Transfer[]>('inventory.transfers.v1', seedTransfers), now = new Date().toISOString().slice(0, 16);
  const card = (name: string, code: string, type: Transfer['type'] | 'mo', view: string) => { const list = type === 'mo' ? [] : tr.filter(t => t.type === type && t.state !== 'done' && t.state !== 'cancel'); const ready = list.filter(t => t.state === 'ready').length, waiting = list.filter(t => t.state === 'waiting').length, late = list.filter(t => t.scheduled < now).length;
    return <section className="oi-op" key={code}><header><div><strong>{name}</strong><small>1ST Choice Glass Indian Trail Warehouse</small></div><span>{code}</span></header>
      <div className="oi-op-body"><Button onClick={() => onView(view)}>{type === 'mo' ? 'Open manufacturing' : `${ready} To Process`}</Button>{type !== 'mo' && <ul><li><button onClick={() => onView(view)}>Waiting <b>{waiting}</b></button></li><li><button onClick={() => onView(view)} className={late ? 'po-late' : ''}>Late <b>{late}</b></button></li></ul>}</div></section> };
  return <div className="page"><PageHead eyebrow="Inventory" title="Inventory Overview" subtitle="One card per operation type, like Odoo. Click to work it." />
    <div className="oi-ops">{card('Receipts', 'IN', 'receipt', 'receipts')}{card('Internal Transfers', 'INT', 'internal', 'internal')}{card('Delivery Orders', 'OUT', 'delivery', 'deliveries')}{card('Manufacturing', 'MO', 'mo', 'manufacturings')}</div></div>;
}

/* ---------- Job Tracking wizards ---------- */
/** Correct Received Quantity: fix how many full sticks of a part / job / rack were received. */
export function CorrectQty() {
  const [sticks, setSticks] = useModel('sticks', D.sticks);
  const jobList = useMemo(() => [...new Set(sticks.map(s => String(s.job)).filter(Boolean))].sort(), [sticks]);
  const [f, setF] = useState({ product: String(sticks[0]?.product ?? ''), job: String(sticks[0]?.job ?? ''), rack: String(sticks[0]?.rack ?? 'HQ/Pit Zone'), count: '' });
  const match = sticks.filter(s => s.product === f.product && s.job === f.job && s.rack === f.rack && s.state === 'Full'), want = f.count === '' ? null : Math.max(0, Number(f.count));
  const apply = () => { if (want === null) return; const diff = want - match.length;
    if (diff > 0) { const start = Math.max(35429, ...sticks.map(s => Number(String(s.name).slice(4)) || 0)); setSticks(rs => [...Array.from({ length: diff }, (_, i) => ({ id: `stk-${Date.now()}-${i}`, name: `STK-${start + i + 1}`, barcode: '', is_drop: false, product: f.product, color: String(match[0]?.color ?? sticks.find(s => s.job === f.job)?.color ?? ''), system: String(match[0]?.system ?? 'Curtainwall'), job: f.job, procore: String(sticks.find(s => s.job === f.job)?.procore ?? ''), rack: f.rack, original: 24, remaining: 24, qc: 'Passed', state: 'Full', below: false } as Rec)), ...rs]) }
    if (diff < 0) { const drop = new Set(match.slice(0, -diff).map(s => s.id)); setSticks(rs => rs.filter(s => !drop.has(s.id))) }
    notify(diff ? `${f.product} ${f.job} at ${f.rack}: ${match.length} → ${want} sticks` : 'Already correct'); setF({ ...f, count: '' }) };
  const products = [...new Set(sticks.filter(s => s.job === f.job).map(s => String(s.product)))].sort(), rackList = [...new Set(['HQ/Pit Zone', 'HQ/QC Area', ...sticks.filter(s => s.job === f.job).map(s => String(s.rack))])].sort();
  return <div className="page"><PageHead eyebrow="Inventory" title="Correct Received Quantity" subtitle="When a count was wrong at receiving: set how many full sticks are really there." />
    <section className="table-panel oi-wizard"><div className="oi-fields">
      <label><span>Product</span><select value={f.product} onChange={e => setF({ ...f, product: e.target.value })}>{products.map(p => <option key={p}>{p}</option>)}</select></label>
      <label><span>Job</span><select value={f.job} onChange={e => setF({ ...f, job: e.target.value })}>{jobList.map(j => <option key={j}>{j}</option>)}</select></label>
      <label><span>Rack</span><select value={f.rack} onChange={e => setF({ ...f, rack: e.target.value })}>{rackList.map(p => <option key={p}>{p}</option>)}</select></label>
      <label><span>Sticks on record</span><strong>{match.length}</strong></label>
      <label><span>Correct count</span><input type="number" min={0} value={f.count} onChange={e => setF({ ...f, count: e.target.value })} placeholder={String(match.length)} /></label>
    </div><div className="record-actions"><Button icon="check" disabled={want === null} onClick={apply}>Apply correction</Button></div></section></div>;
}
/** Job Material Inventory Report: everything on hand for one job. */
export function JobReport() {
  const [sticks] = useModel('sticks', D.sticks), jobList = useMemo(() => [...new Set(sticks.map(s => String(s.job)).filter(Boolean))].sort(), [sticks]), [job, setJob] = useState(jobList[0] ?? '');
  const mine = sticks.filter(s => s.job === job && (s.state === 'Full' || s.state === 'Drop / Remnant'));
  const by = new Map<string, { product: string; color: string; full: number; drops: number; feet: number; racks: Set<string> }>();
  mine.forEach(s => { const k = `${s.product}|${s.color}`, x = by.get(k) ?? { product: String(s.product), color: String(s.color), full: 0, drops: 0, feet: 0, racks: new Set<string>() }; s.state === 'Full' ? x.full++ : x.drops++; x.feet += Number(s.remaining); x.racks.add(String(s.rack)); by.set(k, x) });
  const list = [...by.values()].sort((a, b) => a.product.localeCompare(b.product));
  return <div className="page"><PageHead eyebrow="Inventory" title="Job Material Inventory Report" subtitle="All material on hand for a job: full sticks, drops, total feet and where it is." actions={<Button secondary onClick={() => window.print()}>Print</Button>} />
    <div className="mo-filters"><label className="prod-field"><span>Job</span><select value={job} onChange={e => setJob(e.target.value)}>{jobList.map(j => <option key={j}>{j}</option>)}</select></label><span className="spacer" /><span className="record-count">{mine.length} sticks</span></div>
    <section className="table-panel"><div className="table-wrap"><table><thead><tr><th>Product</th><th>Color / Finish</th><th>Full sticks</th><th>Drops</th><th>Total feet</th><th>Racks</th></tr></thead><tbody>
      {list.map(x => <tr key={x.product + x.color}><td><strong>{x.product}</strong></td><td>{x.color}</td><td>{x.full}</td><td>{x.drops}</td><td>{Math.round(x.feet * 100) / 100}</td><td>{[...x.racks].join(', ')}</td></tr>)}
      {list.length === 0 && <tr><td colSpan={6} className="po-empty">No material on hand for this job.</td></tr>}</tbody></table></div></section>
    <p className="oi-foot">Need a stick moved or fixed? <button className="po-link" onClick={() => goTo('inventory:sticks')}>Open All Sticks</button></p></div>;
}

/* ---------- Inventory home: All Sticks, the list first like Odoo, everything else under it (user 12/2) ---------- */
export function SticksOverview({ onView }: { onView: (v: string) => void }) {
  const [sticks] = useModel('sticks', D.sticks), tr = read<Transfer[]>('inventory.transfers.v1', seedTransfers);
  const ft = (l: Rec[]) => Math.round(l.reduce((a, s) => a + Number(s.remaining), 0));
  const full = sticks.filter(s => s.state === 'Full' && !s.is_drop), drops = sticks.filter(s => s.is_drop && s.state === 'Drop / Remnant' && s.job), rem = sticks.filter(s => !s.job && (s.state === 'Full' || s.state === 'Drop / Remnant'));
  const qc = sticks.filter(s => s.rack === 'HQ/QC Area' && s.state !== 'Consumed' && s.state !== 'Scrapped'), failed = sticks.filter(s => s.qc === 'Failed' && s.state !== 'Consumed' && s.state !== 'Scrapped'), small = sticks.filter(s => s.is_drop && s.below && s.state !== 'Scrapped' && s.state !== 'Consumed');
  const tiles: [string, Rec[], string, string][] = [['Full sticks', full, 'sticks', ''], ['Drops on hand', drops, 'dropsonhand', ''], ['Remnant rack', rem, 'remnant', ''], ['In QC Area', qc, 'qcarea', qc.length ? 'warn' : ''], ['Failed QC', failed, 'failedqc', failed.length ? 'bad' : ''], ['Small drops to review', small, 'smalldrops', small.length ? 'warn' : '']];
  const open = (t: Transfer['type']) => tr.filter(t2 => t2.type === t && (t2.state === 'ready' || t2.state === 'waiting')).length;
  const footer = <div className="sx-wrap">
    <div className="sx-tiles">{tiles.map(([l, list, v, tone]) => <button key={v} className={`sx-tile ${tone}`} onClick={() => onView(v)}><span>{l}</span><b>{list.length.toLocaleString()}</b><small>{ft(list).toLocaleString()} ft</small></button>)}</div>
      <section className="sx-ops"><header><strong>Around the sticks</strong><small>Where material comes from and goes</small></header>
        {([['Receipts to process', open('receipt'), 'receipts'], ['Internal transfers', open('internal'), 'internal'], ['Manufacturing orders', null, 'manufacturings'], ['Correct a received count', null, 'correctqty'], ['Physical inventory (count a rack)', null, 'counts'], ['Job material report', null, 'jobreport'], ['Ready to ship', null, 'readyship']] as [string, number | null, string][]).map(([l, n, v]) => <button key={v} onClick={() => onView(v)}><span>{l}</span>{n !== null && <b>{n}</b>}<Icon name="arrow" size={13} /></button>)}
      </section></div>;
  return <OdooList def={{ ...DEFS.sticks, sub: 'Every full stick on hand, by rack and job. Inventory starts here.' }} title="All Sticks" footer={footer} />;
}

/* ---------- live pages that follow the truck loads and frames (12/4) ---------- */
const LL_STATE: Record<string, string> = { Planning: 'Draft', Loading: 'Draft', Loaded: 'Loaded', 'On the road': 'Sent', Delivered: 'Delivered' };
/** Load Lists = the Truck loads, in Odoo's columns and stages. */
function loadListsFromLoads(): Rec[] {
  return readLoads().map(l => { const j = jobs.find(x => x.id === l.jobId), total = l.lines.reduce((a, x) => a + x.qty, 0), loaded = l.lines.reduce((a, x) => a + x.loaded, 0), st = LL_STATE[l.status] ?? 'Draft';
    return { id: `ll-${l.id}`, name: l.ref, project: j ? `${j.number} - ${j.name}` : '', ship_date: l.date, state: st, loaded_by: l.driver, trailer: l.truck, lines: l.lines.length, total, loaded, delivered: st === 'Delivered' ? loaded : 0, sent_on: st === 'Sent' || st === 'Delivered' ? l.date : '', delivered_on: st === 'Delivered' ? l.date : '' } as Rec });
}
/** Ready to Ship = frames that passed QC (from Finished Frames) + the doors list. */
function readyFromFrames(rows: Rec[]): Rec[] {
  const frames = deriveFrames(applyDiff([], read<Diff>('inv1d.frames', emptyDiff()))).filter(f => ['QC', 'Stage for Delivery', 'Loaded', 'Delivered'].includes(String(f.state)));
  return [...frames.map(f => ({ id: `rs-${f.id}`, item_type: 'Frame', item: f.frame_number, job: f.job, stage: f.state, load_list: f.load_list, qty: f.qty, allocated: f.allocated, available: f.available, loaded: f.loaded, delivered: f.state === 'Delivered' ? f.qty : 0, system: f.system, qc_hold: false, notes: '', source: f.name } as Rec)), ...doorsReady()];
  void rows;
}
/** Doors from All Doors that are staged, on a truck or delivered. */
function doorsReady(): Rec[] {
  return applyDiff(D.doors, read<Diff>('inv1d.doors', emptyDiff())).filter(d => ['Stage for Delivery', 'Loaded', 'Delivered'].includes(String(d.state))).map(d => { const on = !!d.load_list || d.state !== 'Stage for Delivery';
    return { id: `rs-${d.id}`, item_type: 'Door', item: String(d.door_number || d.name), job: d.job, stage: d.state, load_list: d.load_list, qty: 1, allocated: on ? 1 : 0, available: on ? 0 : 1, loaded: d.state === 'Loaded' || d.state === 'Delivered' ? 1 : 0, delivered: d.state === 'Delivered' ? 1 : 0, system: 'Storefront', qc_hold: d.qc_hold, notes: d.qc_reason, source: d.name } as Rec });
}
