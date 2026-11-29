// Known-answer tests for the JSON -> TypeScript converter (src/tools/json-to-ts-core.ts).
// Node >= 23.6 runs the .ts source directly, so this checks the code the page ships.
import { test } from "node:test";
import assert from "node:assert/strict";
import { jsonToTs, parseJson, singular, pascal } from "../../src/tools/json-to-ts-core.ts";
import { TS_GLOBAL_TYPES } from "../../src/tools/ts-globals.ts";

const NESTED = {
  id: 1,
  name: "Asha",
  active: true,
  manager: null,
  address: { city: "Pune", zip: "411001" },
  tags: ["admin", "ops"],
  orders: [
    { orderId: "A1", total: 499.5, coupon: null },
    { orderId: "A2", total: 120, coupon: "DIWALI", note: "gift" },
  ],
  "first-login": "2026-11-29",
  history: [],
  scores: [1, "n/a", null],
};

test("nested objects, arrays, null: the exact interfaces", () => {
  assert.equal(jsonToTs(NESTED, { rootName: "User" }), `export interface User {
  id: number;
  name: string;
  active: boolean;
  manager: null;
  address: Address;
  tags: string[];
  orders: Order[];
  "first-login": string;
  history: unknown[];
  scores: (number | string | null)[];
}

export interface Address {
  city: string;
  zip: string;
}

export interface Order {
  orderId: string;
  total: number;
  coupon: string | null;
  note?: string;
}
`);
});

test("identical shapes share one interface; different shapes with the same name get a suffix", () => {
  const out = jsonToTs({ home: { lat: 1, lng: 2 }, work: { lat: 3, lng: 4 }, a: { item: { x: 1 } }, b: { item: { y: "s" } } });
  assert.equal((out.match(/interface Home /g) || []).length, 1);
  assert.match(out, /work: Home;/);
  assert.match(out, /interface Item \{\n  x: number;/);
  assert.match(out, /interface Item2 \{\n  y: string;/);
});

test("root array and primitives become a type alias", () => {
  assert.equal(jsonToTs([{ a: 1 }, { a: 2, b: true }], { rootName: "Users" }),
    "export type Users = User[];\n\nexport interface User {\n  a: number;\n  b?: boolean;\n}\n");
  assert.equal(jsonToTs([1, 2], { rootName: "Root" }), "export type Root = number[];\n");
  assert.equal(jsonToTs(null), "export type Root = null;\n");
  assert.equal(jsonToTs([[{ k: 1 }]]), "export type Root = RootItem[][];\n\nexport interface RootItem {\n  k: number;\n}\n");
});

test("options: no export, type aliases, root name sanitised", () => {
  assert.equal(jsonToTs({}, { rootName: "my api-response", exportAll: false }), "interface MyApiResponse {}\n");
  assert.equal(jsonToTs({ a: 1 }, { useTypeAlias: true }), "export type Root = {\n  a: number;\n};\n");
  assert.equal(jsonToTs({ a: 1 }, { rootName: "  " }), "export interface Root {\n  a: number;\n}\n");
});

test("every output is valid TypeScript (Node type-strips it without error)", async () => {
  const { stripTypeScriptTypes } = await import("node:module");
  for (const v of [NESTED, [1, "a"], { "2fa": { "a b": [{ c: null }] } }, []]) {
    const ts = jsonToTs(v);
    assert.doesNotThrow(() => stripTypeScriptTypes(ts), ts);
  }
});

test("names that collide with TS/DOM globals get a suffix (B1)", () => {
  assert.equal(jsonToTs({ error: { a: 1 } }), `export interface Root {
  error: Error2;
}

export interface Error2 {
  a: number;
}
`);
  const out = jsonToTs({
    array: { a: 1 }, promise: { b: 1 }, object: { c: 1 }, date: { d: 1 }, map: { e: 1 },
    record: { f: 1 }, response: { g: 1 }, events: [{ h: 1 }], node: { i: 1 }, JSON: { j: 1 },
  }, { exportAll: false });
  for (const [key, name] of [["array", "Array2"], ["promise", "Promise2"], ["object", "Object2"], ["date", "Date2"],
    ["map", "Map2"], ["record", "Record2"], ["response", "Response2"], ["events", "Event2[]"], ["node", "Node2"], ["JSON", "JSON2"]]) {
    assert.match(out, new RegExp(`^  ${key}: ${name.replace(/[[\]]/g, "\\$&")};$`, "m"), out);
  }
  const declared = [...out.matchAll(/^interface (\w+)/gm)].map((m) => m[1]);
  assert.deepEqual(declared.filter((n) => TS_GLOBAL_TYPES.has(n)), [], out);
  // Ordinary names are untouched, and a suffixed name never lands on a global.
  assert.match(jsonToTs({ user: { a: 1 } }), /interface User \{/);
  const two = jsonToTs({ x: { error: { a: 1 } }, y: { error: { b: 1 } } });
  assert.match(two, /^  error: Error2;$/m);
  assert.match(two, /^  error: Error3;$/m);
  assert.doesNotMatch(two, /interface Error \{/);
});

test("a root name that is a global is suffixed too, for object and non-object roots", () => {
  assert.equal(jsonToTs({ a: 1 }, { rootName: "Response" }), "export interface Response2 {\n  a: number;\n}\n");
  assert.equal(jsonToTs([{ a: 1 }], { rootName: "Events" }), "export type Events = Event2[];\n\nexport interface Event2 {\n  a: number;\n}\n");
  assert.equal(jsonToTs([1], { rootName: "Array" }), "export type Array2 = number[];\n");
  assert.equal(jsonToTs("s", { rootName: "string" }), "export type String2 = string;\n");
});

test("the reserved list covers the lib basics and holds only names pascal() can produce", () => {
  for (const n of ["Error", "Array", "Promise", "Object", "Date", "Map", "Set", "Record", "Partial", "JSON", "Event", "Node", "Element", "Response", "Request", "Headers", "Document", "Window", "File", "AbortSignal"]) {
    assert.ok(TS_GLOBAL_TYPES.has(n), n);
  }
  for (const n of TS_GLOBAL_TYPES) assert.match(n, /^[A-Za-z][A-Za-z0-9]*$/);
  for (const n of ["Root", "User", "Item", "Address", "Order", "Home"]) assert.ok(!TS_GLOBAL_TYPES.has(n), n);
});

test("input nested deeper than the stack throws RangeError (the page shows a clear message)", () => {
  let deep = {};
  for (let i = 0; i < 200_000; i++) deep = { a: deep };
  assert.throws(() => jsonToTs(deep), RangeError);
});

test("naming helpers", () => {
  assert.deepEqual(["users", "categories", "address", "status", "boxes", "data"].map(singular),
    ["user", "category", "address", "status", "box", "data"]);
  assert.equal(pascal("first-login"), "FirstLogin");
  assert.equal(pascal("userID"), "UserID");
  assert.equal(pascal("2fa"), "_2fa");
});

test("parse errors say where", () => {
  const r = parseJson('{\n  "a": 1,\n  "b" 2\n}');
  assert.equal(r.ok, false);
  assert.match(r.error, /^Invalid JSON\. Line 3, column \d+: /);
  assert.equal(parseJson("   ").error, "Paste some JSON to convert.");
  assert.deepEqual(parseJson('{"a":[1]}'), { ok: true, value: { a: [1] } });
});
