// Builds data/history.json from public Solana mainnet reads.
// Read-only: only calls getSignaturesForAddress, getTransaction, and getTokenAccountBalance.
import { readFile, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";

const ROUND_START_SEC = Math.floor(Date.parse("2026-12-25T04:59:00Z") / 1000);
const RPCS = [
  "https://api.mainnet-beta.solana.com",
  "https://solana-rpc.publicnode.com",
];
const round = JSON.parse(await readFile(new URL("../data/round.json", import.meta.url), "utf8"));
const VAULT = round.vault;

const progByAddr = new Map(round.programs.map((p) => [p.address, p]));
const acctByAddr = new Map([
  ...round.prizes.map((p) => [p.address, { id: p.id, label: p.role }]),
  [round.keeper.address, { id: round.keeper.id, label: round.keeper.role }],
  ...round.markets.map((m) => [m.market, { id: m.symbol + "-market", label: m.symbol + " market" }]),
]);

const KNOWN_SYSTEM = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "11111111111111111111111111111111",
  "ComputeBudget111111111111111111111111111111",
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
]);

async function rpcCall(url, method, params) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, Math.min(8000, 1000 * Math.pow(1.6, attempt))));
      continue;
    }
    if (!res.ok) throw new Error(url + " HTTP " + res.status);
    const j = await res.json();
    if (j.error) {
      if (j.error.code === 429 || String(j.error.message).includes("Too many")) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      throw new Error(url + " " + JSON.stringify(j.error));
    }
    return j.result;
  }
  throw new Error(url + " retries exhausted for " + method);
}

async function fetchAllSignatures() {
  const all = [];
  let before;
  while (true) {
    const opts = { limit: 1000 };
    if (before) opts.before = before;
    const batch = await rpcCall(RPCS[0], "getSignaturesForAddress", [VAULT, opts]);
    all.push(...batch);
    if (batch.length < 1000) break;
    before = batch[batch.length - 1].signature;
    await new Promise((r) => setTimeout(r, 250));
  }
  return all.reverse(); // oldest first
}

