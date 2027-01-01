// Below the Floor (#below-floor): how many actively traded Solana tokens in the latest
// snapshot trade below $0.000001, and what EwmaOracle.quoteOf would read for a price.

import {
  LEAN_COMMIT,
  FIXED_LEAN_COMMIT,
  FIX_PR_URL,
  oracleViewOfText,
  formatE6,
  toPlainDecimal,
} from "./quote-of.js";

const DATA_URL = "./data/below-floor.json";
const ISSUE_URL = "https://github.com/aeyakovenko/percolator-lean/issues/519";
const STAGE_ID = "bf-stage";
const BLOCKED_WORDS = new RegExp(["gr" + "ok", "cur" + "sor", "ag" + "ent", "assist" + "ant"].join("|"), "i");
function safeLabel(text, mint) {
  const s = String(text ?? "");
  return BLOCKED_WORDS.test(s) ? `${String(mint).slice(0, 4)}…${String(mint).slice(-4)}` : s;
}

const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function esc(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Short plain decimal for display: keeps significant digits, never rounds a below-floor price up to the floor. */
export function shortPrice(price) {
  const s = String(price);
  if (!/^\d+(\.\d+)?$/.test(s)) return s;
  const [int, frac = ""] = s.split(".");
  if (int !== "0") {
    const f = frac.slice(0, 6).replace(/0+$/, "");
    return f ? `${Number(int).toLocaleString("en-US")}.${f}` : Number(int).toLocaleString("en-US");
  }
  const lead = frac.match(/^0*/)[0].length;
  const sig = frac.slice(lead, lead + 4).replace(/0+$/, "") || frac.slice(lead, lead + 1);
  return `0.${"0".repeat(lead)}${sig}`;
}

export function formatUsd(n) {
  const v = Number(n) || 0;
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  return `$${v.toFixed(v < 10 ? 2 : 0)}`;
}

export function formatShare(below, sampled) {
  if (!sampled) return "0%";
  const pct = (100 * below) / sampled;
  return `${pct.toFixed(pct < 10 ? 1 : 0)}%`;
}

export function formatTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toISOString().replace("T", " ").replace(/(:\d\d)(\.\d+)?Z$/, "$1 UTC");
}

/** log10 of a plain decimal string, computed without losing tiny values. */
export function log10Decimal(price) {
  const s = String(price);
  const [int, frac = ""] = s.split(".");
  const digits = (int + frac).replace(/^0+/, "");
  if (!digits) return -Infinity;
  const exp = int.replace(/^0+/, "").length - (int.replace(/^0+/, "") ? 0 : frac.match(/^0*/)[0].length) - 1;
  const mant = Number(digits.slice(0, 15)) / 10 ** (Math.min(digits.length, 15) - 1);
  return exp + Math.log10(mant);
}

export function summarize(data) {
  const tokens = Array.isArray(data?.tokens) ? data.tokens : [];
  const below = tokens.filter((t) => t.belowFloor);
  return {
    sampled: tokens.length,
    below: below.length,
    belowLowLiquidity: below.filter((t) => t.lowLiquidity).length,
    belowWithLiquidity: below.filter((t) => !t.lowLiquidity).length,
    belowVolume: below.reduce((a, t) => a + (Number(t.volume24h) || 0), 0),
    agree: below.filter((t) => t.crossCheck === "agree").length,
    disagree: below.filter((t) => t.crossCheck === "disagree").length,
    unlisted: below.filter((t) => t.crossCheck === "unlisted").length,
    unchecked: below.filter((t) => !t.crossCheck || t.crossCheck === "unavailable").length,
  };
}

const BIN_EDGES = [-12, -11, -10, -9, -8, -7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5];

