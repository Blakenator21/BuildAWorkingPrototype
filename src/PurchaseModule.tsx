// Purchase: a working copy of what 1CG uses in Odoo Purchase (RFQs, purchase orders, receiving them,
// vendors and the ordered-lines report). Everything can be added, changed, reordered and removed.
// Confirming a PO makes its Inventory receipt (WH/IN) the way Odoo does; received quantities come back
// from that receipt once it's validated.
import { PoTimeline } from './LiveArt';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Icon, PageHead, Status } from './App';
import { JobPeek } from './Peek';
import { jobs } from './production-data';
import { rackBays, seedTransfers, type Transfer } from './inventory-data';
import { BUYERS, PO_STATES, UNITS, poSeed, receiptStatus, vendorSeed, type PoLine, type PoState, type PurchaseOrder, type SystemType, type Vendor } from './purchase-data';
import { sure, todayISO } from './Shared';
import { addLists, exportList, exportPlain, findList, openImport, type List, type Row } from './DataIO';
import { buyItems, lineFor, PO_KEY, read, readOrders, receiptsIn, stamp, VENDOR_KEY } from './buy-store';
import { AlsoOrder, EmailDraft, ItemsView, NeedsView } from './Buying';
import { PIT, doorsFromReceipt, sticksFromReceipt } from './stock-flow';
import './Purchase.css';

export type PurchasePage = 'orders' | 'rfq' | 'toreceive' | 'lines' | 'vendors' | 'po' | 'needs' | 'items';

/* ---------- storage ---------- */
const TR_KEY = 'inventory.transfers.v1', DELTA_KEY = 'inventory.deltas.v1';
function useStored<T>(k: string, f: T) {
  const [v, setV] = useState<T>(() => read(k, f));
  // Save first, then tell the other pages. Announcing it inside setV added new orders twice.
  const save = (n: T | ((x: T) => T)) => { const y = typeof n === 'function' ? (n as (x: T) => T)(read(k, f)) : n; localStorage.setItem(k, JSON.stringify(y)); setV(y); window.dispatchEvent(new Event('purchase-change')) };
  useEffect(() => { const r = () => setV(read(k, f)); window.addEventListener('purchase-change', r); return () => window.removeEventListener('purchase-change', r) }, [k]); // eslint-disable-line react-hooks/exhaustive-deps
  return [v, save] as const;
}
// Orders made before 12/2 could be saved twice under one id. Keep the first copy.
{ const all = read<PurchaseOrder[]>(PO_KEY, []), one = all.filter((p, i) => all.findIndex(x => x.id === p.id) === i); if (one.length < all.length) localStorage.setItem(PO_KEY, JSON.stringify(one)) }
const transfers = () => read<Transfer[]>(TR_KEY, seedTransfers);
const saveTransfers = (t: Transfer[]) => localStorage.setItem(TR_KEY, JSON.stringify(t));
const when = (v?: string) => v ? new Date(v).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) };
const notify = (m: string) => window.dispatchEvent(new CustomEvent('portal-notify', { detail: m }));
const goTo = (t: string) => window.dispatchEvent(new CustomEvent('portal-navigate', { detail: t }));
const jobName = (num: string) => jobs.find(j => j.number === num)?.name ?? '';
const jobColor = (num: string) => jobs.find(j => j.number === num)?.color ?? '';
addLists(() => [{
  id: 'vendors', group: 'Purchase', title: 'Vendors', page: 'purchase:vendors', keys: ['name'],
  fields: [{ k: 'name', l: 'Vendor', also: ['Vendor name', 'Company'] }, { k: 'contact', l: 'Contact' }, { k: 'phone', l: 'Phone' }, { k: 'email', l: 'Email' }, { k: 'leadDays', l: 'Lead time (days)', t: 'num', also: ['Lead time', 'Lead days'] }, { k: 'notes', l: 'Notes' }],
  rows: () => read<Vendor[]>(VENDOR_KEY, vendorSeed).map(v => ({ ...v })), blank: () => ({ contact: '', phone: '', email: '', leadDays: 14, notes: '' }),
  write: rows => { localStorage.setItem(VENDOR_KEY, JSON.stringify(rows)); window.dispatchEvent(new Event('purchase-change')) },
}, lineList()]);

/** Order lines as one list. With an order given, only that order's lines (the Import button on the form). */
function lineList(only?: PurchaseOrder): List {
  const SYSTEMS: SystemType[] = ['Curtain wall', 'Storefront', 'Other'];
  const fields: List['fields'] = [{ k: 'product', l: 'Part', also: ['Product', 'ProductCode', 'Part number', 'Glazier code'] }, { k: 'description', l: 'Description' }, { k: 'system', l: 'System', t: 'sel', o: SYSTEMS }, { k: 'color', l: 'Color / finish', also: ['Color', 'Finish'] }, { k: 'length', l: 'Length ft', t: 'num', also: ['Length'] }, { k: 'qty', l: 'Qty', t: 'num', need: true, also: ['Quantity', 'Ordered'] }, { k: 'unit', l: 'Unit' }, { k: 'received', l: 'Received', t: 'num', ro: true }];
  return {
    id: 'polines', group: 'Purchase', title: only ? `${only.ref} lines` : 'Purchase order lines', page: 'purchase:orders', keys: only ? ['product', 'color', 'length'] : ['po', 'product', 'color', 'length'], soft: ['color', 'length'],
    fields: only ? fields : [{ k: 'po', l: 'PO', also: ['Reference', 'Purchase order'] }, { k: 'vendor', l: 'Vendor', need: true }, { k: 'job', l: 'Job' }, ...fields],
    rows: () => readOrders().filter(p => !only || p.id === only.id).flatMap(p => { const got = receivedMap(p); return p.lines.map((l): Row => ({ id: l.id, po: p.ref, vendor: p.vendor, job: p.job, product: l.product, description: l.description, system: l.system, color: l.color, length: l.length, qty: l.qty, unit: l.unit, received: got[l.id], item: l.item })) }),
    // A line for an item 1CG keeps in stock takes its unit and refills its count. Anything else starts as a 24 ft stick.
    blank: (_rows, v) => { const job = String(v.job ?? only?.job ?? ''), name = String(v.product ?? '').trim().toLowerCase(), i = job ? undefined : buyItems([]).find(x => [x.name, x.part].some(n => n && n.toLowerCase() === name)), base = i && lineFor(i, 1); return { po: only?.ref ?? '', vendor: only?.vendor ?? '', job, description: '', system: base?.system ?? 'Curtain wall', color: jobColor(job), length: base?.length ?? 24, unit: base?.unit ?? 'sticks', received: 0, item: i?.id } },
    check: r => { const p = readOrders().find(x => x.ref === String(r.po ?? only?.ref)); return Number(r.qty) < 0 ? 'Qty can\'t be below 0' : p?.state === 'cancel' ? `${p.ref} is cancelled` : undefined },
    write: rows => {
      const all = readOrders(), by = new Map<string, Row[]>(); rows.forEach(r => { const k = String(r.po); by.set(k, [...(by.get(k) ?? []), r]) });
      const lines = (list: Row[], old: PoLine[]): PoLine[] => list.map(r => { const was = old.find(l => l.id === r.id); return { ...(was ?? { received: 0 }), id: r.id, product: String(r.product), description: String(r.description ?? ''), system: r.system as SystemType, color: String(r.color ?? ''), length: Number(r.length) || 0, qty: Number(r.qty) || 0, unit: String(r.unit), item: r.item || undefined } as PoLine });
      const same = (a: PoLine[], b: PoLine[]) => JSON.stringify(a.map(l => [l.id, l.product, l.description, l.system, l.color, l.length, l.qty, l.unit])) === JSON.stringify(b.map(l => [l.id, l.product, l.description, l.system, l.color, l.length, l.qty, l.unit]));
      const changed: PurchaseOrder[] = [];
      const next = all.flatMap(p => {
        const list = by.get(p.ref); if (only && p.id !== only.id) return [p];
        if (!list) return p.lines.length && p.log[p.log.length - 1]?.text === 'RFQ created from an import.' ? [] : [p.lines.length ? { ...p, lines: [] } : p];
        const l = lines(list, p.lines), vendor = only ? p.vendor : String(list[0].vendor), job = only ? p.job : String(list[0].job ?? '');
        // New lines go under the ones already there.
        const sorted = [...p.lines.flatMap(o => l.filter(x => x.id === o.id)), ...l.filter(x => !p.lines.some(o => o.id === x.id))];
        if (same(sorted, p.lines) && vendor === p.vendor && job === p.job) return [p];
        const c = { ...p, vendor, job, lines: sorted, log: [{ at: stamp(), who: 'Anthony', text: `Lines changed by an import (${p.lines.length} before, ${sorted.length} now).` }, ...p.log] }; changed.push(c); return [c];
      });
      const fresh = only ? [] : [...by].filter(([ref]) => !all.some(p => p.ref === ref)).map(([ref, list], i): PurchaseOrder => ({ id: `po-${Date.now()}-${i}`, ref, vendor: String(list[0].vendor), vendorRef: '', job: String(list[0].job ?? ''), buyer: 'Shipping Receiving', state: 'draft', ordered: nowLocal(), expected: nowLocal(), deliverTo: 'HQ/Pit Zone', notes: '', lines: lines(list, []), log: [{ at: stamp(), who: 'Anthony', text: 'RFQ created from an import.' }] }));
      localStorage.setItem(PO_KEY, JSON.stringify([...fresh, ...next])); changed.filter(p => p.state === 'purchase').forEach(syncReceipt); window.dispatchEvent(new Event('purchase-change'));
    },
  };
}

