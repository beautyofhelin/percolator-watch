// Fetches real post-snapshot Solana mainnet moves for the Round 17 vault and writes data/live-cases.json.
// Read-only RPC calls only; no API keys required; never corrupts existing data/live-cases.json on RPC failure.
import { readFile, writeFile, rename } from "node:fs/promises";
import { existsSync } from "node:fs";
import {
  MAX_LIVE_CASES,
  classifyLiveTransaction,
  leanSpecForKind,
  fmtMicroUsd,
  fmtSignedUsd,
  trimLiveCases,
  shouldWriteFeed,
} from "../src/live-feed.js";

const RPCS = [
  "https://api.mainnet-beta.solana.com",
  "https://solana-rpc.publicnode.com",
];

const DATA_DIR = new URL("../data/", import.meta.url);
const FEED_URL = new URL("../data/live-cases.json", import.meta.url);

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function rpcCall(url, method, params) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.status === 429 || res.status >= 500) {
        await sleep(Math.min(8000, 900 * Math.pow(1.7, attempt)));
        continue;
      }
      if (!res.ok) throw new Error(`${url} HTTP ${res.status}`);
      const j = await res.json();
      if (j.error) {
        if (j.error.code === 429 || String(j.error.message || "").includes("Too many")) {
          await sleep(1200 * (attempt + 1));
          continue;
        }
        throw new Error(`${url} RPC error: ${JSON.stringify(j.error)}`);
      }
      return j.result;
    } catch (err) {
      clearTimeout(timer);
      if (attempt === 4) throw err;
      await sleep(Math.min(6000, 800 * (attempt + 1)));
    }
  }
  throw new Error(`${url} retries exhausted for ${method}`);
}

