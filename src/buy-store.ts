// What Purchase knows about each item it orders: on hand, on order, reserved, min, max, vendor, pack size.
// Counts live in two lists people already use: Inventory > Supplies and Inventory > Replenishment.
// Nothing here orders or emails by itself. It works out what is low, and a person decides.
import * as D from './inv-odoo-data';
import type { Rec } from './inv-odoo-data';
import { seedTransfers, type Transfer } from './inventory-data';
import { jobs, moDetail, jobOf, seedMOs, type MO } from './production-data';
import { EXTRA_MO_KEY, readMOEdits } from './mo-store';
import { poSeed, vendorSeed, type PoLine, type PurchaseOrder, type Vendor } from './purchase-data';
import { applyDiff, emptyDiff, makeDiff, nowISO, todayISO, type Diff } from './Shared';
import { SUPPLY_KEY, seedSupplies, type Supply } from './supplies-data';
import { addDays, shortDay } from './today';

export const PO_KEY = 'purchase.orders.v1', VENDOR_KEY = 'purchase.vendors.v1', TR_KEY = 'inventory.transfers.v1', REPLENISH_KEY = 'inv1d.replenish';
const POSTED_KEY = 'purchase.posted.v1', ALERT_KEY = 'purchase.alerts.v1', LOG_KEY = 'purchase.itemlog.v1';
export function read<T>(k: string, f: T): T { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? f } catch { return f } }
export const stamp = () => new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const norm = (s: string) => s.trim().toLowerCase();
const put = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));
/** Bookkeeping the portal does itself isn't a step Ctrl+Z should stop on. */
function quietly(run: () => void) { const was = window.__liveWrite; window.__liveWrite = true; try { run() } finally { window.__liveWrite = was } }

export const readOrders = () => read<PurchaseOrder[]>(PO_KEY, poSeed);
export const readVendors = () => read<Vendor[]>(VENDOR_KEY, vendorSeed);
export const readTransfers = () => read<Transfer[]>(TR_KEY, seedTransfers);

/** What validated receipts brought in, per order line. */
export function receiptsIn(p: PurchaseOrder, all = readTransfers()): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(p.lines.map(l => [l.id, 0]));
  all.filter(t => t.origin === p.ref && t.type === 'receipt' && t.state === 'done').forEach(t => t.lines.forEach(tl => { const line = p.lines.find(x => tl.id.startsWith(`rc-${x.id}-`)); if (line) out[line.id] += tl.qty }));
  return out;
}

/* ---------- items ---------- */
export type BuyItem = {
  id: string; kind: 'supply' | 'stock'; name: string; part: string; vendor: string; unit: string; place: string;
  onHand: number; reserved: number; min: number; max?: number; pack?: number; moq?: number; lead?: number; used30?: number;
  /** Open quantity on confirmed orders, and the orders it's on. */
  onOrder: number; orders: string[];
  /** Drafts and RFQs that already have it. They don't count as ordered. */
  drafts: { ref: string; id: string; qty: number }[];
};
const stockRows = () => applyDiff(D.replenish, read<Diff>(REPLENISH_KEY, emptyDiff()));
export const readSupplies = () => read<Supply[]>(SUPPLY_KEY, seedSupplies);
const opt = (v: unknown) => (v === undefined || v === '' || v === null ? undefined : Number(v));

/** Which item an order line is for. Lines bought for a job go to that job, so only lines tied to the item (or with no job) count. */
const lineIs = (p: PurchaseOrder, l: PoLine, i: { id: string; name: string; part: string }) => l.item ? l.item === i.id : !p.job && [i.name, i.part].some(n => n && norm(n) === norm(l.product));

