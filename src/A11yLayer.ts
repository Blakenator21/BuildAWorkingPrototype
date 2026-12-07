// Audit fixes (12/4/2026): one place that gives every pop-up and form the same keyboard and screen-reader
// behavior, instead of changing 20+ components one by one. To undo, remove startA11yLayer() from main.tsx.
//   - Pop-ups (.overlay boxes, the Columns menu, the MO overlay) are announced as dialogs with their heading
//     as the name, the cursor goes to the first field, Tab stays inside, Escape closes, and focus goes back.
//   - Escape also closes the side panel you are working in.
//   - Fields without a label get one from their placeholder, column heading or the text beside them.
//   - Icon-only buttons with a tooltip get that tooltip as their name.
//   - Pages with no main heading get a hidden one, so screen readers can jump to it.

const BOX = '.overlay > div, .te-overlay > div, .mo-overlay > div';
const FOCUSABLE = 'input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
const shown = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 };
const text = (e: Element | null | undefined) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
const back = new WeakMap<Element, Element | null>();

function dialogs() {
  document.querySelectorAll<HTMLElement>(BOX).forEach(box => {
    if (box.dataset.a11y) return; box.dataset.a11y = '1';
    const inner = box.querySelector<HTMLElement>('[role=dialog]') ?? box;
    if (!inner.getAttribute('role')) inner.setAttribute('role', box.closest('.te-overlay') ? 'menu' : 'dialog');
    if (inner.getAttribute('role') === 'dialog' && !inner.getAttribute('aria-modal')) inner.setAttribute('aria-modal', 'true');
    if (!inner.getAttribute('aria-label') && !inner.getAttribute('aria-labelledby')) { const h = inner.querySelector('h1,h2,h3,header strong,strong'); const name = text(h); if (name) inner.setAttribute('aria-label', name.slice(0, 80)) }
    back.set(box, document.activeElement);
    if (!box.contains(document.activeElement)) {
      const all = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(shown);
      const first = all.find(e => /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName)) ?? all.find(e => !/close/i.test(e.getAttribute('aria-label') ?? '') && !/^(×|✕|←)$/.test(text(e))) ?? all[0];
      (first ?? (box.tabIndex = -1, box)).focus({ preventScroll: true });
    }
    box.addEventListener('keydown', e => {
      // Enter in a field saves, like a normal form (real <form> boxes already do this themselves)
      const t = e.target as HTMLElement;
      if (e.key === 'Enter' && !e.shiftKey && t.tagName === 'INPUT' && !t.closest('form')) {
        const save = [...box.querySelectorAll<HTMLButtonElement>('.modal-actions .button:not(.secondary)')].pop();
        if (save && !save.disabled) { e.preventDefault(); save.click() }
        return;
      }
      if (e.key !== 'Tab') return;
      const all = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(shown); if (!all.length) return;
      const i = all.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); all[all.length - 1].focus() } else if (!e.shiftKey && i === all.length - 1) { e.preventDefault(); all[0].focus() }
    });
  });
}

/** When a pop-up goes away, put the cursor back where it was. */
function restore(removed: Node[]) {
  removed.forEach(n => { if (!(n instanceof Element)) return; [n, ...n.querySelectorAll(BOX)].forEach(box => { const prev = back.get(box); if (prev && prev instanceof HTMLElement && prev.isConnected && !document.querySelector(BOX)) prev.focus({ preventScroll: true }) }) });
}

function labels() {
  document.querySelectorAll<HTMLInputElement>('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea').forEach(el => {
    if (el.dataset.a11yLabel || el.labels?.length || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.closest('label')) return;
    let name = el.getAttribute('placeholder')?.replace(/[.…]+$/, '') || el.getAttribute('title') || '';
    const cell = el.closest('td,th');
    if (cell) {
      const row = cell.parentElement as HTMLTableRowElement, table = cell.closest('table'), col = [...row.children].indexOf(cell);
      const head = text(table?.querySelector(`thead tr:last-child > :nth-child(${col + 1})`)), first = text(row.firstElementChild === cell ? null : row.firstElementChild);
      name = [head || name, first].filter(Boolean).join(', ');
    }
    if (!name) { const prev = el.previousElementSibling ?? el.parentElement?.previousElementSibling; name = text(prev).slice(0, 60) }
    if (name) { el.setAttribute('aria-label', name.slice(0, 100)); el.dataset.a11yLabel = '1' }
  });
  document.querySelectorAll<HTMLButtonElement>('button[title]:not([aria-label])').forEach(b => { if (!text(b)) b.setAttribute('aria-label', b.title) });
  // The X in a pop-up's header is an icon with no name
  document.querySelectorAll<HTMLButtonElement>(':is(.overlay, .mo-overlay, aside) :is(header, .modal-head) button:not([aria-label]):not([title])').forEach(b => { if (!text(b) && b.querySelector('svg')) b.setAttribute('aria-label', 'Close') });
}

function heading() {
  let h = document.getElementById('a11y-h1');
  const real = [...document.querySelectorAll('h1')].some(x => x !== h && shown(x));
  if (real) { h?.remove(); return }
  const page = text(document.querySelector('.pr-crumbs strong, .page h2, main h2, .subnav .active, .subnav [aria-current]')) || document.title;
  if (!h) { h = document.createElement('h1'); h.id = 'a11y-h1'; h.className = 'a11y-only'; document.body.prepend(h) }
  if (h.textContent !== page) h.textContent = page;
}

function escape(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  const overlays = [...document.querySelectorAll<HTMLElement>('.overlay, .te-overlay, .mo-overlay')].filter(shown);
  const top = overlays[overlays.length - 1];
  if (top) {
    // Use the box's own close button when it has one (some boxes don't close from the backdrop), else the backdrop.
    const x = [...top.querySelectorAll<HTMLButtonElement>('button')].find(b => /close/i.test(b.getAttribute('aria-label') ?? '') || /^(×|✕)$/.test(text(b)));
    if (x) x.click(); else top.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    return;
  }
  const panel = (document.activeElement as HTMLElement | null)?.closest('aside, .task-panel');
  const close = panel?.querySelector<HTMLButtonElement>('button[aria-label="Close"]');
  if (close) close.click();
}

let queued = false;
export function startA11yLayer() {
  const run = () => { queued = false; try { dialogs(); labels(); heading() } catch { /* never break the page */ } };
  new MutationObserver(list => { restore(list.flatMap(m => [...m.removedNodes])); if (!queued) { queued = true; requestAnimationFrame(run) } }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('keydown', escape);
  run();
}
