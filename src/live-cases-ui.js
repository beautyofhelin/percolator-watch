// Interactive "Live Cases" vault desk: inspect real post-snapshot Solana mainnet moves,
// judge whether each move matches reconciled history & Percolator Lean invariants, then see the real proof.
import {
  evaluateFeedStatus,
  fmtMicroUsd,
  fmtSignedUsd,
} from "./live-feed.js";

const STORAGE_KEY = "pw_live_cases_judgments_v1";

function safeLoadJudgments() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function safeSaveJudgments(map) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function shortSig(sig, a = 6, b = 6) {
  if (!sig || sig.length <= a + b + 1) return sig || "—";
  return sig.slice(0, a) + "…" + sig.slice(-b);
}

function fmtUsdGrouped(usdStr) {
  if (usdStr === null || usdStr === undefined) return "—";
  const s = String(usdStr);
  const sign = s.startsWith("+") || s.startsWith("-") ? s[0] : "";
  const body = sign ? s.slice(1) : s;
  const [whole, frac] = body.split(".");
  const grouped = Number(whole).toLocaleString("en-US");
  return sign + "$" + grouped + (frac !== undefined ? "." + frac : "");
}

function fmtUtcShort(iso) {
  if (!iso) return "—";
  const clean = String(iso).replace("T", " ").replace(/\.[0-9]+Z$/, "").replace(/Z$/, "");
  return clean + " UTC";
}

function fmtGap(sec) {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return "—";
  const neg = sec < 0;
  const abs = Math.abs(Math.round(sec));
  let body;
  if (abs < 60) body = `${abs}s`;
  else if (abs < 3600) body = `${Math.floor(abs / 60)}m ${abs % 60}s`;
  else {
    const h = Math.floor(abs / 3600);
    const m = Math.floor((abs % 3600) / 60);
    body = `${h}h ${m}m`;
  }
  return (neg ? "-" : "+") + body;
}

function verdictLabel(v) {
  if (v === "normal") return "Normal";
  if (v === "suspicious") return "Suspicious";
  return "Unknown";
}

function categoryBadgeText(c) {
  if (c.category === "deposit") return "DEPOSIT";
  if (c.category === "withdrawal") return "WITHDRAWAL";
  if (c.category === "fee") return "FEE / REWARD";
  return "OTHER";
}

function isSectionInViewport(el) {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  const vh = window.innerHeight || document.documentElement.clientHeight;
  return rect.top < vh * 0.85 && rect.bottom > vh * 0.15;
}

