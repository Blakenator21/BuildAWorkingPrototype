import { FindAnything, PinnedPages, RuleWatch, SettingsHost } from './Personal';
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ProductionPage } from './ProductionModule';
import type { ProjectsPage } from './ProjectsModule';
import type { InventoryPage } from './InventoryModule';
import type { PurchasePage } from './PurchaseModule';
// Audit 12/4: each app's code loads when it is first opened, instead of all at start-up.
const ProductionModule = lazy(() => import('./ProductionModule').then(m => ({ default: m.ProductionModule })));
const ProjectsModule = lazy(() => import('./ProjectsModule').then(m => ({ default: m.ProjectsModule })));
const InventoryModule = lazy(() => import('./InventoryModule').then(m => ({ default: m.InventoryModule })));
const PurchaseModule = lazy(() => import('./PurchaseModule').then(m => ({ default: m.PurchaseModule })));
const DataCenter = lazy(() => import('./DataCenter').then(m => ({ default: m.DataCenter })));
import { AttendanceMenu, EmployeesModule, type EmployeePage } from './EmployeesModule';
import { LivePill, LiveShopEngine } from './LiveShopEngine';
import { HomeCustom } from './HomeCustom';
import { GroupedNav } from './Nav';
import { TableEnhancer } from './TableEnhancer';
import { GlobalPeek } from './Peek';
import { GlobalUndo } from './Undo';
import './Polish.css';
import './Refine.css';
import { QoL } from './QoL';
import { SuccessBurst } from './LiveShop';
import { AskHost } from './Shared';
import { DataHost } from './DataIO';
import { BuyWatch } from './Buying';
import { openVendorDraft } from './buy-store';
import { seedMOs } from './production-data';
import { CommandPalette, ContactsModule, HomeDashboard as WorkingHome, MyWork, TeamsModule, myWorkTasks, noticeSeed, type AppNotice, type ContactsPage, type PortalTarget, type TeamsPage } from './CollaborationModule';

type Page = 'home' | 'mywork' | 'projects' | 'production' | 'inventory' | 'purchase' | 'employees' | 'teams' | 'contacts' | 'data';
type IconName =
  | 'grid'
  | 'briefcase'
  | 'factory'
  | 'boxes'
  | 'users'
  | 'message'
  | 'search'
  | 'bell'
  | 'clock'
  | 'plus'
  | 'arrow'
  | 'check'
  | 'chevron'
  | 'close'
  | 'file'
  | 'filter'
  | 'more'
  | 'menu'
  | 'cart';

const paths: Record<IconName, ReactNode> = {
  grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
  briefcase: <><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v2h4v-2"/></>,
  factory: <><path d="M3 21V9l6 3V8l6 4V5h6v16z"/><path d="M7 17h2m3 0h2m3 0h2"/></>,
  boxes: <><path d="m12 2 8 4-8 4-8-4zM4 6v8l8 4 8-4V6M12 10v8"/><path d="m4 14-2 1 8 4 2-1m8-4 2 1-8 4-2-1v4"/></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>,
  message: <><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"/><path d="M8 9h8m-8 4h5"/></>,
  search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  arrow: <path d="m9 18 6-6-6-6"/>,
  check: <path d="m5 12 4 4L19 6"/>,
  chevron: <path d="m8 10 4 4 4-4"/>,
  close: <path d="M6 6l12 12M18 6 6 18"/>,
  file: <><path d="M6 2h8l4 4v16H6z"/><path d="M14 2v5h5M9 13h6m-6 4h6"/></>,
  filter: <path d="M4 5h16l-6 7v6l-4 2v-8z"/>,
  more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16"/>,
  cart: <><path d="M3 4h2l2.4 11h11.2L21 8H6.3"/><circle cx="9" cy="19.5" r="1.4"/><circle cx="17" cy="19.5" r="1.4"/></>,
};

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{paths[name]}</svg>;
}

function notify(message: string) {
  window.dispatchEvent(new CustomEvent('portal-notify', { detail: message }));
}

function chooseFile(accept: string, message: string) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) notify(`${file.name} ${message}`);
  };
  input.click();
}

const apps: { id: Page; label: string; icon: IconName; description: string }[] = [
  { id: 'projects', label: 'Projects', icon: 'briefcase', description: 'Jobs, schedules and budgets' },
  { id: 'employees', label: 'Employees', icon: 'users', description: 'Attendance and team records' },
  { id: 'production', label: 'Production', icon: 'factory', description: 'Orders and shop floor' },
  { id: 'inventory', label: 'Inventory', icon: 'boxes', description: 'Stock, receipts and deliveries' },
  { id: 'purchase', label: 'Purchase', icon: 'cart', description: 'Orders to vendors and what is still coming' },
  { id: 'teams', label: 'Teams', icon: 'message', description: 'Channels, chat and files' },
  { id: 'contacts', label: 'Contacts', icon: 'users', description: 'Vendors and company directory' },
];

const subnav: Record<Page, string[]> = {
  home: [],
  mywork: [],
  projects: ['Projects', 'Overview', 'Workflow', 'Sequences & elevations', 'Documents', 'Directory', 'Review', 'Labor budgets', 'Status log', 'Order confirmations', 'Packing lists', 'Pictures', 'Fabrication issues'],
  production: ['Shop floor', 'Manufacturing orders', 'Product groups', 'Work orders & QC', 'To-do list', 'Time tracking', 'Planning', 'Work centers', 'CMF quotes'],
  purchase: [],
  inventory: ['Overview', 'Receipts', 'Delivery orders', 'Internal transfers', 'Pick components', 'Stock', 'Order confirmations', 'Take offs', 'Inspection reports', 'Job tracking', 'Drops', 'Supplies', 'Truck loads', 'Racks & locations', 'Products'],
  employees: ['Attendance', 'Kiosk mode', 'Timesheets', 'Directory', 'Missed & late days', 'Vacation & holidays', 'Saturdays worked', 'Evaluations', 'Pay rates'],
  teams: ['Channels', 'Chat', 'Activity', 'Calendar', 'Files'],
  contacts: ['Contacts', 'Company directory'],
  data: [],
};
const productionTabs:ProductionPage[]=['shop','orders','groups','workorders','todo','time','planning','workcenters','cmf'];
const projectTabs:ProjectsPage[]=['list','overview','workflow','schedule','documents','directory','review','budgets','statuslog','confirmations','packing','pictures','issues'];
const inventoryTabs:InventoryPage[]=['overview','receipts','deliveries','internal','pick','stock','confirmations','takeoffs','inspections','tracking','drops','supplies','loads','locations','products'];
const employeeTabs:EmployeePage[]=['attendance','kiosk','timesheets','directory','missed','timeoff','saturdays','evaluations','rates'];
const teamsTabs:TeamsPage[]=['channels','chat','activity','calendar','files'];
const contactsTabs:ContactsPage[]=['contacts','directory'];

