// Consolidated app menus (Cam 12/1: "no dead limbs").
// 54 tabs -> 22 groups. Pages people use are grouped under one tab with a small second row;
// pages nobody uses (0 records in Odoo since Oct 1) or that duplicate another page are off the menu
// but still open from the links that need them. Every group says what it's for.
import './Nav.css';

import { useEffect, useRef, useState } from 'react';

// `more`: pages kept one click away under "More", so the row itself stays at six or fewer.
type Group = { label: string; purpose: string; views: [string, string][]; more?: [string, string][]; also?: string[] };
export const NAV: Record<string, Group[]> = {
  projects: [
    { label: 'All projects', purpose: 'Every job at a glance. Open one to see everything about it.', views: [['list', 'All projects']] },
    { label: 'Project', purpose: 'Everything about one job: the building, record, schedule, files, money and team.', views: [['overview', 'Record'], ['live', 'Job'], ['schedule', 'Sequences'], ['documents', 'Documents'], ['purchases', 'Purchases'], ['directory', 'Team']], more: [['statuslog', 'Status log'], ['pictures', 'Pictures'], ['packing', 'Packing lists'], ['budgets', 'Labor budgets'], ['confirmations', 'Order confirmations']] },
    { label: 'Workflow', purpose: "Where each job is in 1CG's steps, and the constructability review.", views: [['workflow', 'Workflow'], ['review', 'Review']] },
    { label: 'Fabrication issues', purpose: 'Damaged, wrong or missing material from vendors, and the labor it cost (the F.I.L. Excel).', views: [['issues', 'Fabrication issues']] },
  ],
  production: [
    { label: 'Shop floor', purpose: 'What every station is working on right now. Start, log and finish work here.', views: [['shop', 'Shop floor']] },
    { label: 'Manufacturing orders', purpose: 'Create and set up MOs: frames, components, worksheets, times.', views: [['orders', 'Manufacturing orders']], also: ['new', 'detail'] },
    { label: 'Work orders', purpose: 'Every station task, each department\'s queue, and the hours spent.', views: [['workorders', 'Work orders & QC'], ['todo', 'Department queues'], ['time', 'Time tracking']] },
    { label: 'Planning', purpose: 'Load by day against capacity, the machines, and how each product flows.', views: [['planning', 'Planning'], ['workcenters', 'Work centers'], ['groups', 'Product routes']] },
    { label: 'CMF quotes', purpose: 'Quote CMF work, get PM approval, then turn it into tasks.', views: [['cmf', 'CMF quotes']] },
  ],
  // 1:1 copy of 1CG's Odoo Inventory menu (Cam 12/2), then the portal's own extra pages under "1CG".
  inventory: [
    { label: 'All Sticks', purpose: 'Inventory starts here: every stick on hand, with drops, QC and the rest around it.', views: [['overview', 'All Sticks']] },
    { label: 'Operations', purpose: 'Transfers · Jobs · Adjustments · Procurement', views: [['opsoverview', 'Overview'], ['receipts', 'Receipts'], ['deliveries', 'Deliveries'], ['internal', 'Internal'], ['manufacturings', 'Manufacturings'], ['batch', 'Batch Transfers'], ['wave', 'Wave Transfers'], ['counts', 'Physical Inventory'], ['scrap', 'Scrap'], ['replenish', 'Replenishment']], also: ['transfer', 'pick'] },
    { label: 'Products', purpose: 'Products, variants and lots (lot = job number).', views: [['products', 'Products'], ['variants', 'Product Variants'], ['lots', 'Lots / Serial Numbers']] },
    { label: 'Job Tracking', purpose: 'Sticks, drops, QC, doors, frames and shipping, per job.', views: [['qcarea', 'In QC Area'], ['failedqc', 'Failed QC Material'], ['dropsonhand', 'Drops on Hand'], ['remnant', 'Remnant Rack'], ['doors', 'All Doors'], ['doornumbers', 'Assign Door Numbers'], ['smalldrops', 'Small Drops / Scrap Review'], ['correctqty', 'Correct Received Quantity'], ['workorders', 'Work Orders'], ['loadlists', 'Load Lists'], ['readyship', 'Ready to Ship'], ['frames', 'Finished Frames'], ['verifications', 'Material Verifications'], ['jobreport', 'Job Material Report']], also: ['sticks'] },
    { label: 'Reporting', purpose: 'Stock, locations, moves and valuation.', views: [['stockreport', 'Stock'], ['stock', 'Locations'], ['moves', 'Moves History'], ['analysis', 'Moves Analysis'], ['valuation', 'Valuation']] },
    { label: 'Configuration', purpose: 'Warehouse Management · Products · Units of Measures · Delivery', views: [['warehouses', 'Warehouses'], ['optypes', 'Operations Types'], ['locationscfg', 'Locations'], ['routes', 'Routes'], ['rules', 'Rules'], ['storagecats', 'Storage Categories'], ['putaway', 'Putaway Rules'], ['categories', 'Product Categories'], ['attributes', 'Attributes'], ['uomcats', 'UoM Categories'], ['carriers', 'Delivery Methods']] },
    { label: '1CG', purpose: "The portal's own receiving and shop pages that Odoo doesn't have.", views: [['confirmations', 'Order confirmations'], ['takeoffs', 'Take offs'], ['inspections', 'Inspections'], ['loads', 'Truck loads'], ['supplies', 'Supplies'], ['locations', 'Racks']], also: ['tracking', 'drops'] },
  ],
  purchase: [
    { label: 'Orders', purpose: 'Orders to vendors: make one, confirm it, and it becomes the Inventory receipt.', views: [['orders', 'Purchase orders'], ['rfq', 'Drafts (RFQs)']], also: ['po'] },
    { label: 'Needs ordering', purpose: "What's low, why, and how much to order, by vendor.", views: [['needs', 'Needs ordering'], ['items', 'Items']] },
    { label: 'Waiting to arrive', purpose: 'Confirmed orders that are not fully here yet.', views: [['toreceive', 'Waiting to arrive']] },
    { label: 'Ordered by job', purpose: 'Every part ordered for a job and color, and how much has come in.', views: [['lines', 'Ordered by job']] },
    { label: 'Vendors', purpose: 'Who we buy from, their contacts and lead times.', views: [['vendors', 'Vendors']] },
  ],
  employees: [
    { label: 'Attendance', purpose: 'Who clocked in, on what job and cost code.', views: [['attendance', 'Attendance']], also: ['kiosk', 'directory'] },
    { label: 'Timesheets', purpose: 'Weekly hours for payroll, by company.', views: [['timesheets', 'Timesheets']] },
    { label: 'People', purpose: 'Missed and late days, vacation, Saturdays, evaluations and pay for each person.', views: [['missed', 'Missed & late'], ['timeoff', 'Vacation & holidays'], ['saturdays', 'Saturdays'], ['evaluations', 'Evaluations'], ['rates', 'Pay rates']] },
  ],
  teams: [
    { label: 'Channels', purpose: 'Department channels: posts, files and notes.', views: [['channels', 'Posts'], ['files', 'All files']], also: ['activity', 'calendar'] },
    { label: 'Chat', purpose: 'Direct and group messages.', views: [['chat', 'Chat']] },
  ],
  contacts: [
    { label: 'Contacts', purpose: 'Vendors, painters, trucking, supplies and facility contacts.', views: [['contacts', 'Contacts']] },
    { label: 'Company directory', purpose: '1CG office, project and shop people.', views: [['directory', 'Company directory']] },
  ],
};

