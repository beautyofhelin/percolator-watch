// Read-only mainnet scan. Only get* JSON-RPC calls are used. No wallet, no signing, no transactions.
import {
  fromBase64, decodeProgramAccount, decodeProgramDataHeader, decodeTokenAccount, decodePortfolio,
  decodePool, decodeMarket, decodeDex, sha256Hex, formatUnits, BPF_LOADER_UPGRADEABLE, TOKEN_PROGRAM, USDC_MINT,
} from "./decode.js";

export const PUBLIC_RPCS = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"];

export class RpcError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** A public RPC that does not answer within this time counts as failed, so the page never waits forever. */
export const RPC_TIMEOUT_MS = 12000;

/** Low-level read-only JSON-RPC call with a timeout. Exported for the shared live-case scanner. */
export async function call(url, method, params, fetchFn, timeoutMs = RPC_TIMEOUT_MS) {
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  let timer = null;
  let timedOut = false;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      if (ctrl) ctrl.abort();
      reject(new RpcError("RPC timed out", "timeout"));
    }, timeoutMs);
  });
  // A rejection that arrives after the timeout must not become an unhandled rejection.
  timeout.catch(() => {});
  try {
    let res;
    try {
      res = await Promise.race([
        fetchFn(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          ...(ctrl ? { signal: ctrl.signal } : {}),
        }),
        timeout,
      ]);
    } catch (e) {
      if (timedOut) throw new RpcError("RPC timed out", "timeout");
      throw e;
    }
    if (!res.ok) throw new RpcError("RPC HTTP " + res.status, res.status);
    let j;
    try {
      j = await Promise.race([res.json(), timeout]);
    } catch (e) {
      if (timedOut) throw new RpcError("RPC timed out", "timeout");
      throw new RpcError("RPC sent an unreadable answer", res.status);
    }
    if (j.error) throw new RpcError("RPC error " + (j.error.message || j.error.code), 200);
    return j.result;
  } finally {
    clearTimeout(timer);
  }
}

/** Try each endpoint in order, with one short retry on transient 429/5xx/timeout when retries > 0. */
/** Try each endpoint in order. Exported for the shared live-case scanner. */
export async function withRpc(urls, fn, retries = 1) {
  let last;
  const failures = [];
  for (let pass = 0; pass <= retries; pass++) {
    for (const url of urls) {
      try {
        return { value: await fn(url), url };
      } catch (e) {
        last = e;
        failures.push(e);
      }
    }
    const transient = last && (last.status === 429 || last.status === "timeout" || (typeof last.status === "number" && last.status >= 500));
    if (pass < retries && transient) {
      await new Promise((r) => setTimeout(r, 450 * (pass + 1)));
    } else {
      break;
    }
  }
  const err = last || new RpcError("no RPC endpoint", 0);
  err.failures = failures;
  throw err;
}

async function many(urls, keys, fetchFn, extra = {}, retries = 1) {
  const accounts = [];
  let slot = 0;
  let used = null;
  for (let i = 0; i < keys.length; i += 10) {
    const chunk = keys.slice(i, i + 10);
    const { value, url } = await withRpc(urls, (u) => call(u, "getMultipleAccounts", [chunk, { encoding: "base64", commitment: "confirmed", ...extra }], fetchFn), retries);
    used = url;
    slot = Math.max(slot, value.context.slot);
    accounts.push(...value.value);
  }
  return { accounts, slot, url: used };
}

const bytesOf = (a) => (a && a.data && a.data[0] ? fromBase64(a.data[0]) : null);

