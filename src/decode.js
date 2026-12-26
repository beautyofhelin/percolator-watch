// Byte readers for the accounts Percolator Watch shows. Pure functions, no network.
// Layouts follow aeyakovenko/percolator-cli src/next/records.ts and the Solana loader / SPL Token formats.

export const BPF_LOADER_UPGRADEABLE = "BPFLoaderUpgradeab1e11111111111111111111111";
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  const digits = [0];
  for (const byte of b) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i] << 8;
      digits[i] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "";
  for (const byte of b) {
    if (byte === 0) out += "1";
    else break;
  }
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]];
  return out;
}

export function fromBase64(text) {
  if (typeof atob === "function") {
    const bin = atob(text);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return Uint8Array.from(Buffer.from(text, "base64"));
}

function view(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export function u32(bytes, at) {
  if (bytes.length < at + 4) throw new Error("account data is too short");
  return view(bytes).getUint32(at, true);
}

export function u64(bytes, at) {
  if (bytes.length < at + 8) throw new Error("account data is too short");
  return view(bytes).getBigUint64(at, true);
}

export function i64(bytes, at) {
  if (bytes.length < at + 8) throw new Error("account data is too short");
  return view(bytes).getBigInt64(at, true);
}

export function magic(bytes) {
  let s = "";
  for (let i = 0; i < Math.min(4, bytes.length); i++) s += String.fromCharCode(bytes[i]);
  return s;
}

export function hex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Upgradeable loader program account: u32 tag 2, then the ProgramData address. */
export function decodeProgramAccount(bytes) {
  if (bytes.length !== 36) throw new Error("not an upgradeable program account (expected 36 bytes)");
  const tag = u32(bytes, 0);
  if (tag !== 2) throw new Error("not an upgradeable program account (tag " + tag + ")");
  return { programData: base58(bytes.subarray(4, 36)) };
}

/**
 * ProgramData header: u32 tag 3, u64 deploy slot, u8 upgrade authority option, then 32 authority bytes.
 * Option 0 means no upgrade authority: the upgrade key is burned. The program bytes start at byte 45.
 */
export function decodeProgramDataHeader(bytes) {
  if (bytes.length < 45) throw new Error("ProgramData header is too short");
  const tag = u32(bytes, 0);
  if (tag !== 3) throw new Error("not a ProgramData account (tag " + tag + ")");
  const option = bytes[12];
  if (option !== 0 && option !== 1) throw new Error("unknown upgrade authority option " + option);
  return {
    deploySlot: u64(bytes, 4),
    authorityOption: option,
    burned: option === 0,
    upgradeAuthority: option === 1 ? base58(bytes.subarray(13, 45)) : null,
    programBytesOffset: 45,
  };
}

/** SPL Token account: mint @0, owner @32, amount u64 @64, state @108. */
export function decodeTokenAccount(bytes) {
  if (bytes.length < 165) throw new Error("not an SPL Token account (expected 165 bytes)");
  return {
    mint: base58(bytes.subarray(0, 32)),
    owner: base58(bytes.subarray(32, 64)),
    amount: u64(bytes, 64),
    state: bytes[108],
    frozen: bytes[108] === 2,
  };
}

export const PORTFOLIO_SIZE = 136 + 8 * 96;

/** Core portfolio (PFLO): capital u64 @104, then up to 8 legs of 96 bytes. */
export function decodePortfolio(bytes) {
  if (bytes.length !== PORTFOLIO_SIZE || magic(bytes) !== "PFLO") throw new Error("not a PFLO portfolio account");
  const legs = [];
  for (let place = 0; place < 8; place++) {
    const o = 136 + place * 96;
    if (bytes[o] === 0) continue;
    legs.push({
      place,
      side: bytes[o + 1],
      marketId: u64(bytes, o + 8),
      market: base58(bytes.subarray(o + 16, o + 48)),
      rawBasis: i64(bytes, o + 48),
      posPnl: i64(bytes, o + 64),
    });
  }
  return {
    dex: base58(bytes.subarray(8, 40)),
    owner: base58(bytes.subarray(40, 72)),
    matcher: base58(bytes.subarray(72, 104)),
    capital: u64(bytes, 104),
    totalLockedMm: u64(bytes, 112),
    totalMm: u64(bytes, 120),
    totalIm: u64(bytes, 128),
    legs,
  };
}

/** Insurance program pool (INSP): poolKind u8 @5 (0 insurance, 1 buffer), totalShares u64 @16. */
export function decodePool(bytes) {
  if (bytes.length !== 168 || magic(bytes) !== "INSP") throw new Error("not an INSP pool account");
  return {
    poolKind: bytes[5],
    cooldownSlots: u64(bytes, 8),
    totalShares: u64(bytes, 16),
    coreProgram: base58(bytes.subarray(24, 56)),
    market: base58(bytes.subarray(88, 120)),
    withdrawDelaySlots: u64(bytes, 152),
    marketId: u64(bytes, 160),
  };
}

/** Core market (MKTP): the pool amounts the market records. */
export function decodeMarket(bytes) {
  if (bytes.length !== 456 || magic(bytes) !== "MKTP") throw new Error("not an MKTP market account");
  return {
    status: bytes[4],
    marketId: u64(bytes, 8),
    imBps: u64(bytes, 208),
    mmBps: u64(bytes, 216),
    liqFeeBps: u64(bytes, 224),
    tradeFeeBps: u64(bytes, 232),
    markPrice: u64(bytes, 280),
    lastOracleSlot: u64(bytes, 288),
    insurance: u64(bytes, 368),
    insFronted: u64(bytes, 384),
    buffer: u64(bytes, 392),
    rewardAccrued: u64(bytes, 400),
  };
}

/** Core DEX record (PDEX). */
export function decodeDex(bytes) {
  if (bytes.length !== 80 || magic(bytes) !== "PDEX") throw new Error("not a PDEX account");
  return {
    decimals: bytes[5],
    allowFreeze: bytes[6],
    quoteMint: base58(bytes.subarray(8, 40)),
    vault: base58(bytes.subarray(40, 72)),
  };
}

/** Format a 6-decimal token amount as a plain decimal string, keeping every digit. */
export function formatUnits(amount, decimals = 6) {
  const neg = amount < 0n;
  const v = neg ? -amount : amount;
  const base = 10n ** BigInt(decimals);
  const whole = (v / base).toString();
  const frac = (v % base).toString().padStart(decimals, "0");
  return (neg ? "-" : "") + whole + "." + frac;
}

/** Same, with thousands separators and two decimals for display, plus the full value. */
export function formatUsd(amount, decimals = 6) {
  const full = formatUnits(amount, decimals);
  const [whole, frac] = full.replace("-", "").split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (full.startsWith("-") ? "-" : "") + grouped + "." + frac.slice(0, 2);
}

export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return hex(new Uint8Array(digest));
}
