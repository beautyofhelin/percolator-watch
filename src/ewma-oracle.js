// Faithful BigInt port of Percolator EWMA Oracle Init, Crank, and Funding premium decay.
// Source: aeyakovenko/percolator-lean at commit dcb141e039f59856d5ee39aa7a12546f18e4e0a9
//   Percolator/Layout.lean (constants & error codes)
//   Percolator/Oracle/Impl/Ewma.lean (evBudgetOkU64, stepTowardU64, clampToBand, crankPlan, quoteOf)
//   Percolator/Oracle/Impl/EwmaInitPlan.lean (initPlan)
//   Percolator/Core/Impl/Funding.lean (top, speed, sizeOf, signed, left, premiumAt)

import { quoteOfPyth, parseDecimalPrice, formatE6, FIXED_LEAN_COMMIT } from "./quote-of.js";
export { FIXED_LEAN_COMMIT };

export const LEAN_COMMIT = "dcb141e039f59856d5ee39aa7a12546f18e4e0a9";
export const LEAN_BASE = `https://github.com/aeyakovenko/percolator-lean/blob/${LEAN_COMMIT}`;

export const POS_SCALE = 1_000_000n;
export const BPS_DEN = 10_000n; // $0.01 at E6
export const MAX_PRICE = 1_000_000_000_000n; // $1,000,000 at E6
export const MAX_STALENESS = 1_512_000n; // ~1 week at 400ms/slot
export const SLOTS_PER_8H = 72_000n;
export const PREM_ZERO = 0x4000000000000000n; // 2^62
export const PREM_FULL = 1_000_000_000_000n; // 10^12 (10^8 = 1 bps)
export const MAX_FUND_8H_BPS = 1_000n;
export const MAX_MARK_HORIZON_SLOTS = 10_000_000n;
export const MAX_FEED_AGE = 9_000n;

export const FEED_KINDS = Object.freeze({
  CUSTOM: 0,
  PYTH_V2: 1,
  CHAINLINK: 2,
  SWITCHBOARD: 3,
});

export const ERRORS = Object.freeze({
  INVALID_PARAMS: { name: "PErr.invalidParams", code: 103 },
  FEED_STALE: { name: "OErr.feedStale", code: 300 },
  BAD_FEED_FORMAT: { name: "OErr.badFeedFormat", code: 304 },
  BAD_FEE_BUDGET: { name: "EErr.badFeeBudget", code: 704 },
});

export function leanUrl(file, lineStart, lineEnd) {
  const hash = lineEnd ? `#L${lineStart}-L${lineEnd}` : `#L${lineStart}`;
  return `${LEAN_BASE}/${file}${hash}`;
}

/** Translate a citation at dcb141e0 to the same code at 2305864f. */
export function fixedCitation(url, cite) {
  const prefix = `${LEAN_BASE}/`;
  if (!url || !url.startsWith(prefix)) return { url, cite };
  const [file, frag = ""] = url.slice(prefix.length).split("#");
  const m = /^L(\d+)(?:-L(\d+))?$/.exec(frag);
  if (!m) return { url, cite };
  let s = Number(m[1]);
  let e = m[2] ? Number(m[2]) : s;
  if (file === "Percolator/Oracle/Impl/Ewma.lean") {
    if (s === 240 && e === 246) { s = 243; e = 250; }
    else if (s === 1 && e === 246) { e = 250; }
    else {
      const shift = (n) => n + (n >= 237 ? 3 : n >= 137 ? 2 : 0);
      s = shift(s); e = shift(e);
    }
  } else if (file === "Percolator/Oracles/Audit/EwmaCrank.lean") {
    const shift = (n) => n + (n >= 174 ? 5 : n >= 61 ? 4 : n >= 13 ? 2 : 0);
    s = shift(s); e = shift(e);
  }
  const end = m[2] ? `-L${e}` : "";
  return {
    url: `https://github.com/aeyakovenko/percolator-lean/blob/${FIXED_LEAN_COMMIT}/${file}#L${s}${end}`,
    cite: cite ? cite.replace(/:\d+(?:-\d+)?$/, m[2] ? `:${s}-${e}` : `:${s}`) : cite,
  };
}

function citeFixed(value, seen = new Map()) {
  if (!value || typeof value !== "object") return value;
  if (seen.has(value)) return seen.get(value);
  const out = Array.isArray(value) ? [] : {};
  seen.set(value, out);
  for (const [k, v] of Object.entries(value)) out[k] = citeFixed(v, seen);
  if (typeof value.url === "string") {
    const moved = fixedCitation(value.url, value.cite);
    out.url = moved.url;
    if (value.cite !== undefined) out.cite = moved.cite;
  }
  return out;
}

const minBig = (a, b) => (a < b ? a : b);
const maxBig = (a, b) => (a > b ? a : b);

/** Exact floor(a * b / c) matching Query.Scalar.mulDiv on non-negative integers. */
export function mulDiv(a, b, c) {
  a = BigInt(a);
  b = BigInt(b);
  c = BigInt(c);
  if (c === 0n) throw new RangeError("mulDiv division by zero");
  return (a * b) / c;
}

/**
 * Exact integer EV <= 0 birth-check predicate.
 * Ewma.lean lines 46-51:
 *   2 * max(maxFundBps, maxMoveBps) * decaySlots * (markHorizonSlots + 72_000)
 *     <= irrecFeeBps * 72_000 * markHorizonSlots
 */
export function evBudgetOkU64(maxMoveBps, maxFundBps, decaySlots, irrecFeeBps, markHorizonSlots) {
  maxMoveBps = BigInt(maxMoveBps);
  maxFundBps = BigInt(maxFundBps);
  decaySlots = BigInt(decaySlots);
  irrecFeeBps = BigInt(irrecFeeBps);
  markHorizonSlots = BigInt(markHorizonSlots);

  const effRate = maxFundBps > maxMoveBps ? maxFundBps : maxMoveBps;
  const lhs = 2n * effRate * decaySlots * (markHorizonSlots + SLOTS_PER_8H);
  const rhs = irrecFeeBps * SLOTS_PER_8H * markHorizonSlots;
  const ok = lhs <= rhs;
  const ratioPct = rhs === 0n ? Infinity : Number((lhs * 10000n) / rhs) / 100;

  // Compute max allowed decay for the given horizon & fee, and min required horizon for the given decay & fee.
  const denomDecay = 2n * effRate * (markHorizonSlots + SLOTS_PER_8H);
  const maxAllowedDecay = denomDecay > 0n ? rhs / denomDecay : 0n;

  const hCoeff = irrecFeeBps * SLOTS_PER_8H - 2n * effRate * decaySlots;
  let minRequiredHorizon = null;
  if (hCoeff > 0n) {
    const num = 2n * effRate * decaySlots * SLOTS_PER_8H;
    minRequiredHorizon = (num + hCoeff - 1n) / hCoeff;
  }

  return {
    ok,
    effRate,
    lhs,
    rhs,
    ratioPct,
    maxAllowedDecay,
    minRequiredHorizon,
  };
}

