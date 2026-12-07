import { exportPlain } from './DataIO';
import { addDays, mondayOf, shortDay, TODAY, weekOf } from './today';
import { Fragment, useState } from 'react';
import { Button, Status } from './App';
import { COMPANY_HOLIDAYS, seedEmployees, toMin, type Company, type Punch, useAttendance } from './employee-data';

// This week and the five before it, by their Monday.
const MONDAYS=[0,1,2,3,4,5].map(n=>addDays(mondayOf(TODAY),-7*n));
const daysOf=(monday:string)=>[0,1,2,3,4,5].map(n=>addDays(monday,n));
const fileOf=(short:string,monday:string)=>{const{year,week}=weekOf(monday);return `${short} ${year} W${String(week).padStart(2,'0')} TS`};
const holidays:Record<string,string>=Object.fromEntries(COMPANY_HOLIDAYS.map(([d,name])=>[`${d.slice(6)}-${d.slice(0,2)}-${d.slice(3,5)}`,name]));
const SENT_KEY='timesheets.sent.v2',readSent=():Set<string>=>{try{const v=JSON.parse(localStorage.getItem(SENT_KEY)||'null');return new Set(Array.isArray(v)?v:[])}catch{return new Set()}};
const companies:[Company,string][]=[['1st Choice Glass','1CG'],['Junior','Junior'],['A&S','A&S'],['MRT','MRT']];
const rawHours=(p:Punch)=>p.out?Math.max(0,(toMin(p.out)-toMin(p.in))/60):0;
const dayHours=(p:Punch[])=>{const raw=p.reduce((a,x)=>a+rawHours(x),0);return raw>6?raw-.5:raw},round=(h:number)=>{const w=Math.floor(h),m=Math.round((h-w)*60);return m<15?w:m<45?w+.5:w+1};
const dayLabel=(s:string)=>new Date(`${s}T12:00:00`).toLocaleDateString('en-US',{weekday:'short',month:'numeric',day:'numeric'});
// Rows of cells with the column names first.
const download=(name:string,[head,...rows]:(string|number)[][])=>exportPlain(name,rows.map(r=>Object.fromEntries(head.map((h,c)=>[h,r[c]??'']))));

export function TimesheetsView(){
  const {punches}=useAttendance(),[week,setWeek]=useState(MONDAYS[1]),[company,setCompany]=useState<Company>('Junior'),[open,setOpen]=useState(new Set<string>()),[sent,setSent]=useState(readSent),[error,setError]=useState('');
  const days=daysOf(week),short=companies.find(x=>x[0]===company)![1],file=fileOf(short,week),people=seedEmployees.filter(e=>e.company===company).sort((a,b)=>a.name.localeCompare(b.name)),weekPunches=punches.filter(p=>days.includes(p.date));
  const rows=people.map(e=>{const mine=weekPunches.filter(p=>p.empId===e.id),perDay=days.map(d=>round(dayHours(mine.filter(p=>p.date===d&&p.out)))),jobs=[...new Set(mine.map(p=>p.job))].map(job=>({job,code:mine.find(p=>p.job===job)?.costCode||'',perDay:days.map(d=>{const dp=mine.filter(p=>p.date===d&&p.out),all=dayHours(dp),total=dp.reduce((a,p)=>a+rawHours(p),0),share=total?dp.filter(p=>p.job===job).reduce((a,p)=>a+rawHours(p),0)/total:0;return round(all*share)})}));return{e,perDay,total:perDay.reduce((a,b)=>a+b,0),jobs,missing:mine.some(p=>!p.out&&p.date<TODAY)}}),dayTotals=days.map((_,i)=>rows.reduce((a,r)=>a+r.perDay[i],0)),grand=rows.reduce((a,r)=>a+r.total,0),missing=rows.filter(r=>r.missing).length,isSent=sent.has(file);
  const exportFile=()=>download(file,[['Employee','Company','Department',...days.map(dayLabel),'Total'],...rows.map(r=>[r.e.name,r.e.company,r.e.dept,...r.perDay.map(x=>x||''),r.total])]);
  const email=()=>{if(missing){setError(`${missing} ${missing===1?'person has':'people have'} a missing clock out this week. Fix it in Attendance first.`);return}exportFile();const next=new Set(sent).add(file);localStorage.setItem(SENT_KEY,JSON.stringify([...next]));setSent(next);setError('');window.location.href=`mailto:?subject=${encodeURIComponent(file)}&body=${encodeURIComponent(`Hi Cameron,\n\nAttached is ${file} (${rows.length} people, ${grand.toFixed(1)} hours).\n\nBest regards,\nAnthony`)}`};
  return <div className="page timesheets-port"><div className="page-head"><div><div className="breadcrumb">Employees › Timesheets</div><h1>Timesheets</h1><p>Weekly company exports built from attendance records.</p></div><div className="page-actions"><Status>{isSent?'Sent to Cameron':'Draft'}</Status><Button secondary onClick={exportFile}>↓ {file} (Excel)</Button><Button disabled={isSent} onClick={email}>✉ Email to Cameron</Button></div></div>
    {error&&<div className="att-error">{error}</div>}<div className="timesheet-filters"><label><span>Week</span><select value={week} onChange={e=>{setWeek(e.target.value);setError('')}}>{MONDAYS.map(m=><option key={m} value={m}>Week {weekOf(m).week}, {shortDay(m)} to {shortDay(addDays(m,5))}</option>)}</select></label><div className="timesheet-tabs">{companies.map(([c,l])=><button className={company===c?'active':''} onClick={()=>{setCompany(c);setError('')}} key={c}>{l}<b>{seedEmployees.filter(e=>e.company===c).length}</b></button>)}</div>{missing>0&&<strong className="red">{missing} missing clock out</strong>}</div>
    <section className="table-panel"><div className="table-wrap"><table className="timesheet-table"><thead><tr><th>Employee</th>{days.map(d=><th key={d}>{dayLabel(d)}</th>)}<th>Total</th></tr></thead><tbody>{rows.map(r=><Fragment key={r.e.id}><tr onClick={()=>setOpen(s=>{const n=new Set(s);n.has(r.e.id)?n.delete(r.e.id):n.add(r.e.id);return n})}><td><strong>{open.has(r.e.id)?'⌄':'›'} {r.e.name}</strong><small className="cell-sub">{r.e.dept}{r.missing?' · Missing clock out':''}</small></td>{r.perDay.map((h,i)=><td key={i}>{holidays[days[i]]?'Holiday':h?h.toFixed(1):''}</td>)}<td><strong>{r.total.toFixed(1)}</strong></td></tr>{open.has(r.e.id)&&r.jobs.map(j=><tr className="sub-row" key={j.job}><td>{j.job}<small className="cell-sub">{j.code}</small></td>{j.perDay.map((h,i)=><td key={i}>{h?h.toFixed(1):''}</td>)}<td>{j.perDay.reduce((a,b)=>a+b,0).toFixed(1)}</td></tr>)}</Fragment>)}</tbody><tfoot><tr><td><strong>{rows.length} people, {file}</strong></td>{dayTotals.map((t,i)=><td key={i}>{t?t.toFixed(1):''}</td>)}<td><strong>{grand.toFixed(1)}</strong></td></tr></tfoot></table></div></section>
  </div>
}
