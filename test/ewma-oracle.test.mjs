import test from "node:test";
import assert from "node:assert/strict";
import {
  BPS_DEN,
  MAX_PRICE,
  PREM_ZERO,
  SLOTS_PER_8H,
  DEFAULT_PARAMS,
  PRESETS,
  evBudgetOkU64,
  initPlan,
  fundingTop,
  fundingSpeed,
  premFromBps,
  premiumAt,
  stepTowardU64,
  clampToBand,
  crankPlan,
  runScenario,
  usdToE6,
  ERRORS,
  verifyLeanInvariants,
} from "../src/ewma-oracle.js";

test("evBudgetOkU64 matches Ewma.lean:46-51 integer inequality", () => {
  // Default params: maxMove=500, maxFund=600, decay=60, tradeFee=10, horizon=150
  // effRate = 600
  // lhs = 2 * 600 * 60 * (150 + 72000) = 72000 * 72150 = 5_194_800_000
  // rhs = 10 * 72000 * 150 = 108_000_000 -> FAILS if tradeFee=10, decay=60, horizon=150!
  const check1 = evBudgetOkU64(500, 600, 60, 10, 150);
  assert.equal(check1.effRate, 600n);
  assert.equal(check1.lhs, 2n * 600n * 60n * (150n + SLOTS_PER_8H));
  assert.equal(check1.rhs, 10n * SLOTS_PER_8H * 150n);
  assert.equal(check1.ok, false);

  // Passing budget: maxMove=50, maxFund=100, decay=10, tradeFee=30, horizon=50000
  // lhs = 2 * 100 * 10 * 122000 = 244_000_000
  // rhs = 30 * 72000 * 50000 = 108_000_000_000 -> PASSES!
  const check2 = evBudgetOkU64(50, 100, 10, 30, 50_000);
  assert.equal(check2.ok, true);
  assert.ok(check2.maxAllowedDecay >= 10n);
});

test("initPlan enforces after-hours band <= (IM - MM) * 10000 / (10000 + MM) and EV <= 0", () => {
  const valid = initPlan(
    { feedKind: 1, band: 400, maxAge: 60, maxConf: 100, horizon: 50_000, maxDrift: 120 },
    { mark: usdToE6(100), maxMove: 50, imBps: 1000, mmBps: 500, tradeFee: 30, maxFund: 100, decay: 10 }
  );
  assert.equal(valid.ok, true);
  assert.equal(valid.bandMaxBps, 476n); // floor(500 * 10000 / 10500)

  const bandTooWide = initPlan(
    { feedKind: 1, band: 477, maxAge: 60, maxConf: 100, horizon: 50_000, maxDrift: 120 },
    { mark: usdToE6(100), maxMove: 50, imBps: 1000, mmBps: 500, tradeFee: 30, maxFund: 100, decay: 10 }
  );
  assert.equal(bandTooWide.ok, false);
  assert.equal(bandTooWide.failedRule.id, "after-hours-band");
  assert.equal(bandTooWide.error.name, "PErr.invalidParams");

  const badBudget = initPlan(
    { feedKind: 1, band: 400, maxAge: 60, maxConf: 100, horizon: 100, maxDrift: 120 },
    { mark: usdToE6(100), maxMove: 500, imBps: 1000, mmBps: 500, tradeFee: 5, maxFund: 600, decay: 60 }
  );
  assert.equal(badBudget.ok, false);
  assert.equal(badBudget.failedRule.id, "ev-budget");
  assert.equal(badBudget.error.name, "EErr.badFeeBudget");
});

test("stepTowardU64 snaps when empty and clamps to maxStep when open positions exist", () => {
  assert.equal(stepTowardU64(100_000_000n, 70_000_000n, 5_000_000n, true), 70_000_000n);
  assert.equal(stepTowardU64(100_000_000n, 70_000_000n, 5_000_000n, false), 95_000_000n);
  assert.equal(stepTowardU64(100_000_000n, 130_000_000n, 5_000_000n, false), 105_000_000n);
  assert.equal(stepTowardU64(100_000_000n, 102_000_000n, 5_000_000n, false), 102_000_000n);
});

test("clampToBand keeps mark inside [lastLive - d, lastLive + d] and never pulls an already-outside mark back", () => {
  assert.equal(clampToBand(100_000_000n, 108_000_000n, 100_000_000n, 5_000_000n, true), 105_000_000n);
  // Already above hi: stays where it is
  assert.equal(clampToBand(107_000_000n, 108_000_000n, 100_000_000n, 5_000_000n, true), 107_000_000n);
  // Floor at BPS_DEN ($0.01)
  assert.equal(clampToBand(12_000n, 5_000n, 12_000n, 10_000n, false), BPS_DEN);
});