/**
 * Pack funding config word the way Core Market stores it:
 *   bits 48..63 = decaySlots, bits 32..47 = maxFundBps.
 */
export function packFundingCfg(maxFundBps, decaySlots) {
  return ((BigInt(decaySlots) & 0xffffn) << 48n) | ((BigInt(maxFundBps) & 0xffffn) << 32n);
}

/**
 * Port of Percolator/Oracle/Impl/EwmaInitPlan.lean lines 38-56.
 * Evaluates every Init requirement and returns both the exact Lean result and a full rule breakdown.
 */
export function initPlan(args, mkt) {
  const feedKind = Number(args.feedKind ?? FEED_KINDS.PYTH_V2);
  const band = BigInt(args.band);
  const maxAge = BigInt(args.maxAge);
  const maxConf = BigInt(args.maxConf);
  const horizon = BigInt(args.horizon);
  const maxDrift = BigInt(args.maxDrift);

  const mark = BigInt(mkt.mark);
  const maxMove = BigInt(mkt.maxMove);
  const imBps = BigInt(mkt.imBps);
  const mmBps = BigInt(mkt.mmBps);
  const tradeFee = BigInt(mkt.tradeFee);
  const maxFund = BigInt(mkt.maxFund);
  const decay = BigInt(mkt.decay);
  const funding = packFundingCfg(maxFund, decay);

  const bandMaxBps = imBps > mmBps ? ((imBps - mmBps) * BPS_DEN) / (BPS_DEN + mmBps) : 0n;
  const ev = evBudgetOkU64(maxMove, maxFund, decay, tradeFee, horizon);

  const checks = [
    {
      id: "market-bounds",
      label: "Market mark & maxMove bounds",
      ok: (mark === 0n || mark >= BPS_DEN) && mark <= MAX_PRICE && maxMove >= 2n && maxMove <= BPS_DEN,
      error: ERRORS.INVALID_PARAMS,
      detail: `mark=${formatE6(mark)}, maxMove=${maxMove} bps (needs 2..10000; mark 0 or >= $0.01)`,
      url: leanUrl("Percolator/Oracle/Impl/EwmaInitPlan.lean", 40, 41),
      cite: "EwmaInitPlan.lean:40-41",
    },
    {
      id: "margin-order",
      label: "Maintenance margin <= initial margin <= 100%",
      ok: mmBps <= imBps && imBps <= BPS_DEN,
      error: ERRORS.INVALID_PARAMS,
      detail: `mm=${mmBps} bps, im=${imBps} bps`,
      url: leanUrl("Percolator/Oracle/Impl/EwmaInitPlan.lean", 43, 43),
      cite: "EwmaInitPlan.lean:43",
    },
    {
      id: "after-hours-band",
      label: "After-hours drift band fits inside IM - MM cushion",
      ok: band !== 0n && band * (BPS_DEN + mmBps) <= (imBps - mmBps) * BPS_DEN,
      error: ERRORS.INVALID_PARAMS,
      detail: `band=${band} bps <= max ${bandMaxBps} bps (from IM ${imBps} - MM ${mmBps} bps)`,
      url: leanUrl("Percolator/Oracle/Impl/EwmaInitPlan.lean", 44, 45),
      cite: "EwmaInitPlan.lean:44-45",
    },
    {
      id: "feed-kind",
      label: "Feed format has a registered reader",
      ok: feedKind === 0 || feedKind === 1 || feedKind === 2 || feedKind === 3,
      error: ERRORS.BAD_FEED_FORMAT,
      detail: `feedKind=${feedKind} (0 Custom, 1 Pyth V2, 2 Chainlink, 3 Switchboard)`,
      url: leanUrl("Percolator/Oracle/Impl/EwmaInitPlan.lean", 47, 47),
      cite: "EwmaInitPlan.lean:47",
    },
    {
      id: "feed-limits",
      label: "Age, confidence, horizon, and maxDrift bounds",
      ok:
        maxAge >= 1n &&
        maxAge <= MAX_FEED_AGE &&
        maxConf <= BPS_DEN &&
        horizon >= 1n &&
        horizon <= MAX_MARK_HORIZON_SLOTS &&
        maxDrift <= MAX_STALENESS,
      error: ERRORS.INVALID_PARAMS,
      detail: `maxAge=${maxAge} (1..9000), maxConf=${maxConf} bps, horizon=${horizon}, maxDrift=${maxDrift}`,
      url: leanUrl("Percolator/Oracle/Impl/EwmaInitPlan.lean", 48, 49),
      cite: "EwmaInitPlan.lean:48-49",
    },
    {
      id: "funding-fee-bounds",
      label: "Trade fee > 0, decay >= 1, and maxMove <= maxFund <= 1000 bps",
      ok:
        funding !== 0n &&
        tradeFee > 0n &&
        tradeFee <= BPS_DEN &&
        decay >= 1n &&
        maxMove <= maxFund &&
        maxFund <= MAX_FUND_8H_BPS,
      error: ERRORS.BAD_FEE_BUDGET,
      detail: `tradeFee=${tradeFee} bps, decay=${decay} slots, maxMove=${maxMove} <= maxFund=${maxFund} <= 1000 bps`,
      url: leanUrl("Percolator/Oracle/Impl/EwmaInitPlan.lean", 53, 54),
      cite: "EwmaInitPlan.lean:53-54",
    },
    {
      id: "ev-budget",
      label: "EV <= 0 birth-check (outage drift cannot pay after fees)",
      ok: ev.ok,
      error: ERRORS.BAD_FEE_BUDGET,
      detail: `LHS ${ev.lhs.toLocaleString("en-US")} ${ev.ok ? "<=" : ">"} RHS ${ev.rhs.toLocaleString("en-US")} (${Number.isFinite(ev.ratioPct) ? ev.ratioPct.toFixed(1) + "%" : "∞"} of fee budget)`,
      url: leanUrl("Percolator/Oracle/Impl/Ewma.lean", 46, 51),
      cite: "Ewma.lean:46-51",
    },
  ];

  const firstFail = checks.find((c) => !c.ok) || null;
  return {
    ok: !firstFail,
    decay: firstFail ? null : decay,
    error: firstFail ? firstFail.error : null,
    failedRule: firstFail,
    checks,
    bandMaxBps,
    ev,
  };
}

