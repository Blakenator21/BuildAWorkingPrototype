// Data Center: every list with its import, export and template, the import history, kept files, and backups.
import { useEffect, useState } from 'react';
import { Button, PageHead } from './App';
import { allLists, exportList, importHistory, openImport, template, undoImport, type ImportEntry } from './DataIO';
import { allFiles, keepFile, openFile, pickFile, putRawFile, sure, type KeptFile } from './Shared';
import { saveBlob } from './Sheets';
import { isShared, TABLES } from './db';

const tell = (m: string) => window.dispatchEvent(new CustomEvent('portal-notify', { detail: m }));
const goTo = (t: string) => window.dispatchEvent(new CustomEvent('portal-navigate', { detail: t }));
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const size = (n: number) => n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`;
/** Keys the portal saves under: "inventory.…", "projects.…", "1cg-page". Anything else in the browser is left alone. */
const ours = (k: string) => k === '1cg-page' || /^[a-z][a-z0-9-]*\./.test(k);
const snapshot = () => Object.fromEntries(Object.keys(localStorage).filter(ours).map(k => [k, localStorage.getItem(k)!]));

type Backup = { app: '1cg-portal'; at: string; storage: Record<string, string>; files: { key: string; name: string; type: string; data: string }[] };
const toData = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(f) });
async function backup(label = 'backup') {
  const files = await Promise.all((await allFiles()).map(async f => ({ key: f.key, name: f.file.name, type: f.file.type, data: await toData(f.file) })));
  const b: Backup = { app: '1cg-portal', at: new Date().toISOString(), storage: snapshot(), files };
  saveBlob(`1CG Portal ${label} ${new Date().toLocaleString('sv').slice(0, 16).replace(':', '')}.json`, new Blob([JSON.stringify(b)], { type: 'application/json' }));
  localStorage.setItem('portal.backup.last', JSON.stringify(b.at)); return b;
}
function putBack(storage: Record<string, string>) {
  Object.keys(localStorage).filter(k => ours(k) && !(k in storage)).forEach(k => localStorage.removeItem(k));
  Object.entries(storage).forEach(([k, v]) => localStorage.setItem(k, v));
}
async function restore(): Promise<string | undefined> {
  const file = await pickFile('.json'); if (!file) return;
  let b: Backup; try { b = JSON.parse(await file.text()) } catch { return 'That file could not be read.' }
  if (b?.app !== '1cg-portal' || !b.storage || typeof b.storage !== 'object' || !Object.entries(b.storage).every(([k, v]) => ours(k) && typeof v === 'string')) return 'That isn\'t a 1CG Portal backup.';
  if (!await sure(`Restore the backup from ${when(b.at)}?`, `Everything saved in this browser since then is replaced. A backup of what you have now downloads first. The backup holds ${b.files?.length ?? 0} attached files.`, 'Restore')) return;
  const old = snapshot(); window.__liveWrite = true; // one restore, not hundreds of undo steps
  try {
    await backup('before restore');
    for (const f of b.files ?? []) if (f.data.startsWith('data:')) await putRawFile(f.key, new File([await (await fetch(f.data)).blob()], f.name, { type: f.type }));
    putBack(b.storage);
  } catch { putBack(old); window.__liveWrite = false; return 'The restore stopped, so your saved data was put back as it was.' }
  location.reload();
}

type Tab = 'lists' | 'history' | 'files' | 'backup' | 'truth';
export function DataCenter() {
  const [tab, setTab] = useState<Tab>('lists'), [q, setQ] = useState(''), [history, setHistory] = useState(importHistory), [files, setFiles] = useState<KeptFile[] | null>(null), [error, setError] = useState('');
  const loadFiles = () => { allFiles().then(setFiles).catch(() => setFiles([])) };
  useEffect(loadFiles, []);
  const lists = allLists().map(l => ({ l, n: l.rows().length })).filter(({ l }) => `${l.group} ${l.title}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.l.group.localeCompare(b.l.group) || a.l.title.localeCompare(b.l.title));
  const undo = async (h: ImportEntry) => { if (await sure(`Undo the import from ${h.file}?`, `${h.added.length} added rows come out and ${h.changed.length} changed rows go back. Anything changed since then stays.`, 'Undo import')) { tell(undoImport(h)); setHistory(importHistory()) } };
  const replace = async (f: KeptFile) => { const next = await pickFile(`.${f.file.name.split('.').pop()}`); if (next && await keepFile(f.place, new File([next], f.file.name, { type: next.type }))) { tell(`${f.file.name} replaced`); loadFiles() } };
  const last = localStorage.getItem('portal.backup.last');
  return <div className="page"><PageHead title="Data Center" subtitle="Bring lists in, take them out, undo an import, and back up what this browser holds." />
    <nav className="dc-tabs" aria-label="Data Center pages">{([['lists', 'Lists'], ['history', `Import history (${history.length})`], ['files', `Attached files${files ? ` (${files.length})` : ''}`], ['backup', 'Backup'], ['truth', "What's real"]] as [Tab, string][]).map(([k, l]) => <button key={k} className={tab === k ? 'active' : ''} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>{l}</button>)}</nav>
    {tab === 'lists' && <><div className="mo-filters"><label className="prod-field"><span>Find</span><input value={q} onChange={e => setQ(e.target.value)} placeholder="Sticks, vendors, attendance" /></label><span className="spacer" /><span className="record-count">{lists.length} lists</span></div>
      <section className="table-panel"><div className="table-wrap"><table><thead><tr><th>List</th><th>App</th><th>Rows</th><th /></tr></thead><tbody>
        {lists.map(({ l, n }) => <tr key={l.id}><td><button className="po-link" onClick={() => goTo(l.page)}>{l.title}</button></td><td>{l.group}</td><td>{n.toLocaleString()}</td><td><div className="dc-actions">{l.write && <><button onClick={() => openImport(l)}>Import</button><button onClick={() => template(l)}>Template</button></>}<button disabled={!n} onClick={() => exportList(l)}>Export</button></div></td></tr>)}
        {!lists.length && <tr><td colSpan={4} className="po-empty">No list has that name.</td></tr>}</tbody></table></div></section>
      <p className="oi-foot">Takeoff CSVs go in on the manufacturing order, where the job's color is used. <button className="po-link" onClick={() => goTo('production:orders')}>Open manufacturing orders</button></p></>}
    {tab === 'history' && <section className="table-panel"><div className="table-wrap"><table><thead><tr><th>When</th><th>List</th><th>File</th><th>Result</th><th /></tr></thead><tbody>
      {history.map(h => <tr key={h.id}><td>{when(h.at)}</td><td><strong>{h.title}</strong></td><td>{h.file}</td><td>{h.undone ? `Undone ${when(h.undone)}` : `${h.added.length} added, ${h.changed.length} changed`}</td><td><div className="dc-actions">{!h.undone && <button onClick={() => undo(h)}>Undo import</button>}</div></td></tr>)}
      {!history.length && <tr><td colSpan={5} className="po-empty">Nothing has been imported in this browser yet. The last 20 imports show here.</td></tr>}</tbody></table></div></section>}
    {tab === 'files' && <section className="table-panel"><div className="table-wrap"><table><thead><tr><th>File</th><th>Belongs to</th><th>Size</th><th /></tr></thead><tbody>
      {files?.map(f => <tr key={f.key}><td><button className="po-link" onClick={() => openFile(f.place, f.file.name)}>{f.file.name}</button></td><td>{f.place}</td><td>{size(f.file.size)}</td><td><div className="dc-actions"><button onClick={() => openFile(f.place, f.file.name)}>Open</button><button onClick={() => saveBlob(f.file.name, f.file)}>Download</button><button onClick={() => replace(f)}>Replace</button></div></td></tr>)}
      {files?.length === 0 && <tr><td colSpan={4} className="po-empty">No files yet. PDFs and CSVs attached to a manufacturing order show here.</td></tr>}
      {!files && <tr><td colSpan={4} className="po-empty">Reading the files…</td></tr>}</tbody></table></div></section>}
    {tab === 'truth' && <section className="table-panel"><p className="px-note">{isShared() ? 'These tables are shared through the company database.' : 'Nothing is shared yet. Everything saved here stays in this browser until the database is connected.'}</p><div className="table-wrap"><table><thead><tr><th>Table</th><th>What it holds</th><th>Starting data</th><th>Saved in</th></tr></thead><tbody>{TABLES.map(t => <tr key={t.key}><td><strong>{t.name}</strong><small className="cell-sub">{t.key}</small></td><td>{t.holds}</td><td>{t.source}</td><td>{isShared() ? 'Company database' : 'This browser'}</td></tr>)}</tbody></table></div></section>}
    {tab === 'backup' && <div className="dc-backup"><section><h2>Back up</h2><p>One file with everything saved in this browser, attached files included. {last ? `Last backup: ${when(JSON.parse(last))}.` : 'No backup yet.'} It can hold pay rates and attendance, so keep it somewhere private.</p><Button onClick={() => backup().then(() => { setError(''); tell('Backup downloaded') }).catch(() => setError('The backup could not be made.'))}>Download a backup</Button></section>
      <section><h2>Restore</h2><p>Puts a backup back and reloads. You're asked first, and what you have now is downloaded before anything changes.</p><Button secondary onClick={() => restore().then(e => setError(e ?? ''))}>Choose a backup</Button></section></div>}
    {tab === 'backup' && error && <p className="dio-error" role="alert">{error}</p>}
    <p className="oi-foot">The portal has no shared database yet. Imports, files and backups here are for this browser only.</p></div>;
}
