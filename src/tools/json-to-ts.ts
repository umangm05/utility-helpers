// JSON -> TypeScript page wiring. Everything happens in this tab: no fetch,
// no storage of the pasted JSON (only the root name/options are remembered).
import { byId } from "./common";
import { jsonToTs, parseJson } from "./json-to-ts-core";

const input = byId<HTMLTextAreaElement>("j2t-in");
const output = byId<HTMLTextAreaElement>("j2t-out");
const rootName = byId<HTMLInputElement>("j2t-root");
const exportAll = byId<HTMLInputElement>("j2t-export");
const useAlias = byId<HTMLInputElement>("j2t-alias");
const copyBtn = byId<HTMLButtonElement>("j2t-copy");
const status = byId("j2t-status");

const SAMPLE = `{
  "id": 1024,
  "name": "Asha Verma",
  "email": "asha@example.com",
  "active": true,
  "manager": null,
  "address": { "city": "Pune", "pin": "411001", "geo": { "lat": 18.52, "lng": 73.86 } },
  "roles": ["admin", "editor"],
  "orders": [
    { "orderId": "A-1", "total": 499.5, "coupon": null, "items": [{ "sku": "TS-01", "qty": 2 }] },
    { "orderId": "A-2", "total": 120, "coupon": "DIWALI", "items": [], "giftNote": "Happy birthday!" }
  ]
}`;

const PREFS = "uh-j2t-prefs";
try {
  const p = JSON.parse(localStorage.getItem(PREFS) || "{}");
  if (typeof p.root === "string") rootName.value = p.root;
  if (typeof p.exp === "boolean") exportAll.checked = p.exp;
  if (typeof p.alias === "boolean") useAlias.checked = p.alias;
} catch { /* private mode: defaults */ }

function setStatus(msg: string, kind: "" | "ok" | "error" = "") {
  status.textContent = msg;
  if (kind) status.dataset.kind = kind; else delete status.dataset.kind;
}

function convert() {
  if (!input.value.trim()) {
    output.value = "";
    copyBtn.disabled = true;
    setStatus("Paste JSON and the interfaces appear as you type.");
    return;
  }
  const r = parseJson(input.value);
  if (!r.ok) {
    copyBtn.disabled = true;
    setStatus(r.error, "error");
    output.setAttribute("aria-invalid", "true");
    return;   // keep the last good output visible while the user fixes a typo
  }
  output.removeAttribute("aria-invalid");
  let ts: string;
  try {
    ts = jsonToTs(r.value, { rootName: rootName.value, exportAll: exportAll.checked, useTypeAlias: useAlias.checked });
  } catch (e) {
    // The converter recurses once per nesting level; JSON.parse accepts
    // deeper input than the call stack does (RangeError), so say so plainly.
    copyBtn.disabled = true;
    output.setAttribute("aria-invalid", "true");
    setStatus(e instanceof RangeError ? "This JSON is nested too deeply to convert." : `Could not convert: ${(e as Error).message}`, "error");
    return;
  }
  output.value = ts;
  copyBtn.disabled = false;
  const n = (ts.match(/^(?:export )?(?:interface|type) /gm) || []).length;
  setStatus(`${n} ${n === 1 ? "declaration" : "declarations"} generated.`, "ok");
}

let t = 0;
input.addEventListener("input", () => { clearTimeout(t); t = window.setTimeout(convert, 150); });
for (const el of [rootName, exportAll, useAlias]) {
  el.addEventListener("input", () => {
    try { localStorage.setItem(PREFS, JSON.stringify({ root: rootName.value, exp: exportAll.checked, alias: useAlias.checked })); } catch { /* ignore */ }
    convert();
  });
}
byId("j2t-sample").addEventListener("click", () => { input.value = SAMPLE; convert(); });
byId("j2t-clear").addEventListener("click", () => { input.value = ""; output.value = ""; convert(); input.focus(); });
copyBtn.addEventListener("click", async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ok = await (window as any).uhCopy(output.value);
  setStatus(ok ? "Copied to the clipboard." : "Copy failed: select the text and copy it by hand.", ok ? "ok" : "error");
});
// Text dropped on the home page's drop zone is filled in by ui.ts (this box is the
// first editable field); a .json file dropped straight onto the box is read locally.
input.addEventListener("drop", (e) => {
  const f = e.dataTransfer?.files?.[0];
  if (!f) return;
  e.preventDefault();
  f.text().then((txt) => { input.value = txt; convert(); });
});
convert();
