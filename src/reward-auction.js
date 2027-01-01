// Faithful JS port of the percolator-lean Reward program auction.
// Pinned to aeyakovenko/percolator-lean commit dcb141e039f59856d5ee39aa7a12546f18e4e0a9.

export const PINNED_COMMIT = "dcb141e039f59856d5ee39aa7a12546f18e4e0a9";
export const PINNED_SHORT = "dcb141e0";
export const REPO_BLOB_BASE =
  "https://github.com/aeyakovenko/percolator-lean/blob/" + PINNED_COMMIT + "/";

export const ONE_ATOM_PRESET_ENABLED = true;

// Exact constants from Percolator/Reward/Impl/Layout.lean and InitReward.lean.
export const RATE_SCALE = 1_000_000n;
export const MAX_RATE_E6 = 1_000_000_000_000n; // Layout.lean#L21
export const MAX_VIRT_BIDS = 0x3fffffffffffffffn; // 2^62 - 1, Layout.lean#L22
export const MIN_EPOCH_SLOTS = 32n; // Layout.lean#L23
export const MAX_EPOCH_SLOTS = 216_000n; // Layout.lean#L24
export const MAX_MIN_BATCH = 4_611_686_018_427n; // InitReward.lean#L93
export const CAP_RATE_THRESHOLD = 250_000n; // StartEpoch.lean#L69
export const U64_MAX = 0xffffffffffffffffn;

export const ERR = Object.freeze({
  invalidParams: { code: "PErr.invalidParams", num: 300 },
  epochActive: { code: "RErr.epochActive", num: 405 },
  belowMinBatch: { code: "RErr.belowMinBatch", num: 408 },
  epochClosed: { code: "RErr.epochClosed", num: 409 },
  epochNotEnded: { code: "RErr.epochNotEnded", num: 410 },
  epochMismatch: { code: "RErr.epochMismatch", num: 411 },
  // Not program error codes: the Lean scalar layer stops on u64 overflow or underflow.
  overflow: { code: "u64 overflow", num: null },
  underflow: { code: "u64 underflow", num: null },
});

export function leanUrl(path, lineStart, lineEnd) {
  const anchor = lineEnd && lineEnd !== lineStart
    ? `#L${lineStart}-L${lineEnd}`
    : lineStart
      ? `#L${lineStart}`
      : "";
  return REPO_BLOB_BASE + path + anchor;
}

export function toBigIntSafe(val) {
  if (typeof val === "bigint") return val;
  if (typeof val === "number") {
    if (!Number.isFinite(val) || !Number.isInteger(val)) return null;
    return BigInt(val);
  }
  if (typeof val === "string") {
    const cleaned = val.trim().replaceAll("_", "").replaceAll(",", "");
    if (!/^-?\d+$/.test(cleaned)) return null;
    try {
      return BigInt(cleaned);
    } catch {
      return null;
    }
  }
  return null;
}

export function formatBigInt(n) {
  const v = typeof n === "bigint" ? n : BigInt(n);
  const neg = v < 0n;
  const s = (neg ? -v : v).toString();
  const grouped = s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return neg ? "-" + grouped : grouped;
}

