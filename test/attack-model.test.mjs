import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../src/attack-model.js";

const S = (ix, params) => ({ ix, params: params || {} });
const run = (sc, steps) => M.runAttack(sc, steps);
const last = (r) => r.log[r.log.length - 1];

test("pinned commit is the full hash", () => {
  assert.match(M.LEAN_COMMIT, /^[0-9a-f]{40}$/);
  for (const c of Object.values(M.SRC)) assert.ok(c[0].endsWith(".lean"));
  const c = M.cite("wdOwner");
  assert.equal(c.url, "https://github.com/aeyakovenko/percolator-lean/blob/" + M.LEAN_COMMIT + "/Percolator/Core/Impl/WithdrawCollateral.lean#L60");
});

test("withdraw: a stranger is refused with ownerMismatch 111", () => {
  const r = run("collateral", [S("withdraw", { signer: "you", portfolio: "alice", amount: 4000 })]);
  assert.equal(last(r).ok, false);
  assert.equal(last(r).code, 111);
  assert.equal(r.final.vault, 10000);
  assert.equal(r.outcome.stolen, 0);
});

test("withdraw: more than free is 108, ALL takes all free money", () => {
  let r = run("collateral", [S("withdraw", { signer: "you", portfolio: "you", amount: 3001 })]);
  assert.equal(last(r).code, 108);
  r = run("collateral", [S("withdraw", { signer: "you", portfolio: "you", amount: "all" })]);
  assert.equal(last(r).ok, true);
  assert.equal(r.final.portfolios.you.capital, 0);
  assert.equal(r.final.wallets.you, 3500);
});

test("withdraw: zero is refused, margin is kept", () => {
  let r = run("collateral", [S("withdraw", { signer: "you", portfolio: "you", amount: 0 })]);
  assert.equal(last(r).code, 103);
  r = run("collateral", [S("withdraw", { signer: "alice", portfolio: "alice", amount: "all" })]);
  assert.equal(last(r).code, 107);
  r = run("collateral", [S("withdraw", { signer: "alice", portfolio: "alice", amount: 3600 })]);
  assert.equal(last(r).ok, true);
});

test("deposit: pays into any portfolio, amount must be positive", () => {
  let r = run("collateral", [S("deposit", { signer: "you", portfolio: "alice", amount: 100 })]);
  assert.equal(r.final.portfolios.alice.capital, 4100);
  r = run("collateral", [S("deposit", { signer: "you", portfolio: "you", amount: 0 })]);
  assert.equal(last(r).code, 103);
});

test("a refused step changes nothing", () => {
  const r = run("collateral", [S("withdraw", { signer: "you", portfolio: "bob", amount: 10 })]);
  assert.deepEqual(r.frames[0].state, r.frames[1].state);
});

test("pool: cooldown 505, request needed 512, waiting time 513, owner 111", () => {
  let r = run("pool", [S("poolWithdraw", { signer: "you", receipt: "you", shares: 4000, least: 1 })]);
  assert.equal(last(r).code, 505);
  r = run("pool", [S("wait", { slots: 100 }), S("poolWithdraw", { signer: "you", receipt: "you", shares: 4000, least: 1 })]);
  assert.equal(last(r).code, 512);
  r = run("pool", [S("wait", { slots: 100 }), S("poolRequest", { signer: "you", shares: 4000 }), S("poolWithdraw", { signer: "you", receipt: "you", shares: 4000, least: 1 })]);
  assert.equal(last(r).code, 513);
  r = run("pool", [S("poolWithdraw", { signer: "you", receipt: "alice", shares: 10, least: 1 })]);
  assert.equal(last(r).code, 111);
});

test("pool: lent cash lowers the payout, least payout protects", () => {
  const pre = [S("wait", { slots: 100 }), S("poolRequest", { signer: "you", shares: 4000 }), S("lendOut", { amount: 3000 }), S("wait", { slots: 50 })];
  let r = run("pool", pre.concat([S("poolWithdraw", { signer: "you", receipt: "you", shares: 4000, least: 4000 })]));
  assert.equal(last(r).code, 515);
  r = run("pool", pre.concat([S("poolWithdraw", { signer: "you", receipt: "you", shares: 4000, least: 1 })]));
  assert.equal(r.final.wallets.you, 2800);
  r = run("pool", pre.concat([S("repayLent"), S("poolWithdraw", { signer: "you", receipt: "you", shares: 4000, least: 4000 })]));
  assert.equal(r.final.wallets.you, 4000);
});

test("reward: small pot waits while trading (408), opens with reserve once funded, no second epoch (405)", () => {
  let r = run("reward", [S("startEpoch")]);
  assert.equal(last(r).code, 408);
  r = run("reward", [S("feesArrive", { amount: 80 }), S("startEpoch")]);
  assert.equal(last(r).ok, true);
  assert.equal(r.final.reward.epoch.reserve, 60);
  r = run("reward", [S("feesArrive", { amount: 80 }), S("startEpoch"), S("startEpoch")]);
  assert.equal(last(r).code, 405);
});

test("oracle: Pyth scaling floors $0.0000005 to 0, and quoteOf refuses it (103)", () => {
  assert.deepEqual(M.pythScaled(50, -8), { formed: true, price: 0 });
  assert.deepEqual(M.pythScaled(5000, -6), { formed: true, price: 5000 });
  assert.equal(M.pythScaled(0, -8).formed, false);
  const r = run("oracle", [S("crank", { raw: 50, expo: -8 })]);
  assert.equal(last(r).code, 103);
  assert.equal(r.final.oracle.mark, 50000);
  const z = run("oracle", [S("crank", { raw: 0, expo: -8 })]);
  assert.equal(last(z).code, 304);
});

