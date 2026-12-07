// Line art in 1CG's own trade, ported unchanged from the original 1CG Portal (src/components/art/facade.tsx):
// curtain-wall buildings drawn like elevations, with a light sweep across the glass and a tower crane
// on jobs still going up. Black, white and 1CG red only. Motion is CSS (Art.css), so "reduce motion" turns it off.
import './Art.css';

type FloorState = 'done' | 'active' | 'todo';

const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
function rng(seed: number) {
  let s = seed || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 };
}

/** A small tower crane. `x`,`y` = base of the mast. */
function Crane({ x, y, h, flip }: { x: number; y: number; h: number; flip?: boolean }) {
  const top = y - h, d = flip ? -1 : 1;
  return <g stroke="var(--art-fg)" strokeWidth="0.8" fill="none" strokeLinecap="round">
    <line x1={x} y1={y} x2={x} y2={top} />
    <line x1={x + 2.5} y1={y} x2={x + 2.5} y2={top} />
    {Array.from({ length: Math.floor(h / 5) }).map((_, i) => <line key={i} x1={x} y1={y - i * 5} x2={x + 2.5} y2={y - i * 5 - 5} strokeWidth="0.5" />)}
    <g className="art-jib" style={{ transformOrigin: `${x + 1.25}px ${top}px` }}>
      <line x1={x - 12 * d} y1={top} x2={x + 46 * d} y2={top} />
      <line x1={x + 1.25} y1={top - 6} x2={x + 46 * d} y2={top} strokeWidth="0.5" />
      <line x1={x + 1.25} y1={top - 6} x2={x - 12 * d} y2={top} strokeWidth="0.5" />
      <rect x={flip ? x + 6 : x - 14} y={top} width="8" height="4" fill="var(--art-fg)" stroke="none" />
      <line x1={x + 34 * d} y1={top} x2={x + 34 * d} y2={top + 16} strokeWidth="0.5" />
      <rect x={x + 34 * d - 2.5} y={top + 16} width="5" height="3" fill="var(--art-red)" stroke="none" />
    </g>
  </g>;
}

/**
 * The project as a building: one floor per sequence, bottom up. Shipped floors are glazed
 * (dark), the floor in production is 1CG red with a light sweep, the rest are open frame.
 * A crane stays on top until every floor is done.
 */
export function ProjectFacade({ seed, floors, className, title }: { seed: string; floors: FloorState[]; className?: string; title?: string }) {
  const r = rng(hash(seed));
  const W = 320, H = 120, ground = H - 6, n = Math.max(1, floors.length);
  const fh = Math.max(7, Math.min(13, 86 / n));
  const bw = 120 + Math.floor(r() * 40), bx = 110 + Math.floor(r() * 30), top = ground - n * fh;
  const cols = 8 + Math.floor(r() * 4), cw = bw / cols;
  const allDone = floors.every(f => f === 'done');
  const id = `f${hash(seed)}`;
  // Neighbors, drawn faint for depth.
  const left = { x: 18 + r() * 20, w: 60 + r() * 20, h: 40 + r() * 40 };
  const right = { x: bx + bw + 14, w: 50 + r() * 30, h: 30 + r() * 30 };
  return <svg viewBox={`0 0 ${W} ${H}`} className={`art ${className ?? ''}`} role="img" aria-label={title ?? 'Project building'}>
    {title && <title>{title}</title>}
    <defs>
      <clipPath id={`${id}-glass`}>{floors.map((f, i) => (f !== 'todo' ? <rect key={i} x={bx} y={ground - (i + 1) * fh} width={bw} height={fh} /> : null))}</clipPath>
      <linearGradient id={`${id}-sheen`} x1="0" x2="1"><stop offset="0" stopColor="white" stopOpacity="0" /><stop offset="0.5" stopColor="white" stopOpacity="0.55" /><stop offset="1" stopColor="white" stopOpacity="0" /></linearGradient>
    </defs>
    {[left, right].map((b, k) => <g key={k} stroke="var(--art-border-strong)" strokeWidth="0.6" fill="none">
      <rect x={b.x} y={ground - b.h} width={b.w} height={b.h} fill="var(--art-surface)" />
      {Array.from({ length: Math.floor(b.h / 9) }).map((_, i) => <line key={i} x1={b.x} y1={ground - (i + 1) * 9} x2={b.x + b.w} y2={ground - (i + 1) * 9} />)}
      {Array.from({ length: Math.floor(b.w / 12) }).map((_, i) => <line key={`v${i}`} x1={b.x + (i + 1) * 12} y1={ground - b.h} x2={b.x + (i + 1) * 12} y2={ground} />)}
    </g>)}
    {floors.map((f, i) => <rect key={i} x={bx} y={ground - (i + 1) * fh} width={bw} height={fh} fill={f === 'done' ? 'var(--art-fg)' : f === 'active' ? 'var(--art-red)' : 'var(--art-card)'} opacity={f === 'done' ? 0.88 : 1} style={{ transition: 'fill 0.9s ease, opacity 0.9s ease' }} />)}
    <g clipPath={`url(#${id}-glass)`}><rect className="art-sweep" x={bx - 60} y={top - 20} width="46" height={n * fh + 40} fill={`url(#${id}-sheen)`} style={{ animationDelay: `${(hash(seed) % 50) / 10}s` }} /></g>
    <g stroke="var(--art-fg)" strokeWidth="0.7">
      {Array.from({ length: cols - 1 }).map((_, c) => <line key={c} x1={bx + (c + 1) * cw} y1={top} x2={bx + (c + 1) * cw} y2={ground} stroke={c % 2 ? 'var(--art-border-strong)' : undefined} />)}
      {floors.map((f, i) => <line key={i} x1={bx} y1={ground - (i + 1) * fh} x2={bx + bw} y2={ground - (i + 1) * fh} stroke={f === 'todo' ? 'var(--art-border-strong)' : 'var(--art-card)'} strokeWidth={f === 'todo' ? 0.6 : 0.5} />)}
    </g>
    <rect x={bx} y={top} width={bw} height={n * fh} fill="none" stroke="var(--art-fg)" strokeWidth="1.4" />
    <line x1={bx - 4} y1={top - 3} x2={bx + bw + 4} y2={top - 3} stroke="var(--art-fg)" strokeWidth="1.2" />
    {!allDone && <Crane x={bx + bw * 0.7} y={top - 3} h={Math.min(38, top - 8)} flip={r() > 0.5} />}
    <line x1="4" y1={ground} x2={W - 4} y2={ground} stroke="var(--art-fg)" strokeWidth="1" />
  </svg>;
}