export function formatRateHuman(rateE6) {
  const v = typeof rateE6 === "bigint" ? rateE6 : BigInt(rateE6);
  const whole = v / RATE_SCALE;
  const frac = (v % RATE_SCALE).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${formatBigInt(whole)}.${frac}` : formatBigInt(whole);
}

// Validate InitReward parameters against Percolator/Reward/Impl/InitReward.lean#L92-L94.
export function validateInitParams(raw) {
  const epochSlots = toBigIntSafe(raw.epochSlots);
  const minBatch = toBigIntSafe(raw.minBatch);
  const rate = toBigIntSafe(raw.rate);
  const minRate = toBigIntSafe(raw.minRate);
  const errors = [];

  if (epochSlots === null || epochSlots < MIN_EPOCH_SLOTS || epochSlots > MAX_EPOCH_SLOTS) {
    errors.push({
      field: "epochSlots",
      err: ERR.invalidParams,
      message: `epochSlots must be between ${formatBigInt(MIN_EPOCH_SLOTS)} and ${formatBigInt(MAX_EPOCH_SLOTS)}`,
      leanRef: { file: "Percolator/Reward/Impl/InitReward.lean", lineStart: 92, lineEnd: 92 },
    });
  }
  if (minBatch === null || minBatch < 1n || minBatch > MAX_MIN_BATCH) {
    errors.push({
      field: "minBatch",
      err: ERR.invalidParams,
      message: `minBatch must be between 1 and ${formatBigInt(MAX_MIN_BATCH)}`,
      leanRef: { file: "Percolator/Reward/Impl/InitReward.lean", lineStart: 93, lineEnd: 93 },
    });
  }
  if (minRate === null || rate === null || minRate < 1n || minRate > rate || rate > MAX_RATE_E6) {
    errors.push({
      field: "rate",
      err: ERR.invalidParams,
      message: `Requires 1 <= minRate <= rate <= ${formatBigInt(MAX_RATE_E6)}`,
      leanRef: { file: "Percolator/Reward/Impl/InitReward.lean", lineStart: 94, lineEnd: 94 },
    });
  }

  return {
    ok: errors.length === 0,
    errors,
    parsed: errors.length === 0 ? { epochSlots, minBatch, rate, minRate } : null,
  };
}

// Compute the epoch pot cap from StartEpoch.lean#L69.
export function computePotCap(total, rate, dust) {
  if (dust || rate < CAP_RATE_THRESHOLD) return total;
  return (MAX_VIRT_BIDS * RATE_SCALE) / rate;
}

// Exact Lean StartEpoch.startPlan (Percolator/Reward/Impl/StartEpoch.lean#L65-L76).
export function computeStartPlan({ held, pending, over, minBatch, rate, slots, previous, slot }) {
  if (held < pending) {
    return {
      ok: false,
      err: ERR.underflow,
      message: "Vault balance is below pendingClaims (Scalar.sub underflow).",
      leanRef: { file: "Percolator/Reward/Impl/StartEpoch.lean", lineStart: 66, lineEnd: 66 },
    };
  }
  const total = held - pending;
  if (!(total > 0n && (total >= minBatch || over))) {
    return {
      ok: false,
      err: ERR.belowMinBatch,
      message: total === 0n
        ? "No unallocated quote in vault (total = 0)."
        : `Unallocated quote (${formatBigInt(total)}) is below minBatch (${formatBigInt(minBatch)}) while market is live.`,
      leanRef: { file: "Percolator/Reward/Impl/StartEpoch.lean", lineStart: 67, lineEnd: 67 },
    };
  }
  const dust = Boolean(over && (total < minBatch || total === 1n));
  const cap = computePotCap(total, rate, dust);
  const pot = total < cap ? total : cap;
  if (pot <= 0n) {
    return {
      ok: false,
      err: ERR.invalidParams,
      message: "Computed epoch pot is 0.",
      leanRef: { file: "Percolator/Reward/Impl/StartEpoch.lean", lineStart: 71, lineEnd: 71 },
    };
  }
  const floor = (pot * rate) / RATE_SCALE;
  const exact = floor * RATE_SCALE === pot * rate;
  const virtBids = dust ? 0n : (exact ? floor : floor + 1n);
  const endSlot = slot + slots;
  if (endSlot > U64_MAX) {
    return {
      ok: false,
      err: ERR.overflow,
      message: "endSlot overflows u64.",
      leanRef: { file: "Percolator/Reward/Impl/StartEpoch.lean", lineStart: 74, lineEnd: 74 },
    };
  }
  const epochId = previous + 1n;
  if (epochId > U64_MAX) {
    return {
      ok: false,
      err: ERR.overflow,
      message: "epochId overflows u64.",
      leanRef: { file: "Percolator/Reward/Impl/StartEpoch.lean", lineStart: 75, lineEnd: 75 },
    };
  }

  return {
    ok: true,
    plan: {
      total,
      dust,
      cap,
      cappedByMaxVirt: total > cap,
      pot,
      floor,
      exactCeil: exact,
      virtBids,
      startSlot: slot,
      endSlot,
      epochId,
    },
    formulas: [
      {
        name: "total",
        expr: `held - pending = ${formatBigInt(held)} - ${formatBigInt(pending)}`,
        value: formatBigInt(total),
        leanRef: { file: "Percolator/Reward/Impl/StartEpoch.lean", lineStart: 66, lineEnd: 66 },
      },
      {
        name: "dust",
        expr: `over && (total < minBatch || total == 1) = ${over} && (${total < minBatch} || ${total === 1n})`,
        value: String(dust),
        leanRef: { file: "Percolator/Reward/Impl/StartEpoch.lean", lineStart: 68, lineEnd: 68 },
      },
      {
        name: "cap",
        expr: dust || rate < CAP_RATE_THRESHOLD
          ? `dust || rate < 250,000 => total`
          : `floor(MAX_VIRT_BIDS * 1,000,000 / ${formatBigInt(rate)})`,
        value: formatBigInt(cap),
        leanRef: { file: "Percolator/Reward/Impl/StartEpoch.lean", lineStart: 69, lineEnd: 69 },
      },
      {
        name: "pot",
        expr: `min(total, cap) = min(${formatBigInt(total)}, ${formatBigInt(cap)})`,
        value: formatBigInt(pot),
        leanRef: { file: "Percolator/Reward/Impl/StartEpoch.lean", lineStart: 70, lineEnd: 70 },
      },
      {
        name: "virtBids",
        expr: dust
          ? "dust => 0 (no reserve price)"
          : `ceil(${formatBigInt(pot)} * ${formatBigInt(rate)} / 1,000,000) = ${exact ? "exact" : "floor + 1"}`,
        value: formatBigInt(virtBids),
        leanRef: { file: "Percolator/Reward/Impl/StartEpoch.lean", lineStart: 72, lineEnd: 73 },
      },
    ],
  };
}

// Exact Lean SettleEpoch.nextRate (Percolator/Reward/Impl/SettleEpoch.lean#L78-L86).
export function computeNextRate({ pot, virtBids, total, rate, minRate }) {
  const cap = rate >= MAX_RATE_E6 / 2n ? MAX_RATE_E6 : rate * 2n;
  const quarterCeil = virtBids / 4n + ((virtBids % 4n) + 3n) / 4n;

  if (total >= virtBids && total > 0n && pot > 0n) {
    if (total / pot >= RATE_SCALE) {
      return {
        nextRate: cap,
        branch: "cleared-overflow-cap",
        branchLabel: "Clearing rate >= 10^6x; capped at 2x (or MAX_RATE_E6)",
        cap,
        cleared: null,
        quarterCeil,
        leanRef: { file: "Percolator/Reward/Impl/SettleEpoch.lean", lineStart: 79, lineEnd: 81 },
      };
    }
    const cleared = (total * RATE_SCALE) / pot;
    const floored = cleared < minRate ? minRate : cleared;
    const nextRate = floored < cap ? floored : cap;
    return {
      nextRate,
      branch: nextRate === cap && floored > cap ? "cleared-capped-2x" : "cleared",
      branchLabel: nextRate === cap && floored > cap
        ? "Strong demand: clearing rate capped at 2x old rate"
        : "Reserve met: rate moves to clearing rate (minRate floor)",
      cap,
      cleared,
      quarterCeil,
      leanRef: { file: "Percolator/Reward/Impl/SettleEpoch.lean", lineStart: 79, lineEnd: 83 },
    };
  }

  if (total > 0n && total >= quarterCeil) {
    const nextRate = rate < minRate ? minRate : rate > MAX_RATE_E6 ? MAX_RATE_E6 : rate;
    return {
      nextRate,
      branch: "hold",
      branchLabel: "Partial demand (>= ceil(virtBids / 4) and < virtBids): rate holds steady",
      cap,
      cleared: null,
      quarterCeil,
      leanRef: { file: "Percolator/Reward/Impl/SettleEpoch.lean", lineStart: 84, lineEnd: 85 },
    };
  }

  const half = rate / 2n;
  const nextRate = half < minRate ? minRate : half;
  return {
    nextRate,
    branch: half < minRate ? "halved-at-floor" : "halved",
    branchLabel: half < minRate
      ? "Quiet epoch (< ceil(virtBids / 4)): halved, clamped at minRate"
      : "Quiet epoch (< ceil(virtBids / 4)): rate halves",
    cap,
    cleared: null,
    quarterCeil,
    leanRef: { file: "Percolator/Reward/Impl/SettleEpoch.lean", lineStart: 84, lineEnd: 86 },
  };
}

// Exact Lean SettleEpoch.settlePlan (Percolator/Reward/Impl/SettleEpoch.lean#L89-L96).
export function computeSettlePlan({ pot, virtBids, total, endSlot, rate, minRate, pending, slot }) {
  if (slot < endSlot) {
    return {
      ok: false,
      err: ERR.epochNotEnded,
      message: `Cannot settle before endSlot (${formatBigInt(slot)} < ${formatBigInt(endSlot)}).`,
      leanRef: { file: "Percolator/Reward/Impl/SettleEpoch.lean", lineStart: 90, lineEnd: 90 },
    };
  }
  const bids = total + virtBids;
  if (bids > U64_MAX) {
    return {
      ok: false,
      err: ERR.overflow,
      message: "total + virtBids overflows u64.",
      leanRef: { file: "Percolator/Reward/Impl/SettleEpoch.lean", lineStart: 91, lineEnd: 91 },
    };
  }
  const paid = total === 0n ? 0n : (pot * total) / bids;
  const newPending = pending + paid;
  if (newPending > U64_MAX) {
    return {
      ok: false,
      err: ERR.overflow,
      message: "pendingClaims + paid overflows u64.",
      leanRef: { file: "Percolator/Reward/Impl/SettleEpoch.lean", lineStart: 93, lineEnd: 93 },
    };
  }
  const rateInfo = computeNextRate({ pot, virtBids, total, rate, minRate });

  return {
    ok: true,
    plan: {
      bids,
      paid,
      unsold: pot - paid,
      pending: newPending,
      rate: rateInfo.nextRate,
      rateInfo,
      burned: total,
    },
    formulas: [
      {
        name: "bids",
        expr: `total + virtBids = ${formatBigInt(total)} + ${formatBigInt(virtBids)}`,
        value: formatBigInt(bids),
        leanRef: { file: "Percolator/Reward/Impl/SettleEpoch.lean", lineStart: 91, lineEnd: 91 },
      },
      {
        name: "paid",
        expr: total === 0n
          ? "total == 0 => 0"
          : `floor(${formatBigInt(pot)} * ${formatBigInt(total)} / ${formatBigInt(bids)})`,
        value: formatBigInt(paid),
        leanRef: { file: "Percolator/Reward/Impl/SettleEpoch.lean", lineStart: 92, lineEnd: 92 },
      },
      {
        name: "pendingClaims",
        expr: `${formatBigInt(pending)} + ${formatBigInt(paid)}`,
        value: formatBigInt(newPending),
        leanRef: { file: "Percolator/Reward/Impl/SettleEpoch.lean", lineStart: 93, lineEnd: 93 },
      },
      {
        name: "nextRate",
        expr: rateInfo.cleared !== null
          ? `min(cap=${formatBigInt(rateInfo.cap)}, max(minRate=${formatBigInt(minRate)}, cleared=${formatBigInt(rateInfo.cleared)}))`
          : rateInfo.branchLabel,
        value: formatBigInt(rateInfo.nextRate),
        leanRef: rateInfo.leanRef,
      },
    ],
  };
}

// Exact Lean ClaimQuote.claimPlan (Percolator/Reward/Impl/ClaimQuote.lean#L60-L64).
export function computeClaimPlan({ pot, virtBids, total, bid, pending }) {
  const bids = total + virtBids;
  if (bids > U64_MAX) {
    return {
      ok: false,
      err: ERR.overflow,
      message: "total + virtBids overflows u64.",
      leanRef: { file: "Percolator/Reward/Impl/ClaimQuote.lean", lineStart: 61, lineEnd: 61 },
    };
  }
  const pay = total === 0n ? 0n : (pot * bid) / bids;
  if (pending < pay) {
    return {
      ok: false,
      err: ERR.underflow,
      message: "pendingClaims < pay (underflow).",
      leanRef: { file: "Percolator/Reward/Impl/ClaimQuote.lean", lineStart: 63, lineEnd: 63 },
    };
  }
  const newPending = pending - pay;
  return {
    ok: true,
    plan: { bids, pay, pending: newPending },
    formulas: [
      {
        name: "bids",
        expr: `total + virtBids = ${formatBigInt(total)} + ${formatBigInt(virtBids)}`,
        value: formatBigInt(bids),
        leanRef: { file: "Percolator/Reward/Impl/ClaimQuote.lean", lineStart: 61, lineEnd: 61 },
      },
      {
        name: "pay",
        expr: total === 0n
          ? "total == 0 => 0"
          : `floor(${formatBigInt(pot)} * ${formatBigInt(bid)} / ${formatBigInt(bids)})`,
        value: formatBigInt(pay),
        leanRef: { file: "Percolator/Reward/Impl/ClaimQuote.lean", lineStart: 62, lineEnd: 62 },
      },
      {
        name: "pendingClaims",
        expr: `${formatBigInt(pending)} - ${formatBigInt(pay)}`,
        value: formatBigInt(newPending),
        leanRef: { file: "Percolator/Reward/Impl/ClaimQuote.lean", lineStart: 63, lineEnd: 63 },
      },
    ],
  };
}

// Create a fresh Reward auction simulator state via InitReward.
export function initReward(rawParams, options = {}) {
  const check = validateInitParams(rawParams);
  if (!check.ok) {
    return { ok: false, errors: check.errors, state: null };
  }
  const { epochSlots, minBatch, rate, minRate } = check.parsed;
  const initialVault = toBigIntSafe(options.initialVault ?? 0n) ?? 0n;
  const over = Boolean(options.over ?? false);
  const startSlot = toBigIntSafe(options.slot ?? 1_000n) ?? 1_000n;

  const state = {
    setup: { epochSlots, minBatch, rate, minRate },
    claims: [],
    config: {
      epochSlots,
      minBatch,
      initialRate: rate,
      rate,
      minRate,
      activeEpochId: 0n,
      activeQuote: 0n,
      pendingClaims: 0n,
    },
    vault: {
      held: initialVault < 0n ? 0n : initialVault,
      escrow: 0n,
      totalBurned: 0n,
      totalClaimed: 0n,
    },
    market: {
      over,
      slot: startSlot < 0n ? 0n : startSlot,
    },
    epochs: [], // { epochId, pot, virtBids, totalBids, quotePaid, startSlot, endSlot, settled, dust, rateBefore, rateAfter, rateBranch, cap, cappedByMaxVirt, receipts: Map-like array }
    lastStep: {
      op: "InitReward",
      ok: true,
      summary: `Initialized Reward config: epochSlots=${formatBigInt(epochSlots)}, minBatch=${formatBigInt(minBatch)}, rate=${formatBigInt(rate)}, minRate=${formatBigInt(minRate)}`,
      leanRef: { file: "Percolator/Reward/Impl/InitReward.lean", lineStart: 87, lineEnd: 94 },
      formulas: [
        {
          name: "epochSlots",
          expr: `32 <= ${formatBigInt(epochSlots)} <= 216,000`,
          value: formatBigInt(epochSlots),
          leanRef: { file: "Percolator/Reward/Impl/InitReward.lean", lineStart: 92, lineEnd: 92 },
        },
        {
          name: "minBatch",
          expr: `1 <= ${formatBigInt(minBatch)} <= 4,611,686,018,427`,
          value: formatBigInt(minBatch),
          leanRef: { file: "Percolator/Reward/Impl/InitReward.lean", lineStart: 93, lineEnd: 93 },
        },
        {
          name: "rate / minRate",
          expr: `1 <= ${formatBigInt(minRate)} <= ${formatBigInt(rate)} <= 1,000,000,000,000`,
          value: `${formatBigInt(rate)} / ${formatBigInt(minRate)}`,
          leanRef: { file: "Percolator/Reward/Impl/InitReward.lean", lineStart: 94, lineEnd: 94 },
        },
      ],
    },
    log: [
      {
        id: 1,
        slot: startSlot < 0n ? 0n : startSlot,
        op: "InitReward",
        ok: true,
        detail: `epochSlots=${formatBigInt(epochSlots)}, minBatch=${formatBigInt(minBatch)}, rate=${formatBigInt(rate)}, minRate=${formatBigInt(minRate)}` +
          (initialVault > 0n ? `, vault=${formatBigInt(initialVault)}` : ""),
      },
    ],
  };

  return { ok: true, errors: [], state };
}

function cloneState(state) {
  return {
    setup: { ...state.setup },
    claims: (state.claims || []).map((c) => ({ ...c })),
    config: { ...state.config },
    vault: { ...state.vault },
    market: { ...state.market },
    epochs: state.epochs.map((ep) => ({
      ...ep,
      receipts: ep.receipts.map((r) => ({ ...r })),
    })),
    lastStep: state.lastStep,
    log: state.log.slice(),
  };
}

function pushLog(next, entry) {
  next.log.unshift({
    id: next.log.length + 1,
    slot: next.market.slot,
    ...entry,
  });
  if (next.log.length > 60) next.log.length = 60;
}

export function getActiveEpoch(state) {
  if (state.config.activeQuote === 0n) return null;
  return state.epochs.find((e) => e.epochId === state.config.activeEpochId && !e.settled) || null;
}

export function getUnallocatedQuote(state) {
  return state.vault.held >= state.config.pendingClaims
    ? state.vault.held - state.config.pendingClaims
    : 0n;
}

export function fundVault(state, rawAmount) {
  const amount = toBigIntSafe(rawAmount);
  if (amount === null || amount <= 0n) {
    return { ok: false, state, message: "Deposit amount must be a positive integer." };
  }
  if (state.vault.held + amount > U64_MAX) {
    return { ok: false, state, message: "Vault balance would overflow u64." };
  }
  const next = cloneState(state);
  next.vault.held += amount;
  pushLog(next, {
    op: "Collect / Fund",
    ok: true,
    detail: `+${formatBigInt(amount)} quote atoms into quoteVault (held = ${formatBigInt(next.vault.held)})`,
  });
  return { ok: true, state: next };
}

export function setMarketOver(state, over) {
  const next = cloneState(state);
  next.market.over = Boolean(over);
  pushLog(next, {
    op: "Market State",
    ok: true,
    detail: next.market.over
      ? "Market marked over (resolved & settled); StartEpoch dust rule now active."
      : "Market marked live (normal minBatch & reserve rules apply).",
  });
  return { ok: true, state: next };
}

export function advanceSlot(state, rawDelta) {
  const delta = toBigIntSafe(rawDelta);
  if (delta === null || delta <= 0n) {
    return { ok: false, state, message: "Slot increment must be a positive integer." };
  }
  if (state.market.slot + delta > U64_MAX) {
    return { ok: false, state, message: "Slot overflows u64." };
  }
  const next = cloneState(state);
  next.market.slot += delta;
  return { ok: true, state: next };
}

export function warpToEndSlot(state) {
  const active = getActiveEpoch(state);
  if (!active) return { ok: false, state, message: "No active epoch." };
  const next = cloneState(state);
  if (next.market.slot < active.endSlot) {
    next.market.slot = active.endSlot;
    pushLog(next, {
      op: "Slot Advance",
      ok: true,
      detail: `Advanced slot to endSlot (${formatBigInt(active.endSlot)}).`,
    });
  }
  return { ok: true, state: next };
}

export function previewStartEpoch(state) {
  if (state.config.activeQuote > 0n) {
    return {
      ok: false,
      err: ERR.epochActive,
      message: `Epoch #${formatBigInt(state.config.activeEpochId)} is still active.`,
      leanRef: { file: "Percolator/Reward/Impl/StartEpoch.lean", lineStart: 47, lineEnd: 47 },
    };
  }
  return computeStartPlan({
    held: state.vault.held,
    pending: state.config.pendingClaims,
    over: state.market.over,
    minBatch: state.config.minBatch,
    rate: state.config.rate,
    slots: state.config.epochSlots,
    previous: state.config.activeEpochId,
    slot: state.market.slot,
  });
}