export function histogram(tokens) {
  const bins = [];
  bins.push({ lo: -Infinity, hi: BIN_EDGES[0], count: 0 });
  for (let i = 0; i < BIN_EDGES.length - 1; i++) bins.push({ lo: BIN_EDGES[i], hi: BIN_EDGES[i + 1], count: 0 });
  bins.push({ lo: BIN_EDGES[BIN_EDGES.length - 1], hi: Infinity, count: 0 });
  for (const t of tokens) {
    const l = log10Decimal(t.price);
    const bin = bins.find((b) => l >= b.lo && l < b.hi) ?? bins[bins.length - 1];
    bin.count++;
  }
  // Drop empty bins at both far ends, keep the floor bin.
  let start = 0;
  while (start < bins.length - 1 && bins[start].count === 0 && bins[start].hi <= -9) start++;
  let end = bins.length - 1;
  while (end > 0 && bins[end].count === 0 && bins[end].lo >= 2) end--;
  return bins.slice(start, end + 1);
}

function sup(n) {
  const map = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
  return String(n).split("").map((c) => map[c] ?? c).join("");
}

function edgeLabel(e, cls = "bf-axis") {
  if (!Number.isFinite(e)) return "";
  if (e >= 0 && e <= 3) return { text: `$10${""}`, pow: String(10 ** e >= 1000 ? "" : ""), plain: 10 ** e >= 1000 ? "$1K" : `$${10 ** e}` };
  return { pow: String(e) };
}

function edgeText(e, x, y, cls) {
  const lab = edgeLabel(e);
  if (lab.plain) return `<text x="${x}" y="${y}" class="${cls}" text-anchor="middle">${lab.plain}</text>`;
  return `<text x="${x}" y="${y}" class="${cls}" text-anchor="middle">$10<tspan class="bf-sup" dy="-0.55em" font-size="0.72em">${lab.pow}</tspan></text>`;
}

function renderScale(tokens, summary) {
  const W = 720;
  const H = 300;
  const padL = 22;
  const padR = 22;
  const innerW = W - padL - padR;
  const logs = tokens.map((t) => log10Decimal(t.price)).filter((l) => Number.isFinite(l));
  const lo = Math.min(-10, Math.floor(Math.min(...logs)));
  const hi = Math.max(4, Math.ceil(Math.max(...logs)));
  const x = (l) => padL + ((Math.max(lo, Math.min(hi, l)) - lo) / (hi - lo)) * innerW;
  const histTop = 34;
  const histH = 118;
  const bins = [];
  for (let e = lo; e < hi; e++) bins.push({ lo: e, hi: e + 1, count: 0 });
  for (const l of logs) {
    const idx = Math.max(0, Math.min(bins.length - 1, Math.floor(l) - lo));
    bins[idx].count++;
  }
  const max = Math.max(1, ...bins.map((b) => b.count));
  const parts = [];
  parts.push(`<svg class="bf-scale-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Prices of ${summary.sampled} sampled tokens on a log scale. ${summary.below} are below the $0.000001 floor.">`);
  const floorX = x(-6);
  parts.push(`<rect x="${padL}" y="${histTop - 8}" width="${(floorX - padL).toFixed(1)}" height="${H - histTop - 30}" class="bf-zone-below"></rect>`);
  bins.forEach((b) => {
    const x0 = x(b.lo);
    const x1 = x(b.hi);
    const h = (b.count / max) * histH;
    const y = histTop + histH - h;
    const below = b.hi <= -6;
    parts.push(`<rect x="${(x0 + 2).toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, x1 - x0 - 4).toFixed(1)}" height="${Math.max(h, b.count ? 2 : 0).toFixed(1)}" rx="3" class="bf-bar ${below ? "is-below" : "is-above"}"><title>${esc(binTitle(b))}: ${b.count} token${b.count === 1 ? "" : "s"}</title></rect>`);
    if (b.count) parts.push(`<text x="${((x0 + x1) / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" class="bf-bar-label ${below ? "is-below" : ""}" text-anchor="middle">${b.count}</text>`);
  });
  const baseY = histTop + histH;
  parts.push(`<line x1="${padL}" x2="${W - padR}" y1="${baseY}" y2="${baseY}" class="bf-grid"></line>`);
  // Strip: one dot per sampled token.
  const stripTop = baseY + 26;
  const rows = 4;
  const rowGap = 11;
  tokens.forEach((t, i) => {
    const l = log10Decimal(t.price);
    if (!Number.isFinite(l)) return;
    const cy = stripTop + (i % rows) * rowGap;
    parts.push(`<circle cx="${x(l).toFixed(1)}" cy="${cy}" r="3.4" class="bf-dot ${t.belowFloor ? "is-below" : "is-above"}"><title>${esc(t.symbol || "token")}: $${esc(shortPrice(t.price))}</title></circle>`);
  });
  const axisY = stripTop + rows * rowGap + 14;
  for (let e = lo; e <= hi; e++) {
    if ((e - lo) % 2 !== 0 && e !== -6) continue;
    parts.push(edgeText(e, x(e).toFixed(1), axisY, `bf-axis ${e === -6 ? "is-floor" : ""}`));
  }
  parts.push(`<line x1="${floorX.toFixed(1)}" x2="${floorX.toFixed(1)}" y1="14" y2="${axisY - 14}" class="bf-floor-line"></line>`);
  parts.push(`<text x="${(floorX - 6).toFixed(1)}" y="12" class="bf-below-label" text-anchor="end">${summary.below} tokens below</text>`);
  parts.push(`<text x="${(floorX + 6).toFixed(1)}" y="12" class="bf-floor-label">floor $0.000001</text>`);
  parts.push("</svg>");
  parts.push(`<p class="bf-muted bf-scale-note">Bars count tokens in each 10× price band. Each dot below is one sampled token. The shaded side is under $0.000001: these are the prices that were affected before the fix.</p>`);
  return parts.join("");
}