const seedProjects = [
  { job: '24-116', name: 'Burnet Marketplace', customer: 'White Construction', pm: 'Ryan Cooper', stage: 'In fabrication', progress: 68, due: 'Dec 12' },
  { job: '24-120', name: 'Mueller Retail Center', customer: 'DPR Construction', pm: 'Melissa Turner', stage: 'Released', progress: 42, due: 'Dec 18' },
  { job: '24-124', name: 'RiverSouth Tower', customer: 'Harvey-Cleary', pm: 'Anthony Mendez', stage: 'Engineering', progress: 24, due: 'Jan 08' },
  { job: '25-003', name: 'St. David’s Expansion', customer: 'JE Dunn', pm: 'Mirelis Soto', stage: 'Planning', progress: 12, due: 'Jan 22' },
  { job: '25-007', name: 'EastVillage Offices', customer: 'Rogers-O’Brien', pm: 'Ryan Cooper', stage: 'On hold', progress: 8, due: 'Feb 02' },
];

const workOrders = [
  { mo: 'MO/00584', job: '24-116', sequence: 'Seq 05 · Level 7', center: 'Assembly Team 1', owner: 'Marco Ruiz', qty: '18 / 24', state: 'In progress' },
  { mo: 'MO/00585', job: '24-116', sequence: 'Seq 06 · Level 8', center: 'Rhino 1350', owner: 'Chase Hall', qty: '42 / 42', state: 'QC hold' },
  { mo: 'MO/00589', job: '24-120', sequence: 'Seq 02 · Storefront', center: 'Door Hardware', owner: 'Luis Garza', qty: '8 / 16', state: 'In progress' },
  { mo: 'MO/00591', job: '24-124', sequence: 'Seq 01 · Podium', center: 'Rhino 9700', owner: 'Sam Ortiz', qty: '0 / 36', state: 'Ready' },
  { mo: 'MO/00593', job: '24-120', sequence: 'Seq 03 · North', center: 'Wrapping Station', owner: 'Tina Brown', qty: '30 / 30', state: 'Done' },
];

const inventoryRows = [
  { ref: 'WH/IN/00418', type: 'Receipt', partner: 'Kawneer Company', job: '24-116', scheduled: 'Today, 10:30 AM', state: 'Ready' },
  { ref: 'WH/OUT/00291', type: 'Delivery', partner: 'Burnet Marketplace', job: '24-116', scheduled: 'Today, 1:00 PM', state: 'Waiting' },
  { ref: 'WH/IN/00419', type: 'Receipt', partner: 'Oldcastle BE', job: '24-120', scheduled: 'Tomorrow, 8:00 AM', state: 'Ready' },
  { ref: 'WH/INT/00176', type: 'Internal', partner: 'Rack A1 → Assembly', job: '24-124', scheduled: 'Nov 27', state: 'Draft' },
  { ref: 'WH/PICK/00304', type: 'Pick', partner: 'Rhino 1350', job: '24-116', scheduled: 'Nov 27', state: 'Ready' },
];

const employees = [
  { name: 'Marco Ruiz', initials: 'MR', role: 'Assembly Lead', department: 'Production', status: 'Clocked in', since: '6:58 AM', hours: '24.4' },
  { name: 'Chase Hall', initials: 'CH', role: 'CNC Programmer', department: 'Production', status: 'Clocked in', since: '7:12 AM', hours: '23.8' },
  { name: 'Silvia Torres', initials: 'ST', role: 'Receiving Coordinator', department: 'Inventory', status: 'Clocked in', since: '7:31 AM', hours: '22.9' },
  { name: 'Melissa Turner', initials: 'MT', role: 'Project Manager', department: 'Projects', status: 'Clocked in', since: '8:04 AM', hours: '24.1' },
  { name: 'Luis Garza', initials: 'LG', role: 'Door Hardware', department: 'Production', status: 'On break', since: '10:16 AM', hours: '21.6' },
  { name: 'Tina Brown', initials: 'TB', role: 'Wrapping Lead', department: 'Production', status: 'Out', since: 'Yesterday', hours: '18.5' },
];

export function Status({ children }: { children: ReactNode }) {
  const text = String(children).toLowerCase();
  const tone = text.includes('hold') || text === 'on hold' ? 'danger' : text.includes('progress') || text.includes('clocked') ? 'active' : text === 'done' || text === 'ready' || text === 'released' ? 'success' : 'neutral';
  return <span className={`status ${tone}`}><span className="status-dot"/>{children}</span>;
}

export function Button({ children, icon, secondary, onClick, disabled }: { children: ReactNode; icon?: IconName; secondary?: boolean; onClick?: () => void; disabled?: boolean }) {
  return <button type="button" className={secondary ? 'button secondary' : 'button'} onClick={onClick} disabled={disabled}>{icon && <Icon name={icon} size={15}/>} {children}</button>;
}

