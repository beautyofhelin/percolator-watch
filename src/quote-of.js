// Port of the price checks in percolator-lean EwmaOracle.quoteOf and the Pyth reader seePyth.
// Source: aeyakovenko/percolator-lean at dcb141e0.
//   Percolator/Oracle/Impl/Ewma.lean lines 240-246 (quoteOf)
//   Percolator/Oracle/Impl/Feed.lean lines 54-79 (seePyth)
//   Percolator/Layout.lean line 19 (MAX_PRICE)
//   lean-svm LeanSVM/Verify/DslArithU128.lean (scaleE6SpecNat: floor(n * 10^(expo + 6)))

export const LEAN_COMMIT = "dcb141e039f59856d5ee39aa7a12546f18e4e0a9";
// Fix for #519 (PR #527): Ewma.lean lines 243-250 and Feed.lean lines 55-80 at 2305864f.
export const FIXED_LEAN_COMMIT = "2305864f4b006f2e0dd9ae018d363dc49bcdc5ed";
export const FIX_PR_URL = "https://github.com/aeyakovenko/percolator-lean/pull/527";
export const MAX_PRICE = 1_000_000_000_000n; // $1,000,000 at E6
export const U64_MAX = (1n << 64n) - 1n;
export const FLOOR_E6 = 1n; // 1 unit of E6 = $0.000001

const pow10 = (k) => 10n ** BigInt(k);

/** scaleE6SpecNat for the price (ceil = false): floor(n * 10^(expo + 6)). */
export function scaleE6Floor(n, expo) {
  const e = expo + 6;
  if (e >= 0) return n * pow10(e);
  return n / pow10(-e);
}

/**
 * Port of seePyth for a Pyth price given as integer `price` and signed `expo`.
 * Account checks (size, discriminator, level, feed id, dating) are assumed to pass.
 * Returns { formed, fits, scaled } where scaled is the E6 price seePyth reports.
 */
export function seePythPrice(price, expo) {
  price = BigInt(price);
  const neg = expo < 0;
  const size = Math.abs(expo);
  const formed =
    price !== 0n &&
    price >> 63n === 0n &&
    size <= (neg ? 18 : 6);
  const shift = neg ? (size > 6 ? 0 : 6 - size) : 6 + size;
  const bound = (neg ? size : 0) > 6 ? U64_MAX : shift > 12 ? 1n : pow10(12 - shift);
  const fits = formed && price - 1n < bound;
  const scaled = scaleE6Floor(fits ? price : 0n, expo);
  return { formed, fits, scaled };
}

/**
 * Port of quoteOf for a Pyth feed. `fresh` stands for s.dated && freshAt ...
 * Returns { status, error, scaled }.
 *   status: "refused" | "accepted"
 */
export function quoteOfPyth(price, expo, fresh = true, version = "before") {
  const base = seePythPrice(price, expo);
  const after = version === "after";
  const tiny = Boolean(after && base.fits && base.scaled === 0n);
  const seen = after ? { ...base, tiny } : base;
  if (!seen.formed) {
    return { status: "refused", error: "OErr.badFeedFormat", scaled: seen.scaled, seen };
  }
  const p = tiny ? 1n : seen.scaled;
  if (!(!fresh || (p > 0n && p <= MAX_PRICE))) {
    return { status: "refused", error: "PErr.invalidParams", scaled: p, seen };
  }
  return { status: "accepted", error: null, scaled: p, seen };
}

/**
 * Parse a decimal price string ("0.0000005", "5e-7", "1.2E+3", "$0.5") into an
 * exact Pyth-style pair price * 10^expo, keeping every digit the user typed.
 * Returns { ok, price, expo, negative, zero, text } or { ok: false, reason }.
 */
export function parseDecimalPrice(input) {
  let s = String(input ?? "").trim().replace(/^\$/, "").trim();
  if (!s) return { ok: false, reason: "empty" };
  if (/^\d{1,3}(,\d{3})+(\.\d*)?([eE][+-]?\d+)?$/.test(s)) s = s.replace(/,/g, "");
  const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(s);
  if (!m || (m[2] === "" && (m[3] ?? "") === "")) return { ok: false, reason: "format" };
  const negative = m[1] === "-";
  const intPart = m[2] || "";
  const fracPart = m[3] || "";
  const expPart = m[4] ? parseInt(m[4], 10) : 0;
  if (Math.abs(expPart) > 1000) return { ok: false, reason: "range" };
  let digits = (intPart + fracPart).replace(/^0+/, "");
  if (digits === "") return { ok: true, price: 0n, expo: 0, negative: false, zero: true, text: s };
  let expo = expPart - fracPart.length;
  // Drop trailing zeros so the exponent is as large as possible.
  while (digits.length > 1 && digits.endsWith("0")) {
    digits = digits.slice(0, -1);
    expo += 1;
  }
  if (digits.length > 400) return { ok: false, reason: "range" };
  return { ok: true, price: BigInt(digits), expo, negative, zero: false, text: s };
}

/**
 * What the oracle would see for a USD price typed as text.
 * Normalizes the exponent into the range Pyth allows when that is possible without
 * changing the value (trailing zeros are already removed).
 */
export function oracleViewOfText(input, fresh = true, version = "before") {
  const parsed = parseDecimalPrice(input);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };
  if (parsed.negative) return { ok: false, reason: "negative" };
  let { price, expo } = parsed;
  // Pyth exponents go down to -18. A longer decimal is rounded down to 18 decimals,
  // which is below one unit of E6 anyway and cannot change the floor result.
  if (expo < -18 && price !== 0n) {
    price = price / pow10(-18 - expo);
    expo = -18;
  }
  // Pyth stores the integer price in a signed 64-bit word, so it must be below 2^63.
  // Extra low digits are dropped (rounded down) until it fits.
  while (price >= (1n << 63n) && expo < 6) {
    price /= 10n;
    expo += 1;
  }
  // If the exponent is above 6 but the value can be written with expo <= 6 by adding zeros, do it.
  while (expo > 6 && price * 10n < (1n << 63n)) {
    price *= 10n;
    expo -= 1;
  }
  const result = quoteOfPyth(price, expo, fresh, version);
  return { ok: true, price, expo, fresh, ...result, belowFloor: !parsed.zero && compareTextToFloor(parsed) < 0 };
}

/** Compare a parsed positive decimal with $0.000001 exactly. */
function compareTextToFloor(parsed) {
  // value = price * 10^expo; floor = 10^-6
  const { price, expo } = parsed;
  const target = -6;
  if (expo >= target) {
    const v = price * pow10(expo - target);
    return v < 1n ? -1 : v > 1n ? 1 : 0;
  }
  // price * 10^expo vs 10^-6  <=>  price vs 10^(-6 - expo)
  const d = pow10(target - expo);
  return price < d ? -1 : price > d ? 1 : 0;
}

/** Format an E6 integer as a dollar string. */
export function formatE6(v) {
  v = BigInt(v);
  const whole = v / 1_000_000n;
  const frac = (v % 1_000_000n).toString().padStart(6, "0");
  return `$${whole.toLocaleString("en-US")}.${frac}`;
}

/** Plain decimal text for price * 10^expo, without exponent notation. */
export function toPlainDecimal(price, expo) {
  price = BigInt(price);
  let digits = price.toString();
  if (expo >= 0) return digits + "0".repeat(expo);
  const k = -expo;
  if (digits.length <= k) digits = "0".repeat(k - digits.length + 1) + digits;
  const intPart = digits.slice(0, digits.length - k);
  const frac = digits.slice(digits.length - k).replace(/0+$/, "");
  return frac ? `${intPart}.${frac}` : intPart;
}
