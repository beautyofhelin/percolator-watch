// Last Pot Desk: training cases built from the Lean rule for Reward op 1 (StartEpoch)
// in percolator-lean at commit be20f92b59 (includes #499).
//
// The pot is what the quote vault holds and nobody is owed: held - pendingClaims.
// over  = the market is not this reward's, or it is resolved, every gain is claimed
//         (totalPosPnl = 0) and the rewards are collected (rewardAccrued = 0).
// A StartEpoch is refused when the pot is empty, or when the pot is below the
// smallest batch and the market is not over.
// dust  = over and (pot < smallest batch or pot = 1): sold with no reserve price.
// Otherwise the epoch opens with a reserve price.
// Before #499, "over" did not require every gain to be claimed.

export const LEAN_COMMIT = "be20f92b59";
const PIN = "https://github.com/aeyakovenko/percolator-lean/blob/" + LEAN_COMMIT;
export const LEAN_LINKS = {
  rule: { label: "StartEpoch: no sale without a reserve price too early", url: PIN + "/Percolator/Reward/Audit/StartEpoch.lean#L22" },
  wait: { label: "StartEpoch: a small last pot can wait", url: PIN + "/Percolator/Reward/Audit/StartEpoch.lean#L27" },
  over: { label: "Call.over", url: PIN + "/Percolator/Reward/Audit/StartEpoch.lean#L56" },
  dust: { label: "Call.dust", url: PIN + "/Percolator/Reward/Audit/StartEpoch.lean#L65" },
  reserve: { label: "Call.virtBids (the reserve bid)", url: PIN + "/Percolator/Reward/Audit/StartEpoch.lean#L74" },
  promise: { label: "NoReserveOnlyWhenOver", url: PIN + "/Percolator/Reward/Audit/StartEpoch.lean#L137" },
  proof: { label: "Proof: noReserveOnlyWhenOver", url: PIN + "/Percolator/Reward/Proofs/StartEpochPromises.lean#L553" },
  market: { label: "Market read: over", url: PIN + "/Percolator/Reward/Impl/Market.lean#L42" },
  test: { label: "Test: small last pot of a market that is gone", url: PIN + "/svm-runner/src/core_reward_tests.rs#L174" },
};

export const CALL_LABELS = {
  reserve: "Opens with a reserve price",
  "no-reserve": "Opens with no reserve price",
  waits: "Refused: the pot waits",
  unknown: "Unknown: a reading is missing",
};

const READINGS = ["held", "pending", "minBatch", "market", "gains", "accrued"];

function known(v) {
  return v !== null && v !== undefined;
}

// Returns { call, reason, oldCall } where oldCall is what the rule said before #499.
export function judgePot(c) {
  const missing = READINGS.filter((k) => !known(c[k]));
  const marketGone = known(c.market) && (c.market === "gone" || c.market === "other-payee");
  const marketLive = known(c.market) && c.market === "trading";

  // Is the market over? Three-valued: true, false, or null when a needed reading is missing.
  let over = null;
  let oldOver = null;
  if (marketGone) {
    over = true;
    oldOver = true;
  } else if (marketLive) {
    over = false;
    oldOver = false;
  } else if (c.market === "resolved") {
    oldOver = known(c.accrued) ? c.accrued === 0 : null;
    if ((known(c.gains) && c.gains > 0) || (known(c.accrued) && c.accrued > 0)) over = false;
    else if (known(c.gains) && known(c.accrued)) over = true;
  }

  const total = known(c.held) && known(c.pending) ? c.held - c.pending : null;
  const decide = (ov, old) => {
    if (total !== null && total <= 0) return "waits";
    if (total !== null && known(c.minBatch) && total >= c.minBatch) {
      // Opens. No reserve only if over and the pot is exactly 1.
      if (total !== 1) return "reserve";
      if (ov === null) return "unknown";
      return ov ? "no-reserve" : "reserve";
    }
    if (total !== null && known(c.minBatch) && total < c.minBatch) {
      if (ov === null) return "unknown";
      return ov ? "no-reserve" : "waits";
    }
    // Pot size unknown: it only matters whether the pot could be small.
    if (ov === false && old) return "unknown";
    return "unknown";
  };

  const call = decide(over, false);
  const oldCall = decide(oldOver, true);
  return { call, oldCall, over, total, missing, changedBy499: call !== oldCall };
}