function Header({ page, setPage, productionView, setProductionView, projectsView, setProjectsView, inventoryView, setInventoryView, purchaseView, setPurchaseView, employeeView, setEmployeeView, teamsView, setTeamsView, contactsView, setContactsView, onSearch, onNotify, unread, mobile, setMobile }: { unread: number; page: Page; setPage: (p: Page) => void; productionView:ProductionPage; setProductionView:(v:ProductionPage)=>void; projectsView:ProjectsPage; setProjectsView:(v:ProjectsPage)=>void; inventoryView:InventoryPage; setInventoryView:(v:InventoryPage)=>void; purchaseView:PurchasePage; setPurchaseView:(v:PurchasePage)=>void; employeeView:EmployeePage; setEmployeeView:(v:EmployeePage)=>void; teamsView:TeamsPage;setTeamsView:(v:TeamsPage)=>void;contactsView:ContactsPage;setContactsView:(v:ContactsPage)=>void; onSearch: () => void; onNotify: () => void; mobile: boolean; setMobile: (x: boolean) => void }) {
  const [profileOpen, setProfileOpen] = useState(false);
  const [preferences,setPreferences]=useState(false);
  const [signedIn,setSignedIn]=useState(()=>localStorage.getItem('portal.session')!=='signed-out');
  const [activeSection, setActiveSection] = useState(0);
  useEffect(() => setActiveSection(0), [page]);
  return <>
    <header className="app-header">
      <button className="mobile-menu" onClick={() => setMobile(!mobile)} aria-label="Open menu"><Icon name="menu"/></button>
      <button className="brand" onClick={() => setPage('home')}><span className="brand-mark">1C</span><span>First Choice Glass</span></button>
      <nav className="app-nav">
        {apps.slice(0, 5).map(a => <button key={a.id} className={page === a.id ? 'active' : ''} onClick={() => setPage(a.id)}>{a.label}</button>)}
        <button className={page === 'teams' ? 'active' : ''} onClick={() => setPage('teams')}>Teams</button>
        <button className={page === 'contacts' ? 'active' : ''} onClick={() => setPage('contacts')}>Contacts</button>
      </nav>
      <div className="header-actions">
        <button className="search-trigger" onClick={onSearch}><Icon name="search" size={15}/><span>Search</span><kbd>Ctrl K</kbd></button>
        <LivePill/>
        <AttendanceMenu openAttendance={()=>{setPage('employees');setEmployeeView('attendance')}}/>
        <button className="icon-button dark" onClick={onNotify} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}><Icon name="bell" size={17}/>{unread > 0 && <span className="badge">{unread}</span>}</button>
        <button className="profile" onClick={() => setProfileOpen(!profileOpen)}><span className="avatar small">AM</span><span>{signedIn?'Anthony':'Signed out'}</span><Icon name="chevron" size={12}/></button>
      </div>
    </header>
    {profileOpen && <div className="profile-menu"><div><span className="avatar">AM</span><span><strong>Anthony Mendez</strong><small>Documentation admin</small></span></div><button onClick={() => { setPage('contacts');setContactsView('directory');setProfileOpen(false) }}>My profile</button><button onClick={() => setPreferences(!preferences)}>Preferences</button>{preferences&&<label className="profile-preference"><span>Row spacing</span><select defaultValue={localStorage.getItem('portal.density')||'standard'} onChange={e=>{localStorage.setItem('portal.density',e.target.value);document.documentElement.dataset.density=e.target.value}}><option value="compact">Compact</option><option value="standard">Standard</option><option value="roomy">Roomy</option></select></label>}<button onClick={() => {const next=!signedIn;setSignedIn(next);localStorage.setItem('portal.session',next?'signed-in':'signed-out');setProfileOpen(false);setPage('home')}}>{signedIn?'Sign out':'Sign in'}</button></div>}
    {page !== 'home' && page !== 'mywork' && page !== 'data' && <GroupedNav page={page} label={apps.find(a => a.id === page)?.label ?? ''} view={page==='production'?productionView:page==='projects'?projectsView:page==='inventory'?inventoryView:page==='purchase'?purchaseView:page==='employees'?employeeView:page==='teams'?teamsView:contactsView} setView={v=>{if(page==='production')setProductionView(v as ProductionPage);else if(page==='projects')setProjectsView(v as ProjectsPage);else if(page==='inventory')setInventoryView(v as InventoryPage);else if(page==='purchase')setPurchaseView(v as PurchasePage);else if(page==='employees')setEmployeeView(v as EmployeePage);else if(page==='teams')setTeamsView(v as TeamsPage);else setContactsView(v as ContactsPage)}}/>}
    {false && <nav className="subnav"><strong>{apps.find(a => a.id === page)?.label}</strong>{subnav[page].map((x, i) => <button className={(page==='production' ? productionView===productionTabs[i] : page==='projects' ? projectsView===projectTabs[i] : page==='inventory' ? inventoryView===inventoryTabs[i] : page==='employees' ? employeeView===employeeTabs[i] : page==='teams' ? teamsView===teamsTabs[i] : page==='contacts' ? contactsView===contactsTabs[i] : i === activeSection) ? 'active' : ''} key={x} onClick={() => { if(page==='production')setProductionView(productionTabs[i]);else if(page==='projects')setProjectsView(projectTabs[i]);else if(page==='inventory')setInventoryView(inventoryTabs[i]);else if(page==='employees')setEmployeeView(employeeTabs[i]);else if(page==='teams')setTeamsView(teamsTabs[i]);else if(page==='contacts')setContactsView(contactsTabs[i]);else setActiveSection(i) }}>{x}</button>)}</nav>}
  </>;
}

/** The sidebar numbers: open tasks on My work, and manufacturing orders still in Draft. */
function readCounts() {
  const stored = <T,>(key: string, fallback: T): T => { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback } catch { return fallback } };
  const done = stored<string[]>('mywork.done.v1', []), states = stored<Record<string, string>>('mo.state.v1', {}), extra = stored<{ id: string; state: string }[]>('mo.extra.v1', []);
  return { work: myWorkTasks.filter(t => !done.includes(t[1])).length, drafts: [...seedMOs, ...extra].filter(m => (states[m.id] ?? m.state) === 'draft').length };
}

function AppSidebar({ page, setPage, open, openKiosk }: { page: Page; setPage: (p: Page) => void; open: boolean; openKiosk:()=>void }) {
  const [counts, setCounts] = useState(readCounts);
  useEffect(() => { const timer = setInterval(() => setCounts(old => { const next = readCounts(); return next.work === old.work && next.drafts === old.drafts ? old : next }), 1500); return () => clearInterval(timer) }, []);
  return <aside className={`sidebar ${open ? 'open' : ''}`}>
    <div className="sidebar-section"><span className="sidebar-label">Workspace</span>
      <button className={page === 'home' ? 'active' : ''} onClick={() => setPage('home')}><Icon name="grid"/><span>Home</span></button>
      <button className={page==='mywork'?'active':''} onClick={() => setPage('mywork')}><Icon name="check"/><span>My work</span>{counts.work > 0 && <b title="Open tasks">{counts.work}</b>}</button>
    </div>
    <div className="sidebar-section"><span className="sidebar-label">Apps</span>
      {apps.map(a => <button key={a.id} className={page === a.id ? 'active' : ''} onClick={() => setPage(a.id)}><Icon name={a.icon}/><span>{a.label}</span>{a.id === 'production' && counts.drafts > 0 && <b title="Draft manufacturing orders">{counts.drafts}</b>}</button>)}
    </div>
    <PinnedPages/><div className="sidebar-bottom"><button className={page === 'data' ? 'active' : ''} onClick={() => setPage('data')}><Icon name="file"/><span>Data Center</span></button><button onClick={openKiosk}><Icon name="clock"/><span>Attendance kiosk</span></button><button onClick={()=>window.dispatchEvent(new Event('portal-settings'))}><Icon name="grid"/><span>Settings</span></button></div>
  </aside>;
}

