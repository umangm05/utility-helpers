import test from "node:test";
import assert from "node:assert/strict";
import { sum } from "../prfix-probe.mjs";

test("sum of a non-empty list adds its values", () => {
  assert.equal(sum([2, 3]), 5);
});

test("sum of an empty list is zero", () => {
  assert.equal(sum([]), 0);
});
