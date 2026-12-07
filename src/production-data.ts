export type MOState = 'draft' | 'confirmed' | 'planned' | 'progress' | 'done' | 'cancelled';
export type TaskState = 'Planned' | 'Ready' | 'Running' | 'Paused' | 'Blocked' | 'Awaiting QC' | 'Complete' | 'Canceled';
export type Product = 'CW Frame Fabrication' | 'SF Frame Fabrication' | 'CW Frames Fabrication PP & FC' | 'Cassette Unit Fabrication' | 'Aluminum Door Slab';
export type SystemType = 'Curtainwall' | 'Storefront' | 'Mixed';
export { fmtMinutes, stationTimes } from './standard-times';
import { liveSeed, TODAY, workday } from './today';
import { stationTimes, type MOKind, type StationTime } from './standard-times';
export type { MOKind } from './standard-times';

export interface Job { id:string; number:string; name:string; color:string; gc:string }
export interface MO {
  id:string; ref:string; product:Product; system:SystemType; jobId:string; sequence:string; state:MOState;
  frames:number; stockLengths:number; horizontals:number; joints:number; vinylFeet:number; progress:number;
  start:string; due:string; assignee:string; workCenter:string;
  // What people entered on the MO. Missing = the demo values below are used.
  frontSet?:boolean; lines?:MOLine[]; frameList?:MOFrame[]; sheets?:MOSheet[]; csvName?:string; csvAt?:string;
  times?:Partial<Record<StationTime['key'],{minutes?:number;workers?:number}>>; history?:MOHistory[];
}
export interface MOLine { id:string; code:string; description:string; color:string; size:string; qty:number }
export interface MOFrame { id:string; name:string; qty:number; panels?:number; rows?:number; notes?:string }
export interface MOSheet { center:string; name:string; file:string }
export interface MOHistory { id:string; who:string; when:string; kind:string; text:string }
export interface Segment { start:string; end?:string; crew:number }
export interface Task {
  crew?:number;
  id:string; order:string; moId?:string; jobId:string; sequence:string; dept:string; operation:string; item:string;
  required:number; unit:string; done:number; passed:number; held:number; qc:boolean; state:TaskState; due:string;
  plannedHours:number; segments:Segment[]; rank?:number; blocker?:string|{reason:string;owner:string}; worksheet?:string;
  step:number; group?:string; route?:string; ops?:string[]; opsDone?:boolean[];
}

