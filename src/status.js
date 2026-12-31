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
  if (amount > startMicro) return { kind: "above", label: "ABOVE $6,504 START" };
  if (amount === startMicro) return { kind: "equal", label: "AT $6,504 START" };
  return { kind: "below", label: "BELOW $6,504 START" };
}

/** Countdown label for auto-refresh. */
export function countdownLabel(secondsLeft) {
  const s = Math.max(0, Math.ceil(secondsLeft));
  return "Next scan in " + s + "s";
}

/**
 * Partial live backing check: compares the USDC vault balance against the recorded
 * obligations of the tracked Round 17 accounts (PFLO portfolios + MKTP insurance/buffer pools,
 * without double-counting INSP pool pointers). Returns null if data is incomplete.
 */
export function computeVaultBacking(data) {
  if (!data || !data.vault || data.vault.amount == null || !Array.isArray(data.accounts) || !Array.isArray(data.markets)) {
    return null;
  }
  try {
    const vaultMicro = BigInt(data.vault.amount);
    let portfoliosMicro = 0n;
    let portfolioCount = 0;
    for (const a of data.accounts) {
      if (a && a.exists !== false && a.record === "PFLO" && a.capital != null) {
        portfoliosMicro += BigInt(a.capital);
        portfolioCount += 1;
      }
    }
    let poolsMicro = 0n;
    let marketCount = 0;
    for (const m of data.markets) {
      if (m && (m.insurance != null || m.buffer != null)) {
        poolsMicro += BigInt(m.insurance || "0") + BigInt(m.buffer || "0");
        marketCount += 1;
      }
    }
    if (portfolioCount === 0 && marketCount === 0) return null;
    const trackedMicro = portfoliosMicro + poolsMicro;
    const headroomMicro = vaultMicro - trackedMicro;
    return {
      vaultMicro,
      portfoliosMicro,
      poolsMicro,
      trackedMicro,
      headroomMicro,
      covered: vaultMicro >= trackedMicro,
      portfolioCount,
      marketCount,
    };
  } catch {
    return null;
  }
}

/**
 * Daily streak to display today. A streak stays alive only if the last daily win was today or yesterday (UTC).
 * If the last win was before yesterday, the streak has expired and shows 0.
 */
export function activeDailyStreak(streak, lastDailyWinDate, todayUtc) {
  const n = Math.max(0, Number(streak) || 0);
  if (!n || !lastDailyWinDate || !todayUtc) return 0;
  const last = Date.parse(String(lastDailyWinDate) + "T00:00:00Z");
  const today = Date.parse(String(todayUtc) + "T00:00:00Z");
  if (!Number.isFinite(last) || !Number.isFinite(today)) return 0;
  const diffDays = Math.round((today - last) / 86400000);
  return diffDays <= 1 ? n : 0;
}
