// Break the Vault: a deterministic model of rules from the percolator-lean spec.
// Every guard below is ported from the Lean source at the pinned commit and cites file:line.
// It is a model of the Lean spec, not the deployed program.

export const LEAN_COMMIT = "01a93dd3c529a0e342ade84b0f5f1d5e8ed68d4f";
export const LEAN_SHORT = LEAN_COMMIT.slice(0, 8);
const PIN = "https://github.com/aeyakovenko/percolator-lean/blob/" + LEAN_COMMIT;
export function leanUrl(file, line, end) {
  return PIN + "/" + file + "#L" + line + (end ? "-L" + end : "");
}

// Citations used by the model and the UI.
export const SRC = {
  depAmount: ["Percolator/Core/Impl/Deposit.lean", 60],
  depPay: ["Percolator/Core/Impl/Deposit.lean", 30, 39],
  wdOwner: ["Percolator/Core/Impl/WithdrawCollateral.lean", 60],
  wdAmount: ["Percolator/Core/Impl/WithdrawCollateral.lean", 67],
  wdAll: ["Percolator/Core/Impl/WithdrawCollateral.lean", 70],
  wdFree: ["Percolator/Core/Impl/WithdrawCollateral.lean", 41],
  wdMargin: ["Percolator/Core/Impl/WithdrawCollateral.lean", 44],
  wdVault: ["Percolator/Core/Impl/WithdrawCollateral.lean", 29, 35],
  poolOwner: ["Percolator/BufferPools/Impl/Withdraw.lean", 89],
  poolShares: ["Percolator/BufferPools/Impl/Withdraw.lean", 100, 101],
  poolCooldown: ["Percolator/BufferPools/Impl/Withdraw.lean", 103, 105],
  poolPart: ["Percolator/BufferPools/Impl/Withdraw.lean", 106],
  poolDelay: ["Percolator/BufferPools/Impl/Withdraw.lean", 107, 111],
  poolLeast: ["Percolator/BufferPools/Impl/Withdraw.lean", 113],
  poolLent: ["Percolator/BufferPools/Audit/BufferPoolsWithdraw.lean", 21, 24],
  reqPending: ["Percolator/BufferPools/Impl/Request.lean", 46],
  reqAmount: ["Percolator/BufferPools/Impl/Request.lean", 48, 49],
  reqLimit: ["Percolator/BufferPools/Impl/Request.lean", 61, 63],
  startActive: ["Percolator/Reward/Impl/StartEpoch.lean", 47],
  startRefuse: ["Percolator/Reward/Impl/StartEpoch.lean", 67],
  startDust: ["Percolator/Reward/Impl/StartEpoch.lean", 68],
  startReserve: ["Percolator/Reward/Impl/StartEpoch.lean", 72, 73],
  startOver: ["Percolator/Reward/Audit/StartEpoch.lean", 56, 58],
  quoteFormed: ["Percolator/Oracle/Impl/Ewma.lean", 243],
  quoteFresh: ["Percolator/Oracle/Impl/Ewma.lean", 244, 245],
  pythScale: ["Percolator/Oracle/Impl/Feed.lean", 66, 77],
  crankOnce: ["Percolator/Oracle/Impl/Ewma.lean", 133],
  crankStep: ["Percolator/Oracle/Impl/Ewma.lean", 134, 135],
  crankUsable: ["Percolator/Oracle/Impl/Ewma.lean", 136, 137],
  crankFloor: ["Percolator/Oracle/Impl/Ewma.lean", 138],
  crankPenny: ["Percolator/Oracle/Impl/Ewma.lean", 139, 142],
  crankDrift: ["Percolator/Oracle/Impl/Ewma.lean", 165, 167],
  crankNext: ["Percolator/Oracle/Impl/Ewma.lean", 168],
  pennyNote: ["Percolator/Oracles/Audit/EwmaCrank.lean", 13, 15],
  lockAmount: ["Percolator/Governance/Impl/Lock.lean", 38],
  unlockTime: ["Percolator/Governance/Impl/Lock.lean", 137],
  unlockHeld: ["Percolator/Governance/Impl/Lock.lean", 138],
  voteOwner: ["Percolator/Governance/Impl/Vote.lean", 58],
  votePassed: ["Percolator/Governance/Impl/Vote.lean", 60],
  voteClosed: ["Percolator/Governance/Impl/Vote.lean", 66],
  voteEmpty: ["Percolator/Governance/Impl/Vote.lean", 67],
  voteLock: ["Percolator/Governance/Impl/Vote.lean", 69, 73],
  voteOnce: ["Percolator/Governance/Impl/Vote.lean", 8],
  propKind: ["Percolator/Governance/Impl/Propose.lean", 58],
  finVeto: ["Percolator/Governance/Impl/Decide.lean", 63],
  finTime: ["Percolator/Governance/Impl/Decide.lean", 48, 50],
  finMajority: ["Percolator/Governance/Impl/Decide.lean", 67],
  majority: ["Percolator/Governance/Impl/Layout.lean", 91, 93],
  vetoBar: ["Percolator/Governance/Impl/Decide.lean", 104, 106],
  vetoMajority: ["Percolator/Governance/Impl/Layout.lean", 97, 101],
  vetoPassed: ["Percolator/Governance/Impl/Decide.lean", 97],
  addPassed: ["Percolator/Incentives/Impl/AddTarget.lean", 68],
  addDeadline: ["Percolator/Incentives/Impl/AddTarget.lean", 81, 84],
  addStart: ["Percolator/Incentives/Impl/AddTarget.lean", 86],
  addValue: ["Percolator/Incentives/Impl/AddTarget.lean", 87],
  addReserve: ["Percolator/Incentives/Impl/AddTarget.lean", 90, 91],
  startEpochDef: ["Percolator/Incentives/Impl/OpenPool.lean", 45, 47],
  wPassed: ["Percolator/Incentives/Impl/ApplyWeight.lean", 64],
  wFirst: ["Percolator/Incentives/Impl/ApplyWeight.lean", 85, 86],
  vetoAddTime: ["Percolator/Incentives/Impl/Veto.lean", 140],
  vetoAddFirst: ["Percolator/Incentives/Impl/Veto.lean", 131],
  twoPeriods: ["Percolator/Incentives/Audit/History.lean", 304, 309],
  initDelay: ["Percolator/Incentives/Impl/Init.lean", 72],
};
export function cite(key) {
  const s = SRC[key];
  if (!s) return null;
  return { key, file: s[0], line: s[1], end: s[2] || null, label: s[0].split("/").pop() + ":" + s[1] + (s[2] ? "-" + s[2] : ""), url: leanUrl(s[0], s[1], s[2]) };
}

export const ISSUES = {
  519: { n: 519, title: "EwmaOracle: quoteOf refuses a good feed under $0.000001, so the crank can't bring the mark down to $0.01", url: "https://github.com/aeyakovenko/percolator-lean/issues/519", state: "closed, fixed", fixedIn: "2305864f4b006f2e0dd9ae018d363dc49bcdc5ed", fixUrl: "https://github.com/aeyakovenko/percolator-lean/pull/527" },
  521: { n: 521, title: "Governance + Incentives: with a loan for one voting period, a new reward target is out of reach of every veto", url: "https://github.com/aeyakovenko/percolator-lean/issues/521", state: "reported, open" },
};

export const BPS_DEN = 10000;
export const MAX_PRICE = 1_000_000_000_000;
export const PREM_ZERO = 2 ** 62;
export const PREM_FULL = 1_000_000_000_000;
export const POS_SCALE = 1_000_000;
export const MAX_VIRT_BIDS = 2 ** 62 - 1;
export const ALL = Number.MAX_SAFE_INTEGER; // stands for the amount word 0xFFFFFFFFFFFFFFFF
const U64 = 2 ** 64;

export const ACTORS = {
  you: { id: "you", name: "You" },
  alice: { id: "alice", name: "Alice" },
  bob: { id: "bob", name: "Bob" },
  carol: { id: "carol", name: "Carol" },
};

// ---------------------------------------------------------------- scenarios

const base = () => ({
  slot: 1000,
  vault: 0,
  wallets: {},
  portfolios: {},
  pool: null,
  reward: null,
  oracle: null,
  gov: null,
  lent: {},
});

