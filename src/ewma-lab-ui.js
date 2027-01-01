import {
  PRESETS,
  LEAN_COMMIT,
  leanUrl,
  runScenario,
  verifyLeanInvariants,
} from "./ewma-oracle.js";
import { formatE6 } from "./quote-of.js";

const PARAM_KEYS = [
  "maxMove",
  "maxFund",
  "decay",
  "tradeFee",
  "horizon",
  "imBps",
  "mmBps",
  "band",
  "maxDrift",
  "maxConf",
];

const PARAM_SPECS = [
  { key: "maxMove", label: "maxMove", unit: "bps", min: 2, max: 1000, step: 10, hint: "Max mark step per crank (half on dt=1)" },
  { key: "maxFund", label: "maxFund", unit: "bps/8h", min: 2, max: 1000, step: 10, hint: "8h funding cap (must be >= maxMove)" },
  { key: "decay", label: "decaySlots", unit: "slots", min: 1, max: 600, step: 5, hint: "Slots for market premium to fade to 0" },
  { key: "tradeFee", label: "tradeFee", unit: "bps", min: 1, max: 200, step: 1, hint: "Irrecoverable fee in EV <= 0 check" },
  { key: "horizon", label: "horizon", unit: "slots", min: 100, max: 30000, step: 100, hint: "Mark drift horizon in slots" },
  { key: "imBps", label: "IM", unit: "bps", min: 100, max: 5000, step: 50, hint: "Initial margin (bps)" },
  { key: "mmBps", label: "MM", unit: "bps", min: 50, max: 4000, step: 50, hint: "Maintenance margin (bps)" },
  { key: "band", label: "band", unit: "bps", min: 1, max: 1000, step: 1, hint: "After-hours drift band around lastLive" },
  { key: "maxDrift", label: "maxDrift", unit: "slots", min: 1, max: 1000, step: 10, hint: "Max outage slots before all cranks refuse" },
  { key: "maxConf", label: "maxConf", unit: "bps", min: 1, max: 1000, step: 5, hint: "Max Pyth confidence ratio (bps of price)" },
];

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtUsdSmart(e6) {
  const n = Number(e6) / 1e6;
  if (n === 0) return "$0.000000";
  if (n < 0.05) return formatE6(e6);
  if (n < 10) return "$" + n.toFixed(4);
  if (n < 1000) return "$" + n.toFixed(3);
  return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtAxisPrice(val) {
  if (val < 0.05) return "$" + val.toFixed(5);
  if (val < 10) return "$" + val.toFixed(3);
  return "$" + val.toFixed(2);
}

function parseHashState() {
  const h = window.location.hash || "";
  if (!h.startsWith("#ewma-lab")) return null;
  const qIdx = h.indexOf("?");
  if (qIdx < 0) return {};
  const sp = new URLSearchParams(h.slice(qIdx + 1));
  const out = {};
  if (sp.has("preset")) out.presetId = sp.get("preset");
  if (sp.has("step")) {
    const v = parseInt(sp.get("step"), 10);
    if (Number.isFinite(v) && v >= 0) out.step = v;
  }
  if (sp.has("empty")) out.empty = sp.get("empty") === "1";
  const params = {};
  for (const k of PARAM_KEYS) {
    if (sp.has(k)) {
      const n = Number(sp.get(k));
      if (Number.isFinite(n) && n >= 0) params[k] = n;
    }
  }
  if (Object.keys(params).length) out.params = params;
  return out;
}

function buildShareHash(state) {
  const sp = new URLSearchParams();
  sp.set("preset", state.presetId);
  if (state.selected > 0) sp.set("step", String(state.selected));
  if (state.emptyOverride) sp.set("empty", "1");
  const preset = PRESETS.find((p) => p.id === state.presetId) || PRESETS[0];
  for (const k of PARAM_KEYS) {
    if (state.params[k] !== preset.params[k]) {
      sp.set(k, String(state.params[k]));
    }
  }
  return `#ewma-lab?${sp.toString()}`;
}

function modeBadge(step) {
  if (step.isInit) return { cls: "el-badge-init", text: "INIT STATE" };
  if (step.mode === "live") return { cls: "el-badge-live", text: "ACCEPTED · LIVE" };
  if (step.mode === "empty-snap") return { cls: "el-badge-live", text: "ACCEPTED · EMPTY SNAP" };
  if (step.mode === "drift") return { cls: "el-badge-drift", text: "ACCEPTED · OUTAGE DRIFT" };
  const errName = step.result?.error?.name || "REFUSED";
  return { cls: "el-badge-refused", text: `REFUSED · ${errName}` };
}

function shortCallout(step) {
  if (step.isInit) return `Init ${fmtUsdSmart(step.mark)}`;
  const rc = step.result?.reasonCode;
  if (rc === "C1_REPEAT_GUARD") return "C-1 refused (drift == mark)";
  if (rc === "MAX_DRIFT_EXCEEDED") return "Refused (> maxDrift)";
  if (rc === "UNDER_A_PENNY") return "UnderAPenny #497 refused";
  if (rc === "QUOTE_FLOOR_ZERO") return "quoteOf -> 0 (#519 refused)";
  if (!step.ok) return `Refused (${step.result?.error?.name || "err"})`;
  if (step.mode === "drift") return `Drift -> ${fmtUsdSmart(step.mark)}`;
  if (step.result?.trace?.halfStep) return `Half-step -> ${fmtUsdSmart(step.mark)}`;
  return `Mark ${fmtUsdSmart(step.mark)}`;
}

function renderChartSvg(run, selectedIdx) {
  const steps = run.steps;
  const W = 760;
  const H = 286;
  const padL = 76;
  const padR = 24;
  const padT = 30;
  const padB = 36;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const vals = [];
  for (const s of steps) {
    vals.push(Number(s.mark) / 1e6, Number(s.lastLive) / 1e6);
    const mUsd = Number(s.mark) / 1e6;
    const bLo = Number(s.bandLo) / 1e6;
    const bHi = Number(s.bandHi) / 1e6;
    if (Math.abs(bHi - mUsd) <= Math.max(mUsd * 0.15, 0.005)) vals.push(bHi);
    if (Math.abs(bLo - mUsd) <= Math.max(mUsd * 0.15, 0.005)) vals.push(bLo);
    const fUsd = Number(s.feedPrice) / 1e6;
    if (fUsd > 0 || s.rawText) vals.push(fUsd);
  }
  let minY = Math.min(...vals);
  let maxY = Math.max(...vals);
  if (minY === maxY) {
    const pad = Math.max(minY * 0.02, 0.001);
    minY = Math.max(0, minY - pad);
    maxY = maxY + pad;
  } else {
    const span = maxY - minY;
    minY = Math.max(0, minY - span * 0.14);
    maxY = maxY + span * 0.14;
  }

  const xOf = (i) => padL + (steps.length <= 1 ? plotW / 2 : (i / (steps.length - 1)) * plotW);
  const yOf = (v) => padT + plotH - ((v - minY) / (maxY - minY)) * plotH;
  const clampY = (v) => Math.max(padT, Math.min(padT + plotH, yOf(v)));

  const gridLines = [];
  for (let t = 0; t <= 4; t++) {
    const frac = t / 4;
    const val = minY + (maxY - minY) * frac;
    const y = yOf(val);
    gridLines.push(
      `<line class="el-grid-line" x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" />`,
      `<text class="el-axis-label" x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end">${esc(fmtAxisPrice(val))}</text>`
    );
  }

  // Optional $0.01 penny floor reference line when in view
  let pennyLine = "";
  if (minY <= 0.01 && maxY >= 0.01 && maxY < 0.1) {
    const py = yOf(0.01);
    pennyLine = `
      <line class="el-penny-line" x1="${padL}" y1="${py.toFixed(1)}" x2="${W - padR}" y2="${py.toFixed(1)}" />
      <text class="el-penny-label" x="${W - padR - 4}" y="${(py - 5).toFixed(1)}" text-anchor="end">$0.01 penny floor (BPS_DEN)</text>
    `;
  }

  const topPts = steps.map((s, i) => `${xOf(i).toFixed(1)},${clampY(Number(s.bandHi) / 1e6).toFixed(1)}`);
  const botPts = steps
    .map((s, i) => `${xOf(i).toFixed(1)},${clampY(Number(s.bandLo) / 1e6).toFixed(1)}`)
    .reverse();
  const bandPoly = `<polygon class="el-band-area" points="${[...topPts, ...botPts].join(" ")}" />`;

  const feedPts = steps.map((s, i) => `${xOf(i).toFixed(1)},${clampY(Number(s.feedPrice) / 1e6).toFixed(1)}`).join(" ");
  const lastLivePts = steps.map((s, i) => `${xOf(i).toFixed(1)},${clampY(Number(s.lastLive) / 1e6).toFixed(1)}`).join(" ");
  const markPts = steps.map((s, i) => `${xOf(i).toFixed(1)},${clampY(Number(s.mark) / 1e6).toFixed(1)}`).join(" ");

  const selStep = steps[selectedIdx];
  const selX = xOf(selectedIdx);
  const guideLine = `<line class="el-guide-line" x1="${selX.toFixed(1)}" y1="${padT}" x2="${selX.toFixed(1)}" y2="${padT + plotH}" />`;

  // Floating callout pill at top of guide line
  const calloutText = shortCallout(selStep);
  const pillW = Math.min(240, Math.max(100, calloutText.length * 7.2 + 18));
  const pillX = Math.max(padL, Math.min(W - padR - pillW, selX - pillW / 2));
  const calloutCls = !selStep.ok ? "is-refused" : selStep.mode === "drift" ? "is-drift" : "is-live";
  const calloutSvg = `
    <g class="el-callout ${calloutCls}">
      <rect x="${pillX.toFixed(1)}" y="4" width="${pillW.toFixed(1)}" height="20" rx="5" />
      <text x="${(pillX + pillW / 2).toFixed(1)}" y="17.5" text-anchor="middle">${esc(calloutText)}</text>
    </g>
  `;

  const nodes = [];
  const colW = Math.max(24, plotW / Math.max(steps.length, 1));
  steps.forEach((s, i) => {
    const x = xOf(i);
    const yMark = clampY(Number(s.mark) / 1e6);
    const yFeed = clampY(Number(s.feedPrice) / 1e6);
    const isSel = i === selectedIdx;

    if (steps.length <= 14 || i % 2 === 0 || i === steps.length - 1 || isSel) {
      nodes.push(
        `<text class="el-axis-label${isSel ? " is-active" : ""}" x="${x.toFixed(1)}" y="${H - 12}" text-anchor="middle">${s.isInit ? "Init" : "#" + i}</text>`
      );
    }

    nodes.push(
      `<circle class="el-feed-dot${s.fresh ? "" : " is-stale"}" cx="${x.toFixed(1)}" cy="${yFeed.toFixed(1)}" r="${isSel ? 4.5 : 3}" />`
    );

    if (!s.ok) {
      const r = isSel ? 6 : 4.5;
      nodes.push(
        `<g class="el-refused-mark${isSel ? " is-selected" : ""}">
          <line x1="${(x - r).toFixed(1)}" y1="${(yMark - r).toFixed(1)}" x2="${(x + r).toFixed(1)}" y2="${(yMark + r).toFixed(1)}" />
          <line x1="${(x + r).toFixed(1)}" y1="${(yMark - r).toFixed(1)}" x2="${(x - r).toFixed(1)}" y2="${(yMark + r).toFixed(1)}" />
        </g>`
      );
    } else {
      const dotCls = s.mode === "drift" ? "el-mark-dot is-drift" : "el-mark-dot";
      nodes.push(
        `<circle class="${dotCls}${isSel ? " is-selected" : ""}" cx="${x.toFixed(1)}" cy="${yMark.toFixed(1)}" r="${isSel ? 6.5 : 4.5}" />`
      );
    }

    const hx = Math.max(padL - 8, x - colW / 2);
    nodes.push(
      `<rect class="el-hit" data-step="${i}" x="${hx.toFixed(1)}" y="${padT}" width="${colW.toFixed(1)}" height="${plotH}" tabindex="0" role="button" aria-label="Inspect ${s.isInit ? "Init state" : "crank " + i} at slot ${s.slot}" />`
    );
  });

  return `
    <svg class="el-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="EWMA Oracle mark price, live feed, lastLive anchor, and after-hours drift band over crank steps">
      ${gridLines.join("")}
      ${pennyLine}
      ${bandPoly}
      <polyline class="el-feed-line" points="${feedPts}" />
      <polyline class="el-lastlive-line" points="${lastLivePts}" />
      <polyline class="el-mark-line" points="${markPts}" />
      ${guideLine}
      ${nodes.join("")}
      ${calloutSvg}
    </svg>
  `;
}

function renderStepPills(steps, selectedIdx) {
  return `
    <div class="el-step-strip" role="group" aria-label="Jump to crank step">
      ${steps
        .map((s, i) => {
          const stCls = s.isInit
            ? "is-init"
            : !s.ok
              ? "is-refused"
              : s.mode === "drift"
                ? "is-drift"
                : "is-live";
          return `<button type="button" class="el-step-pill mono ${stCls}${i === selectedIdx ? " is-selected" : ""}" data-step-pill="${i}" aria-pressed="${i === selectedIdx}">${s.isInit ? "Init" : "#" + i}</button>`;
        })
        .join("")}
    </div>
  `;
}

function renderInvariantsBar(inv, totalCranks) {
  return `
    <details class="el-inv-fold">
      <summary class="el-inv-summary">
        <span class="el-badge ${inv.allPassed ? "el-badge-live" : "el-badge-refused"}">${inv.passedCount}/${inv.totalCount} LEAN INVARIANTS HELD</span>
        <span class="el-inv-hint">Verified across all ${totalCranks} cranks against <code class="mono">EwmaCrank.lean</code></span>
      </summary>
      <ul class="el-checks-list">
        ${inv.items
          .map(
            (it) => `
          <li class="el-check-row ${it.ok ? "is-pass" : "is-fail"}">
            <span class="el-check-icon" aria-hidden="true">${it.ok ? "✓" : "✕"}</span>
            <div class="el-check-body">
              <div class="el-check-top">
                <strong>${esc(it.name)}</strong>
                <a class="el-cite mono" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.cite)}</a>
              </div>
              <span class="el-check-detail">${esc(it.detail)}</span>
            </div>
          </li>
        `
          )
          .join("")}
      </ul>
    </details>
  `;
}