/** Received per PO line = seeded amount + what validated receipts for this PO brought in. */
function receivedMap(p: PurchaseOrder, all = transfers()) {
  // Start from the stored amount (not a shown amount that already includes receipts).
  const raw = readOrders().find(x => x.id === p.id), got = receiptsIn(p, all);
  return Object.fromEntries(p.lines.map(x => [x.id, (raw ? raw.lines.find(r => r.id === x.id)?.received ?? 0 : x.received) + got[x.id]])) as Record<string, number>;
}
function withReceived(p: PurchaseOrder, all = transfers()): PurchaseOrder { const m = receivedMap(p, all); return { ...p, lines: p.lines.map(x => ({ ...x, received: m[x.id] })) } }
const openReceipts = (p: PurchaseOrder, all = transfers()) => all.filter(t => t.origin === p.ref && t.type === 'receipt' && t.state !== 'done' && t.state !== 'cancel');

/** Make or refresh the open receipt so it asks for whatever is still to come. */
function syncReceipt(p: PurchaseOrder): string | undefined {
  const all = transfers(), got = receivedMap(p, all), open = openReceipts(p, all)[0];
  const lines = p.lines.filter(x => x.qty - got[x.id] > 0).map(x => ({ id: `rc-${x.id}-${Date.now() % 100000}`, product: x.product, description: [x.description !== x.product ? x.description : '', x.color, x.length ? `${x.length} ft` : ''].filter(Boolean).join(', '), demand: x.qty - got[x.id], qty: 0, unit: x.unit, dest: p.deliverTo, color: x.color, length: x.length, system: x.system }));
  if (open) {
    if (!lines.length) { saveTransfers(all.map(t => t.id === open.id ? { ...t, state: 'cancel' } : t)); return undefined }
    saveTransfers(all.map(t => t.id === open.id ? { ...t, partner: p.vendor, job: p.job, scheduled: p.expected, lines: lines.map(l => { const was = open.lines.find(o => o.product === l.product); return { ...l, qty: was?.qty ?? 0, held: was?.held, dest: was?.dest ?? l.dest } }) } : t)); return open.id;
  }
  if (!lines.length) return undefined;
  const num = Math.max(100, ...all.filter(t => t.type === 'receipt').map(t => Number(t.ref.split('/').pop()) || 0)) + 1, id = `in-${Date.now()}`;
  saveTransfers([...all, { id, ref: `WH/IN/${String(num).padStart(5, '0')}`, type: 'receipt', partner: p.vendor, source: 'Partners/Vendors', dest: p.deliverTo, scheduled: p.expected, origin: p.ref, job: p.job, state: 'ready', responsible: p.buyer, lines, log: [{ at: stamp(), who: 'Anthony', text: `Created from ${p.ref}.` }] }]);
  return id;
}
/** Receive everything still open on this PO right now (validates the receipt and updates stock). */
function receiveAll(p: PurchaseOrder) {
  syncReceipt(p);
  const all = transfers(), open = openReceipts(p, all), deltas = read<Record<string, number>>(DELTA_KEY, {});
  if (!open.length) return 0;
  let count = 0, made = 0;
  const next = all.map(t => { if (!open.includes(t)) return t; const lines = t.lines.map(l => ({ ...l, qty: l.demand })); lines.forEach(l => { const k = `${l.product}|${l.dest || t.dest}|${t.job}`; deltas[k] = (deltas[k] || 0) + l.qty; count += l.qty }); doorsFromReceipt(t, lines); made += sticksFromReceipt(t, lines, l => ({ color: l.color ?? p.lines.find(x => x.product === l.product)?.color, length: l.length ?? p.lines.find(x => x.product === l.product)?.length, system: l.system })); return { ...t, lines, state: 'done' as const, doneAt: new Date().toISOString(), log: [{ at: stamp(), who: 'Anthony', text: `Validated from the purchase order. Stock updated${made ? `, ${made} sticks added to ${PIT}` : ''}.` }, ...t.log] } });
  saveTransfers(next); localStorage.setItem(DELTA_KEY, JSON.stringify(deltas));
  return count;
}
function openTransfer(id: string) { localStorage.setItem('inventory.selected', id); goTo('inventory:transfer') }

