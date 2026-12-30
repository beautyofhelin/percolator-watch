# Percolator Watch

A read-only live tracker for [Percolator](https://github.com/aeyakovenko/percolator-lean) bug bounty **round 17** on Solana mainnet.

Percolator is a perpetual futures exchange written and proved in Lean 4 by Anatoly Yakovenko. Round 17 has been live since 2026-12-25 04:59 UTC, with a start prize of $6,504.00 across 8 accounts. This page reads mainnet itself and puts the live state next to what the Lean proofs cover and what they assume.

![Percolator Watch](social.png)

## What it shows

- **DEX USDC vault, live.** The USDC balance of [`5fiD8H…23zz`](https://explorer.solana.com/address/5fiD8HZDYPCJAzj3uZ4Hqnt4GDV2fGYn4m52GQCj23zz), decoded from the token account bytes, and whether the account is frozen. The vault holds all USDC of the DEX, so it is not the same number as the start prize.
- **Five programs, upgrade keys checked on chain.** For Core, Insurance pools, Reward auctions, Oracle adapter and PropAMM, the page reads the program account, follows it to its ProgramData account and decodes the upgrade authority option byte. `0` means `Authority: none`: the upgrade key is burned. It also hashes the deployed program bytes with SHA-256 and compares them with the certified build of percolator-lean `54c7ebe`.
- **Prize accounts.** The 8 prize accounts plus the keeper portfolio, which is working money and not a prize. Each row shows the start amount from the round README and the live state: account exists, owner program, size, and values decoded with the layouts in [`records.ts`](https://github.com/aeyakovenko/percolator-cli/blob/master/src/next/records.ts).
  - Portfolios (`PFLO`): the stored `capital` field. Capital is collateral, not the full worth of the portfolio, because open positions and their gains or losses are not counted in it.
  - Pools (`INSP`): pool accounts store shares. The live pool amount shown is the insurance or buffer amount recorded on that market's own account (`MKTP`).
- **Proved vs assumed.** A filterable map of Lean 4 proof pages (`Headline.lean`, `Never.lean`, `Exit.lean`, `PropAmmWithCore.lean`, `InsuranceAll.lean`, `EveryBidderPaid.lean`, `ChecksInside.lean`) and of what [`AUDIT.md`](https://github.com/aeyakovenko/percolator-lean/blob/main/AUDIT.md) lists as assumed or not covered: the compiler-to-bytes gap (lean-svm#173), compiled bounds (lean-svm#136), the limit order book trade (proved only for a top-level call, LimitBookTrade.lean), compute units, Pyth feed selection, the USDC freeze authority and honest outsiders.
- **Recent vault activity.** The latest mainnet transactions that mention the vault.
- **Round scoreboard.** A counter that ticks every second shows how long round 17 has been live since 2026-12-25 04:59 UTC. Next to it, a status pill compares the vault balance with the $6,504.00 start prize (`ABOVE $6,504 START`, `AT $6,504 START` or `BELOW $6,504 START`). The vault holds all USDC of the DEX, including the keeper's working money, so the pill does not say whether the prize was taken.
- **System map.** An inline SVG map of the five programs, the DEX USDC vault, the Pyth oracle and the Lean 4 to BPF compiler. Solid green lines are boundaries covered by a Lean proof page; dashed amber lines are boundaries AUDIT.md lists as assumed, partly proved or not covered. Click a box or line to jump to its details. Small screens get a stacked version of the map.
- **Auto-refresh.** Off by default. Turn it on to rescan mainnet every 60 seconds, with a countdown to the next scan.
- **Share and export.** A 1200×630 PNG status card and a JSON copy of what is on screen.
- **Custom RPC.** If the public RPC rate-limits, the page shows a cached snapshot with its slot and time, and you can rescan or set your own mainnet RPC.

## Read-only

The page only sends read calls (`getMultipleAccounts`, `getSignaturesForAddress`, `getBlockTime`). No wallet connection, no signing, no transactions, no tracking, no dependencies, no build step.

## Run locally

```bash
python3 -m http.server 8000
# open http://localhost:8000
node --test test/*.test.mjs
node scripts/snapshot.mjs   # refresh data/snapshot.json from mainnet
```

## Sources

- Round 17 details, addresses and certified hashes: [percolator-cli README](https://github.com/aeyakovenko/percolator-cli/blob/master/README.md), [mainnet-r17.json](https://github.com/aeyakovenko/percolator-cli/blob/master/mainnet-r17.json), [mainnet-r17.CERTIFIED](https://github.com/aeyakovenko/percolator-cli/blob/master/mainnet-r17.CERTIFIED)
- Proofs and assumptions: [percolator-lean AUDIT.md](https://github.com/aeyakovenko/percolator-lean/blob/main/AUDIT.md)

## Disclaimer

Independent read-only community tracker for Anatoly Yakovenko's Percolator Round 17. Not affiliated with Solana Labs or aeyakovenko. Proofs in Lean are not an audit. Nothing here is financial advice.

Made by [@beautyofhelin](https://github.com/beautyofhelin) · beautyofhelin@gmail.com

## License

[MIT](LICENSE)