export function startEpoch(state) {
  const res = previewStartEpoch(state);
  const next = cloneState(state);
  if (!res.ok) {
    next.lastStep = {
      op: "StartEpoch",
      ok: false,
      err: res.err,
      summary: `${res.err.code}: ${res.message}`,
      leanRef: res.leanRef,
      formulas: [],
    };
    pushLog(next, { op: "StartEpoch", ok: false, detail: `${res.err.code} — ${res.message}` });
    return { ok: false, state: next, err: res.err, message: res.message, leanRef: res.leanRef };
  }
  const p = res.plan;
  next.config.activeEpochId = p.epochId;
  next.config.activeQuote = p.pot;
  next.epochs.push({
    epochId: p.epochId,
    pot: p.pot,
    virtBids: p.virtBids,
    totalBids: 0n,
    quotePaid: 0n,
    startSlot: p.startSlot,
    endSlot: p.endSlot,
    settled: false,
    dust: p.dust,
    cap: p.cap,
    cappedByMaxVirt: p.cappedByMaxVirt,
    overAtStart: next.market.over,
    heldAtStart: next.vault.held,
    pendingAtStart: next.config.pendingClaims,
    rateBefore: next.config.rate,
    rateAfter: null,
    rateBranch: null,
    receipts: [],
  });
  next.lastStep = {
    op: "StartEpoch",
    ok: true,
    summary: `Opened Epoch #${formatBigInt(p.epochId)}: pot=${formatBigInt(p.pot)}, virtBids=${formatBigInt(p.virtBids)}${p.dust ? " (DUST — no reserve)" : ""}`,
    leanRef: { file: "Percolator/Reward/Impl/StartEpoch.lean", lineStart: 65, lineEnd: 76 },
    formulas: res.formulas,
  };
  pushLog(next, {
    op: "StartEpoch",
    ok: true,
    detail: `Epoch #${formatBigInt(p.epochId)}: pot=${formatBigInt(p.pot)}, virtBids=${formatBigInt(p.virtBids)}, ends @ slot ${formatBigInt(p.endSlot)}`,
  });
  return { ok: true, state: next, plan: p, formulas: res.formulas };
}