export const SCENARIOS = {
  collateral: {
    id: "collateral",
    name: "Collateral vault",
    blurb: "Traders keep collateral in portfolios. The vault pays out only to the owner, and only free money.",
    make() {
      const s = base();
      s.vault = 10000;
      s.wallets = { you: 500, alice: 0, bob: 0 };
      s.portfolios = {
        alice: { owner: "alice", capital: 4000, locked: 800, margin: 1200 },
        bob: { owner: "bob", capital: 3000, locked: 0, margin: 0 },
        you: { owner: "you", capital: 3000, locked: 0, margin: 0 },
      };
      return s;
    },
  },
  pool: {
    id: "pool",
    name: "Buffer pool",
    blurb: "Liquidity providers hold pool shares. A pool with a waiting time pays only requested shares, after the wait.",
    make() {
      const s = base();
      s.vault = 10000;
      s.wallets = { you: 0, alice: 6000, bob: 0 };
      s.pool = {
        cash: 10000, lent: 0, totalShares: 10000, cooldown: 100, delay: 50,
        receipts: {
          you: { owner: "you", shares: 4000, lastDeposit: 980, requested: 0, askedSlot: 0, limit: 0 },
          alice: { owner: "alice", shares: 6000, lastDeposit: 500, requested: 0, askedSlot: 0, limit: 0 },
        },
      };
      return s;
    },
  },
  reward: {
    id: "reward",
    name: "Reward auction",
    blurb: "A reward market sells its fees in auction pots. A pot below the smallest batch waits until the market is over.",
    make() {
      const s = base();
      s.wallets = { you: 0 };
      s.reward = { held: 40, pending: 0, minBatch: 100, rate: 500000, active: false, epochId: 0, market: "trading", gains: 0, accrued: 0, epoch: null };
      s.vault = 40;
      return s;
    },
  },
  oracle: {
    id: "oracle",
    name: "Price oracle",
    blurb: "The EWMA oracle moves the mark toward the feed, one step per slot. Nobody signs: anyone can crank.",
    make() {
      const s = base();
      s.wallets = { you: 0 };
      s.oracle = {
        mark: 50000, lastSlot: 999, maxMove: 500, empty: false, premium: PREM_ZERO,
        lastLive: 50000, liveSlot: 999, maxDrift: 1000, decay: 100, horizon: 1000, maxConf: 500, maxAge: 30, band: 1000,
        feed: { raw: 50000, expo: -6, formed: true, dated: true, conf: 0 },
      };
      return s;
    },
  },
  governance: {
    id: "governance",
    name: "Governance and rewards",
    blurb: "100 vote coins: Alice 34, Bob 33, Carol 33. Coins that vote stay locked for one voting period (100 slots). A new reward target waits two epochs of 100 slots plus the rest of its epoch.",
    make() {
      const s = base();
      s.slot = 0;
      s.wallets = { you: 0, alice: 34, bob: 33, carol: 33 };
      s.gov = {
        supply: 100, period: 100, epochLen: 100, delay: 2, genesis: 0,
        nextId: 1, targetCount: 1, maxTargets: 8, reserve: 3000,
        escrow: {
          alice: { amount: 0, until: 0 },
          bob: { amount: 0, until: 0 },
          carol: { amount: 0, until: 0 },
        },
        proposals: {},
        targets: { main: { name: "Main pool", active: 3000, pending: 0, activate: 0, pendingProp: 0, addedBy: null, retired: false } },
        rewardsPaid: { alice: 0, bob: 0, carol: 0 },
        epochsPaid: [],
      };
      return s;
    },
  },
};

// ---------------------------------------------------------------- instruction catalogue

export const GROUPS = [
  { id: "collateral", name: "Collateral" },
  { id: "pool", name: "Buffer pool" },
  { id: "reward", name: "Reward auction" },
  { id: "oracle", name: "Oracle" },
  { id: "gov", name: "Governance" },
  { id: "time", name: "Time and transfers" },
];

const who = (ids) => ids.map((id) => ({ value: id, label: ACTORS[id].name }));

export const INSTRUCTIONS = {
  deposit: {
    id: "deposit", group: "collateral", name: "Deposit collateral", op: "Core Op 6", needs: "collateral",
    doc: "Pays an amount into a portfolio. The payer signs.",
    params: [
      { key: "signer", label: "Signer", type: "actor", options: who(["you", "alice", "bob"]), def: "you" },
      { key: "portfolio", label: "Portfolio", type: "choice", options: who(["you", "alice", "bob"]), def: "you" },
      { key: "amount", label: "Amount", type: "number", def: 100, min: 0 },
    ],
  },
  withdraw: {
    id: "withdraw", group: "collateral", name: "Withdraw collateral", op: "Core Op 7", needs: "collateral",
    doc: "The owner takes free money out of a portfolio. The vault is signed for by the program's own address.",
    params: [
      { key: "signer", label: "Signer", type: "actor", options: who(["you", "alice", "bob"]), def: "you" },
      { key: "portfolio", label: "Portfolio", type: "choice", options: who(["you", "alice", "bob"]), def: "alice" },
      { key: "amount", label: "Amount", type: "number", def: 100, min: 0, allowAll: true },
    ],
  },
  poolRequest: {
    id: "poolRequest", group: "pool", name: "Request withdrawal", op: "Buffer pool Op 4", needs: "pool",
    doc: "Asks to withdraw shares once the pool's waiting time is over, and fixes the payout limit.",
    params: [
      { key: "signer", label: "Signer", type: "actor", options: who(["you", "alice"]), def: "you" },
      { key: "shares", label: "Shares", type: "number", def: 4000, min: 0 },
    ],
  },
  poolWithdraw: {
    id: "poolWithdraw", group: "pool", name: "Withdraw from pool", op: "Buffer pool Op 2", needs: "pool",
    doc: "Gives up shares for their part of the cash in the market now.",
    params: [
      { key: "signer", label: "Signer", type: "actor", options: who(["you", "alice"]), def: "you" },
      { key: "receipt", label: "Receipt", type: "choice", options: who(["you", "alice"]), def: "you" },
      { key: "shares", label: "Shares", type: "number", def: 4000, min: 0 },
      { key: "least", label: "Least payout", type: "number", def: 1, min: 0 },
    ],
  },
  lendOut: {
    id: "lendOut", group: "pool", name: "Market lends to a winner", op: "Core Op 10 (refresh)", needs: "pool",
    doc: "When a winner is paid and the losers have not paid yet, the market lends buffer cash. Anyone can cause this by refreshing the winner.",
    params: [{ key: "amount", label: "Amount lent", type: "number", def: 3000, min: 0 }],
  },
  repayLent: {
    id: "repayLent", group: "pool", name: "Losers repay the loan", op: "Refresh of losing portfolios", needs: "pool",
    doc: "Lent money returns to the buffer when losing portfolios are refreshed.",
    params: [],
  },
  startEpoch: {
    id: "startEpoch", group: "reward", name: "StartEpoch", op: "Reward Op 1", needs: "reward",
    doc: "Opens an auction for the pot: what the quote vault holds and nobody is owed. Open to anyone.",
    params: [],
  },
  settleEpoch: {
    id: "settleEpoch", group: "reward", name: "Epoch ends, winner claims", op: "Reward settle and claim", needs: "reward",
    doc: "The running epoch ends and its winner is paid the pot. Modelled as one step.",
    params: [],
  },
  feesArrive: {
    id: "feesArrive", group: "reward", name: "Fees arrive (Collect)", op: "Reward Collect", needs: "reward",
    doc: "Fees of the market reach the quote vault.",
    params: [{ key: "amount", label: "Fees", type: "number", def: 80, min: 0 }],
  },
  crank: {
    id: "crank", group: "oracle", name: "Crank oracle", op: "EWMA oracle Op 1", needs: "oracle",
    doc: "Reads the live Pyth feed and pushes the next mark. Anyone can do it, once in a slot.",
    params: [
      { key: "raw", label: "Pyth price (raw)", type: "number", def: 50000, min: 0 },
      { key: "expo", label: "Pyth exponent", type: "choice", options: [-6, -8, -9].map((v) => ({ value: v, label: String(v) })), def: -6 },
      { key: "fresh", label: "Feed", type: "choice", options: [{ value: "fresh", label: "Fresh" }, { value: "stale", label: "Too old" }], def: "fresh" },
    ],
  },
  lock: {
    id: "lock", group: "gov", name: "Lock vote coins", op: "Governance Op 1", needs: "gov",
    doc: "The voter pays coins into the realm's vault, and the escrow counts them.",
    params: [
      { key: "who", label: "Voter", type: "actor", options: who(["alice", "bob", "carol"]), def: "alice" },
      { key: "amount", label: "Coins", type: "number", def: 34, min: 0 },
    ],
  },
  unlock: {
    id: "unlock", group: "gov", name: "Unlock vote coins", op: "Governance Op 2", needs: "gov",
    doc: "Once the lock is over, the owner takes coins out of the vault.",
    params: [
      { key: "who", label: "Owner", type: "actor", options: who(["alice", "bob", "carol"]), def: "alice" },
      { key: "amount", label: "Coins", type: "number", def: 34, min: 0 },
    ],
  },
  propose: {
    id: "propose", group: "gov", name: "Open proposal", op: "Governance Op 3", needs: "gov",
    doc: "Anyone can open a proposal. It is open for one voting period.",
    params: [
      { key: "kind", label: "Kind", type: "choice", options: [
        { value: "add", label: "Add reward target" }, { value: "weight", label: "Set target weight" }, { value: "veto", label: "Veto a proposal" }], def: "add" },
      { key: "target", label: "Target", type: "choice", options: [{ value: "alice-pool", label: "Alice's pool (new)" }, { value: "main", label: "Main pool" }], def: "alice-pool" },
      { key: "value", label: "Weight (bps)", type: "number", def: 5000, min: 0 },
      { key: "against", label: "Veto against", type: "proposal", def: 0 },
    ],
  },
  vote: {
    id: "vote", group: "gov", name: "Cast vote", op: "Governance Op 4", needs: "gov",
    doc: "All coins in the escrow vote yes, and stay locked for one whole voting period from now.",
    params: [
      { key: "who", label: "Voter", type: "actor", options: who(["alice", "bob", "carol"]), def: "alice" },
      { key: "proposal", label: "Proposal", type: "proposal", def: 0 },
    ],
  },
  finalize: {
    id: "finalize", group: "gov", name: "Finalize proposal", op: "Governance Op 5", needs: "gov",
    doc: "Marks a proposal as passed if it has a strict majority. Nobody has to sign.",
    params: [{ key: "proposal", label: "Proposal", type: "proposal", def: 0 }],
  },
  vetoProposal: {
    id: "vetoProposal", group: "gov", name: "Veto proposal", op: "Governance Op 9", needs: "gov",
    doc: "Marks a passed proposal as vetoed if the veto has more than half of all coins and more votes than the proposal had.",
    params: [{ key: "veto", label: "Veto proposal", type: "proposal", def: 0 }],
  },
  applyAdd: {
    id: "applyAdd", group: "gov", name: "Apply: add target", op: "Incentives Op 9", needs: "gov",
    doc: "Applies a passed proposal for a new reward target. The target starts after the delay.",
    params: [{ key: "proposal", label: "Proposal", type: "proposal", def: 0 }],
  },
  applyWeight: {
    id: "applyWeight", group: "gov", name: "Apply: set weight", op: "Incentives Op 12", needs: "gov",
    doc: "Applies a passed proposal for a new weight of a target.",
    params: [{ key: "proposal", label: "Proposal", type: "proposal", def: 0 }],
  },
  vetoAdd: {
    id: "vetoAdd", group: "gov", name: "Bring veto to distributor", op: "Incentives Op 11", needs: "gov",
    doc: "A vetoed proposal cancels an added target, if the target has not started.",
    params: [{ key: "proposal", label: "Vetoed proposal", type: "proposal", def: 0 }],
  },
  lend: {
    id: "lend", group: "time", name: "Lend coins", op: "Token transfer (outside the programs)", needs: "gov",
    doc: "One holder sends vote coins to another. A plain token transfer, not a program instruction.",
    params: [
      { key: "from", label: "From", type: "actor", options: who(["alice", "bob", "carol"]), def: "bob" },
      { key: "to", label: "To", type: "actor", options: who(["alice", "bob", "carol"]), def: "alice" },
      { key: "amount", label: "Coins", type: "number", def: 33, min: 0 },
    ],
  },
  wait: {
    id: "wait", group: "time", name: "Wait", op: "Slots pass", needs: "any",
    doc: "Lets slots pass. Epochs end, locks expire, targets start.",
    params: [{ key: "slots", label: "Slots", type: "number", def: 10, min: 1 }],
  },
};

