import { liveSeed, TODAY } from './today';
import { jobs as baseJobs, people as basePeople } from './production-data';

export type ProjectStage='Bidding'|'Preconstruction'|'Fabrication'|'Installation'|'Closeout'|'On hold';
export type ReleaseStatus='Not released'|'Fab sheets in review'|'Released'|'In production'|'Shipped'|'Installed';
// Optional fields match Odoo's fab.sequence.line: floor, released / remaining qty, fabricated,
// required and actual delivery dates, comments. When missing they're worked out from the status.
export interface Elevation {id:string;name:string;system:'Curtain wall'|'Storefront';qty:number;panels:number;rows:number;fabSheet:boolean;floor?:string;released?:number;fabricated?:boolean;comment?:string;required?:string;actual?:string}
export interface Sequence {id:string;name:string;area:string;status:ReleaseStatus;fabStart:string;shipDate:string;elevations:Elevation[];mos:{id:string;ref:string}[];requiredDelivery?:string;actualDelivery?:string;comments?:string}
export interface DocFile {id:string;name:string;type:string;size:string;modified:string;by:string}
export interface Folder {id:string;name:string;folders:Folder[];files:DocFile[]}
export interface Contact {id:string;name:string;initials:string;company:string;title:string;email:string;phone:string;permission:string}
export interface Company {id:string;name:string;trade:string;address:string;phone:string;people:number}
export interface Project {
  id:string;number:string;name:string;gc:string;color:string;pm:string;stage:ProjectStage;address:string;architect:string;owner:string;
  contractValue:number;start:string;finish:string;systems:string[];sequencesList:Sequence[];documents:Folder;contacts:Contact[];companies:Company[];
}
const details:Record<string,[string,string,string,number,string,string[]]>={
  j1:['200 Patrick Square Blvd, Clemson, SC','McMillan Pazdan Smith','MUSC Health',2480000,'2026-08-03',['Curtain wall','Storefront','Entrances']],
  j2:['4501 Elkhorn Ave, Norfolk, VA','Clark Nexsen','Old Dominion University',3910000,'2026-07-13',['Curtain wall','Cassette','Storefront']],
  j3:['301 Hillsborough St, Raleigh, NC','Duda Paine Architects','Grubb Properties',4250000,'2026-05-04',['Curtain wall','Storefront']],
  j4:['9701 Charlotte Hwy, Indian Land, SC','LS3P','MUSC Health',1120000,'2026-10-05',['Storefront','Entrances']],
  j5:['10908 Chapel Hill Rd, Morrisville, NC','Clark Nexsen','Wake Technical Community College',1640000,'2026-09-14',['Storefront','Curtain wall']],
  j7:['10628 Park Rd, Pineville, NC','HKS','Atrium Health',5300000,'2026-01-12',['Curtain wall','Storefront','Entrances']],
  j8:['3605 Shannon Rd, Durham, NC','Szostak Design','Durham County',880000,'2026-11-02',['Storefront']],
};
const addDays=(iso:string,n:number)=>{const d=new Date(iso+'T12:00');d.setDate(d.getDate()+n);return d.toISOString().slice(0,10)};
const stages:Record<string,ProjectStage>={j1:'Fabrication',j2:'Fabrication',j3:'Fabrication',j4:'Fabrication',j5:'Fabrication',j7:'Closeout',j8:'On hold'};
const areas=['Level 1 South','Level 1 East','Level 2 South','Level 2 East','Level 3 South','Roof penthouse','Main entry'];
const statuses:ReleaseStatus[]=['Installed','Shipped','In production','Released','Fab sheets in review','Not released'];

