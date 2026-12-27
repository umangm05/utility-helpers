import test from "node:test";
import assert from "node:assert/strict";
import { sum } from "../prfix-probe.mjs";

test("sum of an empty list is zero", () => {
  assert.equal(sum([]), 0);
});