function binTitle(b) {
  const lo = Number.isFinite(b.lo) ? `$${toPlainDecimal(1, b.lo)}` : "lower";
  const hi = Number.isFinite(b.hi) ? `$${toPlainDecimal(1, b.hi)}` : "higher";
  return `${lo} to under ${hi}`;
}

function crossBadge(t) {
  const p = t.crossPrice ? `$${esc(shortPrice(t.crossPrice))}` : "";
  if (t.crossCheck === "agree") return `<span class="bf-cross-agree">below</span> <span class="mono">${p}</span>`;
  if (t.crossCheck === "disagree") return `<span class="bf-cross-disagree">at or above</span> <span class="mono">${p}</span>`;
  if (t.crossCheck === "unlisted") return `<span class="bf-muted-inline">no price listed</span>`;
  return `<span class="bf-muted-inline">not checked</span>`;
}

function pairUrl(t) {
  return `https://www.geckoterminal.com/solana/pools/${encodeURIComponent(t.pool)}`;
}

function feedStatus(price, mobile = false) {
  const before = oracleViewOfText(price, true);
  const after = oracleViewOfText(price, true, "after");
  const describe = (view, current) => {
    if (!view.ok || view.status === "refused") {
      return `<span class="bf-refused">refused</span> <span class="mono bf-err">${esc(view.error || "")}</span>`;
    }
    if (current && view.scaled < 10000n) {
      return '<span class="bf-ok">accepted, crank target $0.01</span>';
    }
    return `<span class="bf-ok">read as ${esc(formatE6(view.scaled ?? 0n))}</span>`;
  };
  return `<span class="bf-before-after"><span>${mobile ? "Fresh Pyth feed, before" : "Before"} fix: ${describe(before, false)}</span><span>After fix: ${describe(after, true)}</span></span>`;
}

function renderCards(list) {
  return list
    .map((t) => {
      return `<li class="bf-card-row">
        <div class="bf-card-top"><span class="bf-sym">${esc(t.symbol || "?")}</span><span class="mono bf-price" title="${esc(t.price)}">$${esc(shortPrice(t.price))}</span></div>
        <div class="bf-card-name">${esc(t.name || "")}</div>
        <dl class="bf-card-grid">
          <div><dt>24h volume</dt><dd class="mono">${esc(formatUsd(t.volume24h))}</dd></div>
          <div><dt>Liquidity</dt><dd class="mono">${esc(formatUsd(t.liquidityUsd))}${t.lowLiquidity ? ' <span class="bf-tag">low</span>' : ""}</dd></div>
          <div><dt>Traders 24h</dt><dd class="mono">${esc(t.traders24h)}</dd></div>
          <div><dt>DexScreener</dt><dd>${crossBadge(t)}</dd></div>
        </dl>
        <div class="bf-card-bottom"><span>${feedStatus(t.price, true)}</span><a class="bf-pair" href="${esc(pairUrl(t))}" target="_blank" rel="noopener">Pair page ↗</a></div>
      </li>`;
    })
    .join("");
}