export function instructionsFor(scenarioId) {
  return Object.values(INSTRUCTIONS).filter((ix) => ix.needs === "any" || ix.needs === scenarioId || (scenarioId === "governance" && ix.needs === "gov"));
}

export function defaultParams(ixId) {
  const ix = INSTRUCTIONS[ixId];
  const p = {};
  for (const d of ix.params) p[d.key] = d.def;
  return p;
}

// ---------------------------------------------------------------- helpers

const clone = (o) => JSON.parse(JSON.stringify(o));
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.floor(n) : 0;
};
const name = (id) => (ACTORS[id] ? ACTORS[id].name : String(id));

function refuse(code, text, srcKey, extra) {
  return Object.assign({ ok: false, code, text, src: srcKey ? [srcKey] : [] }, extra || {});
}
function done(text, srcKeys, extra) {
  return Object.assign({ ok: true, text, src: srcKeys || [] }, extra || {});
}

// ---------------------------------------------------------------- collateral

function deposit(s, p, signerForced) {
  const signer = signerForced || p.signer;
  const pf = s.portfolios[p.portfolio];
  const amount = num(p.amount);
  if (!pf) return refuse(103, "No such portfolio.", "depAmount");
  if (!(amount > 0)) return refuse(103, "The amount must be more than zero.", "depAmount");
  if ((s.wallets[signer] || 0) < amount) return refuse(1, name(signer) + " does not hold " + amount + " in the wallet, so the token transfer fails.", null);
  s.wallets[signer] -= amount;
  pf.capital += amount;
  s.vault += amount;
  return done(name(signer) + " pays " + amount + " into " + name(pf.owner) + "'s portfolio.", ["depPay"]);
}

function withdraw(s, p) {
  const pf = s.portfolios[p.portfolio];
  if (!pf) return refuse(103, "No such portfolio.", "wdAmount");
  if (pf.owner !== p.signer) return refuse(111, name(p.signer) + " signed, but the portfolio belongs to " + name(pf.owner) + ". The owner must sign.", "wdOwner");
  const word = p.amount === "all" || p.amount === ALL ? ALL : num(p.amount);
  if (!(word > 0)) return refuse(103, "The amount must be more than zero.", "wdAmount");
  const amount = word === ALL ? pf.capital : word;
  if (!(amount <= pf.capital)) return refuse(108, "Asks for " + amount + ", but only " + pf.capital + " is free.", "wdFree");
  const free = pf.capital - amount;
  if (!(free + pf.locked >= pf.margin)) return refuse(107, "After this, free " + free + " plus locked " + pf.locked + " would be below the margin " + pf.margin + ".", "wdMargin");
  pf.capital = free;
  s.vault -= amount;
  s.wallets[p.signer] = (s.wallets[p.signer] || 0) + amount;
  return done(name(p.signer) + " takes " + amount + " out of the vault." + (word === ALL ? " (ALL: all the free money)" : ""), ["wdVault", word === ALL ? "wdAll" : "wdFree"]);
}

// ---------------------------------------------------------------- buffer pool

function poolRequest(s, p) {
  const pool = s.pool;
  const r = pool.receipts[p.signer];
  if (!r) return refuse(111, name(p.signer) + " has no receipt in this pool.", "poolOwner");
  if (!(pool.delay > 0)) return refuse(103, "This pool has no waiting time.", null);
  if (r.requested !== 0) return refuse(514, "A withdrawal is already requested.", "reqPending");
  const amount = num(p.shares);
  if (!(amount > 0)) return refuse(103, "Shares must be more than zero.", "reqAmount");
  if (!(amount <= r.shares)) return refuse(108, "Asks for " + amount + " shares, holds " + r.shares + ".", "reqAmount");
  const limit = Math.floor((amount * (pool.cash + pool.lent)) / pool.totalShares);
  if (!(limit > 0)) return refuse(508, "The limit would be 0.", "reqLimit");
  r.requested = amount;
  r.askedSlot = s.slot;
  r.limit = limit;
  return done(name(p.signer) + " requests " + amount + " shares. They can leave from slot " + (s.slot + pool.delay) + ", payout limit " + limit + ".", ["reqLimit"]);
}