export function submitBid(state, { bidder, amount: rawAmount }) {
  const next = cloneState(state);
  const active = getActiveEpoch(next);
  if (!active) {
    const leanRef = { file: "Percolator/Reward/Impl/SubmitBid.lean", lineStart: 46, lineEnd: 49 };
    const message = "No open epoch to bid on.";
    next.lastStep = { op: "SubmitBid", ok: false, err: ERR.epochClosed, summary: `${ERR.epochClosed.code}: ${message}`, leanRef, formulas: [] };
    pushLog(next, { op: "SubmitBid", ok: false, detail: `${ERR.epochClosed.code} — ${message}` });
    return { ok: false, state: next, err: ERR.epochClosed, message, leanRef };
  }
  const amount = toBigIntSafe(rawAmount);
  if (amount === null || amount <= 0n) {
    const leanRef = { file: "Percolator/Reward/Impl/SubmitBid.lean", lineStart: 53, lineEnd: 53 };
    const message = "Bid amount must be > 0.";
    next.lastStep = { op: "SubmitBid", ok: false, err: ERR.invalidParams, summary: `${ERR.invalidParams.code}: ${message}`, leanRef, formulas: [] };
    pushLog(next, { op: "SubmitBid", ok: false, detail: `${ERR.invalidParams.code} — ${message}` });
    return { ok: false, state: next, err: ERR.invalidParams, message, leanRef };
  }
  if (next.market.slot >= active.endSlot) {
    const leanRef = { file: "Percolator/Reward/Impl/SubmitBid.lean", lineStart: 77, lineEnd: 77 };
    const message = `Epoch bidding window ended (slot ${formatBigInt(next.market.slot)} >= endSlot ${formatBigInt(active.endSlot)}).`;
    next.lastStep = { op: "SubmitBid", ok: false, err: ERR.epochClosed, summary: `${ERR.epochClosed.code}: ${message}`, leanRef, formulas: [] };
    pushLog(next, { op: "SubmitBid", ok: false, detail: `${ERR.epochClosed.code} — ${message}` });
    return { ok: false, state: next, err: ERR.epochClosed, message, leanRef };
  }
  const newTotal = active.totalBids + amount;
  if (newTotal > U64_MAX || newTotal + active.virtBids > U64_MAX) {
    const leanRef = { file: "Percolator/Reward/Impl/SubmitBid.lean", lineStart: 78, lineEnd: 79 };
    const message = "totalBids + virtBids would overflow u64.";
    next.lastStep = { op: "SubmitBid", ok: false, err: ERR.overflow, summary: `${ERR.overflow.code}: ${message}`, leanRef, formulas: [] };
    pushLog(next, { op: "SubmitBid", ok: false, detail: `${ERR.overflow.code} — ${message}` });
    return { ok: false, state: next, err: ERR.overflow, message, leanRef };
  }

  const bidderName = String(bidder || "Alice").trim() || "Alice";
  let receipt = active.receipts.find((r) => r.bidder === bidderName);
  const prevCounted = receipt ? receipt.amount : 0n;
  const newCounted = prevCounted + amount;
  if (receipt) {
    receipt.amount = newCounted;
  } else {
    receipt = { bidder: bidderName, amount: newCounted, claimed: false, paidAmount: null };
    active.receipts.push(receipt);
  }
  active.totalBids = newTotal;
  next.vault.escrow += amount;

  const projectedBids = newTotal + active.virtBids;
  const projectedShare = (active.pot * newCounted) / projectedBids;

  const formulas = [
    {
      name: "totalBids",
      expr: `${formatBigInt(newTotal - amount)} + ${formatBigInt(amount)}`,
      value: formatBigInt(newTotal),
      leanRef: { file: "Percolator/Reward/Impl/SubmitBid.lean", lineStart: 78, lineEnd: 78 },
    },
    {
      name: "total + virtBids",
      expr: `${formatBigInt(newTotal)} + ${formatBigInt(active.virtBids)} <= 2^64 - 1`,
      value: formatBigInt(projectedBids),
      leanRef: { file: "Percolator/Reward/Impl/SubmitBid.lean", lineStart: 79, lineEnd: 79 },
    },
    {
      name: `${bidderName} receipt`,
      expr: prevCounted > 0n ? `${formatBigInt(prevCounted)} + ${formatBigInt(amount)}` : `new receipt: ${formatBigInt(amount)}`,
      value: formatBigInt(newCounted),
      leanRef: { file: "Percolator/Reward/Impl/SubmitBid.lean", lineStart: 80, lineEnd: 80 },
    },
    {
      name: "est. share if settled now",
      expr: `floor(${formatBigInt(active.pot)} * ${formatBigInt(newCounted)} / ${formatBigInt(projectedBids)})`,
      value: formatBigInt(projectedShare),
      leanRef: { file: "Percolator/Reward/Impl/ClaimQuote.lean", lineStart: 62, lineEnd: 62 },
    },
  ];

  next.lastStep = {
    op: "SubmitBid",
    ok: true,
    summary: `${bidderName} bid ${formatBigInt(amount)} target atoms in Epoch #${formatBigInt(active.epochId)} (totalBids = ${formatBigInt(newTotal)})`,
    leanRef: { file: "Percolator/Reward/Impl/SubmitBid.lean", lineStart: 76, lineEnd: 81 },
    formulas,
  };
  pushLog(next, {
    op: "SubmitBid",
    ok: true,
    detail: `${bidderName} +${formatBigInt(amount)} target -> escrow (totalBids=${formatBigInt(newTotal)})`,
  });
  return { ok: true, state: next, plan: { total: newTotal, counted: newCounted }, formulas };
}

