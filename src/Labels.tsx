// Sticker labels on Uline / Avery 5160 sheets (2-5/8" x 1", 3 across, 10 down, 30 a sheet), the same stickers the
// shop already prints from Excel: a job prefix in front of each code, and a blue or yellow highlighter stripe so
// two batches can be told apart on the floor.
import { useState } from 'react';
import { createPortal } from 'react-dom';
import './Labels.css';

type Stripe = 'blue' | 'yellow' | 'none';
const FILL: Record<Stripe, string> = { blue: '#9BC2E6', yellow: '#FFFF00', none: 'transparent' };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** Opens the print window. Sizes are in inches so the browser prints them true to size (print at 100%, no margins). */
export function printLabels(title: string, codes: string[], stripe: Stripe, copies = 1, skip = 0) {
  const all = [...Array(skip).fill(''), ...codes.flatMap(c => Array(copies).fill(c))];
  const sheets: string[][] = []; for (let i = 0; i < all.length; i += 30) sheets.push(all.slice(i, i + 30));
  const cell = (c: string) => `<div class="l">${c ? `<span>${esc(c)}</span>` : ''}</div>`;
  const html = `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title><style>
@page{size:letter;margin:0}*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif}
.s{width:8.5in;height:11in;padding:.5in 0 0 .1875in;display:grid;grid-template-columns:repeat(3,2.625in);grid-auto-rows:1in;column-gap:.125in;page-break-after:always}
.l{display:flex;align-items:center;justify-content:center;padding:0 .08in;text-align:center;font-weight:700;font-size:14pt;overflow:hidden}
.l span{padding:.04in .06in;background:${FILL[stripe]};-webkit-print-color-adjust:exact;print-color-adjust:exact;line-height:1.15;word-break:break-word}
@media screen{body{background:#eee}.s{background:#fff;margin:12px auto;box-shadow:0 1px 4px #0003}.l{outline:1px dashed #ccc}}
</style>${sheets.map(s => `<div class="s">${s.map(cell).join('')}</div>`).join('')}<script>window.onload=()=>setTimeout(()=>window.print(),300)</script>`;
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  window.open(url, '_blank', 'noopener,noreferrer');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Pick the prefix, color, copies and which labels, then print. */
export function LabelsDialog({ title, prefix: startPrefix, codes, onClose }: { title: string; prefix: string; codes: string[]; onClose: () => void }) {
  const [prefix, setPrefix] = useState(startPrefix), [text, setText] = useState(codes.join('\n')), [stripe, setStripe] = useState<Stripe>(() => (localStorage.getItem('labels.stripe.v1') as Stripe) || 'blue'), [copies, setCopies] = useState(1), [skip, setSkip] = useState(0);
  const list = text.split(/\r?\n/).map(x => x.trim()).filter(Boolean).map(x => prefix && !x.startsWith(prefix) ? `${prefix}${x}` : x), total = skip + list.length * copies, sheets = Math.ceil(total / 30);
  const go = () => { localStorage.setItem('labels.stripe.v1', stripe); printLabels(title, list, stripe, copies, skip); onClose() };
  return createPortal(<div className="lb-back" role="dialog" aria-modal="true" aria-label={title} onMouseDown={onClose}><div className="lb" onMouseDown={e => e.stopPropagation()}>
    <header><h2>{title}</h2><p>Uline or Avery 5160 sheets, 30 labels a sheet. Print at 100% with no margins.</p></header>
    <div className="lb-grid">
      <label>Put in front of each<input value={prefix} onChange={e => setPrefix(e.target.value)} placeholder="1583-MCM01-" /></label>
      <label>Copies of each<input type="number" min={1} max={20} value={copies} onChange={e => setCopies(Math.max(1, Number(e.target.value) || 1))} /></label>
      <label>Skip used labels<input type="number" min={0} max={29} value={skip} onChange={e => setSkip(Math.min(29, Math.max(0, Number(e.target.value) || 0)))} title="Start partway down a sheet that was already used" /></label>
      <fieldset><legend>Stripe</legend>{(['blue', 'yellow', 'none'] as Stripe[]).map(s => <label key={s} className={stripe === s ? 'on' : ''}><input type="radio" name="lb-stripe" checked={stripe === s} onChange={() => setStripe(s)} /><i style={{ background: FILL[s] }} />{s === 'none' ? 'Plain' : s[0].toUpperCase() + s.slice(1)}</label>)}</fieldset>
    </div>
    <label className="lb-list">One label per line<textarea value={text} onChange={e => setText(e.target.value)} rows={8} /></label>
    <div className="lb-preview" aria-label="Preview">{list.slice(0, 6).map((c, i) => <span key={i}><b style={{ background: FILL[stripe] }}>{c}</b></span>)}{list.length > 6 && <small>+{list.length - 6} more</small>}</div>
    <footer><span>{list.length * copies} labels on {sheets} {sheets === 1 ? 'sheet' : 'sheets'}</span><button onClick={onClose}>Cancel</button><button className="primary" disabled={!list.length} onClick={go}>Print labels</button></footer>
  </div></div>, document.body);
}