export function PageHead({ eyebrow, title, subtitle, actions }: { eyebrow?: string; title: string; subtitle: string; actions?: ReactNode }) {
  return <div className="page-head"><div><div className="breadcrumb">{eyebrow || 'First Choice Glass'} <Icon name="arrow" size={12}/> {title}</div><h1>{title}</h1><p>{subtitle}</p></div>{actions && <div className="page-actions">{actions}</div>}</div>;
}

function Home({ setPage }: { setPage: (p: Page) => void }) {
  return <div className="home">
    <section className="hero">
      <Facade/>
      <div className="hero-content"><span className="eyebrow">TUESDAY, NOVEMBER 24</span><h1>Good morning, Anthony.</h1><p>Here’s what’s moving through the shop today.</p>
        <div className="launcher">{apps.slice(0,4).map(a => <button key={a.id} onClick={() => setPage(a.id)}><span className="app-icon"><Icon name={a.icon} size={28}/></span><strong>{a.label}</strong><small>{a.description}</small></button>)}</div>
      </div>
    </section>
    <div className="home-body">
      <section><div className="section-title"><h2>Recently visited</h2><button onClick={() => setPage('projects')}>View all</button></div>
        <div className="recent-grid">
          {[
            ['projects','24-116 · Burnet Marketplace','Project','18 min ago','68%'],
            ['production','MO/00584 · Sequence 05','Manufacturing order','42 min ago','18 / 24'],
            ['inventory','WH/IN/00418','Incoming receipt','1 hr ago','Ready'],
            ['employees','Today’s attendance','34 employees','2 hrs ago','31 in'],
          ].map((r) => <button className="recent-card" key={r[1]} onClick={() => setPage(r[0] as Page)}><span className="recent-icon"><Icon name={apps.find(a=>a.id===r[0])?.icon || 'file'}/></span><span><strong>{r[1]}</strong><small>{r[2]} · {r[3]}</small></span><b>{r[4]}</b></button>)}
        </div>
      </section>
      <div className="dashboard-grid">
        <section className="panel"><div className="panel-head"><h2>For you today</h2><button onClick={() => notify('Today view options opened')} aria-label="Today view options"><Icon name="more"/></button></div>
          <div className="task-list">
            {[['4 work orders need QC approval','Production','production'],['2 draft MOs are waiting to be planned','Production','production'],['Burnet sequence 06 is due today','Projects','projects'],['1 receiving check needs verification','Inventory','inventory']].map(t => <button key={t[0]} onClick={()=>setPage(t[2] as Page)}><span className="red-dot"/><span><strong>{t[0]}</strong><small>{t[1]}</small></span><Icon name="arrow" size={15}/></button>)}
          </div>
        </section>
        <section className="panel"><div className="panel-head"><h2>Shop activity</h2><span className="live-label"><span/> LIVE</span></div>
          <div className="activity-list">
            {[['MR','Marco started Assembly · MO/00584','4 min'],['ST','Silvia received WH/IN/00417','12 min'],['CH','Chase completed Rhino 1350 · MO/00585','26 min'],['MT','Melissa released Sequence 03','41 min']].map(x=><div key={x[1]}><span className="avatar">{x[0]}</span><span><strong>{x[1]}</strong><small>{x[2]} ago</small></span></div>)}
          </div>
        </section>
        <section className="panel"><div className="panel-head"><h2>This week</h2><button onClick={() => notify('Calendar view opened')}>Calendar</button></div>
          <div className="calendar-list">
            {[['TUE','24','Today','Kawneer delivery · 10:30 AM'],['WED','25','Tomorrow','Burnet coordination · 9:00 AM'],['THU','26','Thanksgiving','Shop closed'],['FRI','27','Friday','Reduced shop crew']].map(d=><div key={d[1]}><span className={d[2]==='Today'?'date active':'date'}><small>{d[0]}</small><b>{d[1]}</b></span><span><strong>{d[2]}</strong><small>{d[3]}</small></span></div>)}
          </div>
        </section>
      </div>
    </div>
  </div>;
}

function Facade() {
  return <svg className="facade" viewBox="0 0 1200 260" preserveAspectRatio="none" aria-hidden><g fill="none" stroke="currentColor" strokeWidth="1"><path d="M0 248h1200M30 248V138h150v110M55 138V94h90v44M210 248V105h210v143M245 105V74h140v31M460 248V152h130v96M630 248V62h235v186M675 62V35h145v27M900 248V125h160v123M1090 248V170h90v78"/>{[160,190,220].map(y=><path key={y} d={`M30 ${y}h150M210 ${y-55}h210M460 ${y+10}h130M630 ${y-90}h235M900 ${y-25}h160`}/>)}{[65,100,135,255,300,345,500,680,730,780,830,940,990].map(x=><path key={x} d={`M${x} 70v178`}/>)}</g></svg>;
}

function DataToolbar({ search, setSearch, onNew, label }: { search: string; setSearch: (x:string)=>void; onNew:()=>void; label:string }) {
  const [menu, setMenu] = useState<'filter'|'group'|null>(null);
  return <div className="data-toolbar"><Button icon="plus" onClick={onNew}>New {label}</Button><div className="table-search"><Icon name="search" size={15}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search records…"/></div><div className="toolbar-menu"><button className="tool-button" onClick={() => setMenu(menu === 'filter' ? null : 'filter')}><Icon name="filter" size={15}/> Filters</button>{menu === 'filter' && <div className="tool-popover"><button onClick={() => {setSearch('');setMenu(null)}}>Show all</button><button onClick={() => {setSearch('Ready');setMenu(null)}}>Ready</button><button onClick={() => {setSearch('In progress');setMenu(null)}}>In progress</button><button onClick={() => {setSearch('hold');setMenu(null)}}>Needs attention</button></div>}</div><div className="toolbar-menu"><button className="tool-button" onClick={() => setMenu(menu === 'group' ? null : 'group')}>Group by <Icon name="chevron" size={14}/></button>{menu === 'group' && <div className="tool-popover"><button onClick={() => {setMenu(null);notify('Grouped by status')}}>Status</button><button onClick={() => {setMenu(null);notify('Grouped by owner')}}>Owner</button><button onClick={() => {setMenu(null);notify('Default record order restored')}}>No grouping</button></div>}</div><span className="spacer"/><span className="record-count">1–5 of 5</span><button className="square-button" disabled aria-label="Previous page">‹</button><button className="square-button" disabled aria-label="Next page">›</button></div>;
}

