// Reads and writes real Excel (.xlsx) and CSV files with nothing installed. Used by DataIO.tsx.
export type Cell = string | number | boolean;
export type Sheet = { name: string; rows: string[][] };

/* ---------- save a file ---------- */
export function saveBlob(name: string, blob: Blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name.replace(/[\\/:*?"<>|]+/g, '-'); a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/* ---------- CSV ---------- */
export const toCsv = (rows: Cell[][]) => '﻿' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
/** Commas, or tabs when the text was copied from Excel. Quoted cells can hold commas and line breaks. */
export function fromCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, ''), first = t.split(/\r?\n/, 1)[0], sep = first.includes('\t') ? '\t' : first.includes(';') && !first.includes(',') ? ';' : ',';
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) { if (c !== '"') cell += c; else if (t[i + 1] === '"') { cell += '"'; i++ } else quoted = false }
    else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { row.push(cell.trim()); cell = '' }
    else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = '' }
    else if (c !== '\r') cell += c;
  }
  row.push(cell.trim()); rows.push(row);
  return rows.filter(r => r.some(Boolean));
}

/* ---------- zip (an .xlsx is a zip of XML files) ---------- */
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 });
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 };
function zip(files: [string, string][]): Blob {
  const enc = new TextEncoder(), parts: Uint8Array<ArrayBuffer>[] = [], index: Uint8Array<ArrayBuffer>[] = []; let at = 0;
  const head = (size: number, fill: (v: DataView) => void) => { const b = new Uint8Array(size); fill(new DataView(b.buffer)); return b };
  files.forEach(([name, text]) => {
    const n = enc.encode(name) as Uint8Array<ArrayBuffer>, d = enc.encode(text) as Uint8Array<ArrayBuffer>, crc = crc32(d);
    const common = (v: DataView, o: number) => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 8, 0x21, true); v.setUint32(o + 10, crc, true); v.setUint32(o + 14, d.length, true); v.setUint32(o + 18, d.length, true); v.setUint16(o + 22, n.length, true) };
    parts.push(head(30, v => { v.setUint32(0, 0x04034b50, true); common(v, 4) }), n, d);
    const start = at; index.push(head(46, v => { v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); common(v, 6); v.setUint32(42, start, true) }), n);
    at += 30 + n.length + d.length;
  });
  const size = index.reduce((a, b) => a + b.length, 0);
  return new Blob([...parts, ...index, head(22, v => { v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, size, true); v.setUint32(16, at, true) })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
async function unzip(buf: ArrayBuffer): Promise<(name: string) => Promise<string>> {
  const v = new DataView(buf); let end = buf.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This is not an Excel (.xlsx) file.');
  const files = new Map<string, { at: number; size: number; packed: boolean }>(); let p = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    const n = v.getUint16(p + 28, true), name = new TextDecoder().decode(new Uint8Array(buf, p + 46, n));
    files.set(name, { at: v.getUint32(p + 42, true), size: v.getUint32(p + 20, true), packed: v.getUint16(p + 10, true) === 8 });
    p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return async name => {
    const f = files.get(name.replace(/^\//, '')); if (!f) return '';
    const data = new Uint8Array(buf, f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), f.size);
    return f.packed ? new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : new TextDecoder().decode(data);
  };
}

/* ---------- Excel ---------- */
const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
// eslint-disable-next-line no-control-regex
const xml = (s: unknown) => String(s ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** One sheet: bold frozen header, filter buttons, sensible widths. Numbers stay numbers, part numbers stay text. */
export function toXlsx(name: string, rows: Cell[][]): Blob {
  const wide = rows[0].map((_, c) => Math.min(60, Math.max(8, ...rows.slice(0, 300).map(r => String(r[c] ?? '').length + 2))));
  const body = rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => typeof v === 'number' && Number.isFinite(v) ? `<c r="${colName(x)}${y + 1}"><v>${v}</v></c>` : v === '' || v === undefined || v === null ? '' : `<c r="${colName(x)}${y + 1}" t="inlineStr"${y ? '' : ' s="1"'}><is><t xml:space="preserve">${xml(v === true ? 'Yes' : v === false ? 'No' : v)}</t></is></c>`).join('')}</row>`).join('');
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', pack = 'http://schemas.openxmlformats.org/package/2006', top = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    ['[Content_Types].xml', `${top}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/></Types>`],
    ['_rels/.rels', `${top}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${top}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="${xml(name.replace(/[[\]:*?/\\']/g, ' ').slice(0, 31).trim() || 'Sheet1')}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${top}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${top}<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/></cellXfs></styleSheet>`],
    ['xl/worksheets/sheet1.xml', `${top}<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${wide.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData><autoFilter ref="A1:${colName(rows[0].length - 1)}${rows.length}"/></worksheet>`],
  ]);
}
/** An Excel day number as a date, with the time when there is one. */
export const excelDate = (n: number) => { const s = new Date(Math.round((n - 25569) * 1440) * 60000).toISOString(); return n % 1 ? s.slice(0, 16) : s.slice(0, 10) };