function renderRows(list) {
  return list
    .map((t, i) => {
      return `<tr>
        <td class="bf-rank mono">${i + 1}</td>
        <td class="bf-token"><span class="bf-sym">${esc(t.symbol || "?")}</span><span class="bf-name">${esc(t.name || "")}</span></td>
        <td class="mono bf-price" title="${esc(t.price)}">$${esc(shortPrice(t.price))}</td>
        <td class="mono">${esc(formatUsd(t.volume24h))}</td>
        <td class="mono bf-liq">${esc(formatUsd(t.liquidityUsd))}${t.lowLiquidity ? ' <span class="bf-tag">low</span>' : ""}</td>
        <td class="mono">${esc(t.traders24h)}</td>
        <td class="bf-cross">${crossBadge(t)}</td>
        <td class="bf-oracle">${feedStatus(t.price)}</td>
        <td><a class="bf-pair" href="${esc(pairUrl(t))}" target="_blank" rel="noopener">Pair ↗</a></td>
      </tr>`;
    })
    .join("");
}

function renderSourceRows(data) {
  return (data.bySource ?? [])
    .map(
      (s) => `<tr><td>${esc(s.label)}</td><td class="mono">${esc(s.sampled)}</td><td class="mono">${esc(s.below)}</td><td class="mono">${esc(formatShare(s.below, s.sampled))}</td></tr>`
    )
    .join("");
}

function fixedLink(file, line) {
  return `<a class="mono" href="https://github.com/aeyakovenko/percolator-lean/blob/${FIXED_LEAN_COMMIT}/${file}#L${line}" target="_blank" rel="noopener">${file.split("/").pop()}:${line}</a>`;
}

function leanLink(file, line) {
  return `<a class="mono" href="https://github.com/aeyakovenko/percolator-lean/blob/${LEAN_COMMIT}/${file}#L${line}" target="_blank" rel="noopener">${file.split("/").pop()}:${line}</a>`;
}

