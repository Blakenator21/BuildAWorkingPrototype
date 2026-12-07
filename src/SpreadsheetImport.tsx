import { useRef, useState, type ChangeEvent } from 'react';
import './SpreadsheetImport.css';

export type SheetRow = Record<string, string>;
export type ImportPlan<T> = {
  rows: T[];
  headers: string[];
  preview: string[][];
  added: number;
  updated: number;
  skipped: string[];
  importCount?: number;
};

function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(v => v.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some(v => v.trim())) rows.push(row);
  return rows;
}

/** The first sheet, or every sheet. */
async function xlsxSheets(file: File, every: boolean): Promise<string[][][]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('This does not look like a valid .xlsx workbook.');
  const count = view.getUint16(end + 10, true), directory = view.getUint32(end + 16, true);
  const files = new Map<string, { method: number; size: number; offset: number }>();
  let pos = directory;
  for (let n = 0; n < count; n++) {
    if (view.getUint32(pos, true) !== 0x02014b50) throw new Error('The workbook file directory is invalid.');
    const method = view.getUint16(pos + 10, true), size = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true), extraLen = view.getUint16(pos + 30, true), commentLen = view.getUint16(pos + 32, true);
    const offset = view.getUint32(pos + 42, true), name = new TextDecoder().decode(bytes.slice(pos + 46, pos + 46 + nameLen));
    files.set(name, { method, size, offset });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  const readEntry = async (name: string): Promise<string> => {
    const entry = files.get(name);
    if (!entry) throw new Error(`Workbook is missing ${name}.`);
    const off = entry.offset, nameLen = view.getUint16(off + 26, true), extraLen = view.getUint16(off + 28, true);
    const start = off + 30 + nameLen + extraLen, compressed = bytes.slice(start, start + entry.size);
    if (entry.method === 0) return new TextDecoder().decode(compressed);
    if (entry.method !== 8 || typeof DecompressionStream === 'undefined') throw new Error('This browser cannot read compressed Excel workbooks. Save the sheet as CSV and import that file.');
    try {
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw' as CompressionFormat));
      return new TextDecoder().decode(await new Response(stream).arrayBuffer());
    } catch { throw new Error('Could not decompress this Excel workbook. Try saving the sheet as CSV.'); }
  };
  const xml = new DOMParser();
  const workbook = xml.parseFromString(await readEntry('xl/workbook.xml'), 'application/xml');
  const tabs = [...workbook.getElementsByTagName('sheet')];
  if (!tabs.length) throw new Error('The workbook has no worksheet.');
  const rels = xml.parseFromString(await readEntry('xl/_rels/workbook.xml.rels'), 'application/xml');
  const sheets: string[][][] = [];
  const sharedStrings = files.has('xl/sharedStrings.xml')
    ? [...xml.parseFromString(await readEntry('xl/sharedStrings.xml'), 'application/xml').getElementsByTagName('si')].map(si => [...si.getElementsByTagName('t')].map(t => t.textContent ?? '').join(''))
    : [];
  for (const tab of every ? tabs : tabs.slice(0, 1)) {
  const relId = tab.getAttribute('r:id');
  const relation = [...rels.getElementsByTagName('Relationship')].find(r => r.getAttribute('Id') === relId);
  const target = relation?.getAttribute('Target');
  if (!target) throw new Error('Could not locate a worksheet.');
  if (every && !target.includes('worksheets/')) continue; // chart sheets
  const sheetName = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  const sheet = xml.parseFromString(await readEntry(sheetName), 'application/xml');
  const result: string[][] = [];
  for (const rowNode of [...sheet.getElementsByTagName('row')]) {
    const cells: string[] = [];
    for (const cellNode of [...rowNode.getElementsByTagName('c')]) {
      const ref = cellNode.getAttribute('r') ?? '';
      const letters = /^[A-Z]+/.exec(ref)?.[0] ?? '';
      const col = [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const type = cellNode.getAttribute('t'), value = cellNode.getElementsByTagName('v')[0]?.textContent ?? '';
      const text = type === 's' ? (sharedStrings[Number(value)] ?? '')
        : type === 'inlineStr' ? [...cellNode.getElementsByTagName('t')].map(t => t.textContent ?? '').join('')
        : type === 'b' ? (value === '1' ? 'TRUE' : 'FALSE') : value;
      if (col >= 0) cells[col] = text;
    }
    result.push(Array.from(cells, c => c ?? ''));
  }
  sheets.push(result);
  }
  return sheets;
}