function Projects({ onNew, toast }: { onNew:()=>void; toast:(x:string)=>void }) {
  const [search,setSearch]=useState('');
  const [selected,setSelected]=useState<(typeof seedProjects)[0]|null>(null);
  const [projects,setProjects]=useState(seedProjects);
  const filtered=projects.filter(p=>(p.job+p.name+p.customer+p.pm).toLowerCase().includes(search.toLowerCase()));
  if(selected) return <ProjectDetail project={selected} onBack={()=>setSelected(null)} onUpdate={(stage)=>{setProjects(p=>p.map(x=>x.job===selected.job?{...x,stage}:x));setSelected({...selected,stage});toast(`Project moved to ${stage}`)}}/>;
  return <div className="page"><PageHead title="Projects" subtitle="All active glazing projects, from engineering through closeout." actions={<><Button secondary onClick={() => chooseFile('.csv,.xlsx', 'imported successfully')}>Import</Button><Button icon="plus" onClick={onNew}>New project</Button></>}/>
    <div className="summary-strip"><span><b>14</b> Active projects</span><span><b>6</b> In fabrication</span><span><b>3</b> Need attention</span><span><b>2,416</b> Budget hours remaining</span></div>
    <section className="table-panel"><DataToolbar search={search} setSearch={setSearch} onNew={onNew} label="project"/>
      <div className="table-wrap"><table><thead><tr><th>Job</th><th>Project</th><th>Customer</th><th>Project manager</th><th>Stage</th><th>Fab progress</th><th>Next due</th><th/></tr></thead>
      <tbody>{filtered.map(p=><tr key={p.job} onClick={()=>setSelected(p)}><td><strong>{p.job}</strong></td><td><strong>{p.name}</strong></td><td>{p.customer}</td><td><Person name={p.pm}/></td><td><Status>{p.stage}</Status></td><td><div className="progress-cell"><span><i style={{width:`${p.progress}%`}}/></span><b>{p.progress}%</b></div></td><td>{p.due}</td><td><Icon name="arrow" size={15}/></td></tr>)}</tbody></table></div>
    </section>
  </div>;
}

function ProjectDetail({project,onBack,onUpdate}:{project:(typeof seedProjects)[0];onBack:()=>void;onUpdate:(s:string)=>void}) {
  const tabs=['Overview','Sequences & elevations','Fab schedule','Pricing','Files','Team','Activity']; const [tab,setTab]=useState('Overview');
  const [note,setNote]=useState('');
  const [notes,setNotes]=useState<string[]>([]);
  return <div className="page detail-page"><div className="detail-back"><button onClick={onBack}>Projects</button><Icon name="arrow" size={12}/><span>{project.job}</span></div>
    <div className="record-head"><div><span className="record-label">PROJECT</span><h1>{project.job} · {project.name}</h1><p>{project.customer} · Austin, Texas</p></div><div className="record-actions"><Button secondary icon="file" onClick={()=>setTab('Files')}>Documents</Button><Button secondary onClick={()=>window.print()}>Print scope</Button><Button icon="check" onClick={()=>onUpdate('Released')}>Release project</Button></div></div>
    <div className="stage-bar">{['Planning','Engineering','Released','In fabrication','Complete'].map((s,i)=><button key={s} className={project.stage===s?'current':i<2?'done':''} onClick={()=>onUpdate(s)}>{i<2&&<Icon name="check" size={13}/>} {s}</button>)}</div>
    <div className="smart-buttons"><button onClick={()=>setTab('Sequences & elevations')}><b>8</b><span>Sequences</span></button><button onClick={()=>notify('Manufacturing orders linked to this project opened')}><b>12</b><span>Manufacturing orders</span></button><button onClick={()=>setTab('Fab schedule')}><b>142</b><span>Frames</span></button><button onClick={()=>setTab('Fab schedule')}><b>68%</b><span>Fabrication</span></button><button onClick={()=>setTab('Files')}><b>4</b><span>Files due</span></button></div>
    <nav className="tabs">{tabs.map(t=><button className={t===tab?'active':''} onClick={()=>setTab(t)} key={t}>{t}</button>)}</nav>
    <div className="record-content"><section className="record-main"><h2>{tab}</h2>{tab==='Overview'?<div className="info-grid"><Info label="Project manager" value="Ryan Cooper"/><Info label="Estimator" value="Melissa Turner"/><Info label="Contract amount" value="$1,248,500"/><Info label="System" value="Curtain wall / storefront"/><Info label="Shop drawing approval" value="Approved · Nov 4"/><Info label="Target completion" value="January 16, 2027"/></div>:<EmptyTab title={tab}/>}<h2 className="subheading">Current fabrication</h2><div className="sequence-list">{['Sequence 05 · Level 7','Sequence 06 · Level 8','Sequence 07 · Penthouse'].map((s,i)=><div key={s}><span><strong>{s}</strong><small>{i===0?'Assembly · 18 of 24 frames':i===1?'QC hold · CNC complete':'Materials staged'}</small></span><div className="mini-progress"><i style={{width:`${[75,45,15][i]}%`}}/></div><b>{[75,45,15][i]}%</b></div>)}</div></section>
      <aside className="chatter"><h2>Activity</h2><div className="composer"><textarea value={note} onChange={e=>setNote(e.target.value)} placeholder="Log a note…"/><button onClick={()=>{if(note.trim()){setNotes([note,...notes]);setNote('');notify('Project note posted')}}}>Post</button></div>{notes.map((x,i)=><div className="chatter-item" key={i}><span className="avatar">AM</span><span><strong>Anthony Mendez</strong><p>{x}</p><small>Just now</small></span></div>)}{[['MT','Melissa Turner','Released Sequence 05 to fabrication.','Today, 9:12 AM'],['CH','Chase Hall','CNC programming complete for Sequence 06.','Yesterday, 3:48 PM'],['RC','Ryan Cooper','Uploaded approved shop drawings.','Nov 21, 11:30 AM']].map(x=><div className="chatter-item" key={x[3]}><span className="avatar">{x[0]}</span><span><strong>{x[1]}</strong><p>{x[2]}</p><small>{x[3]}</small></span></div>)}</aside></div>
  </div>;
}

