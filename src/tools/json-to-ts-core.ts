// JSON -> TypeScript interfaces. Pure, dependency-free, runs in the page.
//
// Why not json-to-ts / quicktype-core: json-to-ts pulls in es7-shim (a full
// polyfill bundle) and quicktype-core is several hundred KB; the job here is
// ~200 lines of tree walking, so the page ships its own (no dependency, no
// licence question, no extra request).
//
// Rules:
// - Each JSON object becomes an interface, named from its key (PascalCase),
//   array items take the singular of the key (users -> User).
// - Array elements are MERGED: a key missing from some objects becomes
//   optional (`key?:`), a key that is sometimes null becomes `T | null`.
// - Mixed arrays become unions: `(string | number)[]`; an empty array is
//   `unknown[]`; a bare null is `null`.
// - Structurally identical objects share one interface.
// - Keys that are not valid identifiers are quoted.
//
// Keep this file to erasable TypeScript only (no enums/namespaces): the unit
// tests run it directly with Node's type stripping.

import { TS_GLOBAL_TYPES } from "./ts-globals.ts";

export type TNode =
  | { kind: "prim"; name: "string" | "number" | "boolean" | "null" | "unknown" }
  | { kind: "array"; of: TNode | null } // null = empty array, element type unknown
  | { kind: "object"; fields: Map<string, Field> }
  | { kind: "union"; members: TNode[] };

export interface Field { type: TNode; optional: boolean }

export interface Options {
  rootName?: string;
  /** Prefix every declaration with `export`. Default true. */
  exportAll?: boolean;
  /** Emit `type X = { ... }` instead of `interface X { ... }`. Default false. */
  useTypeAlias?: boolean;
}

// ---------------------------------------------------------------- inference
export function infer(v: unknown): TNode {
  if (v === null) return { kind: "prim", name: "null" };
  if (Array.isArray(v)) {
    let of: TNode | null = null;
    for (const item of v) of = of ? merge(of, infer(item)) : infer(item);
    return { kind: "array", of };
  }
  switch (typeof v) {
    case "string": return { kind: "prim", name: "string" };
    case "number": return { kind: "prim", name: "number" };
    case "boolean": return { kind: "prim", name: "boolean" };
    case "object": {
      const fields = new Map<string, Field>();
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) fields.set(k, { type: infer(val), optional: false });
      return { kind: "object", fields };
    }
    default: return { kind: "prim", name: "unknown" };
  }
}

const members = (t: TNode): TNode[] => (t.kind === "union" ? t.members : [t]);

function mergeObjects(a: Extract<TNode, { kind: "object" }>, b: Extract<TNode, { kind: "object" }>): TNode {
  const fields = new Map<string, Field>();
  for (const [k, fa] of a.fields) {
    const fb = b.fields.get(k);
    fields.set(k, fb ? { type: merge(fa.type, fb.type), optional: fa.optional || fb.optional } : { type: fa.type, optional: true });
  }
  for (const [k, fb] of b.fields) if (!a.fields.has(k)) fields.set(k, { type: fb.type, optional: true });
  return { kind: "object", fields };
}

/** The type that describes values of both `a` and `b`. */
export function merge(a: TNode, b: TNode): TNode {
  const out: TNode[] = [];
  for (const m of [...members(a), ...members(b)]) {
    // Fold into an existing member of the same kind: all objects become one
    // interface (with optional keys), all arrays one array type.
    const i = out.findIndex((o) => o.kind === m.kind && (m.kind !== "prim" || (o as { name: string }).name === m.name));
    if (i < 0) { out.push(m); continue; }
    const o = out[i];
    if (o.kind === "object" && m.kind === "object") out[i] = mergeObjects(o, m);
    else if (o.kind === "array" && m.kind === "array") out[i] = { kind: "array", of: o.of && m.of ? merge(o.of, m.of) : (o.of ?? m.of) };
  }
  return out.length === 1 ? out[0] : { kind: "union", members: out };
}

// ---------------------------------------------------------------- naming
const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export function pascal(raw: string): string {
  const words = raw.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[^A-Za-z0-9]+/).filter(Boolean);
  let s = words.map((w) => w[0].toUpperCase() + w.slice(1)).join("");
  if (!s) return "";
  if (/^[0-9]/.test(s)) s = "_" + s;
  return s;
}