export function buyItems(orders = readOrders()): BuyItem[] {
  const base: BuyItem[] = [
    ...readSupplies().map((s): BuyItem => ({ id: s.id, kind: 'supply', name: s.name, part: s.part ?? '', vendor: s.vendor, unit: s.unit, place: s.location, onHand: s.onHand, reserved: s.reserved ?? 0, min: s.min, max: opt(s.max), pack: opt(s.pack), moq: opt(s.moq), lead: opt(s.lead), used30: s.used30, onOrder: 0, orders: [], drafts: [] })),
    ...stockRows().filter(r => r.route !== 'Manufacture').map((r): BuyItem => ({ id: r.id, kind: 'stock', name: String(r.product), part: String(r.part ?? ''), vendor: String(r.vendor ?? ''), unit: String(r.unit ?? 'sticks'), place: String(r.location ?? ''), onHand: Number(r.on_hand) || 0, reserved: Number(r.reserved) || 0, min: Number(r.min) || 0, max: opt(r.max), pack: opt(r.pack), moq: opt(r.moq), lead: opt(r.lead), onOrder: 0, orders: [], drafts: [] })),
  ];
  const trs = readTransfers();
  orders.filter(p => p.state !== 'cancel').forEach(p => { const got = p.state === 'purchase' ? receiptsIn(p, trs) : {}; p.lines.forEach(l => {
    const i = base.find(x => lineIs(p, l, x)); if (!i) return;
    if (p.state === 'purchase') { const open = Math.max(0, l.qty - l.received - (got[l.id] ?? 0)); if (open) { i.onOrder += open; if (!i.orders.includes(p.ref)) i.orders.push(p.ref) } }
    else i.drafts.push({ ref: p.ref, id: p.id, qty: l.qty });
  }) });
  return base;
}
/** On hand + on order - reserved. Low means this is at or below the minimum. */
export const left = (i: BuyItem) => i.onHand + i.onOrder - i.reserved;
export const isLow = (i: BuyItem) => i.min > 0 && left(i) <= i.min;
const leadOf = (i: BuyItem, vendors: Vendor[]) => i.lead ?? vendors.find(v => v.name === i.vendor)?.leadDays;
/** Fill up to the max (twice the min when no max is set), at least the vendor's minimum order, in whole packs. */
export function suggest(i: BuyItem): number {
  const need = Math.max((i.max || i.min * 2) - left(i), 1, i.moq ?? 0);
  return i.pack && i.pack > 1 ? Math.ceil(need / i.pack) * i.pack : Math.ceil(need);
}
export function whyLow(i: BuyItem): string {
  const parts = [`${i.onHand} on hand`]; if (i.onOrder) parts.push(`+ ${i.onOrder} on order`); if (i.reserved) parts.push(`- ${i.reserved} reserved`);
  return `${parts.join(' ')}${parts.length > 1 ? ` = ${left(i)}` : ''}, minimum ${i.min}`;
}
/** Not low yet, but a new order may not get here in time, or it's within a quarter of the minimum. */
export function whySoon(i: BuyItem, vendors = readVendors()): string | undefined {
  if (!i.min || isLow(i)) return undefined;
  const lead = leadOf(i, vendors), perDay = (i.used30 ?? 0) / 30, days = perDay ? Math.floor((left(i) - i.min) / perDay) : Infinity;
  if (lead && days <= lead) return `Reaches its minimum in about ${days} ${days === 1 ? 'day' : 'days'}; lead time is ${lead}`;
  return left(i) <= i.min * 1.25 ? `Close to minimum: ${left(i)} left, minimum ${i.min}` : undefined;
}