test("crankPlan enforces half-step on consecutive slot (dt=1) and full step on dt>=2", () => {
  const base = {
    cfg: { lastLive: 100_000_000n, liveSlot: 100n, maxDrift: 100n, decay: 50n, horizon: 100n, maxConf: 100n, maxAge: 60n, band: 400n },
    mkt: { mark: 100_000_000n, lastSlot: 100n, maxMove: 500n, empty: false, premium: PREM_ZERO },
    feed: { fresh: true, price: 80_000_000n, conf: 0n },
  };
  const next1 = crankPlan({ ...base, slot: 101n });
  assert.equal(next1.ok, true);
  assert.equal(next1.trace.halfStep, true);
  assert.equal(next1.out.mark, 97_500_000n); // 2.5% down

  const next2 = crankPlan({ ...base, slot: 102n });
  assert.equal(next2.ok, true);
  assert.equal(next2.trace.halfStep, false);
  assert.equal(next2.out.mark, 95_000_000n); // 5.0% down
});

test("UnderAPenny (#497) refuses cranks at $0.01 once lastLive <= $0.01 and feed < $0.01", () => {
  const res = crankPlan({
    cfg: { lastLive: BPS_DEN, liveSlot: 100n, maxDrift: 100n, decay: 50n, horizon: 100n, maxConf: 100n, maxAge: 60n, band: 400n },
    mkt: { mark: BPS_DEN, lastSlot: 100n, maxMove: 500n, empty: false, premium: PREM_ZERO },
    slot: 102n,
    feed: { fresh: true, price: 7_000n, conf: 0n },
  });
  assert.equal(res.ok, false);
  assert.equal(res.reasonCode, "UNDER_A_PENNY");
  assert.equal(res.error.name, "OErr.feedStale");
});

test("Issue #519: fresh price below $0.000001 fails quoteOf with PErr.invalidParams before crankPlan", () => {
  const res = crankPlan({
    cfg: { lastLive: 10_500n, liveSlot: 100n, maxDrift: 100n, decay: 50n, horizon: 100n, maxConf: 100n, maxAge: 60n, band: 400n },
    mkt: { mark: 10_500n, lastSlot: 100n, maxMove: 500n, empty: false, premium: PREM_ZERO },
    slot: 102n,
    feed: { fresh: true, price: 0n, conf: 0n, rawText: "0.00000065" },
  });
  assert.equal(res.ok, false);
  assert.equal(res.reasonCode, "QUOTE_FLOOR_ZERO");
  assert.equal(res.error.name, "PErr.invalidParams");
});

test("C-1 guard refuses outage drift when drift == mark so lastOracleSlot cannot stay fresh forever", () => {
  // Mark is already at upper band edge (104.00 with lastLive=100.00, band=400 bps) and premium is positive
  const res = crankPlan({
    cfg: { lastLive: 100_000_000n, liveSlot: 100n, maxDrift: 100n, decay: 50n, horizon: 100n, maxConf: 100n, maxAge: 60n, band: 400n },
    mkt: { mark: 104_000_000n, lastSlot: 110n, maxMove: 500n, empty: false, premium: premFromBps(300) },
    slot: 115n,
    feed: { fresh: false, price: 100_000_000n, conf: 0n },
  });
  assert.equal(res.ok, false);
  assert.equal(res.reasonCode, "C1_REPEAT_GUARD");
  assert.equal(res.error.name, "OErr.feedStale");
});

test("Funding.premiumAt decays linearly to PREM_ZERO over decaySlots", () => {
  const top = fundingTop(500, 500);
  const speed = fundingSpeed(50, top);
  const p0 = premFromBps(500);
  const pHalf = premiumAt(speed, p0, 100n, 125n);
  const pEnd = premiumAt(speed, p0, 100n, 150n);
  assert.equal(pHalf, premFromBps(250));
  assert.equal(pEnd, PREM_ZERO);
});