/* ---------- module ---------- */
export function PurchaseModule({ view, onView }: { view: PurchasePage; onView: (v: PurchasePage) => void }) {
  const [orders, setOrders] = useStored<PurchaseOrder[]>(PO_KEY, poSeed);
  const [vendors, setVendors] = useStored<Vendor[]>(VENDOR_KEY, vendorSeed);
  const [selected, setSelected] = useState(() => localStorage.getItem('purchase.selected') || poSeed[0].id);
  const [vendorFilter, setVendorFilter] = useState('');
  // Receipts validated in Inventory change what's received; redraw when coming back.
  const [, bump] = useState(0), [item, setItem] = useState('');
  useEffect(() => { const r = () => bump(x => x + 1); window.addEventListener('focus', r); return () => window.removeEventListener('focus', r) }, []);
  // Alerts and Needs ordering pick the order while this page is already open.
  useEffect(() => { if (view === 'po') setSelected(localStorage.getItem('purchase.selected') || poSeed[0].id) });
  const all = transfers(), live = orders.map(p => withReceived(p, all));
  const open = (id: string) => { setSelected(id); localStorage.setItem('purchase.selected', id); onView('po') };
  const create = (patch: Partial<PurchaseOrder> = {}) => {
    const num = Math.max(239, ...orders.map(o => Number(o.ref.slice(1)) || 0)) + 1, ref = `P${String(num).padStart(5, '0')}`;
    const p: PurchaseOrder = { id: `po-${Date.now()}`, ref, vendor: vendors[0]?.name ?? '', vendorRef: '', job: '', buyer: 'Shipping Receiving', state: 'draft', ordered: nowLocal(), expected: nowLocal(), deliverTo: 'HQ/Pit Zone', notes: '', lines: [], log: [{ at: stamp(), who: 'Anthony', text: 'RFQ created.' }], ...patch };
    setOrders(o => [p, ...o]); open(p.id); return p;
  };
  const data: Data = { orders: live, raw: orders, setOrders, vendors, setVendors, open, create, onView, vendorFilter, setVendorFilter };
  if (view === 'po') return <OrderForm id={selected} {...data} />;
  if (view === 'toreceive') return <ToReceive {...data} />;
  if (view === 'lines') return <LinesReport {...data} />;
  if (view === 'vendors') return <Vendors {...data} />;
  if (view === 'needs') return <NeedsView onItem={id => { setItem(id); onView('items') }} />;
  if (view === 'items') return <ItemsView selected={item} select={setItem} />;
  return <OrderList key={view} mode={view === 'rfq' ? 'rfq' : 'orders'} {...data} />;
}
type Data = { orders: PurchaseOrder[]; raw: PurchaseOrder[]; setOrders: (x: PurchaseOrder[] | ((x: PurchaseOrder[]) => PurchaseOrder[])) => void; vendors: Vendor[]; setVendors: (x: Vendor[] | ((x: Vendor[]) => Vendor[])) => void; open: (id: string) => void; create: (p?: Partial<PurchaseOrder>) => PurchaseOrder; onView: (v: PurchasePage) => void; vendorFilter: string; setVendorFilter: (v: string) => void };

const tone = (p: PurchaseOrder) => { const r = receiptStatus(p); return p.state === 'cancel' ? 'Cancelled' : p.state !== 'purchase' ? PO_STATES[p.state] : r === 'Fully received' ? 'Done' : r === 'Partly received' ? 'In progress' : 'Ready' };
const totals = (p: PurchaseOrder) => ({ qty: p.lines.reduce((a, x) => a + x.qty, 0), rec: p.lines.reduce((a, x) => a + Math.min(x.qty, x.received), 0) });