async function fetchTransaction(sig) {
  for (const url of RPCS) {
    try {
      const tx = await rpcCall(url, "getTransaction", [
        sig,
        { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" },
      ]);
      if (tx) return tx;
    } catch {
      // try fallback RPC
    }
  }
  return null;
}

function classifyInstruction(percolatorIds, logTags, delta) {
  const has = (t) => logTags.includes(t);
  if (percolatorIds.includes("insurance")) {
    if (has("0x34") && has("0x18")) return { code: "0x34/0x18", type: "Buffer pool deposit", kind: "pool-deposit" };
    if (has("0x34") && has("0x8")) return { code: "0x34/0x8", type: "Insurance pool deposit", kind: "pool-deposit" };
    if (has("0x35") && has("0x9")) return { code: "0x35/0x9", type: "Insurance pool withdrawal", kind: "pool-withdraw" };
    return { code: logTags.join("/") || "unknown", type: delta > 0n ? "Insurance program deposit" : "Insurance program withdrawal", kind: "pool-other" };
  }
  if (percolatorIds.includes("reward")) {
    if (has("0x29") && has("0x15")) return { code: "0x29/0x15", type: "Reward auction fee sweep", kind: "reward-auction" };
    return { code: logTags.join("/") || "unknown", type: "Reward auction transfer", kind: "reward-auction" };
  }
  if (percolatorIds.includes("core")) {
    if (delta > 0n && has("0x5") && has("0x6")) return { code: "0x5/0x6", type: "Open portfolio and deposit", kind: "deposit" };
    if (delta > 0n && has("0x6")) return { code: "0x6", type: "Portfolio collateral deposit", kind: "deposit" };
    if (delta < 0n && has("0x7") && has("0x13")) return { code: "0x7/0x13", type: "Withdraw and close portfolio", kind: "withdraw" };
    if (delta < 0n && has("0x7")) return { code: "0x7", type: "Portfolio collateral withdrawal", kind: "withdraw" };
  }
  return { code: logTags.join("/") || "unparsed", type: delta > 0n ? "Unclassified inflow" : "Unclassified outflow", kind: "other" };
}

function fmtUsd(microBigInt) {
  const neg = microBigInt < 0n;
  const abs = neg ? -microBigInt : microBigInt;
  const whole = abs / 1000000n;
  const frac = (abs % 1000000n).toString().padStart(6, "0");
  return (neg ? "-" : "") + whole.toString() + "." + frac;
}

const cacheFlag = process.argv.indexOf("--from-cache");
let rawEntries;
if (cacheFlag !== -1 && process.argv[cacheFlag + 1] && existsSync(process.argv[cacheFlag + 1])) {
  rawEntries = JSON.parse(readFileSync(process.argv[cacheFlag + 1], "utf8"));
} else {
  const sigs = await fetchAllSignatures();
  rawEntries = [];
  for (let i = 0; i < sigs.length; i++) {
    const tx = await fetchTransaction(sigs[i].signature);
    rawEntries.push({ sigInfo: sigs[i], tx });
    if ((i + 1) % 50 === 0 || i === sigs.length - 1) {
      console.log("Fetched", i + 1, "/", sigs.length);
    }
    await new Promise((r) => setTimeout(r, 120));
  }
}

let liveBal;
for (const url of RPCS) {
  try {
    liveBal = await rpcCall(url, "getTokenAccountBalance", [VAULT, { commitment: "confirmed" }]);
    if (liveBal) break;
  } catch { /* try next RPC */ }
}
if (!liveBal) throw new Error("All RPCs failed for getTokenAccountBalance");
const liveAmount = BigInt(liveBal.value.amount);
const liveSlot = liveBal.context.slot;

let prevAfter = 0n;
const events = [];
const gaps = [];
let failedCount = 0;
let zeroDeltaCount = 0;
let noVaultBalanceCount = 0;
let startBalanceMicro = 0n;

for (const { sigInfo, tx } of rawEntries) {
  if (!tx || !tx.meta) {
    gaps.push({ signature: sigInfo.signature, slot: sigInfo.slot, reason: "Transaction not returned by RPC" });
    continue;
  }
  if (tx.meta.err) {
    failedCount++;
    continue;
  }
  const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === "string" ? k : k.pubkey));
  const vaultIdx = keys.indexOf(VAULT);
  const preObj = (tx.meta.preTokenBalances || []).find((b) => b.accountIndex === vaultIdx);
  const postObj = (tx.meta.postTokenBalances || []).find((b) => b.accountIndex === vaultIdx);
  if (!preObj && !postObj) {
    noVaultBalanceCount++;
    continue;
  }
  const pre = preObj ? BigInt(preObj.uiTokenAmount.amount) : 0n;
  const post = postObj ? BigInt(postObj.uiTokenAmount.amount) : 0n;
  const delta = post - pre;

  if (pre !== prevAfter) {
    gaps.push({
      signature: sigInfo.signature,
      slot: sigInfo.slot,
      expectedPre: prevAfter.toString(),
      actualPre: pre.toString(),
      diff: (pre - prevAfter).toString(),
    });
  }
  prevAfter = post;

  if (delta === 0n) {
    zeroDeltaCount++;
    continue;
  }

  if (sigInfo.blockTime < ROUND_START_SEC) {
    startBalanceMicro = post;
  }

  const progIds = new Set();
  for (const ix of tx.transaction.message.instructions || []) {
    if (ix.programId) progIds.add(ix.programId);
  }
  for (const g of tx.meta.innerInstructions || []) {
    for (const ix of g.instructions || []) {
      if (ix.programId) progIds.add(ix.programId);
    }
  }
  const percolatorProgs = [...progIds].filter((id) => progByAddr.has(id)).map((id) => progByAddr.get(id));
  const unknownProgs = [...progIds].filter((id) => !progByAddr.has(id) && !KNOWN_SYSTEM.has(id));
  const knownAccts = keys.filter((k) => acctByAddr.has(k)).map((k) => acctByAddr.get(k).id);

  const logLines = (tx.meta.logMessages || []).filter((l) => l.startsWith("Program log:"));
  const logTags = logLines
    .map((l) => l.split(",")[0].replace("Program log: ", "").trim())
    .filter((t) => /^0x[0-9a-f]+$/i.test(t));

  const classified = classifyInstruction(
    percolatorProgs.map((p) => p.id),
    logTags,
    delta
  );

  // Primary program = first top-level Percolator program invoked
  const topPercolator = (tx.transaction.message.instructions || [])
    .map((ix) => progByAddr.get(ix.programId))
    .find(Boolean) || percolatorProgs[0] || null;

  const event = {
    index: events.length + 1,
    signature: sigInfo.signature,
    slot: sigInfo.slot,
    blockTime: sigInfo.blockTime,
    utc: new Date(sigInfo.blockTime * 1000).toISOString(),
    phase: sigInfo.blockTime < ROUND_START_SEC ? "setup" : "round",
    direction: delta > 0n ? "in" : "out",
    deltaMicro: delta.toString(),
    deltaUsd: fmtUsd(delta),
    balanceBeforeMicro: pre.toString(),
    balanceAfterMicro: post.toString(),
    balanceAfterUsd: fmtUsd(post),
    programId: topPercolator ? topPercolator.address : (unknownProgs[0] || "unknown"),
    programName: topPercolator ? topPercolator.name : "Unknown program",
    programsCalled: percolatorProgs.map((p) => p.name),
    unknownPrograms: unknownProgs,
    instructionCode: classified.code,
    instructionType: classified.type,
    kind: classified.kind,
    knownAccounts: knownAccts,
  };

  // Capture insurance pool before/after proof from 0x34 / 0x35 logs when present
  const poolLog = logLines.find((l) => l.includes("0x34,") || l.includes("0x35,"));
  if (poolLog) {
    const parts = poolLog.replace("Program log: ", "").split(",").map((s) => s.trim());
    if (parts.length >= 5) {
      try {
        event.poolProof = {
          tag: parts[0],
          amountMicro: BigInt(parts[1]).toString(),
          sharesMicro: BigInt(parts[2]).toString(),
          poolAfterMicro: BigInt(parts[3]).toString(),
          poolBeforeMicro: BigInt(parts[4]).toString(),
        };
      } catch {
        // ignore unparseable log
      }
    }
  }

  events.push(event);
}

