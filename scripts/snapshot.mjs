// Builds data/snapshot.json from public Solana mainnet reads. Read-only: it only calls get* RPC methods.
import { readFile, writeFile } from "node:fs/promises";
import {
  fromBase64, decodeProgramAccount, decodeProgramDataHeader, decodeTokenAccount, decodePortfolio,
  decodePool, decodeMarket, decodeDex, sha256Hex, formatUnits, BPF_LOADER_UPGRADEABLE,
} from "../src/decode.js";

const RPCS = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"];
const round = JSON.parse(await readFile(new URL("../data/round.json", import.meta.url), "utf8"));

async function rpc(method, params) {
  let last;
  for (const url of RPCS) {
    try {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      if (!res.ok) throw new Error(url + " HTTP " + res.status);
      const j = await res.json();
      if (j.error) throw new Error(url + " " + JSON.stringify(j.error));
      return { result: j.result, url };
    } catch (e) { last = e; }
  }
  throw last;
}

async function many(keys) {
  const out = [];
  let slot = 0;
  for (let i = 0; i < keys.length; i += 10) {
    const { result } = await rpc("getMultipleAccounts", [keys.slice(i, i + 10), { encoding: "base64", commitment: "confirmed" }]);
    slot = Math.max(slot, result.context.slot);
    out.push(...result.value);
  }
  return { slot, accounts: out };
}

const keys = [round.vault, round.dex, ...round.programs.map((p) => p.address), ...round.prizes.map((p) => p.address), round.keeper.address, ...round.markets.map((m) => m.market)];
const first = await many(keys);
const byKey = new Map(keys.map((k, i) => [k, first.accounts[i]]));
const raw = (k) => { const a = byKey.get(k); return a ? fromBase64(a.data[0]) : null; };

const programs = [];
const pdKeys = [];
for (const p of round.programs) {
  const a = byKey.get(p.address);
  const d = decodeProgramAccount(raw(p.address));
  pdKeys.push(d.programData);
  programs.push({ ...p, owner: a.owner, executable: a.executable, programData: d.programData });
}
const pd = await many(pdKeys);
for (let i = 0; i < programs.length; i++) {
  const a = pd.accounts[i];
  const bytes = fromBase64(a.data[0]);
  const h = decodeProgramDataHeader(bytes);
  const hash = await sha256Hex(bytes.subarray(45));
  programs[i] = {
    id: programs[i].id, name: programs[i].name, role: programs[i].role, address: programs[i].address,
    certifiedSha256: programs[i].sha256, owner: programs[i].owner, programData: programs[i].programData,
    programDataOwner: a.owner, deploySlot: h.deploySlot.toString(), authorityOption: h.authorityOption,
    burned: h.burned, upgradeAuthority: h.upgradeAuthority, liveSha256: hash, hashMatches: hash === programs[i].sha256,
    programDataSize: bytes.length,
  };
}

const vaultBytes = raw(round.vault);
const vaultTok = decodeTokenAccount(vaultBytes);
const dex = decodeDex(raw(round.dex));

function accountRow(entry) {
  const a = byKey.get(entry.address);
  const row = { id: entry.id, address: entry.address, exists: !!a, owner: a ? a.owner : null, lamports: a ? a.lamports : 0, dataSize: a ? raw(entry.address).length : 0 };
  if (!a) return row;
  const bytes = raw(entry.address);
  if (entry.kind === "portfolio") {
    const p = decodePortfolio(bytes);
    row.record = "PFLO";
    row.capital = p.capital.toString();
    row.capitalText = formatUnits(p.capital, dex.decimals);
    row.legs = p.legs.map((l) => ({ side: l.side, marketId: l.marketId.toString(), market: l.market, rawBasis: l.rawBasis.toString(), posPnl: l.posPnl.toString() }));
  } else {
    const p = decodePool(bytes);
    const m = round.markets.find((x) => x.symbol === entry.market);
    const mk = decodeMarket(raw(m.market));
    row.record = "INSP";
    row.poolKind = p.poolKind;
    row.totalShares = p.totalShares.toString();
    row.marketAccount = m.market;
    row.marketRecorded = (entry.pool === "insurance" ? mk.insurance : mk.buffer).toString();
    row.marketRecordedText = formatUnits(entry.pool === "insurance" ? mk.insurance : mk.buffer, dex.decimals);
  }
  return row;
}

const sig = await rpc("getSignaturesForAddress", [round.vault, { limit: 15 }]);
const slotNow = Math.max(first.slot, pd.slot);
const bt = await rpc("getBlockTime", [slotNow]).catch(() => null);

const snapshot = {
  cluster: "mainnet-beta",
  slot: slotNow,
  blockTime: bt && bt.result ? bt.result : null,
  capturedAtUtc: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  rpc: "public Solana mainnet RPC",
  vault: {
    address: round.vault, owner: byKey.get(round.vault).owner, mint: vaultTok.mint, tokenOwner: vaultTok.owner,
    amount: vaultTok.amount.toString(), amountText: formatUnits(vaultTok.amount, dex.decimals), frozen: vaultTok.frozen,
  },
  dex: { address: round.dex, decimals: dex.decimals, allowFreeze: dex.allowFreeze, quoteMint: dex.quoteMint, vault: dex.vault },
  programs,
  accounts: [...round.prizes.map(accountRow), accountRow({ ...round.keeper, kind: "portfolio" })],
  markets: round.markets.map((m) => { const mk = decodeMarket(raw(m.market)); return { symbol: m.symbol, address: m.market, status: mk.status, insurance: mk.insurance.toString(), buffer: mk.buffer.toString(), imBps: mk.imBps.toString(), mmBps: mk.mmBps.toString() }; }),
  signatures: sig.result.map((s) => ({ signature: s.signature, slot: s.slot, blockTime: s.blockTime, err: s.err ? true : false, confirmationStatus: s.confirmationStatus })),
};
await writeFile(new URL("../data/snapshot.json", import.meta.url), JSON.stringify(snapshot, null, 2) + "\n");
console.log(JSON.stringify({ slot: snapshot.slot, vault: snapshot.vault.amountText, programs: programs.map((p) => [p.name, p.burned, p.hashMatches]), loader: programs.every((p) => p.owner === BPF_LOADER_UPGRADEABLE) }, null, 1));