/* ---------- list ---------- */
type Group = '' | 'vendor' | 'job' | 'buyer' | 'state';
function OrderList({ mode, orders, setOrders, vendors, open, create, vendorFilter, setVendorFilter }: Data & { mode: 'rfq' | 'orders' }) {
  const [q, setQ] = useState(''), [state, setState] = useState(''), [group, setGroup] = useState<Group>(() => (localStorage.getItem('purchase.group') as Group) || ''), [sel, setSel] = useState<Set<string>>(new Set()), [menu, setMenu] = useState<string | null>(null);
  const rows = orders.filter(p => (mode === 'rfq' ? p.state === 'draft' || p.state === 'sent' : true) && (!state || (state === 'open' ? receiptStatus(p) === 'Waiting' || receiptStatus(p) === 'Partly received' : p.state === state)) && (!vendorFilter || p.vendor === vendorFilter) && (!q || `${p.ref} ${p.vendor} ${p.job} ${jobName(p.job)} ${p.buyer} ${p.vendorRef} ${p.lines.map(x => `${x.product} ${x.color}`).join(' ')}`.toLowerCase().includes(q.toLowerCase())));
  const keyOf = (p: PurchaseOrder) => group === 'vendor' ? p.vendor : group === 'job' ? (p.job ? `${p.job} ${jobName(p.job)}` : 'No job') : group === 'buyer' ? p.buyer : group === 'state' ? tone(p) : '';
  const groups = group ? [...new Set(rows.map(keyOf))].sort() : [''];
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const setG = (g: Group) => { setGroup(g); localStorage.setItem('purchase.group', g) };
  const bulk = (fn: (p: PurchaseOrder) => PurchaseOrder | null, msg: string) => { const done = new Map(orders.filter(p => sel.has(p.id)).map(p => [p.id, fn(p)])); setOrders(o => o.flatMap(p => done.has(p.id) ? (done.get(p.id) ? [{ ...done.get(p.id)!, lines: p.lines }] : []) : [p])); notify(`${sel.size} ${msg}`); setSel(new Set()) };
  const confirm = (p: PurchaseOrder): PurchaseOrder => { if (p.state !== 'draft' && p.state !== 'sent') return p; const c = { ...p, state: 'purchase' as PoState }; const rid = syncReceipt(c); return { ...c, receiptId: rid, log: [{ at: stamp(), who: 'Anthony', text: 'Confirmed. Receipt created.' }, ...p.log] } };
  const duplicate = (p: PurchaseOrder) => { const c = create({ vendor: p.vendor, job: p.job, buyer: p.buyer, deliverTo: p.deliverTo, lines: p.lines.map((x, i) => ({ ...x, id: `pl${Date.now()}${i}`, received: 0 })) }); notify(`${p.ref} copied to ${c.ref}`) };
  const all = rows.length > 0 && rows.every(r => sel.has(r.id));
  return <div className="page"><PageHead eyebrow="Purchase" title={mode === 'rfq' ? 'Requests for quotation' : 'Purchase orders'} subtitle={mode === 'rfq' ? 'Drafts not confirmed yet. Confirm one to make its receipt.' : 'Every order to a vendor, what it\'s for, and whether it\'s here.'} actions={<><Button secondary onClick={() => exportPlain('Purchase orders', rows.map(p => ({ Reference: p.ref, Vendor: p.vendor, Job: p.job, Buyer: p.buyer, 'Order date': when(p.ordered), 'Expected': when(p.expected), Status: PO_STATES[p.state], Receipt: receiptStatus(p), Lines: p.lines.length, Qty: totals(p).qty })))}>Export</Button><Button icon="plus" onClick={() => create()}>New</Button></>} />
    <div className="mo-filters">
      <label className="prod-field"><span>Search</span><input value={q} onChange={e => setQ(e.target.value)} placeholder="PO, vendor, job, part, color" /></label>
      {mode === 'orders' && <label className="prod-field"><span>Status</span><select value={state} onChange={e => setState(e.target.value)}><option value="">All</option><option value="draft">RFQ</option><option value="sent">RFQ sent</option><option value="purchase">Purchase order</option><option value="open">Still to receive</option><option value="cancel">Cancelled</option></select></label>}
      <label className="prod-field"><span>Vendor</span><select value={vendorFilter} onChange={e => setVendorFilter(e.target.value)}><option value="">All vendors</option>{vendors.map(v => <option key={v.id}>{v.name}</option>)}</select></label>
      <label className="prod-field"><span>Group by</span><select value={group} onChange={e => setG(e.target.value as Group)}><option value="">Nothing</option><option value="vendor">Vendor</option><option value="job">Job</option><option value="buyer">Buyer</option><option value="state">Status</option></select></label>
      <span className="spacer" /><span className="record-count">{rows.length} orders</span>
    </div>
    {sel.size > 0 && <div className="po-bulk"><strong>{sel.size} selected</strong><Button onClick={() => bulk(confirm, 'confirmed')}>Confirm</Button><Button secondary onClick={() => bulk(p => ({ ...p, state: 'cancel', log: [{ at: stamp(), who: 'Anthony', text: 'Cancelled.' }, ...p.log] }), 'cancelled')}>Cancel orders</Button><Button secondary onClick={() => exportPlain('Selected purchase orders', rows.filter(r => sel.has(r.id)).flatMap(p => p.lines.map(x => ({ PO: p.ref, Vendor: p.vendor, Job: p.job, Product: x.product, Color: x.color, 'Length ft': x.length, System: x.system, Qty: x.qty, Received: x.received }))))}>Export lines</Button><Button secondary onClick={async () => { if (await sure(`Delete ${sel.size} order${sel.size === 1 ? '' : 's'}?`, 'Ctrl+Z brings them back.', 'Delete')) bulk(() => null, 'deleted') }}>Delete</Button><button className="po-link" onClick={() => setSel(new Set())}>Clear</button></div>}
    <section className="table-panel"><div className="table-wrap"><table><thead><tr><th className="po-check"><input type="checkbox" checked={all} onChange={() => setSel(all ? new Set() : new Set(rows.map(r => r.id)))} aria-label="Select all" /></th><th>Reference</th><th>Vendor</th><th>Job</th><th>Buyer</th><th>Order date</th><th>Expected arrival</th><th>Lines</th><th>Received</th><th>Receipt</th><th>Status</th><th /></tr></thead>
      <tbody>{groups.map(g => { const list = rows.filter(r => !group || keyOf(r) === g); return <Fragment key={g || 'all'}>
        {group && <tr className="po-group" onClick={() => setCollapsed(c => { const n = new Set(c); n.has(g) ? n.delete(g) : n.add(g); return n })}><td colSpan={12}><strong>{collapsed.has(g) ? '▸' : '▾'} {g}</strong> <small>{list.length} orders, {list.reduce((a, p) => a + totals(p).qty, 0)} pieces</small></td></tr>}
        {!collapsed.has(g) && list.map(p => { const t = totals(p); return <tr key={p.id} className={sel.has(p.id) ? 'selected-row' : ''} onClick={() => open(p.id)}>
          <td className="po-check" onClick={e => e.stopPropagation()}><input type="checkbox" checked={sel.has(p.id)} onChange={() => setSel(s => { const n = new Set(s); n.has(p.id) ? n.delete(p.id) : n.add(p.id); return n })} aria-label={`Select ${p.ref}`} /></td>
          <td><strong>{p.ref}</strong>{p.vendorRef && <small className="cell-sub">{p.vendorRef}</small>}</td><td>{p.vendor}</td><td>{p.job ? <strong><JobPeek number={p.job} /></strong> : <span className="po-muted">None</span>}</td><td>{p.buyer}</td><td>{when(p.ordered)}</td><td>{when(p.expected)}</td><td>{p.lines.length}</td>
          <td><div className="progress-cell"><span><i style={{ width: `${t.qty ? (t.rec / t.qty) * 100 : 0}%` }} /></span><b>{t.rec}/{t.qty}</b></div></td><td>{receiptStatus(p)}</td><td><Status>{tone(p)}</Status></td>
          <td className="po-menu-cell" onClick={e => e.stopPropagation()}><button className="row-action" onClick={() => setMenu(menu === p.id ? null : p.id)} aria-label="More"><Icon name="more" size={15} /></button>{menu === p.id && <div className="tool-popover po-row-menu" onMouseLeave={() => setMenu(null)}><button onClick={() => open(p.id)}>Open</button><button onClick={() => { setMenu(null); duplicate(p) }}>Duplicate</button>{(p.state === 'draft' || p.state === 'sent') && <button onClick={() => { setMenu(null); setOrders(o => o.map(x => x.id === p.id ? confirm(x) : x)); notify(`${p.ref} confirmed`) }}>Confirm</button>}<button onClick={() => { setMenu(null); setOrders(o => o.filter(x => x.id !== p.id)); notify(`${p.ref} deleted. Ctrl+Z to undo.`) }}>Delete</button></div>}</td>
        </tr> })}
      </Fragment> })}
      {rows.length === 0 && <tr><td colSpan={12} className="po-empty">No orders match. <button className="po-link" onClick={() => create()}>Make a new one</button></td></tr>}</tbody></table></div></section>
  </div>;
}