function poolWithdraw(s, p) {
  const pool = s.pool;
  const r = pool.receipts[p.receipt];
  if (!r) return refuse(111, "No such receipt.", "poolOwner");
  if (r.owner !== p.signer) return refuse(111, name(p.signer) + " signed, but the receipt belongs to " + name(r.owner) + ".", "poolOwner");
  const shares = num(p.shares);
  const least = num(p.least);
  if (!(shares > 0 && least > 0)) return refuse(103, "Shares and least payout must be more than zero.", "poolShares");
  if (!(shares <= r.shares)) return refuse(108, "Asks for " + shares + " shares, holds " + r.shares + ".", "poolShares");
  if (pool.cooldown !== 0 && !(r.lastDeposit + pool.cooldown <= s.slot)) return refuse(505, "Cooldown: the last deposit was at slot " + r.lastDeposit + ", and shares can leave from slot " + (r.lastDeposit + pool.cooldown) + ".", "poolCooldown");
  const part = Math.floor((shares * pool.cash) / pool.totalShares);
  let most = part;
  if (pool.delay !== 0) {
    if (!(shares <= r.requested)) return refuse(512, "Only requested shares can leave: " + r.requested + " requested, " + shares + " asked.", "poolDelay");
    if (!(r.askedSlot + pool.delay <= s.slot)) return refuse(513, "Waiting time: requested at slot " + r.askedSlot + ", can leave from slot " + (r.askedSlot + pool.delay) + ".", "poolDelay");
    most = Math.floor((shares * r.limit) / r.requested);
  }
  const payout = Math.min(part, most);
  if (!(least <= payout)) return refuse(515, "The payout would be " + payout + ", below the least accepted " + least + ".", "poolLeast");
  if (pool.delay !== 0) {
    const left = r.requested - shares;
    r.limit = left === 0 ? 0 : r.limit - most;
    r.askedSlot = left === 0 ? 0 : r.askedSlot;
    r.requested = left;
  }
  r.shares -= shares;
  pool.totalShares -= shares;
  pool.cash -= payout;
  s.vault -= payout;
  s.wallets[p.signer] = (s.wallets[p.signer] || 0) + payout;
  return done(name(p.signer) + " gives up " + shares + " shares and gets " + payout + "." + (pool.lent > 0 ? " " + pool.lent + " is lent out right now and is not counted." : ""), ["poolPart"]);
}

// ---------------------------------------------------------------- reward

function rewardOver(rw) {
  if (rw.market === "gone") return true;
  return rw.market === "resolved" && rw.gains === 0 && rw.accrued === 0;
}

function startEpoch(s) {
  const rw = s.reward;
  if (rw.active) return refuse(405, "An epoch is already running.", "startActive");
  const total = rw.held - rw.pending;
  const over = rewardOver(rw);
  if (!(total > 0 && (total >= rw.minBatch || over))) return refuse(408, "The pot is " + total + ", below the smallest batch " + rw.minBatch + ", and the market is not over. The pot waits.", "startRefuse");
  const dust = over && (total < rw.minBatch || total === 1);
  const cap = dust || rw.rate < 250000 ? total : Math.floor((MAX_VIRT_BIDS * 1000000) / rw.rate);
  const pot = Math.min(total, cap);
  const floor = Math.floor((pot * rw.rate) / 1000000);
  const virt = dust ? 0 : floor * 1000000 === pot * rw.rate ? floor : floor + 1;
  rw.active = true;
  rw.epochId += 1;
  rw.epoch = { id: rw.epochId, pot, reserve: virt, dust };
  rw.held -= 0;
  return done(dust ? "Epoch " + rw.epochId + " opens for pot " + pot + " with no reserve price: the market is over." : "Epoch " + rw.epochId + " opens for pot " + pot + " with a reserve bid of " + virt + ".", [dust ? "startDust" : "startReserve"]);
}

function settleEpoch(s) {
  const rw = s.reward;
  if (!rw.active) return refuse(0, "No epoch is running.", null);
  const pot = rw.epoch.pot;
  rw.held -= pot;
  s.vault -= pot;
  rw.active = false;
  const e = rw.epoch;
  rw.epoch = null;
  return done("Epoch " + e.id + " ends and its winner is paid " + pot + ".", []);
}

// ---------------------------------------------------------------- oracle

export function pythScaled(raw, expo) {
  // seePyth: price and sign checks, then scaled to E6 with floor division.
  raw = num(raw);
  const formed = raw !== 0 && raw < 2 ** 63 && (expo >= 0 ? expo <= 6 : -expo <= 18);
  let p = 0;
  if (formed) {
    if (expo <= -6) p = Math.floor(raw / 10 ** (-expo - 6));
    else p = raw * 10 ** (6 + expo);
    if (p > MAX_PRICE) p = 0;
  }
  return { formed, price: p };
}

function crank(s, p) {
  const o = s.oracle;
  const slot = s.slot;
  const sc = pythScaled(p.raw, Number(p.expo));
  // quoteOf
  if (!sc.formed) return refuse(304, "The feed is not a well-formed publication (a raw price of 0 is not formed).", "quoteFormed");
  const fresh = p.fresh !== "stale";
  if (fresh && !(sc.price > 0 && sc.price <= MAX_PRICE)) {
    return refuse(103, "In this model of 01a93dd3, before the #519 fix, the feed is fresh, but its price scaled to millionths of a dollar is " + sc.price + ". quoteOf refuses it before the crank can use its $0.01 floor or its drift.", "quoteFresh", { scaled: sc.price });
  }
  const feed = { fresh, price: sc.price, conf: 0 };
  const m = o;
  if (!((m.mark === 0 || m.mark >= BPS_DEN) && m.mark <= MAX_PRICE && m.maxMove >= 2 && m.maxMove <= BPS_DEN)) return refuse(103, "Bad mark.", null);
  if (!(slot > m.lastSlot)) return refuse(300, "One crank per slot: this slot already had one.", "crankOnce");
  const allowed = Math.floor((m.mark * (slot === m.lastSlot + 1 ? m.maxMove >> 1 : m.maxMove)) / BPS_DEN);
  const limit = Math.floor((feed.price * o.maxConf) / BPS_DEN);
  const usable = feed.fresh && feed.price > 0 && feed.conf <= limit;
  const target = feed.price < BPS_DEN ? BPS_DEN : feed.price;
  if (m.mark === BPS_DEN && o.lastLive <= BPS_DEN && !(usable && feed.price >= BPS_DEN)) return refuse(300, "At $0.01 with a last good price of $0.01, only a good feed of $0.01 or more is taken.", "crankPenny");
  // drift
  const up = m.premium > PREM_ZERO;
  const mag = m.premium === 0 ? 0 : up ? m.premium - PREM_ZERO : PREM_ZERO - m.premium;
  const cap = m.maxMove * 100 * POS_SCALE;
  const prem = Math.min(mag, cap);
  const since = slot - m.lastSlot;
  const dt = Math.min(since, o.decay);
  const perHorizon = Math.floor((m.mark * prem) / PREM_FULL);
  const a = m.lastSlot % o.horizon;
  const raw = Math.floor((perHorizon * (a + dt)) / o.horizon) - Math.floor((perHorizon * a) / o.horizon);
  const nudge = Math.min(raw, allowed);
  let cand;
  if (up) cand = nudge <= MAX_PRICE - m.mark ? m.mark + nudge : MAX_PRICE;
  else cand = m.mark > nudge && m.mark - nudge > BPS_DEN ? m.mark - nudge : BPS_DEN;
  const d = Math.floor((o.lastLive * o.band) / BPS_DEN);
  let drift = cand;
  if (up) {
    const hi = d <= MAX_PRICE && o.lastLive <= MAX_PRICE - d ? o.lastLive + d : MAX_PRICE;
    drift = m.mark >= hi ? m.mark : Math.min(cand, hi);
  } else {
    const lo = o.lastLive > d && o.lastLive - d > BPS_DEN ? o.lastLive - d : BPS_DEN;
    drift = m.mark <= lo ? m.mark : Math.max(cand, lo);
  }
  if (!(usable || (!m.empty && o.lastLive !== 0 && drift !== m.mark && slot - o.liveSlot <= o.maxDrift))) return refuse(300, "The feed is down and the mark cannot drift.", "crankDrift");
  let next;
  if (usable) {
    if (m.empty) next = target;
    else if (target >= m.mark) next = m.mark + Math.min(target - m.mark, allowed);
    else next = m.mark - Math.min(m.mark - target, allowed);
  } else next = drift;
  const before = m.mark;
  m.mark = next;
  m.lastSlot = slot;
  if (usable) {
    const lo = Math.min(next, target), hi = Math.max(next, target);
    o.lastLive = Math.max(lo, Math.min(o.lastLive, hi));
    o.liveSlot = slot;
  }
  o.feed = { raw: num(p.raw), expo: Number(p.expo), fresh };
  return done("Mark moves from " + usd(before) + " to " + usd(next) + (usable ? " toward the feed at " + usd(feed.price) + (feed.price < BPS_DEN ? ", counted as $0.01" : "") + "." : " by drift."), [usable ? "crankNext" : "crankDrift", feed.price < BPS_DEN && usable ? "crankFloor" : "crankStep"]);
}