/* ---------- Core/Impl/Funding.lean premium decay ---------- */

/** Funding.top: min(maxFundBps, maxMoveBps) * 10^8 (Funding.lean:16). */
export function fundingTop(maxFundBps, maxMoveBps) {
  return minBig(BigInt(maxFundBps), BigInt(maxMoveBps)) * 100_000_000n;
}

/** Funding.speed: top / decaySlots (Funding.lean:19-21). */
export function fundingSpeed(decaySlots, top) {
  decaySlots = BigInt(decaySlots);
  top = BigInt(top);
  return decaySlots === 0n ? 0n : top / decaySlots;
}

/** Convert signed basis points (e.g. +300 or -250) to Core's stored UInt64 premium around PREM_ZERO. */
export function premFromBps(bps) {
  const b = BigInt(Math.round(Number(bps)));
  return PREM_ZERO + b * 100_000_000n;
}

/** Convert Core's stored UInt64 premium back to signed basis points (float for display). */
export function premToBps(stored) {
  stored = BigInt(stored);
  if (stored === 0n) return 0;
  const diff = stored >= PREM_ZERO ? stored - PREM_ZERO : -(PREM_ZERO - stored);
  return Number(diff) / 1e8;
}

/** Funding.premiumAt (Funding.lean:33-34). */
export function premiumAt(speed, stored, sinceSlot, nowSlot) {
  speed = BigInt(speed);
  stored = BigInt(stored);
  sinceSlot = BigInt(sinceSlot);
  nowSlot = BigInt(nowSlot);

  const size = stored >= PREM_ZERO ? stored - PREM_ZERO : PREM_ZERO - stored;
  const elapsed = nowSlot > sinceSlot ? nowSlot - sinceSlot : 0n;
  let left;
  if (speed === 0n) {
    left = size;
  } else if (size / speed < elapsed) {
    left = 0n;
  } else {
    left = size - speed * elapsed;
  }
  return stored >= PREM_ZERO ? PREM_ZERO + left : PREM_ZERO - left;
}

/* ---------- Ewma.lean crank primitives ---------- */

/** Ewma.lean lines 55-65. */
export function stepTowardU64(curMark, target, maxStep, isEmpty) {
  curMark = BigInt(curMark);
  target = BigInt(target);
  maxStep = BigInt(maxStep);
  if (isEmpty) return target;
  if (target >= curMark) {
    const d = target - curMark;
    const s = d < maxStep ? d : maxStep;
    return curMark + s;
  }
  const d = curMark - target;
  const s = d < maxStep ? d : maxStep;
  return curMark - s;
}

/** Ewma.lean lines 115-122. */
export function clampToBand(mark, cand, lastLive, d, up) {
  mark = BigInt(mark);
  cand = BigInt(cand);
  lastLive = BigInt(lastLive);
  d = BigInt(d);
  if (up) {
    const hi = d <= MAX_PRICE && lastLive <= MAX_PRICE - d ? lastLive + d : MAX_PRICE;
    if (mark >= hi) return mark;
    return cand <= hi ? cand : hi;
  }
  const lo = lastLive > d && lastLive - d > BPS_DEN ? lastLive - d : BPS_DEN;
  if (mark <= lo) return mark;
  return cand >= lo ? cand : lo;
}

/**
 * Port of Percolator/Oracle/Impl/Ewma.lean crankPlan (lines 125-174),
 * with optional quoteOf pre-check for raw decimal / Pyth prices (lines 240-246).
 */
export function crankPlan(input) {
  const result = crankPlanAtVersion(input);
  return input.version === "after" ? citeFixed(result) : result;
}

