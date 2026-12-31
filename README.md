# Percolator Watch

Read-only live tracker and interactive 3D **Night Guard** vault room for Percolator bug bounty Round 17 on Solana mainnet.

- **No wallet connection, no signing, no tracking.**
- **Live vault watch & alarm states:** checks all five burned upgrade authorities, program hashes, live USDC balance, and freeze state straight from Solana mainnet (with honest snapshot fallback when RPC requests fail — network failures never raise a false alarm).
- **Full Round 17 Time Replay:** scrub 317 verified balance-changing vault movements from $0.00 to the captured snapshot, reconciled to the exact micro-USDC.
- **3D Night Guard Shift:** step inside a Three.js architectural vault room (with automatic 2D Canvas fallback if WebGL is unavailable or context is lost). Inspect four stations — **Receipt**, **Badge Scanner**, **Tank Scale & Lock**, and **Solana Chain Log** — across three escalating hours:
  - Every station costs a check (3 checks in Hour 1, 2 checks in Hours 2–3), so choosing which clues to inspect and cross-check is a real decision.
  - Real unchanged movements contain **only real Solana mainnet facts** (slot, time, balances, program, lock state, and Solana Explorer link).
  - Changed training drills are clearly marked after each call and never attach real signatures, real addresses, or real company/protocol names.
  - Smart decimal precision ensures every one of the 308 Round 17 movements (and all 317 total movements) adds up visually without rounding confusion.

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
