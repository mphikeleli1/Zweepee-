import test from "node:test";
import assert from "node:assert/strict";
import { hashActionPayload } from "../src/core/canonicalHash.js";

test("canonical payload hash ignores object insertion order, including nested objects", async () => {
  const first = { z: 1, nested: { b: 2, a: 3 }, list: [{ y: 4, x: 5 }] };
  const second = { list: [{ x: 5, y: 4 }], nested: { a: 3, b: 2 }, z: 1 };
  assert.equal(await hashActionPayload(first), await hashActionPayload(second));
});

test("canonical payload hash preserves array order", async () => {
  assert.notEqual(await hashActionPayload({ values: [1, 2] }), await hashActionPayload({ values: [2, 1] }));
});

test("canonical payload hash distinguishes different values", async () => {
  assert.notEqual(await hashActionPayload({ amount: 10 }), await hashActionPayload({ amount: 11 }));
});