function crankPlanAtVersion(input) {
  const after = input.version === "after";
  const cfg = {
    lastLive: BigInt(input.cfg.lastLive),
    liveSlot: BigInt(input.cfg.liveSlot),
    maxDrift: BigInt(input.cfg.maxDrift),
    decay: BigInt(input.cfg.decay),
    horizon: BigInt(input.cfg.horizon),
    maxConf: BigInt(input.cfg.maxConf),
    maxAge: BigInt(input.cfg.maxAge),
    band: BigInt(input.cfg.band),
  };
  const m = {
    mark: BigInt(input.mkt.mark),
    lastSlot: BigInt(input.mkt.lastSlot),
    maxMove: BigInt(input.mkt.maxMove),
    empty: Boolean(input.mkt.empty),
    premium: BigInt(input.mkt.premium),
  };
  const slot = BigInt(input.slot);
  const feed = {
    fresh: Boolean(input.feed.fresh),
    price: BigInt(input.feed.price),
    conf: BigInt(input.feed.conf),
    rawText: input.feed.rawText ?? null,
  };

  // Optional quoteOf pre-check when raw decimal text is provided (e.g. sub-$0.000001 #519 scenario)
  let quoteCheck = null;
  if (feed.rawText != null) {
    const parsed = parseDecimalPrice(feed.rawText);
    if (parsed.ok && !parsed.negative) {
      let p = parsed.price;
      let e = parsed.expo;
      if (e < -18 && p !== 0n) {
        p = p / 10n ** BigInt(-18 - e);
        e = -18;
      }
      const q = quoteOfPyth(p, e, feed.fresh, after ? "after" : "before");
      quoteCheck = { ...q, rawText: feed.rawText };
      if (q.status === "refused") {
        const err = q.error === "OErr.badFeedFormat" ? ERRORS.BAD_FEED_FORMAT : ERRORS.INVALID_PARAMS;
        return {
          ok: false,
          out: null,
          error: err,
          mode: "refused",
          reasonCode: q.scaled === 0n && feed.fresh ? "QUOTE_FLOOR_ZERO" : "QUOTE_REJECTED",
          reason:
            q.scaled === 0n && feed.fresh
              ? (!after && q.seen.fits && q.error === "PErr.invalidParams"
                  ? `Before the fix (dcb141e0): quoteOf floored ${feed.rawText} to 0 in E6 and rejected the fresh feed (issue #519, fixed in 2305864f).`
                  : `quoteOf rejected the feed (${q.error}).`)
              : `quoteOf rejected the feed (${q.error}).`,
          cite: "Ewma.lean:240-246",
          url: leanUrl("Percolator/Oracle/Impl/Ewma.lean", 240, 246),
          trace: { cfg, m, slot, feed, quoteCheck },
        };
      }
      feed.price = q.scaled;
    }
  }

  // Line 128-129: mark & maxMove bounds
  if (!((m.mark === 0n || m.mark >= BPS_DEN) && m.mark <= MAX_PRICE && m.maxMove >= 2n && m.maxMove <= BPS_DEN)) {
    return {
      ok: false,
      out: null,
      error: ERRORS.INVALID_PARAMS,
      mode: "refused",
      reasonCode: "BAD_MKT_BOUNDS",
      reason: "Market mark or maxMove is outside the bounds accepted by crankPlan.",
      cite: "Ewma.lean:127-128",
      url: leanUrl("Percolator/Oracle/Impl/Ewma.lean", 127, 128),
      trace: { cfg, m, slot, feed, quoteCheck },
    };
  }

  // Line 131: first price check
  if (!(m.mark !== 0n || (m.empty && feed.price >= BPS_DEN))) {
    return {
      ok: false,
      out: null,
      error: ERRORS.INVALID_PARAMS,
      mode: "refused",
      reasonCode: "FIRST_PRICE_INVALID",
      reason: "A market with mark = 0 must be empty and receive a first price of at least $0.01.",
      cite: "Ewma.lean:130-131",
      url: leanUrl("Percolator/Oracle/Impl/Ewma.lean", 130, 131),
      trace: { cfg, m, slot, feed, quoteCheck },
    };
  }

  // Line 133: one step per slot
  if (!(slot > m.lastSlot)) {
    return {
      ok: false,
      out: null,
      error: ERRORS.FEED_STALE,
      mode: "refused",
      reasonCode: "SAME_OR_PAST_SLOT",
      reason: `One crank per slot: slot ${slot} must be greater than lastSlot ${m.lastSlot}.`,
      cite: "Ewma.lean:133",
      url: leanUrl("Percolator/Oracle/Impl/Ewma.lean", 133, 133),
      trace: { cfg, m, slot, feed, quoteCheck },
    };
  }

  const halfStep = slot === m.lastSlot + 1n;
  const stepBps = halfStep ? m.maxMove >> 1n : m.maxMove;
  const allowed = mulDiv(m.mark, stepBps, BPS_DEN);
  const confLimit = mulDiv(feed.price, cfg.maxConf, BPS_DEN);
  const confLimitOk = feed.conf <= confLimit;
  // 2305864f: also good when price plus confidence is at most $0.01, whatever maxConf says.
  const cheap = after && feed.price <= BPS_DEN && feed.conf <= BPS_DEN - feed.price;
  const confOk = confLimitOk || cheap;
  const usable = feed.fresh && feed.price > 0n && confOk;
  const target = feed.price < BPS_DEN ? BPS_DEN : feed.price;

  const d = mulDiv(cfg.lastLive, cfg.band, BPS_DEN);
  const bandHi = d <= MAX_PRICE && cfg.lastLive <= MAX_PRICE - d ? cfg.lastLive + d : MAX_PRICE;
  const bandLo = cfg.lastLive > d && cfg.lastLive - d > BPS_DEN ? cfg.lastLive - d : BPS_DEN;

  // Line 141-142: UnderAPenny (#497)
  if (m.mark === BPS_DEN && cfg.lastLive <= BPS_DEN && !(usable && feed.price >= BPS_DEN)) {
    return {
      ok: false,
      out: null,
      error: ERRORS.FEED_STALE,
      mode: "refused",
      reasonCode: "UNDER_A_PENNY",
      reason:
        "UnderAPenny (#497): at $0.01 with lastLive <= $0.01, only a usable feed >= $0.01 is accepted. The oracle goes stale so wind-down can start.",
      cite: "EwmaCrank.lean:292-294",
      url: leanUrl("Percolator/Oracles/Audit/EwmaCrank.lean", 292, 294),
      trace: {
        cfg, m, slot, feed, quoteCheck,
        halfStep, stepBps, allowed, confLimit, confLimitOk, cheap, confOk, usable, target, d, bandLo, bandHi,
      },
    };
  }

  // Lines 144-164: outage drift calculation
  const up = m.premium > PREM_ZERO;
  const mag = m.premium === 0n ? 0n : up ? m.premium - PREM_ZERO : PREM_ZERO - m.premium;
  const cap = m.maxMove * 100n * POS_SCALE;
  const prem = mag < cap ? mag : cap;
  const since = slot - m.lastSlot;
  const dt = since < cfg.decay ? since : cfg.decay;
  const perHorizon = mulDiv(m.mark, prem, PREM_FULL);
  const a = cfg.horizon === 0n ? m.lastSlot : m.lastSlot % cfg.horizon;
  const upTo = cfg.horizon === 0n ? 0n : mulDiv(perHorizon, a + dt, cfg.horizon);
  const before = cfg.horizon === 0n ? 0n : mulDiv(perHorizon, a, cfg.horizon);
  const raw = upTo - before;
  const nudge = raw < allowed ? raw : allowed;
  const cand = up
    ? nudge <= MAX_PRICE - m.mark
      ? m.mark + nudge
      : MAX_PRICE
    : m.mark > nudge && m.mark - nudge > BPS_DEN
      ? m.mark - nudge
      : BPS_DEN;
  const drift = clampToBand(m.mark, cand, cfg.lastLive, d, up);
  // Match Lean UInt64 subtraction: if slot < liveSlot it wraps to >= 2^64 - liveSlot (> maxDrift).
  const driftAge = slot >= cfg.liveSlot ? slot - cfg.liveSlot : (1n << 64n) - (cfg.liveSlot - slot);
  const withinMaxDrift = slot >= cfg.liveSlot && driftAge <= cfg.maxDrift;

  // Line 166-167: C-1 outage drift guard
  if (!(usable || (!m.empty && cfg.lastLive !== 0n && drift !== m.mark && withinMaxDrift))) {
    let reasonCode = "DRIFT_BLOCKED";
    let reason = "Feed is unusable and outage drift is not permitted.";
    if (m.empty) {
      reasonCode = "EMPTY_NO_DRIFT";
      reason = "Feed is unusable and the market is empty, so outage drift is refused (OErr.feedStale).";
    } else if (cfg.lastLive === 0n) {
      reasonCode = "NO_LAST_LIVE";
      reason = "Feed is unusable and lastLive is 0, so outage drift is refused.";
    } else if (!withinMaxDrift) {
      reasonCode = "MAX_DRIFT_EXCEEDED";
      reason = `Outage lasted ${driftAge} slots (> maxDrift ${cfg.maxDrift}). Every crank is refused until a good feed returns.`;
    } else if (drift === m.mark) {
      reasonCode = "C1_REPEAT_GUARD";
      reason =
        "C-1 guard: with the feed down, drift equals current mark (band edge hit or premium too small). Refused so lastOracleSlot cannot stay fresh forever.";
    }
    return {
      ok: false,
      out: null,
      error: ERRORS.FEED_STALE,
      mode: "refused",
      reasonCode,
      reason,
      cite: "Ewma.lean:165-167",
      url: leanUrl("Percolator/Oracle/Impl/Ewma.lean", 165, 167),
      trace: {
        cfg, m, slot, feed, quoteCheck,
        halfStep, stepBps, allowed, confLimit, confLimitOk, cheap, confOk, usable, target,
        up, mag, prem, since, dt, perHorizon, a, raw, nudge, cand, d, bandLo, bandHi, drift, driftAge, withinMaxDrift,
      },
    };
  }

  // Lines 168-174: final mark and lastLive anchor ("near")
  const next = usable ? stepTowardU64(m.mark, target, allowed, m.empty) : drift;
  const lo = minBig(next, target);
  const hi = maxBig(next, target);
  const near = maxBig(lo, minBig(cfg.lastLive, hi));
  const out = {
    mark: next,
    lastLive: usable ? near : cfg.lastLive,
    liveSlot: usable ? slot : cfg.liveSlot,
  };

  const mode = usable ? (m.empty ? "empty-snap" : "live") : "drift";
  const reason = usable
    ? m.empty
      ? "Usable feed on an empty market: mark snaps immediately to target."
      : feed.price < BPS_DEN
        ? "Usable feed below $0.01: target clamped to $0.01 (BPS_DEN), stepping toward it within allowed move."
        : halfStep
          ? "Usable feed on consecutive slot (slot == lastSlot + 1): step limited to half maxMove."
          : "Usable feed: mark steps toward feed price within maxMove."
    : "Feed unusable: mark drifts with decaying market premium inside [lastLive - band, lastLive + band].";
  const shownReason = after && quoteCheck?.seen.tiny
    ? `After the fix (2305864f): quoteOf reads the tiny price as $0.000001. ${reason}`
    : reason;

  return {
    ok: true,
    out,
    error: null,
    mode,
    reasonCode: mode.toUpperCase(),
    reason: shownReason,
    cite: usable ? "Ewma.lean:168-174" : "Ewma.lean:144-174",
    url: leanUrl("Percolator/Oracle/Impl/Ewma.lean", usable ? 168 : 144, 174),
    trace: {
      cfg, m, slot, feed, quoteCheck,
      halfStep, stepBps, allowed, confLimit, confLimitOk, cheap, confOk, usable, target,
      up, mag, prem, since, dt, perHorizon, a, raw, nudge, cand, d, bandLo, bandHi, drift, driftAge, withinMaxDrift,
      next, near,
    },
  };
}

