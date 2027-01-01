// Shared live-case scanner for the Round 17 vault.
// Used by scripts/live-cases.mjs (GitHub Action, Node) and by the browser (src/live-cases-ui.js via src/app.js).
// Read-only JSON-RPC calls only. The caller supplies the RPC function, so each side keeps its own
// endpoint order, retries and timeouts.

import {
  MAX_LIVE_CASES,
  classifyLiveTransaction,
  leanSpecForKind,
  fmtMicroUsd,
  fmtSignedUsd,
  trimLiveCases,
} from "./live-feed.js";
import { fromBase64, decodeTokenAccount } from "./decode.js";
import { PUBLIC_RPCS, call, RpcError } from "./chain.js";

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function buildLookupMaps(round) {
  const progByAddr = new Map(round.programs.map((p) => [p.address, p]));
  const acctByAddr = new Map([
    ...round.prizes.map((p) => [p.address, { id: p.id, label: p.role }]),
    [round.keeper.address, { id: round.keeper.id, label: round.keeper.role }],
    ...round.markets.map((m) => [m.market, { id: m.symbol + "-market", label: m.symbol + " market" }]),
  ]);
  return { progByAddr, acctByAddr };
}

/**
 * List vault signatures newer than untilSig, oldest first.
 *
 * Some public RPCs keep only a short recent signature index and answer "not found" when
 * "until" points at an older signature. In that case the scan lists recent signatures
 * without "until" and stops at untilSig, or at a slot older than untilSlot.
 * complete=false means the listing ended before reaching the anchor, so older moves
 * may be missing; the caller then relies on the balance-continuity check.
 */
export async function listSignaturesSince(rpc, vault, untilSig, untilSlot, options = {}) {
  const sleep = options.sleep || defaultSleep;
  const pageDelayMs = options.pageDelayMs ?? 0;
  const maxPages = options.maxPages ?? 10;

  const paged = async (useUntil) => {
    const all = [];
    let before;
    let reachedAnchor = false;
    let passedSlot = false;
    for (let page = 0; page < maxPages; page++) {
      const opts = { limit: 100 };
      if (useUntil) opts.until = untilSig;
      if (before) opts.before = before;
      const { url, result } = await rpc("getSignaturesForAddress", [vault, opts]);
      if (!Array.isArray(result)) throw new Error("Invalid signature history returned by RPC");
      if (useUntil) {
        all.push(...result);
        if (result.length < 100) return { sigs: all.reverse(), complete: true, url };
      } else {
        for (const s of result) {
          if (s.signature === untilSig) { reachedAnchor = true; break; }
          if (untilSlot != null && typeof s.slot === "number" && s.slot < untilSlot) { passedSlot = true; break; }
          all.push(s);
        }
        if (reachedAnchor || passedSlot) {
          const sigs = passedSlot && !reachedAnchor && untilSlot != null
            ? all.filter((s) => typeof s.slot !== "number" || s.slot > untilSlot)
            : all;
          return { sigs: sigs.reverse(), complete: true, url };
        }
        if (result.length < 100) return { sigs: all.reverse(), complete: false, url };
      }
      before = result[result.length - 1].signature;
      if (pageDelayMs) await sleep(pageDelayMs);
    }
    if (useUntil) throw new Error("Too many vault transactions to read in one scan");
    return { sigs: all.reverse(), complete: false, url: null };
  };

  try {
    return await paged(true);
  } catch (err) {
    // Fall back to a listing without "until" (short-index RPCs).
    const listed = await paged(false);
    return { ...listed, fallback: true };
  }
}

/** Read the vault token balance; falls back to decoding getAccountInfo when getTokenAccountBalance is unavailable. */
export async function readVaultBalance(rpc, vault, options = {}) {
  if (!options.preferAccountInfo) try {
    const { url, result } = await rpc("getTokenAccountBalance", [vault, { commitment: "confirmed" }]);
    if (result?.value?.amount != null) {
      return { url, amount: String(result.value.amount), slot: result.context?.slot ?? null };
    }
  } catch {
    // Try getAccountInfo below.
  }
  const { url, result } = await rpc("getAccountInfo", [vault, { encoding: "base64", commitment: "confirmed" }]);
  const data = result?.value?.data;
  if (!data || !data[0]) throw new Error("Vault account not found");
  const tok = decodeTokenAccount(fromBase64(data[0]));
  return { url, amount: tok.amount.toString(), slot: result.context?.slot ?? null };
}