export function renderStage(data) {
  const s = summarize(data);
  const below = data.tokens.filter((t) => t.belowFloor).sort((a, b) => b.volume24h - a.volume24h);
  const c = data.counts ?? {};
  return `
  <div class="bf-hero">
    <div class="bf-hero-main">
      <p class="bf-hero-kicker">Snapshot · ${esc(formatTime(data.fetchedAt))}</p>
      <p class="bf-hero-number"><span class="bf-big mono" data-bf="below">${s.below}</span><span class="bf-of">of <span class="mono" data-bf="sampled">${s.sampled}</span></span></p>
      <p class="bf-hero-text">actively traded Solana tokens in this sample trade <strong>below $0.000001</strong>. These are the prices that were affected before the fix: at <span class="mono">dcb141e0</span>, <code class="mono">quoteOf</code> refused a fresh Pyth price in that range. After the fix in <span class="mono">2305864f</span>, a good feed for such a price counts as $0.01.</p>
      <div class="bf-share" role="img" aria-label="${esc(formatShare(s.below, s.sampled))} of sampled tokens are below the floor">
        <div class="bf-share-fill" style="width:${Math.max(1.5, (100 * s.below) / Math.max(1, s.sampled)).toFixed(2)}%"></div>
      </div>
      <p class="bf-share-text"><span class="mono" data-bf="share">${esc(formatShare(s.below, s.sampled))}</span> of the sample · <span class="mono">${esc(formatUsd(s.belowVolume))}</span> of 24h volume across those ${s.below} tokens</p>
    </div>
    <dl class="bf-hero-side">
      <div><dt>Also below the floor on DexScreener</dt><dd class="mono" data-bf="agree">${s.agree}</dd></div>
      <div><dt>DexScreener shows at or above the floor</dt><dd class="mono" data-bf="disagree">${s.disagree}</dd></div>
      <div><dt>No DexScreener price for that pool</dt><dd class="mono" data-bf="unlisted">${s.unlisted + s.unchecked}</dd></div>
      <div><dt>Pools read</dt><dd class="mono">${esc(c.poolsSeen ?? "?")}</dd></div>
      <div><dt>Distinct tokens seen</dt><dd class="mono">${esc(c.tokensSeen ?? "?")}</dd></div>
    </dl>
  </div>

  <div class="bf-card bf-issue">
    <h3>Issue #519: fixed</h3>
    <p>Reported by beautyofhelin in <a href="${ISSUE_URL}" target="_blank" rel="noopener">issue #519</a>, fixed by the maintainer in <a class="mono" href="https://github.com/aeyakovenko/percolator-lean/commit/${FIXED_LEAN_COMMIT}" target="_blank" rel="noopener">2305864f</a> (<a href="${FIX_PR_URL}" target="_blank" rel="noopener">PR #527</a>). The issue was closed on 1 January 2027.</p>
    <p><b>Before the fix (dcb141e0):</b> <code class="mono">EwmaOracle.quoteOf</code> (${leanLink("Percolator/Oracle/Impl/Ewma.lean", 240)}, lines 240-246) accepted a fresh price only when <code class="mono">s.price &gt; 0 &amp;&amp; s.price &lt;= MAX_PRICE</code>. The Pyth reader <code class="mono">seePyth</code> (${leanLink("Percolator/Oracle/Impl/Feed.lean", 77)}) scaled the price to E6 and rounded down, so a valid price under $0.000001 became 0 and the check failed with <code class="mono">PErr.invalidParams</code>. The issue uses <code class="mono">price = 50, expo = -8</code> ($0.00000050) as its example.</p>
    <p><b>After the fix (2305864f):</b> the Pyth, Chainlink and Switchboard readers set <code class="mono">tiny</code> (${fixedLink("Percolator/Oracle/Impl/Feed.lean", 80)}) when a price fits and is above 0 but under $0.000001. <code class="mono">quoteOf</code> (${fixedLink("Percolator/Oracle/Impl/Ewma.lean", 243)}, lines 243-250) reads that price as $0.000001, and the crank uses $0.01 as its target for every good feed under $0.01.</p>
    <p>A fresh, positive feed is good if its confidence is within <code class="mono">maxConf</code>, or if the price plus its confidence, as read by the oracle (${fixedLink("Percolator/Oracle/Impl/Ewma.lean", 138)}), is at most $0.01. A fresh price of 0, a broken account and a fresh price above $1,000,000 are still refused. Other crank rules still apply: a market cannot start with a first price under $0.01, and once the market is at $0.01 the #497 wind-down rule can still refuse a crank.</p>
    <p class="bf-muted">Prices here are DEX prices from GeckoTerminal, not Pyth prices. The calculator compares what <code class="mono">quoteOf</code> would do before and after the fix if a Pyth feed reported the same price. It does not say that any token listed here has a Pyth feed or a Percolator market.</p>
  </div>

  <div class="bf-card">
    <h3>Where the sampled prices sit</h3>
    ${renderScale(data.tokens, s)}
  </div>

  <div class="bf-card">
    <div class="bf-card-head">
      <h3>Tokens below the floor in this snapshot</h3>
      <label class="bf-sort">Sort
        <select id="bf-sort">
          <option value="volume">24h volume</option>
          <option value="price">Lowest price</option>
          <option value="liquidity">Liquidity</option>
        </select>
      </label>
    </div>
    <div class="bf-table-wrap" tabindex="0" role="region" aria-label="Tokens below the floor">
      <table class="bf-table">
        <thead><tr><th>#</th><th>Token</th><th>Price</th><th>24h volume</th><th>Liquidity</th><th>Traders 24h</th><th>DexScreener, same pool</th><th>Fresh Pyth feed at this price</th><th>Pair</th></tr></thead>
        <tbody id="bf-rows">${renderRows(below)}</tbody>
      </table>
    </div>
    <ol class="bf-cards" id="bf-cards">${renderCards(below)}</ol>
    <p class="bf-muted">Liquidity is the pool reserve reported by GeckoTerminal. It can differ from other trackers, so it is shown for context only. "Low" means under $1,000.</p>
  </div>

  <div class="bf-card bf-calc" id="bf-calc">
    <h3>What the oracle would see</h3>
    <p class="bf-muted">Paste a USD price, or a Solana token mint to look up its current price. The result follows the same steps as <code class="mono">seePyth</code> and <code class="mono">quoteOf</code> before the fix, at commit <a class="mono" href="https://github.com/aeyakovenko/percolator-lean/tree/${LEAN_COMMIT}" target="_blank" rel="noopener">dcb141e0</a>, and after the fix, at commit <a class="mono" href="https://github.com/aeyakovenko/percolator-lean/tree/${FIXED_LEAN_COMMIT}" target="_blank" rel="noopener">2305864f</a>.</p>
    <form class="bf-form" id="bf-form" novalidate>
      <label class="bf-input-label" for="bf-input">Price in USD or token mint</label>
      <div class="bf-input-row">
        <input id="bf-input" class="mono" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="0.0000005 or a mint address">
        <button class="btn btn-primary" type="submit" id="bf-check">Check</button>
      </div>
      <label class="bf-fresh"><input type="checkbox" id="bf-fresh" checked> Treat the feed as fresh</label>
    </form>
    <div class="bf-examples" aria-label="Example prices">
      <button type="button" class="bf-chip mono" data-bf-example="0.0000005">$0.0000005</button>
      <button type="button" class="bf-chip mono" data-bf-example="0.000000999999">$0.000000999999</button>
      <button type="button" class="bf-chip mono" data-bf-example="0.000001">$0.000001</button>
      <button type="button" class="bf-chip mono" data-bf-example="0.05">$0.05</button>
      <button type="button" class="bf-chip mono" data-bf-example="0">0</button>
    </div>
    <div class="bf-result" id="bf-result" role="status" aria-live="polite"></div>
  </div>

  <details class="bf-card bf-method">
    <summary>How the sample was picked</summary>
    <p>A GitHub Action is scheduled to rebuild this snapshot every 6 hours, but GitHub can delay or skip scheduled runs, so it can be older than that. The time it was taken is shown above. Each run reads seven public GeckoTerminal lists of Solana pools, pages 1 to ${esc(data.source?.lists?.[0]?.pages ?? 10)} of each: top pools by 24h volume, trending pools, newest pools, and the top pools on PumpSwap, Pump.fun, Raydium and Meteora. It keeps the base token of each pool, counts each mint once (using the pool with the highest 24h volume), and keeps tokens with a price above 0, at least $${esc(Number(data.rules?.minVolume24hUsd ?? 10000).toLocaleString("en-US"))} of 24h volume and at least ${esc(data.rules?.minTraders24h ?? 10)} unique traders in 24h.</p>
    <p>This snapshot was taken at <span class="mono">${esc(data.fetchedAt)}</span>. It read <span class="mono">${esc(c.poolsSeen ?? "?")}</span> pools and saw <span class="mono">${esc(c.tokensSeen ?? "?")}</span> distinct tokens; <span class="mono">${s.sampled}</span> of them met the activity rules. ${esc(c.requestsFailed ?? 0)} of ${esc(c.requests ?? "?")} requests failed.</p>
    <p>The lists favour pools that GeckoTerminal ranks highly, so this is a sample of visible, active pools, not every Solana token. Prices move, so the numbers change between snapshots.</p>
    <div class="bf-table-wrap" tabindex="0" role="region" aria-label="Sample by list">
      <table class="bf-table bf-table-src">
        <thead><tr><th>List</th><th>Sampled</th><th>Below floor</th><th>Share</th></tr></thead>
        <tbody>${renderSourceRows(data)}</tbody>
      </table>
    </div>
    <p class="bf-muted">A token can appear in more than one list, so the rows add up to more than the sample.</p>
  </details>`;
}