/* ---------- Scenario Engine & Built-in Presets ---------- */

export const DEFAULT_PARAMS = Object.freeze({
  feedKind: FEED_KINDS.PYTH_V2,
  maxMove: 500,       // 5.00% max step per crank (2.50% on consecutive slot)
  maxFund: 500,       // 5.00% per 8h funding cap (>= maxMove)
  decay: 100,         // 100 slots (~40s) premium fade
  tradeFee: 25,       // 25 bps (0.25%) trading fee
  horizon: 5000,      // 5000 slots (~33 min) drift horizon
  imBps: 1000,        // 10.00% initial margin
  mmBps: 500,         // 5.00% maintenance margin
  band: 400,          // 4.00% after-hours band (max allowed = 476 bps)
  maxDrift: 200,      // 200 slots (~80s) max outage drift
  maxConf: 100,       // 1.00% max Pyth confidence ratio
  maxAge: 60,         // 60 seconds max Pyth age
});

export function usdToE6(usd) {
  return BigInt(Math.round(Number(usd) * 1_000_000));
}

export const PRESETS = [
  {
    id: "outage-drift",
    title: "Feed Outage & Band Clamp (C-1)",
    tag: "Drift + C-1",
    summary:
      "Live Pyth feed goes stale while traders pay a +500 bps premium. Watch the mark drift up inside a tight after-hours band, hit C-1 refusal once the premium fades, then recover to $100.00 with lastLive anchored.",
    params: { ...DEFAULT_PARAMS, maxMove: 500, maxFund: 500, decay: 150, tradeFee: 25, horizon: 7000, band: 5, maxDrift: 180 },
    initial: { slot: 1000, markUsd: 100, empty: false, premBps: 500, premSlot: 1000 },
    events: [
      { dt: 2, fresh: true, priceUsd: 100.0, confBps: 10, note: "Healthy Pyth tick anchors lastLive at $100.00." },
      { dt: 15, fresh: false, priceUsd: 100.0, confBps: 10, note: "Feed goes stale. Positive premium starts nudging mark up." },
      { dt: 25, fresh: false, priceUsd: 100.0, confBps: 10, note: "Premium decays linearly over 150 slots; mark keeps drifting upward." },
      { dt: 30, fresh: false, priceUsd: 100.0, confBps: 10, note: "Approaching upper after-hours band (+0.05% = $100.05)." },
      { dt: 30, fresh: false, priceUsd: 100.0, confBps: 10, note: "Still inside band; premium continues fading." },
      { dt: 40, fresh: false, priceUsd: 100.0, confBps: 10, note: "Premium is nearly gone (26.7 bps); mark makes its final small drift step up." },
      { dt: 30, fresh: false, priceUsd: 100.0, confBps: 10, note: "Premium hits 0: drift == mark, so C-1 refuses (OErr.feedStale, 300)." },
      { dt: 40, fresh: false, priceUsd: 100.0, confBps: 10, note: "Past maxDrift (180 slots): every outage crank is refused (OErr.feedStale, 300)." },
      { dt: 2, fresh: true, priceUsd: 100.0, confBps: 15, note: "Feed returns at $100.00. Mark returns to $100.00 while lastLive stays anchored at $100.00." },
      { dt: 2, fresh: true, priceUsd: 99.92, confBps: 15, note: "Spot ticks to $99.92: mark and lastLive both follow normally." },
    ],
  },
  {
    id: "flash-crash",
    title: "Flash Crash & Half-Step Clamp",
    tag: "Step limit",
    summary:
      "A market with open positions sees a sudden -30% drop ($150 → $105). Consecutive-slot cranks (dt=1) only move half of maxMove (2.5%), while 2+ slot gaps move full maxMove (5%).",
    params: { ...DEFAULT_PARAMS },
    initial: { slot: 2000, markUsd: 150, empty: false, premBps: 0, premSlot: 2000 },
    events: [
      { dt: 2, fresh: true, priceUsd: 150.0, confBps: 8, note: "Baseline live tick at $150.00." },
      { dt: 1, fresh: true, priceUsd: 105.0, confBps: 25, note: "Crash hits! dt=1 slot -> half-step cap (2.5% max move)." },
      { dt: 1, fresh: true, priceUsd: 105.0, confBps: 25, note: "Another consecutive slot (dt=1) -> still half-step (2.5%)." },
      { dt: 2, fresh: true, priceUsd: 105.0, confBps: 20, note: "dt=2 slots -> full maxMove (5%) unlocks." },
      { dt: 2, fresh: true, priceUsd: 105.0, confBps: 20, note: "Stepping down 5% per crank toward $105.00." },
      { dt: 2, fresh: true, priceUsd: 105.0, confBps: 15, note: "Stepping down 5%." },
      { dt: 2, fresh: true, priceUsd: 105.0, confBps: 12, note: "Stepping down 5%." },
      { dt: 2, fresh: true, priceUsd: 105.0, confBps: 10, note: "Almost at spot price." },
      { dt: 2, fresh: true, priceUsd: 105.0, confBps: 10, note: "Mark converges cleanly to $105.00." },
    ],
  },
  {
    id: "penny-trap",
    title: "Under $0.01 Wind-Down Trap (#497)",
    tag: "UnderAPenny",
    summary:
      "When a token drops below $0.01, EwmaCrank clamps target to $0.01, sets lastLive = $0.01, and then refuses every crank under $0.01 so the market goes stale and can be wound down.",
    params: { ...DEFAULT_PARAMS },
    initial: { slot: 3000, markUsd: 0.0112, empty: false, premBps: 0, premSlot: 3000 },
    events: [
      { dt: 2, fresh: true, priceUsd: 0.0112, confBps: 10, note: "Healthy market slightly above a penny ($0.0112)." },
      { dt: 2, fresh: true, priceUsd: 0.007, confBps: 15, note: "Spot drops to $0.007. Target clamps to $0.01; mark steps down 5%." },
      { dt: 2, fresh: true, priceUsd: 0.007, confBps: 15, note: "Another 5% step down toward the $0.01 clamp." },
      { dt: 2, fresh: true, priceUsd: 0.007, confBps: 15, note: "Mark reaches $0.010000 and sets lastLive = $0.010000." },
      { dt: 2, fresh: true, priceUsd: 0.007, confBps: 15, note: "UnderAPenny (#497): refused! Only a good feed >= $0.01 is accepted." },
      { dt: 5, fresh: true, priceUsd: 0.0085, confBps: 15, note: "Still under $0.01 -> still refused. Oracle ages toward wind-down." },
      { dt: 5, fresh: true, priceUsd: 0.0108, confBps: 15, note: "If spot recovers >= $0.01 before wind-down, cranks resume!" },
    ],
  },
  {
    id: "below-floor-519",
    title: "Below $0.000001 Floor (#519): before the fix (dcb141e0)",
    titleAfter: "Below $0.000001 Floor (#519): after the fix (2305864f)",
    tag: "#519 fixed",
    summary:
      "Before the fix (dcb141e0): a fresh Pyth price under $0.000001 floored to 0 in quoteOf and failed with PErr.invalidParams (103) before crankPlan even ran. Reported by beautyofhelin in #519, fixed by the maintainer in 2305864f (PR #527).",
    summaryAfter:
      "After the fix (2305864f): a fresh Pyth price under $0.000001 is read as $0.000001 by quoteOf, and crankPlan counts a good feed as $0.01. The mark steps down toward $0.01. Once the market is at $0.01, the #497 wind-down rule still applies. Reported by beautyofhelin in #519, fixed by the maintainer in PR #527.",
    params: { ...DEFAULT_PARAMS },
    initial: { slot: 4000, markUsd: 0.0105, empty: false, premBps: 0, premSlot: 4000 },
    events: [
      { dt: 2, fresh: true, priceUsd: 0.0105, confBps: 10, note: "Normal market at $0.0105." },
      { dt: 2, fresh: true, rawText: "0.00000065", priceUsd: 0.00000065, confBps: 10, note: "Before the fix (dcb141e0): fresh price $0.00000065 -> quoteOf floors to 0 -> PErr.invalidParams.", noteAfter: "After the fix (2305864f): $0.00000065 sets tiny, so quoteOf reads $0.000001 and crankPlan targets $0.01." },
      { dt: 2, fresh: true, rawText: "0.00000012", priceUsd: 0.00000012, confBps: 10, note: "Before the fix (dcb141e0): fresh price $0.00000012 -> rejected before crankPlan; mark stays unchanged.", noteAfter: "After the fix (2305864f): quoteOf reads $0.00000012 as $0.000001 and passes it to crankPlan. Once the mark is $0.01, the #497 wind-down rule can still refuse the crank." },
      { dt: 2, fresh: true, rawText: "0.000001", priceUsd: 0.000001, confBps: 10, note: "At exact $0.000001 (1 E6), quoteOf accepts it -> crankPlan clamps to $0.01.", noteAfter: "At exact $0.000001 (1 E6), quoteOf accepts the price and passes it to crankPlan. Once the mark is $0.01, the #497 wind-down rule can still refuse the crank." },
      { dt: 2, fresh: true, priceUsd: 0.0102, confBps: 10, note: "Above $0.01: normal cranks continue." },
    ],
  },
  {
    id: "wide-confidence",
    title: "Wide Confidence Spike (maxConf)",
    tag: "Confidence",
    summary:
      "Even when Pyth timestamps are fresh, a confidence interval wider than maxConf flips usable = false and puts the oracle into outage drift until quotes tighten.",
    params: { ...DEFAULT_PARAMS, maxMove: 500, maxFund: 500, decay: 150, tradeFee: 25, horizon: 7000, band: 50, maxConf: 100 },
    initial: { slot: 5000, markUsd: 50, empty: false, premBps: -450, premSlot: 5000 },
    events: [
      { dt: 2, fresh: true, priceUsd: 50.0, confBps: 20, note: "Tight confidence (20 bps <= 100 bps maxConf): usable live feed." },
      { dt: 20, fresh: true, priceUsd: 48.0, confBps: 250, note: "Volatility spikes conf to 250 bps (> 100 bps)! Feed treated as down -> drifts with decaying negative premium." },
      { dt: 25, fresh: true, priceUsd: 46.5, confBps: 180, note: "Still too wide (180 bps): mark drifts down slowly inside band." },
      { dt: 25, fresh: true, priceUsd: 47.0, confBps: 110, note: "110 bps is still above 100 bps maxConf -> still drifting." },
      { dt: 2, fresh: true, priceUsd: 47.2, confBps: 45, note: "Confidence tightens to 45 bps <= 100 bps -> live stepping resumes!" },
      { dt: 2, fresh: true, priceUsd: 47.2, confBps: 30, note: "Mark converges cleanly to $47.20." },
    ],
  },
];

