# Percolator Watch — Night Guard

Read-only live tracker, full balance replay, and night-guard watch experience for Anatoly Yakovenko's Percolator bug bounty Round 17 on Solana mainnet.

Live site: [beautyofhelin.github.io/percolator-watch](https://beautyofhelin.github.io/percolator-watch/)

## What this site does

- **Night Vault Chamber:** Illuminated real-time vault view showing the live USDC balance, start-prize threshold ($6,504.00), security status beacon, and live reserve level.
- **Night Guard Shift:** Six movements per shift mixing real reconciled mainnet transactions (with Solana Explorer links) and unmistakably labelled **Drill, not real** training scenarios (using synthetic placeholder IDs). Players inspect amount, direction, UTC time, calling program, freeze state, and balance math to decide **Normal**, **Suspicious**, or **Unknown**, with rising difficulty, streaks, keyboard shortcuts (`1`/`2`/`3`/`Enter`), and a downloadable PNG shift report card.
- **Full Round 17 Time Replay:** Scrub or play through all **317 real balance-changing mainnet transactions** on vault `5fiD8HZDYPCJAzj3uZ4Hqnt4GDV2fGYn4m52GQCj23zz` from `$0.00` through pre-round setup (`$6,944.002`) to `$8,959.984309`, reconciled to the exact micro-USDC with **0 gaps**. Includes on-chain verification of the two `2026-12-26 09:51 UTC` `+$1,000.00` deposits that moved the BTC and ETH insurance pools from `$647.40` to `$1,647.40`.
- **Live Alarm Status:** Separates explained movements, unexplained outflows (explicitly noting that an unexplained outflow is not proof of theft), frozen token accounts, changed program hashes or active upgrade keys, and network-unreachable states (never firing a false alarm when public RPC fails). Includes labelled test fixtures.
- **Full Vault Details:** System map, five programs with on-chain upgrade-key and SHA-256 hash checks, prize accounts table, proved vs assumed audit boundaries, recent activity, perpetual market terms, optional sound (off by default), and custom read-only RPC support.

No wallet connection, no signing, no transactions, and no tracking. Seeing all movements explained does not guarantee the vault is safe from future bugs.

## Local commands

```bash
npm test            # Run all unit tests (decode, status, snapshot, alarm, guard, history)
npm run snapshot    # Refresh data/snapshot.json from public Solana mainnet RPC
npm run history     # Refresh data/history.json from public Solana mainnet RPC
npm run serve       # Serve locally at http://localhost:8000
```

## Data & Honesty Notes

- All 317 real balance-changing mainnet transactions captured in `data/history.json` are explained protocol operations through the certified immutable Percolator programs. Because there have been zero real exploits on Round 17 so far, anomaly cases in the Night Guard Shift are clearly marked **Drill, not real** before and after every decision, and never show any real address or person as guilty.
- Independent read-only community project. Not affiliated with Solana Labs or aeyakovenko.
