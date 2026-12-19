import test from "node:test";
import assert from "node:assert/strict";
import { isCore3ActorEnabled } from "../src/core3/rollout.js";

test("Core 3 rollout requires an exact actor allowlist match",()=>{
  assert.equal(isCore3ActorEnabled("27820000000","27820000000"),true);
  assert.equal(isCore3ActorEnabled("27820000000","27820000001"),false);
  assert.equal(isCore3ActorEnabled("27820000000","27820000000,27820000001"),true);
});

test("Core 3 rollout rejects missing, wildcard and malformed allowlists",()=>{
  assert.equal(isCore3ActorEnabled("27820000000",undefined),false);
  assert.equal(isCore3ActorEnabled("27820000000","*"),false);
  assert.equal(isCore3ActorEnabled("27820000000","2782*"),false);
  assert.equal(isCore3ActorEnabled("","27820000000"),false);
});
