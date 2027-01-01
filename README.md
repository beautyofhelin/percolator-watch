# Percolator Watch

Read-only live tracker and interactive 3D **Night Guard** vault room for Percolator bug bounty Round 17 on Solana mainnet.

- **No wallet connection, no signing, no tracking.**
- **Live vault watch & alarm states:** checks all five burned upgrade authorities, program hashes, live USDC balance, and freeze state straight from Solana mainnet (with honest snapshot fallback when RPC requests fail — network failures never raise a false alarm).
- **Live Vault Cases:** when you open the page, your browser checks the Round 17 vault on Solana mainnet itself (read-only, public RPCs) for balance-changing transactions newer than the published feed in `data/live-cases.json`. It repeats this check every 2 minutes while the tab is open and whenever you press **Refresh feed**. Moves it finds are verified with the same code as the backup job and marked **LIVE CHECK**, and the desk says "Checked live from Solana" with the time of that check. If the public RPCs cannot be reached, the desk shows the published feed with the time it was last updated. A GitHub Action also refreshes `data/live-cases.json` as a backup; it is scheduled every 15 minutes, but GitHub often runs scheduled jobs much later, so it is not a guarantee. Each post-snapshot move becomes a playable case where you inspect the micro-USDC receipt math, decoded BPF program logs, chain continuity, and pinned Lean 4 spec (commit `54c7ebe`), make your call, and verify the transaction on Solana Explorer or Solscan.
- **Full Round 17 Time Replay:** scrub 317 verified balance-changing vault movements from $0.00 to the captured snapshot, reconciled to the exact micro-USDC.
- **3D Night Guard Shift:** step inside a Three.js architectural vault room (with automatic 2D Canvas fallback if WebGL is unavailable or context is lost). Inspect four stations — **Receipt**, **Badge Scanner**, **Tank Scale & Lock**, and **Solana Chain Log** — across three escalating hours:
  - Every station costs a check (3 checks in Hour 1, 2 checks in Hours 2–3), so choosing which clues to inspect and cross-check is a real decision.
  - Real unchanged movements contain **only real Solana mainnet facts** (slot, time, balances, program, lock state, and Solana Explorer link).
  - Changed training drills are clearly marked after each call and never attach real signatures, real addresses, or real company/protocol names.
  - After a shift, **Mistake review** explains each wrong call and shows which stations you opened. **Retrain** deals four to eight new cases based on those mistakes, mixed with unchanged real movements. Practice drills do not change saved records.
  - Smart decimal precision ensures every one of the 308 Round 17 movements (and all 317 total movements) adds up visually without rounding confusion.

- **Below the Floor and EWMA Oracle Lab:** the oracle rule changed when the maintainer fixed issue [#519](https://github.com/aeyakovenko/percolator-lean/issues/519) (reported by beautyofhelin) in [#527](https://github.com/aeyakovenko/percolator-lean/pull/527), commit [`2305864f`](https://github.com/aeyakovenko/percolator-lean/commit/2305864f4b006f2e0dd9ae018d363dc49bcdc5ed). Before the fix, at `dcb141e0`, `EwmaOracle.quoteOf` refused a fresh price above 0 and under $0.000001. After it, a good feed under $0.01 counts as $0.01, however small its price is, including when price plus confidence is at most $0.01. A fresh price of 0, a broken account and a fresh price above $1,000,000 are still refused. Both sections compare the two versions.
- **Last Pot Desk:** eight training slips per round built from the Lean rule for reward auctions (`StartEpoch`, including #499: a pot is sold without a reserve price only if nothing more can come in). You call whether the next epoch opens with a reserve price, opens with none, is refused so the pot waits, or is Unknown because a reading is missing. The slips use example amounts, not vault transactions, and link to the Lean source at commit `be20f92b59`.

## Live Vault Cases

The page does the live check itself. On load, every 2 minutes while the tab is open, and when **Refresh feed** is pressed, the browser reads the Round 17 vault (`5fiD8HZDYPCJAzj3uZ4Hqnt4GDV2fGYn4m52GQCj23zz`) through public Solana mainnet RPCs (`solana-rpc.publicnode.com`, falling back to `api.mainnet-beta.solana.com`). It looks for transactions newer than the published feed, verifies vault continuity and BPF program logs, pins each move to its exact Lean 4 theorem line at commit `54c7ebe`, and merges any new moves into the list. This uses the same scanner as the backup job (`src/live-scan.js`).

One public RPC keeps only a short recent signature history and rejects lookups that start from an older signature. The scanner handles this by listing recent signatures and accepting them only when the oldest new move starts from the last recorded vault balance, so no move in between is skipped.

The GitHub Action (`.github/workflows/live-cases.yml`) is a backup. It runs `scripts/live-cases.mjs`, which uses the same scanner, and updates `data/live-cases.json` (bounded to the latest 100 cases, committing only when the feed changes). It is scheduled every 15 minutes, but GitHub often runs scheduled jobs late or skips them, so the published file can be several hours old. It also runs when `main` changes, except for commits that only update the data files. The page does not depend on it for freshness.

To refresh the feed locally:

```bash
npm run live-cases
```

## Third-Party Libraries

- `vendor/three.module.min.js` — Three.js (MIT License, see `vendor/THREE-LICENSE.txt`), vendored locally with zero CDN requests.

## Running Locally & Tests

```bash
npm test
npm run serve
```

Open `http://localhost:8000/` in a modern browser.

## Contact

- Email: `beautyofhelin@gmail.com`
- GitHub: `https://github.com/beautyofhelin`