/* ---------- change an item ---------- */
export type ItemPatch = Partial<Pick<BuyItem, 'name' | 'part' | 'vendor' | 'unit' | 'place' | 'onHand' | 'reserved' | 'min' | 'max' | 'pack' | 'moq' | 'lead'>>;
const STOCK_KEYS: Partial<Record<keyof ItemPatch, string>> = { name: 'product', onHand: 'on_hand', place: 'location' };
const told = (...names: string[]) => names.forEach(n => window.dispatchEvent(new Event(n)));
export type ItemLog = { item: string; at: string; who: string; text: string };
export const itemLog = (id: string) => read<ItemLog[]>(LOG_KEY, []).filter(x => x.item === id);
export const logItem = (item: string, text: string, who = 'Anthony') => quietly(() => put(LOG_KEY, [{ item, at: stamp(), who, text }, ...read<ItemLog[]>(LOG_KEY, [])].slice(0, 500)));
function patchAll(patches: Map<string, ItemPatch>) {
  const sup = readSupplies();
  if (sup.some(s => patches.has(s.id))) put(SUPPLY_KEY, sup.map(s => { const p = patches.get(s.id); if (!p) return s; const { place, ...rest } = p; return { ...s, ...rest, ...(place === undefined ? {} : { location: place }) } }));
  const rows = stockRows();
  if (rows.some(r => patches.has(r.id))) { put(REPLENISH_KEY, makeDiff(D.replenish, rows.map(r => { const p = patches.get(r.id); return p ? { ...r, ...Object.fromEntries(Object.entries(p).map(([k, v]) => [STOCK_KEYS[k as keyof ItemPatch] ?? k, v ?? ''])) } as Rec : r }))); told('inv1-change') }
}
export function setItem(i: BuyItem, patch: ItemPatch) {
  patchAll(new Map([[i.id, patch]]));
  logItem(i.id, Object.entries(patch).map(([k, v]) => `${({ onHand: 'On hand', moq: 'Minimum order', pack: 'Pack size', lead: 'Lead time', place: 'Location', part: 'Part #' } as Record<string, string>)[k] ?? k[0].toUpperCase() + k.slice(1)}: ${String(i[k as keyof BuyItem] ?? '') || 'empty'} → ${String(v ?? '') || 'empty'}`).join('; '));
  told('purchase-change');
}
export function addSupply(): string { const id = `s${Date.now()}`; put(SUPPLY_KEY, [{ id, name: 'New item', category: 'Shop', location: '', unit: 'ea', onHand: 0, min: 0, vendor: '', used30: 0 }, ...readSupplies()]); logItem(id, 'Item added.'); told('purchase-change'); return id }
export function removeItem(i: BuyItem) {
  if (i.kind === 'supply') put(SUPPLY_KEY, readSupplies().filter(s => s.id !== i.id)); else { put(REPLENISH_KEY, makeDiff(D.replenish, stockRows().filter(r => r.id !== i.id))); told('inv1-change') }
  told('purchase-change');
}
/** Saves a whole imported list. Rows the portal doesn't know become supplies. */
export function saveItems(rows: ({ id: string } & ItemPatch)[]) {
  const ids = new Set(rows.map(r => r.id)), sup = readSupplies(), stock = stockRows(), known = new Set([...sup, ...stock].map(x => x.id));
  const num = (v: unknown) => (v === '' || v === undefined ? undefined : Number(v));
  const clean = (r: { id: string } & ItemPatch): ItemPatch => ({ name: r.name, part: r.part ?? '', vendor: r.vendor ?? '', unit: r.unit ?? '', place: r.place ?? '', onHand: Number(r.onHand) || 0, reserved: Number(r.reserved) || 0, min: Number(r.min) || 0, max: num(r.max), pack: num(r.pack), moq: num(r.moq), lead: num(r.lead) });
  const fresh = rows.filter(r => !known.has(r.id)).map((r): Supply => { const { place, name, ...c } = clean(r); return { id: r.id, category: 'Shop', used30: 0, ...c, name: name!, location: place! } as Supply });
  if (fresh.length || sup.some(s => !ids.has(s.id))) put(SUPPLY_KEY, [...fresh, ...sup.filter(s => ids.has(s.id))]);
  if (stock.some(r => r.route !== 'Manufacture' && !ids.has(r.id))) put(REPLENISH_KEY, makeDiff(D.replenish, stock.filter(r => r.route === 'Manufacture' || ids.has(r.id))));
  // Only real differences are saved, so an empty cell doesn't turn into a 0.
  const now = new Map(buyItems([]).map(i => [i.id, i])), patches = new Map<string, ItemPatch>();
  rows.forEach(r => { const i = now.get(r.id); if (!i || !known.has(r.id)) return; const p = Object.fromEntries(Object.entries(clean(r)).filter(([k, v]) => String(v ?? '') !== String(i[k as keyof BuyItem] ?? ''))) as ItemPatch; if (Object.keys(p).length) patches.set(r.id, p) });
  patchAll(patches); told('inv1-change', 'purchase-change');
}

