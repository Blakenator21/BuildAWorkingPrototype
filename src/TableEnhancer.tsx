// Every list in the portal, made customizable and alive without touching each page (Cam 12/1):
//  - a "Columns" button on every table panel: show/hide columns, saved per person, with "Show all".
//  - a quick flash on any cell whose value changes, so live updates are easy to see.
// Mounted once in App.tsx. It only adds a button, a data attribute and CSS; React keeps owning the tables.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { exportPlain } from './DataIO';
import './TableEnhancer.css';

const KEY = 'tables.hidden.v1';
const read = (): Record<string, number[]> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } };
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
const headersOf = (t: HTMLTableElement) => [...(t.tHead?.rows[0]?.cells ?? [])].map(c => (c.textContent || '').trim());
/** A stable id per table: the page title plus its column names. */
const idOf = (t: HTMLTableElement) => { const page = document.querySelector('.page-head h1, .pr-crumbs strong')?.textContent ?? location.pathname; return 't' + hash(page + '|' + headersOf(t).join('|')) };

function applyStyles(hidden: Record<string, number[]>) {
  let el = document.getElementById('te-styles');
  if (!el) { el = document.createElement('style'); el.id = 'te-styles'; document.head.appendChild(el) }
  el.textContent = Object.entries(hidden).flatMap(([id, cols]) => cols.map(n => `table[data-te="${id}"] tr > :nth-child(${n + 1}){display:none}`)).join('\n');
}

/** What a person sees in the table: text, or the value inside a box or drop-down. Hidden columns and button columns are left out. */
function onScreen(t: HTMLTableElement): Record<string, string>[] {
  const heads = headersOf(t), text = (c: Element) => { const f = c.querySelector('input:not([type=checkbox]):not([type=file]), select, textarea') as HTMLInputElement | HTMLSelectElement | null; return (f ? (f instanceof HTMLSelectElement ? f.selectedOptions[0]?.text ?? '' : f.value) : (c as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim() };
  return [...t.tBodies].flatMap(b => [...b.rows]).filter(r => r.cells.length === heads.length).map(r => Object.fromEntries(heads.flatMap((h, i) => h && getComputedStyle(r.cells[i]).display !== 'none' ? [[h, text(r.cells[i])]] : [])));
}

export function TableEnhancer() {
  const [hidden, setHiddenState] = useState<Record<string, number[]>>(read);
  const [menu, setMenu] = useState<{ id: string; headers: string[]; x: number; y: number } | null>(null);
  const setHidden = (h: Record<string, number[]>) => { setHiddenState(h); localStorage.setItem(KEY, JSON.stringify(h)); applyStyles(h) };

  useEffect(() => {
    applyStyles(read());
    const born = new WeakMap<Element, number>();
    const enhance = () => {
      document.querySelectorAll<HTMLTableElement>('.table-panel table, .pr-table table').forEach(t => {
        const heads = headersOf(t);
        if (heads.filter(Boolean).length < 4) return; // small tables don't need it
        const id = idOf(t);
        if (t.dataset.te !== id) t.dataset.te = id;
        if (!born.has(t)) born.set(t, Date.now());
        const panel = t.closest('.table-panel, .pr-table') as HTMLElement | null;
        if (!panel || panel.querySelector(':scope > .te-btn')) return;
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'te-btn'; b.title = 'Show or hide columns'; b.textContent = 'Columns';
        b.onclick = e => { e.stopPropagation(); const r = b.getBoundingClientRect(), table = panel.querySelector('table') as HTMLTableElement; setMenu(m => (m ? null : { id: table.dataset.te!, headers: headersOf(table), x: Math.min(r.right - 220, window.innerWidth - 230), y: r.bottom + 4 })) };
        if (getComputedStyle(panel).position === 'static') panel.style.position = 'relative';
        panel.appendChild(b);
        // Pages with their own Export button (it knows about filters and selected rows) don't get a second one.
        const page = panel.closest('.page') ?? document.body;
        if ([...page.querySelectorAll('.page-actions button, .mo-filters button, .att-actions button')].some(x => x.textContent?.trim().startsWith('Export'))) return;
        const x = document.createElement('button');
        x.type = 'button'; x.className = 'te-btn te-export'; x.title = 'Export the rows on screen'; x.textContent = 'Export';
        x.onclick = e => { e.stopPropagation(); const table = panel.querySelector('table') as HTMLTableElement; exportPlain(panel.querySelector('.table-title h2')?.textContent || document.querySelector('.page-head h1')?.textContent || 'List', onScreen(table)) };
        panel.appendChild(x);
      });
    };
    // Flash cells whose text changes after the table has settled (live updates, edits).
    const flash = (muts: MutationRecord[]) => {
      const cells = new Set<HTMLElement>();
      muts.forEach(m => { const node = m.target.nodeType === 3 ? m.target.parentElement : (m.target as HTMLElement); const td = node?.closest?.('td') as HTMLElement | null; const table = td?.closest('table'); if (td && table && Date.now() - (born.get(table) ?? Date.now()) > 1500) cells.add(td) });
      if (cells.size > 12) return; // a whole re-render (filter, page switch) isn't an update
      cells.forEach(td => { td.classList.remove('te-flash'); void td.offsetWidth; td.classList.add('te-flash'); window.setTimeout(() => td.classList.remove('te-flash'), 1000) });
    };
    let queued = false;
    const obs = new MutationObserver(muts => { flash(muts); if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; enhance() }) } });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    enhance();
    const close = () => setMenu(null);
    window.addEventListener('scroll', close, true);
    return () => { obs.disconnect(); window.removeEventListener('scroll', close, true) };
  }, []);

  if (!menu) return null;
  const off = hidden[menu.id] ?? [];
  const toggle = (i: number) => setHidden({ ...hidden, [menu.id]: off.includes(i) ? off.filter(x => x !== i) : [...off, i] });
  return createPortal(<div className="te-overlay" onMouseDown={() => setMenu(null)}><div className="te-menu" style={{ left: menu.x, top: menu.y }} onMouseDown={e => e.stopPropagation()}>
    <strong>Columns</strong><small>Pick what you want to see. Saved for you.</small>
    {menu.headers.map((h, i) => h ? <label key={i}><input type="checkbox" checked={!off.includes(i)} disabled={!off.includes(i) && menu.headers.length - off.length <= 2} onChange={() => toggle(i)} />{h}</label> : null)}
    <div className="te-foot"><button onClick={() => setHidden({ ...hidden, [menu.id]: [] })}>Show all</button><button onClick={() => setMenu(null)}>Done</button></div>
  </div></div>, document.body);
}