export function explainPot(c, j) {
  const t = j.total;
  const unit = (n) => n.toFixed(2) + " USDC";
  const parts = [];
  if (t !== null) parts.push("Pot = " + unit(c.held) + " held − " + unit(c.pending) + " owed to bidders = " + unit(t) + ".");
  const m = c.market;
  if (m === "gone") parts.push("The market account is gone, so the market counts as over.");
  else if (m === "other-payee") parts.push("The market pays its rewards to another address, so it counts as gone, and a gone market counts as over.");
  else if (m === "trading") parts.push("The market is still trading, so it is not over.");
  else if (m === "resolved") {
    const g = known(c.gains) ? "unclaimed gains " + unit(c.gains) : "unclaimed gains not readable";
    const a = known(c.accrued) ? "uncollected rewards " + unit(c.accrued) : "uncollected rewards not readable";
    parts.push("The market is resolved; " + g + ", " + a + ".");
  } else parts.push("The market state is not readable.");
  if (j.call === "unknown") {
    parts.push("A reading that decides this call is missing, so the honest call is Unknown.");
  } else if (j.call === "waits") {
    if (t !== null && t <= 0) parts.push("Nothing is left to sell, so StartEpoch is refused.");
    else parts.push("The pot is below the smallest batch (" + unit(c.minBatch) + ") and the market is not over, so StartEpoch is refused and the pot waits.");
  } else if (j.call === "no-reserve") {
    parts.push("The market is over and the pot is small (below the smallest batch, or exactly 1), so it opens with no reserve price and the first bid takes it.");
  } else {
    parts.push(j.over ? "The market is over, but the pot is a full batch, so it still opens with a reserve price." : "The market is not over, so the pot opens with a reserve price.");
  }
  if (j.changedBy499 && j.oldCall !== "unknown") {
    parts.push("Before #499, unclaimed gains were not checked, so this slip would have been: " + CALL_LABELS[j.oldCall].toLowerCase() + ". Since #499 a resolved market counts as over only when every gain is claimed too.");
  }
  return parts.join(" ");
}

// Training slips. Amounts are made-up examples in USDC; they are not vault transactions.
export const POT_CASES = [
  { id: "lp-1", tier: 1, title: "Quiet hour", held: 42, pending: 2, minBatch: 10, market: "trading", gains: 3.5, accrued: 1.2 },
  { id: "lp-2", tier: 1, title: "Small pot, market trading", held: 6.4, pending: 0.4, minBatch: 10, market: "trading", gains: 0, accrued: 0.8 },
  { id: "lp-3", tier: 1, title: "Resolved and settled", held: 4, pending: 0, minBatch: 10, market: "resolved", gains: 0, accrued: 0 },
  { id: "lp-4", tier: 2, title: "Resolved, rewards collected", held: 4, pending: 0, minBatch: 10, market: "resolved", gains: 2.75, accrued: 0,
    note499: true },
  { id: "lp-5", tier: 2, title: "Big vault, little left", held: 30, pending: 24, minBatch: 10, market: "resolved", gains: 0, accrued: 1.1 },
  { id: "lp-6", tier: 2, title: "Market account closed", held: 3.2, pending: 0.2, minBatch: 10, market: "gone", gains: 5, accrued: 0 },
  { id: "lp-7", tier: 2, title: "Last full batch", held: 12, pending: 0, minBatch: 10, market: "gone", gains: 0, accrued: 0 },
  { id: "lp-8", tier: 3, title: "Exactly one", held: 1, pending: 0, minBatch: 1, market: "resolved", gains: 0, accrued: 0 },
  { id: "lp-9", tier: 3, title: "Exactly one, still owed gains", held: 1, pending: 0, minBatch: 1, market: "resolved", gains: 0.9, accrued: 0,
    note499: true },
  { id: "lp-10", tier: 3, title: "Rewards moved elsewhere", held: 5, pending: 1, minBatch: 10, market: "other-payee", gains: 4, accrued: 2 },
  { id: "lp-11", tier: 3, title: "Gains reading missing", held: 7, pending: 0, minBatch: 10, market: "resolved", gains: null, accrued: 0 },
  { id: "lp-12", tier: 3, title: "Gains reading missing, full batch", held: 25, pending: 5, minBatch: 10, market: "resolved", gains: null, accrued: 0 },
  { id: "lp-13", tier: 3, title: "Gains missing, rewards still waiting", held: 7, pending: 0, minBatch: 10, market: "resolved", gains: null, accrued: 3 },
  { id: "lp-14", tier: 3, title: "Market unreadable, small pot", held: 6, pending: 0, minBatch: 10, market: null, gains: 0, accrued: 0 },
];

export const ROUND_SIZE = 8;

function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(list, rnd) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 8 slips: 2 easy, 3 medium, 3 hard, in that order. Every round has at least one
// #499 trap and at least one Unknown, so neither "always refuse" nor "never Unknown" works.
export function dealRound(seed) {
  const rnd = mulberry(seed);
  const byTier = (t) => POT_CASES.filter((c) => c.tier === t);
  const hard = byTier(3);
  const traps = hard.filter((c) => c.note499);
  const unknowns = hard.filter((c) => judgePot(c).call === "unknown");
  const pickedHard = [];
  pickedHard.push(traps[Math.floor(rnd() * traps.length)]);
  const u = unknowns[Math.floor(rnd() * unknowns.length)];
  if (!pickedHard.includes(u)) pickedHard.push(u);
  for (const c of shuffled(hard, rnd)) {
    if (pickedHard.length >= 3) break;
    if (!pickedHard.includes(c)) pickedHard.push(c);
  }
  const easy = shuffled(byTier(1), rnd).slice(0, 2);
  const mid = shuffled(byTier(2), rnd).slice(0, 3);
  return [...easy, ...mid, ...shuffled(pickedHard, rnd)];
}
