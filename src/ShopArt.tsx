// The shop drawn as art you can use. Each station has its own machine that moves while its timer runs,
// and the line shows one MO's real frames: drag a frame (or tap it, then tap a stop) to pass it along.
import { useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import type { MOFrame } from './production-data';

const INK = '#171717', RED = '#c8252c', GLASS = '#dfe8ea', STEEL = '#c9cccd';
const art: Record<string, ReactNode> = {
  rack: <><path d="M8 4v34M56 4v34M8 12h48M8 22h48M8 32h48" stroke={INK} strokeWidth="2.4" /><path d="M13 9.5h34M13 19.5h38M13 29.500h28" stroke={STEEL} strokeWidth="3.4" /><path d="M13 19.500h16" stroke={RED} strokeWidth="3.4" /></>,
  saw: <><path d="M4 30h56M10 30v8M54 30v8" stroke={INK} strokeWidth="2.4" /><path d="M4 26h56" stroke={STEEL} strokeWidth="5" /><g className="sa-spin"><circle cx="32" cy="15" r="11" fill="#fff" stroke={INK} strokeWidth="2.2" strokeDasharray="3.400 1.8" /><path d="M32 7v16M24 15h16" stroke={RED} strokeWidth="2" /></g><circle cx="32" cy="15" r="2.5" fill={INK} /></>,
  table: <><path d="M4 31h56M11 31v8M53 31v8" stroke={INK} strokeWidth="2.4" /><path d="M14 8h36v20H14zM26 8v20M38 8v20" fill={GLASS} stroke={INK} strokeWidth="2.2" /><g className="sa-tap"><path d="M47 4l8 8M52 9l-9 9" stroke={RED} strokeWidth="3" /></g></>,
  truck: <g className="sa-roll"><path d="M3 9h37v22H3z" fill="#fff" stroke={INK} strokeWidth="2.2" /><path d="M40 16h11l8 8v7H40z" fill={RED} stroke={INK} strokeWidth="2.2" /><path d="M46 19h4l4 5h-8z" fill={GLASS} /><path d="M10 14v12M17 14v12M24 14v12M31 14v12" stroke={STEEL} strokeWidth="3" /><circle cx="14" cy="33" r="5" fill={INK} /><circle cx="49" cy="33" r="5" fill={INK} /></g>,
  door: <><path d="M20 4h24v35H20z" fill="#fff" stroke={INK} strokeWidth="2.4" /><path d="M25 9h14v21H25z" fill={GLASS} stroke={INK} strokeWidth="1.600" /><g className="sa-tap"><path d="M40 22h14v5h-5v8h-5v-8h-4z" fill={RED} /></g></>,
  wrap: <><path d="M10 12h34v22H10z" fill="#fff" stroke={INK} strokeWidth="2.2" /><path d="M10 18l34-4M10 25l34-4M10 32l34-4" stroke={STEEL} strokeWidth="3" /><g className="sa-spin"><circle cx="51" cy="14" r="7" fill="#fff" stroke={RED} strokeWidth="3" /><path d="M51 9v5" stroke={RED} strokeWidth="2" /></g></>,
  crate: <><path d="M9 9h46v29H9z" fill="#fff" stroke={INK} strokeWidth="2.400" /><path d="M9 18h46M9 29h46M9 9l46 29" stroke={INK} strokeWidth="1.800" /><path d="M9 9h8v29H9zM47 9h8v29h-8z" fill={STEEL} stroke={INK} strokeWidth="1.800" /></>,
  panel: <><path d="M8 8h22v13H8zM34 8h22v13H34zM8 25h22v13H8z" fill={STEEL} stroke={INK} strokeWidth="2" /><g className="sa-tap"><path d="M34 25h22v13H34z" fill={RED} stroke={INK} strokeWidth="2" /></g></>,
  glass: <><path d="M14 5h36v33H14z" fill={GLASS} stroke={INK} strokeWidth="2.400" /><path d="M20 30L38 10M28 33L44 15" stroke="#fff" strokeWidth="3" /><g className="sa-tap"><circle cx="32" cy="22" r="5.500" fill={RED} /></g></>,
  brake: <><path d="M6 34h52" stroke={INK} strokeWidth="3" /><path d="M12 30h26l12-14" fill="none" stroke={STEEL} strokeWidth="4" /><g className="sa-tap"><path d="M26 5h24v9l-12 8-12-8z" fill="#fff" stroke={INK} strokeWidth="2.200" /><path d="M26 8h24" stroke={RED} strokeWidth="3" /></g></>,
  wait: <><path d="M14 5h28l8 8v26H14z" fill="#fff" stroke={INK} strokeWidth="2.200" /><path d="M42 5v8h8M20 18h24M20 25h24M20 32h13" fill="none" stroke={INK} strokeWidth="2" /></>,
};
const kindOf = (station: string) => station.startsWith('Rhino') ? 'saw' : station.startsWith('Assembly') ? 'table' : ({ 'Shipping and Receiving': 'truck', 'Door Hardware Installation': 'door', 'Wrapping Station': 'wrap', Specialty: 'wrap', Crating: 'crate', 'ACM Panel': 'panel', 'Pre Glazed Systems': 'glass', CMF: 'brake' } as Record<string, string>)[station] ?? 'wait';
export function StationArt({ station, kind, live }: { station?: string; kind?: string; live?: boolean }) { return <svg className={`sa${live ? ' live' : ''}`} viewBox="0 0 64 42" fill="none" aria-hidden="true">{art[kind ?? kindOf(station ?? '')]}</svg> }

/** The building at the end of the line. One window lights up for every share of frames delivered. */
function Building({ part }: { part: number }) { const lit = Math.round(part * 12); return <svg className="sa" viewBox="0 0 64 42" aria-hidden="true"><path d="M16 2h32v38H16z" fill="#fff" stroke={INK} strokeWidth="2.200" />{Array.from({ length: 12 }, (_, i) => <rect key={i} className="sa-win" x={19.500 + (i % 3) * 9} y={30.500 - Math.floor(i / 3) * 8.600} width="7" height="6.400" fill={i < lit ? RED : GLASS} />)}<path d="M4 40h56" stroke={INK} strokeWidth="2.400" /></svg> }

export function FrameDrawing({ f, at }: { f: MOFrame; at: number }) { const c = Math.min(8, Math.max(1, f.panels ?? 2)), r = Math.min(5, Math.max(1, f.rows ?? 1)); return <span className={`sa-frame at${at}`} style={{ '--c': c, '--r': r } as CSSProperties}>{Array.from({ length: c * r }, (_, i) => <i key={i} />)}</span> }

export const STOPS: [string, string][] = [['wait', 'Not started'], ['rack', 'Inventory'], ['saw', 'Cutting'], ['table', 'Assembly'], ['truck', 'Shipping'], ['site', 'Job Site']];
/** here(frame)[i] = how many of that frame are standing at stop i. */
export function FrameLine({ frames, here, move, live }: { frames: MOFrame[]; here: (f: MOFrame) => number[]; move: (list: { f: MOFrame; from: number }[], to: number) => void; live: string[] }) {
  const [picked, setPicked] = useState<string[]>([]), [drag, setDrag] = useState<{ id: string; x: number; y: number; over: number } | null>(null), start = useRef({ x: 0, y: 0, moved: false });
  const tokens = frames.flatMap(f => here(f).map((n, from) => ({ id: `${f.id}|${from}`, f, from, n })).filter(t => t.n > 0)), total = frames.reduce((a, f) => a + f.qty, 0), site = frames.reduce((a, f) => a + here(f)[5], 0);
  const chosen = tokens.filter(t => picked.includes(t.id)), send = (to: number, also?: string) => { const list = tokens.filter(t => (picked.includes(t.id) || t.id === also) && t.from !== to); if (list.length) move(list, to); setPicked([]) };
  const over = (e: PointerEvent) => Number((document.elementsFromPoint(e.clientX, e.clientY) as HTMLElement[]).find(n => n.dataset?.stop !== undefined)?.dataset.stop ?? -1);
  return <section className="sa-line" aria-label="Frames through the shop">
    {STOPS.map(([kind, label], i) => { const mine = tokens.filter(t => t.from === i), n = mine.reduce((a, t) => a + t.n, 0), can = chosen.some(t => t.from !== i); return <div key={kind} data-stop={i} className={`sa-stop${drag?.over === i ? ' over' : ''}${can ? ' can' : ''}`}>
      <button className="sa-head" disabled={!can} onClick={() => send(i)}>{kind === 'site' ? <Building part={total ? site / total : 0} /> : <StationArt kind={kind} live={live.includes(kind)} />}<span>{can ? 'Move here' : label} <b>{n}</b></span></button>
      <div className="sa-tokens">{mine.map(t => <button key={t.id} className={`sa-token${picked.includes(t.id) ? ' on' : ''}${drag?.id === t.id ? ' drag' : ''}`} aria-pressed={picked.includes(t.id)} aria-label={`${t.f.name}, ${t.n} at ${label}`} style={drag?.id === t.id ? { transform: `translate(${drag.x}px, ${drag.y}px)` } : undefined}
        onPointerDown={e => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); start.current = { x: e.clientX, y: e.clientY, moved: false } }}
        onPointerMove={e => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; const x = e.clientX - start.current.x, y = e.clientY - start.current.y; if (Math.abs(x) + Math.abs(y) > 6) start.current.moved = true; if (start.current.moved) setDrag({ id: t.id, x, y, over: over(e) }) }}
        onPointerUp={e => { if (!start.current.moved) return; const to = over(e); setDrag(null); if (to >= 0 && to !== t.from) send(to, t.id) }} onPointerCancel={() => setDrag(null)}
        onClick={() => { if (start.current.moved) { start.current.moved = false; return } setPicked(p => p.includes(t.id) ? p.filter(x => x !== t.id) : [...p, t.id]) }}><FrameDrawing f={t.f} at={i} /><small>{t.f.name.split('/').pop()?.trim()}{t.n > 1 && <b> ×{t.n}</b>}</small></button>)}</div></div> })}
  </section>;
}
