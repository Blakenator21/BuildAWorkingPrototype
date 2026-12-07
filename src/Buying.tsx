// Purchase's ordering help: what needs ordering and why, the items behind it, what else to add to an order,
// and the vendor email a person checks and sends. Nothing is ordered or emailed by itself.
import { useEffect, useMemo, useState } from 'react';
import { Button, Icon, PageHead } from './App';
import { addSupply, alsoOrder, buyItems, checkAlerts, draftItems, isLow, itemLog, left, postReceipts, read, readAlerts, readOrders, readVendors, removeItem, saveItems, setAlert, setItem, setSummary, snoozed, suggest, VENDOR_KEY, whyLow, whySoon, type Also, type BuyItem, type ItemPatch } from './buy-store';
import { businessContacts, type BusinessContact } from './collaboration-data';
import { addLists, exportList, exportPlain, findList, Frame, openImport } from './DataIO';
import { people } from './production-data';
import type { PurchaseOrder, Vendor } from './purchase-data';
import { sure, todayISO } from './Shared';
import { addDays, shortDay } from './today';
import './Buying.css';

const tell = (m: string) => window.dispatchEvent(new CustomEvent('portal-notify', { detail: m }));
const goTo = (t: string) => window.dispatchEvent(new CustomEvent('portal-navigate', { detail: t }));
const openPo = (id: string) => { localStorage.setItem('purchase.selected', id); goTo('purchase:po') };
const openRef = (ref: string) => { const p = readOrders().find(o => o.ref === ref); if (p) openPo(p.id) };
const CHANGES = ['purchase-change', 'inv1-change', 'portal-remount'];

/** Redraws when an order, a count or a receipt changes. */
function useItems(): BuyItem[] {
  const [n, bump] = useState(0);
  useEffect(() => { const r = () => bump(x => x + 1); CHANGES.forEach(c => window.addEventListener(c, r)); return () => CHANGES.forEach(c => window.removeEventListener(c, r)) }, []);
  return useMemo(() => buyItems(), [n]); // eslint-disable-line react-hooks/exhaustive-deps
}

addLists(() => [{
  id: 'buyitems', group: 'Purchase', title: 'Items to keep in stock', page: 'purchase:items', keys: ['name'],
  fields: [{ k: 'name', l: 'Item', also: ['Product', 'Supply'] }, { k: 'part', l: 'Part #', also: ['Part # / link', 'Part number', 'SKU'] }, { k: 'vendor', l: 'Vendor' }, { k: 'place', l: 'Location', also: ['Area'] }, { k: 'unit', l: 'Unit' }, { k: 'onHand', l: 'On hand', t: 'num', also: ['Last count', 'Count', 'Qty'] }, { k: 'reserved', l: 'Reserved', t: 'num' }, { k: 'onOrder', l: 'On order', t: 'num', ro: true }, { k: 'min', l: 'Min', t: 'num', also: ['Minimum', 'Reorder at (min)', 'Reorder at'] }, { k: 'max', l: 'Max', t: 'num', also: ['Maximum', 'Fill to (max)', 'Fill to'] }, { k: 'pack', l: 'Pack size', t: 'num' }, { k: 'moq', l: 'Minimum order', t: 'num', also: ['MOQ', 'Min order'] }, { k: 'lead', l: 'Lead time (days)', t: 'num', also: ['Lead time', 'Lead days'] }],
  rows: () => buyItems().map(i => ({ id: i.id, name: i.name, part: i.part, vendor: i.vendor, place: i.place, unit: i.unit, onHand: i.onHand, reserved: i.reserved, onOrder: i.onOrder, min: i.min, max: i.max, pack: i.pack, moq: i.moq, lead: i.lead })),
  write: rows => saveItems(rows as ({ id: string } & ItemPatch)[]),
}]);