/** Receiving an order adds to the item's count. If a receipt is undone, the count goes back down. */
export function postReceipts() {
  const posted = read<Record<string, number>>(POSTED_KEY, {}), orders = readOrders(), trs = readTransfers(), add = new Map<string, { n: number; refs: string[] }>(), next = { ...posted };
  const items = buyItems([]);
  orders.forEach(p => { const got = receiptsIn(p, trs); p.lines.forEach(l => { const n = got[l.id] - (posted[l.id] ?? 0); if (!n) return; const i = items.find(x => lineIs(p, l, x)); if (!i) return; next[l.id] = got[l.id]; const a = add.get(i.id) ?? { n: 0, refs: [] }; a.n += n; a.refs.push(p.ref); add.set(i.id, a) }) });
  if (!add.size) return;
  quietly(() => { put(POSTED_KEY, next); patchAll(new Map([...add].map(([id, a]) => [id, { onHand: Math.max(0, items.find(i => i.id === id)!.onHand + a.n) }]))) });
  add.forEach((a, id) => logItem(id, `${a.n > 0 ? `Received ${a.n}` : `${-a.n} taken back`} on ${a.refs.join(', ')}. On hand updated.`, 'Portal'));
  told('purchase-change');
}

/* ---------- orders ---------- */
export const lineFor = (i: BuyItem, qty: number): PoLine => ({ id: `pl${Date.now()}${Math.floor(Math.random() * 1e4)}`, item: i.id, product: i.part || i.name, description: i.name, color: '', length: i.unit === 'sticks' ? 24 : 0, system: readOrders().flatMap(o => o.lines).find(l => l.item !== i.id && norm(l.product) === norm(i.part || i.name))?.system ?? (i.unit !== 'sticks' ? 'Other' : /^451|^YES/.test(i.name) ? 'Storefront' : 'Curtain wall'), qty, received: 0, unit: i.unit });
export function newOrder(vendor: string, lines: PoLine[], text: string): PurchaseOrder {
  const all = readOrders(), num = Math.max(239, ...all.map(o => Number(o.ref.slice(1)) || 0)) + 1, lead = readVendors().find(v => v.name === vendor)?.leadDays, now = nowISO();
  const p: PurchaseOrder = { id: `po-${Date.now()}-${num}`, ref: `P${String(num).padStart(5, '0')}`, vendor, vendorRef: '', job: '', buyer: 'Shipping Receiving', state: 'draft', ordered: now, expected: lead ? `${addDays(todayISO(), lead)}T08:00` : now, deliverTo: 'HQ/Pit Zone', notes: '', lines, log: [{ at: stamp(), who: 'Anthony', text }] };
  put(PO_KEY, [p, ...all]); told('purchase-change'); return p;
}
/** The vendor's open general draft (no job on it), newest first. */
export const draftOf = (vendor: string) => readOrders().find(p => p.vendor === vendor && p.state === 'draft' && !p.job);
/** Puts items on the vendor's draft, or starts one. Anything already on a draft is left alone. */
export function draftItems(vendor: string, picks: { item: BuyItem; qty: number }[]): PurchaseOrder {
  const fresh = picks.filter(x => !x.item.drafts.length), text = `From Needs ordering: ${fresh.map(x => `${x.qty} ${x.item.name}`).join(', ')}.`, old = draftOf(vendor);
  if (!old) return newOrder(vendor, fresh.map(x => lineFor(x.item, x.qty)), text);
  if (!fresh.length) return old;
  const next = { ...old, lines: [...old.lines, ...fresh.map(x => lineFor(x.item, x.qty))], log: [{ at: stamp(), who: 'Anthony', text }, ...old.log] };
  put(PO_KEY, readOrders().map(p => p.id === old.id ? next : p)); told('purchase-change'); return next;
}
/** What an alert opens: the vendor's draft if there is one, or a new one with everything that's low. */
export function openVendorDraft(vendor: string): boolean {
  const low = buyItems().filter(i => i.vendor === vendor && isLow(i)), has = low.find(i => i.drafts.length)?.drafts[0].id;
  const id = has ?? (draftOf(vendor)?.id || (low.length ? draftItems(vendor, low.map(item => ({ item, qty: suggest(item) }))).id : ''));
  if (id) localStorage.setItem('purchase.selected', id);
  return !!id;
}