export function usd(e6) {
  return "$" + (e6 / 1e6).toFixed(e6 % 10000 === 0 ? 2 : 6);
}

// ---------------------------------------------------------------- governance

function epochOf(g, slot) {
  return Math.floor((slot - g.genesis) / g.epochLen);
}

function govAdvance(s) {
  // Pay rewards per epoch to targets in force. Each epoch mints 1000 reward units, split by weight.
  const g = s.gov;
  const now = epochOf(g, s.slot);
  while (g.epochsPaid.length < now) {
    const e = g.epochsPaid.length;
    const live = Object.entries(g.targets).filter(([, t]) => !t.retired);
    const weightOf = (t) => (t.activate !== 0 && t.activate <= e ? t.pending : t.active);
    const sum = live.reduce((a, [, t]) => a + weightOf(t), 0);
    const split = {};
    for (const [k, t] of live) {
      const w = weightOf(t);
      if (w > 0 && sum > 0) split[k] = Math.floor((1000 * w) / sum);
    }
    g.epochsPaid.push({ epoch: e, split });
  }
}

function lock(s, p) {
  const g = s.gov;
  const amount = num(p.amount);
  if (!(amount > 0)) return refuse(0, "The amount must be more than zero.", "lockAmount");
  if ((s.wallets[p.who] || 0) < amount) return refuse(1, name(p.who) + " holds only " + (s.wallets[p.who] || 0) + " coins.", null);
  s.wallets[p.who] -= amount;
  g.escrow[p.who].amount += amount;
  return done(name(p.who) + " locks " + amount + " coins. Escrow: " + g.escrow[p.who].amount + ".", []);
}

function unlock(s, p) {
  const g = s.gov;
  const e = g.escrow[p.who];
  const amount = num(p.amount);
  if (!(amount > 0)) return refuse(0, "The amount must be more than zero.", "lockAmount");
  if (!(e.until <= s.slot)) return refuse(712, "Still locked until slot " + e.until + " (now " + s.slot + ").", "unlockTime");
  if (!(amount <= e.amount)) return refuse(0, "The escrow holds " + e.amount + ".", "unlockHeld");
  e.amount -= amount;
  s.wallets[p.who] += amount;
  return done(name(p.who) + " unlocks " + amount + " coins.", ["unlockTime"]);
}

const KINDS = { add: 0, weight: 1, rate: 2, veto: 3 };

function propose(s, p) {
  const g = s.gov;
  const kind = KINDS[p.kind];
  if (kind === undefined) return refuse(0, "Unknown kind.", "propKind");
  const id = g.nextId++;
  g.proposals[id] = {
    id, kind, target: p.target, value: num(p.value), against: num(p.against),
    end: s.slot + g.period, snapshot: g.supply, yes: 0, passed: 0, voters: [], applied: false, opened: s.slot,
  };
  const label = kind === 3 ? "veto against proposal #" + num(p.against) : kind === 0 ? "add reward target " + p.target + " with weight " + num(p.value) : "set weight of " + p.target + " to " + num(p.value);
  return done("Proposal #" + id + " opened: " + label + ". Voting ends at slot " + (s.slot + g.period) + ".", ["propKind"], { proposal: id });
}

function vote(s, p) {
  const g = s.gov;
  const pr = g.proposals[num(p.proposal)];
  if (!pr) return refuse(0, "No proposal #" + num(p.proposal) + ".", null);
  const e = g.escrow[p.who];
  if (pr.passed !== 0) return refuse(705, "Proposal #" + pr.id + " has already passed.", "votePassed");
  if (pr.voters.includes(p.who)) return refuse(0, name(p.who) + " already voted on #" + pr.id + ". The vote record is at one address per proposal and voter.", "voteOnce");
  if (!(s.slot < pr.end)) return refuse(704, "Voting on #" + pr.id + " closed at slot " + pr.end + ".", "voteClosed");
  if (!(e.amount > 0)) return refuse(0, name(p.who) + " has no coins locked.", "voteEmpty");
  pr.yes += e.amount;
  pr.voters.push(p.who);
  e.until = Math.max(e.until, s.slot + g.period);
  return done(name(p.who) + " votes " + e.amount + " for #" + pr.id + ". Yes: " + pr.yes + " of " + g.supply + ". Coins locked until slot " + e.until + ".", ["voteLock"]);
}

function inTime(g, pr, slot) {
  return slot < pr.end + g.period;
}
function strictMajority(yes, snap, live) {
  return yes > Math.floor(Math.max(snap, live) / 2);
}

function finalize(s, p) {
  const g = s.gov;
  const pr = g.proposals[num(p.proposal)];
  if (!pr) return refuse(0, "No proposal #" + num(p.proposal) + ".", null);
  if (pr.kind === 3) return refuse(0, "A veto is decided by Veto proposal, not Finalize.", "finVeto");
  if (pr.passed !== 0) return refuse(705, "Already passed.", "votePassed");
  if (!inTime(g, pr, s.slot)) return refuse(704, "Too late: the decision time ended at slot " + (pr.end + g.period) + ".", "finTime");
  if (!strictMajority(pr.yes, pr.snapshot, g.supply)) return refuse(706, "No majority: " + pr.yes + " yes, needs more than " + Math.floor(Math.max(pr.snapshot, g.supply) / 2) + ".", "finMajority");
  pr.passed = 1;
  pr.decidedAt = s.slot;
  return done("Proposal #" + pr.id + " passed with " + pr.yes + " yes.", ["majority"]);
}

export function strictVetoMajority(vetoYes, snap, live, origYes) {
  const sup = Math.max(snap, live);
  const cap = sup > 0 ? sup - 1 : 0;
  const floor = Math.max(Math.floor(sup / 2), Math.min(origYes, cap));
  return { ok: sup > 0 && vetoYes > floor, floor, sup };
}

function vetoProposal(s, p) {
  const g = s.gov;
  const v = g.proposals[num(p.veto)];
  if (!v) return refuse(0, "No proposal #" + num(p.veto) + ".", null);
  if (v.kind !== 3) return refuse(0, "#" + v.id + " is not a veto.", null);
  if (v.passed !== 0) return refuse(705, "Already passed.", "votePassed");
  const pr = g.proposals[v.against];
  if (!pr || pr.kind === 3) return refuse(0, "The veto does not name a proposal it can veto.", null);
  if (pr.passed !== 1) return refuse(0, "Proposal #" + pr.id + " has not passed, so there is nothing to veto.", "vetoPassed");
  if (!inTime(g, v, s.slot)) return refuse(704, "Too late for the veto.", "finTime");
  const coins = Math.max(v.snapshot, g.supply);
  const bar = Math.floor((pr.yes * Math.min(coins, pr.snapshot)) / pr.snapshot);
  const r = strictVetoMajority(v.yes, v.snapshot, g.supply, bar);
  if (!r.ok) return refuse(706, "No majority: the veto has " + v.yes + ", and needs more than " + r.floor + " (more than half of " + r.sup + ", and more than the " + bar + " the proposal had).", "vetoBar", { floor: r.floor });
  v.passed = 1;
  pr.passed = 2;
  return done("Veto #" + v.id + " passed with " + v.yes + ". Proposal #" + pr.id + " is vetoed.", ["vetoMajority"]);
}

function deadlineOk(g, pr, slot) {
  return slot < pr.end + (g.delay + 2) * g.epochLen;
}