function sequences(id:string,count:number,start:string):Sequence[]{
  return Array.from({length:count},(_,i)=>{
    const name=id==='j2'&&i===4?'5A':String(i+1),status=statuses[Math.min(5,Math.max(0,i-(id==='j7'?5:1)+1))];
    const elevs=Array.from({length:3+(i%3)},(_,k)=>({id:`${id}-s${i+1}-e${k}`,name:`${name.replace(/\D/g,'')||name} / ${'ABCDE'[i%5]}${10+k+i}`,system:(id==='j4'||id==='j8'||k===3?'Storefront':'Curtain wall') as 'Curtain wall'|'Storefront',qty:k===0?2:1,panels:2+(k%4),rows:1+(k%3),fabSheet:status!=='Not released'&&!(status==='Fab sheets in review'&&k===2)}));
    const num=330+i+(id.charCodeAt(1)%4)*3;
    return {id:`${id}-s${i+1}`,name,area:areas[i%areas.length],status,fabStart:addDays(TODAY,(i-2)*9),shipDate:addDays(TODAY,(i-2)*9+8),elevations:elevs,mos:['Released','In production','Shipped','Installed'].includes(status)?[{id:String(num).padStart(5,'0'),ref:`WH/MO/${String(num).padStart(5,'0')}`}]:[]};
  })
}
function documents(id:string,number:string,name:string,seqs:Sequence[]):Folder{
  let n=0;const file=(name:string,type:string,by='Tasha Greene',modified='Nov 18',size='1.2 MB'):DocFile=>({id:`${id}-doc${n++}`,name,type,size,modified:liveSeed(modified),by});
  const folder=(name:string,folders:Folder[]=[],files:DocFile[]=[]):Folder=>({id:`${id}-f${n++}`,name,folders,files});
  return folder(`${number} ${name}`,[
    folder('01 Contract',[],[file(`${number} Subcontract Agreement.pdf`,'pdf'),file(`${number} Schedule of Values.xlsx`,'xlsx')]),
    folder('02 Submittals',[folder('Product Data',[],[file('Curtain Wall System Product Data.pdf','pdf'),file('Storefront Product Data.pdf','pdf')])],[file('Submittal Log.xlsx','xlsx')]),
    folder('03 Shop Drawings',[],[file(`${number} Shop Drawings Rev 1.pdf`,'pdf','Chase','Sep 22','19.1 MB'),file(`${number} Shop Drawings Rev 2.dwg`,'dwg','Chase','Oct 15','6.3 MB')]),
    folder('04 Takeoffs & Fab Sheets',seqs.map(s=>folder(`Sequence ${s.name}`,[],s.status==='Not released'?[]:[file(`${number} Seq ${s.name} Takeoff.pdf`,'pdf','Chase'),file(`${number} Seq ${s.name} Prep Fab Sheet.pdf`,'pdf','Chase'),file(`${number}_Seq${s.name}_takeoff.csv`,'csv','Chase','Nov 1','12 KB')]))),
    folder('05 Packing Lists',[],[file(`Oldcastle PL ${number}-0912.pdf`,'pdf','Silvia','Nov 24','640 KB')]),
    folder('06 Photos',[folder('Shop'),folder('Jobsite')],[file('Frames staged for shipping.jpg','jpg','Luis Ortega','Nov 20','3.9 MB')]),
    folder('07 Correspondence',[],[file('RE Sequence release dates.msg','msg','Tasha Greene','Nov 19','88 KB')]),
  ])
}
function directory(id:string,gc:string,architect:string,owner:string){
  const companies:Company[]=[{id:`${id}-c1`,name:'First Choice Glass',trade:'Glazing subcontractor',address:'Charlotte, NC',phone:'(704) 555-0100',people:3},{id:`${id}-c2`,name:gc,trade:'General contractor',address:'Project city',phone:'(704) 555-0140',people:2},{id:`${id}-c3`,name:architect,trade:'Architect',address:'Charlotte, NC',phone:'(704) 555-0182',people:1},{id:`${id}-c4`,name:owner,trade:'Owner',address:'Project city',phone:'(803) 555-0119',people:1}];
  const contacts:Contact[]=[...basePeople.slice(0,3).map((p,i)=>({id:`${id}-p${i}`,name:p.name,initials:p.name.split(' ').map(x=>x[0]).join('').slice(0,2),company:'First Choice Glass',title:i?'Shop lead':'Documentation admin',email:`${p.name.split(' ')[0].toLowerCase()}@firstchoiceglass.example`,phone:`(704) 555-01${10+i}`,permission:i?'Standard':'Admin'})),{id:`${id}-x1`,name:'James Mitchell',initials:'JM',company:gc,title:'Project manager',email:'jmitchell@gc.example',phone:'(704) 555-0150',permission:'Read only'}];
  return {companies,contacts};
}
export const seedProjects:Project[]=baseJobs.filter(j=>details[j.id]).map(j=>{
  const d=details[j.id],seqs=sequences(j.id,j.id==='j2'?7:j.id==='j7'?9:5,d[4]),dir=directory(j.id,j.gc,d[1],d[2]);
  return {id:j.id,number:j.number,name:j.name,gc:j.gc,color:j.color,pm:j.id==='j3'?'Cameron':'Tasha Greene',stage:stages[j.id],address:d[0],architect:d[1],owner:d[2],contractValue:d[3],start:d[4],finish:addDays(d[4],240),systems:d[5],sequencesList:seqs,documents:documents(j.id,j.number,j.name,seqs),...dir};
});
export const releaseStatuses:ReleaseStatus[]=['Not released','Fab sheets in review','Released','In production','Shipped','Installed'];