function Info({label,value}:{label:string;value:string}){return <div className="info"><span>{label}</span><strong>{value}</strong></div>}
function EmptyTab({title}:{title:string}){return <div className="empty-tab"><Icon name="file" size={28}/><strong>{title}</strong><span>Project records and linked files appear here.</span></div>}
function Person({name}:{name:string}){return <span className="person"><span className="avatar tiny">{name.split(' ').map(x=>x[0]).join('')}</span>{name}</span>}

function Production({onNew}:{onNew:()=>void}){
  const [search,setSearch]=useState(''); const [rows,setRows]=useState(workOrders);
  const advance=(mo:string)=>setRows(rows.map(r=>r.mo===mo?{...r,state:r.state==='Done'?'Done':'In progress'}:r));
  return <div className="page"><PageHead title="Shop floor" subtitle="Live work orders by station, crew and current state." actions={<Button icon="plus" onClick={onNew}>New manufacturing order</Button>}/>
    <div className="summary-strip"><span><b>11</b> Running now</span><span><b>4</b> Waiting for QC</span><span><b>86</b> Frames completed today</span><span><b>92%</b> On standard time</span></div>
    <section className="table-panel"><DataToolbar search={search} setSearch={setSearch} onNew={onNew} label="order"/><div className="table-wrap"><table><thead><tr><th>Manufacturing order</th><th>Job / sequence</th><th>Work center</th><th>Crew lead</th><th>Quantity</th><th>State</th><th>Action</th></tr></thead><tbody>{rows.filter(r=>JSON.stringify(r).toLowerCase().includes(search.toLowerCase())).map(r=><tr key={r.mo}><td><strong>{r.mo}</strong></td><td><strong>{r.job}</strong><small className="cell-sub">{r.sequence}</small></td><td>{r.center}</td><td><Person name={r.owner}/></td><td className="tabular">{r.qty}</td><td><Status>{r.state}</Status></td><td><button className="row-action" onClick={()=>advance(r.mo)}>{r.state==='Ready'?'Start':r.state==='QC hold'?'Review QC':'Open'}</button></td></tr>)}</tbody></table></div></section>
  </div>;
}

function Inventory({onNew}:{onNew:()=>void}){
  const [search,setSearch]=useState('');
  return <div className="page"><PageHead title="Inventory overview" subtitle="Receipts, deliveries, internal transfers and material locations." actions={<Button icon="plus" onClick={onNew}>New transfer</Button>}/>
    <div className="operation-grid">{[['Receipts','7','3 late','Receipt'],['Delivery orders','5','2 ready','Delivery'],['Internal transfers','9','4 waiting','Internal'],['Pick components','12','6 ready','Pick']].map((x,i)=><button key={x[0]} onClick={()=>setSearch(x[3])}><span className="operation-icon"><Icon name={i===0?'boxes':i===1?'arrow':'file'} size={22}/></span><span><strong>{x[0]}</strong><small>{x[2]}</small></span><b>{x[1]}</b><Icon name="arrow" size={15}/></button>)}</div>
    <section className="table-panel"><div className="table-title"><h2>Today’s operations</h2><span>Live warehouse queue</span></div><DataToolbar search={search} setSearch={setSearch} onNew={onNew} label="transfer"/><div className="table-wrap"><table><thead><tr><th>Reference</th><th>Operation</th><th>Partner / destination</th><th>Job</th><th>Scheduled</th><th>State</th><th/></tr></thead><tbody>{inventoryRows.filter(r=>JSON.stringify(r).toLowerCase().includes(search.toLowerCase())).map(r=><tr key={r.ref}><td><strong>{r.ref}</strong></td><td>{r.type}</td><td>{r.partner}</td><td><strong>{r.job}</strong></td><td>{r.scheduled}</td><td><Status>{r.state}</Status></td><td><Icon name="arrow" size={15}/></td></tr>)}</tbody></table></div></section>
  </div>;
}

function Employees({onNew}:{onNew:()=>void}) {
  const [search,setSearch]=useState('');
  return <div className="page"><PageHead title="Attendance" subtitle="Today’s shop and office attendance, hours and exceptions." actions={<><Button secondary onClick={()=>notify('Kiosk mode opened and ready for employee ID entry')}>Kiosk mode</Button><Button icon="plus" onClick={onNew}>Add attendance</Button></>}/>
    <div className="summary-strip"><span><b>31</b> Clocked in</span><span><b>3</b> Out today</span><span><b>1</b> Late arrival</span><span><b>226.4</b> Hours today</span></div>
    <section className="table-panel"><DataToolbar search={search} setSearch={setSearch} onNew={onNew} label="attendance"/><div className="table-wrap"><table><thead><tr><th>Employee</th><th>Role</th><th>Department</th><th>Status</th><th>Since</th><th>Week hours</th><th/></tr></thead><tbody>{employees.filter(e=>JSON.stringify(e).toLowerCase().includes(search.toLowerCase())).map(e=><tr key={e.name}><td><Person name={e.name}/></td><td>{e.role}</td><td>{e.department}</td><td><Status>{e.status}</Status></td><td>{e.since}</td><td><strong>{e.hours}</strong> / 40</td><td><Icon name="arrow" size={15}/></td></tr>)}</tbody></table></div></section>
  </div>;
}

