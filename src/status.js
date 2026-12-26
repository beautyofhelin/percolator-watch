// Small pure helpers for the hero scoreboard: elapsed time since the round started, and the vault status pill.

export const ROUND_START_UTC = "2026-12-25T04:59:00Z";
export const ROUND_START_MS = Date.parse(ROUND_START_UTC);

/** Start prize of round 17 in USDC micro-units (6 decimals): $6,504.00. */
export const START_PRIZE_MICRO = 6504000000n;

const pad = (n) => String(n).padStart(2, "0");

/**
 * Elapsed time between the round start and now, as "1d 20h 24m 05s".
 * Days are not padded; hours, minutes and seconds always have two digits, so the width only changes when a new day starts.
 * Before the start it reads "0d 00h 00m 00s".
 */
export function formatElapsed(nowMs, startMs = ROUND_START_MS) {
  let s = Math.floor((nowMs - startMs) / 1000);
  if (!Number.isFinite(s) || s < 0) s = 0;
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return days + "d " + pad(hours) + "h " + pad(mins) + "m " + pad(secs) + "s";
}

/**
 * Status pill text from the vault balance only. The vault holds all USDC of the DEX, including the keeper's working money,
 * so this compares the vault with the start prize and does not claim whether the prize was taken.
 * amountMicro may be a bigint, a number or a decimal string of micro-units.
 */
export function vaultStatus(amountMicro, startMicro = START_PRIZE_MICRO) {
  const amount = BigInt(amountMicro);
  if (amount > startMicro) return { kind: "above", label: "VAULT ABOVE $6,504 START PRIZE" };
  if (amount === startMicro) return { kind: "equal", label: "VAULT EQUALS $6,504 START PRIZE" };
  return { kind: "below", label: "VAULT BELOW $6,504 START PRIZE" };
}

/** Countdown label for auto-refresh. */
export function countdownLabel(secondsLeft) {
  const s = Math.max(0, Math.ceil(secondsLeft));
  return "Next scan in " + s + "s";
}
