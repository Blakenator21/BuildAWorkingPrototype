// A photo spot for each product. Click it or drop a picture on it; click a photo to see it big, replace it or remove it.
// Photos are kept like every other file (Shared.tsx), under the product code, so every list shows the same one.
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './App';
import { getFile, keepFile, pickFile, sure } from './Shared';
import './ProductPhoto.css';

const FILE = 'photo.webp', CHANGED = 'product-photo', keyOf = (code: string) => code.trim().toUpperCase(), place = (code: string) => `product:${keyOf(code)}`;
const tell = (m: string) => window.dispatchEvent(new CustomEvent('portal-notify', { detail: m }));

/** Phone photos are huge, so keep a 900px copy. */
async function shrink(file: File): Promise<File> {
  const img = await createImageBitmap(file), k = Math.min(1, 900 / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); img.close();
  const blob = await new Promise<Blob | null>(done => c.toBlob(done, 'image/webp', 0.82)); if (!blob) throw new Error('no picture');
  return new File([blob], FILE, { type: blob.type });
}
async function savePhoto(code: string, file: File): Promise<boolean> {
  let small: File; try { small = await shrink(file) } catch { return false }
  await keepFile(place(code), small); window.dispatchEvent(new CustomEvent(CHANGED, { detail: keyOf(code) })); return true;
}
const addPhoto = async (code: string, file?: File) => { if (file && !await savePhoto(code, file)) tell(`${file.name} can't be read as a picture. Use a JPG, PNG or WebP.`) };

export function ProductPhoto({ code }: { code: string }) {
  const [url, setUrl] = useState(''), [big, setBig] = useState(false), [over, setOver] = useState(false);
  useEffect(() => {
    let on = true, made = '';
    const load = async () => { const f = code ? await getFile(place(code), FILE) : undefined; if (!on) return; if (made) URL.revokeObjectURL(made); made = f?.size ? URL.createObjectURL(f) : ''; setUrl(made) };
    const changed = (e: Event) => { if ((e as CustomEvent<string>).detail === keyOf(code)) void load() };
    void load(); window.addEventListener(CHANGED, changed);
    return () => { on = false; window.removeEventListener(CHANGED, changed); if (made) URL.revokeObjectURL(made) };
  }, [code]);
  const choose = async () => addPhoto(code, await pickFile('image/*')), drop = (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); setOver(false); void addPhoto(code, e.dataTransfer.files[0]) };
  const remove = async () => { if (!await sure(`Remove the photo of ${code}?`)) return; await keepFile(place(code), new File([], FILE)); window.dispatchEvent(new CustomEvent(CHANGED, { detail: keyOf(code) })); setBig(false) };
  return <span className="pp" onClick={e => e.stopPropagation()}>
    <button type="button" className={`pp-box${over ? ' over' : ''}`} disabled={!code} aria-label={url ? `See the photo of ${code}` : `Add a photo of ${code}`} title={url ? 'See it big' : 'Click or drop a picture here'} onClick={() => url ? setBig(true) : void choose()} onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}>
      {url ? <img src={url} alt="" /> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M3 7h4l2-3h6l2 3h4v13H3z" /><circle cx="12" cy="13" r="4" /></svg>}</button>
    {big && url && createPortal(<div className="overlay" onMouseDown={() => setBig(false)}><div className="modal pp-big" role="dialog" aria-modal="true" aria-label={code} onMouseDown={e => e.stopPropagation()} onKeyDown={e => e.key === 'Escape' && setBig(false)}><div className="modal-head"><h2>{code}</h2></div><img src={url} alt={code} /><div className="modal-actions"><Button secondary onClick={() => void remove()}>Remove</Button><Button secondary onClick={() => void choose()}>Replace</Button><button type="button" className="button" autoFocus onClick={() => setBig(false)}>Close</button></div></div></div>, document.body)}
  </span>;
}

/** Many pictures at once. Each file is named after its product code, like WW-2660.jpg. */
export function ImportPhotos({ codes }: { codes: string[] }) {
  const input = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false), [result, setResult] = useState<{ added: string[]; missed: string[] } | null>(null);
  const run = async (files: File[]) => {
    if (!files.length) return; setBusy(true);
    const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, ''), by = new Map(codes.map(c => [norm(c), c])), added: string[] = [], missed: string[] = [];
    for (const f of files) { const code = by.get(norm(f.name.replace(/\.[^.]+$/, ''))); if (!code) missed.push(`${f.name}: no product has this code`); else if (await savePhoto(code, f)) added.push(code); else missed.push(`${f.name}: can't be read as a picture`) }
    setBusy(false); setResult({ added, missed });
  };
  return <><input ref={input} type="file" accept="image/*" multiple hidden onChange={e => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void run(files) }} />
    <Button secondary onClick={() => !busy && input.current?.click()}>{busy ? 'Adding photos' : 'Import photos'}</Button>
    {result && createPortal(<div className="overlay" onMouseDown={() => setResult(null)}><div className="modal" role="dialog" aria-modal="true" aria-label="Photos imported" onMouseDown={e => e.stopPropagation()}><div className="modal-head"><h2>{result.added.length} {result.added.length === 1 ? 'photo' : 'photos'} added</h2></div><div className="form">{result.missed.length > 0 ? <><p>Not added. Name each file after its product code, like WW-2660.jpg.</p><ul className="pp-missed">{result.missed.map((m, i) => <li key={i}>{m}</li>)}</ul></> : <p>Every picture matched a product.</p>}</div><div className="modal-actions"><button type="button" className="button" autoFocus onClick={() => setResult(null)}>Close</button></div></div></div>, document.body)}</>;
}
