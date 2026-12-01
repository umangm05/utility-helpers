// Shared helpers for the file tools (image, PDF, HEIC, QR, passport photo).
//
// Privacy contract: every function here works on in-memory Blobs/canvases.
// Nothing is uploaded; the only fetch() in the file tools is the same-origin
// GET of a bundled sample file when the user presses "Try a sample".

export const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "") || "file";
}

/** Decode any image the browser understands, honouring EXIF orientation. */
export async function decodeImage(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    // Some browsers only decode via <img> (e.g. SVG); rasterise through it.
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      await img.decode();
      return await createImageBitmap(img);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(`Could not encode ${type}`))), type, quality));
}

export function drawToCanvas(src: CanvasImageSource, w: number, h: number, background?: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext("2d")!;
  if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/**
 * Encode `canvas` as JPEG/WebP no larger than `maxBytes`: binary-search the
 * quality, and if even the lowest sensible quality is too big, shrink the
 * pixels 15% at a time (unless allowShrink is false, e.g. an ID photo whose
 * pixel size is fixed). Returns the final canvas too (its size may change).
 */
export async function encodeUnder(canvas: HTMLCanvasElement, type: string, maxBytes: number, allowShrink = true):
  Promise<{ blob: Blob; quality: number; canvas: HTMLCanvasElement; fits: boolean }> {
  let c = canvas;
  for (let shrink = 0; shrink < (allowShrink ? 12 : 1); shrink++) {
    let lo = 0.05, hi = 0.95, best: { blob: Blob; q: number } | null = null;
    for (let i = 0; i < 7; i++) {
      const q = (lo + hi) / 2;
      const b = await canvasToBlob(c, type, q);
      if (b.size <= maxBytes) { best = { blob: b, q }; lo = q; } else hi = q;
    }
    if (!best) {
      const b = await canvasToBlob(c, type, 0.05);
      if (b.size <= maxBytes) best = { blob: b, q: 0.05 };
    }
    if (best) return { blob: best.blob, quality: best.q, canvas: c, fits: true };
    if (c.width < 32 || c.height < 32) break;
    c = drawToCanvas(c, c.width * 0.85, c.height * 0.85, type === "image/jpeg" ? "#fff" : undefined);
  }
  return { blob: await canvasToBlob(c, type, 0.05), quality: 0.05, canvas: c, fits: false };
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function status(el: HTMLElement, msg: string, kind: "info" | "error" | "ok" = "info") {
  el.textContent = msg;
  el.dataset.kind = kind;
}

/**
 * A result row: optional thumbnail, the file name on ONE line (truncated with an ellipsis, full
 * name in the tooltip), a meta line (size, pages, saving) and a Download button (no blob: <a> in
 * the DOM). Below ~36rem the button drops to its own full-width line (tools.css; UH-COMMITTEE-4FIX D3).
 */
export function resultRow(opts: { name: string; meta: string; blob: Blob; thumb?: Blob | null }): HTMLLIElement {
  const li = document.createElement("li");
  if (opts.thumb) {
    const img = document.createElement("img");
    const url = URL.createObjectURL(opts.thumb);
    img.src = url;
    img.alt = "";
    img.width = 56;
    img.height = 56;
    img.onload = () => URL.revokeObjectURL(url);
    li.append(img);
  }
  const text = document.createElement("span");
  text.className = "res-text";
  const name = document.createElement("span");
  name.className = "res-name";
  name.textContent = opts.name;
  name.title = opts.name;
  const meta = document.createElement("span");
  meta.className = "res-meta";
  meta.textContent = opts.meta;
  text.append(name, meta);
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn-ghost";
  btn.textContent = "Download";
  btn.setAttribute("aria-label", `Download ${opts.name}`);
  btn.addEventListener("click", () => download(opts.blob, opts.name));
  li.append(text, btn);
  return li;
}

/**
 * Wire a drop area + <input type=file>. `onFiles` gets the picked/dropped
 * files. Also picks up files handed over from the home "Drop anything" zone.
 */
export function filePicker(area: HTMLElement, input: HTMLInputElement, onFiles: (files: File[]) => void, slug: string) {
  input.addEventListener("change", () => {
    if (input.files?.length) onFiles([...input.files]);
    input.value = "";
  });
  area.addEventListener("dragover", (e) => { e.preventDefault(); area.classList.add("over"); });
  area.addEventListener("dragleave", () => area.classList.remove("over"));
  area.addEventListener("drop", (e) => {
    e.preventDefault();
    area.classList.remove("over");
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length) onFiles(files);
  });
  takeHandoff(slug).then((files) => { if (files.length) onFiles(files); });
}

// ---- hand-off from the home drop zone (IndexedDB, this browser only) ------
const DB = "uh-handoff";
const STORE = "files";

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putHandoff(slug: string, files: File[]): Promise<void> {
  const db = await idb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put({ slug, files, at: Date.now() }, "drop");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function takeHandoff(slug: string): Promise<File[]> {
  try {
    const db = await idb();
    const rec = await new Promise<{ slug: string; files: File[]; at: number } | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const st = tx.objectStore(STORE);
      const get = st.get("drop");
      get.onsuccess = () => { st.delete("drop"); resolve(get.result); };
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    // Only a fresh hand-off meant for this tool (2 minutes covers a slow page load).
    if (rec && rec.slug === slug && Date.now() - rec.at < 120_000) return rec.files;
  } catch { /* IndexedDB unavailable (private mode): nothing to take */ }
  return [];
}

/**
 * The bundled "Try a sample" files in public/samples/. All self-made by
 * scripts/make_samples.py and scripts/make_heic_sample.py (no third-party assets).
 */
export const SAMPLES = {
  photo: { url: "/samples/sample-portrait.jpg", type: "image/jpeg" },
  pdf: { url: "/samples/sample.pdf", type: "application/pdf" },
  heic: { url: "/samples/sample.heic", type: "image/heic" },
  qr: { url: "/samples/sample-qr.png", type: "image/png" },
} as const;
export type SampleKind = keyof typeof SAMPLES;

/** Fetch one bundled sample as a File (a same-origin GET; nothing is sent). */
export async function fetchSample(kind: SampleKind): Promise<File> {
  const { url, type } = SAMPLES[kind];
  const r = await fetch(url).catch(() => null);
  if (!r?.ok) throw new Error("Could not load the sample. Check your connection and try again.");
  return new File([await r.blob()], url.slice(url.lastIndexOf("/") + 1), { type });
}