/**
 * Run a full scenario with optional parameter overrides and extra user-appended cranks.
 */
export function runScenario(preset, paramOverrides = {}, extraEvents = [], opts = {}) {
  const after = opts.version === "after";
  const params = { ...preset.params, ...paramOverrides };
  const initMark = usdToE6(preset.initial.markUsd);
  const initCheck = initPlan(
    {
      feedKind: params.feedKind,
      band: params.band,
      maxAge: params.maxAge,
      maxConf: params.maxConf,
      horizon: params.horizon,
      maxDrift: params.maxDrift,
    },
    {
      mark: initMark,
      maxMove: params.maxMove,
      imBps: params.imBps,
      mmBps: params.mmBps,
      tradeFee: params.tradeFee,
      maxFund: params.maxFund,
      decay: params.decay,
    }
  );

  const top = fundingTop(params.maxFund, params.maxMove);
  const speed = fundingSpeed(params.decay, top);
  const emptyOverride = opts.emptyOverride ?? preset.initial.empty;

  let slot = BigInt(preset.initial.slot);
  let mark = initMark;
  let lastSlot = slot;
  let lastLive = initMark;
  let liveSlot = slot;
  let storedPrem = premFromBps(preset.initial.premBps ?? 0);
  let premSlot = BigInt(preset.initial.premSlot ?? preset.initial.slot);

  const allEvents = [...preset.events, ...extraEvents];
  const steps = [
    {
      index: 0,
      isInit: true,
      slot,
      mark,
      lastLive,
      liveSlot,
      bandLo: maxBig(BPS_DEN, lastLive - mulDiv(lastLive, BigInt(params.band), BPS_DEN)),
      bandHi: minBig(MAX_PRICE, lastLive + mulDiv(lastLive, BigInt(params.band), BPS_DEN)),
      feedPrice: mark,
      fresh: true,
      confBps: 0,
      premBps: premToBps(storedPrem),
      mode: "init",
      ok: true,
      note: "Initial oracle & market state after Init.",
      result: null,
    },
  ];

  let acceptedCount = 0;
  let driftCount = 0;
  let refusedCount = 0;

  for (let i = 0; i < allEvents.length; i++) {
    const ev = allEvents[i];
    const dt = BigInt(Math.max(0, Math.round(Number(ev.dt ?? 2))));
    slot = slot + dt;

    if (ev.premBps != null) {
      storedPrem = premFromBps(ev.premBps);
      premSlot = slot;
    }

    const curPrem = premiumAt(speed, storedPrem, premSlot, slot);
    const feedPrice = ev.priceE6 != null ? BigInt(ev.priceE6) : usdToE6(ev.priceUsd);
    const confBps = Number(ev.confBps ?? 10);
    const feedConf = mulDiv(feedPrice, BigInt(Math.max(0, Math.round(confBps))), BPS_DEN);
    const isEmpty = ev.empty != null ? Boolean(ev.empty) : Boolean(emptyOverride);

    const res = crankPlan({
      ...(after ? { version: "after" } : {}),
      cfg: {
        lastLive,
        liveSlot,
        maxDrift: params.maxDrift,
        decay: params.decay,
        horizon: params.horizon,
        maxConf: params.maxConf,
        maxAge: params.maxAge,
        band: params.band,
      },
      mkt: {
        mark,
        lastSlot,
        maxMove: params.maxMove,
        empty: isEmpty,
        premium: curPrem,
      },
      slot,
      feed: {
        fresh: Boolean(ev.fresh),
        price: feedPrice,
        conf: feedConf,
        rawText: ev.rawText ?? null,
      },
    });

    if (res.ok) {
      mark = res.out.mark;
      lastSlot = slot;
      lastLive = res.out.lastLive;
      liveSlot = res.out.liveSlot;
      acceptedCount++;
      if (res.mode === "drift") driftCount++;
    } else {
      refusedCount++;
    }

    const d = mulDiv(lastLive, BigInt(params.band), BPS_DEN);
    const bandHi = d <= MAX_PRICE && lastLive <= MAX_PRICE - d ? lastLive + d : MAX_PRICE;
    const bandLo = lastLive > d && lastLive - d > BPS_DEN ? lastLive - d : BPS_DEN;

    steps.push({
      index: i + 1,
      isInit: false,
      slot,
      mark,
      lastLive,
      liveSlot,
      bandLo,
      bandHi,
      feedPrice,
      // What quoteOf handed to crankPlan (tiny prices read as 1 E6 after the fix), for the chart.
      feedRead: res.trace?.quoteCheck && res.trace.quoteCheck.status !== "refused" ? res.trace.quoteCheck.scaled : feedPrice,
      rawText: ev.rawText ?? null,
      fresh: Boolean(ev.fresh),
      confBps,
      premBps: premToBps(curPrem),
      mode: res.mode,
      ok: res.ok,
      note: (after && ev.noteAfter) || ev.note || res.reason,
      result: res,
      isCustom: Boolean(ev.isCustom),
    });
  }

  return {
    presetId: preset.id,
    version: after ? "after" : "before",
    params,
    initCheck: after ? citeFixed(initCheck) : initCheck,
    steps,
    summary: {
      totalCranks: allEvents.length,
      acceptedCount,
      driftCount,
      refusedCount,
      finalMark: mark,
      finalLastLive: lastLive,
    },
  };
}


