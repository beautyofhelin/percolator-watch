import test from "node:test";
import assert from "node:assert/strict";
import {
  base58, decodeProgramAccount, decodeProgramDataHeader, decodeTokenAccount, decodePortfolio,
  decodePool, decodeMarket, decodeDex, formatUnits, sha256Hex,
} from "../src/decode.js";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function unbase58(s) {
  let bytes = [0];
  for (const ch of s) {
    let carry = B58.indexOf(ch);
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry) { bytes.push(carry & 0xff); carry >>= 8; }
  }
  for (const ch of s) { if (ch === "1") bytes.push(0); else break; }
  return Uint8Array.from(bytes.reverse());
}

test("base58 round trip keeps known addresses", () => {
  for (const a of ["5wKJyhyfQg7gWXkk6s8pMCCLBAFwzXJgsDNozaDDsGcp", "5fiD8HZDYPCJAzj3uZ4Hqnt4GDV2fGYn4m52GQCj23zz", "11111111111111111111111111111112"]) {
    assert.equal(base58(unbase58(a)), a);
  }
});

test("program account points at its ProgramData address", () => {
  const pd = unbase58("2HxFy4RE1iN14AeKQg4EcHKM9xBsCc9ApeNRpNdwoWyk");
  const bytes = new Uint8Array(36);
  bytes[0] = 2;
  bytes.set(pd, 4);
  assert.equal(decodeProgramAccount(bytes).programData, "2HxFy4RE1iN14AeKQg4EcHKM9xBsCc9ApeNRpNdwoWyk");
  bytes[0] = 3;
  assert.throws(() => decodeProgramAccount(bytes));
});

function programDataHeader(option, slot = 485668031n) {
  const b = new Uint8Array(45);
  const v = new DataView(b.buffer);
  v.setUint32(0, 3, true);
  v.setBigUint64(4, slot, true);
  b[12] = option;
  b.set(unbase58("A3Mu2nQdjJXhJkuUDBbF2BdvgDs5KodNE9XsetXNMrCK"), 13);
  return b;
}

test("ProgramData header with option byte 0 means the upgrade authority is burned", () => {
  const h = decodeProgramDataHeader(programDataHeader(0));
  assert.equal(h.burned, true);
  assert.equal(h.authorityOption, 0);
  assert.equal(h.upgradeAuthority, null);
  assert.equal(h.deploySlot, 485668031n);
  assert.equal(h.programBytesOffset, 45);
});

test("ProgramData header with option byte 1 reports the authority", () => {
  const h = decodeProgramDataHeader(programDataHeader(1));
  assert.equal(h.burned, false);
  assert.equal(h.upgradeAuthority, "A3Mu2nQdjJXhJkuUDBbF2BdvgDs5KodNE9XsetXNMrCK");
});

test("ProgramData header rejects a wrong tag, a short buffer and an unknown option", () => {
  const wrong = programDataHeader(0);
  wrong[0] = 2;
  assert.throws(() => decodeProgramDataHeader(wrong));
  assert.throws(() => decodeProgramDataHeader(new Uint8Array(20)));
  assert.throws(() => decodeProgramDataHeader(programDataHeader(7)));
});

test("SPL Token account decode reads mint, owner, amount and freeze state", () => {
  const b = new Uint8Array(165);
  b.set(unbase58("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"), 0);
  b.set(unbase58("5fiD8HZDYPCJAzj3uZ4Hqnt4GDV2fGYn4m52GQCj23zz"), 32);
  new DataView(b.buffer).setBigUint64(64, 8944543348n, true);
  b[108] = 1;
  const t = decodeTokenAccount(b);
  assert.equal(t.mint, "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
  assert.equal(t.owner, "5fiD8HZDYPCJAzj3uZ4Hqnt4GDV2fGYn4m52GQCj23zz");
  assert.equal(t.amount, 8944543348n);
  assert.equal(t.frozen, false);
  b[108] = 2;
  assert.equal(decodeTokenAccount(b).frozen, true);
});

test("portfolio decode reads capital and active legs only", () => {
  const b = new Uint8Array(904);
  b.set([0x50, 0x46, 0x4c, 0x4f]);
  const v = new DataView(b.buffer);
  v.setBigUint64(104, 150383141n, true);
  b[136] = 1;
  b[136 + 1] = 1;
  v.setBigUint64(136 + 8, 1n, true);
  v.setBigInt64(136 + 48, 59098n, true);
  b[136 + 96] = 1;
  b[136 + 97] = 2;
  const p = decodePortfolio(b);
  assert.equal(p.capital, 150383141n);
  assert.equal(p.legs.length, 2);
  assert.equal(p.legs[1].side, 2);
  b[0] = 0;
  assert.throws(() => decodePortfolio(b));
});

test("pool, market and DEX decoders check their markers", () => {
  const pool = new Uint8Array(168);
  pool.set([0x49, 0x4e, 0x53, 0x50]);
  pool[5] = 1;
  new DataView(pool.buffer).setBigUint64(16, 647401000n, true);
  assert.equal(decodePool(pool).poolKind, 1);
  assert.equal(decodePool(pool).totalShares, 647401000n);

  const m = new Uint8Array(456);
  m.set([0x4d, 0x4b, 0x54, 0x50]);
  new DataView(m.buffer).setBigUint64(368, 1647400000n, true);
  new DataView(m.buffer).setBigUint64(392, 647401000n, true);
  assert.equal(decodeMarket(m).insurance, 1647400000n);
  assert.equal(decodeMarket(m).buffer, 647401000n);

  const d = new Uint8Array(80);
  d.set([0x50, 0x44, 0x45, 0x58]);
  d[5] = 6;
  d[6] = 1;
  assert.equal(decodeDex(d).decimals, 6);
  assert.equal(decodeDex(d).allowFreeze, 1);
  d[0] = 0;
  assert.throws(() => decodeDex(d));
});

test("amount formatting keeps six decimals", () => {
  assert.equal(formatUnits(8944543348n), "8944.543348");
  assert.equal(formatUnits(5n), "0.000005");
  assert.equal(formatUnits(0n), "0.000000");
});

test("sha256 matches a known digest", async () => {
  assert.equal(await sha256Hex(new TextEncoder().encode("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});