/* ---------- the purchase order form ---------- */
function OrderForm({ id, raw, orders, setOrders, vendors, onView, create }: Data & { id: string }) {
  const p = orders.find(x => x.id === id), base = raw.find(x => x.id === id);
  const [tab, setTab] = useState<'lines' | 'other'>('lines'), [note, setNote] = useState(''), [paste, setPaste] = useState(false), [mail, setMail] = useState(false), [drag, setDrag] = useState<number | null>(null);
  if (!p || !base) return <div className="page"><PageHead eyebrow="Purchase" title="Order not found" subtitle="It was deleted. Ctrl+Z brings it back." actions={<Button onClick={() => onView('orders')}>All orders</Button>} /></div>;
  const locked = p.state === 'cancel';
  const save = (next: PurchaseOrder, text?: string) => { setOrders(o => o.map(x => x.id === p.id ? { ...next, lines: next.lines.map(l => ({ ...l, received: base.lines.find(b => b.id === l.id)?.received ?? 0 })), log: text ? [{ at: stamp(), who: 'Anthony', text }, ...next.log] : next.log } : x)); if (next.state === 'purchase') setTimeout(() => syncReceipt(next), 0) };
  const set = <K extends keyof PurchaseOrder>(k: K, v: PurchaseOrder[K], label?: string) => save({ ...p, [k]: v }, label ? `${label}: ${String(p[k] || 'empty')} → ${String(v || 'empty')}` : undefined);
  const setLine = (lid: string, patch: Partial<PoLine>) => save({ ...p, lines: p.lines.map(l => l.id === lid ? { ...l, ...patch } : l) });
  const addLine = (patch: Partial<PoLine> = {}) => save({ ...p, lines: [...p.lines, { product: '', description: '', color: jobColor(p.job), length: 24, system: 'Curtain wall', qty: 1, unit: 'sticks', ...patch, received: 0, id: `pl${Date.now()}${Math.floor(Math.random() * 99)}` }] });
  const removeLine = (lid: string) => { const l = p.lines.find(x => x.id === lid); save({ ...p, lines: p.lines.filter(x => x.id !== lid) }, l?.product ? `Line removed: ${l.product}` : undefined) };
  const move = (from: number, to: number) => { if (from === to) return; const lines = [...p.lines]; const [x] = lines.splice(from, 1); lines.splice(to, 0, x); save({ ...p, lines }) };
  const confirm = () => { if (!p.lines.length) { notify('Add at least one line first.'); return } const c = { ...p, state: 'purchase' as PoState }; const rid = syncReceipt(c); save({ ...c, receiptId: rid }, `Confirmed. Receipt ${rid ? transfers().find(t => t.id === rid)?.ref : ''} created.`) };
  const receiptsFor = transfers().filter(t => t.origin === p.ref && t.type === 'receipt');
  const goReceipt = () => { const rid = syncReceipt(p) || receiptsFor[receiptsFor.length - 1]?.id; if (rid) openTransfer(rid); else notify('Everything on this order is already received.') };
  const t = totals(p), rs = receiptStatus(p), colors = [...new Set([jobColor(p.job), ...jobs.map(j => j.color)].filter(Boolean))];
  const products = [...new Set(orders.flatMap(o => o.lines.map(l => l.product)).filter(Boolean))].sort();
  const print = () => { const rows = p.lines.map(l => `<tr><td>${l.product}</td><td>${l.description}</td><td>${l.color}</td><td>${l.length} ft</td><td>${l.system}</td><td>${l.qty} ${l.unit}</td></tr>`).join(''); const u = URL.createObjectURL(new Blob([`<!doctype html><title>${p.ref}</title><style>body{font:13px system-ui;margin:40px;color:#171717}h1{border-bottom:2px solid #c8252c;padding-bottom:10px}table{border-collapse:collapse;width:100%;margin-top:18px}td,th{border-bottom:1px solid #ddd;padding:7px;text-align:left}</style><h1>${p.state === 'purchase' ? 'Purchase order' : 'Request for quotation'} ${p.ref}</h1><p><b>Vendor:</b> ${p.vendor}<br><b>Job:</b> ${p.job} ${jobName(p.job)}<br><b>Buyer:</b> ${p.buyer}<br><b>Expected:</b> ${when(p.expected)}<br><b>Deliver to:</b> First Choice Glass, ${p.deliverTo}</p><table><tr><th>Part</th><th>Description</th><th>Color / finish</th><th>Length</th><th>System</th><th>Qty</th></tr>${rows}</table>${p.notes ? `<p>${p.notes}</p>` : ''}`], { type: 'text/html' })); window.open(u, '_blank', 'noopener,noreferrer'); setTimeout(() => URL.revokeObjectURL(u), 60000) };
  return <div className="page detail-page">
    <div className="detail-back"><button onClick={() => onView(p.state === 'draft' || p.state === 'sent' ? 'rfq' : 'orders')}>{p.state === 'draft' || p.state === 'sent' ? 'Requests for quotation' : 'Purchase orders'}</button><Icon name="arrow" size={12} /><span>{p.ref}</span></div>
    <div className="record-head"><div className="po-head-art">{p.state === 'purchase' && (() => { const t = totals(p); return <span className="po-head-truck" title={`${t.qty - t.rec} of ${t.qty} pieces still coming`}><PoTruck left={t.qty - t.rec} total={t.qty} late={rs !== 'Fully received' && p.expected.slice(0, 10) < todayISO()} /><small>{t.rec === t.qty ? 'All here' : `${t.rec} of ${t.qty} here`}</small></span> })()}<div><span className="record-label">{PO_STATES[p.state].toUpperCase()}</span><h1>{p.ref}</h1><p>{p.vendor}{p.job ? ` · ${p.job} ${jobName(p.job)}` : ''}</p></div></div>
      <div className="record-actions">
        {(p.state === 'draft' || p.state === 'sent') && <><Button icon="check" onClick={confirm}>Confirm order</Button></>}
        {p.state !== 'cancel' && <Button secondary onClick={() => p.lines.length ? setMail(true) : notify('Add at least one line first.')}>Draft email</Button>}
        {p.state === 'purchase' && rs !== 'Fully received' && <><Button icon="check" onClick={goReceipt}>Receive products</Button><Button secondary onClick={() => { const n = receiveAll(p); save({ ...p }, `Received all now: ${n} pieces into ${p.deliverTo}.`); notify(n ? `${n} pieces received into ${p.deliverTo}` : 'Nothing left to receive') }}>Receive all now</Button></>}
        <Button secondary onClick={print}>Print</Button>
        <Button secondary onClick={() => { const c = create({ vendor: p.vendor, job: p.job, buyer: p.buyer, deliverTo: p.deliverTo, lines: p.lines.map((x, i) => ({ ...x, id: `pl${Date.now()}${i}`, received: 0 })) }); notify(`Copied to ${c.ref}`) }}>Duplicate</Button>
        {p.state !== 'cancel' ? <Button secondary onClick={() => { openReceipts(p).length && saveTransfers(transfers().map(x => openReceipts(p).some(o => o.id === x.id) ? { ...x, state: 'cancel' } : x)); save({ ...p, state: 'cancel' }, 'Order cancelled. Open receipt cancelled.') }}>Cancel</Button> : <Button secondary onClick={() => save({ ...p, state: 'draft' }, 'Set back to RFQ.')}>Set to RFQ</Button>}
        <Button secondary onClick={() => { setOrders(o => o.filter(x => x.id !== p.id)); onView('orders'); notify(`${p.ref} deleted. Ctrl+Z to undo.`) }}>Delete</Button>
      </div></div>
    {mail && <EmailDraft order={p} jobName={jobName(p.job)} saved={p.mail} save={m => save({ ...p, mail: m })} print={print} close={() => setMail(false)} sent={() => save({ ...p, mail: undefined, state: p.state === 'draft' ? 'sent' : p.state }, `${p.state === 'purchase' ? 'Purchase order' : 'RFQ'} emailed to ${p.vendor}. Marked as sent by Anthony.`)} />}
    <div className="stage-bar">{(['draft', 'sent', 'purchase'] as PoState[]).map(s => <button key={s} className={p.state === s ? 'current' : ''} onClick={() => { if (s === 'purchase' && p.state !== 'purchase') confirm(); else if (p.state !== s) save({ ...p, state: s }, `Status: ${PO_STATES[p.state]} → ${PO_STATES[s]}`) }}>{PO_STATES[s]}</button>)}{p.state === 'cancel' && <button className="current">Cancelled</button>}</div>
    <PoTimeline order={p} onReceipt={goReceipt} />
    <div className="smart-buttons">
      <button onClick={goReceipt}><b>{receiptsFor.length}</b><span>Receipts</span></button>
      <button onClick={goReceipt}><b>{t.rec}/{t.qty}</b><span>{rs}</span></button>
      {p.job && <button onClick={() => { const proj = jobs.find(j => j.number === p.job); if (proj) { localStorage.setItem('projects.selected', proj.id); goTo('projects:purchases') } else notify(`${p.job} isn't a project in the portal yet`) }}><b>{p.job}</b><span>Job purchases</span></button>}
      <button onClick={() => onView('vendors')}><b>{orders.filter(o => o.vendor === p.vendor).length}</b><span>Orders from vendor</span></button>
    </div>
    <div className="record-content"><section className="record-main">
      <div className="info-grid po-fields">
        <Field label="Vendor"><input list="po-vendors" disabled={locked} value={p.vendor} onChange={e => set('vendor', e.target.value)} /></Field>
        <Field label="Vendor reference"><input disabled={locked} value={p.vendorRef} placeholder="Their order or quote #" onChange={e => set('vendorRef', e.target.value)} /></Field>
        <Field label="Job"><input list="po-jobs" disabled={locked} value={p.job} placeholder="L01583" onChange={e => set('job', e.target.value.toUpperCase())} />{p.job && <small>{jobName(p.job) || 'Not in the portal yet'}</small>}</Field>
        <Field label="Buyer"><select disabled={locked} value={p.buyer} onChange={e => set('buyer', e.target.value, 'Buyer')}>{[...new Set([...BUYERS, p.buyer])].map(b => <option key={b}>{b}</option>)}</select></Field>
        <Field label="Order date"><input type="datetime-local" disabled={locked} value={p.ordered.slice(0, 16)} onChange={e => set('ordered', e.target.value)} /></Field>
        <Field label="Expected arrival"><input type="datetime-local" disabled={locked} value={p.expected.slice(0, 16)} onChange={e => set('expected', e.target.value, 'Expected arrival')} /></Field>
        <Field label="Deliver to"><select disabled={locked} value={p.deliverTo} onChange={e => set('deliverTo', e.target.value, 'Deliver to')}>{rackBays.map(b => <option key={b}>{b}</option>)}</select></Field>
        <Field label="Arrived">{receiptsFor.find(r => r.state === 'done')?.doneAt ? when(receiptsFor.find(r => r.state === 'done')!.doneAt) : p.arrived ? when(p.arrived) : <span className="po-muted">Not yet</span>}</Field>
      </div>
      <datalist id="po-vendors">{vendors.map(v => <option key={v.id} value={v.name} />)}</datalist>
      <datalist id="po-jobs">{jobs.map(j => <option key={j.id} value={j.number}>{j.name}</option>)}</datalist>
      <datalist id="po-products">{products.map(x => <option key={x} value={x} />)}</datalist>
      <datalist id="po-colors">{colors.map(x => <option key={x} value={x} />)}</datalist>
      <nav className="tabs">{([['lines', `Products (${p.lines.length})`], ['other', 'Other information']] as const).map(([k, l]) => <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>)}</nav>
      {tab === 'lines' && <>
        <div className="table-wrap po-lines"><table><thead><tr><th /><th>Part (Glazier code)</th><th>Description</th><th>System</th><th>Color / finish</th><th>Length ft</th><th>Qty</th><th>Received</th><th>Unit</th><th /></tr></thead>
          <tbody>{p.lines.map((l, i) => <tr key={l.id} draggable={!locked} onDragStart={() => setDrag(i)} onDragOver={e => e.preventDefault()} onDrop={() => { if (drag !== null) move(drag, i); setDrag(null) }} className={drag === i ? 'po-dragging' : ''}>
            <td className="po-handle" title="Drag to reorder">⋮⋮</td>
            <td><input list="po-products" disabled={locked} value={l.product} placeholder="WW-2660" onChange={e => setLine(l.id, { product: e.target.value.toUpperCase(), description: l.description === l.product ? e.target.value.toUpperCase() : l.description })} /></td>
            <td><input disabled={locked} value={l.description} onChange={e => setLine(l.id, { description: e.target.value })} /></td>
            <td><select disabled={locked} value={l.system} onChange={e => setLine(l.id, { system: e.target.value as SystemType })}>{(['Curtain wall', 'Storefront', 'Other'] as SystemType[]).map(s => <option key={s}>{s}</option>)}</select></td>
            <td><input list="po-colors" disabled={locked} value={l.color} onChange={e => setLine(l.id, { color: e.target.value })} /></td>
            <td><input className="po-num" type="number" min={0} step="0.5" disabled={locked} value={l.length} onChange={e => setLine(l.id, { length: Number(e.target.value) || 0 })} /></td>
            <td><input className="po-num" type="number" min={0} disabled={locked} value={l.qty} onChange={e => setLine(l.id, { qty: Math.max(0, Number(e.target.value) || 0) })} /></td>
            <td className={l.received >= l.qty && l.qty ? 'po-done' : l.received ? 'po-part' : ''}>{l.received}</td>
            <td><select disabled={locked} value={l.unit} onChange={e => setLine(l.id, { unit: e.target.value })}>{[...new Set([...UNITS, l.unit])].map(u => <option key={u}>{u}</option>)}</select></td>
            <td className="po-line-actions">{!locked && <><button title="Copy line" onClick={() => addLine(l)}>⧉</button><button title="Remove line" onClick={() => removeLine(l.id)}><Icon name="close" size={13} /></button></>}</td>
          </tr>)}
          {p.lines.length === 0 && <tr><td colSpan={10} className="po-empty">No products yet. Add a line or paste them from Excel.</td></tr>}</tbody>
          <tfoot><tr className="pr-total-row"><td colSpan={6}>Total</td><td>{t.qty}</td><td>{t.rec}</td><td colSpan={2} /></tr></tfoot></table></div>
        {!locked && <div className="po-add"><button onClick={() => addLine()}><Icon name="plus" size={14} /> Add a line</button><button onClick={() => setPaste(!paste)}>Paste lines from Excel</button><button onClick={() => openImport(lineList(p))}>Import a file</button></div>}
        {paste && <PasteLines onCancel={() => setPaste(false)} onAdd={lines => { save({ ...p, lines: [...p.lines, ...lines.map((x, i) => ({ id: `pl${Date.now()}${i}`, product: x.product, description: x.product, color: x.color || jobColor(p.job), length: x.length || 24, system: 'Curtain wall' as SystemType, qty: x.qty, received: 0, unit: 'sticks' }))] }, `${lines.length} lines pasted.`); setPaste(false) }} />}
        {(p.state === 'draft' || p.state === 'sent') && <AlsoOrder order={p} add={a => { save({ ...p, lines: [...p.lines, { ...a.line, received: 0, id: `pl${Date.now()}${Math.floor(Math.random() * 1e4)}` }] }, `Added ${a.qty} ${a.name}.`); notify(`${a.name} added`) }} />}
      </>}
      {tab === 'other' && <div className="po-other"><Field label="Terms and notes for the vendor"><textarea disabled={locked} value={p.notes} onChange={e => set('notes', e.target.value)} placeholder="Ship complete, call before delivery, etc." /></Field>
        <div className="info-grid"><Field label="Receipts">{receiptsFor.length ? receiptsFor.map(r => <button key={r.id} className="po-link" onClick={() => openTransfer(r.id)}>{r.ref} ({r.state})</button>) : <span className="po-muted">None yet</span>}</Field><Field label="Created by">{p.log[p.log.length - 1]?.who}</Field></div></div>}
    </section>
    <aside className="chatter"><h2>History and notes</h2><div className="composer"><textarea value={note} onChange={e => setNote(e.target.value)} placeholder="Log a note…" /><button onClick={() => { if (note.trim()) { save({ ...p }, note.trim()); setNote('') } }}>Post</button></div>{p.log.map((x, i) => <div className="chatter-item" key={`${x.at}-${i}`}><span className="avatar">{x.who.split(' ').map(w => w[0]).join('').slice(0, 2)}</span><span><strong>{x.who}</strong><p>{x.text}</p><small>{x.at}</small></span></div>)}</aside></div>
  </div>;
}
function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="info po-field"><span>{label}</span>{children}</label> }