export async function scanMainnet(round, options = {}) {
  const fetchFn = options.fetchFn || ((...a) => fetch(...a));
  const retries = typeof options.retries === "number" ? options.retries : (options.fetchFn ? 0 : 1);
  const urls = options.rpc ? [options.rpc] : PUBLIC_RPCS;

  const keys = [round.vault, round.dex, ...round.programs.map((p) => p.address), ...round.prizes.map((p) => p.address), round.keeper.address, ...round.markets.map((m) => m.market)];
  const first = await many(urls, keys, fetchFn, {}, retries);
  const byKey = new Map(keys.map((k, i) => [k, first.accounts[i]]));

  const vaultAcc = byKey.get(round.vault);
  if (!vaultAcc) throw new RpcError("vault account not found", 200);
  if (vaultAcc.owner !== TOKEN_PROGRAM) throw new RpcError("vault is not an SPL Token account", 200);
  const vaultTok = decodeTokenAccount(bytesOf(vaultAcc));
  if (vaultTok.mint !== USDC_MINT) throw new RpcError("vault mint is not USDC", 200);
  const dex = decodeDex(bytesOf(byKey.get(round.dex)));

  const programs = [];
  const pdKeys = [];
  for (const p of round.programs) {
    const a = byKey.get(p.address);
    if (!a) throw new RpcError("program " + p.name + " not found", 200);
    pdKeys.push(decodeProgramAccount(bytesOf(a)).programData);
  }
  // Header only: 45 bytes. Enough for slot, authority option and authority.
  const pdHead = await many(urls, pdKeys, fetchFn, { dataSlice: { offset: 0, length: 45 } }, retries);
  // Full ProgramData, to hash the deployed bytes.
  const pdFull = await many(urls, pdKeys, fetchFn, {}, retries);
  for (let i = 0; i < round.programs.length; i++) {
    const p = round.programs[i];
    const a = byKey.get(p.address);
    const headAcc = pdHead.accounts[i];
    const fullAcc = pdFull.accounts[i];
    if (!headAcc || !fullAcc) throw new RpcError("ProgramData for " + p.name + " not found", 200);
    const h = decodeProgramDataHeader(bytesOf(headAcc));
    const full = bytesOf(fullAcc);
    const live = await sha256Hex(full.subarray(45));
    programs.push({
      id: p.id, name: p.name, role: p.role, address: p.address, certifiedSha256: p.sha256,
      owner: a.owner, loaderOk: a.owner === BPF_LOADER_UPGRADEABLE,
      programData: pdKeys[i], programDataOwner: fullAcc.owner,
      deploySlot: h.deploySlot.toString(), authorityOption: h.authorityOption, burned: h.burned,
      upgradeAuthority: h.upgradeAuthority, liveSha256: live, hashMatches: live === p.sha256, programDataSize: full.length,
    });
  }

  function row(entry) {
    const a = byKey.get(entry.address);
    const r = { id: entry.id, address: entry.address, exists: !!a, owner: a ? a.owner : null, lamports: a ? a.lamports : 0, dataSize: a ? bytesOf(a).length : 0 };
    if (!a) return r;
    const bytes = bytesOf(a);
    if (entry.kind === "portfolio") {
      const p = decodePortfolio(bytes);
      r.record = "PFLO";
      r.capital = p.capital.toString();
      r.capitalText = formatUnits(p.capital, dex.decimals);
      r.legs = p.legs.map((l) => ({ side: l.side, marketId: l.marketId.toString(), market: l.market, rawBasis: l.rawBasis.toString(), posPnl: l.posPnl.toString() }));
    } else {
      const p = decodePool(bytes);
      const m = round.markets.find((x) => x.symbol === entry.market);
      const mk = decodeMarket(bytesOf(byKey.get(m.market)));
      const amount = entry.pool === "insurance" ? mk.insurance : mk.buffer;
      r.record = "INSP";
      r.poolKind = p.poolKind;
      r.totalShares = p.totalShares.toString();
      r.marketAccount = m.market;
      r.marketRecorded = amount.toString();
      r.marketRecordedText = formatUnits(amount, dex.decimals);
    }
    return r;
  }

  let signatures = [];
  let signaturesOk = true;
  try {
    const { value } = await withRpc(urls, (u) => call(u, "getSignaturesForAddress", [round.vault, { limit: 15 }], fetchFn));
    signatures = value.map((s) => ({ signature: s.signature, slot: s.slot, blockTime: s.blockTime, err: !!s.err, confirmationStatus: s.confirmationStatus }));
  } catch {
    signaturesOk = false;
  }

  const slot = Math.max(first.slot, pdHead.slot, pdFull.slot);
  let blockTime = null;
  try {
    const { value } = await withRpc(urls, (u) => call(u, "getBlockTime", [slot], fetchFn));
    blockTime = value;
  } catch {
    blockTime = Math.floor(Date.now() / 1000);
  }

  return {
    cluster: "mainnet-beta",
    slot,
    blockTime,
    capturedAtUtc: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    rpc: options.rpc ? "custom RPC" : "public Solana mainnet RPC",
    vault: {
      address: round.vault, owner: vaultAcc.owner, mint: vaultTok.mint, tokenOwner: vaultTok.owner,
      amount: vaultTok.amount.toString(), amountText: formatUnits(vaultTok.amount, dex.decimals), frozen: vaultTok.frozen,
    },
    dex: { address: round.dex, decimals: dex.decimals, allowFreeze: dex.allowFreeze, quoteMint: dex.quoteMint, vault: dex.vault },
    programs,
    accounts: [...round.prizes.map(row), row({ ...round.keeper, kind: "portfolio" })],
    markets: round.markets.map((m) => {
      const mk = decodeMarket(bytesOf(byKey.get(m.market)));
      return { symbol: m.symbol, address: m.market, status: mk.status, insurance: mk.insurance.toString(), buffer: mk.buffer.toString(), imBps: mk.imBps.toString(), mmBps: mk.mmBps.toString() };
    }),
    signatures,
    signaturesOk,
  };
}

/** Minimal shape check for a snapshot loaded from data/snapshot.json. */
export function validSnapshot(s) {
  return !!s && typeof s.slot === "number" && !!s.vault && typeof s.vault.amount === "string"
    && Array.isArray(s.programs) && s.programs.length === 5
    && Array.isArray(s.accounts) && s.accounts.length === 9
    && Array.isArray(s.signatures);
}