/** A cell you type in. Enter saves, Esc puts it back. */
function Cell({ value, num, label, list, save }: { value: string | number | undefined; num?: boolean; label: string; list?: string; save: (v: string) => void }) {
  const was = String(value ?? ''), [text, setText] = useState(was);
  useEffect(() => setText(was), [was]);
  const keep = () => { const t = text.trim(); if (t === was) return; if (num && t !== '' && !(Number(t) >= 0)) { setText(was); return } save(t) };
  return <input aria-label={label} list={list} inputMode={num ? 'decimal' : undefined} className={num ? 'po-num' : ''} value={text} onChange={e => setText(e.target.value)} onBlur={keep} onFocus={e => num && e.target.select()} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); const el = e.currentTarget; setText(was); requestAnimationFrame(() => el.blur()) } }} />;
}

/* ---------- needs ordering ---------- */
export function NeedsView({ onItem }: { onItem: (id: string) => void }) {
  const items = useItems(), alerts = readAlerts(), vendors = readVendors();
  const [q, setQ] = useState(''), [close, setClose] = useState(false), [hidden, setHidden] = useState(false), [qty, setQty] = useState<Record<string, number>>({}), [off, setOff] = useState(new Set<string>());
  const rows = items.map(i => ({ i, low: isLow(i), why: isLow(i) ? whyLow(i) : whySoon(i, vendors) ?? '' })).filter(x => (x.low || (close && x.why)) && (!q || `${x.i.name} ${x.i.part} ${x.i.vendor}`.toLowerCase().includes(q.toLowerCase())));
  const names = [...new Set(rows.map(x => x.i.vendor))].sort((a, b) => Number(!a) - Number(!b) || a.localeCompare(b)), sleeping = names.filter(v => snoozed(alerts.vendors[v]));
  const want = (i: BuyItem) => qty[i.id] ?? suggest(i), picked = (x: { i: BuyItem; low: boolean }) => !x.i.drafts.length && (x.low ? !off.has(x.i.id) : off.has(`+${x.i.id}`));
  const flip = (x: { i: BuyItem; low: boolean }) => setOff(o => { const n = new Set(o), k = x.low ? x.i.id : `+${x.i.id}`; if (!n.delete(k)) n.add(k); return n });
  const draft = (vendor: string) => { const list = rows.filter(x => x.i.vendor === vendor && picked(x) && want(x.i) > 0); if (!list.length) return; const p = draftItems(vendor, list.map(x => ({ item: x.i, qty: want(x.i) }))); tell(`${list.length} ${list.length === 1 ? 'item' : 'items'} on ${p.ref}. Check it, then confirm it.`); openPo(p.id) };
  const setup = items.filter(i => !i.min).length;
  return <div className="page"><PageHead eyebrow="Purchase" title="Needs ordering" subtitle="Low means on hand + on order - reserved is at or below the minimum. Nothing is ordered until a person confirms it." actions={<><Button secondary onClick={() => exportPlain('Needs ordering', rows.map(x => ({ Vendor: x.i.vendor, Item: x.i.name, 'Part #': x.i.part, Why: x.why, 'On hand': x.i.onHand, 'On order': x.i.onOrder, Reserved: x.i.reserved, Min: x.i.min, Max: x.i.max ?? '', Order: want(x.i), Unit: x.i.unit })))}>Export</Button><Button secondary onClick={() => goTo('purchase:items')}>All items</Button></>} />
    <div className="mo-filters"><label className="prod-field"><span>Search</span><input value={q} onChange={e => setQ(e.target.value)} placeholder="Item, part, vendor" /></label>
      <label className="po-toggle"><input type="checkbox" checked={close} onChange={e => setClose(e.target.checked)} /> Show close to minimum too</label>
      {sleeping.length > 0 && <label className="po-toggle"><input type="checkbox" checked={hidden} onChange={e => setHidden(e.target.checked)} /> Show {sleeping.length} snoozed</label>}
      <label className="po-toggle"><input type="checkbox" checked={alerts.summary} onChange={e => setSummary(e.target.checked)} /> Daily summary under the bell</label>
      <span className="spacer" />{setup > 0 && <button className="po-link" onClick={() => goTo('purchase:items')}>{setup} without a minimum</button>}<span className="record-count">{rows.filter(x => x.low).length} low</span></div>
    <section className="table-panel"><div className="table-wrap"><table className="buy-needs"><thead><tr><th className="po-check" /><th>Item</th><th>Why</th><th className="oi-num">On hand</th><th className="oi-num">On order</th><th className="oi-num">Reserved</th><th className="oi-num">Min</th><th className="oi-num">Max</th><th className="oi-num">Order</th><th>Draft</th></tr></thead>
      {names.filter(v => hidden || !sleeping.includes(v)).map(v => { const list = rows.filter(x => x.i.vendor === v), a = alerts.vendors[v], lead = vendors.find(x => x.name === v)?.leadDays, n = list.filter(picked).length; return <tbody key={v || 'none'}>
        <tr className="buy-vendor"><td colSpan={10}><div><strong>{v || 'No vendor yet'}</strong><small>{list.filter(x => x.low).length} low{lead ? `, ${lead} day lead time` : ''}{snoozed(a) ? `, snoozed until ${shortDay(a!.snooze!)}` : ''}</small>
          {v ? <><label>Assigned to <select value={a?.who ?? ''} onChange={e => setAlert(v, { who: e.target.value })}><option value="">Nobody</option>{people.map(p => <option key={p.id}>{p.name}</option>)}</select></label>
            {snoozed(a) ? <button className="buy-quiet" onClick={() => setAlert(v, { snooze: '' })}>Wake up</button> : <label>Snooze <select value="" onChange={e => { if (e.target.value) { setAlert(v, { snooze: addDays(todayISO(), Number(e.target.value)) }); tell(`${v} snoozed`) } }}><option value="">Not now</option><option value="1">Until tomorrow</option><option value="3">3 days</option><option value="7">1 week</option></select></label>}
            <Button secondary disabled={!n} onClick={() => draft(v)}>{n ? `Draft order (${n})` : 'Draft order'}</Button></> : <span>Open an item to pick its vendor.</span>}</div></td></tr>
        {list.map(x => { const i = x.i; return <tr key={i.id} className={x.low ? '' : 'buy-close'}>
          <td className="po-check"><input type="checkbox" aria-label={`Order ${i.name}`} disabled={!!i.drafts.length || !v} checked={picked(x)} onChange={() => flip(x)} /></td>
          <td><button className="po-link" onClick={() => onItem(i.id)}>{i.name}</button>{i.part && <small className="cell-sub">{i.part}</small>}</td><td>{x.why}</td>
          <td className={`oi-num ${x.low ? 'po-late' : ''}`}>{i.onHand}</td><td className="oi-num">{i.onOrder ? <button className="po-link" title={i.orders.join(', ')} onClick={() => openRef(i.orders[0])}>{i.onOrder}</button> : 0}</td><td className="oi-num">{i.reserved}</td><td className="oi-num">{i.min}</td><td className="oi-num">{i.max ?? <span title="No max set, so it fills to twice the minimum">{i.min * 2}*</span>}</td>
          <td className="oi-num buy-qty"><Cell num label={`Order quantity for ${i.name}`} value={want(i)} save={t => setQty(o => ({ ...o, [i.id]: Number(t) || 0 }))} /> {i.unit}</td>
          <td>{i.drafts.map(d => <button key={d.ref} className="po-link" title={`${d.qty} on this draft`} onClick={() => openPo(d.id)}>{d.ref}</button>)}</td></tr> })}</tbody> })}
      {names.filter(v => hidden || !sleeping.includes(v)).length === 0 && <tbody><tr><td colSpan={10} className="po-empty">{q ? 'Nothing matches.' : sleeping.length ? 'Everything low is snoozed.' : 'Nothing is at or below its minimum.'}</td></tr></tbody>}</table></div></section>
    <p className="oi-foot">* No max is set, so it fills to twice the minimum. Counts come from <button className="po-link" onClick={() => goTo('inventory:supplies')}>Supplies</button> and <button className="po-link" onClick={() => goTo('inventory:replenish')}>Replenishment</button>.</p></div>;
}

