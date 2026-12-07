// Quality-of-life helpers for every list in the portal (12/1, from research on Linear, Airtable,
// Stripe-style admin tools): fewer clicks, everything reachable from the keyboard, actions where you look.
//  - Click any column header to sort (again to reverse, a third time to clear). Remembered per table.
//  - Right-click any row: that row's own buttons, Open, and Copy.
//  - J/K or ↓/↑ move through rows, Enter opens, "/" jumps to the page's search, "?" shows every shortcut.
// Mounted once in App.tsx. React keeps owning the rows; sorting only reorders them inside their own tbody.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import './QoL.css';

const SORT_KEY = 'tables.sort.v1';
type Sort = { col: number; dir: 1 | -1 };
const readSorts = (): Record<string, Sort> => { try { return JSON.parse(localStorage.getItem(SORT_KEY) || '{}') } catch { return {} } };
const TABLES = '.table-panel table, .pr-table table';
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
const text = (el: Element | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const num = (s: string) => { const m = s.replace(/[$,]/g, '').match(/^-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN };
const cmp = (a: string, b: string) => { const x = num(a), y = num(b); if (!isNaN(x) && !isNaN(y) && x !== y) return x - y; return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }) };
/** Only plain tables can be sorted: one tbody, no expanding detail rows. */
const sortable = (t: HTMLTableElement) => t.tBodies.length === 1 && ![...t.tBodies[0].rows].some(r => [...r.cells].some(c => c.colSpan > 1));
const origIndex = new WeakMap<HTMLTableRowElement, number>();
let seq = 0;

function applySort(t: HTMLTableElement, s: Sort | undefined) {
  const body = t.tBodies[0]; if (!body) return;
  const rows = [...body.rows];
  rows.forEach(r => { if (!origIndex.has(r)) origIndex.set(r, seq++) });
  const want = [...rows].sort(s ? (a, b) => s.dir * cmp(text(a.cells[s.col]), text(b.cells[s.col])) || origIndex.get(a)! - origIndex.get(b)! : (a, b) => origIndex.get(a)! - origIndex.get(b)!);
  if (want.every((r, i) => r === rows[i])) return; // already in order: no DOM work, no loop
  want.forEach(r => body.appendChild(r));
}
function markHeaders(t: HTMLTableElement, s: Sort | undefined) {
  [...(t.tHead?.rows[0]?.cells ?? [])].forEach((th, i) => {
    if (th.querySelector('button, input, select') || !text(th)) return; // the page sorts this one itself, or it's a blank column
    th.classList.add('qs-sortable');
    th.setAttribute('aria-sort', s?.col === i ? (s.dir === 1 ? 'ascending' : 'descending') : 'none');
    th.title = 'Click to sort';
  });
}

type Menu = { x: number; y: number; row: HTMLTableRowElement };
const SHORTCUTS: [string, string][] = [
  ['Ctrl K', 'Search everything: jobs, MOs, people, pages'], ['G then P / E / M / I', 'Go to Projects, Employees, Production, Inventory'], ['G then H / W / C / T', 'Go to Home, My work, Contacts, Teams'],
  ['/', 'Jump to this page’s search box'], ['J / K  or  ↓ / ↑', 'Move through the rows of a list'], ['Enter', 'Open the highlighted row'],
  ['Right-click a row', 'That row’s actions, Open and Copy'], ['Click a column name', 'Sort the list (again to reverse)'], ['Hover a job, MO or name', 'Quick preview card'],
  ['Alt + click a job', 'Open the project'], ['Ctrl Z', 'Undo your last change, on any page'], ['Esc', 'Close any menu or window'], ['?', 'Show this list'],
];

/** "G then P / E" → keycaps with plain joining words; mouse actions stay plain text. */
function keysOf(k: string) {
  if (/click|hover/i.test(k) && !k.startsWith('Alt')) return <span className="qs-mouse">{k}</span>;
  if (k === '/') return <kbd>/</kbd>;
  return k.replace(/\s{2,}/g, ' ').split(' ').map((p, i) => ['then', 'or', '/', '+', 'click', 'a', 'job'].includes(p) ? <em key={i}>{p}</em> : <kbd key={i}>{p}</kbd>);
}