// Verify reconciliation against live vault balance
const matchesLive = prevAfter === liveAmount;
if (!matchesLive) {
  gaps.push({
    reason: "Final reconstructed balance differs from live vault balance",
    reconstructed: prevAfter.toString(),
    live: liveAmount.toString(),
  });
}

// Verify the two $1,000 deposits on 2026-12-26 at 09:51 UTC
const dec26Topups = events.filter(
  (e) => e.utc.startsWith("2026-12-26T09:51:") && e.deltaMicro === "1000000000"
);

const history = {
  cluster: "mainnet-beta",
  vault: VAULT,
  round: round.round,
  roundStartUtc: "2026-12-25T04:59:00Z",
  capturedAtUtc: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  liveSlot,
  liveBalanceMicro: liveAmount.toString(),
  liveBalanceUsd: fmtUsd(liveAmount),
  summary: {
    totalSignaturesScanned: rawEntries.length,
    balanceChangingCount: events.length,
    setupCount: events.filter((e) => e.phase === "setup").length,
    roundCount: events.filter((e) => e.phase === "round").length,
    inflowCount: events.filter((e) => e.direction === "in").length,
    outflowCount: events.filter((e) => e.direction === "out").length,
    failedCount,
    zeroDeltaCount,
    noVaultBalanceCount,
    startBalanceMicro: startBalanceMicro.toString(),
    startBalanceUsd: fmtUsd(startBalanceMicro),
    finalBalanceMicro: prevAfter.toString(),
    finalBalanceUsd: fmtUsd(prevAfter),
    reconciledExact: gaps.length === 0 && matchesLive,
    gaps,
    dec26InsuranceTopups: dec26Topups.map((e) => ({
      signature: e.signature,
      utc: e.utc,
      deltaUsd: e.deltaUsd,
      knownAccounts: e.knownAccounts,
      poolProof: e.poolProof || null,
    })),
  },
  events,
};

await writeFile(new URL("../data/history.json", import.meta.url), JSON.stringify(history, null, 2) + "\n");
console.log(JSON.stringify(history.summary, null, 2));