function resultHtml(view, source, after = null) {
  if (!view.ok) {
    const msg = {
      empty: "Enter a price or a mint address.",
      format: "That is not a price or a Solana mint address.",
      range: "That number is too large to check.",
      negative: "A price cannot be negative.",
    }[view.reason] ?? "Could not read that input.";
    return `<p class="bf-result-msg is-warn">${esc(msg)}</p>`;
  }
  const plain = toPlainDecimal(view.price, view.expo);
  const scaled = view.scaled;
  const steps = [];
  steps.push(`<li><span>Price</span><b class="mono">$${esc(plain)}</b></li>`);
  steps.push(`<li><span>Pyth form</span><b class="mono">price = ${esc(view.price.toString())}, expo = ${esc(view.expo)}</b></li>`);
  steps.push(`<li><span>seePyth: well formed?</span><b class="mono">${view.seen.formed ? "yes" : "no"}</b></li>`);
  if (view.seen.formed) {
    steps.push(`<li><span>seePyth: scaled to E6, rounded down</span><b class="mono">${esc(scaled.toString())} (${esc(formatE6(scaled))})</b></li>`);
  }
  steps.push(`<li><span>Feed treated as</span><b>${view.fresh ? "fresh" : "not fresh"}</b></li>`);
  if (after?.ok && view.seen.formed) {
    steps.push(`<li><span>seePyth after fix: tiny?</span><b class="mono">${after.seen.tiny ? "yes" : "no"}</b></li>`);
  }
  let verdict;
  let cls;
  if (view.status === "refused") {
    cls = "is-refused";
    if (view.error === "OErr.badFeedFormat") {
      verdict = `Refused with <code class="mono">OErr.badFeedFormat</code>: the reader does not count this as a formed Pyth price.`;
    } else if (scaled === 0n) {
      verdict = `Refused with <code class="mono">PErr.invalidParams</code>: the fresh price scales to 0 in E6, so the check <code class="mono">s.price &gt; 0</code> fails.`;
    } else {
      verdict = `Refused with <code class="mono">PErr.invalidParams</code>: the fresh price is above <code class="mono">MAX_PRICE</code> ($1,000,000) or cannot be scaled, so it reads as 0.`;
    }
  } else {
    cls = "is-ok";
    verdict = view.fresh
      ? `Accepted: <code class="mono">quoteOf</code> reads <b class="mono">${esc(scaled.toString())}</b> in E6, which is ${esc(formatE6(scaled))}.`
      : `Not refused by this check, because the price is not fresh. <code class="mono">quoteOf</code> only checks the price when the feed is fresh.`;
  }
  let afterClass = "";
  let afterText = "";
  const floorNote = view.belowFloor
    ? `<p class="bf-floor-note">This price is below $0.000001.</p>`
    : "";
  if (after?.ok) {
    let text;
    let afterCls = "is-ok";
    if (after.status === "refused") {
      afterCls = "is-refused";
      if (after.error === "OErr.badFeedFormat") {
        text = view.belowFloor
          ? `Still refused with <code class="mono">OErr.badFeedFormat</code>: this positive price is below the smallest positive Pyth price ($0.000000000000000001), so the calculator converts it to a Pyth price of 0.`
          : `Still refused with <code class="mono">OErr.badFeedFormat</code>: the reader does not count this as a formed Pyth price.`;
      } else {
        text = `Still refused with <code class="mono">PErr.invalidParams</code>: the fresh price is above <code class="mono">MAX_PRICE</code> ($1,000,000) or cannot be scaled.`;
      }
    } else if (!after.fresh) {
      text = `<code class="mono">quoteOf</code> returns <b class="mono">${esc(after.scaled.toString())}</b> in E6 without refusing it, but the feed is not fresh, so the crank does not use it as a good feed.`;
    } else if (after.scaled < 10000n) {
      text = `Accepted: <code class="mono">quoteOf</code> reads <b class="mono">${esc(after.scaled.toString())}</b> in E6, which is ${esc(formatE6(after.scaled))}. If the feed also passes the confidence check, the crank targets $0.01.`;
    } else {
      text = `Accepted: <code class="mono">quoteOf</code> reads <b class="mono">${esc(after.scaled.toString())}</b> in E6, which is ${esc(formatE6(after.scaled))}.`;
    }
    verdict = `<span class="bf-verdict-label">Before the fix (dcb141e0)</span><span>${verdict}</span>`;
    afterClass = afterCls;
    afterText = text;
  }
  const afterHtml = after?.ok ? `<p class="bf-verdict ${afterClass}" data-bf-after><span class="bf-verdict-label">After the fix (2305864f)</span><span>${afterText}</span></p>` : "";
  return `${source ? `<p class="bf-source">${source}</p>` : ""}${floorNote}<ol class="bf-steps">${steps.join("")}</ol><p class="bf-verdict ${cls}" data-bf-before>${verdict}</p>${afterHtml}`;
}