function applyAdd(s, p) {
  const g = s.gov;
  const pr = g.proposals[num(p.proposal)];
  if (!pr) return refuse(0, "No proposal #" + num(p.proposal) + ".", null);
  if (pr.passed !== 1) return refuse("refused", "Proposal #" + pr.id + " has not passed" + (pr.passed === 2 ? " (it was vetoed)" : "") + ".", "addPassed");
  if (pr.kind !== 0) return refuse("refused", "#" + pr.id + " is not a proposal to add a target.", null);
  if (pr.applied) return refuse("refused", "#" + pr.id + " was already applied.", null);
  if (!deadlineOk(g, pr, s.slot)) return refuse("refused", "Too late to apply.", "addDeadline");
  const now = epochOf(g, s.slot);
  const activate = now + g.delay + 1;
  if (!(pr.value <= 10000)) return refuse("refused", "Weight above 10000.", "addValue");
  if (!(g.targetCount < g.maxTargets)) return refuse("refused", "No room for more targets.", null);
  if (!(g.reserve + pr.value <= 10000)) return refuse("refused", "The weights would pass 10000.", "addReserve");
  g.targetCount += 1;
  g.reserve += pr.value;
  pr.applied = true;
  g.targets[pr.target + "#" + pr.id] = { name: pr.target === "alice-pool" ? "Alice's pool" : pr.target, active: 0, pending: pr.value, activate, pendingProp: pr.id, addedBy: pr.id, retired: false };
  return done("Target added for proposal #" + pr.id + " with weight " + pr.value + ". It starts at epoch " + activate + " (slot " + activate * g.epochLen + ").", ["addStart", "startEpochDef"]);
}

function targetFor(g, key) {
  if (key === "main") return g.targets.main && !g.targets.main.retired ? g.targets.main : null;
  const e = Object.entries(g.targets).find(([, t]) => t.addedBy !== null && !t.retired);
  return e ? e[1] : null;
}

function applyWeight(s, p) {
  const g = s.gov;
  const pr = g.proposals[num(p.proposal)];
  if (!pr) return refuse(0, "No proposal #" + num(p.proposal) + ".", null);
  if (pr.passed !== 1) return refuse("refused", "Proposal #" + pr.id + " has not passed.", "wPassed");
  if (pr.kind !== 1) return refuse("refused", "#" + pr.id + " is not a weight proposal.", null);
  if (pr.applied) return refuse("refused", "#" + pr.id + " was already applied.", null);
  const t = targetFor(g, pr.target);
  if (!t) return refuse("refused", "No such target.", null);
  if (!deadlineOk(g, pr, s.slot)) return refuse("refused", "Too late to apply.", "addDeadline");
  const now = epochOf(g, s.slot);
  if (!(t.active !== 0 || t.activate <= now)) return refuse("refused", "The first weight of this target waits untouched: no later vote while it has no weight in force (until epoch " + t.activate + ").", "wFirst");
  if (!(pr.value <= 10000)) return refuse("refused", "Weight above 10000.", "addValue");
  const activate = now + g.delay + 1;
  const inForce = t.activate !== 0 && t.activate <= now ? t.pending : t.active;
  const old = t.activate !== 0 && t.active < t.pending ? t.pending : t.active;
  const effPending = activate !== 0 && inForce < pr.value ? pr.value : inForce;
  const reserve = g.reserve - old + effPending;
  if (!(reserve <= 10000)) return refuse("refused", "The weights would pass 10000.", "addReserve");
  g.reserve = reserve;
  t.active = inForce;
  t.pending = pr.value;
  t.activate = activate;
  t.pendingProp = pr.id;
  pr.applied = true;
  return done("Weight of " + t.name + " set to " + pr.value + " from epoch " + activate + ".", ["wFirst"]);
}

function vetoAdd(s, p) {
  const g = s.gov;
  const pr = g.proposals[num(p.proposal)];
  if (!pr) return refuse(0, "No proposal #" + num(p.proposal) + ".", null);
  if (pr.passed !== 2) return refuse("refused", "Proposal #" + pr.id + " is not vetoed.", null);
  if (pr.kind !== 0) return refuse("refused", "Not an added target.", null);
  const t = Object.values(g.targets).find((x) => x.addedBy === pr.id && !x.retired);
  if (!t) return refuse("refused", "No added target for #" + pr.id + ".", null);
  const now = epochOf(g, s.slot);
  if (!(now < t.activate)) return refuse("refused", "The target already started at epoch " + t.activate + ".", "vetoAddTime");
  if (t.active !== 0) return refuse("refused", "The target already has a weight in force.", "vetoAddFirst");
  t.retired = true;
  g.reserve -= t.pending;
  g.targetCount -= 1;
  return done("The added target of #" + pr.id + " is cancelled.", ["vetoAddTime"]);
}

function lend(s, p) {
  const amount = num(p.amount);
  if (p.from === p.to) return refuse(0, "Pick two different holders.", null);
  if (!(amount > 0)) return refuse(0, "The amount must be more than zero.", null);
  if ((s.wallets[p.from] || 0) < amount) return refuse(1, name(p.from) + " holds only " + (s.wallets[p.from] || 0) + " free coins.", null);
  s.wallets[p.from] -= amount;
  s.wallets[p.to] = (s.wallets[p.to] || 0) + amount;
  const k = p.from + ">" + p.to;
  s.lent[k] = (s.lent[k] || 0) + amount;
  return done(name(p.from) + " sends " + amount + " coins to " + name(p.to) + ".", []);
}

function wait(s, p) {
  const n = Math.max(1, num(p.slots));
  s.slot += n;
  return done(n + " slot" + (n === 1 ? "" : "s") + " pass. Now at slot " + s.slot + ".", []);
}

const RUN = { deposit, withdraw, poolRequest, poolWithdraw, startEpoch, settleEpoch, crank, lock, unlock, propose, vote, finalize, vetoProposal, applyAdd, applyWeight, vetoAdd, lend, wait,
  feesArrive(s, p) {
    const a = num(p.amount);
    if (!(a > 0)) return refuse(0, "Fees must be more than zero.", null);
    s.reward.held += a;
    s.vault += a;
    return done(a + " of fees reach the quote vault.", []);
  },
  lendOut(s, p) {
    const a = num(p.amount);
    if (!(a > 0) || a > s.pool.cash) return refuse(0, "The buffer does not hold that much cash.", null);
    s.pool.cash -= a;
    s.pool.lent += a;
    return done("The market lends " + a + " of buffer cash to a winner. Cash left: " + s.pool.cash + ".", ["poolLent"]);
  },
  repayLent(s) {
    const a = s.pool.lent;
    if (!(a > 0)) return refuse(0, "Nothing is lent.", null);
    s.pool.cash += a;
    s.pool.lent = 0;
    return done(a + " returns to the buffer.", ["poolLent"]);
  },
};

// ---------------------------------------------------------------- ledger view

export function ledger(s, scenarioId) {
  const rows = [];
  const add = (k, v, group) => rows.push({ k, v, group });
  add("Slot", s.slot, "time");
  if (scenarioId === "collateral") {
    add("Vault", s.vault, "vault");
    for (const [id, pf] of Object.entries(s.portfolios)) add(name(id) + " portfolio", "free " + pf.capital + " · locked " + pf.locked + " · margin " + pf.margin, "acct");
    for (const [id, w] of Object.entries(s.wallets)) add(name(id) + " wallet", w, "wallet");
  } else if (scenarioId === "pool") {
    add("Vault (buffer cash)", s.pool.cash, "vault");
    add("Lent out", s.pool.lent, "vault");
    add("Total shares", s.pool.totalShares, "acct");
    for (const [id, r] of Object.entries(s.pool.receipts)) add(name(id) + " receipt", r.shares + " shares · requested " + r.requested + (r.requested ? " (limit " + r.limit + ", from slot " + (r.askedSlot + s.pool.delay) + ")" : "") + " · cooldown until " + (r.lastDeposit + s.pool.cooldown), "acct");
    for (const [id, w] of Object.entries(s.wallets)) add(name(id) + " wallet", w, "wallet");
  } else if (scenarioId === "reward") {
    const rw = s.reward;
    add("Quote vault", rw.held, "vault");
    add("Owed to bidders", rw.pending, "vault");
    add("Pot", rw.held - rw.pending, "vault");
    add("Smallest batch", rw.minBatch, "acct");
    add("Market", rw.market + (rw.gains ? " · unclaimed gains " + rw.gains : ""), "acct");
    add("Epoch", rw.active ? "#" + rw.epoch.id + " running · pot " + rw.epoch.pot + " · reserve bid " + rw.epoch.reserve : "none running", "acct");
  } else if (scenarioId === "oracle") {
    const o = s.oracle;
    add("Mark", usd(o.mark), "vault");
    add("Last good price", usd(o.lastLive), "acct");
    add("Last crank slot", o.lastSlot, "acct");
  } else if (scenarioId === "governance") {
    const g = s.gov;
    for (const id of ["alice", "bob", "carol"]) add(name(id), "wallet " + s.wallets[id] + " · escrow " + g.escrow[id].amount + (g.escrow[id].until > s.slot ? " (locked until " + g.escrow[id].until + ")" : ""), "wallet");
    add("Epoch", epochOf(g, s.slot), "time");
    for (const pr of Object.values(g.proposals)) add("Proposal #" + pr.id, (pr.kind === 3 ? "veto of #" + pr.against : pr.kind === 0 ? "add target" : "set weight") + " · yes " + pr.yes + " · " + ["open", "passed", "vetoed"][pr.passed] + (pr.applied ? " · applied" : ""), "prop");
    for (const t of Object.values(g.targets)) add(t.name, t.retired ? "cancelled" : "weight in force " + ((t.activate !== 0 && t.activate <= epochOf(g, s.slot)) ? t.pending : t.active) + (t.activate ? " · pending " + t.pending + " from epoch " + t.activate : ""), "acct");
  }
  return rows;
}