export function previewSettleEpoch(state, overrideSlot = null) {
  const active = getActiveEpoch(state);
  if (!active) {
    return {
      ok: false,
      err: ERR.epochClosed,
      message: "No active epoch to settle.",
      leanRef: { file: "Percolator/Reward/Impl/SettleEpoch.lean", lineStart: 51, lineEnd: 54 },
    };
  }
  return computeSettlePlan({
    pot: active.pot,
    virtBids: active.virtBids,
    total: active.totalBids,
    endSlot: active.endSlot,
    rate: state.config.rate,
    minRate: state.config.minRate,
    pending: state.config.pendingClaims,
    slot: overrideSlot !== null ? overrideSlot : state.market.slot,
  });
}

export function settleEpoch(state) {
  const res = previewSettleEpoch(state);
  const next = cloneState(state);
  if (!res.ok) {
    next.lastStep = {
      op: "SettleEpoch",
      ok: false,
      err: res.err,
      summary: `${res.err.code}: ${res.message}`,
      leanRef: res.leanRef,
      formulas: [],
    };
    pushLog(next, { op: "SettleEpoch", ok: false, detail: `${res.err.code} — ${res.message}` });
    return { ok: false, state: next, err: res.err, message: res.message, leanRef: res.leanRef };
  }
  const active = getActiveEpoch(next);
  const p = res.plan;
  active.settled = true;
  active.pendingBefore = next.config.pendingClaims;
  active.pendingAfterSettle = next.config.pendingClaims + p.paid;
  active.quotePaid = p.paid;
  active.rateAfter = p.rate;
  active.rateBranch = p.rateInfo.branch;
  next.config.rate = p.rate;
  next.config.activeQuote = 0n;
  next.config.pendingClaims = p.pending;
  next.vault.escrow = 0n;
  next.vault.totalBurned += p.burned;

  next.lastStep = {
    op: "SettleEpoch",
    ok: true,
    summary: `Settled Epoch #${formatBigInt(active.epochId)}: paid=${formatBigInt(p.paid)} of ${formatBigInt(active.pot)}, burned=${formatBigInt(p.burned)}, nextRate=${formatBigInt(p.rate)}`,
    leanRef: { file: "Percolator/Reward/Impl/SettleEpoch.lean", lineStart: 78, lineEnd: 96 },
    formulas: res.formulas,
  };
  pushLog(next, {
    op: "SettleEpoch",
    ok: true,
    detail: `Epoch #${formatBigInt(active.epochId)}: paid=${formatBigInt(p.paid)}/${formatBigInt(active.pot)}, burned=${formatBigInt(p.burned)}, rate ${formatBigInt(active.rateBefore)} -> ${formatBigInt(p.rate)}`,
  });
  return { ok: true, state: next, plan: p, formulas: res.formulas };
}

export function claimQuote(state, { epochId: rawEpochId, bidder }) {
  const next = cloneState(state);
  const epochId = toBigIntSafe(rawEpochId);
  const ep = next.epochs.find((e) => e.epochId === epochId);
  if (!ep) {
    return { ok: false, state: next, err: ERR.epochMismatch, message: "Epoch not found." };
  }
  if (!ep.settled) {
    const leanRef = { file: "Percolator/Reward/Impl/ClaimQuote.lean", lineStart: 41, lineEnd: 41 };
    const message = `Epoch #${formatBigInt(ep.epochId)} is not settled yet.`;
    next.lastStep = { op: "ClaimQuote", ok: false, err: ERR.epochNotEnded, summary: `${ERR.epochNotEnded.code}: ${message}`, leanRef, formulas: [] };
    pushLog(next, { op: "ClaimQuote", ok: false, detail: `${ERR.epochNotEnded.code} — ${message}` });
    return { ok: false, state: next, err: ERR.epochNotEnded, message, leanRef };
  }
  const receipt = ep.receipts.find((r) => r.bidder === bidder && !r.claimed);
  if (!receipt) {
    return { ok: false, state: next, err: ERR.epochMismatch, message: "No open receipt for this bidder in that epoch." };
  }
  const res = computeClaimPlan({
    pot: ep.pot,
    virtBids: ep.virtBids,
    total: ep.totalBids,
    bid: receipt.amount,
    pending: next.config.pendingClaims,
  });
  if (!res.ok) {
    next.lastStep = { op: "ClaimQuote", ok: false, err: res.err, summary: `${res.err.code}: ${res.message}`, leanRef: res.leanRef, formulas: [] };
    return { ok: false, state: next, err: res.err, message: res.message, leanRef: res.leanRef };
  }
  const p = res.plan;
  if (next.vault.held < p.pay) {
    return { ok: false, state: next, err: ERR.underflow, message: "Quote vault holds less than the share." };
  }
  receipt.claimed = true;
  receipt.paidAmount = p.pay;
  receipt.pendingBefore = next.config.pendingClaims;
  next.config.pendingClaims = p.pending;
  next.vault.held -= p.pay;
  next.claims.push({
    epochId: ep.epochId,
    bidder,
    pay: p.pay,
    pendingBefore: receipt.pendingBefore,
    pendingAfter: p.pending,
  });
  next.vault.totalClaimed += p.pay;

  next.lastStep = {
    op: "ClaimQuote",
    ok: true,
    summary: `${bidder} claimed ${formatBigInt(p.pay)} quote from Epoch #${formatBigInt(ep.epochId)} (receipt closed)`,
    leanRef: { file: "Percolator/Reward/Impl/ClaimQuote.lean", lineStart: 60, lineEnd: 64 },
    formulas: res.formulas,
  };
  pushLog(next, {
    op: "ClaimQuote",
    ok: true,
    detail: `${bidder} claimed ${formatBigInt(p.pay)} quote from Epoch #${formatBigInt(ep.epochId)} (pending=${formatBigInt(p.pending)})`,
  });
  return { ok: true, state: next, plan: p, formulas: res.formulas };
}

export function claimAllSettled(state) {
  let cur = state;
  let claimedCount = 0;
  let totalPaid = 0n;
  for (const ep of cur.epochs) {
    if (!ep.settled) continue;
    for (const r of ep.receipts) {
      if (r.claimed) continue;
      const res = claimQuote(cur, { epochId: ep.epochId, bidder: r.bidder });
      if (res.ok) {
        cur = res.state;
        claimedCount += 1;
        totalPaid += res.plan.pay;
      }
    }
  }
  return { ok: claimedCount > 0, state: cur, claimedCount, totalPaid };
}

// Compute sum of individual bidder shares for a settled epoch (for ClaimsWithinPot / rounding dust display).
export function getEpochShareSummary(ep) {
  const bids = ep.totalBids + ep.virtBids;
  let sumShares = 0n;
  let openShares = 0n;
  let claimedShares = 0n;
  for (const r of ep.receipts) {
    const share = ep.totalBids === 0n ? 0n : (ep.pot * r.amount) / bids;
    sumShares += share;
    if (r.claimed) claimedShares += r.paidAmount ?? share;
    else openShares += share;
  }
  const roundingDust = ep.settled ? ep.quotePaid - sumShares : 0n;
  return { sumShares, openShares, claimedShares, roundingDust };
}

