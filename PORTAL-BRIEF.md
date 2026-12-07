# 1CG Portal: refinement brief (from Cameron, 12/1/2026)

Read this before changing anything in the portal. It applies to every page.

## 1. Ultra accessible, customizable and alive
- **Everything you see can be clicked.** Every number, name, job, MO, person, status and card opens the record behind it or does something useful. No dead text that looks clickable, no clickable thing that does nothing.
- **People can arrange their own screen.** Cards and sections can be dragged to reorder, hidden, and brought back. Columns can be shown or hidden. Choices are saved per person (localStorage for now) and there is always a "Reset layout".
- **Edit in place.** Wherever a value can change, click it and change it right there (Odoo click-to-edit), with Undo. No separate "edit mode" pages.
- **It feels alive.** Live counts, gentle motion when things change (a row that just updated flashes, numbers count up, progress bars fill), hover states on everything clickable, the building art and skyline animating. Motion is quick (under 300 ms), purposeful, and turns off for "reduce motion".
- **Still 1CG's look.** Red, white and black, light and plain. "Cool" means crisp and responsive, not colorful. Colorful gradients and decorations are "AI slop" to this team.

## 2. No dead limbs
Odoo's problem: lots of tabs and features nobody uses or understands. Here:
- **Every page, tab and button needs a clear job a real person does weekly.** If nobody can say who uses it and when, merge it into something else or remove it.
- **Fewer, better places.** Consolidate pages that show the same thing from two angles into one page with a filter or a tab inside it.
- **Say what it is.** Every page has one plain sentence under the title saying what it's for and who uses it.
- **Removing is fine, losing is not.** Merge features into the page that keeps them, don't silently delete working behavior. Ask before removing a whole page.

## How to work
- Faithful to the original 1CG Portal (`~\1cg-portal`) for data and behavior.
- Test locally, then upload to Figma (no AI credits). See memory `figma-make-portal-workflow`.
- Every button does something real. No toast-only buttons.
