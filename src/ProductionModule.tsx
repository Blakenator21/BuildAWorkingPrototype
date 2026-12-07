import { useEffect } from 'react';
import { rememberVisit } from './recent';
import { mondayOf, shortDay, stampNow, TODAY, weekOf, workday } from './today';
import { useMemo, useState, type ReactNode } from 'react';
import { Button, Icon, PageHead, Status } from './App';
import {
  buildTasks, deptInfo, fmtMinutes, jobOf, jobs, moDetail, people, personOf, seedMOs, stationTimes,
  type MO, type MOKind, type MOState, type Product, type SystemType, type Task, type TaskState,
} from './production-data';
import { useProduction } from './production-store';
import { ShopFloorView } from './ShopFloorView';
import { MODetailView as FaithfulMODetail, NewMOForm, OrdersView } from './ManufacturingOrders';
import { useExtraMOs, useMOEdits } from './mo-store';
import { CmfQuotesView, PlanningView, ProductGroupsView, WorkCentersView } from './ProductionExtras';
import { JobPeek, MOIdPeek } from './Peek';

export type ProductionPage = 'shop'|'orders'|'groups'|'workorders'|'todo'|'time'|'planning'|'workcenters'|'cmf'|'new'|'detail';
const EXTRA_KEY='mo.extra.v1', STATE_KEY='mo.state.v1';
const stateLabel:Record<MOState,string>={draft:'Draft',confirmed:'Confirmed',planned:'Planned',progress:'In progress',done:'Done',cancelled:'Cancelled'};
const openStates:TaskState[]=['Planned','Ready','Running','Paused','Blocked','Awaiting QC'];

function read<T>(key:string,fallback:T):T{try{return JSON.parse(localStorage.getItem(key)||'null')??fallback}catch{return fallback}}
function useStored<T>(key:string,initial:T){
  const [value,setValue]=useState<T>(()=>read(key,initial));
  const save=(next:T|((v:T)=>T))=>setValue(old=>{const value=typeof next==='function'?(next as (v:T)=>T)(old):next;localStorage.setItem(key,JSON.stringify(value));return value});
  return [value,save] as const;
}
function useProductionData(){
  const [extra,setExtra]=useExtraMOs();
  const [states,setStates]=useStored<Record<string,MOState>>(STATE_KEY,{});
  const edits=useMOEdits();
  const base=useMemo(()=>[...seedMOs,...extra].map(m=>({...m,...edits[m.id],state:states[m.id]||m.state})),[extra,states,edits]);
  const seeds=useMemo(()=>buildTasks(base),[base]);
  const {tasks,save:saveTask,saveMany:saveTasks}=useProduction(seeds);
  return {mos:base,extra,setExtra,states,setStates,tasks,saveTask,saveTasks};
}
const short=(d:string)=>new Date(d+'T12:00').toLocaleDateString('en-US',{month:'short',day:'numeric'});
const stamp=stampNow;
const labor=(t:Task)=>t.segments.reduce((a,s)=>a+Math.max(0,(new Date((s.end||stampNow())+':00').getTime()-new Date(s.start+':00').getTime())/36e5)*s.crew,0);

export function ProductionModule({view,onView}:{view:ProductionPage;onView:(v:ProductionPage)=>void}){
  const data=useProductionData();
  // Remembered so Undo (which redraws the page) stays on the same MO.
  const [selected,setSelectedState]=useState<string|null>(()=>sessionStorage.getItem('mo.selected'));
  const setSelected=(id:string)=>{sessionStorage.setItem('mo.selected',id);setSelectedState(id)};
  useEffect(()=>{const id=sessionStorage.getItem('mo.selected');if(id&&id!==selected)setSelectedState(id)});
  const [selectedTask,setSelectedTask]=useState<string|null>(null);
  const [copyId,setCopyId]=useState<string|null>(null);
  useEffect(()=>{if(view!=='detail'||!selected)return;const mo=data.mos.find(m=>m.id===selected);if(mo)rememberVisit({kind:'mo',id:mo.id,title:mo.ref,sub:`Manufacturing order${mo.sequence?`, seq ${mo.sequence}`:''}`,target:'production:detail'})},[view,selected]); // eslint-disable-line react-hooks/exhaustive-deps
  if(view==='new') return <NewMOForm data={data} copyId={copyId} onCancel={()=>{setCopyId(null);onView('orders')}} onOpen={id=>{setSelected(id);onView('detail')}} onSaved={id=>{setCopyId(null);setSelected(id);onView('detail')}}/>;
  if(view==='detail'&&selected){const mo=data.mos.find(m=>m.id===selected);if(mo)return <FaithfulMODetail mo={mo} data={data} onBack={()=>onView('orders')} onDuplicate={id=>{setCopyId(id);onView('new')}}/>}
  const openMO=(id:string)=>{setSelected(id);onView('detail')};
  if(view==='orders')return <OrdersView data={data} onOpen={openMO} onNew={()=>{setCopyId(null);onView('new')}}/>;
  if(view==='groups')return <ProductGroupsView data={data} onOpenTask={id=>{setSelectedTask(id);onView('workorders')}} onOpenMO={openMO} onOpenTodo={()=>onView('todo')}/>;
  if(view==='workorders')return <WorkOrders data={data} initialSelected={selectedTask}/>;
  if(view==='todo')return <Todo data={data}/>;
  if(view==='time')return <TimeTracking tasks={data.tasks}/>;
  const openTask=(id:string)=>{setSelectedTask(id);onView('workorders')};
  if(view==='planning')return <PlanningView data={data} onOpenTask={openTask}/>;
  if(view==='workcenters')return <WorkCentersView data={data} onOpenTask={openTask}/>;
  if(view==='cmf')return <CmfQuotesView onOpenGroups={()=>onView('groups')}/>;
  return <ShopFloorView data={data} onOpenMO={openMO} onOpenTask={id=>{setSelectedTask(id);onView('workorders')}}/>;
}