/* ---------- while you're ordering from this vendor ---------- */
export type Also = { key: string; name: string; qty: number; unit: string; why: string[]; rank: number; line: Omit<PoLine, 'id' | 'received'> };
const allMOs = (): MO[] => { const edits = readMOEdits(); return [...read<MO[]>(EXTRA_MO_KEY, []), ...seedMOs].map(m => ({ ...m, ...edits[m.id] })) };
let sticksOnHand: Map<string, number> | null = null;
/** Full sticks of a part already here for a job (the real Odoo list, plus changes made in the portal). */
function sticksFor(job: string, part: string) {
  if (!sticksOnHand) { sticksOnHand = new Map(); applyDiff(D.sticks, read<Diff>('inv1d.sticks', emptyDiff())).forEach(s => { if (s.state !== 'Full' || s.is_drop) return; const j = /[LS]\d{5}/.exec(`${s.job} ${s.procore}`)?.[0]; if (j) { const k = `${j}|${norm(String(s.product))}`; sticksOnHand!.set(k, (sticksOnHand!.get(k) ?? 0) + 1) } }); setTimeout(() => { sticksOnHand = null }, 30000) }
  return sticksOnHand.get(`${job}|${norm(part)}`) ?? 0;
}
export function alsoOrder(p: PurchaseOrder, orders = readOrders()): Also[] {
  const vendors = readVendors(), out = new Map<string, Also>(), on = new Set(p.lines.flatMap(l => [norm(l.product), l.item ?? '']).filter(Boolean));
  const past = orders.filter(o => o.vendor === p.vendor && o.id !== p.id && o.state === 'purchase');
  const add = (key: string, rank: number, why: string, make: () => Omit<Also, 'key' | 'why' | 'rank'>) => { const x = out.get(key); if (x) { if (!x.why.includes(why)) x.why.push(why); x.rank = Math.min(x.rank, rank); return } out.set(key, { key, rank, why: [why], ...make() }) };
  const items = buyItems(orders).filter(i => i.vendor === p.vendor && !on.has(i.id) && !on.has(norm(i.name)) && !(i.part && on.has(norm(i.part))));
  const fromItem = (i: BuyItem) => () => { const { id: _id, received: _r, ...line } = lineFor(i, suggest(i)); return { name: i.name, qty: line.qty, unit: i.unit, line } };
  items.forEach(i => { const soon = whySoon(i, vendors), also = i.drafts.length ? `. Already on ${i.drafts.map(d => d.ref).join(', ')}` : ''; if (isLow(i)) add(norm(i.part || i.name), 1, `Low: ${whyLow(i)}${also}`, fromItem(i)); else if (soon) add(norm(i.part || i.name), 2, soon + also, fromItem(i)) });
  // Needed by manufacturing orders that haven't started, less what's on hand and still coming for that job.
  const sold = new Set(past.flatMap(o => o.lines.map(l => norm(l.product)))); buyItems(orders).filter(i => i.vendor === p.vendor).forEach(i => sold.add(norm(i.part || i.name)));
  const needs = new Map<string, { job: string; part: string; desc: string; color: string; qty: number; mos: string[]; due: string }>();
  allMOs().filter(m => ['draft', 'confirmed', 'planned'].includes(m.state)).forEach(m => { const j = jobOf(m.jobId); if (p.job && j.number !== p.job) return; moDetail(m).components.forEach(c => { if (!sold.has(norm(c.code)) || on.has(norm(c.code))) return; const k = `${j.number}|${norm(c.code)}`, n = needs.get(k) ?? { job: j.number, part: c.code, desc: c.description, color: j.color, qty: 0, mos: [], due: m.due }; n.qty += c.qty; if (!n.mos.includes(m.ref)) n.mos.push(m.ref); if (m.due < n.due) n.due = m.due; needs.set(k, n) }) });
  needs.forEach(n => { const here = sticksFor(n.job, n.part), coming = orders.filter(o => o.job === n.job && o.state === 'purchase').reduce((a, o) => { const got = receiptsIn(o); return a + o.lines.filter(l => norm(l.product) === norm(n.part)).reduce((b, l) => b + Math.max(0, l.qty - l.received - (got[l.id] ?? 0)), 0) }, 0), short = n.qty - here - coming;
    if (short > 0) add(`${norm(n.part)}|${n.job}`, 3, `${n.job} needs ${n.qty} for ${n.mos.join(', ')}, due ${shortDay(n.due)}. ${here} on hand for the job${coming ? `, ${coming} coming` : ''}`, () => ({ name: `${n.part}, ${n.color}`, qty: short, unit: 'sticks', line: { product: n.part, description: n.desc, color: n.color, length: 24, system: n.part.startsWith('451') ? 'Storefront' : 'Curtain wall', qty: short, unit: 'sticks' } })) });
  // Bought together with something on this order at least twice before.
  const mine = new Set(p.lines.map(l => norm(l.product))), times = new Map<string, { n: number; last: PoLine; withPart: string }>();
  past.forEach(o => { const hit = o.lines.find(l => mine.has(norm(l.product))); if (hit) new Map(o.lines.map(l => [norm(l.product), l])).forEach((l, k) => { if (on.has(k)) return; const t = times.get(k); times.set(k, { n: (t?.n ?? 0) + 1, last: t?.last ?? l, withPart: hit.product }) }) });
  times.forEach((t, k) => { if (t.n >= 2) add(k, 4, `Ordered with ${t.withPart} ${t.n} times before. Last time: ${t.last.qty} ${t.last.unit}`, () => ({ name: t.last.description === t.last.product ? t.last.product : `${t.last.product}, ${t.last.description}`, qty: t.last.qty, unit: t.last.unit, line: { product: t.last.product, description: t.last.description, color: jobColor(p.job), length: t.last.length, system: t.last.system, qty: t.last.qty, unit: t.last.unit, item: t.last.item } })) });
  return [...out.values()].sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
}
const jobColor = (num: string) => jobs.find(j => j.number === num)?.color ?? '';

