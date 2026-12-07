// The portal's one data layer. Pages keep reading and writing localStorage as they do today.
// To share data, write an Adapter for the database and pass it to connect() in main.tsx before startData().
// Shared tables are then loaded first, every save is sent on, and other people's changes refresh the page.
// Details, logins and approvals: DATA-MODEL.md.

export type Source = 'Real, copied from Odoo' | 'Mixed real and demo' | 'Demo' | 'Entered here';
export interface Table { key: string; name: string; holds: string; source: Source }

/** Every shared table. A key ending in * is one saved value per job or list. */
export const TABLES: Table[] = [
  { key: 'projects.extra.v1', name: 'Projects added', holds: 'New projects', source: 'Entered here' },
  { key: 'projects.record.*', name: 'Project records', holds: 'Fields, sequences, elevations, budget hours, change orders, history', source: 'Demo' },
  { key: 'projects.*', name: 'Project details', holds: 'Budget dollars, forecasts, reviews, contacts, issues, workflow', source: 'Demo' },
  { key: 'docs.*', name: 'Documents', holds: 'Folder and file names. The files are in this browser (IndexedDB 1cg-portal-files)', source: 'Entered here' },
  { key: 'mo.extra.v1', name: 'Manufacturing orders added', holds: 'New MOs, frames, components, worksheets', source: 'Entered here' },
  { key: 'mo.edits.v1', name: 'MO changes', holds: 'Changed fields per MO', source: 'Entered here' },
  { key: 'mo.state.v1', name: 'MO stages', holds: 'Draft, confirmed, planned, in progress, done', source: 'Demo' },
  { key: 'production.tasks.v2', name: 'Work orders', holds: 'Station, quantities, timers, QC, blocks', source: 'Demo' },
  { key: 'inv1d.*', name: 'Inventory records', holds: 'Changes to sticks, doors, frames, locations and the other Odoo lists', source: 'Mixed real and demo' },
  { key: 'inventory.*', name: 'Receiving and shop', holds: 'Transfers, counts, drops, loads, supplies', source: 'Demo' },
  { key: 'purchase.*', name: 'Purchasing', holds: 'Orders, lines, vendors, alerts, item history', source: 'Demo' },
  { key: 'attendance.changes.v1', name: 'Attendance', holds: 'Punches added, changed or removed', source: 'Demo' },
  { key: 'attendance.log.v1', name: 'Attendance history', holds: 'Who changed a punch', source: 'Entered here' },
  { key: 'employees.changes.v1', name: 'Employees', holds: 'Changed employee fields', source: 'Demo' },
  { key: 'timesheets.sent.v2', name: 'Timesheets sent', holds: 'Weeks marked sent', source: 'Entered here' },
  { key: 'contacts.added.v1', name: 'Contacts', holds: 'Contacts added here', source: 'Entered here' },
  { key: 'teams.*', name: 'Teams', holds: 'Channels, posts, replies, chats, notes', source: 'Demo' },
  { key: 'home.news.v1', name: 'Announcements', holds: 'Home page news', source: 'Entered here' },
  { key: 'portal.events.v1', name: 'Shop activity', holds: 'The live feed', source: 'Demo' },
  { key: 'dataio.history.v1', name: 'Import history', holds: 'What was imported, and the undo', source: 'Entered here' },
];
// One person's own choices. These stay in the browser until there are logins.
const PERSONAL = /^(projects\.(selected|view|form)|inventory\.(selected|count\.loc)|purchase\.(selected|group)|attendance\.(view|favorite))/;
const tableOf = (key: string) => PERSONAL.test(key) ? undefined : TABLES.find(t => t.key.endsWith('*') ? key.startsWith(t.key.slice(0, -1)) : key === t.key);

export interface Saved { value: string | null; version: number }
export interface Adapter {
  /** Every shared value the signed-in person may see. */
  load(): Promise<Record<string, Saved>>;
  /** Save one value. `base` is the version it was changed from. If someone saved first, return ok false with theirs. */
  save(key: string, value: string | null, base: number): Promise<{ ok: boolean } & Saved>;
  /** Other people's saves. */
  listen?(change: (key: string, saved: Saved) => void): void;
}

let adapter: Adapter | null = null;
export const connect = (a: Adapter) => { adapter = a };
export const isShared = () => adapter !== null;

export async function startData() {
  const db = adapter; if (!db) return;
  const versions: Record<string, number> = {}, queue = new Map<string, Promise<void>>();
  const set = Storage.prototype.setItem, remove = Storage.prototype.removeItem;
  const put = (key: string, s: Saved) => { versions[key] = s.version; if (s.value === null) remove.call(localStorage, key); else set.call(localStorage, key, s.value) };
  const say = (title: string, body: string) => window.dispatchEvent(new CustomEvent('portal-notice', { detail: { title, body, target: 'data' } }));
  Object.entries(await db.load()).forEach(([k, s]) => put(k, s));
  // Saves for one key go in order, so a person never conflicts with their own last change.
  const send = (key: string, value: string | null) => {
    const next = (queue.get(key) ?? Promise.resolve()).then(async () => {
      const r = await db.save(key, value, versions[key] ?? 0);
      if (r.ok) { versions[key] = r.version; return }
      put(key, r); window.dispatchEvent(new Event('portal-remount'));
      say('Someone else saved first', `${tableOf(key)?.name ?? key}: their version is shown. Make your change again.`);
    }).catch(() => { say('Not saved to the shared database', `${tableOf(key)?.name ?? key} is only in this browser. Check the connection and save again.`) });
    queue.set(key, next);
  };
  Storage.prototype.setItem = function (key: string, value: string) { const old = this === localStorage ? this.getItem(key) : null; set.call(this, key, value); if (this === localStorage && old !== value && tableOf(key)) send(key, value) };
  Storage.prototype.removeItem = function (key: string) { remove.call(this, key); if (this === localStorage && tableOf(key)) send(key, null) };
  db.listen?.((key, s) => { if (s.version > (versions[key] ?? 0)) { put(key, s); window.dispatchEvent(new Event('portal-remount')) } });
}
