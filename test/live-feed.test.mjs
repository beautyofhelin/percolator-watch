import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MAX_LIVE_CASES,
  FEED_STALE_MS,
  classifyPercolatorMove,
  parseProgramLogs,
  classifyLiveTransaction,
  evaluateFeedStatus,
  trimLiveCases,
  shouldWriteFeed,
  fmtMicroUsd,
  fmtSignedUsd,
} from "../src/live-feed.js";

const round = JSON.parse(readFileSync(new URL("../data/round.json", import.meta.url), "utf8"));
const VAULT = round.vault;
const CORE_ADDR = round.programs.find((p) => p.id === "core").address;
const INS_ADDR = round.programs.find((p) => p.id === "insurance").address;
const REWARD_ADDR = round.programs.find((p) => p.id === "reward").address;

const progByAddr = new Map(round.programs.map((p) => [p.address, p]));
const acctByAddr = new Map([
  ...round.prizes.map((p) => [p.address, { id: p.id, label: p.role }]),
  [round.keeper.address, { id: round.keeper.id, label: round.keeper.role }],
  ...round.markets.map((m) => [m.market, { id: m.symbol + "-market", label: m.symbol + " market" }]),
]);

// Fixtures modeled directly on real fetched Round 17 post-snapshot mainnet transactions
function makeRealTxFixture({ sig, slot, blockTime, pre, post, programAddr = CORE_ADDR, extraProgs = [], logMessages = [], err = null }) {
  return {
    sigInfo: { signature: sig, slot, blockTime, err },
    tx: {
      slot,
      blockTime,
      transaction: {
        signatures: [sig],
        message: {
          accountKeys: [{ pubkey: "Signer1111111111111111111111111111111111111" }, { pubkey: VAULT }],
          instructions: [{ programId: programAddr }, ...extraProgs.map((p) => ({ programId: p }))],
        },
      },
      meta: {
        err,
        preTokenBalances: pre === null ? [] : [{ accountIndex: 1, uiTokenAmount: { amount: String(pre) } }],
        postTokenBalances: post === null ? [] : [{ accountIndex: 1, uiTokenAmount: { amount: String(post) } }],
        innerInstructions: [],
        logMessages,
      },
    },
  };
}

test("real mainnet withdraw-and-close fixture (5o9PWkVy2D...) classifies as normal with exact log-delta match", () => {
  const { sigInfo, tx } = makeRealTxFixture({
    sig: "5o9PWkVy2DNtJAQa4vztjMfxJTeoCEaGHvPdJsGC7r6wS5S6MhmGyvPcmdwDFVyMbTFs6LSKszctkWFK66MJtGtQ",
    slot: 488009838,
    blockTime: 1798680360,
    pre: "8959984309",
    post: "8959046815",
    programAddr: CORE_ADDR,
    logMessages: [
      "Program log: 0x7, 0xe4e16, 0x0, 0x0, 0x0",
      "Program log: 0x13, 0x1d16706e, 0x0, 0x0, 0x0",
    ],
  });

  const res = classifyLiveTransaction(tx, sigInfo, {
    vault: VAULT,
    progByAddr,
    acctByAddr,
    prevBalanceMicro: "8959984309",
    prevBlockTime: 1798652478,
    prevSlot: 487881044,
    caseNumber: 1,
  });

  assert.equal(res.status, "ok");
  assert.equal(res.caseData.kind, "withdraw");
  assert.equal(res.caseData.category, "withdrawal");
  assert.equal(res.caseData.type, "Withdraw and close portfolio");
  assert.equal(res.caseData.deltaMicro, "-937494");
  assert.equal(res.caseData.deltaUsd, "-0.937494");
  assert.equal(res.caseData.loggedAmountMicro, "937494");
  assert.equal(res.caseData.invariants.chainContinuous, true);
  assert.equal(res.caseData.invariants.orderMonotonic, true);
  assert.equal(res.caseData.invariants.programAllowed, true);
  assert.equal(res.caseData.invariants.logDeltaMatched, true);
  assert.equal(res.caseData.expectedVerdict, "normal");
  assert.ok(res.caseData.explorerUrl.includes("explorer.solana.com/tx/5o9PWkVy2D"));
  assert.ok(res.caseData.solscanUrl.includes("solscan.io/tx/5o9PWkVy2D"));
  assert.ok(res.caseData.leanSpec.url.includes("54c7ebe/Percolator/Core/Audit/WithdrawCollateral.lean#L123"));
  assert.equal(res.caseData.leanSpec.theorems.length, 2);
  assert.equal(res.caseData.leanSpec.theorems[0].name, "WithdrawCollateral.LeavesTheInitialMargin");
  assert.ok(res.caseData.leanSpec.theorems[1].url.includes("Never.lean#L94"));
});