type Data=ReturnType<typeof useProductionData>;

function ShopFloor({data,onOpen}:{data:Data;onOpen:(id:string)=>void}){
  const centers=['All MO','Shipping and Receiving','Rhino 1350','Assembly Team 1','Specialty'];
  const [center,setCenter]=useState('All MO'),[q,setQ]=useState('');
  const active=data.tasks.filter(t=>openStates.includes(t.state));
  const visible=active.filter(t=>(center==='All MO'||t.dept===center)&&`${t.order} ${jobOf(t.jobId).number} ${t.operation}`.toLowerCase().includes(q.toLowerCase()));
  const grouped=[...new Set(visible.map(t=>t.moId).filter(Boolean))].map(id=>({id:id!,tasks:visible.filter(t=>t.moId===id),mo:data.mos.find(m=>m.id===id)!}));
  const update=(t:Task,action:'timer'|'one'|'done'|'qc')=>{
    if(action==='timer'){if(t.state==='Running')data.saveTask({...t,state:'Paused',segments:t.segments.map(s=>s.end?s:{...s,end:stamp()})});else data.saveTask({...t,state:'Running',segments:[...t.segments,{start:stamp(),crew:t.dept==='Assembly Team 1'?4:2}]})}
    if(action==='one'&&t.done<t.required)data.saveTask({...t,done:t.done+1});
    if(action==='done'){const done=t.required;data.saveTask({...t,done,state:t.qc?'Awaiting QC':'Complete',segments:t.segments.map(s=>s.end?s:{...s,end:stamp()})})}
    if(action==='qc')data.saveTask({...t,passed:t.done,state:t.done>=t.required?'Complete':t.state});
  };
  return <div className="page production-page"><PageHead title="Shop floor" subtitle={`${data.tasks.filter(t=>t.state==='Running').length} timers running. Work orders update every Production page.`}/>
    <div className="floor-toolbar"><div className="floor-centers">{centers.map(c=><button key={c} className={center===c?'active':''} onClick={()=>setCenter(c)}>{c}<b>{c==='All MO'?grouped.length:active.filter(t=>t.dept===c).length}</b></button>)}</div><div className="table-search"><Icon name="search" size={15}/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Search MO, job, operation"/></div></div>
    {center==='All MO'?<div className="floor-grid">{grouped.map(g=><article className="floor-card" key={g.id} onClick={()=>onOpen(g.id)}><header><span><strong>{g.mo.ref}</strong><small>{jobOf(g.mo.jobId).number} {jobOf(g.mo.jobId).name}, seq {g.mo.sequence}</small></span><b>{g.mo.frames} frames</b></header>{g.tasks.map(t=><div className="floor-step" key={t.id}><span><strong>{t.operation}</strong><small>{t.dept}</small></span><Status>{t.state}</Status><b>{t.done}/{t.required}</b></div>)}<footer><button>Open</button></footer></article>)}</div>:
    <div className="floor-grid">{visible.map(t=><article className="floor-card wo-card" key={t.id}><header><button className="timer" onClick={()=>update(t,'timer')}>{t.state==='Running'?'Ⅱ':'▶'}</button><span><strong>{t.operation}</strong><small>{t.order}, {jobOf(t.jobId).number} seq {t.sequence}</small></span><b>{t.done}/{t.required} {t.unit}</b></header><div className="floor-line"><span><strong>Register production</strong><small>{t.done} of {t.required} done here</small></span><button disabled={t.done>=t.required} onClick={()=>update(t,'one')}>+1</button></div>{t.worksheet&&<div className="floor-line"><span><strong>Fab sheet</strong><small>{t.worksheet}</small></span><Icon name="file" size={15}/></div>}<footer><button disabled={t.state==='Complete'} onClick={()=>update(t,t.state==='Awaiting QC'?'qc':'done')}>{t.state==='Awaiting QC'?'Pass quality check':'Mark as Done'}</button><button onClick={()=>onOpen(t.moId!)}>Open</button></footer></article>)}</div>}
  </div>;
}