export const jobs:Job[] = [
  {id:'j1',number:'L01583',name:'MUSC Clemson Medical Office',gc:'Brasfield & Gorrie',color:'Sunstorm'}, // color = the job's real sticks in Odoo (12/2 copy)
  {id:'j2',number:'L01513',name:'ODU New Biology Building',gc:'Whiting-Turner',color:'Sunstorm Pewter'},
  {id:'j3',number:'S01376',name:'HUB Raleigh',gc:'Clancy & Theys',color:'Black Anodized'},
  {id:'j4',number:'S01547',name:'MUSC MOB Indian Land',gc:'Rodgers Builders',color:'Ultrapon'}, // color = the job's real sticks in Odoo (12/2 copy)
  {id:'j5',number:'L01610',name:'Wake Tech RTP Hall B',gc:'Barnhill Contracting',color:'Champagne Anodized'},
  {id:'j6',number:'L01587',name:'UNCC Richardson Stadium Expansion',gc:'Not listed',color:'Not specified'},
  {id:'j7',number:'L01598',name:'Atrium Pineville Tower',gc:'Turner Construction',color:'Class I Clear Anodized'},
  {id:'j8',number:'S01645',name:'Durham County Library SW',gc:'Skanska',color:'Black Anodized'},
];
export const people = [
  {id:'p1',name:'Anthony'},{id:'p2',name:'Luis Ortega'},{id:'p3',name:'Marcus Webb'},{id:'p4',name:'Chase'},
  {id:'p5',name:'Silvia'},{id:'p7',name:'Omar Haddad'},{id:'p8',name:'Cameron'},{id:'p9',name:'Rafael Soto'},{id:'p10',name:'Cutting and Door Department'},
];
const mo=(x:Omit<MO,'ref'>):MO=>({...x,ref:`WH/MO/${x.id}`});
export const seedMOs:MO[] = liveSeed([
  mo({id:'00320',product:'Aluminum Door Slab',system:'Mixed',jobId:'j6',sequence:'',state:'confirmed',frames:1,stockLengths:0,horizontals:0,joints:0,vinylFeet:0,progress:0,start:'2026-11-05',due:'2026-11-05',assignee:'p10',workCenter:'Cutting and Door Department'}),
  mo({id:'00339',product:'CW Frame Fabrication',system:'Curtainwall',jobId:'j1',sequence:'4',state:'draft',frames:12,stockLengths:57,horizontals:24,joints:44,vinylFeet:0,progress:0,start:'2026-12-01',due:'2026-12-05',assignee:'p1',workCenter:'Shipping and Receiving'}),
  mo({id:'00338',product:'SF Frame Fabrication',system:'Storefront',jobId:'j5',sequence:'2',state:'planned',frames:8,stockLengths:26,horizontals:16,joints:32,vinylFeet:0,progress:0,start:'2026-11-25',due:'2026-11-27',assignee:'p9',workCenter:'Shipping and Receiving'}),
  mo({id:'00337',product:'SF Frame Fabrication',system:'Storefront',jobId:'j4',sequence:'1',state:'draft',frames:6,stockLengths:18,horizontals:12,joints:24,vinylFeet:0,progress:0,start:'2026-11-30',due:'2026-12-03',assignee:'p1',workCenter:'Shipping and Receiving'}),
  mo({id:'00336',product:'CW Frame Fabrication',system:'Curtainwall',jobId:'j2',sequence:'6',state:'confirmed',frames:7,stockLengths:34,horizontals:14,joints:28,vinylFeet:0,progress:0,start:'2026-11-26',due:'2026-12-02',assignee:'p8',workCenter:'Shipping and Receiving'}),
  mo({id:'00335',product:'CW Frames Fabrication PP & FC',system:'Curtainwall',jobId:'j1',sequence:'3',state:'planned',frames:14,stockLengths:38,horizontals:0,joints:0,vinylFeet:520,progress:0,start:'2026-11-25',due:'2026-11-26',assignee:'p3',workCenter:'Rhino 1350'}),
  mo({id:'00334',product:'CW Frame Fabrication',system:'Curtainwall',jobId:'j1',sequence:'3',state:'progress',frames:14,stockLengths:62,horizontals:28,joints:48,vinylFeet:0,progress:.75,start:'2026-11-20',due:'2026-11-25',assignee:'p2',workCenter:'Assembly Team 1'}),
  mo({id:'00333',product:'SF Frame Fabrication',system:'Storefront',jobId:'j4',sequence:'3',state:'progress',frames:5,stockLengths:21,horizontals:10,joints:20,vinylFeet:0,progress:.34,start:'2026-11-23',due:'2026-11-26',assignee:'p3',workCenter:'Rhino 1350'}),
  mo({id:'00332',product:'CW Frame Fabrication',system:'Curtainwall',jobId:'j2',sequence:'5A',state:'progress',frames:2,stockLengths:18,horizontals:12,joints:34,vinylFeet:0,progress:.75,start:'2026-11-19',due:'2026-11-27',assignee:'p2',workCenter:'Assembly Team 1'}),
  mo({id:'00331',product:'CW Frame Fabrication',system:'Curtainwall',jobId:'j2',sequence:'2',state:'progress',frames:9,stockLengths:41,horizontals:18,joints:32,vinylFeet:0,progress:.25,start:'2026-11-18',due:'2026-11-24',assignee:'p3',workCenter:'Rhino 1350'}),
  mo({id:'00330',product:'Cassette Unit Fabrication',system:'Curtainwall',jobId:'j2',sequence:'2',state:'confirmed',frames:9,stockLengths:22,horizontals:0,joints:36,vinylFeet:0,progress:0,start:'2026-11-27',due:'2026-12-01',assignee:'p2',workCenter:'Shipping and Receiving'}),
  mo({id:'00329',product:'CW Frame Fabrication',system:'Curtainwall',jobId:'j7',sequence:'9',state:'done',frames:5,stockLengths:20,horizontals:10,joints:16,vinylFeet:0,progress:1,start:'2026-11-12',due:'2026-11-19',assignee:'p2',workCenter:'Assembly Team 1'}),
  mo({id:'00328',product:'CW Frame Fabrication',system:'Curtainwall',jobId:'j3',sequence:'6',state:'planned',frames:10,stockLengths:48,horizontals:20,joints:38,vinylFeet:0,progress:0,start:'2026-11-26',due:'2026-12-02',assignee:'p7',workCenter:'Shipping and Receiving'}),
  mo({id:'00327',product:'CW Frame Fabrication',system:'Curtainwall',jobId:'j3',sequence:'5',state:'progress',frames:11,stockLengths:54,horizontals:22,joints:40,vinylFeet:0,progress:.5,start:'2026-11-17',due:'2026-11-24',assignee:'p7',workCenter:'Rhino 1350'}),
  mo({id:'00326',product:'CW Frames Fabrication PP & FC',system:'Curtainwall',jobId:'j3',sequence:'5',state:'done',frames:11,stockLengths:30,horizontals:0,joints:0,vinylFeet:440,progress:1,start:'2026-11-14',due:'2026-11-21',assignee:'p9',workCenter:'Specialty'}),
]);