test("real mainnet collateral deposit fixture (2PT69K3vWs...) classifies as normal deposit", () => {
  const { sigInfo, tx } = makeRealTxFixture({
    sig: "2PT69K3vWs3onMPDytikz9R8VTZcBnHHvc5nsF44UtMhki8z8kfMBZmJY3GNS91mggjdrfGNDvNnFUzW4Y2EZtmp",
    slot: 488010279,
    blockTime: 1798680455,
    pre: "8959046815",
    post: "8959596815",
    programAddr: CORE_ADDR,
    logMessages: ["Program log: 0x6, 0x86470, 0x0, 0x0, 0x0"],
  });

  const res = classifyLiveTransaction(tx, sigInfo, {
    vault: VAULT,
    progByAddr,
    acctByAddr,
    prevBalanceMicro: "8959046815",
    prevBlockTime: 1798680360,
    prevSlot: 488009838,
    caseNumber: 2,
  });

  assert.equal(res.status, "ok");
  assert.equal(res.caseData.kind, "deposit");
  assert.equal(res.caseData.type, "Portfolio collateral deposit");
  assert.equal(res.caseData.deltaUsd, "+0.550000");
  assert.equal(res.caseData.invariants.logDeltaMatched, true);
  assert.equal(res.caseData.expectedVerdict, "normal");
});

test("insurance pool deposit and reward auction fee sweep classify honestly", () => {
  const ins = classifyPercolatorMove(["insurance"], ["0x34", "0x8"], 1000000000n);
  assert.equal(ins.kind, "pool-deposit");
  assert.equal(ins.category, "deposit");

  const rew = classifyPercolatorMove(["reward"], ["0x29", "0x15"], -50000n);
  assert.equal(rew.kind, "reward-auction");
  assert.equal(rew.category, "fee");

  const other = classifyPercolatorMove([], [], 1000n);
  assert.equal(other.kind, "other");
  assert.equal(other.category, "other");
});

test("balance gap triggers suspicious verdict with exact gap reported", () => {
  const { sigInfo, tx } = makeRealTxFixture({
    sig: "GapTx111111111111111111111111111111111111111",
    slot: 488020000,
    blockTime: 1798681000,
    pre: "8960000000",
    post: "8960100000",
    programAddr: CORE_ADDR,
    logMessages: ["Program log: 0x6, 0x186a0, 0x0, 0x0, 0x0"],
  });
  const res = classifyLiveTransaction(tx, sigInfo, {
    vault: VAULT,
    progByAddr,
    acctByAddr,
    prevBalanceMicro: "8959596815",
    prevBlockTime: 1798680455,
    prevSlot: 488010279,
    caseNumber: 3,
  });
  assert.equal(res.caseData.invariants.chainContinuous, false);
  assert.equal(res.caseData.invariants.chainGapMicro, "403185");
  assert.equal(res.caseData.expectedVerdict, "suspicious");
});

test("unlisted external program triggers suspicious verdict", () => {
  const { sigInfo, tx } = makeRealTxFixture({
    sig: "UnkProg1111111111111111111111111111111111111",
    slot: 488020100,
    blockTime: 1798681100,
    pre: "8959596815",
    post: "8959696815",
    programAddr: CORE_ADDR,
    extraProgs: ["MysteryProg11111111111111111111111111111111"],
    logMessages: ["Program log: 0x6, 0x186a0, 0x0, 0x0, 0x0"],
  });
  const res = classifyLiveTransaction(tx, sigInfo, {
    vault: VAULT,
    progByAddr,
    acctByAddr,
    prevBalanceMicro: "8959596815",
    prevBlockTime: 1798680455,
    prevSlot: 488010279,
    caseNumber: 3,
  });
  assert.equal(res.caseData.invariants.programAllowed, false);
  assert.equal(res.caseData.expectedVerdict, "suspicious");
});