/** Paste rows copied from Excel or a takeoff: part, qty, and optionally color and length. */
function PasteLines({ onAdd, onCancel }: { onAdd: (x: { product: string; qty: number; color: string; length: number }[]) => void; onCancel: () => void }) {
  const [text, setText] = useState(''), ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const rows = text.split(/\r?\n/).map(r => r.split(/\t|,|;/).map(c => c.trim())).filter(r => r[0]).map(r => { const num = r.findIndex((c, i) => i > 0 && /^\d+(\.\d+)?$/.test(c)); return { product: r[0].toUpperCase(), qty: num > 0 ? Number(r[num]) : 1, color: r.find((c, i) => i > 0 && i !== num && !/^\d/.test(c)) ?? '', length: Number(r.find((c, i) => i > num && /^\d+(\.\d+)?$/.test(c))) || 24 } });
  return <div className="po-paste"><p>One line per part: <b>part, qty</b>, and if you have them <b>color, length</b>. Copy straight from Excel.</p><textarea ref={ref} value={text} onChange={e => setText(e.target.value)} placeholder={'WW-2660\t12\tSunstorm Pewter\t24\nWW-122\t8'} /><div><span>{rows.length} lines ready</span><Button secondary onClick={onCancel}>Cancel</Button><Button disabled={!rows.length} onClick={() => onAdd(rows)}>Add {rows.length} lines</Button></div></div>;
}