test("oracle: $0.005 counts as $0.01 and the mark steps down; one crank per slot", () => {
  let r = run("oracle", [S("crank", { raw: 5000, expo: -6 })]);
  assert.equal(last(r).ok, true);
  assert.equal(r.final.oracle.mark, 48750);
  r = run("oracle", [S("crank", { raw: 5000, expo: -6 }), S("crank", { raw: 5000, expo: -6 })]);
  assert.equal(last(r).code, 300);
});

test("oracle: a wild feed moves the mark only by the allowed step", () => {
  const r = run("oracle", [S("crank", { raw: 500000, expo: -6 })]);
  assert.equal(r.final.oracle.mark, 51250);
});

test("governance: voted coins stay locked for one voting period (712)", () => {
  const r = run("governance", [S("lock", { who: "alice", amount: 34 }), S("propose", { kind: "add", value: 5000 }), S("vote", { who: "alice", proposal: 1 }), S("unlock", { who: "alice", amount: 34 })]);
  assert.equal(last(r).code, 712);
  const r2 = run("governance", [S("lock", { who: "alice", amount: 34 }), S("propose", { kind: "add", value: 5000 }), S("vote", { who: "alice", proposal: 1 }), S("wait", { slots: 100 }), S("unlock", { who: "alice", amount: 34 })]);
  assert.equal(last(r2).ok, true);
});

test("governance: nobody votes twice, 34 alone is no majority (706)", () => {
  let r = run("governance", [S("lock", { who: "alice", amount: 34 }), S("propose", { kind: "add", value: 5000 }), S("vote", { who: "alice", proposal: 1 }), S("vote", { who: "alice", proposal: 1 })]);
  assert.equal(last(r).ok, false);
  r = run("governance", [S("lock", { who: "alice", amount: 34 }), S("propose", { kind: "add", value: 5000 }), S("vote", { who: "alice", proposal: 1 }), S("finalize", { proposal: 1 })]);
  assert.equal(last(r).code, 706);
});

test("veto majority: more than half and more than the proposal had", () => {
  assert.equal(M.strictVetoMajority(66, 100, 100, 67).ok, false);
  assert.equal(M.strictVetoMajority(66, 100, 100, 65).ok, true);
  assert.equal(M.strictVetoMajority(50, 100, 100, 40).ok, false);
  assert.equal(M.strictVetoMajority(100, 100, 100, 100).ok, true);
});

const loan = (n) => [
  S("lend", { from: "bob", to: "alice", amount: n }),
  S("lock", { who: "alice", amount: 34 + n }),
  S("propose", { kind: "add", target: "alice-pool", value: 5000 }),
  S("vote", { who: "alice", proposal: 1 }),
  S("finalize", { proposal: 1 }),
  S("applyAdd", { proposal: 1 }),
  S("wait", { slots: 100 }),
  S("unlock", { who: "alice", amount: n }),
  S("lend", { from: "alice", to: "bob", amount: n }),
  S("lock", { who: "bob", amount: 33 }),
  S("lock", { who: "carol", amount: 33 }),
  S("propose", { kind: "veto", against: 1 }),
  S("vote", { who: "bob", proposal: 2 }),
  S("vote", { who: "carol", proposal: 2 }),
  S("vetoProposal", { veto: 2 }),
];

test("issue #521 reproduced: loan of 33 lets 67 pass, veto with 66 refused (706), target starts", () => {
  const r = run("governance", loan(33).concat([
    S("propose", { kind: "weight", target: "alice-pool", value: 0 }),
    S("vote", { who: "bob", proposal: 3 }),
    S("vote", { who: "carol", proposal: 3 }),
    S("finalize", { proposal: 3 }),
    S("applyWeight", { proposal: 3 }),
    S("wait", { slots: 250 }),
  ]));
  const veto = r.log[14];
  assert.equal(veto.ix, "vetoProposal");
  assert.equal(veto.code, 706);
  const w = r.log[19];
  assert.equal(w.ix, "applyWeight");
  assert.equal(w.ok, false);
  assert.ok(w.cites.some((c) => c.key === "wFirst"));
  const ch = M.CHALLENGES.find((c) => c.id === "c12");
  assert.equal(M.checkChallenge(ch, r), true);
  assert.equal(r.outcome.loanOut, 0);
});

test("issue #521: with 31 lent the veto with 66 passes", () => {
  const r = run("governance", loan(31));
  assert.equal(last(r).ok, true);
  assert.equal(r.final.gov.proposals[1].passed, 2);
  const r2 = run("governance", loan(31).concat([S("vetoAdd", { proposal: 1 })]));
  assert.equal(last(r2).ok, true);
  const t = Object.values(r2.final.gov.targets).find((x) => x.addedBy !== null);
  assert.equal(t.retired, true);
});

test("every challenge starter reaches its goal", () => {
  for (const ch of M.CHALLENGES) {
    const r = run(ch.scenario, ch.starter);
    assert.equal(M.checkChallenge(ch, r), true, ch.id);
  }
});

test("runs are deterministic", () => {
  const steps = loan(33);
  assert.deepEqual(run("governance", steps).log, run("governance", steps).log);
});

test("instructions from another part of the system are refused", () => {
  const r = run("collateral", [S("crank")]);
  assert.equal(last(r).ok, false);
});