// Share of one receipt, as Audit/ClaimQuote.lean defines Call.pay (lines 42-46).
export function receiptShare(ep, receipt) {
  if (ep.totalBids === 0n) return 0n;
  return (ep.pot * receipt.amount) / (ep.totalBids + ep.virtBids);
}

// Audit/SettleEpoch.lean Call.newRate (lines 75-84), written from the Audit definition.
export function auditNewRate({ pot, virtBids, total, rate, minRate }) {
  const twice = 2n * rate < MAX_RATE_E6 ? 2n * rate : MAX_RATE_E6;
  if (virtBids <= total && 0n < total && 0n < pot) {
    const cleared = (total * RATE_SCALE) / pot;
    const floored = minRate > cleared ? minRate : cleared;
    return floored < twice ? floored : twice;
  }
  if (0n < total && (virtBids + 3n) / 4n <= total) {
    if (rate < minRate) return minRate;
    return rate < MAX_RATE_E6 ? rate : MAX_RATE_E6;
  }
  const half = rate / 2n;
  return half > minRate ? half : minRate;
}

// Audit/StartEpoch.lean Call.pot and Call.virtBids (lines 63-75), written from the Audit definitions.
export function auditStartValues({ held, pending, over, minBatch, rate }) {
  const total = held - pending;
  const dust = over && (total < minBatch || total === 1n);
  const pot = dust || rate < 250000n ? total : (total < (MAX_VIRT_BIDS * RATE_SCALE) / rate ? total : (MAX_VIRT_BIDS * RATE_SCALE) / rate);
  const virtBids = dust ? 0n : (pot * rate + 999999n) / RATE_SCALE;
  return { total, dust, pot, virtBids };
}