/* ---------- items ---------- */
export function ItemsView({ selected, select }: { selected: string; select: (id: string) => void }) {
  const items = useItems(), vendors = [...new Set([...readVendors().map(v => v.name), ...items.map(i => i.vendor)])].filter(Boolean).sort();
  const [q, setQ] = useState(''), [vendor, setVendor] = useState(''), [only, setOnly] = useState('');
  const rows = items.filter(i => (!vendor || i.vendor === vendor) && (!only || (only === 'low' ? isLow(i) : only === 'setup' ? !i.min || !i.vendor : i.onOrder > 0)) && (!q || `${i.name} ${i.part} ${i.vendor} ${i.place}`.toLowerCase().includes(q.toLowerCase())));
  const i = items.find(x => x.id === selected);
  const num = (x: BuyItem, k: 'onHand' | 'reserved' | 'min' | 'max' | 'pack' | 'moq' | 'lead', label: string) => <td className="oi-num"><Cell num label={`${label}, ${x.name}`} value={x[k]} save={t => setItem(x, { [k]: t === '' ? (k === 'onHand' || k === 'reserved' || k === 'min' ? 0 : undefined) : Number(t) })} /></td>;
  return <div className="page"><PageHead eyebrow="Purchase" title="Items" subtitle="Everything 1CG keeps in stock and how it's ordered. Click any cell to change it." actions={<><Button secondary onClick={() => openImport('buyitems')}>Import</Button><Button secondary onClick={() => exportList(findList('buyitems')!)}>Export</Button><Button icon="plus" onClick={() => { setQ(''); setVendor(''); setOnly(''); select(addSupply()) }}>New item</Button></>} />
    <div className="mo-filters"><label className="prod-field"><span>Search</span><input value={q} onChange={e => setQ(e.target.value)} placeholder="Item, part, location" /></label><label className="prod-field"><span>Vendor</span><select value={vendor} onChange={e => setVendor(e.target.value)}><option value="">All vendors</option>{vendors.map(v => <option key={v}>{v}</option>)}</select></label>
      <label className="prod-field"><span>Show</span><select value={only} onChange={e => setOnly(e.target.value)}><option value="">All items</option><option value="low">Low</option><option value="order">On order</option><option value="setup">Needs a minimum or vendor</option></select></label><span className="spacer" /><span className="record-count">{rows.length} items</span></div>
    <datalist id="buy-vendors">{vendors.map(v => <option key={v} value={v} />)}</datalist>
    <div className={`inventory-record-layout ${i ? 'with-detail' : ''}`}><section className="table-panel"><div className="table-wrap"><table className="po-edit-table buy-items"><thead><tr><th>Item</th><th>Vendor</th><th className="oi-num">On hand</th><th className="oi-num">On order</th><th className="oi-num">Reserved</th><th className="oi-num">Min</th><th className="oi-num">Max</th><th className="oi-num">Pack size</th><th className="oi-num">Min order</th><th className="oi-num">Lead days</th><th>Unit</th><th /></tr></thead><tbody>
      {rows.map(x => <tr key={x.id} className={selected === x.id ? 'selected-row' : ''}><td><Cell label="Item" value={x.name} save={t => t && setItem(x, { name: t })} /></td><td><Cell label={`Vendor, ${x.name}`} list="buy-vendors" value={x.vendor} save={t => setItem(x, { vendor: t })} /></td>{num(x, 'onHand', 'On hand')}<td className="oi-num">{x.onOrder ? <button className="po-link" title={x.orders.join(', ')} onClick={() => openRef(x.orders[0])}>{x.onOrder}</button> : 0}</td>{num(x, 'reserved', 'Reserved')}{num(x, 'min', 'Min')}{num(x, 'max', 'Max')}{num(x, 'pack', 'Pack size')}{num(x, 'moq', 'Min order')}{num(x, 'lead', 'Lead days')}<td><Cell label={`Unit, ${x.name}`} value={x.unit} save={t => setItem(x, { unit: t })} /></td>
        <td className="po-line-actions"><button title={`Open ${x.name}`} onClick={() => select(x.id)}><Icon name="arrow" size={13} /></button></td></tr>)}
      {rows.length === 0 && <tr><td colSpan={12} className="po-empty">No items match.</td></tr>}</tbody></table></div></section>
      {i && <aside className="inventory-record-detail oi-form"><header><div><small>{i.kind === 'supply' ? 'SUPPLY' : 'STOCK PART'}</small><h2>{i.name}</h2></div><button onClick={() => select('')} aria-label="Close"><Icon name="close" /></button></header>
        <p className={isLow(i) ? 'buy-why po-late' : 'buy-why'}>{!i.min ? 'No minimum set, so it never shows as low.' : isLow(i) ? `Low: ${whyLow(i)}. Suggested order: ${suggest(i)} ${i.unit}.` : whySoon(i) ?? `${left(i)} available, minimum ${i.min}.`}</p>
        <div className="oi-fields buy-fields"><label><span>Part #</span><Cell label="Part #" value={i.part} save={t => setItem(i, { part: t })} /></label><label><span>Vendor</span><Cell label="Vendor" list="buy-vendors" value={i.vendor} save={t => setItem(i, { vendor: t })} /></label><label><span>Location</span><Cell label="Location" value={i.place} save={t => setItem(i, { place: t })} /></label>{i.used30 !== undefined && <label><span>Used, 30 days</span><b>{i.used30}</b></label>}</div>
        {(i.orders.length > 0 || i.drafts.length > 0) && <p className="buy-why">{i.orders.length > 0 && <>On order: {i.orders.map(r => <button key={r} className="po-link" onClick={() => openRef(r)}>{r}</button>)}</>}{i.drafts.length > 0 && <>Drafts: {i.drafts.map(d => <button key={d.id} className="po-link" onClick={() => openPo(d.id)}>{d.ref}</button>)}</>}</p>}
        <div className="record-actions"><Button secondary disabled={!i.vendor || i.drafts.length > 0} onClick={() => openPo(draftItems(i.vendor, [{ item: i, qty: suggest(i) }]).id)}>Add to a draft order</Button><Button secondary onClick={async () => { if (await sure(`Remove ${i.name}?`, `It also leaves ${i.kind === 'supply' ? 'Supplies' : 'Replenishment'}. Orders stay. Ctrl+Z brings it back.`)) { removeItem(i); select('') } }}>Remove</Button></div>
        <h3 className="buy-h">History</h3><ul className="buy-log">{itemLog(i.id).map((x, n) => <li key={n}>{x.text}<small>{x.who}, {x.at}</small></li>)}{itemLog(i.id).length === 0 && <li>No changes yet.</li>}</ul></aside>}</div></div>;
}