/** `want` lists heading names. The sheet and row that hold the most of them are used, wherever they are in the workbook. */
export async function readSpreadsheet(file: File, want?: string[]): Promise<SheetRow[]> {
  const ext = file.name.toLowerCase().split('.').pop();
  const sheets = ext === 'csv' ? [csvRows((await file.text()).replace(/^\uFEFF/, ''))] : ext === 'xlsx' ? await xlsxSheets(file, !!want) : null;
  if (!sheets) throw new Error('Choose an Excel .xlsx or .csv file.');
  const names = new Set((want ?? []).map(headerKey)), best = { score: 0, sheet: 0, row: -1 };
  if (want) sheets.forEach((sheet, i) => sheet.slice(0, 30).forEach((r, row) => { const score = new Set(r.map(headerKey).filter(k => names.has(k))).size; if (score > best.score) Object.assign(best, { score, sheet: i, row }) }));
  if (want && best.score < 2) throw new Error('No sheet in this file has the headings this import needs.');
  const rows = sheets[best.sheet];
  // Title rows above the headings have only a cell or two filled in.
  const filled = (r: string[]) => r.filter(v => v?.trim()).length, wide = rows.slice(0, 15).findIndex(r => filled(r) >= 3);
  const headerRow = want ? best.row : wide >= 0 ? wide : rows.findIndex(r => filled(r) > 0);
  if (headerRow < 0 || rows.length <= headerRow + 1) throw new Error('The file has a header row but no data rows.');
  const headers = Array.from(rows[headerRow], h => (h ?? '').trim());
  return rows.slice(headerRow + 1).filter(r => r.some(v => v?.trim())).map(r => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''] as const).filter(([h]) => h)));
}

export function headerKey(value: string): string { return value.toLowerCase().replace(/[^a-z0-9]/g, ''); }
export function field(row: SheetRow, ...aliases: string[]): string {
  const wanted = aliases.map(headerKey);
  const key = Object.keys(row).find(k => wanted.includes(headerKey(k)));
  return key ? String(row[key] ?? '').trim() : '';
}
export function csvTemplate(name: string, headers: string[]) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`${headers.map(h => `"${h.replace(/"/g, '""')}"`).join(',')}\r\n`], { type: 'text/csv;charset=utf-8' }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function ImportDialog<T>({ title, instructions, want, buildPlan, onClose, onImport }: {
  title: string; instructions: string; want?: string[]; buildPlan: (rows: SheetRow[]) => ImportPlan<T>;
  onClose: () => void; onImport: (rows: T[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<ImportPlan<T> | null>(null), [error, setError] = useState(''), [fileName, setFileName] = useState(''), [busy, setBusy] = useState(false);
  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileName(file.name); setPlan(null); setError(''); setBusy(true);
    try { setPlan(buildPlan(await readSpreadsheet(file, want))); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not read this file.'); }
    finally { setBusy(false); event.target.value = ''; }
  };
  return <div className="overlay" onMouseDown={onClose}><div className="modal import-modal" onMouseDown={e => e.stopPropagation()}>
    <div className="modal-head"><div><span>SPREADSHEET IMPORT</span><h2>{title}</h2></div><button type="button" onClick={onClose} aria-label="Close">×</button></div>
    <p className="import-instructions">{instructions}</p>
    <div className="import-file"><input ref={input} type="file" accept=".xlsx,.csv" onChange={choose}/><button className="button secondary" onClick={() => input.current?.click()}>{busy ? 'Reading…' : 'Choose Excel or CSV'}</button><span>{fileName || 'No file selected'}</span></div>
    {error && <p className="import-error" role="alert">{error}</p>}
    {plan && <>
      <div className="import-summary"><strong>{plan.added} new</strong><strong>{plan.updated} updates</strong><strong>{plan.skipped.length} skipped</strong></div>
      {plan.skipped.length > 0 && <div className="import-errors"><strong>Rows skipped</strong><ul>{plan.skipped.slice(0, 8).map((s, i) => <li key={i}>{s}</li>)}</ul>{plan.skipped.length > 8 && <small>and {plan.skipped.length - 8} more</small>}</div>}
      <div className="import-preview"><table><thead><tr>{plan.headers.map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{plan.preview.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody></table></div>
      <p className="import-footnote">Review the preview, then confirm. Existing unmatched rows will stay in place.</p>
    </>}
    <div className="modal-actions"><button className="button secondary" onClick={onClose}>Cancel</button><button className="button" disabled={!plan || !(plan.importCount ?? plan.added + plan.updated) || busy} onClick={() => { if (plan && (plan.importCount ?? plan.added + plan.updated)) { onImport(plan.rows); onClose(); } }}>Import {plan && (plan.importCount ?? plan.added + plan.updated) ? `${plan.importCount ?? plan.added + plan.updated} rows` : ''}</button></div>
  </div></div>;
}