/**
 * Verify 6 formal EwmaCrank.lean invariants across every step of a scenario run.
 * Returns { allPassed, passedCount, totalCount, items: [{ id, name, ok, detail, cite, url }] }.
 */
export function verifyLeanInvariants(run) {
  let halfStepOk = true;
  let bandOk = true;
  let c1Ok = true;
  let nearOk = true;
  let pennyOk = true;
  let slotOrderOk = true;

  let prev = run.steps[0];
  for (let i = 1; i < run.steps.length; i++) {
    const s = run.steps[i];
    const res = s.result;
    const tr = res?.trace;

    if (s.ok) {
      // 1. StrictSlotOrder
      if (!(s.slot > tr.m.lastSlot)) slotOrderOk = false;

      // 2. HalfStepCap on live non-empty cranks
      if (s.mode === "live") {
        const diff = s.mark >= tr.m.mark ? s.mark - tr.m.mark : tr.m.mark - s.mark;
        if (diff > tr.allowed) halfStepOk = false;
      }

      // 3. BandBounds on outage drift
      if (s.mode === "drift") {
        if (s.mark < BPS_DEN || s.mark > MAX_PRICE) bandOk = false;
        if (tr.m.mark >= tr.bandLo && tr.m.mark <= tr.bandHi) {
          if (s.mark < tr.bandLo || s.mark > tr.bandHi) bandOk = false;
        }
      }

      // 4. C-1 NoStaleRepeat on outage drift
      if (s.mode === "drift") {
        if (s.mark === tr.m.mark || s.slot - tr.cfg.liveSlot > tr.cfg.maxDrift) c1Ok = false;
      }

      // 5. NearAnchor on live cranks
      if (s.mode === "live" || s.mode === "empty-snap") {
        const lo = minBig(s.mark, tr.target);
        const hi = maxBig(s.mark, tr.target);
        if (s.lastLive < lo || s.lastLive > hi) nearOk = false;
      }

      // 6. UnderAPenny (#497)
      if (tr.m.mark === BPS_DEN && tr.cfg.lastLive <= BPS_DEN) {
        if (!(tr.usable && tr.feed.price >= BPS_DEN)) pennyOk = false;
      }
    }
    prev = s;
  }

  const items = [
    {
      id: "half-step-cap",
      name: "GoesTo / Half-step cap",
      ok: halfStepOk,
      detail: "Live non-empty cranks never move mark more than allowed (maxMove/2 on dt=1).",
      cite: "EwmaCrank.lean:69-77",
      url: leanUrl("Percolator/Oracles/Audit/EwmaCrank.lean", 69, 77),
    },
    {
      id: "band-bounds",
      name: "Drift stays inside band",
      ok: bandOk,
      detail: "Outage drift stays within [lastLive - band, lastLive + band] and [$0.01, $1M].",
      cite: "EwmaCrank.lean:101-107",
      url: leanUrl("Percolator/Oracles/Audit/EwmaCrank.lean", 101, 107),
    },
    {
      id: "c1-no-repeat",
      name: "C-1 no stale repeat",
      ok: c1Ok,
      detail: "Every accepted outage drift strictly moves mark and stays within maxDrift slots.",
      cite: "Ewma.lean:165-167",
      url: leanUrl("Percolator/Oracle/Impl/Ewma.lean", 165, 167),
    },
    {
      id: "near-anchor",
      name: "lastLive stays anchored (near)",
      ok: nearOk,
      detail: "Live cranks place lastLive inside [min(next, target), max(next, target)].",
      cite: "Ewma.lean:171-173",
      url: leanUrl("Percolator/Oracle/Impl/Ewma.lean", 171, 173),
    },
    {
      id: "under-a-penny",
      name: "UnderAPenny (#497)",
      ok: pennyOk,
      detail: "At $0.01 with lastLive <= $0.01, only a usable feed >= $0.01 is accepted.",
      cite: "Ewma.lean:141-142",
      url: leanUrl("Percolator/Oracle/Impl/Ewma.lean", 141, 142),
    },
    {
      id: "slot-order",
      name: "One crank per slot",
      ok: slotOrderOk,
      detail: "Every accepted crank strictly advances slot > lastSlot.",
      cite: "Ewma.lean:133",
      url: leanUrl("Percolator/Oracle/Impl/Ewma.lean", 133, 133),
    },
  ];

  const passedCount = items.filter((it) => it.ok).length;
  if (run.version === "after") items.splice(0, items.length, ...citeFixed(items));
  return {
    allPassed: passedCount === items.length,
    passedCount,
    totalCount: items.length,
    items,
  };
}