async function fromXlsx(buf: ArrayBuffer): Promise<Sheet[]> {
  const get = await unzip(buf), parse = async (name: string) => new DOMParser().parseFromString((await get(name)) || '<none/>', 'application/xml');
  const all = (d: Document | Element, tag: string) => [...d.getElementsByTagNameNS('*', tag)];
  const book = await parse('xl/workbook.xml'), rels = new Map(all(await parse('xl/_rels/workbook.xml.rels'), 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target') ?? '']));
  if (!all(book, 'sheet').length) throw new Error('No sheets could be read from this file. Save it as .xlsx and try again.');
  // Text with phonetic hints (rPh) would repeat itself, so those are left out.
  const textOf = (e: Element) => all(e, 't').filter(t => t.parentElement?.localName !== 'rPh').map(t => t.textContent ?? '').join('');
  const words = all(await parse('xl/sharedStrings.xml'), 'si').map(textOf), styles = await parse('xl/styles.xml');
  const own = new Map(all(styles, 'numFmt').map(f => [f.getAttribute('numFmtId'), (f.getAttribute('formatCode') ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')]));
  const isDate = all(styles, 'cellXfs').flatMap(x => [...x.children]).map(x => { const id = x.getAttribute('numFmtId') ?? '0', n = Number(id); return (n >= 14 && n <= 22) || /[ymdh]/i.test(own.get(id) ?? '') });
  const out: Sheet[] = [];
  for (const s of all(book, 'sheet')) {
    const target = rels.get(s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? s.getAttribute('r:id')) ?? '';
    const doc = await parse(target.startsWith('/') ? target : `xl/${target}`), rows: string[][] = [];
    all(doc, 'row').forEach(r => {
      const row: string[] = [];
      all(r, 'c').forEach((c, i) => {
        const at = /^[A-Z]+/.exec(c.getAttribute('r') ?? '')?.[0], x = at ? [...at].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 : i;
        const t = c.getAttribute('t'), v = all(c, 'v')[0]?.textContent ?? '';
        row[x] = (t === 's' ? words[Number(v)] ?? '' : t === 'inlineStr' ? textOf(c) : t === 'b' ? (v === '1' ? 'Yes' : 'No') : t === 'e' ? '' : v && !t && isDate[Number(c.getAttribute('s') ?? 0)] ? excelDate(Number(v)) : v && (!t || t === 'n') ? String(Number(Number(v).toPrecision(15))) : v).trim();
      });
      rows.push(Array.from(row, x => x ?? ''));
    });
    const full = rows.filter(r => r.some(Boolean)); if (full.length) out.push({ name: s.getAttribute('name') ?? 'Sheet', rows: full });
  }
  return out;
}

/** Any file a person would drop: .xlsx, .csv, .tsv or .txt. */
export async function readSheets(file: File): Promise<Sheet[]> {
  if (/\.xls$/i.test(file.name)) throw new Error('This is the old Excel format (.xls). Open it in Excel and save it as .xlsx or CSV.');
  if (/\.xls[xm]$/i.test(file.name)) return fromXlsx(await file.arrayBuffer());
  if (!/\.(csv|tsv|txt)$/i.test(file.name)) throw new Error('Use an Excel (.xlsx) or CSV file.');
  return [{ name: file.name, rows: fromCsv(await file.text()) }];
}