test("log-delta mismatch or unclassified instruction produces honest unknown verdict", () => {
  const { sigInfo, tx } = makeRealTxFixture({
    sig: "LogDiff1111111111111111111111111111111111111",
    slot: 488020200,
    blockTime: 1798681200,
    pre: "8959596815",
    post: "8959696815",
    programAddr: CORE_ADDR,
    logMessages: ["Program log: 0x6, 0x1, 0x0, 0x0, 0x0"], // logged 1 micro-USDC vs 100,000 delta
  });
  const res = classifyLiveTransaction(tx, sigInfo, {
    vault: VAULT,
    progByAddr,
    acctByAddr,
    prevBalanceMicro: "8959596815",
    prevBlockTime: 1798680455,
    prevSlot: 488010279,
    caseNumber: 3,
  });
  assert.equal(res.caseData.invariants.logDeltaMatched, false);
  assert.equal(res.caseData.expectedVerdict, "unknown");
});

test("failed, zero-delta, and missing transactions are filtered honestly", () => {
  const failed = makeRealTxFixture({
    sig: "Fail1", slot: 1, blockTime: 1, pre: "100", post: "100", err: { InstructionError: [0, "Custom"] },
  });
  assert.equal(classifyLiveTransaction(failed.tx, failed.sigInfo, { vault: VAULT, progByAddr, acctByAddr }).status, "failed");

  const zero = makeRealTxFixture({ sig: "Zero1", slot: 1, blockTime: 1, pre: "100", post: "100" });
  assert.equal(classifyLiveTransaction(zero.tx, zero.sigInfo, { vault: VAULT, progByAddr, acctByAddr }).status, "zero-delta");

  assert.equal(classifyLiveTransaction(null, { signature: "Miss1", slot: 1 }, { vault: VAULT, progByAddr, acctByAddr }).status, "missing");
});

test("evaluateFeedStatus handles ok, empty, stale, and error feeds", () => {
  const now = Date.parse("2026-12-31T16:00:00Z");
  assert.equal(evaluateFeedStatus(null, now).state, "error");
  assert.equal(evaluateFeedStatus({ checkedAtUtc: "2026-12-31T15:55:00Z", cases: [] }, now).state, "empty");
  assert.equal(evaluateFeedStatus({ checkedAtUtc: "2026-12-31T15:55:00Z", cases: [{}] }, now).state, "ok");

  const staleTime = new Date(now - FEED_STALE_MS - 60_000).toISOString();
  const staleRes = evaluateFeedStatus({ checkedAtUtc: staleTime, cases: [{}] }, now);
  assert.equal(staleRes.state, "stale");
  assert.equal(staleRes.isStale, true);
});

test("trimLiveCases keeps feed bounded and shouldWriteFeed avoids unnecessary churn", () => {
  const many = Array.from({ length: MAX_LIVE_CASES + 25 }, (_, i) => ({ caseNumber: i + 1 }));
  const trimmed = trimLiveCases(many);
  assert.equal(trimmed.length, MAX_LIVE_CASES);
  assert.equal(trimmed[0].caseNumber, 26);

  const now = Date.parse("2026-12-31T16:00:00Z");
  const base = {
    vault: VAULT,
    checkedAtUtc: "2026-12-31T15:50:00Z",
    snapshotAnchor: { signature: "abc" },
    liveBalanceMicro: "100",
    reconciledToLive: true,
    totalPostSnapshotCount: 1,
    cases: [{ signature: "x" }],
    stats: { failedCount: 0 },
  };
  assert.equal(shouldWriteFeed(base, { ...base, checkedAtUtc: "2026-12-31T16:00:00Z" }, now), false);
  assert.equal(shouldWriteFeed(base, { ...base, liveBalanceMicro: "200" }, now), true);
  // 1 hour later is still within 6-hour heartbeat window -> no commit churn
  assert.equal(shouldWriteFeed({ ...base, checkedAtUtc: "2026-12-31T15:00:00Z" }, { ...base, checkedAtUtc: "2026-12-31T16:00:00Z" }, now), false);
  // 7 hours later crosses 6-hour heartbeat window -> writes fresh heartbeat
  assert.equal(shouldWriteFeed({ ...base, checkedAtUtc: "2026-12-31T09:00:00Z" }, { ...base, checkedAtUtc: "2026-12-31T16:00:00Z" }, now), true);
});