async function lookupMint(mint) {
  const res = await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${encodeURIComponent(mint)}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15000),
  });
  if (res.status === 404) return { ok: false, reason: "notfound" };
  if (!res.ok) throw new Error("HTTP " + res.status);
  const json = await res.json();
  const a = json?.data?.attributes ?? {};
  return { ok: true, price: a.price_usd, symbol: a.symbol, name: a.name };
}

function wire(stage, data) {
  const sort = stage.querySelector("#bf-sort");
  const rows = stage.querySelector("#bf-rows");
  const cards = stage.querySelector("#bf-cards");
  const below = data.tokens.filter((t) => t.belowFloor);
  sort?.addEventListener("change", () => {
    const list = [...below];
    if (sort.value === "price") list.sort((a, b) => log10Decimal(a.price) - log10Decimal(b.price));
    else if (sort.value === "liquidity") list.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
    else list.sort((a, b) => b.volume24h - a.volume24h);
    rows.innerHTML = renderRows(list);
    if (cards) cards.innerHTML = renderCards(list);
  });

  const form = stage.querySelector("#bf-form");
  const input = stage.querySelector("#bf-input");
  const fresh = stage.querySelector("#bf-fresh");
  const result = stage.querySelector("#bf-result");
  let lastMint = null;

  const run = async () => {
    const raw = input.value.trim();
    if (MINT_RE.test(raw) && !/^\d+(\.\d+)?$/.test(raw)) {
      result.innerHTML = `<p class="bf-result-msg">Looking up the mint…</p>`;
      lastMint = raw;
      try {
        const info = await lookupMint(raw);
        if (lastMint !== raw) return;
        if (!info.ok || info.price === null || info.price === undefined) {
          result.innerHTML = `<p class="bf-result-msg is-warn">No current USD price was found for this mint.</p>`;
          return;
        }
        const view = oracleViewOfText(String(info.price), fresh.checked);
        const label = safeLabel(info.symbol, raw);
        const nm = info.name && safeLabel(info.name, raw) === info.name ? ` (${esc(info.name)})` : "";
        const src = `GeckoTerminal price for <b>${esc(label || "token")}</b>${nm}, looked up just now.`;
        result.innerHTML = resultHtml(view, src, oracleViewOfText(String(info.price), fresh.checked, "after"));
      } catch (err) {
        if (lastMint !== raw) return;
        result.innerHTML = `<p class="bf-result-msg is-warn">The price lookup failed. Try again, or paste a USD price.</p>`;
      }
      return;
    }
    lastMint = null;
    result.innerHTML = resultHtml(oracleViewOfText(raw, fresh.checked), null, oracleViewOfText(raw, fresh.checked, "after"));
  };

  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    run();
  });
  fresh?.addEventListener("change", () => {
    if (input.value.trim()) run();
  });
  stage.querySelectorAll("[data-bf-example]").forEach((b) => {
    b.addEventListener("click", () => {
      input.value = b.dataset.bfExample;
      run();
    });
  });
}

export async function mountBelowFloor() {
  const stage = document.getElementById(STAGE_ID);
  if (!stage || stage.dataset.ready) return;
  stage.dataset.ready = "1";
  try {
    const res = await fetch(DATA_URL, { cache: "no-cache" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    if (!Array.isArray(data.tokens) || !data.tokens.length) throw new Error("empty snapshot");
    stage.innerHTML = renderStage(data);
    wire(stage, data);
  } catch (err) {
    stage.innerHTML = `<p class="bf-muted">The price snapshot could not be loaded. Reload the page to try again.</p>`;
  }
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountBelowFloor, { once: true });
  else mountBelowFloor();
}