test("All 5 presets execute cleanly and demonstrate their documented Lean behaviors", () => {
  const byId = Object.fromEntries(PRESETS.map((p) => [p.id, runScenario(p)]));
  for (const [id, run] of Object.entries(byId)) {
    assert.equal(run.initCheck.ok, true, `Preset ${id} must pass Lean initPlan: ${run.initCheck.failedRule?.id}`);
  }

  // 1. Outage drift: must have drift steps AND at least one C-1 / maxDrift refusal AND live recovery
  assert.ok(byId["outage-drift"].summary.driftCount >= 3);
  assert.ok(byId["outage-drift"].summary.refusedCount >= 1);
  assert.ok(byId["outage-drift"].steps.some((s) => s.result?.reasonCode === "C1_REPEAT_GUARD" || s.result?.reasonCode === "MAX_DRIFT_EXCEEDED"));

  // 2. Flash crash: must have halfStep steps and converge to $105
  assert.ok(byId["flash-crash"].steps.some((s) => s.result?.trace?.halfStep === true));
  assert.equal(byId["flash-crash"].summary.finalMark, usdToE6(105));

  // 3. Penny trap: must hit UNDER_A_PENNY refusal
  assert.ok(byId["penny-trap"].steps.some((s) => s.result?.reasonCode === "UNDER_A_PENNY"));

  // 4. Below floor #519: must hit QUOTE_FLOOR_ZERO refusal
  assert.ok(byId["below-floor-519"].steps.some((s) => s.result?.reasonCode === "QUOTE_FLOOR_ZERO"));

  // 5. Wide confidence: must switch to drift on wide conf then recover to live
  assert.ok(byId["wide-confidence"].summary.driftCount >= 2);
  assert.equal(byId["wide-confidence"].summary.finalMark, usdToE6(47.2));
});

test("verifyLeanInvariants passes 6/6 on every built-in preset (both open and empty)", () => {
  for (const preset of PRESETS) {
    for (const emptyOverride of [false, true]) {
      const run = runScenario(preset, {}, [], { emptyOverride });
      const inv = verifyLeanInvariants(run);
      assert.equal(inv.allPassed, true, `Invariants failed on ${preset.id} (empty=${emptyOverride})`);
      assert.equal(inv.passedCount, 6);
    }
  }
});

test("Error codes match Percolator Lean definitions (Layout.lean, Formats.lean, Ewma.lean)", () => {
  assert.equal(ERRORS.INVALID_PARAMS.code, 103);
  assert.equal(ERRORS.FEED_STALE.code, 300);
  assert.equal(ERRORS.BAD_FEED_FORMAT.code, 304);
  assert.equal(ERRORS.BAD_FEE_BUDGET.code, 704);
});

test("crankPlan matches Lean UInt64 wrap when slot < liveSlot during outage drift", () => {
  const res = crankPlan({
    cfg: { lastLive: 100_000_000n, liveSlot: 2000n, maxDrift: 180n, decay: 150n, horizon: 7000n, maxConf: 100n, maxAge: 60n, band: 500n },
    mkt: { mark: 100_000_000n, lastSlot: 1000n, maxMove: 500n, empty: false, premium: premFromBps(500) },
    slot: 1010n,
    feed: { fresh: false, price: 100_000_000n, conf: 0n },
  });
  assert.equal(res.ok, false);
  assert.equal(res.error.name, "OErr.feedStale");
  assert.equal(res.error.code, 300);
  assert.equal(res.reasonCode, "MAX_DRIFT_EXCEEDED");
});

test("crankPlan and initPlan match Lean 4 #eval differential vectors", () => {
  // Outage drift exact value verified via lake env lean on Ewma.lean
  const r0 = crankPlan({
    cfg: { lastLive: 100_000_000n, liveSlot: 1000n, maxDrift: 180n, decay: 150n, horizon: 7000n, maxConf: 100n, maxAge: 60n, band: 5n },
    mkt: { mark: 100_000_000n, lastSlot: 1002n, maxMove: 500n, empty: false, premium: PREM_ZERO + 45_000_000_000n },
    slot: 1017n,
    feed: { fresh: false, price: 100_000_000n, conf: 100_000n },
  });
  assert.equal(r0.ok, true);
  assert.equal(r0.out.mark, 100_009_643n);
  assert.equal(r0.out.lastLive, 100_000_000n);
  assert.equal(r0.out.liveSlot, 1000n);

  // Bad feed kind returns OErr.badFeedFormat (304)
  const badKind = initPlan(
    { feedKind: 4, band: 400, maxAge: 60, maxConf: 100, horizon: 5000, maxDrift: 200 },
    { mark: 100_000_000n, maxMove: 500, imBps: 1000, mmBps: 500, tradeFee: 25, maxFund: 500, decay: 100 }
  );
  assert.equal(badKind.ok, false);
  assert.equal(badKind.error.code, 304);
});