export function QoL() {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [help, setHelp] = useState(false);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    let sorts = readSorts(), queued = false;
    const tableId = (t: HTMLTableElement) => t.dataset.te; // set by TableEnhancer (page + columns)
    const run = () => document.querySelectorAll<HTMLTableElement>(TABLES).forEach(t => {
      const id = tableId(t); if (!id || !sortable(t)) return;
      markHeaders(t, sorts[id]);
      if (sorts[id]) applySort(t, sorts[id]);
    });
    const obs = new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; run() }) } });
    obs.observe(document.body, { childList: true, subtree: true });
    run();

    const headerClick = (e: MouseEvent) => {
      const th = (e.target as HTMLElement).closest?.('th.qs-sortable') as HTMLTableCellElement | null;
      const t = th?.closest('table') as HTMLTableElement | null; const id = t && tableId(t);
      if (!th || !t || !id) return;
      const col = th.cellIndex, cur = sorts[id];
      const next: Sort | undefined = !cur || cur.col !== col ? { col, dir: 1 } : cur.dir === 1 ? { col, dir: -1 } : undefined;
      sorts = { ...sorts }; if (next) sorts[id] = next; else delete sorts[id];
      localStorage.setItem(SORT_KEY, JSON.stringify(sorts));
      markHeaders(t, next); applySort(t, next);
    };
    const context = (e: MouseEvent) => {
      const row = (e.target as HTMLElement).closest?.('tbody tr') as HTMLTableRowElement | null;
      if (!row || !row.closest(TABLES) || typing(e.target) || e.shiftKey) return; // Shift+right-click = the browser's own menu
      e.preventDefault();
      setMenu({ x: Math.min(e.clientX, window.innerWidth - 240), y: Math.min(e.clientY, window.innerHeight - 260), row });
    };

    // Keyboard: a highlighted row in the main list.
    let cursor: HTMLTableRowElement | null = null, lastG = 0;
    const rowsOfPage = () => { const t = [...document.querySelectorAll<HTMLTableElement>('.main ' + TABLES.split(', ').join(', .main '))].find(x => x.offsetParent && x.tBodies[0]?.rows.length); return t ? [...t.tBodies[0].rows].filter(r => r.offsetParent) : [] };
    const setCursor = (r: HTMLTableRowElement | null) => { cursor?.classList.remove('qs-cursor'); cursor = r; if (r) { r.classList.add('qs-cursor'); r.scrollIntoView({ block: 'nearest' }) } };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setMenu(null); setHelp(false); return }
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.toLowerCase() === 'g') { lastG = Date.now(); return }
      if (Date.now() - lastG < 1200) return; // the key after G belongs to G-navigation
      if (e.key === '?' || (e.key === '/' && e.shiftKey)) { e.preventDefault(); setHelp(h => !h); return }
      if (e.key === '/') {
        const box = document.querySelector<HTMLInputElement>('.main input[type="search"], .main input[placeholder*="earch" i], .main input[placeholder*="Find" i], .main .search-field input');
        if (box) { e.preventDefault(); box.focus(); box.select() }
        return;
      }
      const down = e.key === 'j' || e.key === 'ArrowDown', up = e.key === 'k' || e.key === 'ArrowUp';
      if (down || up) {
        const rows = rowsOfPage(); if (!rows.length) return;
        if (e.key.startsWith('Arrow') && !cursor) return; // arrows still scroll the page until you start with J/K
        e.preventDefault();
        const i = cursor ? rows.indexOf(cursor) : -1;
        setCursor(rows[Math.max(0, Math.min(rows.length - 1, i < 0 ? 0 : i + (down ? 1 : -1)))]);
        return;
      }
      if (e.key === 'Enter' && cursor?.isConnected) { e.preventDefault(); const open = [...cursor.querySelectorAll('button')].find(b => /^open|^view/i.test(text(b))); (open ?? cursor).click() }
    };
    const clearCursor = (e: MouseEvent) => { if (cursor && !cursor.contains(e.target as Node)) setCursor(null) };
    document.addEventListener('click', headerClick); document.addEventListener('contextmenu', context); window.addEventListener('keydown', key); document.addEventListener('mousedown', clearCursor);
    const close = () => setMenu(null); window.addEventListener('scroll', close, true);
    return () => { obs.disconnect(); document.removeEventListener('click', headerClick); document.removeEventListener('contextmenu', context); window.removeEventListener('keydown', key); document.removeEventListener('mousedown', clearCursor); window.removeEventListener('scroll', close, true) };
  }, []);

  const copy = (s: string) => { navigator.clipboard?.writeText(s).catch(() => {}); setCopied(s.length > 40 ? 'Row copied' : `Copied ${s}`); setMenu(null); window.setTimeout(() => setCopied(''), 1600) };

  let menuEl = null;
  if (menu) {
    const r = menu.row, cells = [...r.cells];
    const first = text(cells.find(c => text(c) && !c.querySelector('input[type=checkbox]')));
    const actions = [...r.querySelectorAll<HTMLButtonElement>('button')].filter(b => text(b) && !b.disabled).filter((b, i, all) => all.findIndex(x => text(x) === text(b)) === i).slice(0, 6);
    const headers = [...(r.closest('table')?.tHead?.rows[0]?.cells ?? [])].map(text);
    const rowText = cells.map((c, i) => headers[i] && text(c) ? `${headers[i]}: ${text(c)}` : '').filter(Boolean).join('\n');
    menuEl = <div className="qs-overlay" onMouseDown={() => setMenu(null)} onContextMenu={e => { e.preventDefault(); setMenu(null) }}>
      <div className="qs-menu" role="menu" style={{ left: menu.x, top: menu.y }} onMouseDown={e => e.stopPropagation()}>
        <small>{first || 'Row'}</small>
        <button role="menuitem" onClick={() => { setMenu(null); r.click() }}>Open<kbd>Enter</kbd></button>
        {actions.filter(b => !/^open$/i.test(text(b))).map((b, i) => <button role="menuitem" key={i} onClick={() => { setMenu(null); b.click() }}>{text(b)}</button>)}
        <hr />
        {first && <button role="menuitem" onClick={() => copy(first)}>Copy “{first.length > 22 ? first.slice(0, 22) + '…' : first}”</button>}
        <button role="menuitem" onClick={() => copy(rowText)}>Copy whole row</button>
      </div>
    </div>;
  }
  return <>
    {menuEl && createPortal(menuEl, document.body)}
    {copied && createPortal(<div className="qs-copied" role="status">{copied}</div>, document.body)}
    {help && createPortal(<div className="qs-overlay dim" onMouseDown={() => setHelp(false)}><div className="qs-help" role="dialog" aria-label="Keyboard shortcuts" onMouseDown={e => e.stopPropagation()}>
      <header><strong>Shortcuts</strong><button onClick={() => setHelp(false)} aria-label="Close">×</button></header>
      <dl>{SHORTCUTS.map(([k, d]) => <div key={k}><dt>{keysOf(k)}</dt><dd>{d}</dd></div>)}</dl>
      <footer>Press <kbd>?</kbd> anytime to see this again.</footer>
    </div></div>, document.body)}
  </>;
}
