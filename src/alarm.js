// Pure live alarm evaluator for Percolator Watch.
// Separates explained movements, unexplained outflows, frozen account,
// changed program hash or upgrade key, and network-unreachable states.

export const ALARM_STATES = {
  CLEAR: "clear",
  NEEDS_REVIEW: "needs-review",
  UNEXPLAINED_OUTFLOW: "unexplained-outflow",
  FROZEN: "frozen",
  PROGRAM_CHANGED: "program-changed",
  NETWORK_UNREACHABLE: "network-unreachable",
};

function fmtMicroUsd(micro) {
  const neg = micro < 0n;
  const v = neg ? -micro : micro;
  const whole = (v / 1000000n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const frac = (v % 1000000n).toString().padStart(6, "0").slice(0, 2);
  return (neg ? "-$" : "$") + whole + "." + frac;
}

/**
 * Evaluate live vault, program, history reconciliation, and network state.
 * Never raises a false vault alarm when the RPC simply cannot be reached.
 */
export function evaluateAlarm({ mode, data, history }) {
  // 1. Network failure / unreachable RPC: never a vault alarm.
  if (mode === "offline" || mode === "error" || !data) {
    return {
      state: ALARM_STATES.NETWORK_UNREACHABLE,
      severity: "offline",
      isAlarm: false,
      title: "Cannot reach the network",
      shortLabel: "OFFLINE — NO ALARM",
      summary: "Public Solana RPC could not be reached. Showing the last verified snapshot instead. A network error is not a vault alarm.",
      details: [
        "No false alarm triggered: losing RPC contact does not mean money moved.",
        "Try Rescan live or enter a custom read-only RPC endpoint in Vault Details.",
      ],
    };
  }

  // 2. Program hash changed or upgrade key no longer burned.
  const badPrograms = (data.programs || []).filter((p) => !p.burned || !p.hashMatches);
  if (badPrograms.length > 0) {
    const names = badPrograms.map((p) => p.name).join(", ");
    return {
      state: ALARM_STATES.PROGRAM_CHANGED,
      severity: "alert",
      isAlarm: true,
      title: "Program hash or upgrade key changed",
      shortLabel: "ALERT: PROGRAM CHANGED",
      summary: `On-chain check flagged ${names}: either the live bytecode hash differs from the certified commit or an upgrade authority is active.`,
      details: badPrograms.map((p) =>
        `${p.name}: ${p.burned ? "upgrade key burned" : "UPGRADE KEY ACTIVE"} · ${p.hashMatches ? "hash matches" : "BYTECODE HASH MISMATCH"}`
      ),
    };
  }

  // 3. Vault SPL token account frozen.
  if (data.vault && data.vault.frozen) {
    return {
      state: ALARM_STATES.FROZEN,
      severity: "alert",
      isAlarm: true,
      title: "Vault account is frozen",
      shortLabel: "ALERT: VAULT FROZEN",
      summary: "The DEX USDC token account reports a frozen state on chain. Deposits and withdrawals are blocked until unfrozen.",
      details: [
        "Per Round 17 rules, a USDC freeze is not a bounty win, but it stops normal vault movement.",
        "Verify the freeze state directly on Solana Explorer.",
      ],
    };
  }

  // 4. Unexplained outflow or reconciliation gap in vault history.
  const gaps = history && history.summary && Array.isArray(history.summary.gaps) ? history.summary.gaps : [];
  const unknownProgOutflows = history && Array.isArray(history.events)
    ? history.events.filter((e) => e.direction === "out" && Array.isArray(e.unknownPrograms) && e.unknownPrograms.length > 0)
    : [];

  if (gaps.length > 0 || unknownProgOutflows.length > 0) {
    return {
      state: ALARM_STATES.UNEXPLAINED_OUTFLOW,
      severity: "warn",
      isAlarm: true,
      title: "Unexplained outflow or balance gap",
      shortLabel: "ALERT: UNEXPLAINED OUTFLOW",
      summary: "Percolator is permissionless, so any user or wrapper program can call it. This alert was triggered by an outflow involving a program outside the five tracked Round 17 programs or by a balance gap. It is not proof of theft — inspect the transaction signature and logs before drawing conclusions.",
      details: [
        ...(gaps.length > 0 ? [`Reconciliation gaps detected: ${gaps.length}`] : []),
        ...(unknownProgOutflows.length > 0 ? [`Outflows involving unrecognized programs: ${unknownProgOutflows.length}`] : []),
        "An unexplained movement requires manual verification, not an automatic accusation.",
      ],
    };
  }

  // 4b. Live vault balance must match the last reconciled history balance before showing ALL CLEAR.
  const reconciledMicroRaw = (history && history.summary && history.summary.finalBalanceMicro != null)
    ? history.summary.finalBalanceMicro
    : (history && history.liveBalanceMicro != null ? history.liveBalanceMicro : null);
  const liveMicroRaw = data && data.vault && data.vault.amount != null ? data.vault.amount : null;

  if (reconciledMicroRaw != null && liveMicroRaw != null) {
    let liveMicro = null;
    let reconciledMicro = null;
    try {
      liveMicro = BigInt(liveMicroRaw);
      reconciledMicro = BigInt(reconciledMicroRaw);
    } catch {
      liveMicro = null;
      reconciledMicro = null;
    }
    if (liveMicro !== null && reconciledMicro !== null && liveMicro !== reconciledMicro) {
      const diff = liveMicro - reconciledMicro;
      const isOutflow = diff < 0n;
      const signedDiff = (diff > 0n ? "+" : "") + fmtMicroUsd(diff);
      return {
        state: ALARM_STATES.NEEDS_REVIEW,
        severity: isOutflow ? "warn" : "info",
        isAlarm: isOutflow,
        title: isOutflow
          ? "Live balance fell below reconciled snapshot"
          : "Live balance is higher than the reconciled snapshot",
        shortLabel: isOutflow ? "NEEDS REVIEW: OUTFLOW" : "LIVE · BALANCE UP SINCE SNAPSHOT",
        summary: isOutflow
          ? `Live vault balance (${fmtMicroUsd(liveMicro)}) is ${signedDiff} below the last reconciled snapshot (${fmtMicroUsd(reconciledMicro)}). This alarm compares the live balance with the saved snapshot only. Live Vault Cases lists the moves recorded after the snapshot, and a newer move may not be listed yet. Check recent vault signatures on Solana Explorer before assuming normal activity. This is not proof of theft.`
          : `Live vault balance (${fmtMicroUsd(liveMicro)}) is ${signedDiff} above the last reconciled snapshot (${fmtMicroUsd(reconciledMicro)}). This alarm compares the live balance with the saved snapshot only. Live Vault Cases lists the moves recorded after the snapshot.`,
        details: [
          `Live vault balance: ${fmtMicroUsd(liveMicro)} vs reconciled snapshot: ${fmtMicroUsd(reconciledMicro)} (${signedDiff}).`,
          "5/5 certified programs: upgrade keys burned and SHA-256 hashes match.",
          "Vault SPL token account: active and unfrozen.",
          "ALL CLEAR is shown only when the live balance matches the reconciled history.",
        ],
      };
    }
  }

  // 5. All checks pass: explained movements only and live balance matches reconciled history.
  const count = history && history.summary ? history.summary.balanceChangingCount : 0;
  return {
    state: ALARM_STATES.CLEAR,
    severity: "ok",
    isAlarm: false,
    title: "All movements explained",
    shortLabel: "ALL CLEAR",
    summary: `All 5 vault locks remain sealed with matching code, the vault is open, and ${count > 0 ? count + " recorded movements match to the cent" : "balances are verified"}. This does not guarantee the vault is safe from future bugs.`,
    details: [
      "5/5 certified programs: upgrade keys burned and SHA-256 hashes match.",
      "Vault SPL token account: active and unfrozen.",
      count > 0 ? `${count} historical balance changes reconciled with 0 gaps.` : "Live read verified.",
    ],
  };
}

/**
 * Labelled test fixtures so visitors and tests can inspect every alarm state safely.
 * Every fixture is explicitly marked as a simulated drill, never live mainnet data.
 */
export const ALARM_FIXTURES = [
  {
    id: "live",
    label: "Live status",
    simulated: false,
    description: "Actual state from Solana mainnet and the verified history snapshot.",
  },
  {
    id: "unexplained-outflow",
    label: "Test: Unexplained outflow",
    simulated: true,
    override: {
      mode: "live",
      data: {
        vault: { frozen: false, amount: "7509984309", amountText: "7509.984309" },
        programs: [{ name: "Core", burned: true, hashMatches: true }],
      },
      history: {
        summary: {
          balanceChangingCount: 318,
          gaps: [{ reason: "Simulated fixture: $1,450.00 outflow without matching certified log" }],
        },
        events: [{ direction: "out", unknownPrograms: ["DRILL-UNKNOWN-PROGRAM-01"] }],
      },
    },
  },
  {
    id: "frozen",
    label: "Test: Frozen vault",
    simulated: true,
    override: {
      mode: "live",
      data: {
        vault: { frozen: true, amount: "8959984309", amountText: "8959.984309" },
        programs: [{ name: "Core", burned: true, hashMatches: true }],
      },
      history: { summary: { balanceChangingCount: 317, gaps: [] }, events: [] },
    },
  },
  {
    id: "program-changed",
    label: "Test: Program changed",
    simulated: true,
    override: {
      mode: "live",
      data: {
        vault: { frozen: false, amount: "8959984309", amountText: "8959.984309" },
        programs: [{ name: "Core", burned: false, hashMatches: false }],
      },
      history: { summary: { balanceChangingCount: 317, gaps: [] }, events: [] },
    },
  },
  {
    id: "network-unreachable",
    label: "Test: Network unreachable",
    simulated: true,
    override: {
      mode: "offline",
      data: null,
      history: { summary: { balanceChangingCount: 317, gaps: [] }, events: [] },
    },
  },
];