// Evaluate Percolator/Reward/Audit definitions against the current state.
// Each entry names a definition that exists verbatim at the pinned commit, and checks what it states.
export function evaluateAuditPromises(state) {
  const active = getActiveEpoch(state);
  const cfg = state.config;
  const setup = state.setup || { epochSlots: cfg.epochSlots, minBatch: cfg.minBatch, rate: cfg.initialRate, minRate: cfg.minRate };
  const claims = state.claims || [];

  // InitReward.LimitsOk (Audit/InitReward.lean#L77-L79): the four numbers given to InitReward.
  const limitsOk =
    32n <= setup.epochSlots && setup.epochSlots <= 216000n &&
    1n <= setup.minBatch && setup.minBatch <= 4611686018427n &&
    1n <= setup.minRate && setup.minRate <= setup.rate && setup.rate <= 1000000000000n;

  // History.RewardFixed (#L61-L67): epoch length, smallest batch and lowest rate never change.
  const rewardFixed =
    cfg.epochSlots === setup.epochSlots && cfg.minBatch === setup.minBatch && cfg.minRate === setup.minRate;

  // History.RateStaysInBounds (#L203-L205): minRate <= rate <= 10^12.
  const rateInBounds = cfg.minRate <= cfg.rate && cfg.rate <= MAX_RATE_E6;

  // History.VaultCoversDebts (#L145-L148): pendingClaims + activeQuote <= vault.
  const vaultCoversDebts = cfg.pendingClaims + cfg.activeQuote <= state.vault.held;

  // StartEpoch.SellsOnlyWhatIsThere (#L112-L114): activeQuote = pot, pending + pot <= vault at start.
  const started = state.epochs;
  const sellsOnly = started.every((ep) => {
    if (ep.heldAtStart === undefined) return true;
    const a = auditStartValues({
      held: ep.heldAtStart, pending: ep.pendingAtStart, over: ep.overAtStart,
      minBatch: setup.minBatch, rate: ep.rateBefore,
    });
    return ep.pot === a.pot && ep.virtBids === a.virtBids && ep.pendingAtStart + ep.pot <= ep.heldAtStart;
  });

  // StartEpoch.OpensTheNextEpoch (#L118-L123): epochId = previous + 1, endSlot = start + epochSlots, no bids yet at open.
  const opensNext = started.every((ep, i) => {
    if (ep.epochId !== BigInt(i + 1) || ep.endSlot !== ep.startSlot + cfg.epochSlots) return false;
    if (ep.heldAtStart === undefined) return true;
    const a = auditStartValues({
      held: ep.heldAtStart, pending: ep.pendingAtStart, over: ep.overAtStart,
      minBatch: setup.minBatch, rate: ep.rateBefore,
    });
    return ep.pot === a.pot && ep.virtBids === a.virtBids;
  });

  // StartEpoch.NoReserveOnlyWhenOver (#L137-L138): rate > 0 and virtBids = 0 implies over.
  const noReserve = started.every((ep) => !(ep.rateBefore > 0n && ep.virtBids === 0n) || ep.overAtStart === true);

  // History.BidsCounted (#L78-L85): open receipts of an epoch never exceed its total; an unsettled epoch's
  // receipts add up exactly and fit in 64 bits with the reserve bid.
  const bidsCounted = started.every((ep) => {
    const open = ep.receipts.filter((r) => !r.claimed).reduce((acc, r) => acc + r.amount, 0n);
    const all = ep.receipts.reduce((acc, r) => acc + r.amount, 0n);
    if (!ep.settled) return all === ep.totalBids && ep.totalBids + ep.virtBids < 2n ** 64n;
    return open <= ep.totalBids;
  });

  // History.EscrowHoldsBids (#L152-L154): while an epoch is not settled, totalBids <= escrow.
  const escrowHolds = !active || active.totalBids <= state.vault.escrow;

  const settled = started.filter((ep) => ep.settled);

  // SettleEpoch.PotIsShared (#L131-L134): quotePaid = paid, pending grows by paid, paid <= pot.
  const potShared = settled.every((ep) => {
    const paid = ep.totalBids === 0n ? 0n : (ep.pot * ep.totalBids) / (ep.totalBids + ep.virtBids);
    const pendingGrew = ep.pendingBefore === undefined || ep.pendingAfterSettle === undefined
      ? true
      : ep.pendingAfterSettle === ep.pendingBefore + ep.quotePaid;
    return ep.quotePaid === paid && ep.quotePaid <= ep.pot && pendingGrew;
  });

  // SettleEpoch.SettlesTheEpoch (#L153-L156): the epoch is settled and records quotePaid (checked with PotIsShared).
  // SettleEpoch.SetsTheNextRate (#L160-L164): next rate = newRate, within [minRate, MAX], never more than double.
  const setsRate = settled.every((ep) => {
    const want = auditNewRate({ pot: ep.pot, virtBids: ep.virtBids, total: ep.totalBids, rate: ep.rateBefore, minRate: cfg.minRate });
    const bounded = cfg.minRate <= ep.rateBefore && ep.rateBefore <= MAX_RATE_E6
      ? cfg.minRate <= ep.rateAfter && ep.rateAfter <= MAX_RATE_E6 && ep.rateAfter <= 2n * ep.rateBefore
      : true;
    return ep.rateAfter === want && bounded;
  });

  // History.SharesCovered (#L88-L91): open receipts of settled epochs are owed no more than pendingClaims.
  let openOwed = 0n;
  for (const ep of settled) {
    for (const r of ep.receipts) if (!r.claimed) openOwed += receiptShare(ep, r);
  }
  const sharesCovered = openOwed <= cfg.pendingClaims;

  // History.ClaimsWithinPot (#L197-L200): claims of one epoch together pay at most that epoch's pot.
  const claimsWithinPot = settled.every((ep) => {
    const paidOut = ep.receipts.filter((r) => r.claimed).reduce((acc, r) => acc + (r.paidAmount ?? 0n), 0n);
    return paidOut <= ep.pot;
  });

  // ClaimQuote.OwesLess (#L109-L112): pendingClaims falls by exactly what is paid.
  const owesLess = claims.every((c) => c.pendingAfter === c.pendingBefore - c.pay);

  // EveryBidderPaid.EveryShareIsPaid (#L136-L140): every open receipt of a settled epoch can be claimed and
  // is paid exactly its share. Checked by claiming them all, in order, on a copy of the state.
  let everyShare = true;
  let claimNote = "No settled receipt is waiting.";
  const waiting = settled.flatMap((ep) => ep.receipts.filter((r) => !r.claimed).map((r) => ({ ep, r })));
  if (waiting.length > 0) {
    let copy = state;
    let paidCount = 0;
    for (const { ep, r } of waiting) {
      const want = receiptShare(ep, r);
      const res = claimQuote(copy, { epochId: ep.epochId, bidder: r.bidder });
      if (!res.ok || res.plan.pay !== want) { everyShare = false; break; }
      copy = res.state;
      paidCount += 1;
    }
    claimNote = everyShare
      ? `${paidCount} waiting receipt${paidCount === 1 ? "" : "s"} claimed in a dry run, each paid exactly its share.`
      : "A waiting receipt could not be claimed for exactly its share.";
  } else if (claims.length > 0) {
    everyShare = settled.every((ep) => ep.receipts.every((r) => !r.claimed || r.paidAmount === receiptShare(ep, r)));
    claimNote = `${claims.length} claim${claims.length === 1 ? "" : "s"} made, each paid exactly its share.`;
  }

  const yn = (b) => (b ? "pass" : "fail");
  return [
    {
      id: "LimitsOk", step: "InitReward", title: "InitReward.LimitsOk",
      promise: "32 <= epochSlots <= 216000, 1 <= minBatch <= 4611686018427, and 1 <= minRate <= rate <= 10^12.",
      status: yn(limitsOk),
      witness: `slots=${formatBigInt(setup.epochSlots)}, minBatch=${formatBigInt(setup.minBatch)}, rate=${formatBigInt(setup.rate)}, minRate=${formatBigInt(setup.minRate)}`,
      leanRef: { file: "Percolator/Reward/Audit/InitReward.lean", lineStart: 77, lineEnd: 79 },
    },
    {
      id: "RewardFixed", step: "Global", title: "History.RewardFixed",
      promise: "Of the reward's record only the current epoch, the rate, the open epoch's quote and the unpaid claims ever change, so the lowest rate never changes.",
      status: yn(rewardFixed),
      witness: `epochSlots=${formatBigInt(cfg.epochSlots)}, minBatch=${formatBigInt(cfg.minBatch)}, minRate=${formatBigInt(cfg.minRate)} (as set up)`,
      leanRef: { file: "Percolator/Reward/Audit/History.lean", lineStart: 61, lineEnd: 67 },
    },
    {
      id: "RateStaysInBounds", step: "Global", title: "History.RateStaysInBounds",
      promise: "The reserve rate of every reward is always within the reward's own lowest rate and 10^12.",
      status: yn(rateInBounds),
      witness: `${formatBigInt(cfg.minRate)} <= ${formatBigInt(cfg.rate)} <= 1,000,000,000,000`,
      leanRef: { file: "Percolator/Reward/Audit/History.lean", lineStart: 203, lineEnd: 205 },
    },
    {
      id: "VaultCoversDebts", step: "Global", title: "History.VaultCoversDebts",
      promise: "The pot that is shown and all that is owed are really in the quote vault.",
      status: yn(vaultCoversDebts),
      witness: `pending ${formatBigInt(cfg.pendingClaims)} + active ${formatBigInt(cfg.activeQuote)} <= held ${formatBigInt(state.vault.held)}`,
      leanRef: { file: "Percolator/Reward/Audit/History.lean", lineStart: 145, lineEnd: 148 },
    },
    {
      id: "SellsOnlyWhatIsThere", step: "StartEpoch", title: "StartEpoch.SellsOnlyWhatIsThere",
      promise: "The new pot is what the vault holds and nobody is owed, or the largest part of it whose reserve bid stays within MAX_VIRT_BIDS.",
      status: yn(sellsOnly),
      witness: started.length ? `${started.length} epoch${started.length === 1 ? "" : "s"}: pot and virtBids match the Audit definition` : "No epoch started yet",
      leanRef: { file: "Percolator/Reward/Audit/StartEpoch.lean", lineStart: 112, lineEnd: 114 },
    },
    {
      id: "OpensTheNextEpoch", step: "StartEpoch", title: "StartEpoch.OpensTheNextEpoch",
      promise: "The blank record becomes the next epoch, open from this slot for the reward's number of slots, with the pot, the reserve bid and no bids.",
      status: yn(opensNext),
      witness: started.length ? `epoch numbers 1..${started.length} in order, each ${formatBigInt(cfg.epochSlots)} slots long` : "No epoch started yet",
      leanRef: { file: "Percolator/Reward/Audit/StartEpoch.lean", lineStart: 118, lineEnd: 123 },
    },
    {
      id: "NoReserveOnlyWhenOver", step: "StartEpoch", title: "StartEpoch.NoReserveOnlyWhenOver",
      promise: "A pot is sold without a reserve price only if the market is over.",
      status: yn(noReserve),
      witness: started.length
        ? started.filter((ep) => ep.virtBids === 0n).length + " epoch(s) without a reserve price, all with the market over: " + String(noReserve)
        : "No epoch started yet",
      leanRef: { file: "Percolator/Reward/Audit/StartEpoch.lean", lineStart: 137, lineEnd: 138 },
    },
    {
      id: "BidsCounted", step: "SubmitBid", title: "History.BidsCounted",
      promise: "The open receipts of an epoch never say more than the epoch counted; an unsettled epoch's receipts add up exactly.",
      status: yn(bidsCounted),
      witness: active ? `open epoch #${formatBigInt(active.epochId)}: receipts sum to ${formatBigInt(active.totalBids)}` : `${started.length} epoch(s) checked`,
      leanRef: { file: "Percolator/Reward/Audit/History.lean", lineStart: 78, lineEnd: 85 },
    },
    {
      id: "EscrowHoldsBids", step: "SubmitBid", title: "History.EscrowHoldsBids",
      promise: "While an epoch is not settled, the escrow holds all the tokens bid in it.",
      status: yn(escrowHolds),
      witness: active
        ? `totalBids ${formatBigInt(active.totalBids)} <= escrow ${formatBigInt(state.vault.escrow)}`
        : "No open epoch",
      leanRef: { file: "Percolator/Reward/Audit/History.lean", lineStart: 152, lineEnd: 154 },
    },
    {
      id: "PotIsShared", step: "SettleEpoch", title: "SettleEpoch.PotIsShared",
      promise: "The bidders are owed their part of the pot, and no more than the pot.",
      status: yn(potShared),
      witness: settled.length ? `${settled.length} settled epoch(s): quotePaid = floor(pot * B / (B + V)) <= pot` : "Settle an epoch to check",
      leanRef: { file: "Percolator/Reward/Audit/SettleEpoch.lean", lineStart: 131, lineEnd: 134 },
    },
    {
      id: "SetsTheNextRate", step: "SettleEpoch", title: "SettleEpoch.SetsTheNextRate",
      promise: "The next epoch's rate is the one defined above. From a rate within its bounds it stays within them, and it never more than doubles.",
      status: yn(setsRate),
      witness: settled.length
        ? `last: ${formatBigInt(settled[settled.length - 1].rateBefore)} -> ${formatBigInt(settled[settled.length - 1].rateAfter)}`
        : `Current rate=${formatBigInt(cfg.rate)}`,
      leanRef: { file: "Percolator/Reward/Audit/SettleEpoch.lean", lineStart: 160, lineEnd: 164 },
    },
    {
      id: "SharesCovered", step: "ClaimQuote", title: "History.SharesCovered",
      promise: "All the open receipts of settled epochs of a reward together are owed no more than the reward records.",
      status: yn(sharesCovered),
      witness: `open shares ${formatBigInt(openOwed)} <= pendingClaims ${formatBigInt(cfg.pendingClaims)}`,
      leanRef: { file: "Percolator/Reward/Audit/History.lean", lineStart: 88, lineEnd: 91 },
    },
    {
      id: "OwesLess", step: "ClaimQuote", title: "ClaimQuote.OwesLess",
      promise: "What the reward still owes falls by exactly what is paid, and nothing else in the config changes.",
      status: yn(owesLess),
      witness: claims.length ? `${claims.length} claim(s): pendingClaims fell by exactly the amount paid` : "No claim yet",
      leanRef: { file: "Percolator/Reward/Audit/ClaimQuote.lean", lineStart: 109, lineEnd: 112 },
    },
    {
      id: "ClaimsWithinPot", step: "ClaimQuote", title: "History.ClaimsWithinPot",
      promise: "All claims of one epoch together are paid at most that epoch's pot.",
      status: yn(claimsWithinPot),
      witness: settled.length ? `${settled.length} settled epoch(s) checked` : "No settled epoch yet",
      leanRef: { file: "Percolator/Reward/Audit/History.lean", lineStart: 197, lineEnd: 200 },
    },
    {
      id: "EveryShareIsPaid", step: "ClaimQuote", title: "EveryBidderPaid.EveryShareIsPaid",
      promise: "Take any open receipts of settled epochs, in any order: every one of them succeeds, and each receipt gets its share, no more, no less.",
      status: yn(everyShare),
      witness: claimNote,
      leanRef: { file: "Percolator/Reward/Audit/EveryBidderPaid.lean", lineStart: 136, lineEnd: 140 },
    },
  ];
}