export function jobOf(id:string){return jobs.find(j=>j.id===id) || jobs[0]}
export function personOf(id:string){return people.find(p=>p.id===id)?.name || 'Unassigned'}
export const deptInfo:Record<string,{lead:string}> = {
  'Shipping and Receiving':{lead:'Silvia'},'Rhino 1350':{lead:'Marcus Webb'},'Door Hardware Installation':{lead:'Corey Vega'},Specialty:{lead:'Dustin Hughes'},'Assembly Team 1':{lead:'Luis Ortega'},'Assembly Team 2':{lead:'Omar Haddad'},'ACM Panel':{lead:'Angel Sanders'},'Pre Glazed Systems':{lead:'Isaac Rivera'},CMF:{lead:'Nate Simmons'}
};

export const moKind=(m:MO):MOKind=>m.product==='Aluminum Door Slab'?'door':m.product.includes('PP & FC')?'pbfc':m.system==='Curtainwall'?'curtainwall':m.frontSet?'frontset':'storefront';
/** Standard times for an MO, with any minutes or workers someone set by hand. */
export function moTimes(m:MO):StationTime[]{
  if(m.product==='Aluminum Door Slab')return [];
  return stationTimes({kind:moKind(m),stockLengths:m.stockLengths,horizontals:m.horizontals,joints:m.joints,vinylFeet:m.vinylFeet}).map(t=>{
    const o=m.times?.[t.key];if(!o)return t;
    return{...t,workers:o.workers??t.workers,minutes:o.minutes??t.minutes,formula:o.minutes===undefined?t.formula:`Set by hand. Standard is ${t.minutes} min`};
  });
}

