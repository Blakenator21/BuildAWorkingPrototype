import { stampNow } from './today';
import { useEffect, useMemo, useState } from 'react';
import { buildTasks, seedMOs, type Task } from './production-data';

const KEY='production.tasks.v2',EVENT='production-change';
type Changes=Record<string,Task>;
const read=():Changes=>{try{const value=JSON.parse(localStorage.getItem(KEY)||'null');return value&&typeof value==='object'?value:{}}catch{return{}}};
const write=(value:Changes)=>{localStorage.setItem(KEY,JSON.stringify(value));window.dispatchEvent(new Event(EVENT))};
export const nowStamp=stampNow;
export function startTask(task:Task,crew?:number):Task{const now=nowStamp(),count=crew??task.segments.at(-1)?.crew??task.crew??(task.dept.includes('Assembly')?4:2);return{...task,state:'Running',blocker:undefined,segments:[...task.segments.map(s=>s.end?s:{...s,end:now}),{start:now,crew:count}]}}
export function pauseTask(task:Task):Task{const now=nowStamp();return{...task,state:'Paused',segments:task.segments.map(s=>s.end?s:{...s,end:now})}}
export function useProduction(seed:Task[]=buildTasks(seedMOs)){
  const[changes,setChanges]=useState<Changes>(()=>read()),[now,setNow]=useState(nowStamp);
  useEffect(()=>{const sync=()=>setChanges(read()),storage=(e:StorageEvent)=>e.key===KEY&&sync(),timer=setInterval(()=>setNow(nowStamp()),20000);setNow(nowStamp());window.addEventListener('storage',storage);window.addEventListener(EVENT,sync);return()=>{clearInterval(timer);window.removeEventListener('storage',storage);window.removeEventListener(EVENT,sync)}},[]);
  const tasks=useMemo(()=>seed.map(t=>changes[t.id]?{...changes[t.id],crew:t.crew,plannedHours:t.plannedHours}:t),[seed,changes]);
  const save=(task:Task)=>write({...read(),[task.id]:task}),saveMany=(list:Task[])=>write({...read(),...Object.fromEntries(list.map(t=>[t.id,t]))});
  return{tasks,now,save,saveMany,nowStamp};
}