// Built-in presets for exploring the Reward auction mechanics.
export const PRESETS = [
  {
    id: "healthy-climb",
    label: "Strong Demand (2x Cap)",
    shortDesc: "3 bidders push totalBids above virtBids; clearing rate climbs up to the 2x cap.",
    params: { epochSlots: 100n, minBatch: 1_000n, rate: 500_000n, minRate: 100_000n },
    initialVault: 10_000n,
    over: false,
    scriptedBids: [
      { bidder: "Alice", amount: 6_000n },
      { bidder: "Bob", amount: 5_000n },
      { bidder: "Carol", amount: 4_000n },
    ],
  },
  {
    id: "quiet-halving",
    label: "Quiet Epoch (Rate Halves)",
    shortDesc: "Bids stay under ceil(virtBids / 4); most of the pot stays unallocated and rate halves.",
    params: { epochSlots: 100n, minBatch: 1_000n, rate: 800_000n, minRate: 100_000n },
    initialVault: 10_000n,
    over: false,
    scriptedBids: [
      { bidder: "Alice", amount: 1_500n },
    ],
  },
  {
    id: "quarter-hold",
    label: "Quarter-Band Hold",
    shortDesc: "Bids land between ceil(virtBids / 4) and virtBids - 1: partial fill, rate stays unchanged.",
    params: { epochSlots: 100n, minBatch: 1_000n, rate: 1_000_000n, minRate: 100_000n },
    initialVault: 10_000n,
    over: false,
    scriptedBids: [
      { bidder: "Alice", amount: 2_500n },
      { bidder: "Bob", amount: 2_000n },
    ],
  },
  {
    id: "dust-sweep",
    label: "Market Over & Dust (#499)",
    shortDesc: "Resolved market with vault < minBatch: dust=true, virtBids=0, first bid takes 100% of pot.",
    params: { epochSlots: 64n, minBatch: 5_000n, rate: 1_000_000n, minRate: 100_000n },
    initialVault: 750n,
    over: true,
    scriptedBids: [
      { bidder: "Alice", amount: 10n },
    ],
  },
  {
    id: "pot-cap-overflow",
    label: "MAX_VIRT_BIDS Pot Cap",
    shortDesc: "Huge vault + high rate hits StartEpoch's pot cap; excess waits for the next epoch.",
    params: { epochSlots: 100n, minBatch: 1_000n, rate: 500_000_000_000n, minRate: 1_000_000n },
    initialVault: 20_000_000_000_000n,
    over: false,
    scriptedBids: [
      { bidder: "Whale", amount: 5_000_000_000_000_000_000n },
    ],
  },
  {
    id: "one-atom-pot",
    label: "One-atom pot (issue #484, item 3)",
    shortDesc: "Known open issue, percolator-lean #484 item 3: a live market with minBatch=1 and 1 unallocated quote atom sells pot=1 with virtBids=1, so the bid is burned and paid=0.",
    issueUrl: "https://github.com/aeyakovenko/percolator-lean/issues/484",
    params: { epochSlots: 64n, minBatch: 1n, rate: 10_000n, minRate: 10_000n },
    initialVault: 1n,
    over: false,
    hiddenUnlessFlag: true,
    scriptedBids: [
      { bidder: "Alice", amount: 1n },
    ],
  },
];

export function getVisiblePresets() {
  return PRESETS.filter((p) => !p.hiddenUnlessFlag || ONE_ATOM_PRESET_ENABLED);
}

export function getPresetById(id) {
  return PRESETS.find((p) => p.id === id) || null;
}

export const WALKTHROUGH_STEPS = [
  {
    step: 1,
    op: "InitReward",
    title: "1. Set the auction rules & fund the vault",
    body: "InitReward locks four immutable limits: epochSlots, minBatch, starting rate (E6), and minRate. Market fees flow into quoteVault.",
    actionLabel: "Load Strong Demand preset",
    leanRef: { file: "Percolator/Reward/Impl/InitReward.lean", lineStart: 87, lineEnd: 94 },
  },
  {
    step: 2,
    op: "StartEpoch",
    title: "2. Open an epoch & set the virtual reserve",
    body: "StartEpoch sells unallocated quote (held - pendingClaims) and adds virtual reserve bids virtBids = ceil(pot * rate / 1,000,000) so low bids cannot drain the pot.",
    actionLabel: "Run StartEpoch",
    leanRef: { file: "Percolator/Reward/Impl/StartEpoch.lean", lineStart: 65, lineEnd: 76 },
  },
  {
    step: 3,
    op: "SubmitBid",
    title: "3. Bidders deposit target tokens into escrow",
    body: "Anyone can bid target tokens while slot < endSlot. Every bid enters targetEscrow and is counted on the bidder's receipt and the epoch total.",
    actionLabel: "Place 3 sample bids",
    leanRef: { file: "Percolator/Reward/Impl/SubmitBid.lean", lineStart: 76, lineEnd: 81 },
  },
  {
    step: 4,
    op: "SettleEpoch",
    title: "4. Settle, burn all bids & adapt the next rate",
    body: "At slot >= endSlot, SettleEpoch burns 100% of escrowed bids, books paid = floor(pot * total / (total + virtBids)) into pendingClaims, and updates rate (up to 2x, hold, or halve down to minRate).",
    actionLabel: "Warp to endSlot & Settle",
    leanRef: { file: "Percolator/Reward/Impl/SettleEpoch.lean", lineStart: 78, lineEnd: 96 },
  },
  {
    step: 5,
    op: "ClaimQuote",
    title: "5. Bidders claim their quote share & close receipts",
    body: "Each bidder calls ClaimQuote to withdraw floor(pot * bid / (total + virtBids)) from quoteVault. Individual floor rounding can leave 1-2 atoms of dust inside pendingClaims.",
    actionLabel: "Claim all settled receipts",
    leanRef: { file: "Percolator/Reward/Impl/ClaimQuote.lean", lineStart: 60, lineEnd: 64 },
  },
];
