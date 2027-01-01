import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_RATE_E6,
  MAX_VIRT_BIDS,
  U64_MAX,
  initReward,
  fundVault,
  setMarketOver,
  startEpoch,
  submitBid,
  settleEpoch,
  claimQuote,
  warpToEndSlot,
  advanceSlot,
  getActiveEpoch,
  evaluateAuditPromises,
} from "../src/reward-auction.js";

// Independent oracle written from the Audit definitions, not from the port.
const SCALE = 1_000_000n;
function oStart({ held, pending, over, minBatch, rate }) {
  if (held < pending) return { ok: false, err: "underflow" };
  const total = held - pending;
  if (!(total > 0n && (total >= minBatch || over))) return { ok: false, err: "belowMinBatch" };
  const dust = over && (total < minBatch || total === 1n);
  const cap = dust || rate < 250000n ? total : (MAX_VIRT_BIDS * SCALE) / rate;
  const pot = total < cap ? total : cap;
  if (!(pot > 0n)) return { ok: false, err: "invalidParams" };
  const virtBids = dust ? 0n : (pot * rate + 999999n) / SCALE;
  return { ok: true, total, dust, pot, virtBids };
}
function oPaid(pot, total, virt) {
  if (total === 0n) return 0n;
  return (pot * total) / (total + virt);
}
function oShare(pot, bid, total, virt) {
  if (total === 0n) return 0n;
  return (pot * bid) / (total + virt);
}
function oNextRate(pot, virt, total, rate, minRate) {
  const cap2 = (2n * rate < MAX_RATE_E6 ? 2n * rate : MAX_RATE_E6);
  if (virt <= total && 0n < total && 0n < pot) {
    const cleared = (total * SCALE) / pot;
    const f = minRate > cleared ? minRate : cleared;
    return f < cap2 ? f : cap2;
  }
  if (0n < total && (virt + 3n) / 4n <= total) {
    if (rate < minRate) return minRate;
    return rate < MAX_RATE_E6 ? rate : MAX_RATE_E6;
  }
  return rate / 2n > minRate ? rate / 2n : minRate;
}

