import test from "node:test";
import assert from "node:assert/strict";
import {
  PINNED_COMMIT,
  ONE_ATOM_PRESET_ENABLED,
  MAX_RATE_E6,
  MAX_VIRT_BIDS,
  MIN_EPOCH_SLOTS,
  MAX_EPOCH_SLOTS,
  MAX_MIN_BATCH,
  U64_MAX,
  ERR,
  leanUrl,
  validateInitParams,
  computeStartPlan,
  computeNextRate,
  computeSettlePlan,
  computeClaimPlan,
  initReward,
  fundVault,
  setMarketOver,
  warpToEndSlot,
  startEpoch,
  submitBid,
  settleEpoch,
  claimQuote,
  claimAllSettled,
  getUnallocatedQuote,
  getEpochShareSummary,
  evaluateAuditPromises,
  getVisiblePresets,
  getPresetById,
} from "../src/reward-auction.js";

test("InitReward validation matches InitReward.lean#L92-L94 bounds", () => {
  assert.equal(
    validateInitParams({ epochSlots: MIN_EPOCH_SLOTS, minBatch: 1n, rate: 1n, minRate: 1n }).ok,
    true
  );
  assert.equal(
    validateInitParams({ epochSlots: MAX_EPOCH_SLOTS, minBatch: MAX_MIN_BATCH, rate: MAX_RATE_E6, minRate: MAX_RATE_E6 }).ok,
    true
  );
  assert.equal(
    validateInitParams({ epochSlots: 31n, minBatch: 1n, rate: 100n, minRate: 100n }).ok,
    false
  );
  assert.equal(
    validateInitParams({ epochSlots: 216_001n, minBatch: 1n, rate: 100n, minRate: 100n }).ok,
    false
  );
  assert.equal(
    validateInitParams({ epochSlots: 100n, minBatch: 0n, rate: 100n, minRate: 100n }).ok,
    false
  );
  assert.equal(
    validateInitParams({ epochSlots: 100n, minBatch: MAX_MIN_BATCH + 1n, rate: 100n, minRate: 100n }).ok,
    false
  );
  assert.equal(
    validateInitParams({ epochSlots: 100n, minBatch: 10n, rate: 99n, minRate: 100n }).ok,
    false
  );
  assert.equal(
    validateInitParams({ epochSlots: 100n, minBatch: 10n, rate: MAX_RATE_E6 + 1n, minRate: 1n }).ok,
    false
  );
});

test("StartEpoch ceiling vs exact division for virtBids (StartEpoch.lean#L72-L73)", () => {
  // Exact division: pot=1000, rate=500_000 => 1000 * 500_000 / 1_000_000 = 500 exact
  const exact = computeStartPlan({
    held: 1000n, pending: 0n, over: false, minBatch: 100n,
    rate: 500_000n, slots: 100n, previous: 0n, slot: 500n,
  });
  assert.equal(exact.ok, true);
  assert.equal(exact.plan.pot, 1000n);
  assert.equal(exact.plan.virtBids, 500n);
  assert.equal(exact.plan.exactCeil, true);
  assert.equal(exact.plan.dust, false);

  // Non-exact division: pot=1001, rate=500_000 => 500.5 -> ceil = 501
  const ceiled = computeStartPlan({
    held: 1001n, pending: 0n, over: false, minBatch: 100n,
    rate: 500_000n, slots: 100n, previous: 0n, slot: 500n,
  });
  assert.equal(ceiled.ok, true);
  assert.equal(ceiled.plan.floor, 500n);
  assert.equal(ceiled.plan.virtBids, 501n);
  assert.equal(ceiled.plan.exactCeil, false);

  // Tiny pot with tiny rate: pot=1, rate=1 => floor=0, exact=false -> virtBids=1
  const tiny = computeStartPlan({
    held: 1n, pending: 0n, over: false, minBatch: 1n,
    rate: 1n, slots: 32n, previous: 0n, slot: 100n,
  });
  assert.equal(tiny.ok, true);
  assert.equal(tiny.plan.virtBids, 1n);
});

