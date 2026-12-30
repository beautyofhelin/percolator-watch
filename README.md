# Percolator Watch — Night Guard

Read-only live tracker, full 317-transaction balance replay, and interactive Vault Room Night Guard game for Anatoly Yakovenko's Percolator bug bounty Round 17 on Solana mainnet.

Live site: [beautyofhelin.github.io/percolator-watch](https://beautyofhelin.github.io/percolator-watch/)

## What this site does

- **Illuminated Vault Chamber:** Real-time vault view showing the live USDC balance, start-prize threshold ($6,504.00), security status beacon, and live reserve level — visible above the fold on desktop and phones.
- **Night Guard Vault Room Game:** Step inside the vault room for a 12-movement shift across three escalating hours (plus a short 1-case interactive guide and optional untimed mode). Money visibly arrives or leaves through the vault door while you inspect four physical stations — **Receipt**, **Badge Scanner**, **Vault Scale & Lock**, and **Ceiling Camera** — by mouse, touch, or keyboard (`Q`/`W`/`E`/`R` to inspect, `1`/`2`/`3` to decide, `P` to pause).
  - An always-visible notice reminds you during play: *"Training shift. Some records were changed on purpose. After each call you see which."*
  - Individual cases are never pre-labelled. After each call, you see **REAL, unchanged** (with a Solana Explorer link) or **CHANGED FOR TRAINING** (with exactly what was changed, and zero real addresses or signatures).
  - Real cases are drawn across all 308 Round 17 movements; changed cases are generated procedurally across 6 fair, solvable kinds (receipt math mismatch, tank scale mismatch, unlisted badge, broken vault seal, frozen vault lock, and missing camera evidence for `Unknown`).
  - Rising pressure: faster clock, overlapping knocks at the door, subtler clues, limited checks in Hour 3, a Trust meter with real win/loss states, and a shareable PNG result card (rank, streak, missed clue, live balance, site URL).
- **Full Round 17 Time Replay:** Scrub or play through all **317 real balance-changing mainnet transactions** on vault `5fiD8HZDYPCJAzj3uZ4Hqnt4GDV2fGYn4m52GQCj23zz` from `$0.00` through pre-round setup (`$6,944.002`) to `$8,959.984309`, reconciled to the exact micro-USDC with **0 gaps**. Includes on-chain verification of the two `2026-12-26 09:51 UTC` `+$1,000.00` deposits that moved the BTC and ETH insurance pools from `$647.40` to `$1,647.40`.
- **Live Alarm Status:** Separates explained movements, unexplained outflows (explicitly noting an unexplained outflow is not proof of theft), frozen token accounts, changed program hashes or active upgrade keys, and network-unreachable states (never firing a false alarm when public RPC fails). Includes labelled test fixtures.
- **Full Vault Details:** System map, five programs with on-chain upgrade-key and SHA-256 hash checks, prize accounts table, proved vs assumed audit boundaries, recent activity, perpetual market terms, optional sound (off by default), and custom read-only RPC support.

No wallet connection, no signing, no transactions, and no tracking. Seeing all movements explained does not guarantee the vault is safe from future bugs.

## Local commands

```bash
npm test            # Run all unit tests (including 10,000 simulated shifts)
npm run snapshot    # Refresh data/snapshot.json from public Solana mainnet RPC
npm run history     # Refresh data/history.json from public Solana mainnet RPC
npm run serve       # Serve locally at http://localhost:8000
```

## Honesty & Attribution

- All 317 real balance-changing mainnet transactions captured in `data/history.json` are explained protocol operations through the five certified immutable Percolator programs.
- Independent read-only community project. Not affiliated with Solana Labs or aeyakovenko.