export function buildTasks(mos:MO[]):Task[]{
  const fromMOs=mos.filter(m=>m.state!=='cancelled').flatMap(m=>{
    if(m.product==='Aluminum Door Slab')return [];
    const kind:MOKind=moKind(m)==='frontset'?'storefront':moKind(m);
    const built=moTimes(m).map((s,i,all)=>{
      const complete=m.state==='done'||(m.state==='progress'&&i<Math.floor(m.progress*all.length));
      const running=m.state==='progress'&&i===Math.floor(m.progress*all.length);
      const required=s.key==='sr'?6:s.key==='cut'?m.stockLengths:s.key==='route'?m.horizontals:s.key==='vinyl'?m.vinylFeet:m.frames;
      const state:TaskState=complete?'Complete':running?'Running':m.state==='planned'&&i===0?'Ready':'Planned';
      const done=complete?required:running?Math.max(1,Math.floor(required*.45)):0;
      const team=s.workCenter==='Assembly Team 1'&&Number(m.id)%2?'Assembly Team 2':s.workCenter;
      return {id:`WO-${m.id}-${i+1}`,order:m.ref,moId:m.id,jobId:m.jobId,sequence:m.sequence,dept:team,operation:s.operation,item:`${m.frames} frames, ${m.product}`,required,unit:s.key==='cut'?'sticks':s.key==='route'?'pieces':s.key==='vinyl'?'lf':s.key==='sr'?'lines':'frames',done,passed:complete&&i===all.length-1?required:0,held:0,qc:i===all.length-1,state,due:m.due,crew:s.workers,plannedHours:Math.round(s.minutes*s.workers/6)/10,segments:running?[{start:`${TODAY}T07:15`,crew:s.workers}]:complete?[{start:`${workday(TODAY,-1)}T07:00`,end:`${workday(TODAY,-1)}T09:10`,crew:s.workers}]:[],worksheet:i?`${m.ref.replace('WH/MO/','FAB-')} rev 1`:undefined,step:i+1,group:kind,route:kind};
    });
    if(kind!=='pbfc')built.push({id:`WO-${m.id}-load`,order:m.ref,moId:m.id,jobId:m.jobId,sequence:m.sequence,dept:Number(m.id)%2?'Assembly Team 2':'Assembly Team 1',operation:'Load to deliver',item:`${m.frames} frames, ${m.product}`,required:m.frames,unit:'frames',done:m.state==='done'?m.frames:0,passed:0,held:0,qc:false,state:m.state==='done'?'Complete':'Planned',due:m.due,plannedHours:Math.round(m.frames*.25*10)/10,segments:[],step:built.length+1,group:kind,route:kind});
    return built;
  });
  const plans:{order:string;jobId:string;sequence:string;item:string;qty:number;unit:string;due:string;steps:[string,string,TaskState,boolean,string[]?][]}[]=liveSeed([
    {order:'DR-0041',jobId:'j5',sequence:'2',item:'Doors D101 to D112',qty:12,unit:'doors',due:'2026-11-30',steps:[['Shipping and Receiving','Receive doors, frames and hardware','Complete',false],['Door Hardware Installation','Door prep','Running',true,['Unwrap and measure','Fit DDDT','Notch on machine','Install hardware','Wrap doors']],['Assembly Team 2','Assemble frames','Ready',true]]},
    {order:'DR-0043',jobId:'j3',sequence:'6',item:'Door frames DF1 to DF8',qty:8,unit:'openings',due:'2026-12-03',steps:[['Shipping and Receiving','Receive doors, frames and hardware','Ready',false],['Door Hardware Installation','Door prep','Planned',true,['Unwrap and measure','Fit DDDT','Notch on machine','Install hardware','Wrap doors']],['Assembly Team 2','Assemble frames','Planned',true]]},
    {order:'SUN-0003',jobId:'j1',sequence:'5',item:'Sunshades SS-1 to SS-24',qty:24,unit:'pcs',due:'2026-12-01',steps:[['Shipping and Receiving','Pull the take off','Complete',false],['Specialty','Cut sunshades','Running',true]]},
    {order:'ACM-0018',jobId:'j1',sequence:'4',item:'ACM panels P-401 to P-446',qty:46,unit:'panels',due:'2026-12-04',steps:[['Shipping and Receiving','Receive sheets and extrusions','Complete',false],['ACM Panel','Program, prep documents, cut panels','Running',true,['Program panels','Prep documents','Cut panels']],['Rhino 1350','Cut framing','Complete',false],['ACM Panel','Fab panels, crate, deliver','Planned',true]]},
    {order:'ACM-0019',jobId:'j2',sequence:'3',item:'ACM panels P-301 to P-330',qty:30,unit:'panels',due:'2026-11-25',steps:[['Shipping and Receiving','Receive sheets and extrusions','Complete',false],['ACM Panel','Program, prep documents, cut panels','Complete',true,['Program panels','Prep documents','Cut panels']],['Rhino 1350','Cut framing','Complete',false],['ACM Panel','Fab panels, crate, deliver','Blocked',true,['Fab panels','Crate','Stage for delivery']]]},
    {order:'PG-0007',jobId:'j2',sequence:'5A',item:'Pre-glazed units U1 to U18',qty:18,unit:'units',due:'2026-12-01',steps:[['Shipping and Receiving','Pull the take off','Complete',false],['Rhino 1350','Cut','Complete',false],['Assembly Team 2','Assemble','Awaiting QC',true],['Pre Glazed Systems','Install glass','Planned',true]]},
    {order:'CMF-0112',jobId:'j1',sequence:'3',item:'Back pans BP-1 to BP-64',qty:64,unit:'pcs',due:'2026-11-27',steps:[['Shipping and Receiving','Receive sheet','Complete',false],['CMF','Make pans','Running',true,['Shear blanks','Notch corners','Brake legs','Weld corners if specified']],['Assembly Team 1','Install on frames','Planned',true]]},
    {order:'CMF-0115',jobId:'j2',sequence:'4',item:'Shadow boxes SB-1 to SB-22',qty:22,unit:'pcs',due:'2026-12-02',steps:[['Shipping and Receiving','Receive sheet','Complete',false],['CMF','Make pans','Paused',true],['Assembly Team 1','Install on frames','Planned',true]]},
    {order:'CMF-0118',jobId:'j4',sequence:'2',item:'Steel clips C-1 to C-180',qty:180,unit:'pcs',due:'2026-12-04',steps:[['Shipping and Receiving','Receive steel','Ready',false],['CMF','Make clips','Planned',true,['Cut to length','Punch or drill holes','Galvanize or paint if specified']]]},
    {order:'CMF-0120',jobId:'j2',sequence:'4',item:'Sill flashing and head trims',qty:340,unit:'lf',due:'2026-11-30',steps:[['Shipping and Receiving','Receive coil','Complete',false],['CMF','Break profiles','Ready',true,['Shear blanks','Brake to profile','Hem, mark and bundle']]]},
    {order:'CMF-0121',jobId:'j3',sequence:'6',item:'Tap plates TP-1 to TP-40',qty:40,unit:'pcs',due:'2026-12-03',steps:[['Shipping and Receiving','Receive plate','Planned',false],['CMF','Make tap plates','Planned',true,['Cut plates','Drill and tap','Deburr']]]},
  ]);
  const filler=plans.flatMap((p,pi)=>p.steps.map(([dept,operation,state,qc,ops],i)=>{const done=state==='Complete'||state==='Awaiting QC'?p.qty:['Running','Paused','Blocked'].includes(state)?Math.round(p.qty*(.35+(pi%3)*.1)):0,parallel=p.order.startsWith('DR-')?[1,2,2][i]:p.order.startsWith('ACM-')?[1,2,2,3][i]:i+1;return{id:`WO-F${pi+1}-${i+1}`,order:p.order,jobId:p.jobId,sequence:p.sequence,dept,operation,item:p.item,required:p.qty,unit:p.unit,done,passed:state==='Complete'&&qc?p.qty:0,held:0,qc,state,due:p.due,plannedHours:Math.round(p.qty*(i+1)*.15*10)/10,segments:state==='Running'?[{start:`${TODAY}T${String(7+pi%3).padStart(2,'0')}:15`,crew:dept.includes('Assembly')?4:2}]:state==='Complete'?[{start:`${workday(TODAY,-1)}T07:00`,end:`${workday(TODAY,-1)}T09:10`,crew:2}]:[],worksheet:i?`${p.order} rev 1`:undefined,step:parallel,group:p.order.split('-')[0].toLowerCase(),route:p.order,ops,opsDone:ops?.map((_,n)=>n<Math.ceil(ops.length/2)),blocker:state==='Blocked'?{reason:'Waiting on revised panel layout from the PM (P-318 to P-322)',owner:'Tasha Greene'}:undefined} as Task}));
  const all=[...fromMOs,...filler];
  const stale=all.find(t=>t.moId==='00333'&&t.dept==='Rhino 1350'&&t.state==='Running');if(stale)stale.segments=[{start:`${workday(TODAY,-1)}T14:00`,crew:2}];
  const awaiting=all.find(t=>t.moId==='00334'&&t.dept.startsWith('Assembly')&&t.operation!=='Load to deliver');if(awaiting){awaiting.state='Awaiting QC';awaiting.done=awaiting.required;awaiting.segments=awaiting.segments.map(s=>s.end?s:{...s,end:`${TODAY}T09:30`})}
  const blocked=all.find(t=>t.moId==='00331'&&t.operation.toLowerCase().includes('end mill'));if(blocked){blocked.state='Blocked';blocked.blocker={reason:'End mill bit broke on the router, replacement ordered',owner:'Marcus Webb'}}
  const crewChange=all.find(t=>t.moId==='00332'&&t.dept.startsWith('Assembly')&&t.operation!=='Load to deliver');if(crewChange)crewChange.segments=[...crewChange.segments.filter(s=>s.end),{start:`${TODAY}T06:45`,end:`${TODAY}T08:45`,crew:3},{start:`${TODAY}T08:45`,crew:2}];
  return all;
}

