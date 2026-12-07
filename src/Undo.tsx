// One Undo for the whole portal (Cam 12/1: "edit, click, move things" safely).
// Every change a person makes is saved to the browser store; this remembers the value before each
// change, so Ctrl+Z (or the Undo button) puts it back on any page. The live shop demo and layout
// preferences (columns, home layout, which tab is open) are not undoable changes.
import { useEffect, useState } from 'react';
import './Undo.css';

// One click can save several things at once (a receipt, the stock and the order). Saves in the same moment share a step.
type Entry = { key: string; prev: string | null; at: number; step: number };
const SKIP = ['1cg-page', 'home.recent', 'projects.selected', 'inventory.selected', 'projects.view', 'projects.form.tab', 'home.layout', 'home.today.done', 'tables.', 'portal.events', 'demo.live', 'portal.notifications', 'portal.session', 'portal.density', 'portal.pins', 'portal.role', 'portal.rules', 'shopfloor.wc', 'attendance.view', 'attendance.favorite', 'mo.view', 'dataio.', 'portal.backup', 'purchase.selected', 'purchase.posted', 'purchase.itemlog'];
const stack: Entry[] = [];
let bypass = false, step = 0, stepOpen = false;
declare global { interface Window { __liveWrite?: boolean; __undoPatched?: boolean } }

function patch(onChange: () => void) {
  if (window.__undoPatched) return;
  window.__undoPatched = true;
  const set = Storage.prototype.setItem, remove = Storage.prototype.removeItem;
  const record = (store: Storage, key: string) => {
    if (bypass || window.__liveWrite || store !== localStorage || SKIP.some(s => key.startsWith(s))) return;
    const now = Date.now(), last = stack[stack.length - 1];
    const typing = ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName ?? '');
    if (last && last.key === key && now - last.at < (typing ? 1500 : 0)) { last.at = now; return } // typing in one field = one change
    if (!stepOpen) { step++; stepOpen = true; window.setTimeout(() => { stepOpen = false }, 120) }
    stack.push({ key, prev: localStorage.getItem(key), at: now, step });
    if (stack.length > 50) stack.shift();
    onChange();
  };
  Storage.prototype.setItem = function (this: Storage, key: string, value: string) { if (this.getItem(key) !== value) record(this, key); return set.call(this, key, value) };
  Storage.prototype.removeItem = function (this: Storage, key: string) { if (this.getItem(key) !== null) record(this, key); return remove.call(this, key) };
}

function undoLast(): boolean {
  const e = stack.pop();
  if (!e) return false;
  bypass = true;
  const put = (x: Entry) => { if (x.prev === null) localStorage.removeItem(x.key); else localStorage.setItem(x.key, x.prev) };
  try { put(e); while (stack.length && stack[stack.length - 1].step === e.step) put(stack.pop()!) } finally { bypass = false }
  // Tell every store, then redraw the page from the restored data.
  ['production-change', 'projects-edits-change', 'portal-events-change', 'demo-live-change', 'portal-remount'].forEach(n => window.dispatchEvent(new Event(n)));
  return true;
}

export function GlobalUndo() {
  const [shown, setShown] = useState(0), [count, setCount] = useState(0), [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    let t: number | undefined;
    // Wait a tick: a save can happen while another page is still drawing, and React warns if this updates then.
    patch(() => { window.setTimeout(() => { setCount(stack.length); setShown(Date.now()); clearTimeout(t); t = window.setTimeout(() => setShown(0), 6000) }, 0) });
    const key = (ev: KeyboardEvent) => {
      const el = ev.target as HTMLElement | null;
      if (!(ev.ctrlKey || ev.metaKey) || ev.key.toLowerCase() !== 'z' || ev.shiftKey) return;
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return; // let fields undo their own typing
      if (undoLast()) { ev.preventDefault(); setCount(stack.length); setShown(0); setDone('Change undone'); window.setTimeout(() => setDone(null), 2200) }
    };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); clearTimeout(t) };
  }, []);
  if (done) return <div className="undo-pill done" role="status">↺ {done}</div>;
  if (!shown || count === 0) return null;
  return <div className="undo-pill" role="status"><span>Saved</span><button onClick={() => { if (undoLast()) { setCount(stack.length); setShown(0); setDone('Change undone'); window.setTimeout(() => setDone(null), 2200) } }}>Undo</button><kbd>Ctrl Z</kbd></div>;
}
