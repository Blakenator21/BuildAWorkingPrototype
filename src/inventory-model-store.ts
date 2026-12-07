// Shared model store used by Inventory and the Doors tab on MOs. Only changes are saved.
import { useEffect, useState } from 'react';
import type { Rec } from './inv-odoo-data';
import { applyDiff, emptyDiff, makeDiff, type Diff } from './Shared';

function read<T>(k: string, f: T): T { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? f } catch { return f } }
export function useModel(store: string, seed: Rec[]) {
  const key = `inv1d.${store}`, get = () => applyDiff(seed, read<Diff>(key, emptyDiff()));
  const [rows, setState] = useState<Rec[]>(get);
  useEffect(() => { const r = () => setState(get()); window.addEventListener('inv1-change', r); window.addEventListener('portal-remount', r); return () => { window.removeEventListener('inv1-change', r); window.removeEventListener('portal-remount', r) } }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (fn: (r: Rec[]) => Rec[]) => { const next = fn(get()); localStorage.setItem(key, JSON.stringify(makeDiff(seed, next))); setState(next); window.dispatchEvent(new Event('inv1-change')) };
  return [rows, set] as const;
}
/** Change a model from outside a page (a receipt or transfer being validated). Pages using useModel redraw. */
export function editModel(store: string, seed: Rec[], fn: (r: Rec[]) => Rec[]) {
  const key = `inv1d.${store}`, next = fn(applyDiff(seed, read<Diff>(key, emptyDiff())));
  localStorage.setItem(key, JSON.stringify(makeDiff(seed, next))); window.dispatchEvent(new Event('inv1-change'));
  return next;
}