/**
 * Scan the vault for moves newer than the existing feed and return the next feed object.
 * Mirrors the original scripts/live-cases.mjs behaviour.
 *
 * rpc(method, params) resolves to { url, result }.
 * Returns { feed, appendedCases, complete, missing }.
 * Throws when the signature listing or the balance read fails outright.
 */
export async function scanLiveCases({ round, history, existingFeed = null, rpc, nowMs = Date.now(), sleep, txDelayMs = 0, pageDelayMs = 0, maxNewTransactions = 60, preferAccountInfo = false }) {
  const pause = sleep || defaultSleep;
  const vault = round.vault;
  const lastHistEv = history.events[history.events.length - 1];
  const anchorSig = lastHistEv.signature;
  const anchorBalMicro = String(history.liveBalanceMicro);
  const anchorSlot = lastHistEv.slot;
  const anchorBlockTime = lastHistEv.blockTime;
  const { progByAddr, acctByAddr } = buildLookupMaps(round);

  const feed = existingFeed && existingFeed.snapshotAnchor?.signature === anchorSig && Array.isArray(existingFeed.cases)
    ? existingFeed
    : null;

  const existingCases = feed ? feed.cases.map((c) => ({ ...c, leanSpec: leanSpecForKind(c.kind) })) : [];
  const lastKnownSig = feed?.lastScannedSignature || (existingCases.length ? existingCases[existingCases.length - 1].signature : anchorSig);
  // Lower bound slot for the short-index fallback. A failed or zero-delta tx after the last case
  // can only be at the same or a later slot, so the last case slot (or anchor slot) is always safe.
  const untilSlot = existingCases.length ? existingCases[existingCases.length - 1].slot : anchorSlot;
  let prevBalanceMicro = existingCases.length ? existingCases[existingCases.length - 1].afterMicro : anchorBalMicro;
  let prevBlockTime = existingCases.length ? existingCases[existingCases.length - 1].blockTime : anchorBlockTime;
  let prevSlot = existingCases.length ? existingCases[existingCases.length - 1].slot : anchorSlot;
  let totalPostSnapshotCount = feed?.totalPostSnapshotCount ?? existingCases.length;

  const stats = {
    failedCount: feed?.stats?.failedCount ?? 0,
    zeroDeltaCount: feed?.stats?.zeroDeltaCount ?? 0,
    noVaultBalanceCount: feed?.stats?.noVaultBalanceCount ?? 0,
    missingTxCount: 0,
  };

  const listing = await listSignaturesSince(rpc, vault, lastKnownSig, untilSlot, { sleep: pause, pageDelayMs });
  let newSigs = listing.sigs.filter((s) => s.signature !== lastKnownSig);
  if (newSigs.length > maxNewTransactions) {
    // Too much to verify in one pass from a browser; leave it to the next run.
    return { feed: null, appendedCases: [], complete: false, missing: false, tooMany: true };
  }
  let rpcSource = listing.url;
  let lastScannedSignature = lastKnownSig;
  let lastScannedSlot = feed?.lastScannedSlot ?? untilSlot ?? null;

  const known = new Set(existingCases.map((c) => c.signature));
  const appendedCases = [];
  let missing = false;
  let brokeContinuity = false;
  for (let i = 0; i < newSigs.length; i++) {
    const sigInfo = newSigs[i];
    let txRes = await rpc("getTransaction", [
      sigInfo.signature,
      { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" },
    ]);
    let tx = txRes.result;
    let url = txRes.url;
    rpcSource = url || rpcSource;

    const decoded = classifyLiveTransaction(tx, sigInfo, {
      vault,
      progByAddr,
      acctByAddr,
      prevBalanceMicro,
      prevBlockTime,
      prevSlot,
      caseNumber: totalPostSnapshotCount + 1,
    });

    if (decoded.status === "missing") {
      stats.missingTxCount++;
      missing = true;
      break;
    }

    lastScannedSignature = sigInfo.signature;
    lastScannedSlot = sigInfo.slot ?? lastScannedSlot;

    if (decoded.status === "failed") {
      stats.failedCount++;
    } else if (decoded.status === "no-vault-balance") {
      stats.noVaultBalanceCount++;
    } else if (decoded.status === "zero-delta") {
      stats.zeroDeltaCount++;
      prevBalanceMicro = decoded.afterMicro;
    } else if (decoded.status === "ok") {
      if (!listing.complete && appendedCases.length === 0 && decoded.caseData.invariants.chainContinuous === false) {
        // The listing did not reach the anchor and the oldest move we can see does not
        // continue from the last known balance: older moves are missing. Do not guess.
        brokeContinuity = true;
        break;
      }
      if (!known.has(decoded.caseData.signature)) {
        totalPostSnapshotCount++;
        appendedCases.push(decoded.caseData);
        known.add(decoded.caseData.signature);
      }
      prevBalanceMicro = decoded.caseData.afterMicro;
      prevBlockTime = decoded.caseData.blockTime;
      prevSlot = decoded.caseData.slot;
    }

    if (txDelayMs && i < newSigs.length - 1) await pause(txDelayMs);
  }

  if (brokeContinuity) {
    return { feed: null, appendedCases: [], complete: false, missing: false, gap: true };
  }

  const bal = await readVaultBalance(rpc, vault, { preferAccountInfo });
  rpcSource = bal.url || rpcSource;
  const liveBalanceMicro = bal.amount;
  const liveSlot = bal.slot;

  const allCases = trimLiveCases(mergeLiveCases(existingCases, appendedCases), MAX_LIVE_CASES);
  const finalCaseMicro = allCases.length ? allCases[allCases.length - 1].afterMicro : anchorBalMicro;
  const reconciledToLive = finalCaseMicro === liveBalanceMicro;
  const netDeltaMicro = (BigInt(liveBalanceMicro) - BigInt(anchorBalMicro)).toString();

  const nextFeed = {
    schemaVersion: 1,
    cluster: "mainnet-beta",
    round: round.round,
    vault,
    checkedAtUtc: new Date(nowMs).toISOString(),
    rpcSource,
    snapshotAnchor: {
      capturedAtUtc: history.capturedAtUtc,
      signature: anchorSig,
      slot: anchorSlot,
      blockTime: anchorBlockTime,
      balanceMicro: anchorBalMicro,
      balanceUsd: fmtMicroUsd(anchorBalMicro),
      eventCount: history.events.length,
    },
    liveSlot,
    liveBalanceMicro,
    liveBalanceUsd: fmtMicroUsd(liveBalanceMicro),
    netDeltaSinceSnapshotMicro: netDeltaMicro,
    netDeltaSinceSnapshotUsd: fmtSignedUsd(netDeltaMicro),
    reconciledToLive,
    lastScannedSignature,
    totalPostSnapshotCount,
    maxCasesRetained: MAX_LIVE_CASES,
    stats,
    cases: allCases,
  };
  if (lastScannedSlot != null) nextFeed.lastScannedSlot = lastScannedSlot;

  return { feed: nextFeed, appendedCases, complete: listing.complete && !missing, missing };
}

/**
 * Merge committed cases with newly verified cases, dropping duplicate signatures.
 * Order: slot, then block time, then original case number. Existing entries win on duplicates.
 */
export function mergeLiveCases(committed, incoming) {
  const out = [];
  const seen = new Set();
  for (const c of [...(committed || []), ...(incoming || [])]) {
    if (!c || typeof c.signature !== "string" || seen.has(c.signature)) continue;
    seen.add(c.signature);
    out.push(c);
  }
  return out
    .map((c, i) => ({ c, i }))
    .sort((a, b) => (a.c.slot - b.c.slot) || ((a.c.blockTime ?? 0) - (b.c.blockTime ?? 0)) || (a.i - b.i))
    .map((x) => x.c);
}

/**
 * Combine the committed feed with a browser scan result.
 * Returns { feed, addedSignatures } where feed is safe to render with isUsableFeed.
 */
export function mergeBrowserScan(committed, scan, checkedAtMs = Date.now()) {
  if (!scan || !scan.feed) return { feed: committed, addedSignatures: [], checked: false };
  const committedSigs = new Set((committed?.cases || []).map((c) => c.signature));
  const merged = mergeLiveCases(committed?.cases || [], scan.feed.cases);
  const addedSignatures = merged.filter((c) => !committedSigs.has(c.signature)).map((c) => c.signature);
  const added = new Set(addedSignatures);
  const cases = trimLiveCases(merged, MAX_LIVE_CASES).map((c) => (added.has(c.signature) ? { ...c, foundInBrowser: true } : c));
  const last = cases.length ? cases[cases.length - 1] : null;
  const liveBalanceMicro = String(scan.feed.liveBalanceMicro);
  const anchorMicro = committed.snapshotAnchor.balanceMicro;
  const feed = {
    ...committed,
    cases,
    liveBalanceMicro,
    liveBalanceUsd: fmtMicroUsd(liveBalanceMicro),
    liveSlot: scan.feed.liveSlot ?? committed.liveSlot,
    netDeltaSinceSnapshotMicro: (BigInt(liveBalanceMicro) - BigInt(anchorMicro)).toString(),
    reconciledToLive: (last ? last.afterMicro : anchorMicro) === liveBalanceMicro,
    totalPostSnapshotCount: Math.max(committed.totalPostSnapshotCount ?? 0, scan.feed.totalPostSnapshotCount ?? 0),
    publishedCheckedAtUtc: committed.publishedCheckedAtUtc || committed.checkedAtUtc,
    checkedAtUtc: new Date(checkedAtMs).toISOString(),
    liveCheckedAtUtc: new Date(checkedAtMs).toISOString(),
    browserAddedCount: addedSignatures.length,
  };
  feed.netDeltaSinceSnapshotUsd = fmtSignedUsd(feed.netDeltaSinceSnapshotMicro);
  return { feed, addedSignatures, checked: true };
}

/**
 * Browser RPC reader built on the site's read-only chain.js helpers (timeouts included).
 * Tries publicnode first, then api.mainnet-beta.solana.com. A host that answers 403 to this
 * browser is skipped for the rest of the visit. When a short-index host says the "until"
 * signature is unknown, the error is passed straight back so the scanner can list recent
 * signatures without "until" instead of calling the next host.
 */
export function createBrowserRpc(options = {}) {
  const fetchFn = options.fetchFn || ((...a) => fetch(...a));
  const urls = options.urls || PUBLIC_RPCS;
  const blocked = new Set();
  const timeoutMs = options.timeoutMs;
  // api.mainnet-beta.solana.com answers 403 to many browsers. publicnode can also answer 403,
  // but only for specific methods it no longer serves for free (such as getTokenAccountBalance),
  // so a 403 there does not mean the host is unusable.
  const isOriginBlock = (url, e) => e instanceof RpcError && e.status === 403 && /api\.mainnet-beta\.solana\.com/.test(url);
  return async function rpc(method, params) {
    let last;
    for (const url of urls) {
      if (blocked.has(url)) continue;
      try {
        const result = await call(url, method, params, fetchFn, timeoutMs);
        if (method === "getTransaction" && (!result || !result.meta || !result.transaction?.message)) {
          for (const other of urls.filter((u) => u !== url && !blocked.has(u))) {
            try {
              const alt = await call(other, method, params, fetchFn, timeoutMs);
              if (alt?.meta && alt.transaction?.message) return { url: other, result: alt };
            } catch (e) {
              if (isOriginBlock(other, e)) blocked.add(other);
            }
          }
        }
        return { url, result };
      } catch (e) {
        last = e;
        if (isOriginBlock(url, e)) blocked.add(url);
        // publicnode answers 403 for getTokenAccountBalance; the caller reads the balance with getAccountInfo instead.
        if (e instanceof RpcError && e.status === 403 && /publicnode/.test(url)) throw e;
        const usesUntil = method === "getSignaturesForAddress" && params?.[1]?.until;
        if (usesUntil && /not found|indexed requests/i.test(String(e && e.message))) throw e;
      }
    }
    throw last || new RpcError("No public RPC available", 0);
  };
}