/* ---------- waiting to arrive ---------- */
/** A truck drawn from the order: the trailer holds what is still coming, so it empties as pieces are received. Late = red cab. */
export function PoTruck({ left, total, late, rolling }: { left: number; total: number; late?: boolean; rolling?: boolean }) {
  const full = total ? left / total : 0, n = Math.round(full * 12);
  return <svg className={`po-truck${rolling ? ' roll' : ''}${late ? ' late' : ''}`} viewBox="0 0 132 52" aria-hidden="true">
    <rect className="pt-trailer" x="3" y="6" width="86" height="32" rx="1.5" />
    {Array.from({ length: n }, (_, i) => { const row = Math.floor(i / 3), col = i % 3; return <rect key={i} className="pt-load" style={{ animationDelay: `${i * 30}ms` }} x={7 + col * 27} y={31 - row * 7} width={25} height={5.6} rx={.8} /> })}
    <path className="pt-cab" d="M91 16h20l12 12v10H91z" /><path className="pt-glass" d="M96 20h13l7 8H96z" />
    <path className="pt-road" d="M0 44h132" />
    <g className="pt-wheels"><circle cx="20" cy="43" r="5.5" /><circle cx="34" cy="43" r="5.5" /><circle cx="110" cy="43" r="5.5" /></g>
  </svg>;
}

function ToReceive({ orders, open, setOrders }: Data) {
  const rows = orders.filter(p => p.state === 'purchase' && receiptStatus(p) !== 'Fully received').sort((a, b) => a.expected.localeCompare(b.expected));
  const today = todayISO(), [hot, setHot] = useState<string | null>(null);
  return <div className="page"><PageHead eyebrow="Purchase" title="Waiting to arrive" subtitle="Confirmed orders that haven't fully come in. Receive them here or from the receipt." />
    <div className="summary-strip"><span><b>{rows.length}</b> Orders open</span><span><b>{rows.filter(p => p.expected.slice(0, 10) < today).length}</b> Late</span><span><b>{rows.reduce((a, p) => a + totals(p).qty - totals(p).rec, 0)}</b> Pieces still to come</span></div>
    {rows.length > 0 && <section className="po-road" aria-label="Trucks on the way, soonest first">
      {rows.map(p => { const t = totals(p), late = p.expected.slice(0, 10) < today; return <button key={p.id} className={`po-rig${hot === p.id ? ' on' : ''}`} onClick={() => open(p.id)} onMouseEnter={() => setHot(p.id)} onMouseLeave={() => setHot(null)} aria-label={`${p.ref}, ${p.vendor}, ${t.qty - t.rec} of ${t.qty} pieces still coming${late ? ', late' : ''}`}>
        <PoTruck left={t.qty - t.rec} total={t.qty} late={late} rolling={!late} /><strong>{p.vendor.split(/[ ,]/)[0]}</strong><small className={late ? 'po-late' : ''}>{late ? 'Late, ' : ''}{when(p.expected)}</small><small>{t.qty - t.rec} of {t.qty} coming</small></button> })}
    </section>}
    <section className="table-panel"><div className="table-wrap"><table><thead><tr><th>Reference</th><th>Vendor</th><th>Job</th><th>Expected</th><th>Still to come</th><th>Parts</th><th>Receipt</th><th /></tr></thead><tbody>
      {rows.map(p => { const late = p.expected.slice(0, 10) < today; return <tr key={p.id} className={hot === p.id ? 'po-hot' : ''} onMouseEnter={() => setHot(p.id)} onMouseLeave={() => setHot(null)} onClick={() => open(p.id)}><td><strong>{p.ref}</strong></td><td>{p.vendor}</td><td><strong><JobPeek number={p.job} /></strong></td><td className={late ? 'po-late' : ''}>{when(p.expected)}{late && ' · late'}</td><td>{totals(p).qty - totals(p).rec}</td><td>{p.lines.filter(l => l.received < l.qty).map(l => l.product).join(', ')}</td><td>{receiptStatus(p)}</td>
        <td onClick={e => e.stopPropagation()}><button className="row-action" onClick={() => { const rid = syncReceipt(p); if (rid) openTransfer(rid) }}>Receive</button> <button className="row-action" onClick={() => { const n = receiveAll(p); setOrders(o => o.map(x => x.id === p.id ? { ...x, log: [{ at: stamp(), who: 'Anthony', text: `Received all now: ${n} pieces.` }, ...x.log] } : x)); notify(`${p.ref}: ${n} pieces received`) }}>Receive all</button></td></tr> })}
      {rows.length === 0 && <tr><td colSpan={8} className="po-empty">Everything ordered is here.</td></tr>}</tbody></table></div></section></div>;
}