const groupOf = (page: string, view: string) => NAV[page]?.find(g => g.views.some(([v]) => v === view) || g.more?.some(([v]) => v === view) || g.also?.includes(view));

function More({ items, view, setView }: { items: [string, string][]; view: string; setView: (v: string) => void }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLSpanElement>(null), current = items.find(([v]) => v === view);
  useEffect(() => { if (!open) return; const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }; document.addEventListener('mousedown', close); return () => document.removeEventListener('mousedown', close) }, [open]);
  return <span className="nav-more" ref={box} onKeyDown={e => { if (e.key === 'Escape') setOpen(false) }}>
    <button className={current ? 'active' : ''} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(o => !o)}>{current ? current[1] : 'More'} <span aria-hidden="true">▾</span></button>
    {open && <span className="nav-more-menu" role="menu">{items.map(([v, l]) => <button key={v} role="menuitem" className={view === v ? 'active' : ''} onClick={() => { setView(v); setOpen(false) }}>{l}</button>)}</span>}
  </span>;
}

/** The app's tab row plus, when the open group has more than one page, a second row. */
export function GroupedNav({ page, label, view, setView }: { page: string; label: string; view: string; setView: (v: string) => void }) {
  const groups = NAV[page];
  if (!groups) return null;
  const active = groupOf(page, view);
  return <>
    <nav className="subnav"><strong>{label}</strong>{groups.map(g => <button key={g.label} title={g.purpose} className={active === g ? 'active' : ''} onClick={() => { if (active !== g) setView(g.views[0][0]) }}>{g.label}</button>)}</nav>
    {active && active.views.length > 1 && <nav className="subnav2" aria-label={`${active.label} pages`}><span className="subnav2-purpose">{active.purpose}</span>{active.views.map(([v, l]) => <button key={v} className={view === v ? 'active' : ''} onClick={() => setView(v)}>{l}</button>)}{active.more && <More items={active.more} view={view} setView={setView} />}</nav>}
  </>;
}