/** A wide glass skyline for the home page banner. */
export function SkylineArt({ className }: { className?: string }) {
  const r = rng(1583);
  const W = 1600, H = 220, ground = H - 2;
  const towers: { x: number; w: number; h: number; fl: number; cols: number; red: number; crane?: boolean }[] = [];
  let x = 0;
  while (x < W) {
    const w = 70 + Math.floor(r() * 110);
    const center = Math.abs(x + w / 2 - W / 2) / (W / 2); // taller toward the edges, quiet in the middle
    const h = 50 + Math.floor((0.35 + center * 0.65) * (60 + r() * 110));
    const fl = 9 + Math.floor(r() * 4);
    towers.push({ x, w, h, fl, cols: Math.max(4, Math.round(w / (14 + r() * 8))), red: r() < 0.22 ? Math.floor(r() * (h / fl)) : -1, crane: r() < 0.14 && h > 110 });
    x += w + 6 + Math.floor(r() * 26);
  }
  return <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice" className={`art ${className ?? ''}`} aria-hidden>
    <defs>
      <linearGradient id="sky-sheen" x1="0" x2="1"><stop offset="0" stopColor="white" stopOpacity="0" /><stop offset="0.5" stopColor="white" stopOpacity="0.9" /><stop offset="1" stopColor="white" stopOpacity="0" /></linearGradient>
      <clipPath id="sky-glass">{towers.map((t, i) => <rect key={i} x={t.x} y={ground - t.h} width={t.w} height={t.h} />)}</clipPath>
    </defs>
    {towers.map((t, i) => {
      const top = ground - t.h, rows = Math.floor(t.h / t.fl), cw = t.w / t.cols;
      return <g key={i}>
        <rect className="art-fadein" style={{ animationDelay: `${1.1 + i * 0.05}s` }} x={t.x} y={top} width={t.w} height={t.h} fill="var(--art-surface)" />
        {t.red >= 0 && <rect className="art-fadein" style={{ animationDelay: `${1.6 + i * 0.05}s` }} x={t.x} y={ground - (t.red + 1) * t.fl} width={t.w} height={t.fl} fill="var(--art-red)" opacity="0.75" />}
        <g stroke="var(--art-border-strong)" strokeWidth="0.7">
          {Array.from({ length: rows }).map((_, k) => <line key={k} className="art-draw" pathLength={1} style={{ animationDelay: `${0.35 + i * 0.06 + k * 0.025}s` }} x1={t.x} y1={ground - (k + 1) * t.fl} x2={t.x + t.w} y2={ground - (k + 1) * t.fl} />)}
          {Array.from({ length: t.cols - 1 }).map((_, k) => <line key={`v${k}`} className="art-draw" pathLength={1} style={{ animationDelay: `${0.25 + i * 0.06 + k * 0.03}s` }} x1={t.x + (k + 1) * cw} y1={ground} x2={t.x + (k + 1) * cw} y2={top} />)}
        </g>
        <rect className="art-draw" pathLength={1} style={{ animationDelay: `${i * 0.06}s` }} x={t.x} y={top} width={t.w} height={t.h} fill="none" stroke="var(--art-muted)" strokeWidth="1" />
        {t.crane && <g className="art-fadein" style={{ animationDelay: '1.8s' }}><Crane x={t.x + t.w * 0.6} y={top} h={36} flip={i % 2 === 0} /></g>}
      </g>;
    })}
    <g clipPath="url(#sky-glass)"><rect className="art-sweep art-sweep-wide" style={{ animationDelay: '2.4s' }} x="-200" y="0" width="140" height={H} fill="url(#sky-sheen)" /></g>
    <line className="art-draw" pathLength={1} x1="0" y1={ground} x2={W} y2={ground} stroke="var(--art-muted)" strokeWidth="1.2" />
  </svg>;
}
