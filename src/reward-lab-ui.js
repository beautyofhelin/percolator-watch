import {
  PINNED_SHORT,
  CAP_RATE_THRESHOLD,
  leanUrl,
  formatBigInt,
  formatRateHuman,
  validateInitParams,
  computePotCap,
  initReward,
  fundVault,
  setMarketOver,
  warpToEndSlot,
  previewStartEpoch,
  startEpoch,
  submitBid,
  previewSettleEpoch,
  settleEpoch,
  claimQuote,
  claimAllSettled,
  getActiveEpoch,
  getUnallocatedQuote,
  getEpochShareSummary,
  evaluateAuditPromises,
  getVisiblePresets,
  getPresetById,
  WALKTHROUGH_STEPS,
} from "./reward-auction.js";

const STAGE_ID = "rl-stage";

function esc(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatCompact(n) {
  const v = typeof n === "bigint" ? n : BigInt(n);
  const abs = v < 0n ? -v : v;
  const sign = v < 0n ? "-" : "";
  if (abs >= 1_000_000_000_000n) return `${sign}${(Number(abs / 1_000_000_000n) / 1000).toFixed(2)}T`;
  if (abs >= 1_000_000_000n) return `${sign}${(Number(abs / 1_000_000n) / 1000).toFixed(2)}B`;
  if (abs >= 1_000_000n) return `${sign}${(Number(abs / 1_000n) / 1000).toFixed(2)}M`;
  if (abs >= 10_000n) return `${sign}${(Number(abs) / 1000).toFixed(1)}k`;
  return formatBigInt(v);
}

function leanRefLink(ref, labelOverride) {
  if (!ref) return "";
  const fileShort = ref.file.split("/").slice(-2).join("/");
  const lineTag = ref.lineEnd && ref.lineEnd !== ref.lineStart
    ? `L${ref.lineStart}-L${ref.lineEnd}`
    : `L${ref.lineStart}`;
  const text = labelOverride || `${fileShort}#${lineTag}`;
  return `<a class="rl-lean-link mono" href="${esc(leanUrl(ref.file, ref.lineStart, ref.lineEnd))}" target="_blank" rel="noopener">${esc(text)}</a>`;
}

function branchMeta(branch) {
  switch (branch) {
    case "cleared-capped-2x":
    case "cleared-overflow-cap":
      return { label: "2x CAP", cls: "rl-tag-amber" };
    case "cleared":
      return { label: "CLEARED", cls: "rl-tag-green" };
    case "hold":
      return { label: "HOLD", cls: "rl-tag-slate" };
    case "halved":
    case "halved-at-floor":
      return { label: "HALVED", cls: "rl-tag-red" };
    default:
      return { label: "OPEN", cls: "rl-tag-slate" };
  }
}

export function mountRewardLab() {
  const stage = document.getElementById(STAGE_ID);
  if (!stage) return;

  const visiblePresets = getVisiblePresets();
  const initialPreset = visiblePresets[0];

  const ui = {
    activePresetId: initialPreset.id,
    walkthroughOpen: true,
    walkthroughStep: 1,
    promiseFilter: "all",
    selectedBidder: "Alice",
    customBidder: "",
    bidAmount: "5000",
    fundAmount: "10000",
    selectedEpochId: null,
    configOpen: false,
    advancedOpen: false,
    demoIndex: -1,
    demoFrames: null,
    form: {
      epochSlots: initialPreset.params.epochSlots.toString(),
      minBatch: initialPreset.params.minBatch.toString(),
      rate: initialPreset.params.rate.toString(),
      minRate: initialPreset.params.minRate.toString(),
      initialVault: initialPreset.initialVault.toString(),
      over: initialPreset.over,
    },
    formErrors: [],
    state: initReward(initialPreset.params, {
      initialVault: initialPreset.initialVault,
      over: initialPreset.over,
      slot: 1000n,
    }).state,
  };

  function getEffectiveBidder() {
    const custom = ui.customBidder.trim();
    return custom || ui.selectedBidder || "Alice";
  }

  function loadPreset(presetId) {
    const preset = getPresetById(presetId);
    if (!preset) return;
    ui.activePresetId = preset.id;
    ui.form = {
      epochSlots: preset.params.epochSlots.toString(),
      minBatch: preset.params.minBatch.toString(),
      rate: preset.params.rate.toString(),
      minRate: preset.params.minRate.toString(),
      initialVault: preset.initialVault.toString(),
      over: preset.over,
    };
    ui.formErrors = [];
    ui.selectedEpochId = null;
    ui.walkthroughStep = 2;
    const init = initReward(preset.params, {
      initialVault: preset.initialVault,
      over: preset.over,
      slot: 1000n,
    });
    if (init.ok) {
      ui.state = init.state;
      const firstBid = preset.scriptedBids[0];
      if (firstBid) {
        ui.selectedBidder = firstBid.bidder;
        ui.customBidder = "";
        ui.bidAmount = firstBid.amount.toString();
      }
    }
    render();
  }

  function runWalkthroughStep(stepNum) {
    const preset = getPresetById(ui.activePresetId) || visiblePresets[0];
    if (stepNum === 1) {
      loadPreset("healthy-climb");
      ui.walkthroughStep = 2;
      render();
      return;
    }
    if (stepNum === 2) {
      if (getActiveEpoch(ui.state)) {
        ui.walkthroughStep = 3;
        render();
        return;
      }
      const res = startEpoch(ui.state);
      ui.state = res.state;
      if (res.ok) {
        ui.selectedEpochId = res.plan.epochId.toString();
        ui.walkthroughStep = 3;
      }
      render();
      return;
    }
    if (stepNum === 3) {
      let cur = ui.state;
      if (!getActiveEpoch(cur)) {
        cur = startEpoch(cur).state;
      }
      const bids = preset.scriptedBids && preset.scriptedBids.length > 0
        ? preset.scriptedBids
        : [{ bidder: "Alice", amount: 5000n }, { bidder: "Bob", amount: 4000n }];
      for (const b of bids) {
        cur = submitBid(cur, b).state;
      }
      ui.state = cur;
      ui.walkthroughStep = 4;
      render();
      return;
    }
    if (stepNum === 4) {
      let cur = ui.state;
      if (getActiveEpoch(cur)) {
        cur = warpToEndSlot(cur).state;
        const r = settleEpoch(cur);
        cur = r.state;
        if (r.ok && cur.epochs.length > 0) {
          ui.selectedEpochId = cur.epochs[cur.epochs.length - 1].epochId.toString();
        }
      }
      ui.state = cur;
      ui.walkthroughStep = 5;
      render();
      return;
    }
    if (stepNum === 5) {
      const r = claimAllSettled(ui.state);
      ui.state = r.state;
      ui.walkthroughStep = 1;
      render();
    }
  }

  function renderWalkthrough() {
    const stepObj = WALKTHROUGH_STEPS.find((s) => s.step === ui.walkthroughStep) || WALKTHROUGH_STEPS[0];
    const pills = WALKTHROUGH_STEPS.map((s) => {
      const active = s.step === ui.walkthroughStep ? " is-active" : "";
      const done = s.step < ui.walkthroughStep ? " is-done" : "";
      return `<button type="button" class="rl-wt-pill${active}${done}" data-wt-select="${s.step}" aria-pressed="${s.step === ui.walkthroughStep ? "true" : "false"}">${s.step}. ${esc(s.op)}</button>`;
    }).join("");

    return `
      <div class="rl-walkthrough">
        <div class="rl-wt-head">
          <div class="rl-wt-title-wrap">
            <span class="rl-eyebrow">HOW THIS AUCTION WORKS</span>
            <button type="button" class="btn btn-chip rl-wt-toggle" data-action="toggle-wt" aria-expanded="${ui.walkthroughOpen ? "true" : "false"}">
              ${ui.walkthroughOpen ? "Hide guide" : "Show 5-step guide"}
            </button>
          </div>
          <div class="rl-wt-pills" role="tablist" aria-label="Walkthrough steps">${pills}</div>
        </div>
        ${ui.walkthroughOpen ? `
          <div class="rl-wt-body">
            <div class="rl-wt-copy">
              <h3 class="rl-wt-step-title">${esc(stepObj.title)}</h3>
              <p class="rl-wt-desc">${esc(stepObj.body)} ${leanRefLink(stepObj.leanRef)}</p>
            </div>
            <div class="rl-wt-actions">
              <button type="button" class="btn btn-primary rl-wt-run" data-wt-run="${stepObj.step}">${esc(stepObj.actionLabel)}</button>
            </div>
          </div>
        ` : ""}
      </div>
    `;
  }

  function renderPresets() {
    const buttons = visiblePresets.map((p) => {
      const on = p.id === ui.activePresetId ? " is-on" : "";
      return `<button type="button" class="pill${on}" data-preset="${esc(p.id)}" title="${esc(p.shortDesc)}">${esc(p.label)}</button>`;
    }).join("");
    const current = visiblePresets.find((p) => p.id === ui.activePresetId);
    return `
      <div class="rl-preset-bar">
        <div class="rl-preset-row">
          <span class="rl-preset-label">Scenarios</span>
          <div class="pills rl-preset-pills">${buttons}</div>
        </div>
        ${current ? `<p class="rl-preset-desc">${esc(current.shortDesc)}${current.issueUrl ? ` <a href="${esc(current.issueUrl)}" target="_blank" rel="noopener">Issue #484</a>` : ""}</p>` : ""}
      </div>
    `;
  }

  function renderTelemetry() {
    const st = ui.state;
    const active = getActiveEpoch(st);
    const unalloc = getUnallocatedQuote(st);
    const openCount = st.epochs.reduce((acc, ep) => acc + (ep.settled ? ep.receipts.filter((r) => !r.claimed).length : 0), 0);

    const statusBadge = active
      ? `<span class="rl-status-pill rl-status-open">OPEN #${formatBigInt(active.epochId)}</span>`
      : st.epochs.length > 0
        ? `<span class="rl-status-pill rl-status-idle">IDLE · ${st.epochs.length} SETTLED</span>`
        : `<span class="rl-status-pill rl-status-idle">IDLE · READY</span>`;

    const slotSub = active
      ? `slot ${formatBigInt(st.market.slot)} / end ${formatBigInt(active.endSlot)}`
      : `slot ${formatBigInt(st.market.slot)} · ${st.market.over ? "market over" : "market live"}`;

    const potVal = active ? formatCompact(active.pot) : formatCompact(unalloc);
    const potSub = active
      ? `virtBids ${formatCompact(active.virtBids)}${active.dust ? " (dust)" : ""}`
      : `unallocated ready for next epoch`;

    return `
      <div class="rl-kpi-grid" aria-label="Reward program state">
        <div class="rl-kpi">
          <div class="rl-kpi-label">Epoch Status</div>
          <div class="rl-kpi-val">${statusBadge}</div>
          <div class="rl-kpi-sub mono">${esc(slotSub)}</div>
        </div>
        <div class="rl-kpi">
          <div class="rl-kpi-label">Quote Vault (held)</div>
          <div class="rl-kpi-val mono">${formatCompact(st.vault.held)}</div>
          <div class="rl-kpi-sub mono">unallocated ${formatCompact(unalloc)}</div>
        </div>
        <div class="rl-kpi">
          <div class="rl-kpi-label">Pending Claims</div>
          <div class="rl-kpi-val mono">${formatCompact(st.config.pendingClaims)}</div>
          <div class="rl-kpi-sub mono">${openCount} unclaimed receipt${openCount === 1 ? "" : "s"}</div>
        </div>
        <div class="rl-kpi">
          <div class="rl-kpi-label">Reserve Rate (E6)</div>
          <div class="rl-kpi-val mono rl-val-amber">${formatCompact(st.config.rate)}</div>
          <div class="rl-kpi-sub mono">${formatRateHuman(st.config.rate)} target/quote · min ${formatCompact(st.config.minRate)}</div>
        </div>
        <div class="rl-kpi">
          <div class="rl-kpi-label">${active ? "Active Pot / Reserve" : "Next Pot Pool"}</div>
          <div class="rl-kpi-val mono rl-val-green">${potVal}</div>
          <div class="rl-kpi-sub mono">${esc(potSub)}</div>
        </div>
        <div class="rl-kpi">
          <div class="rl-kpi-label">Target Escrow / Burned</div>
          <div class="rl-kpi-val mono">${formatCompact(st.vault.escrow)}</div>
          <div class="rl-kpi-sub mono">burned ${formatCompact(st.vault.totalBurned)} total</div>
        </div>
      </div>
    `;
  }

  function renderLifecycleConsole() {
    const st = ui.state;
    const active = getActiveEpoch(st);
    const openReceipts = st.epochs.flatMap((ep) =>
      ep.settled ? ep.receipts.filter((r) => !r.claimed).map((r) => ({ epochId: ep.epochId, ...r })) : []
    );

    const claimBanner = openReceipts.length > 0
      ? `
        <div class="rl-claim-banner">
          <div>
            <strong>${openReceipts.length} settled receipt${openReceipts.length === 1 ? "" : "s"} ready to claim</strong>
            <span class="mono rl-dim-text"> (pendingClaims = ${formatBigInt(st.config.pendingClaims)})</span>
          </div>
          <button type="button" class="btn btn-primary" data-action="claim-all">Claim All Quote</button>
        </div>
      `
      : "";

    if (!active) {
      const preview = previewStartEpoch(st);
      const previewHtml = preview.ok
        ? `
          <div class="rl-preview-box rl-preview-ok">
            <div class="rl-preview-head">
              <span>StartEpoch Preview · Epoch #${formatBigInt(preview.plan.epochId)}</span>
              ${preview.plan.dust ? '<span class="rl-tag rl-tag-amber">DUST · NO RESERVE</span>' : ""}
              ${preview.plan.cappedByMaxVirt ? '<span class="rl-tag rl-tag-amber">CAPPED BY MAX_VIRT_BIDS</span>' : ""}
            </div>
            <div class="rl-preview-grid mono">
              <div><span>total</span><strong>${formatBigInt(preview.plan.total)}</strong></div>
              <div><span>pot</span><strong>${formatBigInt(preview.plan.pot)}</strong></div>
              <div><span>virtBids</span><strong>${formatBigInt(preview.plan.virtBids)}</strong></div>
              <div><span>endSlot</span><strong>${formatBigInt(preview.plan.endSlot)}</strong></div>
            </div>
          </div>
        `
        : `
          <div class="rl-preview-box rl-preview-err">
            <div class="rl-preview-head">
              <span>StartEpoch Blocked · ${esc(preview.err.code)}</span>
              ${leanRefLink(preview.leanRef)}
            </div>
            <p class="rl-preview-msg">${esc(preview.message)}</p>
          </div>
        `;

      return `
        <div class="rl-card">
          <div class="rl-card-head">
            <h3>Epoch Console · Phase 1: Fund &amp; Start</h3>
            ${leanRefLink({ file: "Percolator/Reward/Impl/StartEpoch.lean", lineStart: 65, lineEnd: 76 }, "StartEpoch.lean")}
          </div>
          ${claimBanner}
          <div class="rl-fund-bar">
            <label class="rl-inline-field">
              <span>Fund quoteVault</span>
              <input class="rl-input mono" type="text" inputmode="numeric" id="rl-fund-input" value="${esc(ui.fundAmount)}" aria-label="Quote atoms to deposit">
            </label>
            <div class="rl-btn-row">
              <button type="button" class="btn" data-action="fund-custom">+ Deposit</button>
              <button type="button" class="btn btn-chip" data-fund-quick="1000">+1k</button>
              <button type="button" class="btn btn-chip" data-fund-quick="10000">+10k</button>
              <button type="button" class="btn btn-chip" data-fund-quick="100000">+100k</button>
            </div>
          </div>
          <label class="rl-check-row">
            <input type="checkbox" id="rl-over-toggle" ${st.market.over ? "checked" : ""}>
            <span>Market is over (<code class="mono">MarketRead.over = true</code>) — allows dust sweep below <code class="mono">minBatch</code></span>
          </label>
          ${previewHtml}
          <div class="rl-primary-actions">
            <button type="button" class="btn btn-primary btn-lg" data-action="start-epoch">
              ${preview.ok ? `Start Epoch #${formatBigInt(preview.plan.epochId)}` : "Attempt StartEpoch (observe Lean guard)"}
            </button>
            <button type="button" class="btn" data-action="run-full-epoch" title="Start, place preset bids, and settle in one click">
              Auto-run 1 full epoch
            </button>
          </div>
        </div>
      `;
    }

    const settlePrev = previewSettleEpoch(st, active.endSlot);
    const bidders = ["Alice", "Bob", "Carol", "Dave"];
    const bidderPills = bidders.map((b) =>
      `<button type="button" class="pill${!ui.customBidder.trim() && ui.selectedBidder === b ? " is-on" : ""}" data-bidder="${b}">${b}</button>`
    ).join("");

    const baseReserve = active.virtBids > 0n ? active.virtBids : 100n;
    const q20 = baseReserve / 5n > 0n ? baseReserve / 5n : 1n;
    const q50 = baseReserve / 2n > 0n ? baseReserve / 2n : 1n;
    const q100 = baseReserve;
    const q250 = (baseReserve * 5n) / 2n;

    const settleMeta = settlePrev.ok ? branchMeta(settlePrev.plan.rateInfo.branch) : { label: "ERR", cls: "rl-tag-red" };
    const soldPct = settlePrev.ok && active.pot > 0n
      ? Number((settlePrev.plan.paid * 1000n) / active.pot) / 10
      : 0;

    return `
      <div class="rl-card">
        <div class="rl-card-head">
          <h3>Epoch #${formatBigInt(active.epochId)} Open · Phase 2: Bid &amp; Settle</h3>
          ${leanRefLink({ file: "Percolator/Reward/Impl/SubmitBid.lean", lineStart: 76, lineEnd: 81 }, "SubmitBid.lean")}
        </div>
        ${claimBanner}
        <div class="rl-bidder-section">
          <div class="rl-bidder-row">
            <span class="rl-field-label">Bidder</span>
            <div class="pills">${bidderPills}</div>
            <input class="rl-input rl-bidder-custom" type="text" id="rl-custom-bidder" value="${esc(ui.customBidder)}" placeholder="or custom name…" aria-label="Custom bidder name">
          </div>
          <div class="rl-bid-inputs">
            <label class="rl-inline-field">
              <span>Target token bid for <strong>${esc(getEffectiveBidder())}</strong> (atoms)</span>
              <input class="rl-input mono" type="text" inputmode="numeric" id="rl-bid-input" value="${esc(ui.bidAmount)}" aria-label="Target token bid amount">
            </label>
            <button type="button" class="btn btn-primary" data-action="submit-bid">Submit Bid</button>
          </div>
          <div class="rl-quick-bids">
            <span class="rl-dim-text">Quick sizes vs reserve:</span>
            <button type="button" class="btn btn-chip mono" data-bid-quick="${q20.toString()}">0.2x (${formatCompact(q20)})</button>
            <button type="button" class="btn btn-chip mono" data-bid-quick="${q50.toString()}">0.5x (${formatCompact(q50)})</button>
            <button type="button" class="btn btn-chip mono" data-bid-quick="${q100.toString()}">1x (${formatCompact(q100)})</button>
            <button type="button" class="btn btn-chip mono" data-bid-quick="${q250.toString()}">2.5x (${formatCompact(q250)})</button>
          </div>
        </div>

        ${settlePrev.ok ? `
          <div class="rl-preview-box rl-preview-settle">
            <div class="rl-preview-head">
              <span>If Settled at endSlot (${formatBigInt(active.endSlot)})</span>
              <span class="rl-tag ${settleMeta.cls}">${settleMeta.label}</span>
            </div>
            <div class="rl-preview-grid mono">
              <div><span>totalBids</span><strong>${formatBigInt(active.totalBids)}</strong></div>
              <div><span>paid (${soldPct.toFixed(1)}%)</span><strong>${formatBigInt(settlePrev.plan.paid)}</strong></div>
              <div><span>unsold</span><strong>${formatBigInt(settlePrev.plan.unsold)}</strong></div>
              <div><span>nextRate</span><strong>${formatBigInt(settlePrev.plan.rate)}</strong></div>
            </div>
            <p class="rl-preview-msg">${esc(settlePrev.plan.rateInfo.branchLabel)}</p>
          </div>
        ` : ""}

        <div class="rl-primary-actions">
          <button type="button" class="btn btn-primary btn-lg" data-action="warp-and-settle">
            Warp to endSlot &amp; SettleEpoch
          </button>
          <button type="button" class="btn" data-action="try-early-settle" title="Call SettleEpoch while slot < endSlot to verify RErr.epochNotEnded">
            Test early settle
          </button>
        </div>
      </div>
    `;
  }

  function renderClearingCurve() {
    const st = ui.state;
    const active = getActiveEpoch(st);
    const preview = active ? null : previewStartEpoch(st);
    const pot = active ? active.pot : (preview && preview.ok ? preview.plan.pot : 0n);
    const virt = active ? active.virtBids : (preview && preview.ok ? preview.plan.virtBids : 0n);
    const dust = active ? active.dust : (preview && preview.ok ? preview.plan.dust : false);
    const currentBids = active ? active.totalBids : 0n;

    if (pot <= 0n) {
      return `
        <div class="rl-card rl-curve-card">
          <div class="rl-card-head">
            <h3>Clearing Curve · <span class="mono">paid(B) = floor(pot · B / (B + virtBids))</span></h3>
          </div>
          <p class="rl-empty-note">Deposit at least <code class="mono">minBatch</code> quote atoms (or mark the market over) to preview the clearing curve.</p>
        </div>
      `;
    }

    const W = 520;
    const H = 176;
    const padL = 46;
    const padR = 16;
    const padT = 18;
    const padB = 28;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    const quarter = virt / 4n + ((virt % 4n) + 3n) / 4n;
    const maxB = dust
      ? (currentBids > 10n ? currentBids * 2n : 20n)
      : (() => {
          const base = virt > 0n ? (virt * 5n) / 2n : 100n;
          const withCur = (currentBids * 5n) / 4n;
          return withCur > base ? withCur : base;
        })();

    const xOf = (b) => {
      if (maxB <= 0n) return padL;
      const frac = Number((b * 1000n) / maxB) / 1000;
      return padL + Math.max(0, Math.min(1, frac)) * innerW;
    };
    const yOf = (p) => {
      const frac = Number((p * 1000n) / pot) / 1000;
      return padT + innerH - Math.max(0, Math.min(1, frac)) * innerH;
    };

    const pts = [];
    const steps = 40;
    for (let i = 0; i <= steps; i++) {
      const b = (maxB * BigInt(i)) / BigInt(steps);
      const p = b === 0n ? 0n : (pot * b) / (b + virt);
      pts.push(`${xOf(b).toFixed(1)},${yOf(p).toFixed(1)}`);
    }

    const curPaid = currentBids === 0n ? 0n : (pot * currentBids) / (currentBids + virt);
    const curX = xOf(currentBids);
    const curY = yOf(curPaid);

    let bandsHtml = "";
    if (!dust && virt > 0n) {
      const xQ = xOf(quarter);
      const xV = xOf(virt);
      const x2V = xOf(virt * 2n);
      bandsHtml = `
        <rect class="rl-zone-halve" x="${padL}" y="${padT}" width="${Math.max(0, xQ - padL).toFixed(1)}" height="${innerH}"></rect>
        <rect class="rl-zone-hold" x="${xQ.toFixed(1)}" y="${padT}" width="${Math.max(0, xV - xQ).toFixed(1)}" height="${innerH}"></rect>
        <rect class="rl-zone-climb" x="${xV.toFixed(1)}" y="${padT}" width="${Math.max(0, x2V - xV).toFixed(1)}" height="${innerH}"></rect>
        <rect class="rl-zone-cap" x="${x2V.toFixed(1)}" y="${padT}" width="${Math.max(0, padL + innerW - x2V).toFixed(1)}" height="${innerH}"></rect>
        <line class="rl-thresh-line" x1="${xQ.toFixed(1)}" y1="${padT}" x2="${xQ.toFixed(1)}" y2="${padT + innerH}"></line>
        <line class="rl-thresh-line" x1="${xV.toFixed(1)}" y1="${padT}" x2="${xV.toFixed(1)}" y2="${padT + innerH}"></line>
        <text class="rl-zone-lbl" x="${((padL + xQ) / 2).toFixed(1)}" y="${padT + 12}" text-anchor="middle">HALVE</text>
        <text class="rl-zone-lbl" x="${((xQ + xV) / 2).toFixed(1)}" y="${padT + 12}" text-anchor="middle">HOLD</text>
        <text class="rl-zone-lbl" x="${((xV + x2V) / 2).toFixed(1)}" y="${padT + 12}" text-anchor="middle">CLIMB</text>
        <text class="rl-zone-lbl" x="${((x2V + padL + innerW) / 2).toFixed(1)}" y="${padT + 12}" text-anchor="middle">2x CAP</text>
        <text class="rl-axis-label" x="${xV.toFixed(1)}" y="${H - 8}" text-anchor="middle">virt (${formatCompact(virt)})</text>
      `;
    } else {
      bandsHtml = `
        <rect class="rl-zone-climb" x="${padL}" y="${padT}" width="${innerW}" height="${innerH}"></rect>
        <text class="rl-zone-lbl" x="${(padL + innerW / 2).toFixed(1)}" y="${padT + 12}" text-anchor="middle">DUST SWEEP (#499): FIRST BID TAKES 100% OF POT</text>
      `;
    }

    return `
      <div class="rl-card rl-curve-card">
        <div class="rl-card-head">
          <div>
            <h3>Clearing Curve · ${active ? `Epoch #${formatBigInt(active.epochId)}` : "Next Epoch Preview"}</h3>
            <p class="rl-card-sub mono">B=${formatBigInt(currentBids)} -&gt; paid=${formatBigInt(curPaid)} / ${formatBigInt(pot)} (${pot > 0n ? (Number((curPaid * 1000n) / pot) / 10).toFixed(1) : "0.0"}%)</p>
          </div>
          ${leanRefLink({ file: "Percolator/Reward/Impl/SettleEpoch.lean", lineStart: 78, lineEnd: 92 }, "SettleEpoch.lean")}
        </div>
        <div class="rl-svg-wrap">
          <svg class="rl-curve-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Auction payout curve across rate regimes">
            ${bandsHtml}
            <line class="rl-grid-line" x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}"></line>
            <line class="rl-grid-line" x1="${padL}" y1="${(padT + innerH / 2).toFixed(1)}" x2="${W - padR}" y2="${(padT + innerH / 2).toFixed(1)}"></line>
            <line class="rl-grid-line" x1="${padL}" y1="${padT + innerH}" x2="${W - padR}" y2="${padT + innerH}"></line>
            <text class="rl-axis-label" x="${padL - 6}" y="${padT + 4}" text-anchor="end">${formatCompact(pot)}</text>
            <text class="rl-axis-label" x="${padL - 6}" y="${(padT + innerH / 2 + 4).toFixed(1)}" text-anchor="end">50%</text>
            <text class="rl-axis-label" x="${padL - 6}" y="${padT + innerH + 4}" text-anchor="end">0</text>
            <text class="rl-axis-label" x="${padL}" y="${H - 8}" text-anchor="start">0</text>
            <text class="rl-axis-label" x="${W - padR}" y="${H - 8}" text-anchor="end">${formatCompact(maxB)} bids</text>
            <polyline class="rl-curve-line" fill="none" points="${pts.join(" ")}"></polyline>
            <circle class="rl-curve-dot" cx="${curX.toFixed(1)}" cy="${curY.toFixed(1)}" r="5"></circle>
          </svg>
        </div>
      </div>
    `;
  }

  function renderInitConfig() {
    const check = validateInitParams(ui.form);
    const rateVal = check.ok ? check.parsed.rate : null;
    const potCapPreview = rateVal !== null
      ? (rateVal < CAP_RATE_THRESHOLD
        ? "Unlimited (rate < 250,000)"
        : formatBigInt(computePotCap(10n ** 18n, rateVal, false)))
      : "—";

    const errList = check.errors.map((e) =>
      `<li class="rl-form-err">${esc(e.err.code)}: ${esc(e.message)} ${leanRefLink(e.leanRef)}</li>`
    ).join("");

    return `
      <div class="rl-card rl-config-card">
        <div class="rl-card-head">
          <h3>InitReward Parameters</h3>
          <button type="button" class="btn btn-chip" data-action="toggle-config" aria-expanded="${ui.configOpen ? "true" : "false"}">
            ${ui.configOpen ? "Collapse" : "Edit rules"}
          </button>
        </div>
        <div class="rl-config-summary mono">
          <span>slots: <strong>${formatBigInt(ui.state.config.epochSlots)}</strong></span>
          <span>minBatch: <strong>${formatBigInt(ui.state.config.minBatch)}</strong></span>
          <span>minRate: <strong>${formatBigInt(ui.state.config.minRate)}</strong></span>
          <span>pot cap @ rate: <strong>${esc(potCapPreview)}</strong></span>
        </div>
        ${ui.configOpen ? `
          <form class="rl-form" id="rl-init-form">
            <div class="rl-form-grid">
              <label class="rl-field">
                <span>epochSlots <small class="mono">(32..216,000)</small></span>
                <input class="rl-input mono" type="text" inputmode="numeric" name="epochSlots" value="${esc(ui.form.epochSlots)}">
              </label>
              <label class="rl-field">
                <span>minBatch <small class="mono">(1..4.61e12)</small></span>
                <input class="rl-input mono" type="text" inputmode="numeric" name="minBatch" value="${esc(ui.form.minBatch)}">
              </label>
              <label class="rl-field">
                <span>Starting rate (E6) <small class="mono">(minRate..1e12)</small></span>
                <input class="rl-input mono" type="text" inputmode="numeric" name="rate" value="${esc(ui.form.rate)}">
              </label>
              <label class="rl-field">
                <span>minRate (E6) <small class="mono">(1..rate)</small></span>
                <input class="rl-input mono" type="text" inputmode="numeric" name="minRate" value="${esc(ui.form.minRate)}">
              </label>
              <label class="rl-field">
                <span>Initial quoteVault balance</span>
                <input class="rl-input mono" type="text" inputmode="numeric" name="initialVault" value="${esc(ui.form.initialVault)}">
              </label>
              <div class="rl-field">
                <span>Derived epoch pot cap ${leanRefLink({ file: "Percolator/Reward/Impl/StartEpoch.lean", lineStart: 69, lineEnd: 70 }, "L69")}</span>
                <div class="rl-readonly mono">${esc(potCapPreview)}</div>
              </div>
            </div>
            ${errList ? `<ul class="rl-form-errors">${errList}</ul>` : ""}
            <div class="rl-btn-row">
              <button type="submit" class="btn btn-primary" ${check.ok ? "" : "disabled"}>Apply InitReward &amp; Reset</button>
              <button type="button" class="btn" data-action="reset-preset">Reset current preset</button>
            </div>
          </form>
        ` : ""}
      </div>
    `;
  }

  function renderFormulaInspector() {
    const step = ui.state.lastStep;
    const statusCls = step.ok ? "rl-tag-green" : "rl-tag-red";
    const statusText = step.ok ? "OK" : (step.err ? step.err.code : "REJECTED");

    const rows = (step.formulas || []).map((f) => `
      <tr>
        <td class="mono rl-f-name">${esc(f.name)}</td>
        <td class="mono rl-f-expr">${esc(f.expr)}</td>
        <td class="mono rl-f-val">${esc(f.value)}</td>
        <td class="rl-f-ref">${leanRefLink(f.leanRef, `L${f.leanRef.lineStart}${f.leanRef.lineEnd && f.leanRef.lineEnd !== f.leanRef.lineStart ? "-L" + f.leanRef.lineEnd : ""}`)}</td>
      </tr>
    `).join("");

    return `
      <div class="rl-card">
        <div class="rl-card-head">
          <div>
            <h3>Lean Formula Inspector · <span class="mono">${esc(step.op)}</span></h3>
            <p class="rl-card-sub">${esc(step.summary)}</p>
          </div>
          <div class="rl-head-badges">
            <span class="rl-tag ${statusCls}">${esc(statusText)}</span>
            ${leanRefLink(step.leanRef)}
          </div>
        </div>
        ${rows ? `
          <div class="rl-table-wrap">
            <table class="rl-table">
              <thead>
                <tr><th>Var</th><th>Exact Lean Arithmetic</th><th>Result</th><th>Line</th></tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        ` : `<p class="rl-empty-note">Instruction was rejected by the Lean guard before state mutation. Check the line link above.</p>`}
      </div>
    `;
  }

  function renderAuditPromises() {
    const allPromises = evaluateAuditPromises(ui.state);
    const curOp = ui.state.lastStep.op;
    const filtered = ui.promiseFilter === "focus"
      ? allPromises.filter((p) => p.step === curOp || p.step === "Global")
      : allPromises;

    const items = filtered.map((p) => {
      const badgeCls = p.status === "pass"
        ? "rl-tag-green"
        : p.status === "note"
          ? "rl-tag-amber"
          : "rl-tag-red";
      const badgeLabel = p.status === "pass" ? "HOLDS" : p.status === "note" ? "EDGE" : "FAIL";
      const isFocus = p.step === curOp;
      return `
        <details class="rl-promise${isFocus ? " is-focus" : ""}" ${isFocus || p.status !== "pass" ? "open" : ""}>
          <summary class="rl-promise-summary">
            <span class="rl-tag ${badgeCls}">${badgeLabel}</span>
            <strong class="mono rl-promise-name">${esc(p.title)}</strong>
            <span class="rl-promise-step mono">${esc(p.step)}</span>
          </summary>
          <div class="rl-promise-body">
            <p class="rl-promise-text">${esc(p.promise)} ${leanRefLink(p.leanRef, "Audit")}</p>
            <div class="rl-promise-witness mono">${esc(p.witness)}</div>
          </div>
        </details>
      `;
    }).join("");

    return `
      <div class="rl-card">
        <div class="rl-card-head">
          <div>
            <h3>Audit Promises</h3>
            <p class="rl-card-sub">Live checks against <code class="mono">Percolator/Reward/Audit</code></p>
          </div>
          <div class="rl-head-badges">
            <div class="pills">
              <button type="button" class="pill${ui.promiseFilter === "all" ? " is-on" : ""}" data-promise-filter="all">All (${allPromises.length})</button>
              <button type="button" class="pill${ui.promiseFilter === "focus" ? " is-on" : ""}" data-promise-filter="focus">${esc(curOp)}</button>
            </div>
            <span class="rl-tag rl-tag-green">${allPromises.filter((p) => p.status !== "fail").length}/${allPromises.length}</span>
          </div>
        </div>
        <div class="rl-promise-list">${items}</div>
      </div>
    `;
  }

  function renderHistoryChart() {
    const epochs = ui.state.epochs;
    if (epochs.length === 0) {
      return `
        <div class="rl-card rl-chart-card">
          <div class="rl-card-head">
            <h3>Multi-Epoch History (Pot, Paid &amp; Reserve Rate)</h3>
            <span class="rl-dim-text mono">0 epochs recorded</span>
          </div>
          <div class="rl-chart-empty">
            <p>Start and settle epochs to plot how <code class="mono">pot</code>, <code class="mono">paid</code>, and <code class="mono">nextRate</code> evolve over time.</p>
            <button type="button" class="btn btn-primary" data-action="seed-multi-epoch">Simulate 4-Epoch Sequence (Climb -&gt; Cap -&gt; Hold -&gt; Halve)</button>
          </div>
        </div>
      `;
    }

    const selected = epochs.find((e) => e.epochId.toString() === ui.selectedEpochId) || epochs[epochs.length - 1];
    const W = 720;
    const H = 230;
    const padL = 62;
    const padR = 62;
    const padT = 22;
    const padB = 34;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    const maxPot = epochs.reduce((m, e) => (e.pot > m ? e.pot : m), 1n);
    const maxRate = epochs.reduce((m, e) => {
      const r = e.rateAfter !== null && e.rateAfter > e.rateBefore ? e.rateAfter : e.rateBefore;
      return r > m ? r : m;
    }, ui.state.config.minRate > 1n ? ui.state.config.minRate : 1n);

    const slotW = innerW / Math.max(epochs.length, 1);
    const barW = Math.min(28, Math.max(8, slotW * 0.26));

    const yPot = (v) => padT + innerH - (Number((v * 1000n) / maxPot) / 1000) * innerH;
    const yRate = (v) => padT + innerH - (Number((v * 1000n) / maxRate) / 1000) * innerH;
    const minRateY = yRate(ui.state.config.minRate);

    const ratePoints = [];
    const bars = epochs.map((ep, idx) => {
      const cx = padL + slotW * idx + slotW / 2;
      const potY = yPot(ep.pot);
      const paidVal = ep.settled ? ep.quotePaid : 0n;
      const paidY = yPot(paidVal);
      const rateVal = ep.rateAfter !== null ? ep.rateAfter : ep.rateBefore;
      const rY = yRate(rateVal);
      ratePoints.push(`${cx.toFixed(1)},${rY.toFixed(1)}`);
      const isSel = ep.epochId === selected.epochId;

      return `
        <g class="rl-chart-col${isSel ? " is-selected" : ""}" data-select-epoch="${ep.epochId.toString()}" tabindex="0" role="button" aria-label="Epoch ${ep.epochId.toString()}">
          ${isSel ? `<rect class="rl-col-focus" x="${(padL + slotW * idx + 4).toFixed(1)}" y="${padT}" width="${Math.max(0, slotW - 8).toFixed(1)}" height="${innerH}" rx="6"></rect>` : ""}
          <rect class="rl-bar-hit" x="${(padL + slotW * idx).toFixed(1)}" y="${padT}" width="${slotW.toFixed(1)}" height="${innerH + padB}" fill="transparent"></rect>
          <rect class="rl-bar-pot" x="${(cx - barW - 2).toFixed(1)}" y="${potY.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, padT + innerH - potY).toFixed(1)}" rx="3"></rect>
          <rect class="rl-bar-paid" x="${(cx + 2).toFixed(1)}" y="${paidY.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(ep.settled ? 2 : 0, padT + innerH - paidY).toFixed(1)}" rx="3"></rect>
          <circle class="rl-rate-dot" cx="${cx.toFixed(1)}" cy="${rY.toFixed(1)}" r="${isSel ? 5.5 : 4}"></circle>
          <text class="rl-axis-label" x="${cx.toFixed(1)}" y="${H - 10}" text-anchor="middle">#${ep.epochId.toString()}</text>
        </g>
      `;
    }).join("");

    const selMeta = branchMeta(selected.rateBranch);
    const selSold = selected.settled && selected.pot > 0n
      ? (Number((selected.quotePaid * 1000n) / selected.pot) / 10).toFixed(1) + "%"
      : "open";

    return `
      <div class="rl-card rl-chart-card">
        <div class="rl-card-head">
          <div>
            <h3>Multi-Epoch History</h3>
            <div class="rl-chart-legend">
              <span class="rl-leg-item"><i class="rl-swatch rl-swatch-pot"></i>Pot</span>
              <span class="rl-leg-item"><i class="rl-swatch rl-swatch-paid"></i>Paid</span>
              <span class="rl-leg-item"><i class="rl-swatch rl-swatch-rate"></i>Next Rate (E6)</span>
              <span class="rl-leg-item"><i class="rl-swatch rl-swatch-floor"></i>minRate floor</span>
            </div>
          </div>
          <div class="rl-btn-row">
            <button type="button" class="btn btn-chip" data-action="seed-multi-epoch">Replay 4-epoch demo</button>
          </div>
        </div>
        <div class="rl-epoch-focus mono">
          <span>Epoch <strong>#${formatBigInt(selected.epochId)}</strong></span>
          <span>Pot <strong>${formatBigInt(selected.pot)}</strong></span>
          <span>Paid <strong>${selected.settled ? formatBigInt(selected.quotePaid) : "—"}</strong> (${selSold})</span>
          <span>Bids <strong>${formatBigInt(selected.totalBids)}</strong> / virt <strong>${formatBigInt(selected.virtBids)}</strong></span>
          <span>Rate <strong>${formatBigInt(selected.rateBefore)}</strong> -&gt; <strong>${selected.rateAfter !== null ? formatBigInt(selected.rateAfter) : "…"}</strong></span>
          <span class="rl-tag ${selMeta.cls}">${selMeta.label}</span>
        </div>
        <div class="rl-svg-wrap">
          <svg class="rl-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Multi-epoch pot, paid, and rate chart">
            <line class="rl-grid-line" x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}"></line>
            <line class="rl-grid-line" x1="${padL}" y1="${(padT + innerH / 2).toFixed(1)}" x2="${W - padR}" y2="${(padT + innerH / 2).toFixed(1)}"></line>
            <line class="rl-grid-line" x1="${padL}" y1="${padT + innerH}" x2="${W - padR}" y2="${padT + innerH}"></line>
            <line class="rl-floor-line" x1="${padL}" y1="${minRateY.toFixed(1)}" x2="${W - padR}" y2="${minRateY.toFixed(1)}"></line>
            <text class="rl-axis-label" x="${padL - 8}" y="${padT + 4}" text-anchor="end">${formatCompact(maxPot)}</text>
            <text class="rl-axis-label" x="${padL - 8}" y="${(padT + innerH / 2 + 4).toFixed(1)}" text-anchor="end">${formatCompact(maxPot / 2n)}</text>
            <text class="rl-axis-label" x="${padL - 8}" y="${padT + innerH + 4}" text-anchor="end">0</text>
            <text class="rl-axis-label rl-axis-amber" x="${W - padR + 8}" y="${padT + 4}" text-anchor="start">${formatCompact(maxRate)}</text>
            <text class="rl-axis-label rl-axis-amber" x="${W - padR + 8}" y="${(padT + innerH / 2 + 4).toFixed(1)}" text-anchor="start">${formatCompact(maxRate / 2n)}</text>
            <text class="rl-axis-label rl-axis-amber" x="${W - padR + 8}" y="${padT + innerH + 4}" text-anchor="start">0</text>
            ${ratePoints.length > 1 ? `<polyline class="rl-rate-line" fill="none" points="${ratePoints.join(" ")}"></polyline>` : ""}
            ${bars}
          </svg>
        </div>
      </div>
    `;
  }

  function renderBidderLedger() {
    const rows = [];
    const cards = [];
    let totalRoundingDust = 0n;
    for (const ep of [...ui.state.epochs].reverse()) {
      if (ep.settled) {
        totalRoundingDust += getEpochShareSummary(ep).roundingDust;
      }
      const denom = ep.totalBids + ep.virtBids;
      for (const r of ep.receipts) {
        const share = ep.totalBids === 0n ? 0n : (ep.pot * r.amount) / denom;
        let statusHtml = '<span class="rl-tag rl-tag-slate">IN ESCROW</span>';
        let actionHtml = '<span class="rl-dim-text mono">awaiting settle</span>';
        if (ep.settled && !r.claimed) {
          statusHtml = '<span class="rl-tag rl-tag-amber">BURNED · UNCLAIMED</span>';
          actionHtml = `<button type="button" class="btn btn-chip btn-primary" data-claim-epoch="${ep.epochId.toString()}" data-claim-bidder="${esc(r.bidder)}">Claim ${formatCompact(share)}</button>`;
        } else if (ep.settled && r.claimed) {
          statusHtml = '<span class="rl-tag rl-tag-green">CLAIMED · CLOSED</span>';
          actionHtml = `<span class="mono rl-val-green">+${formatBigInt(r.paidAmount ?? share)}</span>`;
        }
        const formulaStr = `floor(${formatCompact(ep.pot)} * ${formatCompact(r.amount)} / ${formatCompact(denom)})`;
        rows.push(`
          <tr>
            <td class="mono">#${formatBigInt(ep.epochId)}</td>
            <td><strong>${esc(r.bidder)}</strong></td>
            <td class="mono">${formatBigInt(r.amount)}</td>
            <td class="mono rl-dim-text">${esc(formulaStr)}</td>
            <td class="mono">${formatBigInt(share)}</td>
            <td>${statusHtml}</td>
            <td>${actionHtml}</td>
          </tr>
        `);
        cards.push(`
          <div class="rl-receipt-card">
            <div class="rl-receipt-top">
              <span><strong class="mono">#${formatBigInt(ep.epochId)}</strong> · <strong>${esc(r.bidder)}</strong></span>
              ${statusHtml}
            </div>
            <div class="rl-receipt-meta mono">
              <span>Bid: <strong>${formatBigInt(r.amount)}</strong></span>
              <span>Share: <strong>${formatBigInt(share)}</strong></span>
            </div>
            <div class="rl-receipt-formula mono">${esc(formulaStr)}</div>
            <div class="rl-receipt-action">${actionHtml}</div>
          </div>
        `);
      }
    }

    return `
      <div class="rl-card rl-ledger-card">
        <div class="rl-card-head">
          <h3>Bidder Ledger &amp; Receipts</h3>
          <span class="mono rl-dim-text">floor rounding dust: ${formatBigInt(totalRoundingDust)} atoms</span>
        </div>
        ${rows.length > 0 ? `
          <div class="rl-table-wrap rl-ledger-desktop">
            <table class="rl-table">
              <thead>
                <tr><th>Epoch</th><th>Bidder</th><th>Target Bid</th><th>Share Formula</th><th>Quote Share</th><th>Status</th><th>Action</th></tr>
              </thead>
              <tbody>${rows.join("")}</tbody>
            </table>
          </div>
          <div class="rl-ledger-mobile">${cards.join("")}</div>
        ` : `<p class="rl-empty-note">No bids placed yet. Open an epoch and submit bids from Alice, Bob, Carol, or Dave.</p>`}
      </div>
    `;
  }

  function renderLog() {
    const entries = ui.state.log.slice(0, 18).map((l) => `
      <li class="rl-log-item ${l.ok ? "" : "is-err"}">
        <span class="mono rl-log-slot">slot ${formatBigInt(l.slot)}</span>
        <span class="mono rl-log-op">${esc(l.op)}</span>
        <span class="rl-log-detail">${esc(l.detail)}</span>
      </li>
    `).join("");

    return `
      <details class="rl-card rl-log-card">
        <summary class="rl-log-summary">
          <span>Execution Log</span>
          <span class="mono rl-dim-text">${ui.state.log.length} events · pinned to commit ${PINNED_SHORT}</span>
        </summary>
        <ul class="rl-log-list">${entries}</ul>
      </details>
    `;
  }

  function seedMultiEpochDemo() {
    let cur = initReward(
      { epochSlots: 100n, minBatch: 1_000n, rate: 500_000n, minRate: 100_000n },
      { initialVault: 40_000n, over: false, slot: 1_000n }
    ).state;
    cur = startEpoch(cur).state;
    cur = submitBid(cur, { bidder: "Alice", amount: 18_000n }).state;
    cur = submitBid(cur, { bidder: "Bob", amount: 12_000n }).state;
    cur = warpToEndSlot(cur).state;
    cur = settleEpoch(cur).state;
    cur = claimAllSettled(cur).state;

    cur = fundVault(cur, 15_000n).state;
    cur = startEpoch(cur).state;
    cur = submitBid(cur, { bidder: "Alice", amount: 35_000n }).state;
    cur = submitBid(cur, { bidder: "Carol", amount: 30_000n }).state;
    cur = warpToEndSlot(cur).state;
    cur = settleEpoch(cur).state;
    cur = claimAllSettled(cur).state;

    cur = fundVault(cur, 12_000n).state;
    cur = startEpoch(cur).state;
    const ep3 = getActiveEpoch(cur);
    const midBid = ep3 && ep3.virtBids > 2n ? ep3.virtBids / 2n : 1_000n;
    cur = submitBid(cur, { bidder: "Bob", amount: midBid }).state;
    cur = warpToEndSlot(cur).state;
    cur = settleEpoch(cur).state;
    cur = claimAllSettled(cur).state;

    cur = fundVault(cur, 8_000n).state;
    cur = startEpoch(cur).state;
    const ep4 = getActiveEpoch(cur);
    const lowBid = ep4 && ep4.virtBids > 10n ? ep4.virtBids / 10n : 100n;
    cur = submitBid(cur, { bidder: "Dave", amount: lowBid }).state;
    cur = warpToEndSlot(cur).state;
    cur = settleEpoch(cur).state;

    ui.state = cur;
    ui.selectedEpochId = cur.epochs[cur.epochs.length - 1].epochId.toString();
    ui.walkthroughStep = 5;
    render();
  }

  // Guided 3-epoch story. Every frame is produced by the same port the console uses.
  function buildDemoFrames() {
    const frames = [];
    let cur = initReward(
      { epochSlots: 100n, minBatch: 1_000n, rate: 500_000n, minRate: 100_000n },
      { initialVault: 10_000n, over: false, slot: 1_000n }
    ).state;
    const snap = (epoch, title, caption) => frames.push({ epoch, title, caption, state: cur });

    snap(0, "The vault is funded", "The market's fees, 10,000 quote atoms, sit in the quote vault. The reserve rate starts at 0.5 target tokens per quote atom.");

    cur = startEpoch(cur).state;
    let ep = getActiveEpoch(cur);
    snap(1, "Epoch 1 opens", "The auction puts the " + formatBigInt(ep.pot) + " quote in the vault up for sale. It also adds a reserve of " + formatBigInt(ep.virtBids) + " virtual bids, so a tiny bid cannot take the whole pot cheaply.");

    cur = submitBid(cur, { bidder: "Alice", amount: 3_000n }).state;
    cur = submitBid(cur, { bidder: "Bob", amount: 2_500n }).state;
    cur = submitBid(cur, { bidder: "Carol", amount: 2_000n }).state;
    ep = getActiveEpoch(cur);
    snap(1, "Three bidders join", "Alice, Bob and Carol bid " + formatBigInt(ep.totalBids) + " target tokens together, more than the reserve of " + formatBigInt(ep.virtBids) + ". Their tokens wait in the escrow.");

    cur = warpToEndSlot(cur).state;
    cur = settleEpoch(cur).state;
    let last = cur.epochs[cur.epochs.length - 1];
    snap(1, "Epoch 1 settles", "Time is up. All " + formatBigInt(last.totalBids) + " bid tokens are burned. The bidders share " + formatBigInt(last.quotePaid) + " of the " + formatBigInt(last.pot) + " pot; the rest stays for later. Demand was strong, so the rate moves from " + formatBigInt(last.rateBefore) + " to " + formatBigInt(last.rateAfter) + ".");

    cur = claimAllSettled(cur).state;
    snap(1, "Bidders collect", "Each bidder claims their share of the quote. What rounding leaves behind stays in the vault and can be sold later.");

    cur = fundVault(cur, 10_000n).state;
    cur = startEpoch(cur).state;
    ep = getActiveEpoch(cur);
    snap(2, "Epoch 2 opens", "New fees arrive and Epoch 2 sells " + formatBigInt(ep.pot) + " quote, with a reserve of " + formatBigInt(ep.virtBids) + " virtual bids.");

    cur = submitBid(cur, { bidder: "Dave", amount: ep.virtBids / 10n }).state;
    ep = getActiveEpoch(cur);
    snap(2, "Almost nobody bids", "Dave bids only " + formatBigInt(ep.totalBids) + ", less than a quarter of the reserve. The pot is mostly unwanted.");

    cur = warpToEndSlot(cur).state;
    cur = settleEpoch(cur).state;
    cur = claimAllSettled(cur).state;
    last = cur.epochs[cur.epochs.length - 1];
    snap(2, "Epoch 2 settles: rate falls", "Dave's bid is burned and buys " + formatBigInt(last.quotePaid) + " quote. Because demand was weak, the rate halves from " + formatBigInt(last.rateBefore) + " to " + formatBigInt(last.rateAfter) + ", which makes the next epoch cheaper to win.");

    cur = fundVault(cur, 10_000n).state;
    cur = startEpoch(cur).state;
    ep = getActiveEpoch(cur);
    const mid = ep.virtBids / 2n;
    cur = submitBid(cur, { bidder: "Alice", amount: mid }).state;
    ep = getActiveEpoch(cur);
    snap(3, "Epoch 3: some demand", "Epoch 3 sells " + formatBigInt(ep.pot) + " quote. Alice bids " + formatBigInt(ep.totalBids) + ", between a quarter of the reserve (" + formatBigInt(ep.virtBids) + ") and the full reserve.");

    cur = warpToEndSlot(cur).state;
    cur = settleEpoch(cur).state;
    cur = claimAllSettled(cur).state;
    last = cur.epochs[cur.epochs.length - 1];
    snap(3, "Epoch 3 settles: rate holds", "Alice's bid is burned and buys " + formatBigInt(last.quotePaid) + " quote. Demand was middling, so the rate stays at " + formatBigInt(last.rateAfter) + ".");
    return frames;
  }

  function renderHero() {
    const frames = ui.demoFrames;
    const idx = ui.demoIndex;
    const frame = frames && idx >= 0 ? frames[idx] : null;
    const running = frame && idx < frames.length - 1;
    let story = "";
    if (frame) {
      const st = frame.state;
      const chips = [1, 2, 3].map((n) => {
        const e = st.epochs.find((x) => x.epochId === BigInt(n));
        const cls = frame.epoch === n ? " is-current" : e ? " is-done" : "";
        let line = "not started";
        if (e && e.settled) line = "sold " + formatCompact(e.quotePaid) + " of " + formatCompact(e.pot);
        else if (e) line = "pot " + formatCompact(e.pot) + " · bids " + formatCompact(e.totalBids);
        return '<li class="rl-demo-epoch' + cls + '"><span class="rl-demo-epoch-n">Epoch ' + n + '</span><span class="mono">' + esc(line) + "</span></li>";
      }).join("");
      story =
        '<div class="rl-demo" id="rl-demo" aria-live="polite">' +
          '<div class="rl-demo-top">' +
            '<span class="rl-demo-step mono">Step ' + (idx + 1) + " / " + frames.length + "</span>" +
            '<span class="rl-demo-rate mono">Rate ' + formatBigInt(st.config.rate) + "</span>" +
          "</div>" +
          '<h3 class="rl-demo-title">' + esc(frame.title) + "</h3>" +
          '<p class="rl-demo-caption">' + esc(frame.caption) + "</p>" +
          '<ol class="rl-demo-epochs">' + chips + "</ol>" +
          '<div class="rl-demo-controls">' +
            '<button type="button" class="btn" data-action="demo-prev"' + (idx === 0 ? " disabled" : "") + ">Back</button>" +
            (running
              ? '<button type="button" class="btn btn-primary" data-action="demo-next">Next step</button>'
              : '<button type="button" class="btn btn-primary" data-action="demo-start">Replay demo</button>') +
            '<button type="button" class="btn btn-ghost" data-action="demo-open-console">Open the full console</button>' +
          "</div>" +
        "</div>";
    }
    return '<div class="rl-hero" id="rl-hero">' +
      '<p class="rl-hero-lead">Each epoch, the reward auction sells the trading fees in its vault: bidders pay with the target token, which in Round 17 is wrapped SOL, every bid is destroyed at settlement, and the rate rises or falls with demand.</p>' +
      (frame ? "" : '<button type="button" class="btn btn-primary rl-hero-run" data-action="demo-start">Run a demo auction</button>') +
      story +
      "</div>";
  }

  function render() {
    stage.innerHTML = `
      <div class="rl-shell">
        ${renderHero()}
        <details class="rl-advanced" id="rl-advanced" ${ui.advancedOpen ? "open" : ""}>
          <summary class="rl-advanced-summary">Advanced console: set the rules, bid, settle and check every formula</summary>
          <div class="rl-advanced-body">
        ${renderWalkthrough()}
        ${renderPresets()}
        ${renderTelemetry()}
        <div class="rl-workspace">
          <div class="rl-col-left">
            ${renderLifecycleConsole()}
            ${renderClearingCurve()}
            ${renderInitConfig()}
          </div>
          <div class="rl-col-right">
            ${renderFormulaInspector()}
            ${renderAuditPromises()}
          </div>
        </div>
        <div class="rl-lower">
          ${renderHistoryChart()}
          ${renderBidderLedger()}
          ${renderLog()}
          </div>
        </details>
      </div>
    `;
  }

  // On a short phone the story grows past the screen as steps are added, so the
  // caption of the current step can slide under the sticky header. Bring the
  // current step back under the header when that happens, and otherwise leave
  // the scroll position alone.
  function revealDemoStep() {
    const step = stage.querySelector(".rl-demo");
    if (!step) return;
    const bar = document.querySelector(".topbar");
    const barBottom = bar ? bar.getBoundingClientRect().bottom : 0;
    const rect = step.getBoundingClientRect();
    const controls = step.querySelector(".rl-demo-controls");
    const controlsBottom = controls ? controls.getBoundingClientRect().bottom : rect.bottom;
    const caption = step.querySelector(".rl-demo-caption") || step;
    const captionTop = caption.getBoundingClientRect().top;
    const hiddenAbove = rect.top < barBottom + 8;
    const controlsBelow = controlsBottom > window.innerHeight - 8;
    if (!hiddenAbove && !controlsBelow) return;
    // Prefer keeping the caption on screen. Only follow the buttons down when
    // the caption would still stay below the header.
    if (controlsBelow && !hiddenAbove) {
      const shift = controlsBottom - (window.innerHeight - 8);
      if (captionTop - shift >= barBottom + 8) {
        window.scrollBy({ top: shift, behavior: "instant" });
        return;
      }
    }
    step.scrollIntoView({ block: "start", behavior: "instant" });
  }

  stage.addEventListener("click", (ev) => {
    const target = ev.target.closest("[data-action], [data-preset], [data-wt-select], [data-wt-run], [data-bidder], [data-bid-quick], [data-fund-quick], [data-claim-epoch], [data-select-epoch], [data-promise-filter]");
    if (!target) return;

    if (target.dataset.action === "demo-start") {
      ui.demoFrames = buildDemoFrames();
      ui.demoIndex = 0;
      render();
      revealDemoStep();
      return;
    }
    if (target.dataset.action === "demo-next") {
      if (ui.demoFrames && ui.demoIndex < ui.demoFrames.length - 1) ui.demoIndex += 1;
      render();
      revealDemoStep();
      return;
    }
    if (target.dataset.action === "demo-prev") {
      if (ui.demoIndex > 0) ui.demoIndex -= 1;
      render();
      revealDemoStep();
      return;
    }
    if (target.dataset.action === "demo-open-console") {
      ui.advancedOpen = true;
      if (ui.demoFrames && ui.demoIndex >= 0) {
        ui.state = ui.demoFrames[ui.demoIndex].state;
        const eps = ui.state.epochs;
        ui.selectedEpochId = eps.length ? eps[eps.length - 1].epochId.toString() : null;
      }
      render();
      const adv = stage.querySelector("#rl-advanced");
      if (adv) adv.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    if (target.dataset.preset) {
      loadPreset(target.dataset.preset);
      return;
    }
    if (target.dataset.wtSelect) {
      ui.walkthroughStep = Number(target.dataset.wtSelect);
      ui.walkthroughOpen = true;
      render();
      return;
    }
    if (target.dataset.wtRun) {
      runWalkthroughStep(Number(target.dataset.wtRun));
      return;
    }
    if (target.dataset.promiseFilter) {
      ui.promiseFilter = target.dataset.promiseFilter;
      render();
      return;
    }
    if (target.dataset.bidder) {
      ui.selectedBidder = target.dataset.bidder;
      ui.customBidder = "";
      render();
      return;
    }
    if (target.dataset.bidQuick) {
      ui.bidAmount = target.dataset.bidQuick;
      const inp = stage.querySelector("#rl-bid-input");
      if (inp) inp.value = ui.bidAmount;
      return;
    }
    if (target.dataset.fundQuick) {
      const r = fundVault(ui.state, target.dataset.fundQuick);
      if (r.ok) {
        ui.state = r.state;
        render();
      }
      return;
    }
    if (target.dataset.claimEpoch) {
      const r = claimQuote(ui.state, {
        epochId: target.dataset.claimEpoch,
        bidder: target.dataset.claimBidder,
      });
      ui.state = r.state;
      render();
      return;
    }
    if (target.dataset.selectEpoch) {
      ui.selectedEpochId = target.dataset.selectEpoch;
      render();
      return;
    }

    const action = target.dataset.action;
    if (action === "toggle-wt") {
      ui.walkthroughOpen = !ui.walkthroughOpen;
      render();
    } else if (action === "toggle-config") {
      ui.configOpen = !ui.configOpen;
      render();
    } else if (action === "reset-preset") {
      loadPreset(ui.activePresetId);
    } else if (action === "fund-custom") {
      const inp = stage.querySelector("#rl-fund-input");
      const val = inp ? inp.value : ui.fundAmount;
      ui.fundAmount = val;
      const r = fundVault(ui.state, val);
      if (r.ok) {
        ui.state = r.state;
        render();
      }
    } else if (action === "start-epoch") {
      const r = startEpoch(ui.state);
      ui.state = r.state;
      if (r.ok) {
        ui.selectedEpochId = r.plan.epochId.toString();
        if (ui.walkthroughStep === 2) ui.walkthroughStep = 3;
      }
      render();
    } else if (action === "submit-bid") {
      const inp = stage.querySelector("#rl-bid-input");
      const val = inp ? inp.value : ui.bidAmount;
      ui.bidAmount = val;
      const r = submitBid(ui.state, { bidder: getEffectiveBidder(), amount: val });
      ui.state = r.state;
      if (r.ok && ui.walkthroughStep === 3) ui.walkthroughStep = 4;
      render();
    } else if (action === "warp-and-settle") {
      const warped = warpToEndSlot(ui.state);
      const settled = settleEpoch(warped.state);
      ui.state = settled.state;
      if (settled.ok && ui.state.epochs.length > 0) {
        ui.selectedEpochId = ui.state.epochs[ui.state.epochs.length - 1].epochId.toString();
        if (ui.walkthroughStep === 4) ui.walkthroughStep = 5;
      }
      render();
    } else if (action === "try-early-settle") {
      const settled = settleEpoch(ui.state);
      ui.state = settled.state;
      render();
    } else if (action === "claim-all") {
      const r = claimAllSettled(ui.state);
      ui.state = r.state;
      render();
    } else if (action === "run-full-epoch") {
      const preset = getPresetById(ui.activePresetId) || visiblePresets[0];
      let cur = ui.state;
      const s = startEpoch(cur);
      cur = s.state;
      if (s.ok) {
        for (const b of preset.scriptedBids) {
          cur = submitBid(cur, b).state;
        }
        cur = warpToEndSlot(cur).state;
        cur = settleEpoch(cur).state;
        ui.selectedEpochId = cur.epochs[cur.epochs.length - 1].epochId.toString();
      }
      ui.state = cur;
      render();
    } else if (action === "seed-multi-epoch") {
      seedMultiEpochDemo();
    }
  });

  stage.addEventListener("toggle", (ev) => {
    const t = ev.target;
    if (t && t.id === "rl-advanced") ui.advancedOpen = t.open;
  }, true);

  stage.addEventListener("change", (ev) => {
    const t = ev.target;
    if (t && t.id === "rl-over-toggle") {
      ui.state = setMarketOver(ui.state, t.checked).state;
      render();
      return;
    }
    if (t && t.closest("#rl-init-form") && t.name) {
      ui.form[t.name] = t.value;
      render();
    }
  });

  stage.addEventListener("input", (ev) => {
    const t = ev.target;
    if (t && t.id === "rl-bid-input") ui.bidAmount = t.value;
    if (t && t.id === "rl-fund-input") ui.fundAmount = t.value;
    if (t && t.id === "rl-custom-bidder") ui.customBidder = t.value;
  });

  stage.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      if (ev.target && ev.target.id === "rl-bid-input") {
        ev.preventDefault();
        ui.bidAmount = ev.target.value;
        const r = submitBid(ui.state, { bidder: getEffectiveBidder(), amount: ui.bidAmount });
        ui.state = r.state;
        if (r.ok && ui.walkthroughStep === 3) ui.walkthroughStep = 4;
        render();
        return;
      }
      if (ev.target && ev.target.id === "rl-fund-input") {
        ev.preventDefault();
        ui.fundAmount = ev.target.value;
        const r = fundVault(ui.state, ui.fundAmount);
        if (r.ok) {
          ui.state = r.state;
          render();
        }
        return;
      }
    }
    if (ev.key === "Enter" || ev.key === " ") {
      const col = ev.target.closest("[data-select-epoch]");
      if (col) {
        ev.preventDefault();
        ui.selectedEpochId = col.dataset.selectEpoch;
        render();
      }
    }
  });

  stage.addEventListener("submit", (ev) => {
    if (ev.target && ev.target.id === "rl-init-form") {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      for (const [k, v] of fd.entries()) ui.form[k] = String(v);
      const init = initReward(ui.form, {
        initialVault: ui.form.initialVault,
        over: ui.state.market.over,
        slot: 1000n,
      });
      if (init.ok) {
        ui.state = init.state;
        ui.selectedEpochId = null;
        ui.configOpen = false;
        render();
      } else {
        ui.formErrors = init.errors;
        render();
      }
    }
  });

  render();
}

// Deep links and the nav link scroll once, early. Proof Explorer and Spec Changes
// above this section load later and grow, which pushes #reward-lab down after that
// scroll has finished. Keep the section under the sticky header until the layout
// stops moving, and stop as soon as the visitor scrolls or taps somewhere else.
function keepRewardLabInView() {
  const section = document.getElementById("reward-lab");
  if (!section) return;
  let active = false;
  let timer = 0;
  let lastHeight = -1;

  const align = () => {
    if (!active) return;
    section.scrollIntoView({ block: "start", behavior: "instant" });
  };
  const stop = () => {
    active = false;
    if (timer) clearInterval(timer);
    timer = 0;
  };
  const start = () => {
    stop();
    active = true;
    lastHeight = document.documentElement.scrollHeight;
    align();
    requestAnimationFrame(() => requestAnimationFrame(align));
    timer = setInterval(() => {
      if (!active) return;
      const h = document.documentElement.scrollHeight;
      if (h !== lastHeight) {
        lastHeight = h;
        align();
        return;
      }
      const bar = document.querySelector(".topbar");
      const margin = parseFloat(getComputedStyle(section).scrollMarginTop) || 0;
      const want = Math.max(margin, bar ? bar.getBoundingClientRect().height + 8 : 0);
      const gap = section.getBoundingClientRect().top - (bar ? bar.getBoundingClientRect().bottom : 0);
      if (gap < -1 || section.getBoundingClientRect().top > want + 24) align();
      // Sections above can finish loading several seconds later, so a quiet
      // stretch is not a reason to stop. The 8 s limit below ends the watch.
    }, 120);
    setTimeout(stop, 8000);
  };

  const isLabHash = () => location.hash === "#reward-lab";
  if (isLabHash()) start();
  window.addEventListener("hashchange", () => {
    if (isLabHash()) start();
    else stop();
  });
  document.addEventListener("click", (ev) => {
    const a = ev.target && ev.target.closest ? ev.target.closest('a[href="#reward-lab"]') : null;
    if (a) start();
  }, true);
  const userMoved = () => { if (active) stop(); };
  for (const ev of ["wheel", "touchmove", "keydown"]) window.addEventListener(ev, userMoved, { passive: true });
  window.addEventListener("pointerdown", (ev) => {
    const a = ev.target && ev.target.closest ? ev.target.closest('a[href="#reward-lab"]') : null;
    if (!a) userMoved();
  }, { passive: true });
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => { mountRewardLab(); keepRewardLabInView(); }, { once: true });
  } else {
    mountRewardLab();
    keepRewardLabInView();
  }
}
