// Known-answer tests for the JSON -> TypeScript converter (src/tools/json-to-ts-core.ts).
// Node >= 23.6 runs the .ts source directly, so this checks the code the page ships.
import { test } from "node:test";
import assert from "node:assert/strict";
import { jsonToTs, parseJson, singular, pascal } from "../../src/tools/json-to-ts-core.ts";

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