export function singular(s: string): string {
  if (/ies$/.test(s) && s.length > 4) return s.slice(0, -3) + "y";
  if (/(ss|us|is)$/.test(s)) return s;                           // address, status, analysis
  if (/(ches|shes|xes|zes|sses)$/.test(s)) return s.slice(0, -2); // matches, boxes
  if (/s$/.test(s) && s.length > 3) return s.slice(0, -1);
  return s;
}

const fieldKey = (k: string) => (IDENT.test(k) ? k : JSON.stringify(k));

// ---------------------------------------------------------------- emit
export function jsonToTs(value: unknown, opts: Options = {}): string {
  const rootName = pascal(opts.rootName ?? "Root") || "Root";
  const exp = opts.exportAll === false ? "" : "export ";
  const alias = !!opts.useTypeAlias;

  const decls: { name: string; body: string }[] = [];
  const bySig = new Map<string, string>(); // structural signature -> interface name
  // Global type names are taken from the start: `{"error": {...}}` must not
  // emit `interface Error` (merges into the global Error in a script, shadows
  // it in a module; `interface Array`/`Promise` is TS2428). They get a suffix
  // like any other clash: Error2.
  const used = new Set<string>(TS_GLOBAL_TYPES);

  const unique = (base: string) => {
    let n = base, i = 2;
    while (used.has(n)) n = base + i++;
    used.add(n);
    return n;
  };
  const sig = (t: TNode): string => {
    switch (t.kind) {
      case "prim": return t.name;
      case "array": return `[${t.of ? sig(t.of) : ""}]`;
      case "union": return t.members.map(sig).sort().join("|");
      case "object": return `{${[...t.fields].map(([k, f]) => `${JSON.stringify(k)}${f.optional ? "?" : ""}:${sig(f.type)}`).join(",")}}`;
    }
  };

  // Objects get their declaration reserved before their children are walked,
  // so the root comes first and parents precede children in the output.
  const render = (t: TNode, hint: string): string => {
    switch (t.kind) {
      case "prim": return t.name;
      case "array": {
        if (!t.of) return "unknown[]";
        const inner = render(t.of, singular(hint));
        return t.of.kind === "union" ? `(${inner})[]` : `${inner}[]`;
      }
      case "union": {
        // null last reads naturally: `string | null`.
        const ms = [...t.members].sort((x, y) => Number(x.kind === "prim" && x.name === "null") - Number(y.kind === "prim" && y.name === "null"));
        return ms.map((m) => render(m, hint)).join(" | ");
      }
      case "object": {
        const s = sig(t);
        const seen = bySig.get(s);
        if (seen) return seen;
        const name = unique(pascal(hint) || "Item");
        bySig.set(s, name);
        const slot = { name, body: "" };
        decls.push(slot);
        const lines = [...t.fields].map(([k, f]) => `  ${fieldKey(k)}${f.optional ? "?" : ""}: ${render(f.type, k)};`);
        slot.body = alias
          ? `${exp}type ${name} = {${lines.length ? "\n" + lines.join("\n") + "\n" : ""}};`
          : `${exp}interface ${name} {${lines.length ? "\n" + lines.join("\n") + "\n" : ""}}`;
        return name;
      }
    }
  };

  const root = infer(value);
  if (root.kind === "object") {
    render(root, rootName);
  } else {
    // Arrays and primitives at the top level: name the items, alias the root.
    const name = unique(rootName);
    const one = singular(name);
    const itemHint = root.kind !== "array" ? name : one === name ? name + "Item" : one;
    const t = render(root, itemHint);
    decls.unshift({ name, body: `${exp}type ${name} = ${t};` });
  }
  return decls.map((d) => d.body).join("\n\n") + "\n";
}

/** JSON.parse with a human error: "Line 3, column 5: Expected ',' ...". */
export function parseJson(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  if (!text.trim()) return { ok: false, error: "Paste some JSON to convert." };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    const msg = (e as Error).message;
    const m = /position (\d+)/.exec(msg);
    const lc = /line (\d+) column (\d+)/.exec(msg);
    let where = "";
    if (lc) where = `Line ${lc[1]}, column ${lc[2]}: `;
    else if (m) {
      const before = text.slice(0, Number(m[1]));
      const line = before.split("\n").length;
      where = `Line ${line}, column ${before.length - before.lastIndexOf("\n")}: `;
    }
    return { ok: false, error: `Invalid JSON. ${where}${msg.replace(/\s*\(line \d+ column \d+\)/, "")}` };
  }
}