/* ---------- ordered lines (Odoo's Purchase analysis, the way it's used: by job and color) ---------- */
function LinesReport({ orders, open }: Data) {
  const [q, setQ] = useState(''), [job, setJob] = useState(''), [onlyOpen, setOnlyOpen] = useState(false);
  const rows = orders.filter(p => p.state === 'purchase' && (!job || p.job === job)).flatMap(p => p.lines.map(l => ({ p, l }))).filter(({ p, l }) => (!onlyOpen || l.received < l.qty) && (!q || `${p.ref} ${p.vendor} ${l.product} ${l.color} ${l.system}`.toLowerCase().includes(q.toLowerCase())));
  const byPart = new Map<string, { part: string; color: string; qty: number; rec: number; pos: Set<string> }>();
  rows.forEach(({ p, l }) => { const k = `${l.product}|${l.color}`, x = byPart.get(k) ?? { part: l.product, color: l.color, qty: 0, rec: 0, pos: new Set<string>() }; x.qty += l.qty; x.rec += l.received; x.pos.add(p.ref); byPart.set(k, x) });
  return <div className="page"><PageHead eyebrow="Purchase" title="Ordered by job" subtitle="Every part ordered, by job and color: how much was ordered and how much is here." actions={<Button secondary onClick={() => exportPlain(`Ordered ${job || 'all jobs'}`, rows.map(({ p, l }) => ({ PO: p.ref, Vendor: p.vendor, Job: p.job, Part: l.product, Color: l.color, 'Length ft': l.length, System: l.system, Ordered: l.qty, Received: l.received, Open: l.qty - l.received })))}>Export</Button>} />
    <div className="mo-filters"><label className="prod-field"><span>Job</span><select value={job} onChange={e => setJob(e.target.value)}><option value="">All jobs</option>{[...new Set(orders.map(o => o.job).filter(Boolean))].sort().map(j => <option key={j} value={j}>{j} {jobName(j)}</option>)}</select></label><label className="prod-field"><span>Search</span><input value={q} onChange={e => setQ(e.target.value)} placeholder="Part, color, vendor" /></label><label className="po-toggle"><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} /> Only what's still coming</label><span className="spacer" /><span className="record-count">{byPart.size} parts, {rows.length} lines</span></div>
    <section className="table-panel"><div className="table-title"><h2>Totals by part</h2><span>Click a PO to open it</span></div><div className="table-wrap"><table><thead><tr><th>Part</th><th>Color / finish</th><th>Ordered</th><th>Received</th><th>Still coming</th><th>Purchase orders</th></tr></thead><tbody>
      {[...byPart.values()].sort((a, b) => a.part.localeCompare(b.part)).map(x => <tr key={`${x.part}|${x.color}`}><td><strong>{x.part}</strong></td><td>{x.color}</td><td>{x.qty}</td><td>{x.rec}</td><td className={x.qty - x.rec ? 'po-part' : ''}>{x.qty - x.rec}</td><td>{[...x.pos].map(r => <button key={r} className="po-link" onClick={() => { const o = orders.find(o => o.ref === r); if (o) open(o.id) }}>{r}</button>)}</td></tr>)}
      {byPart.size === 0 && <tr><td colSpan={6} className="po-empty">Nothing ordered for this filter.</td></tr>}</tbody></table></div></section></div>;
}

/* ---------- vendors ---------- */
function Vendors({ vendors, setVendors, orders, onView, setVendorFilter, create }: Data) {
  const [q, setQ] = useState('');
  const rows = vendors.filter(v => !q || JSON.stringify(v).toLowerCase().includes(q.toLowerCase()));
  const set = (id: string, patch: Partial<Vendor>) => setVendors(v => v.map(x => x.id === id ? { ...x, ...patch } : x));
  return <div className="page"><PageHead eyebrow="Purchase" title="Vendors" subtitle="Who 1CG buys from. Click any cell to change it." actions={<><Button secondary onClick={() => openImport('vendors')}>Import</Button><Button secondary onClick={() => exportList(findList('vendors')!)}>Export</Button><Button icon="plus" onClick={() => setVendors(v => [...v, { id: `v${Date.now()}`, name: 'New vendor', contact: '', phone: '', email: '', leadDays: 14, notes: '' }])}>New vendor</Button></>} />
    <div className="mo-filters"><label className="prod-field"><span>Search</span><input value={q} onChange={e => setQ(e.target.value)} placeholder="Vendor, contact, notes" /></label><span className="spacer" /><span className="record-count">{rows.length} vendors</span></div>
    <section className="table-panel"><div className="table-wrap"><table className="po-edit-table"><thead><tr><th>Vendor</th><th>Contact</th><th>Phone</th><th>Email</th><th>Lead time (days)</th><th>Orders</th><th>Still to receive</th><th>Notes</th><th /></tr></thead><tbody>
      {rows.map(v => { const mine = orders.filter(o => o.vendor === v.name); return <tr key={v.id}>
        <td><input value={v.name} onChange={e => set(v.id, { name: e.target.value })} /></td><td><input value={v.contact} onChange={e => set(v.id, { contact: e.target.value })} /></td><td><input value={v.phone} onChange={e => set(v.id, { phone: e.target.value })} /></td><td><input value={v.email} onChange={e => set(v.id, { email: e.target.value })} /></td><td><input className="po-num" type="number" min={0} value={v.leadDays} onChange={e => set(v.id, { leadDays: Number(e.target.value) || 0 })} /></td>
        <td><button className="po-link" onClick={() => { setVendorFilter(v.name); onView('orders') }}>{mine.length}</button></td><td>{mine.filter(o => receiptStatus(o) === 'Waiting' || receiptStatus(o) === 'Partly received').length}</td><td><input value={v.notes} onChange={e => set(v.id, { notes: e.target.value })} /></td>
        <td className="po-line-actions"><button title="New RFQ for this vendor" onClick={() => create({ vendor: v.name })}><Icon name="plus" size={13} /></button><button title="Remove vendor" onClick={async () => { if (!mine.length || await sure(`Remove ${v.name}?`, `This vendor has ${mine.length} order${mine.length === 1 ? '' : 's'}. The orders stay.`)) setVendors(x => x.filter(y => y.id !== v.id)) }}><Icon name="close" size={13} /></button></td></tr> })}
    </tbody></table></div></section></div>;
}

/** The Purchases tab on a project: this job's orders, with a New button that fills in the job. */
export function JobPurchases({ job, name }: { job: string; name: string }) {
  const orders = read<PurchaseOrder[]>(PO_KEY, poSeed).filter(o => o.job === job).map(o => withReceived(o));
  const openPo = (id: string) => { localStorage.setItem('purchase.selected', id); goTo('purchase:po') };
  const make = () => { const all = read<PurchaseOrder[]>(PO_KEY, poSeed), num = Math.max(239, ...all.map(o => Number(o.ref.slice(1)) || 0)) + 1, p: PurchaseOrder = { id: `po-${Date.now()}`, ref: `P${String(num).padStart(5, '0')}`, vendor: vendorSeed[0].name, vendorRef: '', job, buyer: 'Shipping Receiving', state: 'draft', ordered: nowLocal(), expected: nowLocal(), deliverTo: 'HQ/Pit Zone', notes: '', lines: [], log: [{ at: stamp(), who: 'Anthony', text: 'RFQ created from the project.' }] }; localStorage.setItem(PO_KEY, JSON.stringify([p, ...all])); openPo(p.id) };
  const qty = orders.reduce((a, p) => a + totals(p).qty, 0), rec = orders.reduce((a, p) => a + totals(p).rec, 0);
  return <div className="page"><PageHead eyebrow={`${job} ${name}`} title="Purchases" subtitle="Everything ordered for this job and whether it's here." actions={<Button icon="plus" onClick={make}>New purchase order</Button>} />
    <div className="summary-strip"><span><b>{orders.length}</b> Orders</span><span><b>{rec}/{qty}</b> Pieces received</span><span><b>{orders.filter(o => receiptStatus(o) === 'Waiting' || receiptStatus(o) === 'Partly received').length}</b> Still to come</span></div>
    <section className="table-panel"><div className="table-wrap"><table><thead><tr><th>Reference</th><th>Vendor</th><th>Order date</th><th>Expected</th><th>Parts</th><th>Received</th><th>Status</th></tr></thead><tbody>
      {orders.map(p => <tr key={p.id} onClick={() => openPo(p.id)}><td><strong>{p.ref}</strong></td><td>{p.vendor}</td><td>{when(p.ordered)}</td><td>{when(p.expected)}</td><td>{p.lines.map(l => l.product).join(', ')}</td><td>{totals(p).rec}/{totals(p).qty}</td><td><Status>{tone(p)}</Status></td></tr>)}
      {orders.length === 0 && <tr><td colSpan={7} className="po-empty">No purchase orders for this job yet.</td></tr>}</tbody></table></div></section></div>;
}