function renderTracePanel(step) {
  const badge = modeBadge(step);
  const res = step.result;
  const tr = res?.trace;

  const citeLink = res?.url
    ? `<a class="el-cite mono" href="${esc(res.url)}" target="_blank" rel="noopener">${esc(res.cite)}</a>`
    : `<a class="el-cite mono" href="${esc(leanUrl("Percolator/Oracle/Impl/EwmaInitPlan.lean", 38, 55))}" target="_blank" rel="noopener">EwmaInitPlan.lean:38-55</a>`;

  const feedLabel = step.rawText
    ? `$${esc(step.rawText)} (raw)`
    : fmtUsdSmart(step.feedPrice);

  const cells = [
    { k: "Slot", v: `${step.slot.toString()}${tr?.since != null ? ` (+${tr.since})` : ""}` },
    { k: "Mark price", v: `${fmtUsdSmart(step.mark)} (${step.mark.toString()} E6)` },
    { k: "Feed input", v: `${feedLabel} · ${step.fresh ? "fresh" : "stale"} · conf ${step.confBps} bps` },
    { k: "lastLive (near)", v: `${fmtUsdSmart(step.lastLive)} (slot ${step.liveSlot})` },
    { k: "Drift band", v: `[${fmtUsdSmart(step.bandLo)}, ${fmtUsdSmart(step.bandHi)}]` },
    {
      k: "Allowed step",
      v: tr?.allowed != null
        ? `${fmtUsdSmart(tr.allowed)} (${tr.stepBps} bps${tr.halfStep ? " · half-step dt=1" : ""})`
        : "—",
    },
    {
      k: "Premium at slot",
      v: `${step.premBps >= 0 ? "+" : ""}${step.premBps.toFixed(1)} bps${tr?.nudge != null ? ` → nudge ${tr.nudge} E6` : ""}`,
    },
    {
      k: "Confidence check",
      v: tr?.confLimit != null
        ? `${tr.confOk ? "OK" : "TOO WIDE"} (limit ${tr.confLimit} E6)`
        : "—",
    },
  ];

  const extraLink =
    res?.reasonCode === "QUOTE_FLOOR_ZERO"
      ? ` <a class="el-inline-link" href="#below-floor">See real tokens under $0.000001 ↑</a>`
      : "";

  return `
    <div class="el-trace-card">
      <div class="el-trace-head">
        <div class="el-trace-title-row">
          <span class="el-badge ${badge.cls}">${esc(badge.text)}</span>
          <strong class="mono">${step.isInit ? "Init state" : `Crank #${step.index}`}</strong>
        </div>
        ${citeLink}
      </div>
      <p class="el-trace-note">${esc(step.note)}${extraLink}</p>
      ${res && !res.ok && res.reason !== step.note ? `<p class="el-trace-reason">${esc(res.reason)}</p>` : ""}
      <dl class="el-trace-grid">
        ${cells
          .map(
            (c) => `<div class="el-kv"><dt>${esc(c.k)}</dt><dd class="mono">${esc(c.v)}</dd></div>`
          )
          .join("")}
      </dl>
    </div>
  `;
}

function renderInitPanel(run, params) {
  const ic = run.initCheck;
  const ev = ic.ev;
  const evPctClamped = Math.min(100, Number.isFinite(ev.ratioPct) ? ev.ratioPct : 100);
  const bandPct = ic.bandMaxBps > 0n ? Math.min(100, (Number(params.band) / Number(ic.bandMaxBps)) * 100) : 100;
  const bandOk = BigInt(params.band) > 0n && BigInt(params.band) <= ic.bandMaxBps;

  const controlsHtml = PARAM_SPECS.map((sp) => {
    const val = params[sp.key];
    return `
      <div class="el-param" title="${esc(sp.hint)}">
        <div class="el-param-top">
          <label class="el-param-name mono" for="el-num-${sp.key}">${esc(sp.label)}</label>
          <span class="el-param-input-wrap">
            <input class="el-param-num mono" id="el-num-${sp.key}" type="number" data-param-num="${sp.key}" min="${sp.min}" max="${sp.max}" step="${sp.step}" value="${val}" />
            <span class="el-param-unit mono">${esc(sp.unit)}</span>
          </span>
        </div>
        <input class="el-range" type="range" data-param="${sp.key}" min="${sp.min}" max="${sp.max}" step="${sp.step}" value="${val}" aria-label="${esc(sp.label)} (${esc(sp.unit)})" />
      </div>
    `;
  }).join("");

  const checksHtml = ic.checks
    .map(
      (c) => `
      <li class="el-check-row ${c.ok ? "is-pass" : "is-fail"}">
        <span class="el-check-icon" aria-hidden="true">${c.ok ? "✓" : "✕"}</span>
        <div class="el-check-body">
          <div class="el-check-top">
            <strong>${esc(c.label)}</strong>
            <a class="el-cite mono" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.cite)}</a>
          </div>
          <span class="el-check-detail mono">${esc(c.detail)}</span>
        </div>
      </li>
    `
    )
    .join("");

  return `
    <div class="el-init-card">
      <div class="el-init-head">
        <div>
          <p class="el-eyebrow-sm">INIT BIRTH-CHECK &amp; PARAMETER LAB</p>
          <h3 class="el-init-title">Test market parameters against <code class="mono">EwmaInitPlan.lean</code></h3>
        </div>
        <div class="el-init-actions">
          <button type="button" class="btn el-btn" id="el-stress-valid">Valid defaults</button>
          <button type="button" class="btn el-btn" id="el-stress-ev">Trip EV ≤ 0 (704)</button>
          <button type="button" class="btn el-btn" id="el-stress-band">Exceed band (103)</button>
          <span class="el-badge ${ic.ok ? "el-badge-live" : "el-badge-refused"}">${ic.ok ? "INIT ACCEPTED" : `REFUSED · ${esc(ic.error.name)} (${ic.error.code})`}</span>
        </div>
      </div>

      <div class="el-meters">
        <div class="el-meter-box">
          <div class="el-meter-top">
            <span>EV ≤ 0 fee budget (<code class="mono">evBudgetOkU64</code>)</span>
            <strong class="mono ${ev.ok ? "el-ok" : "el-bad"}">${Number.isFinite(ev.ratioPct) ? ev.ratioPct.toFixed(1) + "%" : "∞"}</strong>
          </div>
          <div class="el-meter-track"><div class="el-meter-fill ${ev.ok ? "is-ok" : "is-bad"}" style="width:${evPctClamped.toFixed(1)}%"></div></div>
          <p class="el-meter-sub mono">Max decay at this horizon: ${ev.maxAllowedDecay} slots · Min horizon: ${ev.minRequiredHorizon != null ? ev.minRequiredHorizon + " slots" : "impossible at this fee"}</p>
        </div>
        <div class="el-meter-box">
          <div class="el-meter-top">
            <span>After-hours band vs IM−MM cushion</span>
            <strong class="mono ${bandOk ? "el-ok" : "el-bad"}">${params.band} / ${ic.bandMaxBps} bps</strong>
          </div>
          <div class="el-meter-track"><div class="el-meter-fill ${bandOk ? "is-ok" : "is-bad"}" style="width:${bandPct.toFixed(1)}%"></div></div>
          <p class="el-meter-sub mono">band × (10000 + MM) ≤ (IM − MM) × 10000</p>
        </div>
      </div>

      <div class="el-params-grid">${controlsHtml}</div>

      <details class="el-checks-fold"${ic.ok ? "" : " open"}>
        <summary>All 7 Lean Init checks (${ic.checks.filter((c) => c.ok).length}/7 passing)</summary>
        <ul class="el-checks-list">${checksHtml}</ul>
      </details>
    </div>
  `;
}

export function initEwmaLab() {
  const stage = document.getElementById("el-stage");
  if (!stage) return;

  const state = {
    presetId: PRESETS[0].id,
    params: { ...PRESETS[0].params },
    selected: 1,
    emptyOverride: false,
    extraEvents: [],
    playing: false,
    timer: null,
    copyStatus: "",
  };

  function applyHash() {
    const h = parseHashState();
    if (!h) return;
    if (h.presetId) {
      const found = PRESETS.find((p) => p.id === h.presetId);
      if (found) {
        state.presetId = found.id;
        state.params = { ...found.params };
        state.extraEvents = [];
      }
    }
    if (h.params) state.params = { ...state.params, ...h.params };
    if (typeof h.empty === "boolean") state.emptyOverride = h.empty;
    if (typeof h.step === "number") state.selected = h.step;
  }

  applyHash();

  function stopPlay() {
    state.playing = false;
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
  }

  function currentPreset() {
    return PRESETS.find((p) => p.id === state.presetId) || PRESETS[0];
  }

  function render() {
    const preset = currentPreset();
    const run = runScenario(preset, state.params, state.extraEvents, {
      emptyOverride: state.emptyOverride,
    });
    const inv = verifyLeanInvariants(run);
    if (state.selected >= run.steps.length) state.selected = run.steps.length - 1;
    if (state.selected < 0) state.selected = 0;
    const step = run.steps[state.selected];

    const presetBtns = PRESETS.map(
      (p) => `
      <button type="button" class="el-preset-btn${p.id === preset.id ? " is-active" : ""}" data-preset="${esc(p.id)}" aria-pressed="${p.id === preset.id}">
        <span class="el-preset-tag">${esc(p.tag)}</span>
        <span class="el-preset-name">${esc(p.title)}</span>
      </button>
    `
    ).join("");

    const defaultFeedVal = step.rawText || (Number(step.feedPrice) / 1e6).toString();

    stage.innerHTML = `
      <div class="el-presets" role="group" aria-label="EWMA Oracle scenarios">${presetBtns}</div>

      <div class="el-summary-bar">
        <p class="el-scenario-summary">${esc(preset.summary)}</p>
        <div class="el-summary-stats mono">
          <span class="el-stat-pill">Accepted: <strong>${run.summary.acceptedCount}</strong></span>
          <span class="el-stat-pill is-drift">Drift: <strong>${run.summary.driftCount}</strong></span>
          <span class="el-stat-pill is-refused">Refused: <strong>${run.summary.refusedCount}</strong></span>
        </div>
      </div>

      <div class="el-main-grid">
        <div class="el-chart-card">
          <div class="el-chart-head">
            <div class="el-legend">
              <span class="el-leg-item"><i class="el-swatch el-sw-mark"></i>Mark</span>
              <span class="el-leg-item"><i class="el-swatch el-sw-feed"></i>Feed</span>
              <span class="el-leg-item"><i class="el-swatch el-sw-live"></i>lastLive</span>
              <span class="el-leg-item"><i class="el-swatch el-sw-band"></i>Drift band</span>
              <span class="el-leg-item"><i class="el-swatch el-sw-ref"></i>Refused</span>
            </div>
            <div class="el-transport">
              <button type="button" class="btn el-btn" id="el-prev" ${state.selected <= 0 ? "disabled" : ""}>← Prev</button>
              <button type="button" class="btn el-btn btn-primary" id="el-play">${state.playing ? "Pause" : "Play"}</button>
              <button type="button" class="btn el-btn" id="el-next" ${state.selected >= run.steps.length - 1 ? "disabled" : ""}>Next →</button>
              <button type="button" class="btn el-btn btn-ghost" id="el-reset">Reset</button>
            </div>
          </div>

          <div class="el-chart-wrap" id="el-chart-wrap" tabindex="0" aria-label="Use left and right arrow keys to step through cranks">
            ${renderChartSvg(run, state.selected)}
          </div>

          ${renderStepPills(run.steps, state.selected)}

          <div class="el-chart-foot">
            <label class="el-toggle">
              <input type="checkbox" id="el-empty-toggle" ${state.emptyOverride ? "checked" : ""} />
              <span>Empty market (instant snap, no outage drift)</span>
            </label>
            <div class="el-share-row">
              <button type="button" class="btn el-btn" id="el-copy-link">${state.copyStatus || "Copy share link"}</button>
            </div>
          </div>

          <form class="el-custom-form" id="el-custom-form">
            <span class="el-custom-title">Append custom crank:</span>
            <label class="el-field"><span>Δ slots</span><input class="el-input mono" type="number" name="dt" min="0" max="500" value="2" /></label>
            <label class="el-field"><span>Feed ($)</span><input class="el-input mono" type="text" name="price" value="${esc(defaultFeedVal)}" /></label>
            <label class="el-field"><span>Conf (bps)</span><input class="el-input mono" type="number" name="confBps" min="0" max="10000" value="15" /></label>
            <label class="el-field"><span>Prem (bps)</span><input class="el-input mono" type="number" name="premBps" min="-1000" max="1000" placeholder="keep" /></label>
            <label class="el-toggle el-fresh-toggle"><input type="checkbox" name="fresh" checked /><span>Fresh</span></label>
            <button type="submit" class="btn el-btn btn-primary">Run crank</button>
            ${state.extraEvents.length ? `<button type="button" class="btn el-btn btn-ghost" id="el-clear-custom">Clear (+${state.extraEvents.length})</button>` : ""}
          </form>
        </div>

        ${renderTracePanel(step)}
      </div>

      ${renderInvariantsBar(inv, run.summary.totalCranks)}

      ${renderInitPanel(run, state.params)}

      <p class="el-footnote">
        Exact <code class="mono">BigInt</code> port of <a href="${esc(leanUrl("Percolator/Oracle/Impl/Ewma.lean", 1, 246))}" target="_blank" rel="noopener">Ewma.lean</a>,
        <a href="${esc(leanUrl("Percolator/Oracle/Impl/EwmaInitPlan.lean", 1, 56))}" target="_blank" rel="noopener">EwmaInitPlan.lean</a>, and
        <a href="${esc(leanUrl("Percolator/Core/Impl/Funding.lean", 1, 40))}" target="_blank" rel="noopener">Funding.lean</a> at pinned commit <code class="mono">${LEAN_COMMIT.slice(0, 8)}</code>.
      </p>
    `;

    wireEvents(run);
  }

  function wireEvents(run) {
    stage.querySelectorAll(".el-preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        stopPlay();
        const found = PRESETS.find((p) => p.id === btn.dataset.preset);
        if (!found) return;
        state.presetId = found.id;
        state.params = { ...found.params };
        state.extraEvents = [];
        state.emptyOverride = Boolean(found.initial.empty);
        state.selected = 1;
        state.copyStatus = "";
        render();
      });
    });

    stage.querySelectorAll(".el-hit").forEach((el) => {
      const selectIt = () => {
        stopPlay();
        state.selected = Number(el.dataset.step);
        render();
      };
      el.addEventListener("click", selectIt);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectIt();
        }
      });
    });

    stage.querySelectorAll("[data-step-pill]").forEach((btn) => {
      btn.addEventListener("click", () => {
        stopPlay();
        state.selected = Number(btn.dataset.stepPill);
        render();
      });
    });

    const chartWrap = stage.querySelector("#el-chart-wrap");
    if (chartWrap) {
      chartWrap.addEventListener("keydown", (e) => {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          stopPlay();
          state.selected = Math.max(0, state.selected - 1);
          render();
          stage.querySelector("#el-chart-wrap")?.focus();
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          stopPlay();
          state.selected = Math.min(run.steps.length - 1, state.selected + 1);
          render();
          stage.querySelector("#el-chart-wrap")?.focus();
        }
      });
    }

    stage.querySelector("#el-prev")?.addEventListener("click", () => {
      stopPlay();
      state.selected = Math.max(0, state.selected - 1);
      render();
    });

    stage.querySelector("#el-next")?.addEventListener("click", () => {
      stopPlay();
      state.selected = Math.min(run.steps.length - 1, state.selected + 1);
      render();
    });

    stage.querySelector("#el-play")?.addEventListener("click", () => {
      if (state.playing) {
        stopPlay();
        render();
        return;
      }
      if (state.selected >= run.steps.length - 1) state.selected = 0;
      state.playing = true;
      render();
      state.timer = setInterval(() => {
        const cur = runScenario(currentPreset(), state.params, state.extraEvents, {
          emptyOverride: state.emptyOverride,
        });
        if (state.selected >= cur.steps.length - 1) {
          stopPlay();
          render();
          return;
        }
        state.selected += 1;
        render();
      }, 850);
    });

    stage.querySelector("#el-reset")?.addEventListener("click", () => {
      stopPlay();
      const preset = currentPreset();
      state.params = { ...preset.params };
      state.extraEvents = [];
      state.emptyOverride = Boolean(preset.initial.empty);
      state.selected = 1;
      state.copyStatus = "";
      render();
    });

    stage.querySelector("#el-empty-toggle")?.addEventListener("change", (e) => {
      stopPlay();