function MOList({data,onOpen,onNew}:{data:Data;onOpen:(id:string)=>void;onNew:()=>void}){
  const [ref,setRef]=useState(''),[job,setJob]=useState(''),[state,setState]=useState(''),[sort,setSort]=useState<'start'|'ref'>('start');
  const rows=[...data.mos].filter(m=>(!ref||m.ref.toLowerCase().includes(ref.toLowerCase()))&&(!job||m.jobId===job)&&(!state||m.state===state)).sort((a,b)=>(sort==='start'?b.start.localeCompare(a.start):a.ref.localeCompare(b.ref)));
  return <div className="page production-page"><PageHead title="Manufacturing orders" subtitle="Filter, open and manage every fabrication order." actions={<Button icon="plus" onClick={onNew}>New</Button>}/>
    <div className="mo-filters"><label><span>Reference</span><input value={ref} onChange={e=>setRef(e.target.value)} placeholder="WH/MO/00332"/></label><label><span>Job</span><select value={job} onChange={e=>setJob(e.target.value)}><option value="">All jobs</option>{jobs.map(j=><option value={j.id} key={j.id}>{j.number} - {j.name}</option>)}</select></label><label><span>State</span><select value={state} onChange={e=>setState(e.target.value)}><option value="">All states</option>{Object.entries(stateLabel).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label><span className="spacer"/><span className="record-count">{rows.length} of {data.mos.length} shown</span></div>
    <section className="table-panel"><div className="table-wrap"><table><thead><tr><th><button onClick={()=>setSort('ref')}>Reference</button></th><th><button onClick={()=>setSort('start')}>Start date</button></th><th>Job</th><th>Seq</th><th>Product</th><th>Frames</th><th>Responsible</th><th>Deadline</th><th>State</th><th/></tr></thead><tbody>{rows.map(m=><tr key={m.id} onClick={()=>onOpen(m.id)}><td><strong>{m.ref}</strong></td><td>{short(m.start)}</td><td><strong>{jobOf(m.jobId).number}</strong> {jobOf(m.jobId).name}</td><td><strong>{m.sequence}</strong></td><td>{m.product}</td><td>{m.frames}</td><td>{personOf(m.assignee)}</td><td>{short(m.due)}</td><td><Status>{stateLabel[m.state]}</Status></td><td><button className="row-action" onClick={e=>{e.stopPropagation();onOpen(m.id)}}>Open</button></td></tr>)}</tbody></table></div></section>
  </div>;
}

function MODetail({mo,data,onBack,onDuplicate}:{mo:MO;data:Data;onBack:()=>void;onDuplicate:()=>void}){
  const [tab,setTab]=useState<'frames'|'components'|'workorders'|'worksheets'>('components');
  const detail=moDetail(mo),tasks=data.tasks.filter(t=>t.moId===mo.id);
  const advance=()=>{const next:Partial<Record<MOState,MOState>>={draft:'confirmed',confirmed:'planned',planned:'progress',progress:'done'};const to=next[mo.state];if(!to)return;data.setStates(s=>({...s,[mo.id]:to}));if(to==='planned'&&tasks[0])data.saveTask({...tasks[0],state:'Ready'});if(to==='progress'&&tasks[0])data.saveTask({...tasks[0],state:'Running',segments:[...tasks[0].segments,{start:stamp(),crew:2}]});if(to==='done')data.saveTasks(tasks.map(t=>({...t,state:'Complete' as TaskState,done:t.required,passed:t.qc?t.required:t.passed,segments:t.segments.map(s=>s.end?s:{...s,end:stamp()})})))};
  const nextLabel:Partial<Record<MOState,string>>={draft:'Confirm',confirmed:'Plan',planned:'Start production',progress:'Mark as done'};
  const setTask=(t:Task,action:'start'|'pause'|'done')=>data.saveTask(action==='start'?{...t,state:'Running',segments:[...t.segments,{start:stamp(),crew:2}]}:action==='pause'?{...t,state:'Paused',segments:t.segments.map(s=>s.end?s:{...s,end:stamp()})}:{...t,state:t.qc?'Awaiting QC':'Complete',done:t.required,segments:t.segments.map(s=>s.end?s:{...s,end:stamp()})});
  return <div className="page production-page"><div className="detail-back"><button onClick={onBack}>Manufacturing orders</button><Icon name="arrow" size={12}/><span>{mo.ref}</span></div>
    <div className="mo-actionbar">{nextLabel[mo.state]&&<Button onClick={advance}>{nextLabel[mo.state]}</Button>}<Button secondary onClick={()=>window.print()}>Print pick list</Button><Button secondary onClick={onDuplicate}>Duplicate</Button><span className="spacer"/><div className="mo-statebar">{(['draft','confirmed','planned','progress','done'] as MOState[]).map((s,i)=><span className={mo.state===s?'current':(['draft','confirmed','planned','progress','done'].indexOf(mo.state)>i?'done':'')} key={s}>{stateLabel[s]}</span>)}</div></div>
    <section className="mo-sheet"><div className="smart-buttons"><button onClick={()=>setTab('workorders')}><b>{tasks.length}</b><span>Work orders</span></button><button onClick={()=>setTab('frames')}><b>{detail.frames.length}</b><span>Frames</span></button><button onClick={()=>setTab('components')}><b>{detail.components.length}</b><span>Components</span></button><button onClick={()=>setTab('worksheets')}><b>{detail.worksheets.filter(w=>w.file).length}</b><span>Worksheets</span></button></div><div className="mo-title"><span>MANUFACTURING ORDER</span><h1>{mo.ref}</h1></div>
      <div className="info-grid mo-info"><Info label="Product" value={mo.product}/><Info label="System type" value={mo.system}/><Info label="Job" value={`${jobOf(mo.jobId).number} - ${jobOf(mo.jobId).name}`}/><Info label="Sequence #" value={mo.sequence}/><Info label="Scheduled date" value={short(mo.start)}/><Info label="Deadline" value={short(mo.due)}/><Info label="Responsible" value={personOf(mo.assignee)}/><Info label="Color / Finish" value={jobOf(mo.jobId).color}/></div>
      <nav className="tabs">{[['components','Components'],['workorders','Work Orders'],['frames','Frames'],['worksheets','Station Worksheets']].map(([v,l])=><button className={tab===v?'active':''} onClick={()=>setTab(v as typeof tab)} key={v}>{l}</button>)}</nav>
      <div className="mo-tab">{tab==='components'&&<SimpleTable heads={['Product','Description','Color / Finish','Size','To consume']} rows={detail.components.map(c=>[c.code,c.description,c.color,c.size?`${c.size} ft`:'Not set',c.qty])}/>}
      {tab==='frames'&&<SimpleTable heads={['Frame (seq / elevation)','Qty','Panels','Rows','Where it is']} rows={detail.frames.map(f=>[f.name,f.qty,f.panels??'',f.rows??'',f.stage])}/>}
      {tab==='worksheets'&&<div className="worksheet-grid">{detail.worksheets.map((w,i)=><article key={i}><header><strong>{w.center}</strong><small>{w.name}</small></header>{w.file?<button onClick={()=>notifyFile(w.file)}><Icon name="file"/><span><strong>{w.file}</strong><small>PDF document</small></span></button>:<label><Icon name="plus"/><span>Upload {w.name.toLowerCase()}</span><input type="file" accept=".pdf" onChange={e=>e.target.files?.[0]&&notifyFile(e.target.files[0].name)}/></label>}</article>)}</div>}
      {tab==='workorders'&&<div className="table-wrap"><table><thead><tr><th>Operation</th><th>Work center</th><th>Expected</th><th>Done / required</th><th>Status</th><th/></tr></thead><tbody>{tasks.map(t=><tr key={t.id}><td><strong>{t.operation}</strong></td><td>{t.dept}</td><td>{t.plannedHours.toFixed(1)} labor h</td><td>{t.done} / {t.required} {t.unit}</td><td><Status>{t.state}</Status></td><td>{t.state==='Running'?<><button className="row-action" onClick={()=>setTask(t,'pause')}>Pause</button> <button className="row-action" onClick={()=>setTask(t,'done')}>Done</button></>:t.state!=='Complete'&&<button className="row-action" onClick={()=>setTask(t,'start')}>Start</button>}</td></tr>)}</tbody></table></div>}</div>
    </section>
  </div>;
}
function notifyFile(name:string){
  const body=`<!doctype html><title>${name}</title><style>body{font:14px system-ui;margin:40px;color:#171717}h1{font-size:20px;border-bottom:2px solid #c8252c;padding-bottom:12px}dl{display:grid;grid-template-columns:140px 1fr;gap:10px;margin-top:28px}dt{color:#777}</style><h1>${name}</h1><dl><dt>Document</dt><dd>${name}</dd><dt>Source</dt><dd>1CG Production · Station Worksheets</dd><dt>Status</dt><dd>Attached to manufacturing order</dd></dl>`;
  const url=URL.createObjectURL(new Blob([body],{type:'text/html'}));
  window.open(url,'_blank','noopener,noreferrer');
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function Info({label,value}:{label:string;value:string}){return <div className="info"><span>{label}</span><strong>{value}</strong></div>}
function SimpleTable({heads,rows}:{heads:string[];rows:(string|number)[][]}){return <div className="table-wrap"><table><thead><tr>{heads.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{r.map((c,j)=><td key={j}>{j===0?<strong>{c}</strong>:c}</td>)}</tr>)}</tbody></table></div>}

function NewMO({data,onCancel,onSaved}:{data:Data;onCancel:()=>void;onSaved:(id:string)=>void}){
  const [product,setProduct]=useState<Product>('CW Frame Fabrication'),[system,setSystem]=useState<SystemType>('Curtainwall'),[jobId,setJob]=useState('j2'),[sequence,setSequence]=useState(''),[responsible,setResponsible]=useState('p1');
  const [frames,setFrames]=useState<Set<string>>(new Set()),[nums,setNums]=useState({stockLengths:18,horizontals:12,joints:34,vinylFeet:0,frontSet:false}),[files,setFiles]=useState({takeoff:'',fab:'',csv:''});
  const kind:MOKind=product.includes('PP & FC')?'pbfc':system==='Curtainwall'?'curtainwall':nums.frontSet?'frontset':'storefront';
  const times=stationTimes({kind,...nums}),frameOptions=sequence?['B10','B11','B12','B13','C3','C4'].map(x=>`${sequence} / ${x}`):[];
  const save=(confirm:boolean)=>{if(!sequence.trim())return;const max=Math.max(...[...seedMOs,...data.extra].map(m=>Number(m.id))),id=String(max+1).padStart(5,'0');const m:MO={id,ref:`WH/MO/${id}`,product,system,jobId,sequence:sequence.trim(),state:confirm?'confirmed':'draft',frames:Math.max(1,frames.size),stockLengths:nums.stockLengths,horizontals:nums.horizontals,joints:nums.joints,vinylFeet:nums.vinylFeet,progress:0,start:TODAY,due:workday(TODAY,5),assignee:responsible,workCenter:'Shipping and Receiving'};data.setExtra(x=>[...x,m]);onSaved(id)};
  return <div className="page production-page"><PageHead title="New manufacturing order" subtitle="Create the order, attach station files and calculate standard work-center time."/>
    <div className="new-mo-layout"><main className="new-mo-form"><FormSection n="1" title="Order" desc="Pick the product, job, sequence and system type."><div className="product-options">{(['CW Frame Fabrication','SF Frame Fabrication','CW Frames Fabrication PP & FC','Cassette Unit Fabrication'] as Product[]).map(p=><button className={product===p?'active':''} onClick={()=>{setProduct(p);if(p==='SF Frame Fabrication')setSystem('Storefront')}} key={p}><strong>{p}</strong><small>{p.startsWith('SF')?'Storefront frames':'Fabrication order'}</small></button>)}</div><div className="form-grid"><Field label="Job"><select value={jobId} onChange={e=>setJob(e.target.value)}>{jobs.map(j=><option value={j.id} key={j.id}>{j.number} - {j.name}</option>)}</select></Field><Field label="Sequence #"><input value={sequence} onChange={e=>setSequence(e.target.value)} placeholder="5A"/></Field><Field label="System type"><select value={system} onChange={e=>setSystem(e.target.value as SystemType)}><option>Curtainwall</option><option>Storefront</option></select></Field><Field label="Responsible"><select value={responsible} onChange={e=>setResponsible(e.target.value)}>{people.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></Field></div></FormSection>
    <FormSection n="2" title="Frames" desc="Add frames from the fabrication schedule.">{frameOptions.length?<div className="frame-options"><button onClick={()=>setFrames(frames.size===frameOptions.length?new Set():new Set(frameOptions))}>{frames.size===frameOptions.length?'Clear':'Add all'}</button>{frameOptions.map(f=><label key={f}><input type="checkbox" checked={frames.has(f)} onChange={()=>setFrames(s=>{const n=new Set(s);n.has(f)?n.delete(f):n.add(f);return n})}/>{f}</label>)}</div>:<div className="empty-tab">Enter a sequence to load its frames.</div>}</FormSection>
    <FormSection n="3" title="Files" desc="Station worksheets go to the stations. The CSV fills in components."><div className="file-grid">{([['takeoff','Takeoff PDF'],['fab','Prep fab sheet'],['csv','Takeoff CSV']] as const).map(([k,l])=><label className="file-drop" key={k}><Icon name="file"/><span><strong>{l}</strong><small>{files[k]||'Choose file'}</small></span><input type="file" accept={k==='csv'?'.csv':'.pdf'} onChange={e=>setFiles(x=>({...x,[k]:e.target.files?.[0]?.name||''}))}/></label>)}</div></FormSection>
    <FormSection n="4" title="Work order times" desc="Counts use the 1CG standard times and 20% cushion."><div className="form-grid four"><Field label="Stock lengths"><input type="number" min="0" value={nums.stockLengths} onChange={e=>setNums(n=>({...n,stockLengths:+e.target.value}))}/></Field>{kind==='curtainwall'&&<Field label="Horizontals"><input type="number" min="0" value={nums.horizontals} onChange={e=>setNums(n=>({...n,horizontals:+e.target.value}))}/></Field>}<Field label={kind==='pbfc'?'Vinyl (linear ft)':'Joints'}><input type="number" min="0" value={kind==='pbfc'?nums.vinylFeet:nums.joints} onChange={e=>setNums(n=>kind==='pbfc'?({...n,vinylFeet:+e.target.value}):({...n,joints:+e.target.value}))}/></Field></div><SimpleTable heads={['Operation','Work center','Workers','Figured as','Minutes']} rows={times.map(t=>[t.operation,t.workCenter,t.workers,t.formula,t.minutes])}/><div className="time-total">Total <strong>{fmtMinutes(times.reduce((a,t)=>a+t.minutes,0))}</strong></div></FormSection></main>
    <aside className="new-summary"><h2>Summary</h2><Info label="Job" value={jobOf(jobId).name}/><Info label="Sequence" value={sequence||'Not set'}/><Info label="Frames" value={String(frames.size)}/><Info label="Planned time" value={fmtMinutes(times.reduce((a,t)=>a+t.minutes,0))}/><div className="summary-actions"><Button disabled={!sequence.trim()} onClick={()=>save(true)}>Save and confirm</Button><Button secondary disabled={!sequence.trim()} onClick={()=>save(false)}>Save as draft</Button><button onClick={onCancel}>Cancel</button></div></aside></div>
  </div>;
}
function FormSection({n,title,desc,children}:{n:string;title:string;desc:string;children:ReactNode}){return <section className="form-section"><header><span>{n}</span><div><h2>{title}</h2><p>{desc}</p></div></header><div>{children}</div></section>}
function Field({label,children}:{label:string;children:ReactNode}){return <label className="prod-field"><span>{label}</span>{children}</label>}

function WorkOrders({data,initialSelected}:{data:Data;initialSelected?:string|null}){
  const [q,setQ]=useState(''),[dept,setDept]=useState(''),[state,setState]=useState('open'),[selected,setSelected]=useState<string|null>(initialSelected||null);
  const rows=data.tasks.filter(t=>(!q||`${t.id} ${t.order} ${jobOf(t.jobId).number} ${t.operation}`.toLowerCase().includes(q.toLowerCase()))&&(!dept||t.dept===dept)&&(state===''||(state==='open'?openStates.includes(t.state):t.state===state)));
  const task=data.tasks.find(t=>t.id===selected);
  return <div className="page production-page"><PageHead title="Work orders & QC" subtitle={`${data.tasks.filter(t=>t.state==='Running').length} running, ${data.tasks.filter(t=>t.state==='Awaiting QC').length} waiting on QC, ${data.tasks.filter(t=>t.state==='Blocked').length} blocked.`}/><div className="mo-filters"><Field label="Search"><input value={q} onChange={e=>setQ(e.target.value)} placeholder="WO, order, job"/></Field><Field label="Department"><select value={dept} onChange={e=>setDept(e.target.value)}><option value="">All departments</option>{Object.keys(deptInfo).map(d=><option key={d}>{d}</option>)}</select></Field><Field label="State"><select value={state} onChange={e=>setState(e.target.value)}><option value="open">All open</option><option value="">Everything</option>{['Planned','Ready','Running','Paused','Blocked','Awaiting QC','Complete'].map(s=><option key={s}>{s}</option>)}</select></Field></div><div className="workorder-layout"><section className="table-panel"><div className="table-wrap"><table><thead><tr><th>Work order</th><th>Job</th><th>Department</th><th>Operation</th><th>Done / required</th><th>State</th><th>Labor h</th><th>Due</th></tr></thead><tbody>{rows.map(t=><tr className={selected===t.id?'selected':''} onClick={()=>setSelected(t.id)} key={t.id}><td><strong>{t.id}</strong><small className="cell-sub">{t.moId?<MOIdPeek id={t.moId}>{t.order}</MOIdPeek>:t.order}</small></td><td><JobPeek number={jobOf(t.jobId).number}/> seq {t.sequence}</td><td>{t.dept}</td><td>{t.operation}</td><td>{t.done}/{t.required} {t.unit}</td><td><Status>{t.state}</Status></td><td>{labor(t).toFixed(1)} / {t.plannedHours}</td><td>{short(t.due)}</td></tr>)}</tbody></table></div></section>{task&&<TaskPanel task={task} data={data} close={()=>setSelected(null)}/>}</div></div>;
}
function TaskPanel({task:t,data,close}:{task:Task;data:Data;close:()=>void}){
  const [qty,setQty]=useState(1),[reason,setReason]=useState('');
  const running=t.state==='Running';
  const start=()=>data.saveTask({...t,state:'Running',blocker:undefined,segments:[...t.segments,{start:stamp(),crew:t.dept==='Assembly Team 1'?4:2}]});
  const pause=()=>data.saveTask({...t,state:'Paused',segments:t.segments.map(s=>s.end?s:{...s,end:stamp()})});
  const record=()=>data.saveTask({...t,done:Math.min(t.required,t.done+qty)});
  const block=()=>{if(reason.trim())data.saveTask({...t,state:'Blocked',blocker:reason,segments:t.segments.map(s=>s.end?s:{...s,end:stamp()})})};
  const qc=()=>data.saveTask({...t,passed:t.done,state:t.done>=t.required?'Complete':t.state});
  return <aside className="task-panel"><header><span><strong>{t.id}</strong><small>{t.dept}, {t.operation}</small></span><button onClick={close}><Icon name="close"/></button></header><div className="task-stats"><span><b>{t.done}/{t.required}</b><small>Done, {t.unit}</small></span><span><b>{labor(t).toFixed(1)}</b><small>Labor hours</small></span><span><b>{short(t.due)}</b><small>Due</small></span></div><div className="task-controls"><button onClick={running?pause:start}>{running?'Pause':'Start'}</button><button disabled={t.done>=t.required} onClick={record}>Record qty</button><button disabled={t.done<t.required} onClick={()=>data.saveTask({...t,state:t.qc?'Awaiting QC':'Complete'})}>Complete</button><button disabled={!t.qc||t.state!=='Awaiting QC'} onClick={qc}>Pass QC</button></div><div className="qty-control"><label>Add quantity <input type="number" min="1" max={t.required-t.done} value={qty} onChange={e=>setQty(Math.max(1,+e.target.value))}/></label></div><div className="block-control"><input value={reason} onChange={e=>setReason(e.target.value)} placeholder="What's blocking it?"/><button disabled={!reason.trim()} onClick={block}>Block task</button></div>{t.blocker&&<div className="blocker"><strong>Blocked</strong><p>{typeof t.blocker==='string'?t.blocker:t.blocker.reason}</p><small>Owner: {typeof t.blocker==='string'?deptInfo[t.dept]?.lead:t.blocker.owner}</small></div>}<div className="timer-history"><h3>Timer history</h3>{t.segments.length?t.segments.map((s,i)=><div key={i}><span>{s.start.slice(0,10)}</span><span>{s.start.slice(11)} – {s.end?.slice(11)||'Running'}</span><b>Crew {s.crew}</b></div>):<p>Not started.</p>}</div></aside>;
}

function Todo({data}:{data:Data}){
  const depts=Object.keys(deptInfo),[dept,setDept]=useState('Assembly Team 1');
  const rows=data.tasks.filter(t=>t.dept===dept&&openStates.includes(t.state)).sort((a,b)=>(a.rank??999)-(b.rank??999)||a.due.localeCompare(b.due));
  const move=(i:number,d:number)=>{const next=[...rows],target=i+d;if(target<0||target>=rows.length)return;[next[i],next[target]]=[next[target],next[i]];data.saveTasks(next.map((t,n)=>({...t,rank:n})))};
  return <div className="page production-page"><PageHead title="To-do list" subtitle="Department queues in the order the shop should work them."/><div className="dept-tabs">{depts.map(d=><button className={d===dept?'active':''} onClick={()=>setDept(d)} key={d}>{d}<b>{data.tasks.filter(t=>t.dept===d&&openStates.includes(t.state)).length}</b></button>)}</div><section className="table-panel"><div className="table-wrap"><table><thead><tr><th>Priority</th><th>Job / release</th><th>Item / task</th><th>Ready / required</th><th>Due</th><th>Condition</th><th>Move</th></tr></thead><tbody>{rows.map((t,i)=><tr key={t.id}><td><strong>{i+1}</strong></td><td><strong>{jobOf(t.jobId).number} seq {t.sequence}</strong><small className="cell-sub">{jobOf(t.jobId).name}</small></td><td><strong>{t.item}</strong><small className="cell-sub">{t.operation}, {t.order}</small></td><td>{Math.max(0,t.required-t.done)} / {t.required-t.done} {t.unit}</td><td>{short(t.due)}</td><td><Status>{t.state}</Status> {t.blocker?(typeof t.blocker==='string'?t.blocker:t.blocker.reason):(t.state==='Running'?'Running now':'Ready to start')}</td><td><button className="row-action" disabled={i===0} onClick={()=>move(i,-1)}>↑</button> <button className="row-action" disabled={i===rows.length-1} onClick={()=>move(i,1)}>↓</button></td></tr>)}</tbody></table></div></section></div>;
}

function TimeTracking({tasks}:{tasks:Task[]}){
  const [dept,setDept]=useState(''),segments=tasks.flatMap(t=>t.segments.map(s=>({t,s}))).filter(x=>!dept||x.t.dept===dept);
  const depts=Object.keys(deptInfo).map(d=>({d,labor:segments.filter(x=>x.t.dept===d).reduce((a,x)=>a+labor({...x.t,segments:[x.s]}),0),running:segments.filter(x=>x.t.dept===d&&!x.s.end).reduce((a,x)=>a+x.s.crew,0),planned:tasks.filter(t=>t.dept===d&&openStates.includes(t.state)).reduce((a,t)=>a+t.plannedHours,0)})).filter(x=>!dept||x.d===dept);
  return <div className="page production-page"><PageHead title="Time tracking" subtitle={`Week ${weekOf(TODAY).week}, from Monday ${shortDay(mondayOf(TODAY))}. Labor equals time multiplied by crew.`}/><div className="mo-filters"><Field label="Department"><select value={dept} onChange={e=>setDept(e.target.value)}><option value="">All departments</option>{Object.keys(deptInfo).map(d=><option key={d}>{d}</option>)}</select></Field></div><section className="table-panel time-section"><div className="table-title"><h2>By department</h2></div><SimpleTable heads={['Department','Labor h this week','People on a timer now','Planned h on open work']} rows={depts.map(x=>[x.d,x.labor.toFixed(1),x.running||'',x.planned.toFixed(1)])}/></section><section className="table-panel time-section"><div className="table-title"><h2>Timer log</h2><span>{segments.length} stretches</span></div><SimpleTable heads={['Day','Start','Stop','Crew','Labor h','Work order','Job','Department']} rows={segments.map(({t,s})=>[s.start.slice(0,10),s.start.slice(11),s.end?.slice(11)||'Running',s.crew,labor({...t,segments:[s]}).toFixed(1),t.id,`${jobOf(t.jobId).number} seq ${t.sequence}`,t.dept])}/></section></div>;
}

// Replaced by the original's ProductGroupsView (ProductionExtras.tsx); kept for reference.
export function ProductGroups({tasks,onOpenTask}:{tasks:Task[];onOpenTask:()=>void}){
  const groups=[['Curtain wall',['Shipping and Receiving','Rhino 1350','Assembly Team 1']],['Storefront & window wall',['Shipping and Receiving','Rhino 1350','Assembly Team 1']],['Pressure bar & face cap',['Shipping and Receiving','Rhino 1350','Specialty']]] as const;
  const [group,setGroup]=useState(0);
  return <div className="page production-page"><PageHead title="Product groups" subtitle="The numbered route shows where work happens and in what order."/><div className="groups-layout"><aside>{groups.map((g,i)=><button className={group===i?'active':''} onClick={()=>setGroup(i)} key={g[0]}>{g[0]}</button>)}</aside><main><h2>{groups[group][0]}</h2><div className="route-grid">{groups[group][1].map((d,i)=><button onClick={onOpenTask} key={d}><span>{i+1}</span><strong>{d}</strong><small>{tasks.filter(t=>t.dept===d&&openStates.includes(t.state)).length} open tasks</small></button>)}</div><section className="table-panel"><SimpleTable heads={['Order','Job','Item','Current department','State']} rows={tasks.filter(t=>groups[group][1].includes(t.dept as never)).slice(0,12).map(t=>[t.order,`${jobOf(t.jobId).number} seq ${t.sequence}`,t.item,t.dept,t.state])}/></section></main></div></div>;
}