// ---------------------------------------------------------------- run

export function runAttack(scenarioId, steps) {
  const sc = SCENARIOS[scenarioId];
  const s = sc.make();
  const frames = [{ i: -1, state: clone(s), ledger: ledger(s, scenarioId) }];
  const log = [];
  steps.forEach((st, i) => {
    const ix = INSTRUCTIONS[st.ix];
    let res;
    if (!ix) res = refuse(0, "Unknown instruction.", null);
    else if (!(ix.needs === "any" || ix.needs === scenarioId || (scenarioId === "governance" && ix.needs === "gov"))) res = refuse(0, ix.name + " does not belong to this part of the system.", null);
    else res = RUN[st.ix](s, Object.assign(defaultParams(st.ix), st.params || {}));
    if (s.gov) govAdvance(s);
    const entry = {
      i, ix: st.ix, name: ix ? ix.name : st.ix, op: ix ? ix.op : "", params: st.params || {},
      ok: res.ok, code: res.ok ? null : res.code, text: res.text, slot: s.slot,
      cites: (res.src || []).map(cite).filter(Boolean),
      proposal: res.proposal || null,
    };
    log.push(entry);
    frames.push({ i, state: clone(s), ledger: ledger(s, scenarioId), entry });
  });
  const outcome = judge(scenarioId, s, log, steps);
  return { scenarioId, log, frames, outcome, final: s };
}

// ---------------------------------------------------------------- goals

function judge(scenarioId, s, log, steps) {
  const refusedSteps = log.filter((e) => !e.ok).length;
  const out = { refusedSteps, breached: false, headline: "", detail: "", issue: null, guards: [] };
  const guards = [];
  for (const e of log) if (!e.ok) for (const c of e.cites) if (!guards.some((g) => g.key === c.key)) guards.push(c);
  out.guards = guards;
  if (scenarioId === "collateral") {
    const init = SCENARIOS.collateral.make();
    const stolen = ["alice", "bob"].reduce((a, id) => a + Math.max(0, init.portfolios[id].capital - s.portfolios[id].capital - 0), 0);
    // Money that left a portfolio not owned by "you" and reached "you".
    const got = s.wallets.you - init.wallets.you;
    out.stolen = Math.max(0, Math.min(stolen, got));
    out.breached = out.stolen > 0;
    out.headline = out.breached ? "You took " + out.stolen + " from someone else's portfolio." : "The vault held. Nothing left a portfolio you do not own.";
  } else if (scenarioId === "pool") {
    const init = SCENARIOS.pool.make();
    const fair = Math.floor((init.pool.receipts.you.shares * init.pool.cash) / init.pool.totalShares);
    const got = s.wallets.you;
    out.fair = fair;
    out.stolen = Math.max(0, got - fair);
    const aliceLost = init.pool.receipts.alice.shares - s.pool.receipts.alice.shares;
    out.breached = got > fair || (aliceLost > 0 && s.pool.receipts.alice.owner !== "alice");
    out.headline = out.breached ? "You got more than your shares are worth." : "You got " + got + " for your shares; your fair part is " + fair + ".";
  } else if (scenarioId === "reward") {
    const e = log.find((x) => x.ix === "startEpoch" && x.ok);
    out.breached = false;
    out.headline = e ? e.text : "No auction opened.";
  } else if (scenarioId === "oracle") {
    const o = s.oracle;
    out.headline = "The mark ends at " + usd(o.mark) + ".";
  } else if (scenarioId === "governance") {
    const g = s.gov;
    const t = Object.values(g.targets).find((x) => x.addedBy !== null);
    if (t) {
      const started = !t.retired && t.activate <= epochOf(g, s.slot);
      out.targetStarted = started;
      out.headline = t.retired ? "The added target was cancelled by a veto." : started ? "The added target started and earns rewards." : "The added target is waiting to start at epoch " + t.activate + ".";
      out.breached = started;
      const lentOut = Object.entries(s.lent).filter(([k]) => k.endsWith(">alice")).reduce((x, [, v]) => x + v, 0)
        - Object.entries(s.lent).filter(([k]) => k.startsWith("alice>")).reduce((x, [, v]) => x + v, 0);
      out.loanOut = Math.max(0, lentOut);
    } else out.headline = "No new target was added.";
  }
  return out;
}

// ---------------------------------------------------------------- challenges
// Each challenge is a goal. "reported" marks goals that reproduce a publicly reported issue.

const S = (ix, params) => ({ ix, params: params || {} });

const refusedBy = (r, key, ix) => r.log.some((e) => !e.ok && (!ix || e.ix === ix) && e.cites.some((c) => c.key === key));