async function rpcWithFallback(method, params) {
  let lastErr;
  for (const url of RPCS) {
    try {
      const result = await rpcCall(url, method, params);
      return { url, result };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error(`All RPCs failed for ${method}`);
}

async function fetchSignaturesSince(vault, untilSig) {
  const all = [];
  let before;
  for (let page = 0; page < 10; page++) {
    const opts = { limit: 100, until: untilSig };
    if (before) opts.before = before;
    const { result } = await rpcWithFallback("getSignaturesForAddress", [vault, opts]);
    if (!Array.isArray(result)) throw new Error("Invalid signature history returned by RPC");
    if (result.length === 0) return all.reverse();
    all.push(...result);
    if (result.length < 100) return all.reverse();
    before = result[result.length - 1].signature;
    await sleep(250);
  }
  throw new Error("Too many vault transactions to read in one scan; existing feed preserved");
}

async function main() {
  const forceWrite = process.argv.includes("--force");
  const rebuild = process.argv.includes("--rebuild");
  const round = JSON.parse(await readFile(new URL("round.json", DATA_DIR), "utf8"));
  const history = JSON.parse(await readFile(new URL("history.json", DATA_DIR), "utf8"));
  const vault = round.vault;

  const lastHistEv = history.events[history.events.length - 1];
  const anchorSig = lastHistEv.signature;
  const anchorBalMicro = String(history.liveBalanceMicro);
  const anchorSlot = lastHistEv.slot;
  const anchorBlockTime = lastHistEv.blockTime;

  const progByAddr = new Map(round.programs.map((p) => [p.address, p]));
  const acctByAddr = new Map([
    ...round.prizes.map((p) => [p.address, { id: p.id, label: p.role }]),
    [round.keeper.address, { id: round.keeper.id, label: round.keeper.role }],
    ...round.markets.map((m) => [m.market, { id: m.symbol + "-market", label: m.symbol + " market" }]),
  ]);

  let existingFeed = null;
  if (!rebuild && existsSync(FEED_URL)) {
    try {
      const parsed = JSON.parse(await readFile(FEED_URL, "utf8"));
      if (parsed && parsed.snapshotAnchor?.signature === anchorSig && Array.isArray(parsed.cases)) {
        existingFeed = parsed;
      }
    } catch {
      existingFeed = null;
    }
  }

  // Determine incremental anchor
  const existingCases = existingFeed ? existingFeed.cases.map((c) => ({ ...c, leanSpec: leanSpecForKind(c.kind) })) : [];
  const lastKnownSig = existingFeed?.lastScannedSignature || (existingCases.length ? existingCases[existingCases.length - 1].signature : anchorSig);
  let prevBalanceMicro = existingCases.length ? existingCases[existingCases.length - 1].afterMicro : anchorBalMicro;
  let prevBlockTime = existingCases.length ? existingCases[existingCases.length - 1].blockTime : anchorBlockTime;
  let prevSlot = existingCases.length ? existingCases[existingCases.length - 1].slot : anchorSlot;
  let totalPostSnapshotCount = existingFeed?.totalPostSnapshotCount ?? existingCases.length;

  const stats = {
    failedCount: existingFeed?.stats?.failedCount ?? 0,
    zeroDeltaCount: existingFeed?.stats?.zeroDeltaCount ?? 0,
    noVaultBalanceCount: existingFeed?.stats?.noVaultBalanceCount ?? 0,
    missingTxCount: 0,
  };

  const newSigs = await fetchSignaturesSince(vault, lastKnownSig);
  let rpcSource = RPCS[0];
  let lastScannedSignature = lastKnownSig;

  const appendedCases = [];
  for (let i = 0; i < newSigs.length; i++) {
    const sigInfo = newSigs[i];
    let { url, result: tx } = await rpcWithFallback("getTransaction", [
      sigInfo.signature,
      { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" },
    ]);
    if (!tx || !tx.meta || !tx.transaction?.message) {
      for (const fallback of RPCS.filter((candidate) => candidate !== url)) {
        try {
          const other = await rpcCall(fallback, "getTransaction", [
            sigInfo.signature,
            { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" },
          ]);
          if (other?.meta && other.transaction?.message) {
            tx = other;
            url = fallback;
            break;
          }
        } catch {
          // Keep the missing transaction pending if every RPC is unavailable.
        }
      }
    }
    rpcSource = url;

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
      // Stop advancing lastScannedSignature so we retry this tx on the next run
      break;
    }

    lastScannedSignature = sigInfo.signature;

    if (decoded.status === "failed") {
      stats.failedCount++;
    } else if (decoded.status === "no-vault-balance") {
      stats.noVaultBalanceCount++;
    } else if (decoded.status === "zero-delta") {
      stats.zeroDeltaCount++;
      prevBalanceMicro = decoded.afterMicro;
    } else if (decoded.status === "ok") {
      totalPostSnapshotCount++;
      appendedCases.push(decoded.caseData);
      prevBalanceMicro = decoded.caseData.afterMicro;
      prevBlockTime = decoded.caseData.blockTime;
      prevSlot = decoded.caseData.slot;
    }

    if (i < newSigs.length - 1) await sleep(180);
  }

  const { url: balRpc, result: liveBal } = await rpcWithFallback("getTokenAccountBalance", [
    vault,
    { commitment: "confirmed" },
  ]);
  rpcSource = balRpc;

  const liveBalanceMicro = String(liveBal.value.amount);
  const liveSlot = liveBal.context.slot;
  const allCases = trimLiveCases([...existingCases, ...appendedCases], MAX_LIVE_CASES);
  const finalCaseMicro = allCases.length ? allCases[allCases.length - 1].afterMicro : anchorBalMicro;
  const reconciledToLive = finalCaseMicro === liveBalanceMicro;
  const netDeltaMicro = (BigInt(liveBalanceMicro) - BigInt(anchorBalMicro)).toString();

  const nowMs = Date.now();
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

  if (!forceWrite && !shouldWriteFeed(existingFeed, nextFeed, nowMs)) {
    console.log(`No material change (${allCases.length} live cases, balance $${nextFeed.liveBalanceUsd}). Skipping write.`);
    return;
  }

  const tmpUrl = new URL("../data/live-cases.json.tmp", import.meta.url);
  await writeFile(tmpUrl, JSON.stringify(nextFeed, null, 2) + "\n", "utf8");
  await rename(tmpUrl, FEED_URL);
  console.log(`Updated data/live-cases.json: ${allCases.length} live cases (+${appendedCases.length} new), balance $${nextFeed.liveBalanceUsd}, reconciled=${reconciledToLive}`);
}

main().catch((err) => {
  console.error("Live cases sync failed (existing feed preserved):", err.message || err);
  process.exit(1);
});