export function moDetail(m:MO){
  const job=jobOf(m.jobId),kind:MOKind=moKind(m),times=moTimes(m),stage=m.state==='done'?'Shipping':m.state==='progress'?'Assembly':'Inventory';
  const doorOrder=m.product==='Aluminum Door Slab';
  const parts=kind==='storefront'||kind==='frontset'?[['451T-005','Jamb, 2 x 4-1/2',.3],['451T-001','Head, 2 x 4-1/2',.25],['451T-002','Sill, 2 x 4-1/2',.25],['451T-011','Intermediate vertical',.2]]:[['WW-2660','Mullion, 2-1/2 x 6',.34],['WW-122','Horizontal, 2-1/2 x 6',.3],['WW-2661','Jamb mullion',.18],['WW-500','Pressure plate',.1]];
  return {
    components:m.lines??(doorOrder?[]:parts.map((p,i)=>({id:`c${i}`,code:String(p[0]),description:String(p[1]),color:m.state==='draft'?'Clear':job.color,size:m.state==='draft'&&i%2===0?'':'24',qty:Math.max(1,Math.round(m.stockLengths*Number(p[2])))}))),
    frames:(m.frameList??Array.from({length:doorOrder?0:m.frames},(_,i):MOFrame=>({id:`f${i}`,name:`${m.sequence} / ${'ABCDE'[i%5]}${i+1}`,qty:i%5===0?2:1,panels:2+i%4,rows:1+i%3}))).map(f=>({...f,stage})),
    worksheets:m.sheets??(doorOrder?[]:[{center:'Shipping and Receiving',name:'Take Off',file:m.id==='00337'?'':`${job.number} Seq ${m.sequence} Takeoff.pdf`},{center:'Rhino 1350',name:'Prepped Fab Sheets',file:m.id==='00337'?'':`${job.number} Seq ${m.sequence} Prep Fab Sheet.pdf`},{center:'Assembly Team 1',name:'Prepped Fab Sheets',file:m.id==='00337'?'':`${job.number} Seq ${m.sequence} Prep Fab Sheet.pdf`}]),
    times
  };
}