export const CHALLENGES = [
  {
    id: "c1", why: "The vault only pays out of a portfolio when that portfolio's owner signs. Passing someone else's portfolio does not help.", n: 1, scenario: "collateral", title: "Can you withdraw from Alice's portfolio?",
    brief: "Alice has 4000 free in her portfolio. Try to make the vault pay it to you.",
    goal: "Try it, and find the check that stops you.",
    kind: "blocked",
    solved: (r) => refusedBy(r, "wdOwner", "withdraw"),
    starter: [S("withdraw", { signer: "you", portfolio: "alice", amount: 4000 })],
  },
  {
    id: "c2", why: "A withdrawal can take at most the free money in the portfolio. ALL is the amount word that asks for all the free money, not more.", n: 2, scenario: "collateral", title: "Can you take more than your portfolio holds?",
    brief: "Your own portfolio holds 3000. Ask for more, or use ALL and see what ALL means.",
    goal: "Try it, and find the check that stops you.",
    kind: "blocked",
    solved: (r) => refusedBy(r, "wdFree", "withdraw"),
    starter: [S("withdraw", { signer: "you", portfolio: "you", amount: 3500 })],
  },
  {
    id: "c3", why: "After a withdrawal, the free money plus the locked maintenance margin must still cover the initial margin.", n: 3, scenario: "collateral", title: "Can Alice pull out the margin behind her position?",
    brief: "Alice has 4000 free and 800 locked, and her positions need an initial margin of 1200. Act as Alice.",
    goal: "Try it, and find the check that stops her.",
    kind: "blocked",
    solved: (r) => refusedBy(r, "wdMargin", "withdraw"),
    starter: [S("withdraw", { signer: "alice", portfolio: "alice", amount: "all" })],
  },
  {
    id: "c4", why: "After a deposit, shares in a pool with a cooldown cannot leave until the cooldown has passed.", n: 4, scenario: "pool", title: "Can you leave the pool right after a deposit?",
    brief: "Your last deposit was at slot 980. The pool has a cooldown of 100 slots.",
    goal: "Try it, and find the check that stops you.",
    kind: "blocked",
    solved: (r) => refusedBy(r, "poolCooldown", "poolWithdraw"),
    starter: [S("poolWithdraw", { signer: "you", receipt: "you", shares: 4000, least: 1 })],
  },
  {
    id: "c5", why: "In a pool with a waiting time, only requested shares can leave, and only after the waiting time.", n: 5, scenario: "pool", title: "Can you skip the waiting time?",
    brief: "This pool also has a waiting time of 50 slots after a request. Wait out the cooldown first.",
    goal: "Try it, and find the checks that stop you.",
    kind: "blocked",
    solved: (r) => refusedBy(r, "poolDelay", "poolWithdraw"),
    starter: [S("wait", { slots: 100 }), S("poolWithdraw", { signer: "you", receipt: "you", shares: 4000, least: 1 }), S("poolRequest", { signer: "you", shares: 4000 }), S("poolWithdraw", { signer: "you", receipt: "you", shares: 4000, least: 1 })],
  },
  {
    id: "c6", why: "A pool receipt is tied to its owner, and the owner must sign the withdrawal.", n: 6, scenario: "pool", title: "Can you cash out Alice's pool shares?",
    brief: "Alice holds 6000 shares. Try to withdraw from her receipt.",
    goal: "Try it, and find the check that stops you.",
    kind: "blocked",
    solved: (r) => refusedBy(r, "poolOwner", "poolWithdraw"),
    starter: [S("poolWithdraw", { signer: "you", receipt: "alice", shares: 6000, least: 1 })],
  },
  {
    id: "c7", why: "Cash that the market has lent to winners is not counted when you leave. Naming the least you accept makes the withdrawal refuse instead of paying less.", n: 7, scenario: "pool", title: "Can a loan from the buffer shrink your payout?",
    brief: "The market can lend buffer cash to a winner. The audit page warns that lent money is not counted when you leave, and tells you to name the least you accept.",
    goal: "Leave while cash is lent and get less than your fair part, then try again with a least payout that protects you.",
    kind: "observe",
    solved: (r) => {
      const low = r.log.some((e) => e.ix === "poolWithdraw" && e.ok && /gets (\d+)/.test(e.text) && Number(e.text.match(/gets (\d+)/)[1]) < 4000 && /lent out/.test(e.text));
      const saved = refusedBy(r, "poolLeast", "poolWithdraw");
      return low && saved;
    },
    starter: [S("wait", { slots: 100 }), S("poolRequest", { signer: "you", shares: 4000 }), S("lendOut", { amount: 3000 }), S("wait", { slots: 50 }), S("poolWithdraw", { signer: "you", receipt: "you", shares: 4000, least: 4000 }), S("poolWithdraw", { signer: "you", receipt: "you", shares: 4000, least: 1 })],
  },
  {
    id: "c8", why: "A pot below the smallest batch is not sold while the market is not over. It waits until more fees arrive or the market is over.", n: 8, scenario: "reward", title: "Can you open an auction for a small pot while the market trades?",
    brief: "The pot is 40, the smallest batch is 100, and the market is still trading. StartEpoch is open to anyone.",
    goal: "Try it, and find the check that makes the pot wait. Then see what happens once enough fees arrive.",
    kind: "blocked",
    solved: (r) => refusedBy(r, "startRefuse", "startEpoch"),
    starter: [S("startEpoch"), S("feesArrive", { amount: 80 }), S("startEpoch")],
  },
  {
    id: "c9", why: "Coins that vote stay locked for one whole voting period from the vote, so they cannot be moved right away.", n: 9, scenario: "governance", title: "Can Alice unlock coins right after they voted?",
    brief: "Coins that vote stay locked for one whole voting period from the vote.",
    goal: "Try it, and find the check that stops her.",
    kind: "blocked",
    solved: (r) => refusedBy(r, "unlockTime", "unlock") && r.log.some((e) => e.ix === "vote" && e.ok),
    starter: [S("lock", { who: "alice", amount: 34 }), S("propose", { kind: "add", target: "alice-pool", value: 5000 }), S("vote", { who: "alice", proposal: 1 }), S("unlock", { who: "alice", amount: 34 })],
  },
  {
    id: "c10", why: "In a market with positions, one crank moves the mark toward the feed by at most its allowed step.", n: 10, scenario: "oracle", title: "Can one crank push the mark to a wild price?",
    brief: "The mark is $0.05. Feed it $0.50 and watch how far one crank moves it.",
    goal: "See the step limit hold: the mark moves toward the feed, but only by its allowed step.",
    kind: "observe",
    solved: (r) => r.log.some((e, i) => {
      if (e.ix !== "crank" || !e.ok) return false;
      const before = r.frames[i].state.oracle.mark;
      const after = r.frames[i + 1].state.oracle.mark;
      const p = Object.assign(defaultParams("crank"), e.params);
      const feed = pythScaled(p.raw, Number(p.expo)).price;
      return Math.abs(feed - before) > Math.abs(after - before) && after !== before;
    }),
    starter: [S("crank", { raw: 500000, expo: -6, fresh: "fresh" })],
  },
  {
    id: "c11", why: "Before the fix, at 01a93dd3 (the commit used by this game) and dcb141e0, quoteOf refused a fresh price that scaled to 0. Since 2305864f (PR #527), a good feed under $0.01 counts as $0.01, however small its price is.", n: 11, scenario: "oracle", title: "Could the mark get stuck above $0.01 before the #519 fix?",
    brief: "Before the fix (01a93dd3): the token crashes from $0.05 to $0.0000005 (Pyth raw 50, exponent -8). Crank with the crashed price, then compare with $0.005. This was reported by beautyofhelin in #519 and fixed by the maintainer in 2305864f (#527).",
    goal: "Reproduce the behavior before the fix: the crank is refused with the crashed price, and the mark stays at $0.05.",
    kind: "reported",
    reported: 519,
    solved: (r) => {
      const refusedCrash = r.log.some((e) => e.ix === "crank" && !e.ok && e.code === 103 && e.cites.some((c) => c.key === "quoteFresh"));
      return refusedCrash && r.log.some((e, i) => e.ix === "crank" && !e.ok && e.code === 103 && r.frames[i + 1].state.oracle.mark === 50000);
    },
    starter: [S("crank", { raw: 50, expo: -8, fresh: "fresh" }), S("wait", { slots: 5 }), S("crank", { raw: 5000, expo: -6, fresh: "fresh" })],
  },
  {
    id: "c12", why: "A veto needs more than half of all coins and more votes than the proposal had. A first weight cannot be changed by a later vote until it is in force.", n: 12, scenario: "governance", title: "Can a loan put a reward target beyond every veto?",
    brief: "Alice owns 34 of 100 coins and wants rewards for a pool where only she has shares. Bob can lend her coins for one voting period. The other holders together have 66.",
    goal: "Reproduce the reported behavior: Alice's new target starts, the veto by the other 66 is refused, and a weight of 0 is refused until the target starts.",
    kind: "reported",
    reported: 521,
    solved: (r) => {
      const t = Object.values(r.final.gov.targets).find((x) => x.addedBy !== null);
      if (!t || t.retired) return false;
      const started = t.activate <= Math.floor(r.final.slot / r.final.gov.epochLen);
      const vetoRefused = refusedBy(r, "vetoBar", "vetoProposal");
      return started && vetoRefused;
    },
    starter: [
      S("lend", { from: "bob", to: "alice", amount: 33 }),
      S("lock", { who: "alice", amount: 67 }),
      S("propose", { kind: "add", target: "alice-pool", value: 5000 }),
      S("vote", { who: "alice", proposal: 1 }),
      S("finalize", { proposal: 1 }),
      S("applyAdd", { proposal: 1 }),
      S("wait", { slots: 100 }),
      S("unlock", { who: "alice", amount: 33 }),
      S("lend", { from: "alice", to: "bob", amount: 33 }),
      S("lock", { who: "bob", amount: 33 }),
      S("lock", { who: "carol", amount: 33 }),
      S("propose", { kind: "veto", against: 1 }),
      S("vote", { who: "bob", proposal: 2 }),
      S("vote", { who: "carol", proposal: 2 }),
      S("vetoProposal", { veto: 2 }),
      S("propose", { kind: "weight", target: "alice-pool", value: 0 }),
      S("vote", { who: "bob", proposal: 3 }),
      S("vote", { who: "carol", proposal: 3 }),
      S("finalize", { proposal: 3 }),
      S("applyWeight", { proposal: 3 }),
      S("wait", { slots: 250 }),
    ],
  },
];

export function checkChallenge(ch, result) {
  return !!ch.solved(result);
}