/* ---------- alerts: one per vendor ---------- */
export type VendorAlert = { snooze?: string; who?: string; told?: string };
type Alerts = { vendors: Record<string, VendorAlert>; summary: boolean; last?: string };
export const readAlerts = () => read<Alerts>(ALERT_KEY, { vendors: {}, summary: true });
export function setAlert(vendor: string, patch: VendorAlert) { const a = readAlerts(); put(ALERT_KEY, { ...a, vendors: { ...a.vendors, [vendor]: { ...a.vendors[vendor], ...patch } } }); told('purchase-change') }
export const setSummary = (on: boolean) => { put(ALERT_KEY, { ...readAlerts(), summary: on }); told('purchase-change') };
export const snoozed = (a?: VendorAlert) => !!a?.snooze && a.snooze > todayISO();
const notice = (target: string, detail?: { title: string; body: string; quiet?: boolean }) => window.dispatchEvent(new CustomEvent(detail ? 'portal-notice' : 'portal-notice-clear', { detail: { ...detail, target, replace: true } }));
/** Keeps the bell in step: a vendor's alert appears when something gets low, and goes when it's ordered, restocked or snoozed. */
export function checkAlerts() {
  const a = readAlerts(), low = buyItems().filter(i => i.vendor && isLow(i)), by = new Map<string, BuyItem[]>(); low.forEach(i => by.set(i.vendor, [...(by.get(i.vendor) ?? []), i]));
  const vendors = { ...a.vendors }; let last = a.last, dirty = false;
  new Set([...by.keys(), ...Object.keys(vendors)]).forEach(v => {
    const s = vendors[v] ?? {}, list = snoozed(s) ? [] : by.get(v) ?? [], sig = list.length ? `${list.map(i => i.id).sort().join(',')}|${s.who ?? ''}` : '';
    if (sig === (s.told ?? '')) return;
    const before = new Set((s.told ?? '').split('|')[0].split(','));
    if (!list.length) notice(`purchase:draft:${v}`);
    else notice(`purchase:draft:${v}`, { title: `${v}: ${list.length} ${list.length === 1 ? 'item' : 'items'} to order`, body: `${s.who ? `For ${s.who}. ` : ''}${list.slice(0, 3).map(i => i.name).join(', ')}${list.length > 3 ? ` and ${list.length - 3} more` : ''}`, quiet: list.every(i => before.has(i.id)) });
    vendors[v] = { ...s, told: sig }; dirty = true;
  });
  const live = low.filter(i => !snoozed(vendors[i.vendor]));
  if (a.summary && last !== todayISO()) { last = todayISO(); dirty = true; if (live.length) notice('purchase:needs', { title: 'Today\'s ordering summary', body: `${live.length} ${live.length === 1 ? 'item' : 'items'} to order from ${new Set(live.map(i => i.vendor)).size} vendors`, quiet: false }); else notice('purchase:needs') }
  if (dirty) quietly(() => put(ALERT_KEY, { ...a, vendors, last }));
}