test("formatters preserve exact 6 decimal micro-USDC precision", () => {
  assert.equal(fmtMicroUsd("8960049912"), "8960.049912");
  assert.equal(fmtSignedUsd("65603"), "+0.065603");
  assert.equal(fmtSignedUsd("-937494"), "-0.937494");
});

test("Solana v0 transaction with vault in loadedAddresses (ALT) resolves balances accurately", () => {
  const sig = "V0AltTx1111111111111111111111111111111111111";
  const tx = {
    slot: 488030000,
    blockTime: 1798682000,
    transaction: {
      signatures: [sig],
      message: {
        accountKeys: [{ pubkey: "Signer1111111111111111111111111111111111111" }],
        instructions: [{ programId: CORE_ADDR }],
      },
    },
    meta: {
      err: null,
      loadedAddresses: { writable: [VAULT], readonly: [] },
      preTokenBalances: [{ accountIndex: 1, uiTokenAmount: { amount: "8959596815" } }],
      postTokenBalances: [{ accountIndex: 1, uiTokenAmount: { amount: "8959696815" } }],
      innerInstructions: [],
      logMessages: ["Program log: 0x6, 0x186a0, 0x0, 0x0, 0x0"],
    },
  };
  const res = classifyLiveTransaction(tx, { signature: sig, slot: 488030000, blockTime: 1798682000 }, {
    vault: VAULT,
    progByAddr,
    acctByAddr,
    prevBalanceMicro: "8959596815",
    prevBlockTime: 1798681000,
    prevSlot: 488020000,
    caseNumber: 4,
  });
  assert.equal(res.status, "ok");
  assert.equal(res.caseData.deltaMicro, "100000");
  assert.equal(res.caseData.expectedVerdict, "normal");
  assert.ok(res.caseData.leanSpec.url.includes("PayIn.lean#L110"));
});

test("multi-instruction transaction with two logged amounts reconciles net delta", () => {
  const { sigInfo, tx } = makeRealTxFixture({
    sig: "MultiIx1111111111111111111111111111111111111",
    slot: 488031000,
    blockTime: 1798682500,
    pre: "8959596815",
    post: "8959846815", // +250,000 net (+300,000 deposit, -50,000 withdraw)
    programAddr: CORE_ADDR,
    logMessages: [
      "Program log: 0x6, 0x493e0, 0x0, 0x0, 0x0",
      "Program log: 0x7, 0xc350, 0x0, 0x0, 0x0",
    ],
  });
  const res = classifyLiveTransaction(tx, sigInfo, {
    vault: VAULT,
    progByAddr,
    acctByAddr,
    prevBalanceMicro: "8959596815",
    prevBlockTime: 1798682000,
    prevSlot: 488030000,
    caseNumber: 5,
  });
  assert.equal(res.status, "ok");
  assert.equal(res.caseData.invariants.logDeltaMatched, true);
  assert.equal(res.caseData.expectedVerdict, "normal");
});

test("published mainnet feed passes validation and malformed feeds are rejected", async () => {
  const { readFile } = await import("node:fs/promises");
  const { isUsableFeed } = await import("../src/live-feed.js");
  const feed = JSON.parse(await readFile(new URL("../data/live-cases.json", import.meta.url), "utf8"));
  assert.equal(isUsableFeed(feed, feed.vault), true);
  assert.equal(isUsableFeed(null), false);
  assert.equal(isUsableFeed({ ...feed, vault: "different" }, feed.vault), false);
  const broken = structuredClone(feed);
  broken.cases[0].deltaMicro = "not a number";
  assert.equal(isUsableFeed(broken), false);
  const duplicate = structuredClone(feed);
  duplicate.cases.push(duplicate.cases[0]);
  assert.equal(isUsableFeed(duplicate), false);
});

test("every published case continues the vault balance exactly", async () => {
  const { readFile } = await import("node:fs/promises");
  const feed = JSON.parse(await readFile(new URL("../data/live-cases.json", import.meta.url), "utf8"));
  for (let i = 0; i < feed.cases.length; i++) {
    const c = feed.cases[i];
    assert.equal(BigInt(c.beforeMicro) + BigInt(c.deltaMicro), BigInt(c.afterMicro));
    if (i > 0) {
      assert.equal(c.prevBalanceMicro, feed.cases[i - 1].afterMicro);
      assert.ok(c.slot >= feed.cases[i - 1].slot);
    }
  }
});
