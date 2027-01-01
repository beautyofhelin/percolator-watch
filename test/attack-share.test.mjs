import test from "node:test";
import assert from "node:assert/strict";
import { CHALLENGES, defaultParams } from "../src/attack-model.js";
import { encodeAttack, decodeAttack, extractAttackToken } from "../src/attack-share.js";

test("encodeAttack and decodeAttack round-trip every challenge starter cleanly", () => {
  for (const ch of CHALLENGES) {
    const steps = ch.starter.map((s) => ({
      ix: s.ix,
      params: Object.assign(defaultParams(s.ix), s.params || {}),
    }));
    const hash = encodeAttack({ mode: "challenge", challengeId: ch.id, scenario: ch.scenario, steps });
    assert.ok(hash.startsWith("#break-vault&attack="));
    const dec = decodeAttack(hash);
    assert.equal(dec.ok, true, "failed on " + ch.id + ": " + dec.error);
    assert.equal(dec.mode, "challenge");
    assert.equal(dec.challengeId, ch.id);
    assert.equal(dec.scenario, ch.scenario);
    assert.deepEqual(dec.steps, steps);
  }
});

test("encodeAttack and decodeAttack round-trip sandbox attacks including ALL and ? delimiter", () => {
  const steps = [
    { ix: "withdraw", params: { signer: "you", portfolio: "you", amount: "all" } },
    { ix: "deposit", params: { signer: "you", portfolio: "alice", amount: 250 } },
  ];
  const hash = encodeAttack({ mode: "sandbox", scenario: "collateral", steps });
  const dec1 = decodeAttack(hash);
  assert.equal(dec1.ok, true);
  assert.equal(dec1.mode, "sandbox");
  assert.equal(dec1.scenario, "collateral");
  assert.deepEqual(dec1.steps, steps);

  const qHash = hash.replace("&attack=", "?attack=");
  assert.ok(extractAttackToken(qHash));
  const dec2 = decodeAttack(qHash);
  assert.equal(dec2.ok, true);
  assert.deepEqual(dec2.steps, steps);
});

test("decodeAttack rejects malformed, oversized, unknown, and out-of-range links gracefully", () => {
  const badCases = [
    "",
    "#break-vault",
    "#break-vault&attack=",
    "#break-vault&attack=%%%bad%%%",
    "#break-vault&attack=not-valid-base64!!!",
    "#break-vault&attack=" + "A".repeat(5000),
    "#break-vault&attack=" + Buffer.from("{bad json").toString("base64url"),
    "#break-vault&attack=" + Buffer.from(JSON.stringify({ v: 99, m: "c", c: "c1", s: [] })).toString("base64url"),
    "#break-vault&attack=" + Buffer.from(JSON.stringify({ v: 1, m: "x", c: "c1", s: [] })).toString("base64url"),
    "#break-vault&attack=" + Buffer.from(JSON.stringify({ v: 1, m: "c", c: "no-such-challenge", s: [] })).toString("base64url"),
    "#break-vault&attack=" + Buffer.from(JSON.stringify({ v: 1, m: "s", sc: "no-such-scenario", s: [] })).toString("base64url"),
    "#break-vault&attack=" + Buffer.from(JSON.stringify({ v: 1, m: "s", sc: "collateral", s: [["fakeIx"]] })).toString("base64url"),
    // Instruction from governance in collateral scenario
    "#break-vault&attack=" + Buffer.from(JSON.stringify({ v: 1, m: "s", sc: "collateral", s: [["propose"]] })).toString("base64url"),
    // Unknown parameter
    "#break-vault&attack=" + Buffer.from(JSON.stringify({ v: 1, m: "s", sc: "collateral", s: [["deposit", { bogus: 1 }]] })).toString("base64url"),
    // Invalid actor
    "#break-vault&attack=" + Buffer.from(JSON.stringify({ v: 1, m: "s", sc: "collateral", s: [["withdraw", { signer: "mallory" }]] })).toString("base64url"),
    // Negative number
    "#break-vault&attack=" + Buffer.from(JSON.stringify({ v: 1, m: "s", sc: "collateral", s: [["deposit", { amount: -5 }]] })).toString("base64url"),
    // "all" where not allowed
    "#break-vault&attack=" + Buffer.from(JSON.stringify({ v: 1, m: "s", sc: "collateral", s: [["deposit", { amount: "all" }]] })).toString("base64url"),
    // Too many steps
    "#break-vault&attack=" + Buffer.from(JSON.stringify({ v: 1, m: "s", sc: "collateral", s: Array(45).fill(["deposit"]) })).toString("base64url"),
  ];

  for (const bad of badCases) {
    const res = decodeAttack(bad);
    assert.equal(res.ok, false, "should reject: " + bad.slice(0, 60));
    assert.ok(typeof res.error === "string" && res.error.length > 0);
  }
});