/* ---------- on an order: what else this vendor could send ---------- */
export function AlsoOrder({ order, add }: { order: PurchaseOrder; add: (a: Also) => void }) {
  const items = useItems(), list = useMemo(() => alsoOrder(order), [order.id, order.vendor, order.job, order.lines.map(l => l.product).join('|'), items]); // eslint-disable-line react-hooks/exhaustive-deps
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  return <section className="buy-also"><h3>While you're ordering from {order.vendor}</h3><ul>{(all ? list : list.slice(0, 6)).map(a => <li key={a.key}><span><strong>{a.name}</strong><small>{a.why.join('. ')}.</small></span><b>{a.qty} {a.unit}</b><Button secondary icon="plus" onClick={() => add(a)}>Add</Button></li>)}</ul>{list.length > 6 && <button className="po-link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${list.length - 6} more`}</button>}</section>;
}

/* ---------- the vendor email ---------- */
export type Mail = { to: string; subject: string; body: string };
const emailOf = (name: string) => { const v = readVendors().find(x => x.name === name); return v?.email || [...businessContacts, ...read<BusinessContact[]>('contacts.added.v1', [])].find(c => c.name === name)?.people[0]?.email || '' };
export function writeMail(p: PurchaseOrder, jobName: string): Mail {
  const po = p.state === 'purchase', day = (v: string) => new Date(v).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }), job = [p.job, jobName].filter(Boolean).join(' ');
  const lines = p.lines.map((l, i) => `${i + 1}. ${l.qty} ${l.unit}: ${[...new Set([l.product, l.description, l.color, l.length ? `${l.length} ft` : ''].filter(Boolean))].join(', ')}`);
  return {
    to: emailOf(p.vendor), subject: `${po ? 'Purchase order' : 'Request for quote'} ${p.ref}${job ? `, ${job}` : ''}, First Choice Glass`,
    body: [`Hello,`, po ? `Please process purchase order ${p.ref} for the items below.` : `Please send us a quote and lead time for the items below. Our reference is ${p.ref}.`, lines.join('\n'),
      [job && `Job: ${job}`, p.vendorRef && `Your reference: ${p.vendorRef}`, p.expected.slice(0, 10) > p.ordered.slice(0, 10) && `Needed by: ${day(p.expected)}`, 'Deliver to: First Choice Glass, Indian Trail, NC'].filter(Boolean).join('\n'), p.notes.trim(),
      po ? 'Please confirm that you received this order and send us the expected ship date.' : 'Please let us know if anything is not available.', `Best regards,\nAnthony\nFirst Choice Glass`].filter(Boolean).join('\n\n'),
  };
}
export function EmailDraft({ order: p, jobName, saved, save, sent, print, close }: { order: PurchaseOrder; jobName: string; saved?: Mail; save: (m?: Mail) => void; sent: () => void; print: () => void; close: () => void }) {
  const fresh = writeMail(p, jobName), [m, setM] = useState<Mail>(saved ?? fresh), set = (k: keyof Mail, v: string) => setM(x => ({ ...x, [k]: v }));
  const keep = () => { if (JSON.stringify(m) !== JSON.stringify(saved ?? fresh)) save(m) }, stale = !!saved && saved.body !== fresh.body;
  const copy = async () => { try { await navigator.clipboard.writeText(m.body); tell('Email text copied') } catch { tell('The browser blocked copying. Select the text and press Ctrl+C.') } };
  const link = `mailto:${encodeURIComponent(m.to)}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body.replace(/\n/g, '\r\n'))}`, long = link.length > 2000;
  return <Frame title={`Email to ${p.vendor}`} close={() => { keep(); close() }}>
    <div className="dio-body buy-mail"><p>Check it and change anything. The portal never sends it: you send it from your own mail app.</p>
      <label><span>To</span><input type="email" value={m.to} onChange={e => set('to', e.target.value)} placeholder="No email saved for this vendor" /></label><label><span>Subject</span><input value={m.subject} onChange={e => set('subject', e.target.value)} /></label><label><span>Message</span><textarea rows={15} value={m.body} onChange={e => set('body', e.target.value)} /></label>
      {stale && <p>The order may have changed since this was written. <button className="po-link" onClick={() => { setM(fresh); save(undefined) }}>Write it again from the order</button></p>}
      {long && <p>This one is long, and some mail apps cut long drafts off. Copy the text and paste it in to be safe.</p>}
      <div className="buy-mail-tools"><Button secondary onClick={copy}>Copy message</Button><Button secondary onClick={print}>Open {p.state === 'purchase' ? 'PO' : 'RFQ'} to attach</Button>{m.to && !emailOf(p.vendor) && readVendors().some(v => v.name === p.vendor) && <Button secondary onClick={() => { localStorage.setItem(VENDOR_KEY, JSON.stringify(readVendors().map((v): Vendor => v.name === p.vendor ? { ...v, email: m.to } : v))); window.dispatchEvent(new Event('purchase-change')); tell('Email saved on the vendor') }}>Save this address</Button>}</div></div>
    <footer><span>After you send it, mark it here.</span><Button secondary onClick={() => { keep(); sent(); close() }}>I sent it</Button><Button onClick={() => { keep(); window.location.href = link }}>Open in my mail app</Button></footer></Frame>;
}

/* ---------- always running: receipts update counts, and the bell follows ---------- */
export function BuyWatch() {
  useEffect(() => {
    let t: number | undefined, seen = '';
    const run = () => { t = undefined; try { postReceipts(); checkAlerts() } catch (e) { console.error('Ordering check failed', e) } };
    const soon = () => { if (t === undefined) t = window.setTimeout(run, 400) };
    // Inventory saves receipts and counts without an event, so look for a change every few seconds.
    const look = () => { const now = ['inventory.transfers.v1', 'inventory.supplies.v2', 'purchase.alerts.v1'].map(k => localStorage.getItem(k) ?? '').join('|') + todayISO(); if (now !== seen) { seen = now; soon() } };
    look(); const every = window.setInterval(look, 3000); CHANGES.forEach(c => window.addEventListener(c, soon));
    return () => { clearTimeout(t); clearInterval(every); CHANGES.forEach(c => window.removeEventListener(c, soon)) };
  }, []);
  return null;
}