function rng(seed) {
  let x = seed >>> 0;
  return () => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
function randBig(r, max) {
  // Mix small, medium and huge magnitudes.
  const m = r();
  if (m < 0.45) return BigInt(Math.floor(r() * 20));
  if (m < 0.8) return BigInt(Math.floor(r() * 100000));
  const hi = max > 10n ** 18n ? 10n ** 18n : max;
  return (BigInt(Math.floor(r() * 1e9)) * BigInt(Math.floor(r() * 1e9))) % (hi + 1n);
}

test("property: thousands of random reward sequences match the Audit definitions and keep every promised invariant", () => {
  const RUNS = 3000;
  let epochsStarted = 0;
  let epochsSettled = 0;
  let claimsMade = 0;
  let refusedStarts = 0;
  const branches = new Map();
  const failures = [];

  for (let seed = 1; seed <= RUNS; seed++) {
    const r = rng(seed * 2654435761);
    const minRate = 1n + randBig(r, 10n ** 12n) % MAX_RATE_E6;
    const rate = minRate + (randBig(r, MAX_RATE_E6) % (MAX_RATE_E6 - minRate + 1n));
    const minBatch = 1n + randBig(r, 4611686018427n) % 4611686018427n;
    const epochSlots = 32n + BigInt(Math.floor(r() * (216000 - 32)));
    const init = initReward({ epochSlots, minBatch, rate, minRate }, {
      initialVault: randBig(r, 10n ** 15n),
      over: r() < 0.2,
      slot: 1000n,
    });
    assert.equal(init.ok, true, "valid params must init");
    let st = init.state;
    const names = ["Alice", "Bob", "Carol", "Dave", "Erin"];
    const steps = 12 + Math.floor(r() * 40);

    for (let k = 0; k < steps; k++) {
      const action = r();
      if (action < 0.15) {
        const f = fundVault(st, 1n + randBig(r, 10n ** 14n));
        if (f.ok) st = f.state;
      } else if (action < 0.2) {
        st = setMarketOver(st, r() < 0.5).state;
      } else if (action < 0.42) {
        const before = st;
        const res = startEpoch(st);
        const active = getActiveEpoch(before);
        const oracle = active ? { ok: false, err: "epochActive" } : oStart({
          held: before.vault.held,
          pending: before.config.pendingClaims,
          over: before.market.over,
          minBatch,
          rate: before.config.rate,
        });
        if (oracle.ok !== res.ok) {
          failures.push({ seed, k, what: "start ok mismatch", oracle, got: res.ok, err: res.err && res.err.code });
        } else if (res.ok) {
          epochsStarted++;
          if (res.plan.pot !== oracle.pot || res.plan.virtBids !== oracle.virtBids || res.plan.dust !== oracle.dust) {
            failures.push({ seed, k, what: "start values", oracle: { pot: String(oracle.pot), virt: String(oracle.virtBids), dust: oracle.dust }, got: { pot: String(res.plan.pot), virt: String(res.plan.virtBids), dust: res.plan.dust } });
          }
          if (res.plan.virtBids > MAX_VIRT_BIDS) failures.push({ seed, k, what: "virtBids > MAX_VIRT_BIDS" });
          if (res.plan.endSlot !== before.market.slot + epochSlots) failures.push({ seed, k, what: "endSlot" });
        } else {
          refusedStarts++;
        }
        st = res.state;
      } else if (action < 0.70) {
        const active = getActiveEpoch(st);
        const amount = r() < 0.08 ? 0n : 1n + randBig(r, 10n ** 15n);
        const res = submitBid(st, { bidder: pick(r, names), amount });
        const allowed = !!active && amount > 0n && st.market.slot < active.endSlot &&
          active.totalBids + amount <= U64_MAX && active.totalBids + amount + active.virtBids <= U64_MAX;
        if (allowed !== res.ok) failures.push({ seed, k, what: "bid ok mismatch", allowed, got: res.ok });
        if (res.ok) {
          const ep = getActiveEpoch(res.state);
          if (ep.totalBids !== active.totalBids + amount) failures.push({ seed, k, what: "bid total" });
        }
        st = res.state;
      } else if (action < 0.80) {
        const active = getActiveEpoch(st);
        if (active && r() < 0.7) st = warpToEndSlot(st).state;
        else st = advanceSlot(st, 1n + BigInt(Math.floor(r() * 50000))).state;
      } else if (action < 0.9) {
        const active = getActiveEpoch(st);
        const res = settleEpoch(st);
        const allowed = !!active && st.market.slot >= active.endSlot;
        if (allowed !== res.ok) failures.push({ seed, k, what: "settle ok mismatch", allowed, got: res.ok });
        if (res.ok) {
          epochsSettled++;
          const wantPaid = oPaid(active.pot, active.totalBids, active.virtBids);
          const wantRate = oNextRate(active.pot, active.virtBids, active.totalBids, st.config.rate, minRate);
          branches.set(res.plan.rateInfo.branch, (branches.get(res.plan.rateInfo.branch) || 0) + 1);
          if (res.plan.paid !== wantPaid) failures.push({ seed, k, what: "paid", want: String(wantPaid), got: String(res.plan.paid) });
          if (res.plan.rate !== wantRate) failures.push({ seed, k, what: "nextRate", want: String(wantRate), got: String(res.plan.rate), pot: String(active.pot), virt: String(active.virtBids), total: String(active.totalBids), rate: String(st.config.rate) });
          if (res.state.config.pendingClaims !== st.config.pendingClaims + wantPaid) failures.push({ seed, k, what: "pending after settle" });
          if (wantPaid > active.pot) failures.push({ seed, k, what: "paid > pot" });
          if (!(minRate <= wantRate && wantRate <= MAX_RATE_E6)) failures.push({ seed, k, what: "rate bounds" });
          if (wantRate > 2n * st.config.rate) failures.push({ seed, k, what: "rate more than doubled" });
          if (res.state.vault.escrow !== 0n) failures.push({ seed, k, what: "escrow not emptied" });
        }
        st = res.state;
      } else {
        const settled = st.epochs.filter((e) => e.settled && e.receipts.some((x) => !x.claimed));
        if (settled.length && r() < 0.85) {
          const ep = pick(r, settled);
          const rc = pick(r, ep.receipts.filter((x) => !x.claimed));
          const res = claimQuote(st, { epochId: ep.epochId, bidder: rc.bidder });
          if (!res.ok) failures.push({ seed, k, what: "claim refused", err: res.err && res.err.code });
          else {
            claimsMade++;
            const want = oShare(ep.pot, rc.amount, ep.totalBids, ep.virtBids);
            if (res.plan.pay !== want) failures.push({ seed, k, what: "claim pay", want: String(want), got: String(res.plan.pay) });
            if (res.state.config.pendingClaims !== st.config.pendingClaims - want) failures.push({ seed, k, what: "pending after claim" });
            if (res.state.vault.held !== st.vault.held - want) failures.push({ seed, k, what: "vault after claim" });
          }
          st = res.state;
        }
      }

      // Invariants after every step.
      if (st.config.pendingClaims + st.config.activeQuote > st.vault.held) failures.push({ seed, k, what: "VaultCoversDebts" });
      if (!(st.config.minRate <= st.config.rate && st.config.rate <= MAX_RATE_E6)) failures.push({ seed, k, what: "RateStaysInBounds" });
      const act = getActiveEpoch(st);
      if (act && act.totalBids > st.vault.escrow) failures.push({ seed, k, what: "EscrowHoldsBids" });
      for (const p of evaluateAuditPromises(st)) {
        if (p.status === "fail") failures.push({ seed, k, what: "audit " + p.title, witness: p.witness });
      }
      if (failures.length > 12) break;
    }
    if (failures.length > 12) break;
  }

  console.log(JSON.stringify({
    runs: RUNS, epochsStarted, epochsSettled, claimsMade, refusedStarts,
    branches: Object.fromEntries(branches), failures: failures.length,
  }));
  assert.deepEqual(failures.slice(0, 5), []);
  assert.ok(epochsStarted > 1000 && epochsSettled > 1000 && claimsMade > 500, "sequences must exercise every step");
  for (const b of ["cleared", "cleared-capped-2x", "hold", "halved"]) {
    assert.ok((branches.get(b) || 0) > 0, "rate branch " + b + " must be reached");
  }
});