function Teams(){
  const [channel,setChannel]=useState('Production'); const [text,setText]=useState(''); const [messages,setMessages]=useState([['CH','Chase Hall','Sequence 06 is programmed and ready for the Rhino. I attached the updated worksheet.','9:42 AM'],['MR','Marco Ruiz','Got it. We’ll move it over after the current batch clears.','9:51 AM'],['MT','Melissa Turner','Burnet delivery moved to 1:00 PM. Silvia has the revised packing list.','10:14 AM']]);
  const send=()=>{if(text.trim()){setMessages([...messages,['AM','Anthony Mendez',text,'Just now']]);setText('')}};
  return <div className="teams-page"><aside className="channels"><div className="channels-head"><h2>Teams</h2><button onClick={()=>{const name=window.prompt('Channel name');if(name){setChannel(name);notify(`${name} channel created`)}}} aria-label="New channel"><Icon name="plus"/></button></div><div className="team-name"><span className="brand-mark">1C</span><strong>First Choice Glass</strong></div><span className="sidebar-label">CHANNELS</span>{['General','Production','Projects','Inventory & receiving','Safety','Announcements'].map(c=><button className={c===channel?'active':''} onClick={()=>setChannel(c)} key={c}><span>#</span>{c}{c==='Production'&&<b>3</b>}</button>)}</aside><main className="conversation"><div className="conversation-head"><div><h1># {channel}</h1><p>Shop coordination, updates and questions</p></div><Button secondary icon="file" onClick={()=>notify(`${channel} channel files opened`)}>Files</Button></div><div className="messages">{messages.map((m,i)=><div className="message" key={i}><span className="avatar">{m[0]}</span><div><strong>{m[1]} <small>{m[3]}</small></strong><p>{m[2]}</p>{i===0&&<button className="attachment" onClick={()=>notify('MO-00585-worksheet.pdf opened in the file viewer')}><Icon name="file"/><span><strong>MO-00585-worksheet.pdf</strong><small>PDF · 284 KB</small></span></button>}</div></div>)}</div><div className="message-composer"><textarea value={text} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send()}}} placeholder={`Message #${channel}`}/><div><button onClick={()=>chooseFile('*/*','attached to your next message')} aria-label="Attach file"><Icon name="file" size={16}/></button><span>Press Enter to send</span><Button onClick={send} disabled={!text.trim()}>Send</Button></div></div></main><aside className="team-details"><h2>Channel details</h2><p>Keep the shop informed about schedule changes, blockers and completed work.</p><h3>Members · 24</h3><div className="member-stack">{employees.slice(0,5).map(e=><div key={e.name}><span className="avatar tiny">{e.initials}</span><span><strong>{e.name}</strong><small>{e.role}</small></span></div>)}</div></aside></div>;
}

function SearchPalette({open,onClose,setPage}:{open:boolean;onClose:()=>void;setPage:(p:Page)=>void}){
  const [q,setQ]=useState(''); if(!open)return null;
  const results=apps.filter(a=>(a.label+a.description).toLowerCase().includes(q.toLowerCase()));
  return <div className="overlay" onMouseDown={onClose}><div className="palette" onMouseDown={e=>e.stopPropagation()}><div className="palette-search"><Icon name="search"/><input autoFocus value={q} onChange={e=>setQ(e.target.value)} placeholder="Search projects, orders, people and apps…"/><kbd>ESC</kbd></div><span className="palette-label">{q?'RESULTS':'QUICK LINKS'}</span>{results.map(a=><button key={a.id} onClick={()=>{setPage(a.id);onClose()}}><span className="result-icon"><Icon name={a.icon}/></span><span><strong>{a.label}</strong><small>{a.description}</small></span><Icon name="arrow" size={15}/></button>)}<div className="palette-footer"><span><kbd>↑↓</kbd> Navigate</span><span><kbd>↵</kbd> Open</span><span>Searches all portal records</span></div></div></div>;
}

function NewRecord({open,onClose,page,onSave}:{open:boolean;onClose:()=>void;page:Page;onSave:(x:string)=>void}){
  const [name,setName]=useState(''); if(!open)return null;
  const labels:Record<Page,string>={home:'record',mywork:'task',projects:'project',production:'manufacturing order',inventory:'transfer',purchase:'purchase order',employees:'attendance record',teams:'channel',contacts:'contact',data:'record'};
  return <div className="overlay" onMouseDown={onClose}><div className="modal" onMouseDown={e=>e.stopPropagation()}><div className="modal-head"><div><span>CREATE</span><h2>New {labels[page]}</h2></div><button onClick={onClose}><Icon name="close"/></button></div><div className="form"><label><span>Name / reference</span><input autoFocus value={name} onChange={e=>setName(e.target.value)} placeholder={`Enter ${labels[page]} name`}/></label><div className="form-row"><label><span>Owner</span><select><option>Anthony Mendez</option><option>Melissa Turner</option><option>Ryan Cooper</option></select></label><label><span>Priority</span><select><option>Normal</option><option>High</option><option>Urgent</option></select></label></div><label><span>Notes</span><textarea placeholder="Add details for the team…"/></label></div><div className="modal-actions"><Button secondary onClick={onClose}>Cancel</Button><Button onClick={()=>{onSave(name||`New ${labels[page]}`);setName('')}}>Create {labels[page]}</Button></div></div></div>;
}

function App() {
  const [page,setPageState]=useState<Page>(()=>(localStorage.getItem('1cg-page') as Page)||'home');
  const [productionView,setProductionView]=useState<ProductionPage>('shop');
  const [projectsView,setProjectsView]=useState<ProjectsPage>('list');
  const [inventoryView,setInventoryView]=useState<InventoryPage>('overview');
  const [purchaseView,setPurchaseView]=useState<PurchasePage>('orders');
  const [employeeView,setEmployeeView]=useState<EmployeePage>('attendance');
  const [teamsView,setTeamsView]=useState<TeamsPage>('channels');
  const [contactsView,setContactsView]=useState<ContactsPage>('contacts');
  const [palette,setPalette]=useState(false); const [modal,setModal]=useState(false); const [mobile,setMobile]=useState(false); const [notice,setNotice]=useState(false); const [toast,setToast]=useState('');const [notices,setNotices]=useState<AppNotice[]>(()=>{try{return JSON.parse(localStorage.getItem('portal.notifications.v1')||'null')||noticeSeed}catch{return noticeSeed}});
  const setPage=(p:Page)=>{setPageState(p);localStorage.setItem('1cg-page',p);setMobile(false);window.scrollTo(0,0)};
  useEffect(()=>{
    // Ctrl/Cmd+K palette, Escape closes, and G-then-X navigation like the original portal.
    const goKeys:Record<string,Page>={U:'purchase',P:'projects',E:'employees',M:'production',I:'inventory',C:'contacts',T:'teams',H:'home',W:'mywork'};
    let pendingG=false,gTimer:number|undefined;
    const typing=(t:EventTarget|null)=>t instanceof HTMLElement&&(t.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(t.tagName));
    const key=(e:KeyboardEvent)=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setPalette(true);return}
      if(e.key==='Escape'){setPalette(false);setModal(false);setNotice(false);return}
      if(typing(e.target)||e.ctrlKey||e.metaKey||e.altKey)return;
      if(pendingG){pendingG=false;clearTimeout(gTimer);const target=goKeys[e.key.toUpperCase()];if(target){e.preventDefault();setPage(target)}return}
      if(e.key.toLowerCase()==='g'){pendingG=true;gTimer=window.setTimeout(()=>{pendingG=false},1200)}
    };
    window.addEventListener('keydown',key);return()=>{window.removeEventListener('keydown',key);clearTimeout(gTimer)}},[]);
  useEffect(()=>{const handle=(e:Event)=>showToast((e as CustomEvent<string>).detail);window.addEventListener('portal-notify',handle);return()=>window.removeEventListener('portal-notify',handle)},[]);
  const showToast=(x:string)=>{setToast(x);setTimeout(()=>setToast(''),2600)};
  const navigate=(target:PortalTarget)=>{const [base,detail]=target.split(':');setPage(base as Page);if(base==='projects'&&detail)setProjectsView(detail as ProjectsPage);if(base==='production'&&detail)setProductionView(detail as ProductionPage);if(base==='inventory'&&detail)setInventoryView(detail as InventoryPage);if(base==='purchase'&&detail)setPurchaseView(detail==='draft'?(openVendorDraft(target.split(':').slice(2).join(':'))?'po':'needs'):detail as PurchasePage);if(base==='employees'&&detail)setEmployeeView(detail as EmployeePage);if(base==='teams'&&detail)setTeamsView(detail as TeamsPage);if(base==='contacts'&&detail)setContactsView(detail as ContactsPage)};
  // Undo restores saved data, then the page redraws from it.
  const [remount,setRemount]=useState(0);
  useEffect(()=>{const r=()=>setRemount(x=>x+1);window.addEventListener('portal-remount',r);return()=>window.removeEventListener('portal-remount',r)},[]);
  useEffect(()=>{const go=(e:Event)=>navigate((e as CustomEvent<string>).detail as PortalTarget);window.addEventListener('portal-navigate',go);return()=>window.removeEventListener('portal-navigate',go)});
  const updateNotices=(next:AppNotice[])=>{setNotices(next);localStorage.setItem('portal.notifications.v1',JSON.stringify(next))};
  // Several alerts can arrive together, so each one builds on the newest list. `replace` keeps one alert per target.
  useEffect(()=>{
    const change=(fn:(list:AppNotice[])=>AppNotice[])=>setNotices(list=>{const next=fn(list);if(next!==list)localStorage.setItem('portal.notifications.v1',JSON.stringify(next));return next});
    const add=(e:Event)=>{const {replace,quiet,...d}=(e as CustomEvent<{title:string;body:string;target:PortalTarget;replace?:boolean;quiet?:boolean}>).detail,id=`n${Date.now()}${Math.random().toString(36).slice(2,6)}`,when=new Date().toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});change(list=>{const old=replace?list.find(n=>n.target===d.target):undefined;return [{...d,id,when,read:!!quiet&&!!old?.read},...list.filter(n=>n!==old)]})};
    const clear=(e:Event)=>{const t=(e as CustomEvent<{target:string}>).detail.target;change(list=>list.some(n=>n.target===t)?list.filter(n=>n.target!==t):list)};
    window.addEventListener('portal-notice',add);window.addEventListener('portal-notice-clear',clear);return()=>{window.removeEventListener('portal-notice',add);window.removeEventListener('portal-notice-clear',clear)}},[]);
  const content=useMemo(()=>({home:<HomeCustom navigate={navigate}/>,mywork:<MyWork navigate={navigate}/>,projects:<ProjectsModule view={projectsView} onView={setProjectsView}/>,production:<ProductionModule view={productionView} onView={setProductionView}/>,inventory:<InventoryModule view={inventoryView} onView={setInventoryView}/>,purchase:<PurchaseModule view={purchaseView} onView={setPurchaseView}/>,employees:<EmployeesModule view={employeeView} onView={setEmployeeView}/>,teams:<TeamsModule view={teamsView} onView={setTeamsView}/>,contacts:<ContactsModule view={contactsView}/>,data:<DataCenter/>})[page],[page,productionView,projectsView,inventoryView,purchaseView,employeeView,teamsView,contactsView]);
  return <div className="app"><Header page={page} setPage={setPage} productionView={productionView} setProductionView={setProductionView} projectsView={projectsView} setProjectsView={setProjectsView} inventoryView={inventoryView} setInventoryView={setInventoryView} purchaseView={purchaseView} setPurchaseView={setPurchaseView} employeeView={employeeView} setEmployeeView={setEmployeeView} teamsView={teamsView} setTeamsView={setTeamsView} contactsView={contactsView} setContactsView={setContactsView} onSearch={()=>setPalette(true)} onNotify={()=>setNotice(!notice)} unread={notices.filter(n=>!n.read).length} mobile={mobile} setMobile={setMobile}/><div className="shell"><AppSidebar page={page} setPage={setPage} open={mobile} openKiosk={()=>{setPage('employees');setEmployeeView('kiosk')}}/><main className="main" key={remount}><Suspense fallback={<div className="page" aria-busy="true" />}>{content}</Suspense></main></div>
    {notice&&<div className="notification-panel"><div><h2>Notifications</h2><button onClick={()=>setNotice(false)}><Icon name="close"/></button></div>{notices.some(n=>!n.read)&&<button className="mark-read" onClick={()=>updateNotices(notices.map(n=>({...n,read:true})))}>Mark all read</button>}{notices.map(n=><button key={n.id} onClick={()=>{updateNotices(notices.map(x=>x.id===n.id?{...x,read:true}:x));navigate(n.target);setNotice(false)}}><span className={!n.read?'notif-dot unread':'notif-dot'}/><span><strong>{n.title}</strong><small>{n.body} · {n.when}</small></span></button>)}</div>}
    <SuccessBurst/><LiveShopEngine navigate={t=>navigate(t as PortalTarget)}/><TableEnhancer/><GlobalPeek/><GlobalUndo/><QoL/><DataHost/><BuyWatch/><RuleWatch/><SettingsHost/><AskHost/>
    <FindAnything open={palette} close={()=>setPalette(false)}/><NewRecord open={modal} onClose={()=>setModal(false)} page={page} onSave={x=>{setModal(false);showToast(`${x} created successfully`)}}/>{toast&&<div className="toast"><span><Icon name="check" size={15}/></span>{toast}</div>}
  </div>;
}

export default App;