export function initLiveCases({
  feed,
  round,
  sound,
  onReloadFeed,
}) {
  const root = document.getElementById("live-cases");
  if (!root) return null;

  const state = {
    feed: feed || null,
    round: round || null,
    liveRpcBalanceMicro: null,
    judgments: safeLoadJudgments(),
    inspectedBySig: {}, // sig -> Set of tab names inspected this session
    selectedIdx: 0,
    activeTab: "receipt", // receipt | program | chain | lean
    newestFirst: true,
    storageAvailable: true,
  };

  try {
    window.localStorage.setItem("__pw_lc_probe", "1");
    window.localStorage.removeItem("__pw_lc_probe");
  } catch {
    state.storageAvailable = false;
  }

  const $ = (id) => document.getElementById(id);

  function markInspected(sig, tab) {
    if (!sig || !tab) return;
    if (!state.inspectedBySig[sig]) state.inspectedBySig[sig] = new Set();
    state.inspectedBySig[sig].add(tab);
  }

  function getInspectedCount(sig) {
    return state.inspectedBySig[sig] ? state.inspectedBySig[sig].size : 0;
  }

  function getOrderedCases() {
    const list = Array.isArray(state.feed?.cases) ? state.feed.cases.slice() : [];
    return state.newestFirst ? list.reverse() : list;
  }

  function getSelectedCase() {
    const ordered = getOrderedCases();
    if (ordered.length === 0) return null;
    if (state.selectedIdx < 0) state.selectedIdx = 0;
    if (state.selectedIdx >= ordered.length) state.selectedIdx = ordered.length - 1;
    return ordered[state.selectedIdx];
  }

  function countStats() {
    const all = Array.isArray(state.feed?.cases) ? state.feed.cases : [];
    let judged = 0;
    let correct = 0;
    let totalChecks = 0;
    for (const c of all) {
      const j = state.judgments[c.signature];
      if (j) {
        judged++;
        if (j.verdict === c.expectedVerdict) correct++;
        totalChecks += Number(j.inspectedCount || getInspectedCount(c.signature) || 1);
      }
    }
    return { total: all.length, judged, unjudged: Math.max(0, all.length - judged), correct, totalChecks };
  }

  function updateGlobalBadges(feedStatus) {
    const stats = countStats();
    const navPill = $("nav-live-pill");
    const heroBadge = $("hero-live-badge");
    const heroBtn = $("hero-live-btn");

    if (navPill) {
      if (feedStatus.state === "error") {
        navPill.textContent = "!";
        navPill.dataset.kind = "warn";
        navPill.hidden = false;
      } else if (stats.unjudged > 0) {
        navPill.textContent = String(stats.unjudged);
        navPill.dataset.kind = "new";
        navPill.hidden = false;
      } else if (stats.total > 0) {
        navPill.textContent = `${stats.total} ✓`;
        navPill.dataset.kind = "done";
        navPill.hidden = false;
      } else {
        navPill.hidden = true;
      }
    }

    if (heroBadge && heroBtn) {
      if (feedStatus.state === "error") {
        heroBadge.textContent = "OFFLINE";
        heroBtn.dataset.liveState = "error";
      } else if (stats.unjudged > 0) {
        heroBadge.textContent = stats.unjudged === 1 ? "NEW LIVE CASE" : `${stats.unjudged} NEW LIVE`;
        heroBtn.dataset.liveState = feedStatus.isStale ? "stale" : "new";
      } else if (stats.total > 0) {
        heroBadge.textContent = `${stats.total}/${stats.total} JUDGED`;
        heroBtn.dataset.liveState = "done";
      } else {
        heroBadge.textContent = "0 NEW";
        heroBtn.dataset.liveState = "empty";
      }
    }
  }

  function renderSparkline() {
    const wrap = $("lc-sparkline-wrap");
    if (!wrap) return;
    const chrono = Array.isArray(state.feed?.cases) ? state.feed.cases : [];
    const anchor = state.feed?.snapshotAnchor;
    if (!anchor || chrono.length === 0) {
      wrap.hidden = true;
      wrap.innerHTML = "";
      return;
    }

    const points = [
      { label: "Snapshot #317", micro: Number(anchor.balanceMicro), sig: null, caseNumber: 0, afterUsd: anchor.balanceUsd, deltaUsd: null, direction: null },
      ...chrono.map((c) => ({
        label: `Case #${c.caseNumber}`,
        micro: Number(c.afterMicro),
        sig: c.signature,
        caseNumber: c.caseNumber,
        afterUsd: c.afterUsd,
        deltaUsd: c.deltaUsd,
        direction: c.direction,
        type: c.type,
      })),
    ];

    const vals = points.map((p) => p.micro);
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const span = Math.max(1, maxV - minV);

    const W = 1000;
    const H = 100;
    const padXPct = 4;
    const padYPct = 18;
    const coords = points.map((p, i) => {
      const xPct = points.length === 1 ? 50 : padXPct + (i / (points.length - 1)) * (100 - padXPct * 2);
      const yPct = padYPct + (1 - (p.micro - minV) / span) * (100 - padYPct * 2);
      return {
        ...p,
        xPct,
        yPct,
        x: (xPct / 100) * W,
        y: (yPct / 100) * H,
      };
    });

    const selected = getSelectedCase();
    const polyPts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
    const areaPts = `${coords[0].x.toFixed(1)},${H} ${polyPts} ${coords[coords.length - 1].x.toFixed(1)},${H}`;

    const formatReadout = (pt) => {
      if (!pt) return "";
      if (!pt.sig) return `Snapshot anchor · ${fmtUsdGrouped(pt.afterUsd)} USDC`;
      return `${pt.label} · ${fmtUsdGrouped(pt.deltaUsd)} → ${fmtUsdGrouped(pt.afterUsd)}`;
    };
    const activePt = coords.find((pt) => selected && pt.sig === selected.signature) || coords[coords.length - 1];

    const ordered = getOrderedCases();
    const nodesHtml = coords.map((pt, idx) => {
      const posStyle = `left:${pt.xPct.toFixed(2)}%;top:${pt.yPct.toFixed(2)}%`;
      if (!pt.sig) {
        return `<span class="lc-sp-anchor-dot" style="${posStyle}" title="Snapshot anchor: ${esc(fmtUsdGrouped(anchor.balanceUsd))}" aria-hidden="true"></span>`;
      }
      const isSelected = Boolean(selected && selected.signature === pt.sig);
      const isJudged = Boolean(state.judgments[pt.sig]);
      const cls = [
        "lc-sp-dot",
        pt.direction === "out" ? "is-out" : "is-in",
        isJudged ? "is-judged" : "is-unjudged",
        isSelected ? "is-selected" : "",
      ].filter(Boolean).join(" ");
      return `<button type="button" class="${cls}" style="${posStyle}" data-sig="${esc(pt.sig)}" data-pt-idx="${idx}" aria-pressed="${isSelected ? "true" : "false"}" aria-label="Select ${esc(pt.label)} (${esc(fmtUsdGrouped(pt.deltaUsd))} USDC, balance ${esc(fmtUsdGrouped(pt.afterUsd))})" title="${esc(pt.label)}: ${esc(fmtUsdGrouped(pt.deltaUsd))} USDC → ${esc(fmtUsdGrouped(pt.afterUsd))}"></button>`;
    }).join("");

    wrap.hidden = false;
    wrap.innerHTML = `
      <div class="lc-sp-label">
        <div class="lc-sp-left">
          <span class="mono lc-sp-title">Post-snapshot vault trajectory</span>
          <span class="mono lc-sp-readout" id="lc-sp-readout">${esc(formatReadout(activePt))}</span>
        </div>
        <span class="mono lc-sp-range">Min ${esc(fmtUsdGrouped(fmtMicroUsd(minV)))} · Max ${esc(fmtUsdGrouped(fmtMicroUsd(maxV)))}</span>
      </div>
      <div class="lc-sp-stage" role="group" aria-label="Interactive vault balance chart across post-snapshot mainnet cases">
        <svg class="lc-sp-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="lcSpGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#2ef2a0" stop-opacity="0.24"/>
              <stop offset="100%" stop-color="#2ef2a0" stop-opacity="0.0"/>
            </linearGradient>
          </defs>
          <line x1="0" y1="${padYPct}" x2="${W}" y2="${padYPct}" stroke="rgba(255,255,255,0.06)" stroke-dasharray="4 6" vector-effect="non-scaling-stroke" />
          <line x1="0" y1="${100 - padYPct}" x2="${W}" y2="${100 - padYPct}" stroke="rgba(255,255,255,0.06)" stroke-dasharray="4 6" vector-effect="non-scaling-stroke" />
          <polygon points="${areaPts}" fill="url(#lcSpGrad)" />
          <polyline points="${polyPts}" fill="none" stroke="#2ef2a0" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
        </svg>
        <div class="lc-sp-nodes">${nodesHtml}</div>
      </div>
    `;

    const readoutEl = $("lc-sp-readout");
    wrap.querySelectorAll(".lc-sp-dot").forEach((node) => {
      const idx = Number(node.dataset.ptIdx);
      const pt = coords[idx];
      const preview = () => { if (readoutEl && pt) readoutEl.textContent = formatReadout(pt); };
      const restore = () => { if (readoutEl) readoutEl.textContent = formatReadout(activePt); };
      node.addEventListener("mouseenter", preview);
      node.addEventListener("focus", preview);
      node.addEventListener("mouseleave", restore);
      node.addEventListener("blur", restore);
      node.addEventListener("click", () => {
        const targetIdx = ordered.findIndex((c) => c.signature === node.dataset.sig);
        if (targetIdx !== -1) {
          if (sound) sound.playTick();
          state.selectedIdx = targetIdx;
          state.activeTab = "receipt";
          render();
        }
      });
    });
  }

  function renderEvidencePanel(c) {
    const panel = $("lc-evidence-panel");
    if (!panel || !c) return;

    markInspected(c.signature, state.activeTab);
    const inspectedSet = state.inspectedBySig[c.signature] || new Set();

    root.querySelectorAll(".lc-tab").forEach((btn) => {
      const t = btn.dataset.tab;
      const active = t === state.activeTab;
      btn.setAttribute("aria-selected", active ? "true" : "false");
      btn.classList.toggle("is-active", active);
      btn.classList.toggle("is-checked", inspectedSet.has(t));
    });

    const inspectCounter = $("lc-inspect-counter");
    if (inspectCounter) {
      inspectCounter.textContent = `Inspected ${inspectedSet.size}/4 stations`;
    }

    const inv = c.invariants || {};
    const judged = Boolean(state.judgments[c.signature]);

    if (state.activeTab === "receipt") {
      const mathOk = (BigInt(c.beforeMicro) + BigInt(c.deltaMicro)).toString() === String(c.afterMicro);
      panel.innerHTML = `
        <div class="lc-ev-grid">
          <div class="lc-ev-kv">
            <span class="lc-ev-k">Instruction classification</span>
            <strong class="lc-ev-v">${esc(c.type)} <span class="mono lc-code-tag">${esc(c.code)}</span></strong>
          </div>
          <div class="lc-ev-kv">
            <span class="lc-ev-k">Vault direction</span>
            <strong class="lc-ev-v ${c.direction === "in" ? "lc-in" : "lc-out"}">${c.direction === "in" ? "Inflow into vault (+)" : "Outflow from vault (-)"}</strong>
          </div>
          <div class="lc-ev-kv lc-ev-wide">
            <span class="lc-ev-k">Exact micro-USDC balance equation</span>
            <div class="lc-equation mono">
              <span>${esc(fmtUsdGrouped(c.beforeUsd))}</span>
              <span class="${c.direction === "in" ? "lc-in" : "lc-out"}">${esc(fmtUsdGrouped(c.deltaUsd))}</span>
              <span>=</span>
              <strong>${esc(fmtUsdGrouped(c.afterUsd))}</strong>
            </div>
            <span class="lc-ev-hint">${mathOk ? "SPL Token pre/post vault amounts reconcile to the exact micro-USDC." : "Pre + delta does not equal post balance!"}</span>
          </div>
          <div class="lc-ev-kv">
            <span class="lc-ev-k">Confirmed time</span>
            <strong class="lc-ev-v mono">${esc(fmtUtcShort(c.utc))}</strong>
          </div>
          <div class="lc-ev-kv">
            <span class="lc-ev-k">Solana slot</span>
            <strong class="lc-ev-v mono">#${Number(c.slot).toLocaleString("en-US")}</strong>
          </div>
        </div>
      `;
      return;
    }

    if (state.activeTab === "program") {
      const unknownText = c.unknownPrograms && c.unknownPrograms.length
        ? c.unknownPrograms.map((p) => shortSig(p, 6, 6)).join(", ")
        : "None (0 unlisted programs)";
      const absDeltaMicro = BigInt(c.deltaMicro) < 0n ? (-BigInt(c.deltaMicro)).toString() : String(c.deltaMicro);
      const logProofHtml = c.loggedAmountMicro !== null && c.loggedAmountMicro !== undefined
        ? `<div class="lc-log-proof mono">
             <span>sol_log_64 (${esc(c.loggedAmountTag)}): <strong>${esc(Number(c.loggedAmountMicro).toLocaleString("en-US"))} µUSDC</strong></span>
             <span class="lc-dim">vs</span>
             <span>SPL vault |Δ|: <strong>${esc(Number(absDeltaMicro).toLocaleString("en-US"))} µUSDC</strong></span>
           </div>`
        : `<span class="lc-ev-hint">No structured hex transfer amount logged in Program log lines.</span>`;

      panel.innerHTML = `
        <div class="lc-ev-grid">
          <div class="lc-ev-kv">
            <span class="lc-ev-k">Primary Percolator program</span>
            <strong class="lc-ev-v">${esc(c.programName)} <span class="mono lc-dim">${esc(shortSig(c.programAddress, 5, 5))}</span></strong>
          </div>
          <div class="lc-ev-kv">
            <span class="lc-ev-k">Unlisted external programs</span>
            <strong class="lc-ev-v ${c.unknownPrograms?.length ? "lc-bad" : ""}">${esc(unknownText)}</strong>
          </div>
          <div class="lc-ev-kv lc-ev-wide">
            <span class="lc-ev-k">Decoded BPF program logs &amp; micro-USDC cross-check</span>
            <div class="lc-log-strip mono">${c.logTags?.length ? c.logTags.map((t) => `<span class="lc-tag">${esc(t)}</span>`).join(" ") : '<span class="lc-dim">No hex tags</span>'}</div>
            ${logProofHtml}
          </div>
          <div class="lc-ev-kv lc-ev-wide">
            <span class="lc-ev-k">Transaction signature</span>
            <div class="lc-sig-row">
              <code class="mono">${esc(shortSig(c.signature, 12, 10))}</code>
              <a class="addr" href="${esc(c.explorerUrl)}" target="_blank" rel="noopener">Solana Explorer ↗</a>
              <a class="addr" href="${esc(c.solscanUrl)}" target="_blank" rel="noopener">Solscan ↗</a>
            </div>
          </div>
        </div>
      `;
      return;
    }

    if (state.activeTab === "chain") {
      const prevUsd = c.prevBalanceMicro ? fmtUsdGrouped(fmtMicroUsd(c.prevBalanceMicro)) : "—";
      const gapMicro = BigInt(inv.chainGapMicro || "0");
      const prevLabel = c.caseNumber > 1 ? `Case #${c.caseNumber - 1}` : "Snapshot #317";
      panel.innerHTML = `
        <div class="lc-ev-grid">
          <div class="lc-ev-kv lc-ev-wide">
            <span class="lc-ev-k">Vault chain link</span>
            <div class="lc-chain-link mono">
              <span class="lc-chain-node">${esc(prevLabel)} ended <strong>${esc(prevUsd)}</strong></span>
              <span class="lc-chain-arrow">${gapMicro === 0n ? "── 0 µUSDC gap ──▶" : "── GAP ──▶"}</span>
              <span class="lc-chain-node">Case #${esc(c.caseNumber)} starts <strong>${esc(fmtUsdGrouped(c.beforeUsd))}</strong></span>
            </div>
          </div>
          <div class="lc-ev-kv">
            <span class="lc-ev-k">Balance gap between moves</span>
            <strong class="lc-ev-v mono ${gapMicro === 0n ? "" : "lc-bad"}">${gapMicro === 0n ? "$0.000000 (exact link)" : esc(fmtUsdGrouped(fmtSignedUsd(gapMicro)))}</strong>
          </div>
          <div class="lc-ev-kv">
            <span class="lc-ev-k">Time since previous move</span>
            <strong class="lc-ev-v mono">${esc(fmtGap(c.gapSec))}</strong>
          </div>
          <div class="lc-ev-kv lc-ev-wide">
            <span class="lc-ev-k">Slot progression</span>
            <span class="lc-ev-hint mono">Prev slot #${c.prevSlot ? Number(c.prevSlot).toLocaleString("en-US") : "—"} → Current slot #${Number(c.slot).toLocaleString("en-US")} (${c.prevSlot ? "+" + (Number(c.slot) - Number(c.prevSlot)).toLocaleString("en-US") + " slots" : "—"})</span>
          </div>
        </div>
      `;
      return;
    }

    const spec = c.leanSpec || {};
    const theorems = Array.isArray(spec.theorems) && spec.theorems.length
      ? spec.theorems
      : [{ name: spec.title || "Lean spec", file: spec.file || "AUDIT.md", line: null, url: spec.url || "#" }];
    const theoremsHtml = theorems.map((th) => {
      const shortFile = String(th.file || "").split("/").pop();
      const loc = th.line ? `${shortFile}#L${th.line}` : shortFile;
      return `<a class="lc-theorem-chip mono" href="${esc(th.url)}" target="_blank" rel="noopener"><strong>${esc(th.name)}</strong> <span class="lc-dim">${esc(loc)}</span> ↗</a>`;
    }).join("");
    panel.innerHTML = `
      <div class="lc-ev-grid">
        <div class="lc-ev-kv lc-ev-wide">
          <span class="lc-ev-k">Pinned Percolator Lean 4 theorem lines (commit 54c7ebe)</span>
          <strong class="lc-ev-v">${esc(spec.title || "Percolator Lean Spec")}</strong>
          <p class="lc-ev-body">${esc(spec.summary || "")}</p>
          <div class="lc-theorem-list">${theoremsHtml}</div>
        </div>
        <div class="lc-ev-kv lc-ev-wide">
          <span class="lc-ev-k">What public on-chain data proves vs. does not prove</span>
          <p class="lc-ev-body">Public SPL Token balances and BPF program logs prove vault continuity, slot ordering, program identity, and logged transfer amount. They do not audit off-chain intent or compiler-to-bytes equivalence (see AUDIT.md). ${judged ? "Your verdict for this case is recorded below." : "Inspect any station above, then submit your verdict below."}</p>
        </div>
      </div>
    `;
  }

  function renderVerdictArea(c) {
    const actionsEl = $("lc-verdict-actions");
    const revealEl = $("lc-verdict-reveal");
    if (!actionsEl || !revealEl || !c) return;

    const existing = state.judgments[c.signature];
    if (!existing) {
      actionsEl.hidden = false;
      revealEl.hidden = true;
      actionsEl.querySelectorAll(".lc-verdict-btn").forEach((b) => {
        b.disabled = false;
      });
      return;
    }

    actionsEl.hidden = true;
    revealEl.hidden = false;

    const matched = existing.verdict === c.expectedVerdict;
    const inv = c.invariants || {};
    const pills = [
      { label: "Chain continuity", ok: inv.chainContinuous, detail: inv.chainContinuous ? "0 µUSDC gap" : `Gap ${inv.chainGapMicro} µUSDC` },
      { label: "Slot & time order", ok: inv.orderMonotonic, detail: inv.orderMonotonic ? "Forward" : "Out of order" },
      { label: "Verified program", ok: inv.programAllowed, detail: inv.programAllowed ? c.programName : (c.unknownPrograms?.length ? "Unlisted program" : "Role/program check") },
      {
        label: "Log ↔ delta proof",
        ok: inv.logDeltaMatched === true ? true : (inv.logDeltaMatched === false ? false : null),
        detail: inv.logDeltaMatched === true ? `${c.loggedAmountTag} exact match` : (inv.logDeltaMatched === false ? "Mismatch" : "Not logged"),
      },
    ];

    const pillsHtml = pills.map((p) => {
      const cls = p.ok === true ? "lc-pill-ok" : (p.ok === false ? "lc-pill-bad" : "lc-pill-neutral");
      const icon = p.ok === true ? "✓" : (p.ok === false ? "✕" : "•");
      return `<span class="lc-inv-pill ${cls}"><span aria-hidden="true">${icon}</span> <strong>${esc(p.label)}:</strong> ${esc(p.detail)}</span>`;
    }).join("");

    const ordered = getOrderedCases();
    const nextUnjudgedIdx = ordered.findIndex((item) => !state.judgments[item.signature]);

    revealEl.dataset.matched = matched ? "true" : "false";
    revealEl.innerHTML = `
      <div class="lc-reveal-head">
        <span class="lc-reveal-badge ${matched ? "is-match" : "is-diff"}">${matched ? "Verdict matches on-chain check" : "Different from automated invariant check"}</span>
        <span class="mono lc-reveal-call">You called: <strong>${esc(verdictLabel(existing.verdict))}</strong> · On-chain check: <strong>${esc(verdictLabel(c.expectedVerdict))}</strong></span>
      </div>
      <p class="lc-reveal-reason">${esc(c.verdictReason)}</p>
      <div class="lc-inv-list">${pillsHtml}</div>
      <div class="lc-proof-bar">
        <a class="btn btn-chip" href="${esc(c.explorerUrl)}" target="_blank" rel="noopener">Solana Explorer ↗</a>
        <a class="btn btn-chip" href="${esc(c.solscanUrl)}" target="_blank" rel="noopener">Solscan ↗</a>
        ${(Array.isArray(c.leanSpec?.theorems) && c.leanSpec.theorems.length
          ? c.leanSpec.theorems
          : [{ name: "Lean spec", file: c.leanSpec?.file || "", line: null, url: c.leanSpec?.url || "#" }]
        ).map((th) => {
          const shortFile = String(th.file || "").split("/").pop();
          const label = th.line ? `${th.name} (${shortFile}#L${th.line})` : th.name;
          return `<a class="btn btn-chip" href="${esc(th.url)}" target="_blank" rel="noopener">${esc(label)} ↗</a>`;
        }).join("")}
        <button class="btn btn-chip" type="button" id="lc-copy-sig-btn">Copy signature</button>
        ${nextUnjudgedIdx !== -1
          ? `<button class="btn btn-primary btn-chip" type="button" id="lc-next-unjudged-btn">Next unjudged case → <kbd>Enter</kbd></button>`
          : `<button class="btn btn-chip" type="button" id="lc-rejudge-btn">Change my call</button>`
        }
      </div>
    `;

    const copyBtn = $("lc-copy-sig-btn");
    if (copyBtn) {
      copyBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(c.signature);
          copyBtn.textContent = "Copied ✓";
        } catch {
          copyBtn.textContent = shortSig(c.signature, 6, 4);
        }
        setTimeout(() => { if (copyBtn) copyBtn.textContent = "Copy signature"; }, 1800);
      });
    }

    const nextBtn = $("lc-next-unjudged-btn");
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        if (sound) sound.playTick();
        state.selectedIdx = nextUnjudgedIdx;
        state.activeTab = "receipt";
        render();
      });
    }

    const rejudgeBtn = $("lc-rejudge-btn");
    if (rejudgeBtn) {
      rejudgeBtn.addEventListener("click", () => {
        delete state.judgments[c.signature];
        safeSaveJudgments(state.judgments);
        render();
      });
    }
  }

  function renderDebrief(stats) {
    const debriefEl = $("lc-debrief");
    if (!debriefEl) return;
    if (stats.total === 0 || stats.judged < stats.total) {
      debriefEl.hidden = true;
      return;
    }

    const netUsd = state.feed?.netDeltaSinceSnapshotUsd || "+0.000000";
    const shareText = `I just inspected ${stats.total} live Solana mainnet vault ${stats.total === 1 ? "move" : "moves"} on Percolator Watch (${stats.correct}/${stats.total} matched on-chain invariants, net vault change ${fmtUsdGrouped(netUsd)} USDC). Read-only, no wallet:\nhttps://beautyofhelin.github.io/percolator-watch/#live-cases`;
    const xUrl = `https://x.com/intent/post?text=${encodeURIComponent(shareText)}`;

    debriefEl.hidden = false;
    debriefEl.innerHTML = `
      <div class="lc-debrief-copy">
        <strong>All ${stats.total} live ${stats.total === 1 ? "case" : "cases"} inspected!</strong>
        <span>Matched on-chain invariants on <strong class="mono">${stats.correct}/${stats.total}</strong> real moves · Stations checked: <strong class="mono">${stats.totalChecks}/${stats.total * 4}</strong> · Net vault flow: <strong class="mono">${esc(fmtUsdGrouped(netUsd))} USDC</strong>.</span>
      </div>
      <div class="lc-debrief-actions">
        <a class="btn btn-primary btn-chip" href="${esc(xUrl)}" target="_blank" rel="noopener">Share Live Watch to X</a>
        <button class="btn btn-chip btn-ghost" type="button" id="lc-reset-all-btn">Reset calls</button>
      </div>
    `;

    const resetBtn = $("lc-reset-all-btn");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        state.judgments = {};
        safeSaveJudgments(state.judgments);
        render();
      });
    }
  }

  function render() {
    const feedStatus = evaluateFeedStatus(state.feed, Date.now());
    updateGlobalBadges(feedStatus);

    const statusDot = $("lc-status-dot");
    const statusLabel = $("lc-status-label");
    const lastCheckedEl = $("lc-last-checked");
    const reconciledEl = $("lc-reconciled-summary");
    const progressEl = $("lc-progress-pill");
    const bannerEl = $("lc-alert-banner");
    const emptyEl = $("lc-empty-state");
    const workspaceEl = $("lc-workspace");

    if (statusDot) statusDot.dataset.state = feedStatus.state;
    if (statusLabel) {
      const labelMap = {
        ok: "LIVE MAINNET FEED",
        empty: "LIVE FEED · UP TO DATE",
        stale: "FEED STALE",
        error: "FEED UNAVAILABLE",
      };
      statusLabel.textContent = labelMap[feedStatus.state] || "LIVE FEED";
    }

    if (lastCheckedEl) {
      lastCheckedEl.textContent = feedStatus.lastCheckedUtc
        ? `Last checked ${feedStatus.ageLabel} (${fmtUtcShort(feedStatus.lastCheckedUtc)})`
        : "Last checked: unavailable";
    }

    const stats = countStats();
    if (progressEl) {
      progressEl.textContent = stats.total > 0
        ? `Judged ${stats.judged} / ${stats.total} live ${stats.total === 1 ? "case" : "cases"}`
        : "0 live cases";
    }

    if (reconciledEl && state.feed) {
      const snapUsd = fmtUsdGrouped(state.feed.snapshotAnchor?.balanceUsd || "0.000000");
      const liveUsd = fmtUsdGrouped(state.feed.liveBalanceUsd || "0.000000");
      const deltaUsd = fmtUsdGrouped(state.feed.netDeltaSinceSnapshotUsd || "0.000000");
      reconciledEl.textContent = `Snapshot ${snapUsd} → Feed ${liveUsd} (${deltaUsd}) · ${state.feed.reconciledToLive ? "Exact micro-USDC match" : "Reconciliation pending"}`;
    } else if (reconciledEl) {
      reconciledEl.textContent = "Snapshot reconciliation unavailable while feed is offline.";
    }

    const alerts = [];
    if (feedStatus.state === "error") {
      alerts.push({ kind: "error", text: feedStatus.message });
    } else if (feedStatus.isStale) {
      alerts.push({
        kind: "stale",
        text: `Feed staleness warning: the automated 15-minute mainnet sync last ran ${feedStatus.ageLabel}. Existing cases below are still real Solana transactions, and you can verify the latest vault state directly on Solana Explorer.`,
      });
    }
    if (
      state.feed &&
      state.liveRpcBalanceMicro !== null &&
      String(state.liveRpcBalanceMicro) !== String(state.feed.liveBalanceMicro)
    ) {
      const rpcUsd = fmtUsdGrouped(fmtMicroUsd(state.liveRpcBalanceMicro));
      alerts.push({
        kind: "info",
        text: `New on-chain move detected by live RPC (${rpcUsd} USDC vs feed ${fmtUsdGrouped(state.feed.liveBalanceUsd)} USDC). It will appear as a playable live case on the next 15-minute sync.`,
      });
    }
    if (!state.storageAvailable) {
      alerts.push({
        kind: "info",
        text: "Browser storage is disabled — your Live Case judgments work normally for this session but won't persist after reload.",
      });
    }

    if (bannerEl) {
      if (alerts.length === 0) {
        bannerEl.hidden = true;
        bannerEl.innerHTML = "";
      } else {
        bannerEl.hidden = false;
        bannerEl.innerHTML = alerts.map((a) => `<div class="lc-alert lc-alert-${a.kind}" role="status">${esc(a.text)}</div>`).join("");
      }
    }

    const ordered = getOrderedCases();
    if (feedStatus.state === "error" || ordered.length === 0) {
      if (workspaceEl) workspaceEl.hidden = true;
      const sp = $("lc-sparkline-wrap");
      if (sp) { sp.hidden = true; sp.innerHTML = ""; }
      if (emptyEl) {
        emptyEl.hidden = false;
        const vaultAddr = state.round?.vault || state.feed?.vault || "5fiD8HZDYPCJAzj3uZ4Hqnt4GDV2fGYn4m52GQCj23zz";
        const isErr = feedStatus.state === "error";
        emptyEl.innerHTML = `
          <h3>${isErr ? "Live vault feed is temporarily unavailable" : "No new vault moves since the last snapshot"}</h3>
          <p>${esc(feedStatus.message)}</p>
          <div class="lc-empty-actions">
            ${isErr ? '<button class="btn btn-primary btn-chip" type="button" id="lc-retry-feed-btn">Retry loading feed</button>' : ""}
            <a class="btn btn-chip" href="https://explorer.solana.com/address/${esc(vaultAddr)}" target="_blank" rel="noopener">Inspect vault on Solana Explorer ↗</a>
            <a class="btn btn-chip" href="https://solscan.io/account/${esc(vaultAddr)}" target="_blank" rel="noopener">Inspect on Solscan ↗</a>
          </div>
        `;
        const retryBtn = $("lc-retry-feed-btn");
        if (retryBtn && onReloadFeed) {
          retryBtn.addEventListener("click", async () => {
            retryBtn.disabled = true;
            retryBtn.textContent = "Reloading…";
            const fresh = await onReloadFeed();
            state.feed = fresh;
            render();
          });
        }
      }
      renderDebrief(stats);
      return;
    }

    if (emptyEl) emptyEl.hidden = true;
    if (workspaceEl) workspaceEl.hidden = false;

    renderSparkline();

    const queueEl = $("lc-queue-list");
    const selected = getSelectedCase();
    if (queueEl) {
      queueEl.innerHTML = ordered.map((c, idx) => {
        const j = state.judgments[c.signature];
        const isSelected = idx === state.selectedIdx;
        const badgeCls = j ? (j.verdict === c.expectedVerdict ? "lc-q-ok" : "lc-q-diff") : "lc-q-new";
        const badgeTxt = j ? (j.verdict === c.expectedVerdict ? "VERIFIED ✓" : "REVIEWED") : "NEW";
        return `
          <button type="button" class="lc-queue-item ${isSelected ? "is-selected" : ""}" data-idx="${idx}" aria-current="${isSelected ? "true" : "false"}">
            <div class="lc-q-top">
              <span class="mono lc-q-num">Case #${esc(c.caseNumber)}</span>
              <span class="lc-q-badge ${badgeCls}">${badgeTxt}</span>
            </div>
            <div class="lc-q-mid">
              <strong class="lc-q-type">${esc(c.type)}</strong>
              <span class="mono lc-q-delta ${c.direction === "in" ? "lc-in" : "lc-out"}">${esc(fmtUsdGrouped(c.deltaUsd))}</span>
            </div>
            <div class="lc-q-bot mono">
              <span>${esc(fmtUtcShort(c.utc))}</span>
              <span>${esc(c.programName)}</span>
            </div>
          </button>
        `;
      }).join("");

      queueEl.querySelectorAll(".lc-queue-item").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (sound) sound.playTick();
          state.selectedIdx = Number(btn.dataset.idx);
          state.activeTab = "receipt";
          render();
        });
      });
    }

    if (selected) {
      const catEl = $("lc-case-cat");
      const titleEl = $("lc-case-title");
      const metaEl = $("lc-case-meta");
      const deltaEl = $("lc-case-delta");

      if (catEl) {
        catEl.textContent = `LIVE CASE #${selected.caseNumber} · ${categoryBadgeText(selected)}`;
        catEl.dataset.dir = selected.direction;
      }
      if (titleEl) titleEl.textContent = selected.type;
      if (metaEl) metaEl.textContent = `Slot #${Number(selected.slot).toLocaleString("en-US")} · ${fmtUtcShort(selected.utc)} · ${selected.programName}`;
      if (deltaEl) {
        deltaEl.textContent = `${fmtUsdGrouped(selected.deltaUsd)} USDC`;
        deltaEl.className = "lc-case-delta mono " + (selected.direction === "in" ? "lc-in" : "lc-out");
      }

      renderEvidencePanel(selected);
      renderVerdictArea(selected);
    }

    const orderBtn = $("lc-sort-btn");
    if (orderBtn) {
      orderBtn.textContent = state.newestFirst ? "Order: Newest first" : "Order: Oldest first";
    }

    renderDebrief(stats);
  }

  function submitVerdict(verdict) {
    const c = getSelectedCase();
    if (!c) return;
    state.judgments[c.signature] = {
      verdict,
      inspectedCount: Math.max(1, getInspectedCount(c.signature)),
      at: new Date().toISOString(),
    };
    safeSaveJudgments(state.judgments);
    if (sound) {
      if (verdict === c.expectedVerdict) sound.playCorrect();
      else sound.playWrong();
    }
    render();
  }

  root.querySelectorAll(".lc-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (sound) sound.playTick();
      state.activeTab = btn.dataset.tab;
      const c = getSelectedCase();
      if (c) renderEvidencePanel(c);
    });
  });

  root.querySelectorAll(".lc-verdict-btn").forEach((btn) => {
    btn.addEventListener("click", () => submitVerdict(btn.dataset.verdict));
  });

  const sortBtn = $("lc-sort-btn");
  if (sortBtn) {
    sortBtn.addEventListener("click", () => {
      if (sound) sound.playTick();
      state.newestFirst = !state.newestFirst;
      state.selectedIdx = 0;
      render();
    });
  }

  const refreshBtn = $("lc-refresh-btn");
  if (refreshBtn && onReloadFeed) {
    let refreshResetTimer = null;
    refreshBtn.addEventListener("click", async () => {
      if (sound) sound.playTick();
      if (refreshResetTimer) {
        clearTimeout(refreshResetTimer);
        refreshResetTimer = null;
      }
      refreshBtn.disabled = true;
      refreshBtn.textContent = "Checking…";
      const fresh = await onReloadFeed();
      if (fresh) {
        state.feed = fresh;
        refreshBtn.textContent = "Up to date";
      } else {
        refreshBtn.textContent = "Retry failed";
      }
      refreshBtn.disabled = false;
      render();
      refreshResetTimer = setTimeout(() => {
        refreshBtn.textContent = "Refresh feed";
        refreshResetTimer = null;
      }, fresh ? 1200 : 1800);
    });
  }

  // Global keyboard handler when Live Cases is visible in viewport and Night Guard shift is not active
  window.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const dialog = document.getElementById("howto-dialog");
    if (dialog && dialog.open) return;

    const guardActive = document.getElementById("guard-active");
    if (guardActive && !guardActive.hidden) return;

    const replayCanvas = document.getElementById("replay-canvas");
    if (replayCanvas && document.activeElement === replayCanvas) return;

    const focusedInside = root.contains(document.activeElement);
    if (!focusedInside && !isSectionInViewport(root)) return;

    const ordered = getOrderedCases();
    if (ordered.length === 0) return;

    const k = e.key.toLowerCase();
    if (k === "q") { e.preventDefault(); state.activeTab = "receipt"; renderEvidencePanel(getSelectedCase()); }
    else if (k === "w") { e.preventDefault(); state.activeTab = "program"; renderEvidencePanel(getSelectedCase()); }
    else if (k === "e") { e.preventDefault(); state.activeTab = "chain"; renderEvidencePanel(getSelectedCase()); }
    else if (k === "r") { e.preventDefault(); state.activeTab = "lean"; renderEvidencePanel(getSelectedCase()); }
    else if (k === "1" || k === "2" || k === "3") {
      const c = getSelectedCase();
      if (c && !state.judgments[c.signature]) {
        e.preventDefault();
        submitVerdict(k === "1" ? "normal" : k === "2" ? "suspicious" : "unknown");
      }
    } else if (e.key === "Enter" && !e.repeat) {
      const c = getSelectedCase();
      const insideActiveControl = (tag === "a" || tag === "button") && root.contains(e.target) && e.target.id !== "lc-next-unjudged-btn";
      if (c && state.judgments[c.signature] && !insideActiveControl) {
        const nextUnjudgedIdx = ordered.findIndex((item) => !state.judgments[item.signature]);
        if (nextUnjudgedIdx !== -1) {
          e.preventDefault();
          if (sound) sound.playTick();
          state.selectedIdx = nextUnjudgedIdx;
          state.activeTab = "receipt";
          render();
        }
      }
    } else if (e.key === "ArrowDown" || k === "j") {
      if (focusedInside || k === "j") {
        e.preventDefault();
        state.selectedIdx = (state.selectedIdx + 1) % ordered.length;
        state.activeTab = "receipt";
        render();
      }
    } else if (e.key === "ArrowUp" || k === "k") {
      if (focusedInside || k === "k") {
        e.preventDefault();
        state.selectedIdx = (state.selectedIdx - 1 + ordered.length) % ordered.length;
        state.activeTab = "receipt";
        render();
      }
    }
  });

  render();

  return {
    setFeed(nextFeed) {
      state.feed = nextFeed;
      render();
    },
    setLiveRpcBalance(micro) {
      state.liveRpcBalanceMicro = micro != null ? String(micro) : null;
      render();
    },
    render,
  };
}