test("StartEpoch dust rule (#499) and MAX_VIRT_BIDS pot cap (StartEpoch.lean#L67-L70)", () => {
  // Live market below minBatch is refused
  const refused = computeStartPlan({
    held: 999n, pending: 0n, over: false, minBatch: 1000n,
    rate: 1_000_000n, slots: 32n, previous: 0n, slot: 0n,
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.err, ERR.belowMinBatch);

  // Over market below minBatch => dust=true, virtBids=0
  const overDust = computeStartPlan({
    held: 999n, pending: 0n, over: true, minBatch: 1000n,
    rate: 1_000_000n, slots: 32n, previous: 0n, slot: 0n,
  });
  assert.equal(overDust.ok, true);
  assert.equal(overDust.plan.dust, true);
  assert.equal(overDust.plan.pot, 999n);
  assert.equal(overDust.plan.virtBids, 0n);

  // Over market with total == 1 even when minBatch == 1 => dust=true, virtBids=0
  const overOne = computeStartPlan({
    held: 1n, pending: 0n, over: true, minBatch: 1n,
    rate: 10_000n, slots: 32n, previous: 0n, slot: 0n,
  });
  assert.equal(overOne.ok, true);
  assert.equal(overOne.plan.dust, true);
  assert.equal(overOne.plan.virtBids, 0n);

  // Over market with total >= minBatch and total > 1 => NOT dust (keeps reserve!)
  const overNormal = computeStartPlan({
    held: 1000n, pending: 0n, over: true, minBatch: 1000n,
    rate: 1_000_000n, slots: 32n, previous: 0n, slot: 0n,
  });
  assert.equal(overNormal.ok, true);
  assert.equal(overNormal.plan.dust, false);
  assert.equal(overNormal.plan.virtBids, 1000n);

  // Pot cap when rate >= 250_000: cap = floor(MAX_VIRT_BIDS * 1_000_000 / rate)
  const highRate = 500_000_000_000n; // 5e11
  const expectedCap = (MAX_VIRT_BIDS * 1_000_000n) / highRate; // 9_223_372_036_854n
  const capped = computeStartPlan({
    held: expectedCap + 500_000n, pending: 0n, over: false, minBatch: 100n,
    rate: highRate, slots: 32n, previous: 0n, slot: 0n,
  });
  assert.equal(capped.ok, true);
  assert.equal(capped.plan.cappedByMaxVirt, true);
  assert.equal(capped.plan.pot, expectedCap);
  assert.ok(capped.plan.virtBids <= MAX_VIRT_BIDS);
});

test("SettleEpoch nextRate covers 2x cap, clearing rate, quarter-ceil hold, and halving edges", () => {
  // 1) Clearing rate within 2x cap: pot=10_000, virtBids=5_000, total=7_500, rate=500_000
  // cleared = floor(7_500 * 1e6 / 10_000) = 750_000 <= cap (1_000_000)
  const r1 = computeNextRate({ pot: 10_000n, virtBids: 5_000n, total: 7_500n, rate: 500_000n, minRate: 100_000n });
  assert.equal(r1.nextRate, 750_000n);
  assert.equal(r1.branch, "cleared");

  // 2) Clearing rate above 2x cap: total=15_000 -> cleared=1_500_000 > cap=1_000_000
  const r2 = computeNextRate({ pot: 10_000n, virtBids: 5_000n, total: 15_000n, rate: 500_000n, minRate: 100_000n });
  assert.equal(r2.nextRate, 1_000_000n);
  assert.equal(r2.branch, "cleared-capped-2x");

  // 3) Quarter-ceil boundary: virtBids=5 => ceil(5/4) = 2
  // total=2 holds rate; total=1 halves rate
  const hold5 = computeNextRate({ pot: 100n, virtBids: 5n, total: 2n, rate: 50_000n, minRate: 10_000n });
  assert.equal(hold5.quarterCeil, 2n);
  assert.equal(hold5.nextRate, 50_000n);
  assert.equal(hold5.branch, "hold");

  const halve5 = computeNextRate({ pot: 100n, virtBids: 5n, total: 1n, rate: 50_000n, minRate: 10_000n });
  assert.equal(halve5.nextRate, 25_000n);
  assert.equal(halve5.branch, "halved");

  // 4) Quarter-ceil boundary: virtBids=8 => ceil(8/4) = 2; virtBids=9 => ceil(9/4) = 3
  assert.equal(computeNextRate({ pot: 100n, virtBids: 8n, total: 2n, rate: 50_000n, minRate: 10_000n }).branch, "hold");
  assert.equal(computeNextRate({ pot: 100n, virtBids: 9n, total: 2n, rate: 50_000n, minRate: 10_000n }).branch, "halved");
  assert.equal(computeNextRate({ pot: 100n, virtBids: 9n, total: 3n, rate: 50_000n, minRate: 10_000n }).branch, "hold");

  // 5) Halving clamped at minRate (and odd rate floor division: 15 / 2 = 7)
  const floorClamp = computeNextRate({ pot: 100n, virtBids: 100n, total: 0n, rate: 15n, minRate: 10n });
  assert.equal(floorClamp.nextRate, 10n);
  assert.equal(floorClamp.branch, "halved-at-floor");

  // 6) Overflow guard total / pot >= 1_000_000 hits cap without overflow
  const huge = computeNextRate({ pot: 10n, virtBids: 10_000_000n, total: 20_000_000n, rate: 600_000_000_000n, minRate: 1n });
  assert.equal(huge.nextRate, MAX_RATE_E6);
  assert.equal(huge.branch, "cleared-overflow-cap");
});

test("Multi-bidder floor rounding leaves dust within paid (ClaimsWithinPot / EveryShareIsPaid)", () => {
  // pot = 100, virtBids = 0 (dust sweep), 3 bidders each bid 1 => total = 3
  // paid = floor(100 * 3 / 3) = 100
  // each bidder gets floor(100 * 1 / 3) = 33; sum = 99; roundingDust = 1
  let { state } = initReward(
    { epochSlots: 32n, minBatch: 1000n, rate: 1_000_000n, minRate: 100_000n },
    { initialVault: 100n, over: true, slot: 100n }
  );
  state = startEpoch(state).state;
  state = submitBid(state, { bidder: "Alice", amount: 1n }).state;
  state = submitBid(state, { bidder: "Bob", amount: 1n }).state;
  state = submitBid(state, { bidder: "Carol", amount: 1n }).state;
  state = warpToEndSlot(state).state;
  const settled = settleEpoch(state);
  assert.equal(settled.ok, true);
  assert.equal(settled.plan.paid, 100n);
  state = settled.state;

  const summary = getEpochShareSummary(state.epochs[0]);
  assert.equal(summary.sumShares, 99n);
  assert.equal(summary.roundingDust, 1n);

  const claimed = claimAllSettled(state);
  assert.equal(claimed.claimedCount, 3);
  assert.equal(claimed.totalPaid, 99n);
  assert.equal(claimed.state.config.pendingClaims, 1n);
  assert.equal(claimed.state.vault.held, 1n);

  const promises = evaluateAuditPromises(claimed.state);
  for (const p of promises) {
    assert.notEqual(p.status, "fail", `Audit promise ${p.id} should pass`);
  }
});

test("SubmitBid and SettleEpoch reject out-of-window calls with exact Lean errors", () => {
  let { state } = initReward(
    { epochSlots: 64n, minBatch: 100n, rate: 500_000n, minRate: 100_000n },
    { initialVault: 1000n, over: false, slot: 200n }
  );
  state = startEpoch(state).state;
  // Early settle fails with epochNotEnded
  const earlySettle = settleEpoch(state);
  assert.equal(earlySettle.ok, false);
  assert.equal(earlySettle.err, ERR.epochNotEnded);

  // Zero bid fails with invalidParams
  const zeroBid = submitBid(state, { bidder: "Alice", amount: 0n });
  assert.equal(zeroBid.ok, false);
  assert.equal(zeroBid.err, ERR.invalidParams);

  // Bid after endSlot fails with epochClosed
  state = warpToEndSlot(state).state;
  const lateBid = submitBid(state, { bidder: "Alice", amount: 10n });
  assert.equal(lateBid.ok, false);
  assert.equal(lateBid.err, ERR.epochClosed);
});

test("One-atom pot preset is hidden behind ONE_ATOM_PRESET_ENABLED = false and reproduces the finding", () => {
  assert.equal(ONE_ATOM_PRESET_ENABLED, false);
  assert.equal(
    getVisiblePresets().some((p) => p.id === "one-atom-pot"),
    false,
    "one-atom-pot preset must be hidden while flag is false"
  );

  const preset = getPresetById("one-atom-pot");
  assert.ok(preset, "one-atom-pot preset definition exists in code");

  let { state } = initReward(preset.params, {
    initialVault: preset.initialVault,
    over: preset.over,
    slot: 1000n,
  });

  // StartEpoch on live market with minBatch=1, total=1
  const s1 = startEpoch(state);
  assert.equal(s1.ok, true);
  assert.equal(s1.plan.dust, false);
  assert.equal(s1.plan.pot, 1n);
  assert.equal(s1.plan.virtBids, 1n);
  state = s1.state;

  // Submit 1 target atom bid
  const b1 = submitBid(state, preset.scriptedBids[0]);
  assert.equal(b1.ok, true);
  state = warpToEndSlot(b1.state).state;

  // SettleEpoch: bid burned, paid=0, rate doubles 10_000 -> 20_000, same 1 quote atom still unallocated
  const st1 = settleEpoch(state);
  assert.equal(st1.ok, true);
  assert.equal(st1.plan.paid, 0n);
  assert.equal(st1.plan.burned, 1n);
  assert.equal(st1.plan.pending, 0n);
  assert.equal(st1.plan.rate, 20_000n);
  state = st1.state;

  assert.equal(getUnallocatedQuote(state), 1n);
  // Bidder claims 0
  const cl1 = claimQuote(state, { epochId: 1n, bidder: "Alice" });
  assert.equal(cl1.ok, true);
  assert.equal(cl1.plan.pay, 0n);
  state = cl1.state;

  // Same 1 quote atom can immediately start Epoch #2!
  const s2 = startEpoch(state);
  assert.equal(s2.ok, true);
  assert.equal(s2.plan.epochId, 2n);
  assert.equal(s2.plan.pot, 1n);
  assert.equal(s2.plan.virtBids, 1n);
});

test("leanUrl pins links to dcb141e039f59856d5ee39aa7a12546f18e4e0a9", () => {
  const url = leanUrl("Percolator/Reward/Impl/StartEpoch.lean", 68, 73);
  assert.equal(
    url,
    `https://github.com/aeyakovenko/percolator-lean/blob/${PINNED_COMMIT}/Percolator/Reward/Impl/StartEpoch.lean#L68-L73`
  );
});
