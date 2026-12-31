import { scanMainnet, validSnapshot } from "./chain.js";
import { formatElapsed, vaultStatus, countdownLabel } from "./status.js";
import { evaluateAlarm, ALARM_FIXTURES } from "./alarm.js";
import {
  createShift,
  createDailyShift,
  createOvertimeShift,
  ensureOvertimeCase,
  getUtcDateKey,
  getActiveCase,
  inspectStation,
  remainingInspections,
  submitDecision,
  gradeShift,
  fmtMoney,
  fmtSignedMoney,
  VERDICTS,
  STATIONS,
  APPROVED_BADGES,
} from "./guard.js";
import { VaultScene, drawReplayChart, drawShiftCard } from "./vault-scene.js";
import { VaultRoomStage, HeroVault3D } from "./vault-room.js";
import { sound } from "./sound.js";

const $ = (id) => document.getElementById(id);
const EXPLORER = "https://explorer.solana.com";
const APPROVED_LIST_TEXT = APPROVED_BADGES.map((b) => b.name).join(", ");

const state = {
  round: null,
  audit: null,
  data: null,
  history: null,
  mode: "loading",
  customRpc: null,
  filter: "all",
  failures: [],
  alarmFixtureId: "live",
  shift: null,
  activeStation: STATIONS.RECEIPT,
  awaitingNext: false,
  caseSecondsLeft: 0,
  caseTimer: null,
  replayIndex: 0,
  replayPlaying: false,
  replaySpeed: 1,
  replayTimer: null,
  scene: null,
  room: null,
};

const short = (s, a = 4, b = 4) => (s && s.length > a + b + 1 ? s.slice(0, a) + "…" + s.slice(-b) : s || "—");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const utc = (t) => (t ? new Date(t * 1000).toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC") : "—");
const addrLink = (a, label) => '<a class="addr" href="' + EXPLORER + "/address/" + esc(a) + '" target="_blank" rel="noopener" title="' + esc(a) + '">' + esc(label || a) + "</a>";
const txLink = (sig, label) => '<a class="addr" href="' + EXPLORER + "/tx/" + esc(sig) + '" target="_blank" rel="noopener" title="' + esc(sig) + '">' + esc(label || short(sig, 8, 6)) + "</a>";

function grouped(amountText) {
  const [w, f] = String(amountText).split(".");
  return Number(w).toLocaleString("en-US") + (f ? "." + f : "");
}

function setBanner(text, kind) {
  const b = $("banner");
  if (!b) return;
  if (!text) {
    b.hidden = true;
    b.textContent = "";
    b.className = "banner";
    return;
  }
  b.hidden = false;
  b.textContent = text;
  b.className = "banner" + (kind ? " " + kind : "");
}

function updateElapsed() {
  const el = $("elapsed");
  if (el) el.textContent = formatElapsed(Date.now());
}

/* ==================== ALARM ENGINE ==================== */
function currentAlarm() {
  const fx = ALARM_FIXTURES.find((f) => f.id === state.alarmFixtureId);
  if (fx && fx.simulated && fx.override) {
    return { ...evaluateAlarm(fx.override), simulated: true, fixtureLabel: fx.label };
  }
  const effectiveMode = state.mode === "snapshot" && state.failures.length > 0 ? "offline" : state.mode;
  const evalInput = effectiveMode === "offline"
    ? { mode: "offline", data: null, history: state.history }
    : { mode: state.mode, data: state.data, history: state.history };
  return { ...evaluateAlarm(evalInput), simulated: false, fixtureLabel: "Live status" };
}

function renderAlarm() {
  const al = currentAlarm();
  const pill = $("alarm-pill");
  const panel = $("alarm-panel");
  const tag = $("alarm-state-tag");
  const banner = $("alarm-fixture-banner");

  if (pill) {
    pill.textContent = al.simulated ? ("TEST: " + al.shortLabel) : al.shortLabel;
    pill.dataset.severity = al.severity;
  }
  if (panel) panel.dataset.severity = al.severity;
  if (tag) {
    tag.textContent = al.shortLabel;
    tag.dataset.severity = al.severity;
  }
  if (banner) banner.hidden = !al.simulated;

  const heading = $("alarm-heading");
  const summary = $("alarm-summary");
  const details = $("alarm-details");
  if (heading) heading.textContent = al.title;
  if (summary) summary.textContent = al.summary;
  if (details) {
    details.innerHTML = (al.details || []).map((d) => "<li>" + esc(d) + "</li>").join("");
  }

  document.querySelectorAll(".fixture-btn").forEach((b) => {
    const on = b.dataset.fixture === state.alarmFixtureId;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });

  if (state.scene) {
    state.scene.setAlarmState(al.state, al.simulated);
    if (al.simulated && al.state === "unexplained-outflow") {
      state.scene.setBalance(7509.98, -1450);
    } else if (state.data && state.data.vault) {
      state.scene.setBalance(Number(state.data.vault.amountText), 0);
    }
  }
}

function initAlarmFixtures() {
  const wrap = $("fixture-buttons");
  if (!wrap) return;
  wrap.innerHTML = ALARM_FIXTURES.map((f) =>
    '<button class="btn btn-chip fixture-btn' + (f.id === "live" ? " active" : "") + '" type="button" data-fixture="' + esc(f.id) + '" aria-pressed="' + (f.id === "live") + '">' + esc(f.label) + "</button>"
  ).join("");
  wrap.addEventListener("click", (e) => {
    const btn = e.target.closest(".fixture-btn");
    if (!btn) return;
    state.alarmFixtureId = btn.dataset.fixture;
    renderAlarm();
    const al = currentAlarm();
    if (al.isAlarm) sound.playAlarm();
    else sound.playTick();
  });
  const resetBtn = $("alarm-reset-live");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      state.alarmFixtureId = "live";
      renderAlarm();
      sound.playTick();
    });
  }
}

/* ==================== LIVE STATUS & EXISTING SECTIONS ==================== */
function renderStatus() {
  const d = state.data;
  if (!d) return;
  const burned = d.programs.filter((p) => p.burned).length;
  const matched = d.programs.filter((p) => p.hashMatches).length;
  const vs = vaultStatus(d.vault.amount);
  const balGrouped = grouped(d.vault.amountText);
  const shortBal = "$" + Number(d.vault.amountText).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const heroBal = $("hero-balance");
  if (heroBal) heroBal.textContent = shortBal;
  const heroLabel = $("hero-vault-label");
  if (heroLabel) heroLabel.textContent = state.mode === "live" ? "Live vault balance" : "Last verified snapshot";

  const vb = $("vault-balance");
  if (vb) vb.textContent = "$" + balGrouped;
  const vl = $("vault-label");
  if (vl) vl.textContent = state.mode === "live" ? "DEX USDC vault, live" : "DEX USDC vault, last verified snapshot";
  const vf = $("vault-frozen");
  if (vf) vf.textContent = d.vault.frozen ? "FROZEN" : "not frozen";

  const bc = $("burn-count");
  if (bc) bc.textContent = burned + " / " + d.programs.length + " burned · " + matched + " / " + d.programs.length + " hashes match";

  const slotStr = Number(d.slot).toLocaleString("en-US");
  const sv = $("slot-value");
  if (sv) sv.textContent = "Slot " + slotStr;
  const vss = $("vault-scene-slot");
  if (vss) vss.textContent = "Verified snapshot";

  const tv = $("time-value");
  if (tv) tv.textContent = d.blockTime ? utc(d.blockTime) : (d.capturedAtUtc || "—");

  const pill = $("vault-status");
  if (pill) {
    pill.textContent = vs.label;
    pill.dataset.kind = vs.kind;
  }

  const dot = $("net-dot");
  const netLabel = $("net-label");
  if (dot && netLabel) {
    if (state.mode === "live") {
      dot.className = "dot";
      netLabel.textContent = "MAINNET LIVE";
    } else {
      dot.className = "dot warn";
      netLabel.textContent = "SNAPSHOT";
    }
  }

  const cap = $("vault-scene-caption");
  if (cap) {
    cap.textContent = state.mode === "live"
      ? `Live 3D vault · All ${d.programs.length} vault locks sealed & verified`
      : "Saved snapshot · live check paused";
  }

  if (state.scene && state.alarmFixtureId === "live") {
    state.scene.setBalance(Number(d.vault.amountText), 0);
  }
}

function renderPrograms() {
  const d = state.data;
  const wrap = $("program-list");
  if (!d || !wrap) return;
  wrap.innerHTML = d.programs.map((p) => {
    const badge = p.burned ? '<span class="badge badge-proved">BURNED</span>' : '<span class="badge badge-bad">UPGRADEABLE</span>';
    const hashLine = p.hashMatches
      ? '<span class="hash-ok">SHA-256 matches certified commit</span>'
      : '<span class="badge badge-bad">SHA-256 MISMATCH</span>';
    return '<article class="prog" id="program-' + esc(p.id || p.name.toLowerCase()) + '">'
      + '<div class="prog-top"><h3>' + esc(p.name) + "</h3>" + badge + "</div>"
      + '<p class="prog-role">' + esc(p.role) + "</p>"
      + '<div class="kv"><span>Program</span>' + addrLink(p.address, short(p.address, 6, 6)) + "</div>"
      + '<div class="kv"><span>ProgramData</span>' + addrLink(p.programData, short(p.programData, 6, 6)) + "</div>"
      + '<div class="kv"><span>Build check</span>' + hashLine + "</div>"
      + '<div class="kv"><span>Live SHA-256</span><span class="hash">' + esc(short(p.liveSha256, 10, 8)) + "</span></div>"
      + "</article>";
  }).join("");
}

function liveCell(entry, row) {
  if (!row || !row.exists) return '<span class="badge badge-bad">Account missing</span>';
  const ownerName = state.round.programs.find((p) => p.address === row.owner);
  const status = "Exists · owner " + (ownerName ? ownerName.name : short(row.owner)) + " · " + row.dataSize + " bytes";
  if (entry.kind === "portfolio") {
    return '<span class="live-main">

function renderAll() {
  renderStatus();
  renderPrograms();
  renderAccounts();
  renderSigs();
  renderAlarm();
}

/* ==================== ROUND 2: VAULT ROOM NIGHT GUARD GAME ==================== */
function stopCaseTimer() {
  if (state.caseTimer) {
    clearInterval(state.caseTimer);
    state.caseTimer = null;
  }
}

function setFocusMode(on) {
  const consoleEl = $("guard-console");
  if (consoleEl) consoleEl.classList.toggle("is-playing", on);
  document.body.classList.toggle("shift-locked", on);
  if (on && state.room) {
    setTimeout(() => state.room.render(), 40);
  }
}

function updatePlayHud() {
  const sh = state.shift;
  if (!sh) return;

  // During post-call reveal, keep header locked on the judged movement (never jump ahead to next movement!)
  const showingReveal = Boolean(state.awaitingNext && state.lastOutcome);
  const c = showingReveal ? state.lastOutcome.caseObj : getActiveCase(sh);
  const narrow = typeof window !== "undefined" && window.innerWidth <= 520;
  const isGuide = Boolean(c && c.isTutorial);

  if (sh.finished && sh.won) {
    $("hud-hour").textContent = narrow ? "06:00 Sunrise" : "06:00 AM · Sunrise — Shift Complete";
  } else {
    $("hud-hour").textContent = narrow
      ? (isGuide ? "Guide" : (c ? "H" + c.hour : "Done"))
      : (c ? c.hourLabel : "Shift over");
  }

  $("hud-case").hidden = narrow && isGuide;
  const shownNum = showingReveal
    ? (c && c.caseNum ? c.caseNum : sh.index)
    : Math.min(sh.index + 1, sh.cases.length);
  $("hud-case").textContent = isGuide
    ? "Guide"
    : (narrow ? `${shownNum}/${sh.cases.length}` : `${shownNum} / ${sh.cases.length}`);

  $("hud-streak").textContent = "Streak " + sh.streak;

  const fill = $("hud-trust-fill");
  fill.style.width = sh.trust + "%";
  fill.className = "trust-fill" + (sh.trust <= 34 ? " bad" : (sh.trust <= 67 ? " warn" : ""));
  $("hud-trust-val").textContent = sh.trust + "%";

  const timerEl = $("hud-timer");
  if (showingReveal) {
    // Stop and hide timer during reveal so it never sits frozen on a red countdown
    timerEl.hidden = true;
  } else if (!sh.timedMode || !c || c.isTutorial) {
    timerEl.hidden = false;
    timerEl.textContent = "Untimed";
    timerEl.className = "hud-chip mono";
  } else {
    timerEl.hidden = false;
    timerEl.textContent = Math.max(0, state.caseSecondsLeft) + "s";
    timerEl.className = "hud-chip mono" + (state.caseSecondsLeft <= 6 ? " bad" : (state.caseSecondsLeft <= 12 ? " warn" : ""));
  }

  const checksEl = $("hud-checks");
  const maxB = c ? c.inspectionBudget : 3;
  const rem = showingReveal ? (state.lastChecksLeft ?? 0) : remainingInspections(sh);
  checksEl.textContent = (typeof window !== "undefined" && window.innerWidth <= 380)
    ? `${rem}/${maxB} left`
    : `Checks ${rem}/${maxB}`;
  checksEl.className = "hud-chip mono" + (rem === 0 && !showingReveal ? " warn" : "");

  const untimedBtn = $("shift-untimed-btn");
  untimedBtn.textContent = sh.timedMode ? "Timed" : "Untimed";
  untimedBtn.setAttribute("aria-pressed", String(!sh.timedMode));

  const pauseBtn = $("shift-pause-btn");
  pauseBtn.textContent = sh.paused ? "Resume" : "Pause";
  pauseBtn.setAttribute("aria-pressed", String(sh.paused));
}

function renderStationReadout(station, blockedMsg = null) {
  const sh = state.shift;
  if (sh.overtime) ensureOvertimeCase(sh, state.history);
  const c = getActiveCase(sh);
  state.consequenceActive = false;
  const hintEl = $("consequence-hint");
  if (hintEl) hintEl.hidden = true;
  if (!c) return;

  const titleEl = $("clue-readout-title");
  const bodyEl = $("clue-readout-body");
  const overviewBtn = $("room-overview-btn");
  if (overviewBtn) overviewBtn.hidden = !station;

  const focusSet = new Set(c.focusStations || []);
  document.querySelectorAll(".station-tab").forEach((b) => {
    const st = b.dataset.station;
    const isAct = st === station;
    const isChk = sh.inspected.has(st);
    const isCue = (c.isTutorial || c.hour <= 1) && focusSet.has(st) && !isChk;
    b.classList.toggle("active", isAct);
    b.classList.toggle("checked", isChk);
    b.classList.toggle("cued", isCue);
    b.setAttribute("aria-selected", String(isAct));
  });

  if (blockedMsg) {
    titleEl.textContent = "No checks left for this movement";
    bodyEl.textContent = blockedMsg;
    return;
  }

  if (!station) {
    const dirWord = c.direction === "in" ? "Deposit IN" : "Withdrawal OUT";
    titleEl.textContent = `${c.headline} · ${dirWord}`;
    const remChecks = remainingInspections(sh);
      bodyEl.textContent = c.roomCue + ` (You have ${remChecks} ${remChecks === 1 ? "check" : "checks"} — tap any glowing object in the 3D room or a station tab.)`;
    return;
  }

  if (station === STATIONS.RECEIPT) {
    const dirWord = c.direction === "in" ? "Money in" : "Money out";
    titleEl.textContent = `Receipt · ${c.movementRole}`;
    bodyEl.textContent = `Before ${c.beforeText} · ${dirWord} ${c.deltaText} · After ${c.afterText}. Check if Before + Change equals After.`;
    return;
  }

  if (station === STATIONS.BADGE) {
    if (!c.badgeReadable) {
      titleEl.textContent = "Badge scanner · Unreadable";
      bodyEl.textContent = "The scanner could not read this badge. Without proof either way, call Unknown.";
      return;
    }
    const listText = c.badgeApproved
      ? "This badge is on the approved guest list."
      : "This badge is NOT on the approved guest list.";
    titleEl.textContent = `Badge · ${c.badgeName}`;
    bodyEl.textContent = `${listText} Job: ${c.badgeRole}. This delivery is a ${c.movementRole.toLowerCase()}.`;
    return;
  }

  if (station === STATIONS.SCALE) {
    const lockText = c.vaultFrozen ? "FROZEN" : "Open";
    const sealText = c.sealIntact ? "Sealed" : "UNLOCKED";
    titleEl.textContent = "Tank scale & vault lock";
    const compareText = sh.inspected.has(STATIONS.RECEIPT)
      ? `Receipt After says ${c.afterText}.`
      : "Check the Receipt to see if both totals match.";
    bodyEl.textContent = `Tank holds ${c.scaleText}. ${compareText} Door lock: ${lockText}. Code lock: ${sealText}.`;
    return;
  }

  // Chain Log Monitor
  if (!c.monitorAvailable) {
    titleEl.textContent = "Chain Log · Offline";
    bodyEl.textContent = "The previous total and time are missing for this training delivery. Call Unknown.";
    return;
  }
  titleEl.textContent = `Chain Log · ${c.monitorTimeLabel}`;
  const startCompare = sh.inspected.has(STATIONS.RECEIPT)
    ? `Receipt starts at ${c.beforeText}.`
    : "Check the Receipt to see if the starting total connects.";
  bodyEl.textContent = `${c.monitorPrevLabel}. ${startCompare} Timing: ${c.monitorGapLabel}.`;
}

function handleSelectStation(station) {
  const sh = state.shift;
  if (!sh || sh.finished || state.awaitingNext || sh.paused) return;
  const res = inspectStation(sh, station);
  if (!res.ok) {
    sound.playWrong();
    renderStationReadout(state.activeStation, "You used all available checks for this movement. Use the clues you already inspected to make your call.");
    updatePlayHud();
    return;
  }
  state.activeStation = station;
  sound.playTick();
  if (state.room) {
    state.room.setInspected(sh.inspected, station);
  }
  renderStationReadout(station);
  updatePlayHud();
}

function handleRoomOverview() {
  const sh = state.shift;
  if (!sh || sh.finished || state.awaitingNext) return;
  state.activeStation = null;
  if (state.room) state.room.focusOverview();
  renderStationReadout(null);
}

function startCaseClock() {
  stopCaseTimer();
  const sh = state.shift;
  const c = getActiveCase(sh);
  if (!sh || !c || !sh.timedMode || c.isTutorial) return;
  state.caseSecondsLeft = c.timeLimitSec;
  updatePlayHud();
  state.caseTimer = setInterval(() => {
    if (!state.shift || state.shift.paused || state.awaitingNext || state.shift.finished) return;
    state.caseSecondsLeft -= 1;
    updatePlayHud();
    if (state.caseSecondsLeft <= 0) {
      stopCaseTimer();
      handleVerdict("timeout", true);
    }
  }, 1000);
}

function renderActiveCase() {
  const sh = state.shift;
  if (!sh) return;
  $("guard-idle").hidden = true;

  if (sh.finished) {
    stopCaseTimer();
    $("guard-active").hidden = true;
    renderShiftSummary();
    return;
  }

  const c = getActiveCase(sh);
  if (state.revealTimer) { clearTimeout(state.revealTimer); state.revealTimer = null; }
  state.awaitingNext = false;
  state.lastOutcome = null;
  state.activeStation = null;

  $("guard-summary").hidden = true;
  $("guard-active").hidden = false;
  $("case-feedback").hidden = true;
  $("play-controls-dock").hidden = false;
  $("tutorial-banner").hidden = !c.isTutorial;

  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = false; });

  const isBlackout = Boolean(c.blackout);
  const bBanner = $("blackout-banner");
  if (bBanner) {
    if (state.blackoutBannerTimer) { clearTimeout(state.blackoutBannerTimer); state.blackoutBannerTimer = null; }
    if (isBlackout && !state.blackoutAnnounced) {
      state.blackoutAnnounced = true;
      bBanner.hidden = false;
      bBanner.classList.remove("is-fading");
      state.blackoutBannerTimer = setTimeout(() => {
        bBanner.classList.add("is-fading");
        setTimeout(() => { bBanner.hidden = true; }, 450);
      }, 2800);
    } else if (!isBlackout) {
      state.blackoutAnnounced = false;
      bBanner.hidden = true;
      bBanner.classList.remove("is-fading");
    }
  }
  if (state.room) {
    state.room.setPaused(sh.paused);
    state.room.setLightingMode(isBlackout ? "blackout" : "normal");
    state.room.setCase(c, sh.inspected);
  }

  state.caseSecondsLeft = c.timeLimitSec;
  renderStationReadout(null);
  updatePlayHud();

  if (sh.timedMode && !c.isTutorial) startCaseClock();
  else stopCaseTimer();
}

function handleVerdict(verdict, timedOut = false) {
  const sh = state.shift;
  if (!sh || sh.finished || state.awaitingNext) return;
  if (sh.paused && !timedOut) return;
  stopCaseTimer();

  if (state.awaitingNext || state.consequenceActive) return;
  state.lastChecksLeft = remainingInspections(sh);
  const out = submitDecision(sh, verdict, { timedOut, history: state.history });
  if (!out) return;

  state.lastOutcome = out;
  state.awaitingNext = true;
  state.consequenceActive = true;
  const foldEl = $("facts-fold");
  if (foldEl) foldEl.open = false;
  const c = out.caseObj;
  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = true; });
  $("play-controls-dock").hidden = true;
  $("tutorial-banner").hidden = true;
  const overviewBtn = $("room-overview-btn");
  if (overviewBtn) overviewBtn.hidden = true;

  const fb = $("case-feedback");
  fb.className = "case-feedback " + (out.correct ? "correct" : "wrong");
  const takeawayEl = $("feedback-takeaway");
  if (takeawayEl) takeawayEl.textContent = c.takeaway || c.explanation;
  fb.hidden = true;

  const hintEl = $("consequence-hint");
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (hintEl) hintEl.hidden = reduced;

  const finishConsequenceReveal = () => {
    state.consequenceActive = false;
    if (hintEl) hintEl.hidden = true;
    if (state.awaitingNext) {
      fb.hidden = false;
      const nb = $("next-case-btn");
      if (nb) nb.focus();
    }
  };

  if (state.room) {
    state.room.setInspected(new Set([STATIONS.RECEIPT, STATIONS.BADGE, STATIONS.SCALE, STATIONS.MONITOR]), null);
    if (sh.finished && sh.won) state.room.setLightingMode("sunrise");
    const isSunriseWin = Boolean(sh.finished && sh.won);
    state.room.playConsequence({
      verdict: timedOut ? "suspicious" : verdict,
      correct: out.correct,
      direction: c.direction,
      onDone: isSunriseWin && !reduced ? () => {
        // Hold briefly so the sunrise camera rise + light shafts play out (~2.8s total, skippable via Enter/tap)
        setTimeout(() => { if (state.consequenceActive) finishConsequenceReveal(); }, 1350);
      } : finishConsequenceReveal,
    });
  } else {
    finishConsequenceReveal();
  }

  // Fallback timer so reveal ALWAYS fires even if tab/raf is throttled
  if (state.revealTimer) clearTimeout(state.revealTimer);
  state.revealTimer = setTimeout(() => {
    if (state.consequenceActive) {
      if (state.room) state.room.skipConsequence();
      finishConsequenceReveal();
    }
  }, reduced ? 20 : (sh.finished && sh.won ? 2900 : 1650));

  if (out.timedOut) {
    $("feedback-verdict").textContent = `Time ran out — Expected ${out.expected.toUpperCase()} (-34% trust)`;
  } else if (out.correct) {
    $("feedback-verdict").textContent = out.isTutorial
      ? `Practice check confirmed — ${out.expected.toUpperCase()}.`
      : `Right call — ${out.expected.toUpperCase()}`;
  } else {
    $("feedback-verdict").textContent = out.isTutorial
      ? `Practice check noted — expected ${out.expected.toUpperCase()} (no trust lost in guide).`
      : `Wrong call — Expected ${out.expected.toUpperCase()} (you chose ${out.chosen.toUpperCase()}, -34% trust)`;
  }

  const badge = $("feedback-source-badge");
  if (c.isChanged) {
    badge.textContent = "CHANGED FOR TRAINING";
    badge.className = "source-badge drill";
  } else {
    badge.textContent = "REAL · SOLANA MAINNET";
    badge.className = "source-badge real";
  }

  $("feedback-evidence").textContent = c.explanation;
  const factsEl = $("feedback-facts");
  if (factsEl) {
    if (!c.isChanged && Array.isArray(c.solanaFacts) && c.solanaFacts.length > 0) {
      factsEl.hidden = false;
      factsEl.innerHTML = "<strong>Facts from Solana mainnet:</strong><ul>" +
        c.solanaFacts.map((f) => "<li>" + esc(f) + "</li>").join("") +
        "</ul>";
    } else {
      factsEl.hidden = false;
      factsEl.innerHTML = "<strong>Training drill:</strong> " + esc(c.changeSummary || "Changed for practice — no real Solana record.");
    }
  }
  $("feedback-tech").textContent = c.techDetail;

  // NEVER show a real signature or explorer link on a changed case!
  $("feedback-explorer").innerHTML = (!c.isChanged && c.signature)
    ? txLink(c.signature, "View on Solana Explorer →")
    : '<span class="fine">Training drill · no real account</span>';

  const nextBtn = $("next-case-btn");
  if (sh.finished) {
    if (sh.won) {
      nextBtn.textContent = "View winning shift card →";
      const hourChip = $("hud-hour");
      if (hourChip) hourChip.textContent = "06:00 AM · Sunrise — Shift Complete";
      const bBanner = $("blackout-banner");
      if (bBanner) bBanner.hidden = true;
      if (state.room) {
        state.room.focusOverview();
        state.room.setLightingMode("sunrise");
      }
    } else {
      nextBtn.textContent = "View shift report (Trust 0%) →";
    }
  } else if (out.isTutorial) {
    nextBtn.textContent = "Start Hour 1 (12 movements) →";
  } else {
    nextBtn.textContent = "Next movement →";
  }

  updatePlayHud();
  nextBtn.focus();

  if (!out.correct) {
    sound.playWrongConsequence();
  } else if (sh.finished && sh.won) {
    sound.playSunrise();
  } else if (verdict === VERDICTS.NORMAL) {
    sound.playVerdictNormal();
  } else if (verdict === VERDICTS.SUSPICIOUS) {
    sound.playVerdictSuspicious();
  } else {
    sound.playVerdictUnknown();
  }
}

function renderShiftSummary() {
  const sh = state.shift;
  if (!sh) return;
  const info = gradeShift(sh);
  recordShiftOutcome(sh);

  $("guard-summary").hidden = false;
  const badgeEl = $("summary-badge");
  badgeEl.textContent = info.badge;
  badgeEl.className = "grade-circle mono" + (sh.won ? "" : " loss");

  $("summary-eyebrow").textContent = sh.overtime
    ? `Overtime Ended · ${sh.score} Cases Cleared`
    : (sh.won ? "Sunrise Reached · Shift Won" : "Trust Hit 0% · Shift Lost");
  $("summary-grade").textContent = info.rank;
  $("summary-note").textContent = info.note;

  $("summary-score").textContent = sh.overtime ? `${sh.score} cleared` : `${sh.score} / ${sh.cases.length}`;
  const modeTag = $("summary-mode-tag");
  if (modeTag) {
    modeTag.textContent = sh.mode === "daily"
      ? `DAILY SHIFT · ${sh.dailyDate} UTC`
      : sh.overtime
        ? `ENDLESS OVERTIME · ${sh.score} CLEARED`
        : "STANDARD 3-HOUR SHIFT";
  }
  $("summary-streak").textContent = String(sh.bestStreak);
  $("summary-trust").textContent = sh.trust + "%";
  $("summary-missed").textContent = sh.missedClues.length > 0 ? sh.missedClues[0] : "None — spotless watch";

  // Render inline preview of the Shareable Result Card PNG
  if (state.room && sh.won) state.room.setLightingMode("sunrise");
  if (state.data) {
    const cardCanvas = drawShiftCard({
      shift: sh,
      gradeInfo: info,
      vaultText: Number(state.data.vault.amountText).toFixed(2),
    });
    const imgEl = $("summary-card-img");
    if (imgEl) imgEl.src = cardCanvas.toDataURL("image/png");
  }

  $("summary-log").innerHTML = sh.results.map((r) => {
    const c = r.caseObj;
    const tag = c.isChanged
      ? '<span class="source-badge drill">CHANGED</span>'
      : '<span class="source-badge real">REAL</span>';
    const mark = r.correct
      ? '<span style="color:var(--green)">✓ Right</span>'
      : '<span style="color:var(--red)">✗ ' + esc(r.timedOut ? "Timed out" : "Expected " + r.expected) + "</span>";
    const link = (!c.isChanged && c.signature) ? " · " + txLink(c.signature, "Explorer") : "";
    return '<div class="summary-row"><span>' + tag + " H" + c.hour + " · " + esc(c.headline) + link + "</span><span>" + mark + "</span></div>";
  }).join("");
}

function setPaused(paused) {
  const sh = state.shift;
  if (!sh || sh.finished) return;
  sh.paused = Boolean(paused);
  if (state.room) state.room.setPaused(sh.paused);
  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = sh.paused || state.awaitingNext; });
  updatePlayHud();
}


const STORAGE_KEY = "percolator_watch_guard_v1";

function loadDeviceRecords() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { overtimeUnlocked: false, overtimeBest: 0, dailyStreak: 0, lastDailyWinDate: null };
    const parsed = JSON.parse(raw);
    return {
      overtimeUnlocked: Boolean(parsed.overtimeUnlocked),
      overtimeBest: Math.max(0, Number(parsed.overtimeBest) || 0),
      dailyStreak: Math.max(0, Number(parsed.dailyStreak) || 0),
      lastDailyWinDate: parsed.lastDailyWinDate || null,
    };
  } catch {
    return { overtimeUnlocked: false, overtimeBest: 0, dailyStreak: 0, lastDailyWinDate: null };
  }
}

function saveDeviceRecords(rec) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
  } catch {}
}

function recordShiftOutcome(sh) {
  const rec = loadDeviceRecords();
  if (sh.overtime) {
    if (sh.score > rec.overtimeBest) rec.overtimeBest = sh.score;
  } else if (sh.won) {
    rec.overtimeUnlocked = true;
    if (sh.mode === "daily" && sh.dailyDate) {
      if (rec.lastDailyWinDate !== sh.dailyDate) {
        const prev = rec.lastDailyWinDate ? new Date(rec.lastDailyWinDate + "T00:00:00Z") : null;
        const curr = new Date(sh.dailyDate + "T00:00:00Z");
        const diffDays = prev ? Math.round((curr - prev) / 86400000) : 0;
        rec.dailyStreak = diffDays === 1 ? rec.dailyStreak + 1 : 1;
        rec.lastDailyWinDate = sh.dailyDate;
      }
    }
  }
  saveDeviceRecords(rec);
  syncDeviceRecordsUI();
  return rec;
}

function syncDeviceRecordsUI() {
  const rec = loadDeviceRecords();
  const todayUtc = getUtcDateKey();
  const dateEl = $("daily-date-label");
  if (dateEl) dateEl.textContent = todayUtc;
  const streakEl = $("rec-daily-streak");
  if (streakEl) streakEl.textContent = String(rec.dailyStreak);
  const otEl = $("rec-overtime-best");
  if (otEl) otEl.textContent = rec.overtimeBest > 0 ? `${rec.overtimeBest} cases` : "—";

  const otBtn = $("start-overtime-btn");
  if (otBtn) {
    otBtn.disabled = !rec.overtimeUnlocked;
    otBtn.textContent = rec.overtimeUnlocked
      ? `Overtime (Best: ${rec.overtimeBest})`
      : "Overtime (Win to unlock)";
  }
  const sumOtBtn = $("summary-overtime-btn");
  if (sumOtBtn) {
    sumOtBtn.hidden = !rec.overtimeUnlocked;
  }
  const sumRec = $("summary-device-records");
  if (sumRec) {
    sumRec.textContent = `Saved on this device · Daily streak: ${rec.dailyStreak} · Overtime best: ${rec.overtimeBest > 0 ? rec.overtimeBest + " cases" : "—"}`;
  }
}

function startNewShift({ includeTutorial = true, mode = "standard" } = {}) {
  if (!state.history) return;
  stopCaseTimer();
  state.consequenceActive = false;
  state.awaitingNext = false;
  const untimedChecked = $("untimed-checkbox") ? $("untimed-checkbox").checked : false;
  if (mode === "daily") {
    state.shift = createDailyShift(state.history, getUtcDateKey(), { timedMode: !untimedChecked });
  } else if (mode === "overtime") {
    state.shift = createOvertimeShift(state.history, Date.now() ^ Math.floor(Math.random() * 1e9), {
      timedMode: !untimedChecked,
    });
  } else {
    state.shift = createShift(state.history, Date.now() ^ Math.floor(Math.random() * 1e9), {
      timedMode: !untimedChecked,
      includeTutorial,
    });
  }
  setFocusMode(true);
  renderActiveCase();
}

function exitShift() {
  stopCaseTimer();
  setFocusMode(false);
  $("guard-active").hidden = true;
  $("guard-summary").hidden = true;
  $("guard-idle").hidden = false;
  state.shift = null;
}

/* ==================== TIME REPLAY ==================== */
function renderReplayAt(idx, animateVault = true) {
  if (!state.history || !state.history.events.length) return;
  const events = state.history.events;
  const safe = Math.max(0, Math.min(events.length - 1, idx));
  state.replayIndex = safe;

  const ev = events[safe];
  const slider = $("replay-slider");
  if (slider) {
    slider.max = String(events.length - 1);
    slider.value = String(safe);
  }
  const pos = $("replay-pos");
  if (pos) pos.textContent = `${safe + 1} / ${events.length}`;

  $("rp-utc").textContent = ev.utc.replace("T", " ").replace(".000Z", " UTC");
  $("rp-phase").textContent = ev.phase === "setup" ? "Pre-round setup deposit" : "Round 17 live movement";

  const deltaEl = $("rp-delta");
  deltaEl.textContent = fmtSignedMoney(ev.deltaUsd);
  deltaEl.style.color = ev.direction === "in" ? "var(--green)" : "var(--amber)";
  $("rp-balance").textContent = "Balance: $" + grouped(ev.balanceAfterUsd);

  $("rp-program").textContent = ev.programName;
  $("rp-ix").textContent = ev.instructionType + " (" + ev.instructionCode + ")";
  $("rp-sig").innerHTML = txLink(ev.signature, short(ev.signature, 10, 8));

  let note = ev.knownAccounts && ev.knownAccounts.length
    ? "Accounts: " + ev.knownAccounts.join(", ")
    : "Certified Percolator program";
  if (ev.poolProof) {
    const before = (Number(ev.poolProof.poolBeforeMicro) / 1e6).toFixed(2);
    const after = (Number(ev.poolProof.poolAfterMicro) / 1e6).toFixed(2);
    note = `Pool proof (0x34/0x35): $${before} → $${after}`;
  }
  $("rp-note").textContent = note;

  drawReplayChart($("replay-canvas"), events, safe);

  const fillBar = $("replay-fill-bar");
  const fillVal = $("replay-fill-val");
  const deltaPill = $("replay-delta-pill");
  const pct = Math.max(2, Math.min(100, (Number(ev.balanceAfterUsd) / 10000) * 100));
  if (fillBar) fillBar.style.setProperty("--fill", pct.toFixed(1) + "%");
  if (fillVal) fillVal.textContent = fmtMoney(ev.balanceAfterUsd);
  if (deltaPill) {
    deltaPill.textContent = fmtSignedMoney(ev.deltaUsd);
    deltaPill.style.color = ev.direction === "in" ? "var(--green)" : "var(--amber)";
  }

  if (animateVault && state.scene && state.alarmFixtureId === "live") {
    state.scene.setBalance(Number(ev.balanceAfterUsd), Number(ev.deltaUsd));
  }
}

function stopReplay() {
  state.replayPlaying = false;
  if (state.replayTimer) {
    clearInterval(state.replayTimer);
    state.replayTimer = null;
  }
  const btn = $("replay-play");
  if (btn) {
    btn.textContent = "Play";
    btn.setAttribute("aria-pressed", "false");
  }
}

function startReplay() {
  if (!state.history || !state.history.events.length) return;
  if (state.replayIndex >= state.history.events.length - 1) renderReplayAt(0, true);
  state.replayPlaying = true;
  const btn = $("replay-play");
  if (btn) {
    btn.textContent = "Pause";
    btn.setAttribute("aria-pressed", "true");
  }
  const stepMs = state.replaySpeed === 12 ? 45 : (state.replaySpeed === 4 ? 130 : 380);
  if (state.replayTimer) clearInterval(state.replayTimer);
  state.replayTimer = setInterval(() => {
    if (state.replayIndex >= state.history.events.length - 1) {
      stopReplay();
      return;
    }
    renderReplayAt(state.replayIndex + 1, true);
  }, stepMs);
}

function initReplay() {
  if (!state.history || !state.history.events.length) return;
  const events = state.history.events;

  const sub = $("replay-subtitle");
  if (sub) {
    sub.textContent = `All ${events.length} real balance-changing mainnet transactions (${state.history.summary.setupCount} setup + ${state.history.summary.roundCount} Round 17), reconciled from $0.00 to $${grouped(state.history.liveBalanceUsd)} with ${state.history.summary.gaps.length} gaps.`;
  }
  const heroRec = $("hero-reconciled");
  if (heroRec) heroRec.textContent = `${events.length} real moves tracked`;

  const slider = $("replay-slider");
  slider.addEventListener("input", () => { stopReplay(); renderReplayAt(Number(slider.value), true); });
  $("replay-play").addEventListener("click", () => { if (state.replayPlaying) stopReplay(); else startReplay(); sound.playTick(); });
  $("replay-prev").addEventListener("click", () => { stopReplay(); renderReplayAt(state.replayIndex - 1, true); sound.playTick(); });
  $("replay-next").addEventListener("click", () => { stopReplay(); renderReplayAt(state.replayIndex + 1, true); sound.playTick(); });

  document.querySelectorAll(".speed-btn").forEach((b) => {
    b.addEventListener("click", () => {
      state.replaySpeed = Number(b.dataset.speed) || 1;
      document.querySelectorAll(".speed-btn").forEach((x) => {
        const on = x === b;
        x.classList.toggle("active", on);
        x.setAttribute("aria-pressed", String(on));
      });
      if (state.replayPlaying) startReplay();
    });
  });

  const findMilestone = (name) => {
    if (name === "setup") return Math.max(0, state.history.summary.setupCount - 1);
    if (name === "round-start") return Math.max(0, events.findIndex((e) => e.phase === "round"));
    if (name === "dec26-topup") return Math.max(0, events.findIndex((e) => e.utc.startsWith("2026-12-26T09:51:")));
    if (name === "reward") return Math.max(0, events.findIndex((e) => e.kind === "reward-auction"));
    return events.length - 1;
  };
  document.querySelectorAll(".milestone-btn").forEach((b) => {
    b.addEventListener("click", () => { stopReplay(); renderReplayAt(findMilestone(b.dataset.milestone), true); sound.playTick(); });
  });

  const canvas = $("replay-canvas");
  let dragging = false;
  const scrubFromClientX = (clientX) => {
    const rect = canvas.getBoundingClientRect();
    const padL = 54;
    const padR = 16;
    const rel = Math.max(0, Math.min(1, (clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR)));
    stopReplay();
    renderReplayAt(Math.round(rel * (events.length - 1)), true);
  };
  canvas.addEventListener("pointerdown", (e) => { dragging = true; canvas.setPointerCapture(e.pointerId); scrubFromClientX(e.clientX); });
  canvas.addEventListener("pointermove", (e) => { if (dragging) scrubFromClientX(e.clientX); });
  canvas.addEventListener("pointerup", () => { dragging = false; });
  canvas.addEventListener("pointercancel", () => { dragging = false; });
  canvas.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); stopReplay(); renderReplayAt(state.replayIndex - 1, true); }
    else if (e.key === "ArrowRight") { e.preventDefault(); stopReplay(); renderReplayAt(state.replayIndex + 1, true); }
    else if (e.key === "Home") { e.preventDefault(); stopReplay(); renderReplayAt(0, true); }
    else if (e.key === "End") { e.preventDefault(); stopReplay(); renderReplayAt(events.length - 1, true); }
    else if (e.key === " ") { e.preventDefault(); if (state.replayPlaying) stopReplay(); else startReplay(); }
  });

  renderReplayAt(events.length - 1, false);
}

/* ==================== SNAPSHOT EXPORT & CARDS ==================== */
function exportJson() {
  const d = state.data;
  if (!d) return "{}";
  return JSON.stringify({
    mode: state.mode,
    slot: d.slot,
    blockTime: d.blockTime,
    vault: d.vault,
    programs: d.programs.map((p) => ({ name: p.name, address: p.address, burned: p.burned, hashMatches: p.hashMatches })),
    historySummary: state.history ? state.history.summary : null,
  }, null, 2);
}

async function copyText(text, noteEl, label) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  if (noteEl) {
    noteEl.textContent = label;
    setTimeout(() => { if (noteEl.textContent === label) noteEl.textContent = ""; }, 2600);
  }
}

function downloadCanvasPng(canvas, filename, noteEl) {
  const url = canvas.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  if (noteEl) {
    noteEl.textContent = "Saved " + filename;
    setTimeout(() => { noteEl.textContent = ""; }, 2600);
  }
}

function drawSnapshotCard() {
  const d = state.data;
  const c = document.createElement("canvas");
  c.width = 1200;
  c.height = 630;
  const g = c.getContext("2d");
  const mono = "ui-monospace, Menlo, Consolas, monospace";
  const sans = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  g.fillStyle = "#080f12";
  g.fillRect(0, 0, 1200, 630);
  g.strokeStyle = "#1f3238";
  g.lineWidth = 2;
  g.strokeRect(24, 24, 1152, 582);

  g.fillStyle = "#2ef2a0";
  g.font = "700 18px " + mono;
  g.fillText("PERCOLATOR WATCH · SOLANA MAINNET ROUND 17", 64, 86);
  g.fillStyle = "#edf4f2";
  g.font = "800 72px " + mono;
  g.fillText("$" + grouped(d.vault.amountText), 64, 190);
  g.fillStyle = "#93aba5";
  g.font = "500 24px " + sans;
  g.fillText("DEX USDC Vault · Start prize $6,504.00 · Read-only watch", 64, 240);

  const burned = d.programs.filter((p) => p.burned).length;
  const matched = d.programs.filter((p) => p.hashMatches).length;
  g.fillStyle = "#2ef2a0";
  g.font = "600 26px " + mono;
  g.fillText(`Programs: ${burned}/${d.programs.length} burned · ${matched}/${d.programs.length} hashes match`, 64, 340);
  g.fillStyle = "#edf4f2";
  g.font = "500 22px " + mono;
  g.fillText("Slot " + Number(d.slot).toLocaleString("en-US") + " · " + (d.blockTime ? utc(d.blockTime) : d.capturedAtUtc), 64, 400);
  g.fillStyle = "#6f8681";
  g.font = "500 16px " + mono;
  g.fillText("beautyofhelin.github.io/percolator-watch · No wallet connection · No tracking", 64, 566);
  return c;
}

/* ==================== LIVE RPC SCAN & AUTO-REFRESH ==================== */
let autoTimer = null;
let autoSeconds = 60;

async function scanLive() {
  const rescanBtn = $("rescan");
  if (rescanBtn) rescanBtn.disabled = true;
  state.failures = [];
  try {
    const live = await scanMainnet(state.round, state.customRpc ? { rpc: state.customRpc } : {});
    state.data = live;
    state.mode = "live";
    setBanner("", "");
  } catch (e) {
    state.failures.push(String(e && e.message ? e.message : e));
    state.mode = "snapshot";
    setBanner("Cannot reach public Solana mainnet RPC right now. Showing last verified snapshot instead (no false vault alarm).", "warn");
  } finally {
    if (rescanBtn) rescanBtn.disabled = false;
    renderAll();
  }
}

function toggleAuto() {
  const btn = $("auto");
  const cd = $("countdown");
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
    btn.textContent = "Auto-refresh: Off";
    btn.setAttribute("aria-pressed", "false");
    cd.hidden = true;
    return;
  }
  autoSeconds = 60;
  btn.textContent = "Auto-refresh: On";
  btn.setAttribute("aria-pressed", "true");
  cd.hidden = false;
  cd.textContent = countdownLabel(autoSeconds);
  autoTimer = setInterval(() => {
    autoSeconds -= 1;
    if (autoSeconds <= 0) {
      autoSeconds = 60;
      scanLive();
    }
    cd.textContent = countdownLabel(autoSeconds);
  }, 1000);
}

/* ==================== GLOBAL KEYBOARD & BOOTSTRAP ==================== */
function bindEvents() {
  const soundBtn = $("sound-toggle");
  const toggleSound = () => {
    sound.setEnabled(!sound.enabled);
    soundBtn.setAttribute("aria-pressed", String(sound.enabled));
    $("sound-label").textContent = sound.enabled ? "Sound: On" : "Sound: Off";
    if (sound.enabled) sound.playTick();
  };
  soundBtn.addEventListener("click", toggleSound);

  // Hero CTAs
  $("start-shift-btn").addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: true }); });
  function openFoldForTarget(targetEl) {
    if (!targetEl) return;
    const ancestorFold = targetEl.closest ? targetEl.closest("details.tech-fold") : null;
    if (ancestorFold) ancestorFold.open = true;
    const childFold = targetEl.querySelector ? targetEl.querySelector("details.tech-fold") : null;
    if (childFold) childFold.open = true;
    if (targetEl.id === "replay" || (ancestorFold && ancestorFold.id === "fold-replay")) {
      requestAnimationFrame(() => {
        if (state.history) drawReplayChart($("replay-canvas"), state.history.events, state.replayIndex);
      });
    }
  }

  function jumpToTarget(id, flash = false) {
    if (!id) return;
    const el = document.getElementById(id);
    if (!el) return;
    if (id.startsWith("proved-") || id.startsWith("assumed-")) {
      applyFilter("all");
    }
    openFoldForTarget(el);
    requestAnimationFrame(() => {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      if (flash) {
        el.classList.remove("flash");
        void el.offsetWidth;
        el.classList.add("flash");
      }
    });
  }

  // Redraw replay canvas whenever its fold is opened manually
  const replayFold = $("fold-replay");
  if (replayFold) {
    replayFold.addEventListener("toggle", () => {
      if (replayFold.open && state.history) {
        requestAnimationFrame(() => drawReplayChart($("replay-canvas"), state.history.events, state.replayIndex));
      }
    });
  }

  // Wire top nav and any hash anchor links to auto-open folded technical sections
  document.querySelectorAll('a[href^="#"]').forEach((a) => {
    const href = a.getAttribute("href");
    if (!href || href.length < 2) return;
    const targetId = a.dataset.target || href.slice(1);
    const isMapLink = !!a.closest(".map");
    a.addEventListener("click", (e) => {
      const targetEl = document.getElementById(targetId);
      if (!targetEl) return;
      e.preventDefault();
      jumpToTarget(targetId, isMapLink);
    });
  });

  if (location.hash && location.hash.length > 1) {
    jumpToTarget(location.hash.slice(1), false);
  }
  window.addEventListener("hashchange", () => {
    if (location.hash && location.hash.length > 1) jumpToTarget(location.hash.slice(1), false);
  });

  // Audit Proved/Assumed filter pills
  document.querySelectorAll(".pills .pill").forEach((b) => {
    b.addEventListener("click", () => {
      sound.playTick();
      applyFilter(b.dataset.filter || "all");
    });
  });

  $("jump-replay-btn").addEventListener("click", () => { sound.playTick(); jumpToTarget("replay", false); });

  // Shift launch & controls
  syncDeviceRecordsUI();
  $("guard-begin-btn").addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: true, mode: "standard" }); });
  const dailyBtn = $("start-daily-btn");
  if (dailyBtn) dailyBtn.addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false, mode: "daily" }); });
  const otBtn = $("start-overtime-btn");
  if (otBtn) otBtn.addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false, mode: "overtime" }); });
  const sumDailyBtn = $("summary-daily-btn");
  if (sumDailyBtn) sumDailyBtn.addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false, mode: "daily" }); });
  const sumOtBtn = $("summary-overtime-btn");
  if (sumOtBtn) sumOtBtn.addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false, mode: "overtime" }); });
  const roomCanvasEl = $("room-canvas");
  if (roomCanvasEl) {
    roomCanvasEl.addEventListener("pointerdown", () => {
      if (state.consequenceActive && state.room) {
        state.room.skipConsequence();
      }
    });
  }
  $("guard-begin-fast-btn").addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false }); });
  $("new-shift-btn").addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false }); });
  $("shift-exit-btn").addEventListener("click", () => { sound.playTick(); exitShift(); });
  $("summary-exit-btn").addEventListener("click", () => { sound.playTick(); exitShift(); });
  $("skip-tutorial-btn").addEventListener("click", () => {
    if (!state.shift) return;
    state.shift.tutorialDone = true;
    state.shift.inspected = new Set();
    sound.playTick();
    renderActiveCase();
  });

  $("shift-pause-btn").addEventListener("click", () => {
    if (!state.shift || state.shift.finished) return;
    setPaused(!state.shift.paused);
    sound.playTick();
  });
  $("shift-untimed-btn").addEventListener("click", () => {
    if (!state.shift || state.shift.finished) return;
    state.shift.timedMode = !state.shift.timedMode;
    if (state.shift.timedMode) startCaseClock();
    else stopCaseTimer();
    updatePlayHud();
    sound.playTick();
  });

  document.querySelectorAll(".station-tab").forEach((b) => {
    b.addEventListener("click", () => handleSelectStation(b.dataset.station));
  });
  document.querySelectorAll(".verdict-btn").forEach((b) => {
    b.addEventListener("click", () => handleVerdict(b.dataset.verdict));
  });
  $("next-case-btn").addEventListener("click", () => { sound.playTick(); renderActiveCase(); });
  const ovBtn = $("room-overview-btn");
  if (ovBtn) ovBtn.addEventListener("click", () => { sound.playTick(); handleRoomOverview(); });

  $("download-shift-card").addEventListener("click", () => {
    if (!state.shift || !state.data) return;
    const canvas = drawShiftCard({
      shift: state.shift,
      gradeInfo: gradeShift(state.shift),
      vaultText: Number(state.data.vault.amountText).toFixed(2),
    });
    downloadCanvasPng(canvas, "percolator-night-guard-shift.png", $("shift-card-note"));
  });

  // Auto-pause on window blur so switching tabs never unfairly drains the timer
  window.addEventListener("blur", () => {
    if (state.shift && !state.shift.finished && state.shift.timedMode && !state.shift.paused && !state.awaitingNext) {
      setPaused(true);
    }
  });

  // Existing controls
  $("rescan").addEventListener("click", scanLive);
  $("auto").addEventListener("click", toggleAuto);
  $("copy-json").addEventListener("click", () => copyText(exportJson(), $("action-note"), "JSON copied"));
  $("png").addEventListener("click", () => {
    if (!state.data) return;
    downloadCanvasPng(drawSnapshotCard(), "percolator-watch-snapshot.png", $("action-note"));
  });

  const rpcToggle = $("rpc-toggle");
  const rpcBox = $("rpc-box");
  rpcToggle.addEventListener("click", () => {
    const open = rpcBox.hidden;
    rpcBox.hidden = !open;
    rpcToggle.setAttribute("aria-expanded", String(open));
    if (open) $("rpc-input").focus();
  });
  rpcBox.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = $("rpc-input").value.trim();
    if (!val) return;
    state.customRpc = val;
    scanLive();
  });
  $("rpc-clear").addEventListener("click", () => {
    state.customRpc = null;
    $("rpc-input").value = "";
    scanLive();
  });

  document.querySelectorAll(".filter").forEach((b) => {
    b.addEventListener("click", () => applyFilter(b.dataset.filter));
  });

  const copyCaBtn = $("copy-ca");
  if (copyCaBtn) {
    copyCaBtn.addEventListener("click", () => {
      const ca = $("token-ca").textContent.trim();
      copyText(ca, $("copy-ca-note"), "Copied");
    });
  }

  // Global keyboard controls (Q/W/E/R inspect, 1/2/3 decide, Enter next, P pause, M sound, Escape exit)
  window.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const k = e.key.toLowerCase();
    if (k === "m") { toggleSound(); return; }

    if (state.shift && !$("guard-active").hidden) {
      if (k === "p" && !state.shift.finished) { e.preventDefault(); setPaused(!state.shift.paused); return; }
      if (e.key === "Escape") { e.preventDefault(); if (state.activeStation) handleRoomOverview(); else exitShift(); return; }

      if (!state.shift.paused && !state.awaitingNext) {
        if (k === "q") { e.preventDefault(); handleSelectStation(STATIONS.RECEIPT); }
        else if (k === "w") { e.preventDefault(); handleSelectStation(STATIONS.BADGE); }
        else if (k === "e") { e.preventDefault(); handleSelectStation(STATIONS.SCALE); }
        else if (k === "r") { e.preventDefault(); handleSelectStation(STATIONS.MONITOR); }
        else if (k === "0") { e.preventDefault(); handleRoomOverview(); }
        else if (k === "1" || k === "n") { e.preventDefault(); handleVerdict(VERDICTS.NORMAL); }
        else if (k === "2" || k === "s") { e.preventDefault(); handleVerdict(VERDICTS.SUSPICIOUS); }
        else if (k === "3" || k === "u") { e.preventDefault(); handleVerdict(VERDICTS.UNKNOWN); }
      } else if (state.consequenceActive && e.key === "Enter") {
        e.preventDefault();
        if (state.room) state.room.skipConsequence();
      } else if (state.awaitingNext && !state.consequenceActive && e.key === "Enter") {
        e.preventDefault();
        sound.playTick();
        renderActiveCase();
      }
    }
  });

  window.addEventListener("resize", () => {
    if (state.scene) state.scene.render();
    if (state.room) state.room.render();
    if (state.history) drawReplayChart($("replay-canvas"), state.history.events, state.replayIndex);
  });
}

async function boot() {
  updateElapsed();
  setInterval(updateElapsed, 1000);

  // Initialize 3D Hero Vault after first paint so headline & Start CTA never wait
  const initHero3D = () => {
    if (state.scene) return;
    state.scene = new HeroVault3D($("vault-canvas"));
    if (state.data?.vault?.amountText) state.scene.setBalance(Number(state.data.vault.amountText));
    state.scene.start();
  };
  if (typeof requestAnimationFrame !== "undefined") {
    requestAnimationFrame(() => setTimeout(initHero3D, 0));
  } else {
    initHero3D();
  }

  state.room = new VaultRoomStage($("room-canvas"), handleSelectStation);
  state.room.start();

  initAlarmFixtures();
  bindEvents();

  const [round, audit, snapshot, history] = await Promise.all([
    fetch("./data/round.json").then((r) => r.json()),
    fetch("./data/audit.json").then((r) => r.json()),
    fetch("./data/snapshot.json").then((r) => r.json()),
    fetch("./data/history.json").then((r) => r.json()),
  ]);

  state.round = round;
  state.audit = audit;
  state.history = history;

  if (validSnapshot(snapshot)) {
    state.data = snapshot;
    state.mode = "snapshot";
  }

  renderAudit();
  renderAll();
  initReplay();

  scanLive();
}

boot().catch((err) => {
  console.error("Boot failed:", err);
  setBanner("Failed to load local vault data.", "bad");
});
 + esc(grouped(row.capitalText || "0.000000")) + '</span><span class="live-sub">' + esc(status) + "</span>";
  }
  return '<span class="live-main">

function renderAll() {
  renderStatus();
  renderPrograms();
  renderAccounts();
  renderSigs();
  renderAlarm();
}

/* ==================== ROUND 2: VAULT ROOM NIGHT GUARD GAME ==================== */
function stopCaseTimer() {
  if (state.caseTimer) {
    clearInterval(state.caseTimer);
    state.caseTimer = null;
  }
}

function setFocusMode(on) {
  const consoleEl = $("guard-console");
  if (consoleEl) consoleEl.classList.toggle("is-playing", on);
  document.body.classList.toggle("shift-locked", on);
  if (on && state.room) {
    setTimeout(() => state.room.render(), 40);
  }
}

function updatePlayHud() {
  const sh = state.shift;
  if (!sh) return;

  // During post-call reveal, keep header locked on the judged movement (never jump ahead to next movement!)
  const showingReveal = Boolean(state.awaitingNext && state.lastOutcome);
  const c = showingReveal ? state.lastOutcome.caseObj : getActiveCase(sh);
  const narrow = typeof window !== "undefined" && window.innerWidth <= 520;
  const isGuide = Boolean(c && c.isTutorial);

  if (sh.finished && sh.won) {
    $("hud-hour").textContent = narrow ? "06:00 Sunrise" : "06:00 AM · Sunrise — Shift Complete";
  } else {
    $("hud-hour").textContent = narrow
      ? (isGuide ? "Guide" : (c ? "H" + c.hour : "Done"))
      : (c ? c.hourLabel : "Shift over");
  }

  $("hud-case").hidden = narrow && isGuide;
  const shownNum = showingReveal
    ? (c && c.caseNum ? c.caseNum : sh.index)
    : Math.min(sh.index + 1, sh.cases.length);
  $("hud-case").textContent = isGuide
    ? "Guide"
    : (narrow ? `${shownNum}/${sh.cases.length}` : `${shownNum} / ${sh.cases.length}`);

  $("hud-streak").textContent = "Streak " + sh.streak;

  const fill = $("hud-trust-fill");
  fill.style.width = sh.trust + "%";
  fill.className = "trust-fill" + (sh.trust <= 34 ? " bad" : (sh.trust <= 67 ? " warn" : ""));
  $("hud-trust-val").textContent = sh.trust + "%";

  const timerEl = $("hud-timer");
  if (showingReveal) {
    // Stop and hide timer during reveal so it never sits frozen on a red countdown
    timerEl.hidden = true;
  } else if (!sh.timedMode || !c || c.isTutorial) {
    timerEl.hidden = false;
    timerEl.textContent = "Untimed";
    timerEl.className = "hud-chip mono";
  } else {
    timerEl.hidden = false;
    timerEl.textContent = Math.max(0, state.caseSecondsLeft) + "s";
    timerEl.className = "hud-chip mono" + (state.caseSecondsLeft <= 6 ? " bad" : (state.caseSecondsLeft <= 12 ? " warn" : ""));
  }

  const checksEl = $("hud-checks");
  const maxB = c ? c.inspectionBudget : 3;
  const rem = showingReveal ? (state.lastChecksLeft ?? 0) : remainingInspections(sh);
  checksEl.textContent = (typeof window !== "undefined" && window.innerWidth <= 380)
    ? `${rem}/${maxB} left`
    : `Checks ${rem}/${maxB}`;
  checksEl.className = "hud-chip mono" + (rem === 0 && !showingReveal ? " warn" : "");

  const untimedBtn = $("shift-untimed-btn");
  untimedBtn.textContent = sh.timedMode ? "Timed" : "Untimed";
  untimedBtn.setAttribute("aria-pressed", String(!sh.timedMode));

  const pauseBtn = $("shift-pause-btn");
  pauseBtn.textContent = sh.paused ? "Resume" : "Pause";
  pauseBtn.setAttribute("aria-pressed", String(sh.paused));
}

function renderStationReadout(station, blockedMsg = null) {
  const sh = state.shift;
  if (sh.overtime) ensureOvertimeCase(sh, state.history);
  const c = getActiveCase(sh);
  state.consequenceActive = false;
  const hintEl = $("consequence-hint");
  if (hintEl) hintEl.hidden = true;
  if (!c) return;

  const titleEl = $("clue-readout-title");
  const bodyEl = $("clue-readout-body");
  const overviewBtn = $("room-overview-btn");
  if (overviewBtn) overviewBtn.hidden = !station;

  const focusSet = new Set(c.focusStations || []);
  document.querySelectorAll(".station-tab").forEach((b) => {
    const st = b.dataset.station;
    const isAct = st === station;
    const isChk = sh.inspected.has(st);
    const isCue = (c.isTutorial || c.hour <= 1) && focusSet.has(st) && !isChk;
    b.classList.toggle("active", isAct);
    b.classList.toggle("checked", isChk);
    b.classList.toggle("cued", isCue);
    b.setAttribute("aria-selected", String(isAct));
  });

  if (blockedMsg) {
    titleEl.textContent = "No checks left for this movement";
    bodyEl.textContent = blockedMsg;
    return;
  }

  if (!station) {
    const dirWord = c.direction === "in" ? "Deposit IN" : "Withdrawal OUT";
    titleEl.textContent = `${c.headline} · ${dirWord}`;
    bodyEl.textContent = c.roomCue + ` (You have ${remainingInspections(sh)} checks — tap any glowing object in the 3D room or a station tab.)`;
    return;
  }

  if (station === STATIONS.RECEIPT) {
    const dirWord = c.direction === "in" ? "Money in" : "Money out";
    titleEl.textContent = `Receipt · ${c.movementRole}`;
    bodyEl.textContent = `Before ${c.beforeText} · ${dirWord} ${c.deltaText} · After ${c.afterText}. Check if Before + Change equals After.`;
    return;
  }

  if (station === STATIONS.BADGE) {
    if (!c.badgeReadable) {
      titleEl.textContent = "Badge scanner · Unreadable";
      bodyEl.textContent = "The scanner could not read this badge. Without proof either way, call Unknown.";
      return;
    }
    const listText = c.badgeApproved
      ? "This badge is on the approved guest list."
      : "This badge is NOT on the approved guest list.";
    titleEl.textContent = `Badge · ${c.badgeName}`;
    bodyEl.textContent = `${listText} Job: ${c.badgeRole}. This delivery is a ${c.movementRole.toLowerCase()}.`;
    return;
  }

  if (station === STATIONS.SCALE) {
    const lockText = c.vaultFrozen ? "FROZEN" : "Open";
    const sealText = c.sealIntact ? "Sealed" : "UNLOCKED";
    titleEl.textContent = "Tank scale & vault lock";
    const compareText = sh.inspected.has(STATIONS.RECEIPT)
      ? `Receipt After says ${c.afterText}.`
      : "Check the Receipt to see if both totals match.";
    bodyEl.textContent = `Tank holds ${c.scaleText}. ${compareText} Door lock: ${lockText}. Code lock: ${sealText}.`;
    return;
  }

  // Chain Log Monitor
  if (!c.monitorAvailable) {
    titleEl.textContent = "Chain Log · Offline";
    bodyEl.textContent = "The previous total and time are missing for this training delivery. Call Unknown.";
    return;
  }
  titleEl.textContent = `Chain Log · ${c.monitorTimeLabel}`;
  const startCompare = sh.inspected.has(STATIONS.RECEIPT)
    ? `Receipt starts at ${c.beforeText}.`
    : "Check the Receipt to see if the starting total connects.";
  bodyEl.textContent = `${c.monitorPrevLabel}. ${startCompare} Timing: ${c.monitorGapLabel}.`;
}

function handleSelectStation(station) {
  const sh = state.shift;
  if (!sh || sh.finished || state.awaitingNext || sh.paused) return;
  const res = inspectStation(sh, station);
  if (!res.ok) {
    sound.playWrong();
    renderStationReadout(state.activeStation, "You used all available checks for this movement. Use the clues you already inspected to make your call.");
    updatePlayHud();
    return;
  }
  state.activeStation = station;
  sound.playTick();
  if (state.room) {
    state.room.setInspected(sh.inspected, station);
  }
  renderStationReadout(station);
  updatePlayHud();
}

function handleRoomOverview() {
  const sh = state.shift;
  if (!sh || sh.finished || state.awaitingNext) return;
  state.activeStation = null;
  if (state.room) state.room.focusOverview();
  renderStationReadout(null);
}

function startCaseClock() {
  stopCaseTimer();
  const sh = state.shift;
  const c = getActiveCase(sh);
  if (!sh || !c || !sh.timedMode || c.isTutorial) return;
  state.caseSecondsLeft = c.timeLimitSec;
  updatePlayHud();
  state.caseTimer = setInterval(() => {
    if (!state.shift || state.shift.paused || state.awaitingNext || state.shift.finished) return;
    state.caseSecondsLeft -= 1;
    updatePlayHud();
    if (state.caseSecondsLeft <= 0) {
      stopCaseTimer();
      handleVerdict("timeout", true);
    }
  }, 1000);
}

function renderActiveCase() {
  const sh = state.shift;
  if (!sh) return;
  $("guard-idle").hidden = true;

  if (sh.finished) {
    stopCaseTimer();
    $("guard-active").hidden = true;
    renderShiftSummary();
    return;
  }

  const c = getActiveCase(sh);
  if (state.revealTimer) { clearTimeout(state.revealTimer); state.revealTimer = null; }
  state.awaitingNext = false;
  state.lastOutcome = null;
  state.activeStation = null;

  $("guard-summary").hidden = true;
  $("guard-active").hidden = false;
  $("case-feedback").hidden = true;
  $("play-controls-dock").hidden = false;
  $("tutorial-banner").hidden = !c.isTutorial;

  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = false; });

  const isBlackout = Boolean(c.blackout);
  const bBanner = $("blackout-banner");
  if (bBanner) {
    if (state.blackoutBannerTimer) { clearTimeout(state.blackoutBannerTimer); state.blackoutBannerTimer = null; }
    if (isBlackout && !state.blackoutAnnounced) {
      state.blackoutAnnounced = true;
      bBanner.hidden = false;
      bBanner.classList.remove("is-fading");
      state.blackoutBannerTimer = setTimeout(() => {
        bBanner.classList.add("is-fading");
        setTimeout(() => { bBanner.hidden = true; }, 450);
      }, 2800);
    } else if (!isBlackout) {
      state.blackoutAnnounced = false;
      bBanner.hidden = true;
      bBanner.classList.remove("is-fading");
    }
  }
  if (state.room) {
    state.room.setPaused(sh.paused);
    state.room.setLightingMode(isBlackout ? "blackout" : "normal");
    state.room.setCase(c, sh.inspected);
  }

  state.caseSecondsLeft = c.timeLimitSec;
  renderStationReadout(null);
  updatePlayHud();

  if (sh.timedMode && !c.isTutorial) startCaseClock();
  else stopCaseTimer();
}

function handleVerdict(verdict, timedOut = false) {
  const sh = state.shift;
  if (!sh || sh.finished || state.awaitingNext) return;
  if (sh.paused && !timedOut) return;
  stopCaseTimer();

  if (state.awaitingNext || state.consequenceActive) return;
  state.lastChecksLeft = remainingInspections(sh);
  const out = submitDecision(sh, verdict, { timedOut, history: state.history });
  if (!out) return;

  state.lastOutcome = out;
  state.awaitingNext = true;
  state.consequenceActive = true;
  const foldEl = $("facts-fold");
  if (foldEl) foldEl.open = false;
  const c = out.caseObj;
  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = true; });
  $("play-controls-dock").hidden = true;
  $("tutorial-banner").hidden = true;
  const overviewBtn = $("room-overview-btn");
  if (overviewBtn) overviewBtn.hidden = true;

  const fb = $("case-feedback");
  fb.className = "case-feedback " + (out.correct ? "correct" : "wrong");
  const takeawayEl = $("feedback-takeaway");
  if (takeawayEl) takeawayEl.textContent = c.takeaway || c.explanation;
  fb.hidden = true;

  const hintEl = $("consequence-hint");
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (hintEl) hintEl.hidden = reduced;

  const finishConsequenceReveal = () => {
    state.consequenceActive = false;
    if (hintEl) hintEl.hidden = true;
    if (state.awaitingNext) {
      fb.hidden = false;
      const nb = $("next-case-btn");
      if (nb) nb.focus();
    }
  };

  if (state.room) {
    state.room.setInspected(new Set([STATIONS.RECEIPT, STATIONS.BADGE, STATIONS.SCALE, STATIONS.MONITOR]), null);
    if (sh.finished && sh.won) state.room.setLightingMode("sunrise");
    const isSunriseWin = Boolean(sh.finished && sh.won);
    state.room.playConsequence({
      verdict: timedOut ? "suspicious" : verdict,
      correct: out.correct,
      direction: c.direction,
      onDone: isSunriseWin && !reduced ? () => {
        // Hold briefly so the sunrise camera rise + light shafts play out (~2.8s total, skippable via Enter/tap)
        setTimeout(() => { if (state.consequenceActive) finishConsequenceReveal(); }, 1350);
      } : finishConsequenceReveal,
    });
  } else {
    finishConsequenceReveal();
  }

  // Fallback timer so reveal ALWAYS fires even if tab/raf is throttled
  if (state.revealTimer) clearTimeout(state.revealTimer);
  state.revealTimer = setTimeout(() => {
    if (state.consequenceActive) {
      if (state.room) state.room.skipConsequence();
      finishConsequenceReveal();
    }
  }, reduced ? 20 : (sh.finished && sh.won ? 2900 : 1650));

  if (out.timedOut) {
    $("feedback-verdict").textContent = `Time ran out — Expected ${out.expected.toUpperCase()} (-34% trust)`;
  } else if (out.correct) {
    $("feedback-verdict").textContent = out.isTutorial
      ? `Practice check confirmed — ${out.expected.toUpperCase()}.`
      : `Right call — ${out.expected.toUpperCase()}`;
  } else {
    $("feedback-verdict").textContent = out.isTutorial
      ? `Practice check noted — expected ${out.expected.toUpperCase()} (no trust lost in guide).`
      : `Wrong call — Expected ${out.expected.toUpperCase()} (you chose ${out.chosen.toUpperCase()}, -34% trust)`;
  }

  const badge = $("feedback-source-badge");
  if (c.isChanged) {
    badge.textContent = "CHANGED FOR TRAINING";
    badge.className = "source-badge drill";
  } else {
    badge.textContent = "REAL · SOLANA MAINNET";
    badge.className = "source-badge real";
  }

  $("feedback-evidence").textContent = c.explanation;
  const factsEl = $("feedback-facts");
  if (factsEl) {
    if (!c.isChanged && Array.isArray(c.solanaFacts) && c.solanaFacts.length > 0) {
      factsEl.hidden = false;
      factsEl.innerHTML = "<strong>Facts from Solana mainnet:</strong><ul>" +
        c.solanaFacts.map((f) => "<li>" + esc(f) + "</li>").join("") +
        "</ul>";
    } else {
      factsEl.hidden = false;
      factsEl.innerHTML = "<strong>Training drill:</strong> " + esc(c.changeSummary || "Changed for practice — no real Solana record.");
    }
  }
  $("feedback-tech").textContent = c.techDetail;

  // NEVER show a real signature or explorer link on a changed case!
  $("feedback-explorer").innerHTML = (!c.isChanged && c.signature)
    ? txLink(c.signature, "View on Solana Explorer →")
    : '<span class="fine">Training drill · no real account</span>';

  const nextBtn = $("next-case-btn");
  if (sh.finished) {
    if (sh.won) {
      nextBtn.textContent = "View winning shift card →";
      const hourChip = $("hud-hour");
      if (hourChip) hourChip.textContent = "06:00 AM · Sunrise — Shift Complete";
      const bBanner = $("blackout-banner");
      if (bBanner) bBanner.hidden = true;
      if (state.room) {
        state.room.focusOverview();
        state.room.setLightingMode("sunrise");
      }
    } else {
      nextBtn.textContent = "View shift report (Trust 0%) →";
    }
  } else if (out.isTutorial) {
    nextBtn.textContent = "Start Hour 1 (12 movements) →";
  } else {
    nextBtn.textContent = "Next movement →";
  }

  updatePlayHud();
  nextBtn.focus();

  if (!out.correct) {
    sound.playWrongConsequence();
  } else if (sh.finished && sh.won) {
    sound.playSunrise();
  } else if (verdict === VERDICTS.NORMAL) {
    sound.playVerdictNormal();
  } else if (verdict === VERDICTS.SUSPICIOUS) {
    sound.playVerdictSuspicious();
  } else {
    sound.playVerdictUnknown();
  }
}

function renderShiftSummary() {
  const sh = state.shift;
  if (!sh) return;
  const info = gradeShift(sh);
  recordShiftOutcome(sh);

  $("guard-summary").hidden = false;
  const badgeEl = $("summary-badge");
  badgeEl.textContent = info.badge;
  badgeEl.className = "grade-circle mono" + (sh.won ? "" : " loss");

  $("summary-eyebrow").textContent = sh.overtime
    ? `Overtime Ended · ${sh.score} Cases Cleared`
    : (sh.won ? "Sunrise Reached · Shift Won" : "Trust Hit 0% · Shift Lost");
  $("summary-grade").textContent = info.rank;
  $("summary-note").textContent = info.note;

  $("summary-score").textContent = sh.overtime ? `${sh.score} cleared` : `${sh.score} / ${sh.cases.length}`;
  const modeTag = $("summary-mode-tag");
  if (modeTag) {
    modeTag.textContent = sh.mode === "daily"
      ? `DAILY SHIFT · ${sh.dailyDate} UTC`
      : sh.overtime
        ? `ENDLESS OVERTIME · ${sh.score} CLEARED`
        : "STANDARD 3-HOUR SHIFT";
  }
  $("summary-streak").textContent = String(sh.bestStreak);
  $("summary-trust").textContent = sh.trust + "%";
  $("summary-missed").textContent = sh.missedClues.length > 0 ? sh.missedClues[0] : "None — spotless watch";

  // Render inline preview of the Shareable Result Card PNG
  if (state.room && sh.won) state.room.setLightingMode("sunrise");
  if (state.data) {
    const cardCanvas = drawShiftCard({
      shift: sh,
      gradeInfo: info,
      vaultText: Number(state.data.vault.amountText).toFixed(2),
    });
    const imgEl = $("summary-card-img");
    if (imgEl) imgEl.src = cardCanvas.toDataURL("image/png");
  }

  $("summary-log").innerHTML = sh.results.map((r) => {
    const c = r.caseObj;
    const tag = c.isChanged
      ? '<span class="source-badge drill">CHANGED</span>'
      : '<span class="source-badge real">REAL</span>';
    const mark = r.correct
      ? '<span style="color:var(--green)">✓ Right</span>'
      : '<span style="color:var(--red)">✗ ' + esc(r.timedOut ? "Timed out" : "Expected " + r.expected) + "</span>";
    const link = (!c.isChanged && c.signature) ? " · " + txLink(c.signature, "Explorer") : "";
    return '<div class="summary-row"><span>' + tag + " H" + c.hour + " · " + esc(c.headline) + link + "</span><span>" + mark + "</span></div>";
  }).join("");
}

function setPaused(paused) {
  const sh = state.shift;
  if (!sh || sh.finished) return;
  sh.paused = Boolean(paused);
  if (state.room) state.room.setPaused(sh.paused);
  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = sh.paused || state.awaitingNext; });
  updatePlayHud();
}


const STORAGE_KEY = "percolator_watch_guard_v1";

function loadDeviceRecords() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { overtimeUnlocked: false, overtimeBest: 0, dailyStreak: 0, lastDailyWinDate: null };
    const parsed = JSON.parse(raw);
    return {
      overtimeUnlocked: Boolean(parsed.overtimeUnlocked),
      overtimeBest: Math.max(0, Number(parsed.overtimeBest) || 0),
      dailyStreak: Math.max(0, Number(parsed.dailyStreak) || 0),
      lastDailyWinDate: parsed.lastDailyWinDate || null,
    };
  } catch {
    return { overtimeUnlocked: false, overtimeBest: 0, dailyStreak: 0, lastDailyWinDate: null };
  }
}

function saveDeviceRecords(rec) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
  } catch {}
}

function recordShiftOutcome(sh) {
  const rec = loadDeviceRecords();
  if (sh.overtime) {
    if (sh.score > rec.overtimeBest) rec.overtimeBest = sh.score;
  } else if (sh.won) {
    rec.overtimeUnlocked = true;
    if (sh.mode === "daily" && sh.dailyDate) {
      if (rec.lastDailyWinDate !== sh.dailyDate) {
        const prev = rec.lastDailyWinDate ? new Date(rec.lastDailyWinDate + "T00:00:00Z") : null;
        const curr = new Date(sh.dailyDate + "T00:00:00Z");
        const diffDays = prev ? Math.round((curr - prev) / 86400000) : 0;
        rec.dailyStreak = diffDays === 1 ? rec.dailyStreak + 1 : 1;
        rec.lastDailyWinDate = sh.dailyDate;
      }
    }
  }
  saveDeviceRecords(rec);
  syncDeviceRecordsUI();
  return rec;
}

function syncDeviceRecordsUI() {
  const rec = loadDeviceRecords();
  const todayUtc = getUtcDateKey();
  const dateEl = $("daily-date-label");
  if (dateEl) dateEl.textContent = todayUtc;
  const streakEl = $("rec-daily-streak");
  if (streakEl) streakEl.textContent = String(rec.dailyStreak);
  const otEl = $("rec-overtime-best");
  if (otEl) otEl.textContent = rec.overtimeBest > 0 ? `${rec.overtimeBest} cases` : "—";

  const otBtn = $("start-overtime-btn");
  if (otBtn) {
    otBtn.disabled = !rec.overtimeUnlocked;
    otBtn.textContent = rec.overtimeUnlocked
      ? `Overtime (Best: ${rec.overtimeBest})`
      : "Overtime (Win to unlock)";
  }
  const sumOtBtn = $("summary-overtime-btn");
  if (sumOtBtn) {
    sumOtBtn.hidden = !rec.overtimeUnlocked;
  }
  const sumRec = $("summary-device-records");
  if (sumRec) {
    sumRec.textContent = `Saved on this device · Daily streak: ${rec.dailyStreak} · Overtime best: ${rec.overtimeBest > 0 ? rec.overtimeBest + " cases" : "—"}`;
  }
}

function startNewShift({ includeTutorial = true, mode = "standard" } = {}) {
  if (!state.history) return;
  stopCaseTimer();
  state.consequenceActive = false;
  state.awaitingNext = false;
  const untimedChecked = $("untimed-checkbox") ? $("untimed-checkbox").checked : false;
  if (mode === "daily") {
    state.shift = createDailyShift(state.history, getUtcDateKey(), { timedMode: !untimedChecked });
  } else if (mode === "overtime") {
    state.shift = createOvertimeShift(state.history, Date.now() ^ Math.floor(Math.random() * 1e9), {
      timedMode: !untimedChecked,
    });
  } else {
    state.shift = createShift(state.history, Date.now() ^ Math.floor(Math.random() * 1e9), {
      timedMode: !untimedChecked,
      includeTutorial,
    });
  }
  setFocusMode(true);
  renderActiveCase();
}

function exitShift() {
  stopCaseTimer();
  setFocusMode(false);
  $("guard-active").hidden = true;
  $("guard-summary").hidden = true;
  $("guard-idle").hidden = false;
  state.shift = null;
}

/* ==================== TIME REPLAY ==================== */
function renderReplayAt(idx, animateVault = true) {
  if (!state.history || !state.history.events.length) return;
  const events = state.history.events;
  const safe = Math.max(0, Math.min(events.length - 1, idx));
  state.replayIndex = safe;

  const ev = events[safe];
  const slider = $("replay-slider");
  if (slider) {
    slider.max = String(events.length - 1);
    slider.value = String(safe);
  }
  const pos = $("replay-pos");
  if (pos) pos.textContent = `${safe + 1} / ${events.length}`;

  $("rp-utc").textContent = ev.utc.replace("T", " ").replace(".000Z", " UTC");
  $("rp-phase").textContent = ev.phase === "setup" ? "Pre-round setup deposit" : "Round 17 live movement";

  const deltaEl = $("rp-delta");
  deltaEl.textContent = fmtSignedMoney(ev.deltaUsd);
  deltaEl.style.color = ev.direction === "in" ? "var(--green)" : "var(--amber)";
  $("rp-balance").textContent = "Balance: $" + grouped(ev.balanceAfterUsd);

  $("rp-program").textContent = ev.programName;
  $("rp-ix").textContent = ev.instructionType + " (" + ev.instructionCode + ")";
  $("rp-sig").innerHTML = txLink(ev.signature, short(ev.signature, 10, 8));

  let note = ev.knownAccounts && ev.knownAccounts.length
    ? "Accounts: " + ev.knownAccounts.join(", ")
    : "Certified Percolator program";
  if (ev.poolProof) {
    const before = (Number(ev.poolProof.poolBeforeMicro) / 1e6).toFixed(2);
    const after = (Number(ev.poolProof.poolAfterMicro) / 1e6).toFixed(2);
    note = `Pool proof (0x34/0x35): $${before} → $${after}`;
  }
  $("rp-note").textContent = note;

  drawReplayChart($("replay-canvas"), events, safe);

  const fillBar = $("replay-fill-bar");
  const fillVal = $("replay-fill-val");
  const deltaPill = $("replay-delta-pill");
  const pct = Math.max(2, Math.min(100, (Number(ev.balanceAfterUsd) / 10000) * 100));
  if (fillBar) fillBar.style.setProperty("--fill", pct.toFixed(1) + "%");
  if (fillVal) fillVal.textContent = fmtMoney(ev.balanceAfterUsd);
  if (deltaPill) {
    deltaPill.textContent = fmtSignedMoney(ev.deltaUsd);
    deltaPill.style.color = ev.direction === "in" ? "var(--green)" : "var(--amber)";
  }

  if (animateVault && state.scene && state.alarmFixtureId === "live") {
    state.scene.setBalance(Number(ev.balanceAfterUsd), Number(ev.deltaUsd));
  }
}

function stopReplay() {
  state.replayPlaying = false;
  if (state.replayTimer) {
    clearInterval(state.replayTimer);
    state.replayTimer = null;
  }
  const btn = $("replay-play");
  if (btn) {
    btn.textContent = "Play";
    btn.setAttribute("aria-pressed", "false");
  }
}

function startReplay() {
  if (!state.history || !state.history.events.length) return;
  if (state.replayIndex >= state.history.events.length - 1) renderReplayAt(0, true);
  state.replayPlaying = true;
  const btn = $("replay-play");
  if (btn) {
    btn.textContent = "Pause";
    btn.setAttribute("aria-pressed", "true");
  }
  const stepMs = state.replaySpeed === 12 ? 45 : (state.replaySpeed === 4 ? 130 : 380);
  if (state.replayTimer) clearInterval(state.replayTimer);
  state.replayTimer = setInterval(() => {
    if (state.replayIndex >= state.history.events.length - 1) {
      stopReplay();
      return;
    }
    renderReplayAt(state.replayIndex + 1, true);
  }, stepMs);
}

function initReplay() {
  if (!state.history || !state.history.events.length) return;
  const events = state.history.events;

  const sub = $("replay-subtitle");
  if (sub) {
    sub.textContent = `All ${events.length} real balance-changing mainnet transactions (${state.history.summary.setupCount} setup + ${state.history.summary.roundCount} Round 17), reconciled from $0.00 to $${grouped(state.history.liveBalanceUsd)} with ${state.history.summary.gaps.length} gaps.`;
  }
  const heroRec = $("hero-reconciled");
  if (heroRec) heroRec.textContent = `${events.length} real moves tracked`;

  const slider = $("replay-slider");
  slider.addEventListener("input", () => { stopReplay(); renderReplayAt(Number(slider.value), true); });
  $("replay-play").addEventListener("click", () => { if (state.replayPlaying) stopReplay(); else startReplay(); sound.playTick(); });
  $("replay-prev").addEventListener("click", () => { stopReplay(); renderReplayAt(state.replayIndex - 1, true); sound.playTick(); });
  $("replay-next").addEventListener("click", () => { stopReplay(); renderReplayAt(state.replayIndex + 1, true); sound.playTick(); });

  document.querySelectorAll(".speed-btn").forEach((b) => {
    b.addEventListener("click", () => {
      state.replaySpeed = Number(b.dataset.speed) || 1;
      document.querySelectorAll(".speed-btn").forEach((x) => {
        const on = x === b;
        x.classList.toggle("active", on);
        x.setAttribute("aria-pressed", String(on));
      });
      if (state.replayPlaying) startReplay();
    });
  });

  const findMilestone = (name) => {
    if (name === "setup") return Math.max(0, state.history.summary.setupCount - 1);
    if (name === "round-start") return Math.max(0, events.findIndex((e) => e.phase === "round"));
    if (name === "dec26-topup") return Math.max(0, events.findIndex((e) => e.utc.startsWith("2026-12-26T09:51:")));
    if (name === "reward") return Math.max(0, events.findIndex((e) => e.kind === "reward-auction"));
    return events.length - 1;
  };
  document.querySelectorAll(".milestone-btn").forEach((b) => {
    b.addEventListener("click", () => { stopReplay(); renderReplayAt(findMilestone(b.dataset.milestone), true); sound.playTick(); });
  });

  const canvas = $("replay-canvas");
  let dragging = false;
  const scrubFromClientX = (clientX) => {
    const rect = canvas.getBoundingClientRect();
    const padL = 54;
    const padR = 16;
    const rel = Math.max(0, Math.min(1, (clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR)));
    stopReplay();
    renderReplayAt(Math.round(rel * (events.length - 1)), true);
  };
  canvas.addEventListener("pointerdown", (e) => { dragging = true; canvas.setPointerCapture(e.pointerId); scrubFromClientX(e.clientX); });
  canvas.addEventListener("pointermove", (e) => { if (dragging) scrubFromClientX(e.clientX); });
  canvas.addEventListener("pointerup", () => { dragging = false; });
  canvas.addEventListener("pointercancel", () => { dragging = false; });
  canvas.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); stopReplay(); renderReplayAt(state.replayIndex - 1, true); }
    else if (e.key === "ArrowRight") { e.preventDefault(); stopReplay(); renderReplayAt(state.replayIndex + 1, true); }
    else if (e.key === "Home") { e.preventDefault(); stopReplay(); renderReplayAt(0, true); }
    else if (e.key === "End") { e.preventDefault(); stopReplay(); renderReplayAt(events.length - 1, true); }
    else if (e.key === " ") { e.preventDefault(); if (state.replayPlaying) stopReplay(); else startReplay(); }
  });

  renderReplayAt(events.length - 1, false);
}

/* ==================== SNAPSHOT EXPORT & CARDS ==================== */
function exportJson() {
  const d = state.data;
  if (!d) return "{}";
  return JSON.stringify({
    mode: state.mode,
    slot: d.slot,
    blockTime: d.blockTime,
    vault: d.vault,
    programs: d.programs.map((p) => ({ name: p.name, address: p.address, burned: p.burned, hashMatches: p.hashMatches })),
    historySummary: state.history ? state.history.summary : null,
  }, null, 2);
}

async function copyText(text, noteEl, label) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  if (noteEl) {
    noteEl.textContent = label;
    setTimeout(() => { if (noteEl.textContent === label) noteEl.textContent = ""; }, 2600);
  }
}

function downloadCanvasPng(canvas, filename, noteEl) {
  const url = canvas.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  if (noteEl) {
    noteEl.textContent = "Saved " + filename;
    setTimeout(() => { noteEl.textContent = ""; }, 2600);
  }
}

function drawSnapshotCard() {
  const d = state.data;
  const c = document.createElement("canvas");
  c.width = 1200;
  c.height = 630;
  const g = c.getContext("2d");
  const mono = "ui-monospace, Menlo, Consolas, monospace";
  const sans = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  g.fillStyle = "#080f12";
  g.fillRect(0, 0, 1200, 630);
  g.strokeStyle = "#1f3238";
  g.lineWidth = 2;
  g.strokeRect(24, 24, 1152, 582);

  g.fillStyle = "#2ef2a0";
  g.font = "700 18px " + mono;
  g.fillText("PERCOLATOR WATCH · SOLANA MAINNET ROUND 17", 64, 86);
  g.fillStyle = "#edf4f2";
  g.font = "800 72px " + mono;
  g.fillText("$" + grouped(d.vault.amountText), 64, 190);
  g.fillStyle = "#93aba5";
  g.font = "500 24px " + sans;
  g.fillText("DEX USDC Vault · Start prize $6,504.00 · Read-only watch", 64, 240);

  const burned = d.programs.filter((p) => p.burned).length;
  const matched = d.programs.filter((p) => p.hashMatches).length;
  g.fillStyle = "#2ef2a0";
  g.font = "600 26px " + mono;
  g.fillText(`Programs: ${burned}/${d.programs.length} burned · ${matched}/${d.programs.length} hashes match`, 64, 340);
  g.fillStyle = "#edf4f2";
  g.font = "500 22px " + mono;
  g.fillText("Slot " + Number(d.slot).toLocaleString("en-US") + " · " + (d.blockTime ? utc(d.blockTime) : d.capturedAtUtc), 64, 400);
  g.fillStyle = "#6f8681";
  g.font = "500 16px " + mono;
  g.fillText("beautyofhelin.github.io/percolator-watch · No wallet connection · No tracking", 64, 566);
  return c;
}

/* ==================== LIVE RPC SCAN & AUTO-REFRESH ==================== */
let autoTimer = null;
let autoSeconds = 60;

async function scanLive() {
  const rescanBtn = $("rescan");
  if (rescanBtn) rescanBtn.disabled = true;
  state.failures = [];
  try {
    const live = await scanMainnet(state.round, state.customRpc ? { rpc: state.customRpc } : {});
    state.data = live;
    state.mode = "live";
    setBanner("", "");
  } catch (e) {
    state.failures.push(String(e && e.message ? e.message : e));
    state.mode = "snapshot";
    setBanner("Cannot reach public Solana mainnet RPC right now. Showing last verified snapshot instead (no false vault alarm).", "warn");
  } finally {
    if (rescanBtn) rescanBtn.disabled = false;
    renderAll();
  }
}

function toggleAuto() {
  const btn = $("auto");
  const cd = $("countdown");
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
    btn.textContent = "Auto-refresh: Off";
    btn.setAttribute("aria-pressed", "false");
    cd.hidden = true;
    return;
  }
  autoSeconds = 60;
  btn.textContent = "Auto-refresh: On";
  btn.setAttribute("aria-pressed", "true");
  cd.hidden = false;
  cd.textContent = countdownLabel(autoSeconds);
  autoTimer = setInterval(() => {
    autoSeconds -= 1;
    if (autoSeconds <= 0) {
      autoSeconds = 60;
      scanLive();
    }
    cd.textContent = countdownLabel(autoSeconds);
  }, 1000);
}

/* ==================== GLOBAL KEYBOARD & BOOTSTRAP ==================== */
function bindEvents() {
  const soundBtn = $("sound-toggle");
  const toggleSound = () => {
    sound.setEnabled(!sound.enabled);
    soundBtn.setAttribute("aria-pressed", String(sound.enabled));
    $("sound-label").textContent = sound.enabled ? "Sound: On" : "Sound: Off";
    if (sound.enabled) sound.playTick();
  };
  soundBtn.addEventListener("click", toggleSound);

  // Hero CTAs
  $("start-shift-btn").addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: true }); });
  $("jump-replay-btn").addEventListener("click", () => { sound.playTick(); $("replay").scrollIntoView({ behavior: "smooth", block: "start" }); });

  // Shift launch & controls
  syncDeviceRecordsUI();
  $("guard-begin-btn").addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: true, mode: "standard" }); });
  const dailyBtn = $("start-daily-btn");
  if (dailyBtn) dailyBtn.addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false, mode: "daily" }); });
  const otBtn = $("start-overtime-btn");
  if (otBtn) otBtn.addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false, mode: "overtime" }); });
  const sumDailyBtn = $("summary-daily-btn");
  if (sumDailyBtn) sumDailyBtn.addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false, mode: "daily" }); });
  const sumOtBtn = $("summary-overtime-btn");
  if (sumOtBtn) sumOtBtn.addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false, mode: "overtime" }); });
  const roomCanvasEl = $("room-canvas");
  if (roomCanvasEl) {
    roomCanvasEl.addEventListener("pointerdown", () => {
      if (state.consequenceActive && state.room) {
        state.room.skipConsequence();
      }
    });
  }
  $("guard-begin-fast-btn").addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false }); });
  $("new-shift-btn").addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false }); });
  $("shift-exit-btn").addEventListener("click", () => { sound.playTick(); exitShift(); });
  $("summary-exit-btn").addEventListener("click", () => { sound.playTick(); exitShift(); });
  $("skip-tutorial-btn").addEventListener("click", () => {
    if (!state.shift) return;
    state.shift.tutorialDone = true;
    state.shift.inspected = new Set();
    sound.playTick();
    renderActiveCase();
  });

  $("shift-pause-btn").addEventListener("click", () => {
    if (!state.shift || state.shift.finished) return;
    setPaused(!state.shift.paused);
    sound.playTick();
  });
  $("shift-untimed-btn").addEventListener("click", () => {
    if (!state.shift || state.shift.finished) return;
    state.shift.timedMode = !state.shift.timedMode;
    if (state.shift.timedMode) startCaseClock();
    else stopCaseTimer();
    updatePlayHud();
    sound.playTick();
  });

  document.querySelectorAll(".station-tab").forEach((b) => {
    b.addEventListener("click", () => handleSelectStation(b.dataset.station));
  });
  document.querySelectorAll(".verdict-btn").forEach((b) => {
    b.addEventListener("click", () => handleVerdict(b.dataset.verdict));
  });
  $("next-case-btn").addEventListener("click", () => { sound.playTick(); renderActiveCase(); });
  const ovBtn = $("room-overview-btn");
  if (ovBtn) ovBtn.addEventListener("click", () => { sound.playTick(); handleRoomOverview(); });

  $("download-shift-card").addEventListener("click", () => {
    if (!state.shift || !state.data) return;
    const canvas = drawShiftCard({
      shift: state.shift,
      gradeInfo: gradeShift(state.shift),
      vaultText: Number(state.data.vault.amountText).toFixed(2),
    });
    downloadCanvasPng(canvas, "percolator-night-guard-shift.png", $("shift-card-note"));
  });

  // Auto-pause on window blur so switching tabs never unfairly drains the timer
  window.addEventListener("blur", () => {
    if (state.shift && !state.shift.finished && state.shift.timedMode && !state.shift.paused && !state.awaitingNext) {
      setPaused(true);
    }
  });

  // Existing controls
  $("rescan").addEventListener("click", scanLive);
  $("auto").addEventListener("click", toggleAuto);
  $("copy-json").addEventListener("click", () => copyText(exportJson(), $("action-note"), "JSON copied"));
  $("png").addEventListener("click", () => {
    if (!state.data) return;
    downloadCanvasPng(drawSnapshotCard(), "percolator-watch-snapshot.png", $("action-note"));
  });

  const rpcToggle = $("rpc-toggle");
  const rpcBox = $("rpc-box");
  rpcToggle.addEventListener("click", () => {
    const open = rpcBox.hidden;
    rpcBox.hidden = !open;
    rpcToggle.setAttribute("aria-expanded", String(open));
    if (open) $("rpc-input").focus();
  });
  rpcBox.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = $("rpc-input").value.trim();
    if (!val) return;
    state.customRpc = val;
    scanLive();
  });
  $("rpc-clear").addEventListener("click", () => {
    state.customRpc = null;
    $("rpc-input").value = "";
    scanLive();
  });

  document.querySelectorAll(".filter").forEach((b) => {
    b.addEventListener("click", () => applyFilter(b.dataset.filter));
  });

  const copyCaBtn = $("copy-ca");
  if (copyCaBtn) {
    copyCaBtn.addEventListener("click", () => {
      const ca = $("token-ca").textContent.trim();
      copyText(ca, $("copy-ca-note"), "Copied");
    });
  }

  // Global keyboard controls (Q/W/E/R inspect, 1/2/3 decide, Enter next, P pause, M sound, Escape exit)
  window.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const k = e.key.toLowerCase();
    if (k === "m") { toggleSound(); return; }

    if (state.shift && !$("guard-active").hidden) {
      if (k === "p" && !state.shift.finished) { e.preventDefault(); setPaused(!state.shift.paused); return; }
      if (e.key === "Escape") { e.preventDefault(); if (state.activeStation) handleRoomOverview(); else exitShift(); return; }

      if (!state.shift.paused && !state.awaitingNext) {
        if (k === "q") { e.preventDefault(); handleSelectStation(STATIONS.RECEIPT); }
        else if (k === "w") { e.preventDefault(); handleSelectStation(STATIONS.BADGE); }
        else if (k === "e") { e.preventDefault(); handleSelectStation(STATIONS.SCALE); }
        else if (k === "r") { e.preventDefault(); handleSelectStation(STATIONS.MONITOR); }
        else if (k === "0") { e.preventDefault(); handleRoomOverview(); }
        else if (k === "1" || k === "n") { e.preventDefault(); handleVerdict(VERDICTS.NORMAL); }
        else if (k === "2" || k === "s") { e.preventDefault(); handleVerdict(VERDICTS.SUSPICIOUS); }
        else if (k === "3" || k === "u") { e.preventDefault(); handleVerdict(VERDICTS.UNKNOWN); }
      } else if (state.consequenceActive && e.key === "Enter") {
        e.preventDefault();
        if (state.room) state.room.skipConsequence();
      } else if (state.awaitingNext && !state.consequenceActive && e.key === "Enter") {
        e.preventDefault();
        sound.playTick();
        renderActiveCase();
      }
    }
  });

  window.addEventListener("resize", () => {
    if (state.scene) state.scene.render();
    if (state.room) state.room.render();
    if (state.history) drawReplayChart($("replay-canvas"), state.history.events, state.replayIndex);
  });
}

async function boot() {
  updateElapsed();
  setInterval(updateElapsed, 1000);

  // Initialize 3D Hero Vault after first paint so headline & Start CTA never wait
  const initHero3D = () => {
    if (state.scene) return;
    state.scene = new HeroVault3D($("vault-canvas"));
    if (state.data?.vault?.amountText) state.scene.setBalance(Number(state.data.vault.amountText));
    state.scene.start();
  };
  if (typeof requestAnimationFrame !== "undefined") {
    requestAnimationFrame(() => setTimeout(initHero3D, 0));
  } else {
    initHero3D();
  }

  state.room = new VaultRoomStage($("room-canvas"), handleSelectStation);
  state.room.start();

  initAlarmFixtures();
  bindEvents();

  const [round, audit, snapshot, history] = await Promise.all([
    fetch("./data/round.json").then((r) => r.json()),
    fetch("./data/audit.json").then((r) => r.json()),
    fetch("./data/snapshot.json").then((r) => r.json()),
    fetch("./data/history.json").then((r) => r.json()),
  ]);

  state.round = round;
  state.audit = audit;
  state.history = history;

  if (validSnapshot(snapshot)) {
    state.data = snapshot;
    state.mode = "snapshot";
  }

  renderAudit();
  renderAll();
  initReplay();

  scanLive();
}

boot().catch((err) => {
  console.error("Boot failed:", err);
  setBanner("Failed to load local vault data.", "bad");
});
 + esc(grouped(row.marketRecordedText || "0.000000")) + '</span><span class="live-sub">' + esc(status) + "</span>";
}

function renderAccounts() {
  const d = state.data;
  const tbody = $("accounts-body");
  if (!d || !tbody) return;
  const rows = state.round.prizes.map((p) => ({ entry: p, keeper: false }))
    .concat([{ entry: { ...state.round.keeper, kind: "portfolio" }, keeper: true }]);

  tbody.innerHTML = rows.map(({ entry, keeper }) => {
    const row = d.accounts.find((a) => a.id === entry.id);
    const roleText = keeper ? entry.role + " (not a prize)" : entry.role;
    return '<tr' + (keeper ? ' class="keeper"' : "") + ">"
      + '<td data-label="Role"><div class="role-name">' + esc(roleText) + '</div><div class="role-detail">' + esc(entry.detail || "") + "</div></td>"
      + '<td data-label="Start" class="num">

function renderAll() {
  renderStatus();
  renderPrograms();
  renderAccounts();
  renderSigs();
  renderAlarm();
}

/* ==================== ROUND 2: VAULT ROOM NIGHT GUARD GAME ==================== */
function stopCaseTimer() {
  if (state.caseTimer) {
    clearInterval(state.caseTimer);
    state.caseTimer = null;
  }
}

function setFocusMode(on) {
  const consoleEl = $("guard-console");
  if (consoleEl) consoleEl.classList.toggle("is-playing", on);
  document.body.classList.toggle("shift-locked", on);
  if (on && state.room) {
    setTimeout(() => state.room.render(), 40);
  }
}

function updatePlayHud() {
  const sh = state.shift;
  if (!sh) return;

  // During post-call reveal, keep header locked on the judged movement (never jump ahead to next movement!)
  const showingReveal = Boolean(state.awaitingNext && state.lastOutcome);
  const c = showingReveal ? state.lastOutcome.caseObj : getActiveCase(sh);
  const narrow = typeof window !== "undefined" && window.innerWidth <= 520;
  const isGuide = Boolean(c && c.isTutorial);

  if (sh.finished && sh.won) {
    $("hud-hour").textContent = narrow ? "06:00 Sunrise" : "06:00 AM · Sunrise — Shift Complete";
  } else {
    $("hud-hour").textContent = narrow
      ? (isGuide ? "Guide" : (c ? "H" + c.hour : "Done"))
      : (c ? c.hourLabel : "Shift over");
  }

  $("hud-case").hidden = narrow && isGuide;
  const shownNum = showingReveal
    ? (c && c.caseNum ? c.caseNum : sh.index)
    : Math.min(sh.index + 1, sh.cases.length);
  $("hud-case").textContent = isGuide
    ? "Guide"
    : (narrow ? `${shownNum}/${sh.cases.length}` : `${shownNum} / ${sh.cases.length}`);

  $("hud-streak").textContent = "Streak " + sh.streak;

  const fill = $("hud-trust-fill");
  fill.style.width = sh.trust + "%";
  fill.className = "trust-fill" + (sh.trust <= 34 ? " bad" : (sh.trust <= 67 ? " warn" : ""));
  $("hud-trust-val").textContent = sh.trust + "%";

  const timerEl = $("hud-timer");
  if (showingReveal) {
    // Stop and hide timer during reveal so it never sits frozen on a red countdown
    timerEl.hidden = true;
  } else if (!sh.timedMode || !c || c.isTutorial) {
    timerEl.hidden = false;
    timerEl.textContent = "Untimed";
    timerEl.className = "hud-chip mono";
  } else {
    timerEl.hidden = false;
    timerEl.textContent = Math.max(0, state.caseSecondsLeft) + "s";
    timerEl.className = "hud-chip mono" + (state.caseSecondsLeft <= 6 ? " bad" : (state.caseSecondsLeft <= 12 ? " warn" : ""));
  }

  const checksEl = $("hud-checks");
  const maxB = c ? c.inspectionBudget : 3;
  const rem = showingReveal ? (state.lastChecksLeft ?? 0) : remainingInspections(sh);
  checksEl.textContent = (typeof window !== "undefined" && window.innerWidth <= 380)
    ? `${rem}/${maxB} left`
    : `Checks ${rem}/${maxB}`;
  checksEl.className = "hud-chip mono" + (rem === 0 && !showingReveal ? " warn" : "");

  const untimedBtn = $("shift-untimed-btn");
  untimedBtn.textContent = sh.timedMode ? "Timed" : "Untimed";
  untimedBtn.setAttribute("aria-pressed", String(!sh.timedMode));

  const pauseBtn = $("shift-pause-btn");
  pauseBtn.textContent = sh.paused ? "Resume" : "Pause";
  pauseBtn.setAttribute("aria-pressed", String(sh.paused));
}

function renderStationReadout(station, blockedMsg = null) {
  const sh = state.shift;
  if (sh.overtime) ensureOvertimeCase(sh, state.history);
  const c = getActiveCase(sh);
  state.consequenceActive = false;
  const hintEl = $("consequence-hint");
  if (hintEl) hintEl.hidden = true;
  if (!c) return;

  const titleEl = $("clue-readout-title");
  const bodyEl = $("clue-readout-body");
  const overviewBtn = $("room-overview-btn");
  if (overviewBtn) overviewBtn.hidden = !station;

  const focusSet = new Set(c.focusStations || []);
  document.querySelectorAll(".station-tab").forEach((b) => {
    const st = b.dataset.station;
    const isAct = st === station;
    const isChk = sh.inspected.has(st);
    const isCue = (c.isTutorial || c.hour <= 1) && focusSet.has(st) && !isChk;
    b.classList.toggle("active", isAct);
    b.classList.toggle("checked", isChk);
    b.classList.toggle("cued", isCue);
    b.setAttribute("aria-selected", String(isAct));
  });

  if (blockedMsg) {
    titleEl.textContent = "No checks left for this movement";
    bodyEl.textContent = blockedMsg;
    return;
  }

  if (!station) {
    const dirWord = c.direction === "in" ? "Deposit IN" : "Withdrawal OUT";
    titleEl.textContent = `${c.headline} · ${dirWord}`;
    bodyEl.textContent = c.roomCue + ` (You have ${remainingInspections(sh)} checks — tap any glowing object in the 3D room or a station tab.)`;
    return;
  }

  if (station === STATIONS.RECEIPT) {
    const dirWord = c.direction === "in" ? "Money in" : "Money out";
    titleEl.textContent = `Receipt · ${c.movementRole}`;
    bodyEl.textContent = `Before ${c.beforeText} · ${dirWord} ${c.deltaText} · After ${c.afterText}. Check if Before + Change equals After.`;
    return;
  }

  if (station === STATIONS.BADGE) {
    if (!c.badgeReadable) {
      titleEl.textContent = "Badge scanner · Unreadable";
      bodyEl.textContent = "The scanner could not read this badge. Without proof either way, call Unknown.";
      return;
    }
    const listText = c.badgeApproved
      ? "This badge is on the approved guest list."
      : "This badge is NOT on the approved guest list.";
    titleEl.textContent = `Badge · ${c.badgeName}`;
    bodyEl.textContent = `${listText} Job: ${c.badgeRole}. This delivery is a ${c.movementRole.toLowerCase()}.`;
    return;
  }

  if (station === STATIONS.SCALE) {
    const lockText = c.vaultFrozen ? "FROZEN" : "Open";
    const sealText = c.sealIntact ? "Sealed" : "UNLOCKED";
    titleEl.textContent = "Tank scale & vault lock";
    const compareText = sh.inspected.has(STATIONS.RECEIPT)
      ? `Receipt After says ${c.afterText}.`
      : "Check the Receipt to see if both totals match.";
    bodyEl.textContent = `Tank holds ${c.scaleText}. ${compareText} Door lock: ${lockText}. Code lock: ${sealText}.`;
    return;
  }

  // Chain Log Monitor
  if (!c.monitorAvailable) {
    titleEl.textContent = "Chain Log · Offline";
    bodyEl.textContent = "The previous total and time are missing for this training delivery. Call Unknown.";
    return;
  }
  titleEl.textContent = `Chain Log · ${c.monitorTimeLabel}`;
  const startCompare = sh.inspected.has(STATIONS.RECEIPT)
    ? `Receipt starts at ${c.beforeText}.`
    : "Check the Receipt to see if the starting total connects.";
  bodyEl.textContent = `${c.monitorPrevLabel}. ${startCompare} Timing: ${c.monitorGapLabel}.`;
}

function handleSelectStation(station) {
  const sh = state.shift;
  if (!sh || sh.finished || state.awaitingNext || sh.paused) return;
  const res = inspectStation(sh, station);
  if (!res.ok) {
    sound.playWrong();
    renderStationReadout(state.activeStation, "You used all available checks for this movement. Use the clues you already inspected to make your call.");
    updatePlayHud();
    return;
  }
  state.activeStation = station;
  sound.playTick();
  if (state.room) {
    state.room.setInspected(sh.inspected, station);
  }
  renderStationReadout(station);
  updatePlayHud();
}

function handleRoomOverview() {
  const sh = state.shift;
  if (!sh || sh.finished || state.awaitingNext) return;
  state.activeStation = null;
  if (state.room) state.room.focusOverview();
  renderStationReadout(null);
}

function startCaseClock() {
  stopCaseTimer();
  const sh = state.shift;
  const c = getActiveCase(sh);
  if (!sh || !c || !sh.timedMode || c.isTutorial) return;
  state.caseSecondsLeft = c.timeLimitSec;
  updatePlayHud();
  state.caseTimer = setInterval(() => {
    if (!state.shift || state.shift.paused || state.awaitingNext || state.shift.finished) return;
    state.caseSecondsLeft -= 1;
    updatePlayHud();
    if (state.caseSecondsLeft <= 0) {
      stopCaseTimer();
      handleVerdict("timeout", true);
    }
  }, 1000);
}

function renderActiveCase() {
  const sh = state.shift;
  if (!sh) return;
  $("guard-idle").hidden = true;

  if (sh.finished) {
    stopCaseTimer();
    $("guard-active").hidden = true;
    renderShiftSummary();
    return;
  }

  const c = getActiveCase(sh);
  if (state.revealTimer) { clearTimeout(state.revealTimer); state.revealTimer = null; }
  state.awaitingNext = false;
  state.lastOutcome = null;
  state.activeStation = null;

  $("guard-summary").hidden = true;
  $("guard-active").hidden = false;
  $("case-feedback").hidden = true;
  $("play-controls-dock").hidden = false;
  $("tutorial-banner").hidden = !c.isTutorial;

  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = false; });

  const isBlackout = Boolean(c.blackout);
  const bBanner = $("blackout-banner");
  if (bBanner) {
    if (state.blackoutBannerTimer) { clearTimeout(state.blackoutBannerTimer); state.blackoutBannerTimer = null; }
    if (isBlackout && !state.blackoutAnnounced) {
      state.blackoutAnnounced = true;
      bBanner.hidden = false;
      bBanner.classList.remove("is-fading");
      state.blackoutBannerTimer = setTimeout(() => {
        bBanner.classList.add("is-fading");
        setTimeout(() => { bBanner.hidden = true; }, 450);
      }, 2800);
    } else if (!isBlackout) {
      state.blackoutAnnounced = false;
      bBanner.hidden = true;
      bBanner.classList.remove("is-fading");
    }
  }
  if (state.room) {
    state.room.setPaused(sh.paused);
    state.room.setLightingMode(isBlackout ? "blackout" : "normal");
    state.room.setCase(c, sh.inspected);
  }

  state.caseSecondsLeft = c.timeLimitSec;
  renderStationReadout(null);
  updatePlayHud();

  if (sh.timedMode && !c.isTutorial) startCaseClock();
  else stopCaseTimer();
}

function handleVerdict(verdict, timedOut = false) {
  const sh = state.shift;
  if (!sh || sh.finished || state.awaitingNext) return;
  if (sh.paused && !timedOut) return;
  stopCaseTimer();

  if (state.awaitingNext || state.consequenceActive) return;
  state.lastChecksLeft = remainingInspections(sh);
  const out = submitDecision(sh, verdict, { timedOut, history: state.history });
  if (!out) return;

  state.lastOutcome = out;
  state.awaitingNext = true;
  state.consequenceActive = true;
  const foldEl = $("facts-fold");
  if (foldEl) foldEl.open = false;
  const c = out.caseObj;
  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = true; });
  $("play-controls-dock").hidden = true;
  $("tutorial-banner").hidden = true;
  const overviewBtn = $("room-overview-btn");
  if (overviewBtn) overviewBtn.hidden = true;

  const fb = $("case-feedback");
  fb.className = "case-feedback " + (out.correct ? "correct" : "wrong");
  const takeawayEl = $("feedback-takeaway");
  if (takeawayEl) takeawayEl.textContent = c.takeaway || c.explanation;
  fb.hidden = true;

  const hintEl = $("consequence-hint");
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (hintEl) hintEl.hidden = reduced;

  const finishConsequenceReveal = () => {
    state.consequenceActive = false;
    if (hintEl) hintEl.hidden = true;
    if (state.awaitingNext) {
      fb.hidden = false;
      const nb = $("next-case-btn");
      if (nb) nb.focus();
    }
  };

  if (state.room) {
    state.room.setInspected(new Set([STATIONS.RECEIPT, STATIONS.BADGE, STATIONS.SCALE, STATIONS.MONITOR]), null);
    if (sh.finished && sh.won) state.room.setLightingMode("sunrise");
    const isSunriseWin = Boolean(sh.finished && sh.won);
    state.room.playConsequence({
      verdict: timedOut ? "suspicious" : verdict,
      correct: out.correct,
      direction: c.direction,
      onDone: isSunriseWin && !reduced ? () => {
        // Hold briefly so the sunrise camera rise + light shafts play out (~2.8s total, skippable via Enter/tap)
        setTimeout(() => { if (state.consequenceActive) finishConsequenceReveal(); }, 1350);
      } : finishConsequenceReveal,
    });
  } else {
    finishConsequenceReveal();
  }

  // Fallback timer so reveal ALWAYS fires even if tab/raf is throttled
  if (state.revealTimer) clearTimeout(state.revealTimer);
  state.revealTimer = setTimeout(() => {
    if (state.consequenceActive) {
      if (state.room) state.room.skipConsequence();
      finishConsequenceReveal();
    }
  }, reduced ? 20 : (sh.finished && sh.won ? 2900 : 1650));

  if (out.timedOut) {
    $("feedback-verdict").textContent = `Time ran out — Expected ${out.expected.toUpperCase()} (-34% trust)`;
  } else if (out.correct) {
    $("feedback-verdict").textContent = out.isTutorial
      ? `Practice check confirmed — ${out.expected.toUpperCase()}.`
      : `Right call — ${out.expected.toUpperCase()}`;
  } else {
    $("feedback-verdict").textContent = out.isTutorial
      ? `Practice check noted — expected ${out.expected.toUpperCase()} (no trust lost in guide).`
      : `Wrong call — Expected ${out.expected.toUpperCase()} (you chose ${out.chosen.toUpperCase()}, -34% trust)`;
  }

  const badge = $("feedback-source-badge");
  if (c.isChanged) {
    badge.textContent = "CHANGED FOR TRAINING";
    badge.className = "source-badge drill";
  } else {
    badge.textContent = "REAL · SOLANA MAINNET";
    badge.className = "source-badge real";
  }

  $("feedback-evidence").textContent = c.explanation;
  const factsEl = $("feedback-facts");
  if (factsEl) {
    if (!c.isChanged && Array.isArray(c.solanaFacts) && c.solanaFacts.length > 0) {
      factsEl.hidden = false;
      factsEl.innerHTML = "<strong>Facts from Solana mainnet:</strong><ul>" +
        c.solanaFacts.map((f) => "<li>" + esc(f) + "</li>").join("") +
        "</ul>";
    } else {
      factsEl.hidden = false;
      factsEl.innerHTML = "<strong>Training drill:</strong> " + esc(c.changeSummary || "Changed for practice — no real Solana record.");
    }
  }
  $("feedback-tech").textContent = c.techDetail;

  // NEVER show a real signature or explorer link on a changed case!
  $("feedback-explorer").innerHTML = (!c.isChanged && c.signature)
    ? txLink(c.signature, "View on Solana Explorer →")
    : '<span class="fine">Training drill · no real account</span>';

  const nextBtn = $("next-case-btn");
  if (sh.finished) {
    if (sh.won) {
      nextBtn.textContent = "View winning shift card →";
      const hourChip = $("hud-hour");
      if (hourChip) hourChip.textContent = "06:00 AM · Sunrise — Shift Complete";
      const bBanner = $("blackout-banner");
      if (bBanner) bBanner.hidden = true;
      if (state.room) {
        state.room.focusOverview();
        state.room.setLightingMode("sunrise");
      }
    } else {
      nextBtn.textContent = "View shift report (Trust 0%) →";
    }
  } else if (out.isTutorial) {
    nextBtn.textContent = "Start Hour 1 (12 movements) →";
  } else {
    nextBtn.textContent = "Next movement →";
  }

  updatePlayHud();
  nextBtn.focus();

  if (!out.correct) {
    sound.playWrongConsequence();
  } else if (sh.finished && sh.won) {
    sound.playSunrise();
  } else if (verdict === VERDICTS.NORMAL) {
    sound.playVerdictNormal();
  } else if (verdict === VERDICTS.SUSPICIOUS) {
    sound.playVerdictSuspicious();
  } else {
    sound.playVerdictUnknown();
  }
}

function renderShiftSummary() {
  const sh = state.shift;
  if (!sh) return;
  const info = gradeShift(sh);
  recordShiftOutcome(sh);

  $("guard-summary").hidden = false;
  const badgeEl = $("summary-badge");
  badgeEl.textContent = info.badge;
  badgeEl.className = "grade-circle mono" + (sh.won ? "" : " loss");

  $("summary-eyebrow").textContent = sh.overtime
    ? `Overtime Ended · ${sh.score} Cases Cleared`
    : (sh.won ? "Sunrise Reached · Shift Won" : "Trust Hit 0% · Shift Lost");
  $("summary-grade").textContent = info.rank;
  $("summary-note").textContent = info.note;

  $("summary-score").textContent = sh.overtime ? `${sh.score} cleared` : `${sh.score} / ${sh.cases.length}`;
  const modeTag = $("summary-mode-tag");
  if (modeTag) {
    modeTag.textContent = sh.mode === "daily"
      ? `DAILY SHIFT · ${sh.dailyDate} UTC`
      : sh.overtime
        ? `ENDLESS OVERTIME · ${sh.score} CLEARED`
        : "STANDARD 3-HOUR SHIFT";
  }
  $("summary-streak").textContent = String(sh.bestStreak);
  $("summary-trust").textContent = sh.trust + "%";
  $("summary-missed").textContent = sh.missedClues.length > 0 ? sh.missedClues[0] : "None — spotless watch";

  // Render inline preview of the Shareable Result Card PNG
  if (state.room && sh.won) state.room.setLightingMode("sunrise");
  if (state.data) {
    const cardCanvas = drawShiftCard({
      shift: sh,
      gradeInfo: info,
      vaultText: Number(state.data.vault.amountText).toFixed(2),
    });
    const imgEl = $("summary-card-img");
    if (imgEl) imgEl.src = cardCanvas.toDataURL("image/png");
  }

  $("summary-log").innerHTML = sh.results.map((r) => {
    const c = r.caseObj;
    const tag = c.isChanged
      ? '<span class="source-badge drill">CHANGED</span>'
      : '<span class="source-badge real">REAL</span>';
    const mark = r.correct
      ? '<span style="color:var(--green)">✓ Right</span>'
      : '<span style="color:var(--red)">✗ ' + esc(r.timedOut ? "Timed out" : "Expected " + r.expected) + "</span>";
    const link = (!c.isChanged && c.signature) ? " · " + txLink(c.signature, "Explorer") : "";
    return '<div class="summary-row"><span>' + tag + " H" + c.hour + " · " + esc(c.headline) + link + "</span><span>" + mark + "</span></div>";
  }).join("");
}

function setPaused(paused) {
  const sh = state.shift;
  if (!sh || sh.finished) return;
  sh.paused = Boolean(paused);
  if (state.room) state.room.setPaused(sh.paused);
  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = sh.paused || state.awaitingNext; });
  updatePlayHud();
}


const STORAGE_KEY = "percolator_watch_guard_v1";

function loadDeviceRecords() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { overtimeUnlocked: false, overtimeBest: 0, dailyStreak: 0, lastDailyWinDate: null };
    const parsed = JSON.parse(raw);
    return {
      overtimeUnlocked: Boolean(parsed.overtimeUnlocked),
      overtimeBest: Math.max(0, Number(parsed.overtimeBest) || 0),
      dailyStreak: Math.max(0, Number(parsed.dailyStreak) || 0),
      lastDailyWinDate: parsed.lastDailyWinDate || null,
    };
  } catch {
    return { overtimeUnlocked: false, overtimeBest: 0, dailyStreak: 0, lastDailyWinDate: null };
  }
}

function saveDeviceRecords(rec) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
  } catch {}
}

function recordShiftOutcome(sh) {
  const rec = loadDeviceRecords();
  if (sh.overtime) {
    if (sh.score > rec.overtimeBest) rec.overtimeBest = sh.score;
  } else if (sh.won) {
    rec.overtimeUnlocked = true;
    if (sh.mode === "daily" && sh.dailyDate) {
      if (rec.lastDailyWinDate !== sh.dailyDate) {
        const prev = rec.lastDailyWinDate ? new Date(rec.lastDailyWinDate + "T00:00:00Z") : null;
        const curr = new Date(sh.dailyDate + "T00:00:00Z");
        const diffDays = prev ? Math.round((curr - prev) / 86400000) : 0;
        rec.dailyStreak = diffDays === 1 ? rec.dailyStreak + 1 : 1;
        rec.lastDailyWinDate = sh.dailyDate;
      }
    }
  }
  saveDeviceRecords(rec);
  syncDeviceRecordsUI();
  return rec;
}

function syncDeviceRecordsUI() {
  const rec = loadDeviceRecords();
  const todayUtc = getUtcDateKey();
  const dateEl = $("daily-date-label");
  if (dateEl) dateEl.textContent = todayUtc;
  const streakEl = $("rec-daily-streak");
  if (streakEl) streakEl.textContent = String(rec.dailyStreak);
  const otEl = $("rec-overtime-best");
  if (otEl) otEl.textContent = rec.overtimeBest > 0 ? `${rec.overtimeBest} cases` : "—";

  const otBtn = $("start-overtime-btn");
  if (otBtn) {
    otBtn.disabled = !rec.overtimeUnlocked;
    otBtn.textContent = rec.overtimeUnlocked
      ? `Overtime (Best: ${rec.overtimeBest})`
      : "Overtime (Win to unlock)";
  }
  const sumOtBtn = $("summary-overtime-btn");
  if (sumOtBtn) {
    sumOtBtn.hidden = !rec.overtimeUnlocked;
  }
  const sumRec = $("summary-device-records");
  if (sumRec) {
    sumRec.textContent = `Saved on this device · Daily streak: ${rec.dailyStreak} · Overtime best: ${rec.overtimeBest > 0 ? rec.overtimeBest + " cases" : "—"}`;
  }
}

function startNewShift({ includeTutorial = true, mode = "standard" } = {}) {
  if (!state.history) return;
  stopCaseTimer();
  state.consequenceActive = false;
  state.awaitingNext = false;
  const untimedChecked = $("untimed-checkbox") ? $("untimed-checkbox").checked : false;
  if (mode === "daily") {
    state.shift = createDailyShift(state.history, getUtcDateKey(), { timedMode: !untimedChecked });
  } else if (mode === "overtime") {
    state.shift = createOvertimeShift(state.history, Date.now() ^ Math.floor(Math.random() * 1e9), {
      timedMode: !untimedChecked,
    });
  } else {
    state.shift = createShift(state.history, Date.now() ^ Math.floor(Math.random() * 1e9), {
      timedMode: !untimedChecked,
      includeTutorial,
    });
  }
  setFocusMode(true);
  renderActiveCase();
}

function exitShift() {
  stopCaseTimer();
  setFocusMode(false);
  $("guard-active").hidden = true;
  $("guard-summary").hidden = true;
  $("guard-idle").hidden = false;
  state.shift = null;
}

/* ==================== TIME REPLAY ==================== */
function renderReplayAt(idx, animateVault = true) {
  if (!state.history || !state.history.events.length) return;
  const events = state.history.events;
  const safe = Math.max(0, Math.min(events.length - 1, idx));
  state.replayIndex = safe;

  const ev = events[safe];
  const slider = $("replay-slider");
  if (slider) {
    slider.max = String(events.length - 1);
    slider.value = String(safe);
  }
  const pos = $("replay-pos");
  if (pos) pos.textContent = `${safe + 1} / ${events.length}`;

  $("rp-utc").textContent = ev.utc.replace("T", " ").replace(".000Z", " UTC");
  $("rp-phase").textContent = ev.phase === "setup" ? "Pre-round setup deposit" : "Round 17 live movement";

  const deltaEl = $("rp-delta");
  deltaEl.textContent = fmtSignedMoney(ev.deltaUsd);
  deltaEl.style.color = ev.direction === "in" ? "var(--green)" : "var(--amber)";
  $("rp-balance").textContent = "Balance: $" + grouped(ev.balanceAfterUsd);

  $("rp-program").textContent = ev.programName;
  $("rp-ix").textContent = ev.instructionType + " (" + ev.instructionCode + ")";
  $("rp-sig").innerHTML = txLink(ev.signature, short(ev.signature, 10, 8));

  let note = ev.knownAccounts && ev.knownAccounts.length
    ? "Accounts: " + ev.knownAccounts.join(", ")
    : "Certified Percolator program";
  if (ev.poolProof) {
    const before = (Number(ev.poolProof.poolBeforeMicro) / 1e6).toFixed(2);
    const after = (Number(ev.poolProof.poolAfterMicro) / 1e6).toFixed(2);
    note = `Pool proof (0x34/0x35): $${before} → $${after}`;
  }
  $("rp-note").textContent = note;

  drawReplayChart($("replay-canvas"), events, safe);

  const fillBar = $("replay-fill-bar");
  const fillVal = $("replay-fill-val");
  const deltaPill = $("replay-delta-pill");
  const pct = Math.max(2, Math.min(100, (Number(ev.balanceAfterUsd) / 10000) * 100));
  if (fillBar) fillBar.style.setProperty("--fill", pct.toFixed(1) + "%");
  if (fillVal) fillVal.textContent = fmtMoney(ev.balanceAfterUsd);
  if (deltaPill) {
    deltaPill.textContent = fmtSignedMoney(ev.deltaUsd);
    deltaPill.style.color = ev.direction === "in" ? "var(--green)" : "var(--amber)";
  }

  if (animateVault && state.scene && state.alarmFixtureId === "live") {
    state.scene.setBalance(Number(ev.balanceAfterUsd), Number(ev.deltaUsd));
  }
}

function stopReplay() {
  state.replayPlaying = false;
  if (state.replayTimer) {
    clearInterval(state.replayTimer);
    state.replayTimer = null;
  }
  const btn = $("replay-play");
  if (btn) {
    btn.textContent = "Play";
    btn.setAttribute("aria-pressed", "false");
  }
}

function startReplay() {
  if (!state.history || !state.history.events.length) return;
  if (state.replayIndex >= state.history.events.length - 1) renderReplayAt(0, true);
  state.replayPlaying = true;
  const btn = $("replay-play");
  if (btn) {
    btn.textContent = "Pause";
    btn.setAttribute("aria-pressed", "true");
  }
  const stepMs = state.replaySpeed === 12 ? 45 : (state.replaySpeed === 4 ? 130 : 380);
  if (state.replayTimer) clearInterval(state.replayTimer);
  state.replayTimer = setInterval(() => {
    if (state.replayIndex >= state.history.events.length - 1) {
      stopReplay();
      return;
    }
    renderReplayAt(state.replayIndex + 1, true);
  }, stepMs);
}

function initReplay() {
  if (!state.history || !state.history.events.length) return;
  const events = state.history.events;

  const sub = $("replay-subtitle");
  if (sub) {
    sub.textContent = `All ${events.length} real balance-changing mainnet transactions (${state.history.summary.setupCount} setup + ${state.history.summary.roundCount} Round 17), reconciled from $0.00 to $${grouped(state.history.liveBalanceUsd)} with ${state.history.summary.gaps.length} gaps.`;
  }
  const heroRec = $("hero-reconciled");
  if (heroRec) heroRec.textContent = `${events.length} real moves tracked`;

  const slider = $("replay-slider");
  slider.addEventListener("input", () => { stopReplay(); renderReplayAt(Number(slider.value), true); });
  $("replay-play").addEventListener("click", () => { if (state.replayPlaying) stopReplay(); else startReplay(); sound.playTick(); });
  $("replay-prev").addEventListener("click", () => { stopReplay(); renderReplayAt(state.replayIndex - 1, true); sound.playTick(); });
  $("replay-next").addEventListener("click", () => { stopReplay(); renderReplayAt(state.replayIndex + 1, true); sound.playTick(); });

  document.querySelectorAll(".speed-btn").forEach((b) => {
    b.addEventListener("click", () => {
      state.replaySpeed = Number(b.dataset.speed) || 1;
      document.querySelectorAll(".speed-btn").forEach((x) => {
        const on = x === b;
        x.classList.toggle("active", on);
        x.setAttribute("aria-pressed", String(on));
      });
      if (state.replayPlaying) startReplay();
    });
  });

  const findMilestone = (name) => {
    if (name === "setup") return Math.max(0, state.history.summary.setupCount - 1);
    if (name === "round-start") return Math.max(0, events.findIndex((e) => e.phase === "round"));
    if (name === "dec26-topup") return Math.max(0, events.findIndex((e) => e.utc.startsWith("2026-12-26T09:51:")));
    if (name === "reward") return Math.max(0, events.findIndex((e) => e.kind === "reward-auction"));
    return events.length - 1;
  };
  document.querySelectorAll(".milestone-btn").forEach((b) => {
    b.addEventListener("click", () => { stopReplay(); renderReplayAt(findMilestone(b.dataset.milestone), true); sound.playTick(); });
  });

  const canvas = $("replay-canvas");
  let dragging = false;
  const scrubFromClientX = (clientX) => {
    const rect = canvas.getBoundingClientRect();
    const padL = 54;
    const padR = 16;
    const rel = Math.max(0, Math.min(1, (clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR)));
    stopReplay();
    renderReplayAt(Math.round(rel * (events.length - 1)), true);
  };
  canvas.addEventListener("pointerdown", (e) => { dragging = true; canvas.setPointerCapture(e.pointerId); scrubFromClientX(e.clientX); });
  canvas.addEventListener("pointermove", (e) => { if (dragging) scrubFromClientX(e.clientX); });
  canvas.addEventListener("pointerup", () => { dragging = false; });
  canvas.addEventListener("pointercancel", () => { dragging = false; });
  canvas.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); stopReplay(); renderReplayAt(state.replayIndex - 1, true); }
    else if (e.key === "ArrowRight") { e.preventDefault(); stopReplay(); renderReplayAt(state.replayIndex + 1, true); }
    else if (e.key === "Home") { e.preventDefault(); stopReplay(); renderReplayAt(0, true); }
    else if (e.key === "End") { e.preventDefault(); stopReplay(); renderReplayAt(events.length - 1, true); }
    else if (e.key === " ") { e.preventDefault(); if (state.replayPlaying) stopReplay(); else startReplay(); }
  });

  renderReplayAt(events.length - 1, false);
}

/* ==================== SNAPSHOT EXPORT & CARDS ==================== */
function exportJson() {
  const d = state.data;
  if (!d) return "{}";
  return JSON.stringify({
    mode: state.mode,
    slot: d.slot,
    blockTime: d.blockTime,
    vault: d.vault,
    programs: d.programs.map((p) => ({ name: p.name, address: p.address, burned: p.burned, hashMatches: p.hashMatches })),
    historySummary: state.history ? state.history.summary : null,
  }, null, 2);
}

async function copyText(text, noteEl, label) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  if (noteEl) {
    noteEl.textContent = label;
    setTimeout(() => { if (noteEl.textContent === label) noteEl.textContent = ""; }, 2600);
  }
}

function downloadCanvasPng(canvas, filename, noteEl) {
  const url = canvas.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  if (noteEl) {
    noteEl.textContent = "Saved " + filename;
    setTimeout(() => { noteEl.textContent = ""; }, 2600);
  }
}

function drawSnapshotCard() {
  const d = state.data;
  const c = document.createElement("canvas");
  c.width = 1200;
  c.height = 630;
  const g = c.getContext("2d");
  const mono = "ui-monospace, Menlo, Consolas, monospace";
  const sans = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  g.fillStyle = "#080f12";
  g.fillRect(0, 0, 1200, 630);
  g.strokeStyle = "#1f3238";
  g.lineWidth = 2;
  g.strokeRect(24, 24, 1152, 582);

  g.fillStyle = "#2ef2a0";
  g.font = "700 18px " + mono;
  g.fillText("PERCOLATOR WATCH · SOLANA MAINNET ROUND 17", 64, 86);
  g.fillStyle = "#edf4f2";
  g.font = "800 72px " + mono;
  g.fillText("$" + grouped(d.vault.amountText), 64, 190);
  g.fillStyle = "#93aba5";
  g.font = "500 24px " + sans;
  g.fillText("DEX USDC Vault · Start prize $6,504.00 · Read-only watch", 64, 240);

  const burned = d.programs.filter((p) => p.burned).length;
  const matched = d.programs.filter((p) => p.hashMatches).length;
  g.fillStyle = "#2ef2a0";
  g.font = "600 26px " + mono;
  g.fillText(`Programs: ${burned}/${d.programs.length} burned · ${matched}/${d.programs.length} hashes match`, 64, 340);
  g.fillStyle = "#edf4f2";
  g.font = "500 22px " + mono;
  g.fillText("Slot " + Number(d.slot).toLocaleString("en-US") + " · " + (d.blockTime ? utc(d.blockTime) : d.capturedAtUtc), 64, 400);
  g.fillStyle = "#6f8681";
  g.font = "500 16px " + mono;
  g.fillText("beautyofhelin.github.io/percolator-watch · No wallet connection · No tracking", 64, 566);
  return c;
}

/* ==================== LIVE RPC SCAN & AUTO-REFRESH ==================== */
let autoTimer = null;
let autoSeconds = 60;

async function scanLive() {
  const rescanBtn = $("rescan");
  if (rescanBtn) rescanBtn.disabled = true;
  state.failures = [];
  try {
    const live = await scanMainnet(state.round, state.customRpc ? { rpc: state.customRpc } : {});
    state.data = live;
    state.mode = "live";
    setBanner("", "");
  } catch (e) {
    state.failures.push(String(e && e.message ? e.message : e));
    state.mode = "snapshot";
    setBanner("Cannot reach public Solana mainnet RPC right now. Showing last verified snapshot instead (no false vault alarm).", "warn");
  } finally {
    if (rescanBtn) rescanBtn.disabled = false;
    renderAll();
  }
}

function toggleAuto() {
  const btn = $("auto");
  const cd = $("countdown");
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
    btn.textContent = "Auto-refresh: Off";
    btn.setAttribute("aria-pressed", "false");
    cd.hidden = true;
    return;
  }
  autoSeconds = 60;
  btn.textContent = "Auto-refresh: On";
  btn.setAttribute("aria-pressed", "true");
  cd.hidden = false;
  cd.textContent = countdownLabel(autoSeconds);
  autoTimer = setInterval(() => {
    autoSeconds -= 1;
    if (autoSeconds <= 0) {
      autoSeconds = 60;
      scanLive();
    }
    cd.textContent = countdownLabel(autoSeconds);
  }, 1000);
}

/* ==================== GLOBAL KEYBOARD & BOOTSTRAP ==================== */
function bindEvents() {
  const soundBtn = $("sound-toggle");
  const toggleSound = () => {
    sound.setEnabled(!sound.enabled);
    soundBtn.setAttribute("aria-pressed", String(sound.enabled));
    $("sound-label").textContent = sound.enabled ? "Sound: On" : "Sound: Off";
    if (sound.enabled) sound.playTick();
  };
  soundBtn.addEventListener("click", toggleSound);

  // Hero CTAs
  $("start-shift-btn").addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: true }); });
  $("jump-replay-btn").addEventListener("click", () => { sound.playTick(); $("replay").scrollIntoView({ behavior: "smooth", block: "start" }); });

  // Shift launch & controls
  syncDeviceRecordsUI();
  $("guard-begin-btn").addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: true, mode: "standard" }); });
  const dailyBtn = $("start-daily-btn");
  if (dailyBtn) dailyBtn.addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false, mode: "daily" }); });
  const otBtn = $("start-overtime-btn");
  if (otBtn) otBtn.addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false, mode: "overtime" }); });
  const sumDailyBtn = $("summary-daily-btn");
  if (sumDailyBtn) sumDailyBtn.addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false, mode: "daily" }); });
  const sumOtBtn = $("summary-overtime-btn");
  if (sumOtBtn) sumOtBtn.addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false, mode: "overtime" }); });
  const roomCanvasEl = $("room-canvas");
  if (roomCanvasEl) {
    roomCanvasEl.addEventListener("pointerdown", () => {
      if (state.consequenceActive && state.room) {
        state.room.skipConsequence();
      }
    });
  }
  $("guard-begin-fast-btn").addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false }); });
  $("new-shift-btn").addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false }); });
  $("shift-exit-btn").addEventListener("click", () => { sound.playTick(); exitShift(); });
  $("summary-exit-btn").addEventListener("click", () => { sound.playTick(); exitShift(); });
  $("skip-tutorial-btn").addEventListener("click", () => {
    if (!state.shift) return;
    state.shift.tutorialDone = true;
    state.shift.inspected = new Set();
    sound.playTick();
    renderActiveCase();
  });

  $("shift-pause-btn").addEventListener("click", () => {
    if (!state.shift || state.shift.finished) return;
    setPaused(!state.shift.paused);
    sound.playTick();
  });
  $("shift-untimed-btn").addEventListener("click", () => {
    if (!state.shift || state.shift.finished) return;
    state.shift.timedMode = !state.shift.timedMode;
    if (state.shift.timedMode) startCaseClock();
    else stopCaseTimer();
    updatePlayHud();
    sound.playTick();
  });

  document.querySelectorAll(".station-tab").forEach((b) => {
    b.addEventListener("click", () => handleSelectStation(b.dataset.station));
  });
  document.querySelectorAll(".verdict-btn").forEach((b) => {
    b.addEventListener("click", () => handleVerdict(b.dataset.verdict));
  });
  $("next-case-btn").addEventListener("click", () => { sound.playTick(); renderActiveCase(); });
  const ovBtn = $("room-overview-btn");
  if (ovBtn) ovBtn.addEventListener("click", () => { sound.playTick(); handleRoomOverview(); });

  $("download-shift-card").addEventListener("click", () => {
    if (!state.shift || !state.data) return;
    const canvas = drawShiftCard({
      shift: state.shift,
      gradeInfo: gradeShift(state.shift),
      vaultText: Number(state.data.vault.amountText).toFixed(2),
    });
    downloadCanvasPng(canvas, "percolator-night-guard-shift.png", $("shift-card-note"));
  });

  // Auto-pause on window blur so switching tabs never unfairly drains the timer
  window.addEventListener("blur", () => {
    if (state.shift && !state.shift.finished && state.shift.timedMode && !state.shift.paused && !state.awaitingNext) {
      setPaused(true);
    }
  });

  // Existing controls
  $("rescan").addEventListener("click", scanLive);
  $("auto").addEventListener("click", toggleAuto);
  $("copy-json").addEventListener("click", () => copyText(exportJson(), $("action-note"), "JSON copied"));
  $("png").addEventListener("click", () => {
    if (!state.data) return;
    downloadCanvasPng(drawSnapshotCard(), "percolator-watch-snapshot.png", $("action-note"));
  });

  const rpcToggle = $("rpc-toggle");
  const rpcBox = $("rpc-box");
  rpcToggle.addEventListener("click", () => {
    const open = rpcBox.hidden;
    rpcBox.hidden = !open;
    rpcToggle.setAttribute("aria-expanded", String(open));
    if (open) $("rpc-input").focus();
  });
  rpcBox.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = $("rpc-input").value.trim();
    if (!val) return;
    state.customRpc = val;
    scanLive();
  });
  $("rpc-clear").addEventListener("click", () => {
    state.customRpc = null;
    $("rpc-input").value = "";
    scanLive();
  });

  document.querySelectorAll(".filter").forEach((b) => {
    b.addEventListener("click", () => applyFilter(b.dataset.filter));
  });

  const copyCaBtn = $("copy-ca");
  if (copyCaBtn) {
    copyCaBtn.addEventListener("click", () => {
      const ca = $("token-ca").textContent.trim();
      copyText(ca, $("copy-ca-note"), "Copied");
    });
  }

  // Global keyboard controls (Q/W/E/R inspect, 1/2/3 decide, Enter next, P pause, M sound, Escape exit)
  window.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const k = e.key.toLowerCase();
    if (k === "m") { toggleSound(); return; }

    if (state.shift && !$("guard-active").hidden) {
      if (k === "p" && !state.shift.finished) { e.preventDefault(); setPaused(!state.shift.paused); return; }
      if (e.key === "Escape") { e.preventDefault(); if (state.activeStation) handleRoomOverview(); else exitShift(); return; }

      if (!state.shift.paused && !state.awaitingNext) {
        if (k === "q") { e.preventDefault(); handleSelectStation(STATIONS.RECEIPT); }
        else if (k === "w") { e.preventDefault(); handleSelectStation(STATIONS.BADGE); }
        else if (k === "e") { e.preventDefault(); handleSelectStation(STATIONS.SCALE); }
        else if (k === "r") { e.preventDefault(); handleSelectStation(STATIONS.MONITOR); }
        else if (k === "0") { e.preventDefault(); handleRoomOverview(); }
        else if (k === "1" || k === "n") { e.preventDefault(); handleVerdict(VERDICTS.NORMAL); }
        else if (k === "2" || k === "s") { e.preventDefault(); handleVerdict(VERDICTS.SUSPICIOUS); }
        else if (k === "3" || k === "u") { e.preventDefault(); handleVerdict(VERDICTS.UNKNOWN); }
      } else if (state.consequenceActive && e.key === "Enter") {
        e.preventDefault();
        if (state.room) state.room.skipConsequence();
      } else if (state.awaitingNext && !state.consequenceActive && e.key === "Enter") {
        e.preventDefault();
        sound.playTick();
        renderActiveCase();
      }
    }
  });

  window.addEventListener("resize", () => {
    if (state.scene) state.scene.render();
    if (state.room) state.room.render();
    if (state.history) drawReplayChart($("replay-canvas"), state.history.events, state.replayIndex);
  });
}

async function boot() {
  updateElapsed();
  setInterval(updateElapsed, 1000);

  // Initialize 3D Hero Vault after first paint so headline & Start CTA never wait
  const initHero3D = () => {
    if (state.scene) return;
    state.scene = new HeroVault3D($("vault-canvas"));
    if (state.data?.vault?.amountText) state.scene.setBalance(Number(state.data.vault.amountText));
    state.scene.start();
  };
  if (typeof requestAnimationFrame !== "undefined") {
    requestAnimationFrame(() => setTimeout(initHero3D, 0));
  } else {
    initHero3D();
  }

  state.room = new VaultRoomStage($("room-canvas"), handleSelectStation);
  state.room.start();

  initAlarmFixtures();
  bindEvents();

  const [round, audit, snapshot, history] = await Promise.all([
    fetch("./data/round.json").then((r) => r.json()),
    fetch("./data/audit.json").then((r) => r.json()),
    fetch("./data/snapshot.json").then((r) => r.json()),
    fetch("./data/history.json").then((r) => r.json()),
  ]);

  state.round = round;
  state.audit = audit;
  state.history = history;

  if (validSnapshot(snapshot)) {
    state.data = snapshot;
    state.mode = "snapshot";
  }

  renderAudit();
  renderAll();
  initReplay();

  scanLive();
}

boot().catch((err) => {
  console.error("Boot failed:", err);
  setBanner("Failed to load local vault data.", "bad");
});
 + esc(entry.startUsd) + "</td>"
      + '<td data-label="Live on chain">' + liveCell(entry, row) + "</td>"
      + '<td data-label="Account" class="addr">' + addrLink(entry.address, short(entry.address, 6, 6)) + "</td>"
      + "</tr>";
  }).join("");
}

function renderAudit() {
  const a = state.audit;
  if (!a) return;
  const renderList = (items, kind) => items.map((item) => {
    const idAttr = item.id ? ' id="' + esc(kind + "-" + item.id) + '"' : "";
    const meta = item.file
      ? '<span class="file">' + esc(item.file) + "</span>"
      : (item.tag ? '<span class="tag">' + esc(item.tag) + "</span>" : "");
    const srcUrl = item.url || item.link;
    return '<li class="card' + (kind === "assumed" ? " assumed" : "") + '"' + idAttr + ">"
      + '<div class="card-head"><h4>' + esc(item.title) + "</h4>" + meta + "</div>"
      + "<p>" + esc(item.text) + "</p>"
      + (srcUrl ? '<p><a href="' + esc(srcUrl) + '" target="_blank" rel="noopener">Read source →</a></p>' : "")
      + "</li>";
  }).join("");
  const pl = $("proved-list");
  const al = $("assumed-list");
  if (pl) pl.innerHTML = renderList(a.proved || [], "proved");
  if (al) al.innerHTML = renderList(a.assumed || [], "assumed");
}

function applyFilter(f) {
  state.filter = f;
  document.querySelectorAll(".pills .pill").forEach((b) => {
    const on = b.dataset.filter === f;
    b.classList.toggle("is-on", on);
    b.setAttribute("aria-pressed", String(on));
  });
  const grid = $("audit-grid");
  if (!grid) return;
  grid.classList.toggle("only-proved", f === "proved");
  grid.classList.toggle("only-assumed", f === "assumed");
  grid.querySelectorAll(".audit-col").forEach((col) => {
    const kind = col.dataset.col;
    col.hidden = f !== "all" && f !== kind;
  });
}

function renderSigs() {
  const d = state.data;
  const tbody = $("sig-body");
  if (!d || !tbody) return;
  tbody.innerHTML = (d.signatures || []).slice(0, 15).map((s) =>
    "<tr>"
    + '<td data-label="Slot" class="mono">' + esc(Number(s.slot).toLocaleString("en-US")) + "</td>"
    + '<td data-label="Time (UTC)" class="mono">' + esc(utc(s.blockTime)) + "</td>"
    + '<td data-label="Status">' + (s.err ? '<span class="badge badge-bad">ERR</span>' : '<span class="badge badge-proved">OK</span>') + "</td>"
    + '<td data-label="Signature" class="addr">' + txLink(s.signature, short(s.signature, 10, 8)) + "</td>"
    + "</tr>"
  ).join("");
}

function renderAll() {
  renderStatus();
  renderPrograms();
  renderAccounts();
  renderSigs();
  renderAlarm();
}

/* ==================== ROUND 2: VAULT ROOM NIGHT GUARD GAME ==================== */
function stopCaseTimer() {
  if (state.caseTimer) {
    clearInterval(state.caseTimer);
    state.caseTimer = null;
  }
}

function setFocusMode(on) {
  const consoleEl = $("guard-console");
  if (consoleEl) consoleEl.classList.toggle("is-playing", on);
  document.body.classList.toggle("shift-locked", on);
  if (on && state.room) {
    setTimeout(() => state.room.render(), 40);
  }
}

function updatePlayHud() {
  const sh = state.shift;
  if (!sh) return;

  // During post-call reveal, keep header locked on the judged movement (never jump ahead to next movement!)
  const showingReveal = Boolean(state.awaitingNext && state.lastOutcome);
  const c = showingReveal ? state.lastOutcome.caseObj : getActiveCase(sh);
  const narrow = typeof window !== "undefined" && window.innerWidth <= 520;
  const isGuide = Boolean(c && c.isTutorial);

  if (sh.finished && sh.won) {
    $("hud-hour").textContent = narrow ? "06:00 Sunrise" : "06:00 AM · Sunrise — Shift Complete";
  } else {
    $("hud-hour").textContent = narrow
      ? (isGuide ? "Guide" : (c ? "H" + c.hour : "Done"))
      : (c ? c.hourLabel : "Shift over");
  }

  $("hud-case").hidden = narrow && isGuide;
  const shownNum = showingReveal
    ? (c && c.caseNum ? c.caseNum : sh.index)
    : Math.min(sh.index + 1, sh.cases.length);
  $("hud-case").textContent = isGuide
    ? "Guide"
    : (narrow ? `${shownNum}/${sh.cases.length}` : `${shownNum} / ${sh.cases.length}`);

  $("hud-streak").textContent = "Streak " + sh.streak;

  const fill = $("hud-trust-fill");
  fill.style.width = sh.trust + "%";
  fill.className = "trust-fill" + (sh.trust <= 34 ? " bad" : (sh.trust <= 67 ? " warn" : ""));
  $("hud-trust-val").textContent = sh.trust + "%";

  const timerEl = $("hud-timer");
  if (showingReveal) {
    // Stop and hide timer during reveal so it never sits frozen on a red countdown
    timerEl.hidden = true;
  } else if (!sh.timedMode || !c || c.isTutorial) {
    timerEl.hidden = false;
    timerEl.textContent = "Untimed";
    timerEl.className = "hud-chip mono";
  } else {
    timerEl.hidden = false;
    timerEl.textContent = Math.max(0, state.caseSecondsLeft) + "s";
    timerEl.className = "hud-chip mono" + (state.caseSecondsLeft <= 6 ? " bad" : (state.caseSecondsLeft <= 12 ? " warn" : ""));
  }

  const checksEl = $("hud-checks");
  const maxB = c ? c.inspectionBudget : 3;
  const rem = showingReveal ? (state.lastChecksLeft ?? 0) : remainingInspections(sh);
  checksEl.textContent = (typeof window !== "undefined" && window.innerWidth <= 380)
    ? `${rem}/${maxB} left`
    : `Checks ${rem}/${maxB}`;
  checksEl.className = "hud-chip mono" + (rem === 0 && !showingReveal ? " warn" : "");

  const untimedBtn = $("shift-untimed-btn");
  untimedBtn.textContent = sh.timedMode ? "Timed" : "Untimed";
  untimedBtn.setAttribute("aria-pressed", String(!sh.timedMode));

  const pauseBtn = $("shift-pause-btn");
  pauseBtn.textContent = sh.paused ? "Resume" : "Pause";
  pauseBtn.setAttribute("aria-pressed", String(sh.paused));
}

function renderStationReadout(station, blockedMsg = null) {
  const sh = state.shift;
  if (sh.overtime) ensureOvertimeCase(sh, state.history);
  const c = getActiveCase(sh);
  state.consequenceActive = false;
  const hintEl = $("consequence-hint");
  if (hintEl) hintEl.hidden = true;
  if (!c) return;

  const titleEl = $("clue-readout-title");
  const bodyEl = $("clue-readout-body");
  const overviewBtn = $("room-overview-btn");
  if (overviewBtn) overviewBtn.hidden = !station;

  const focusSet = new Set(c.focusStations || []);
  document.querySelectorAll(".station-tab").forEach((b) => {
    const st = b.dataset.station;
    const isAct = st === station;
    const isChk = sh.inspected.has(st);
    const isCue = (c.isTutorial || c.hour <= 1) && focusSet.has(st) && !isChk;
    b.classList.toggle("active", isAct);
    b.classList.toggle("checked", isChk);
    b.classList.toggle("cued", isCue);
    b.setAttribute("aria-selected", String(isAct));
  });

  if (blockedMsg) {
    titleEl.textContent = "No checks left for this movement";
    bodyEl.textContent = blockedMsg;
    return;
  }

  if (!station) {
    const dirWord = c.direction === "in" ? "Deposit IN" : "Withdrawal OUT";
    titleEl.textContent = `${c.headline} · ${dirWord}`;
    bodyEl.textContent = c.roomCue + ` (You have ${remainingInspections(sh)} checks — tap any glowing object in the 3D room or a station tab.)`;
    return;
  }

  if (station === STATIONS.RECEIPT) {
    const dirWord = c.direction === "in" ? "Money in" : "Money out";
    titleEl.textContent = `Receipt · ${c.movementRole}`;
    bodyEl.textContent = `Before ${c.beforeText} · ${dirWord} ${c.deltaText} · After ${c.afterText}. Check if Before + Change equals After.`;
    return;
  }

  if (station === STATIONS.BADGE) {
    if (!c.badgeReadable) {
      titleEl.textContent = "Badge scanner · Unreadable";
      bodyEl.textContent = "The scanner could not read this badge. Without proof either way, call Unknown.";
      return;
    }
    const listText = c.badgeApproved
      ? "This badge is on the approved guest list."
      : "This badge is NOT on the approved guest list.";
    titleEl.textContent = `Badge · ${c.badgeName}`;
    bodyEl.textContent = `${listText} Job: ${c.badgeRole}. This delivery is a ${c.movementRole.toLowerCase()}.`;
    return;
  }

  if (station === STATIONS.SCALE) {
    const lockText = c.vaultFrozen ? "FROZEN" : "Open";
    const sealText = c.sealIntact ? "Sealed" : "UNLOCKED";
    titleEl.textContent = "Tank scale & vault lock";
    const compareText = sh.inspected.has(STATIONS.RECEIPT)
      ? `Receipt After says ${c.afterText}.`
      : "Check the Receipt to see if both totals match.";
    bodyEl.textContent = `Tank holds ${c.scaleText}. ${compareText} Door lock: ${lockText}. Code lock: ${sealText}.`;
    return;
  }

  // Chain Log Monitor
  if (!c.monitorAvailable) {
    titleEl.textContent = "Chain Log · Offline";
    bodyEl.textContent = "The previous total and time are missing for this training delivery. Call Unknown.";
    return;
  }
  titleEl.textContent = `Chain Log · ${c.monitorTimeLabel}`;
  const startCompare = sh.inspected.has(STATIONS.RECEIPT)
    ? `Receipt starts at ${c.beforeText}.`
    : "Check the Receipt to see if the starting total connects.";
  bodyEl.textContent = `${c.monitorPrevLabel}. ${startCompare} Timing: ${c.monitorGapLabel}.`;
}

function handleSelectStation(station) {
  const sh = state.shift;
  if (!sh || sh.finished || state.awaitingNext || sh.paused) return;
  const res = inspectStation(sh, station);
  if (!res.ok) {
    sound.playWrong();
    renderStationReadout(state.activeStation, "You used all available checks for this movement. Use the clues you already inspected to make your call.");
    updatePlayHud();
    return;
  }
  state.activeStation = station;
  sound.playTick();
  if (state.room) {
    state.room.setInspected(sh.inspected, station);
  }
  renderStationReadout(station);
  updatePlayHud();
}

function handleRoomOverview() {
  const sh = state.shift;
  if (!sh || sh.finished || state.awaitingNext) return;
  state.activeStation = null;
  if (state.room) state.room.focusOverview();
  renderStationReadout(null);
}

function startCaseClock() {
  stopCaseTimer();
  const sh = state.shift;
  const c = getActiveCase(sh);
  if (!sh || !c || !sh.timedMode || c.isTutorial) return;
  state.caseSecondsLeft = c.timeLimitSec;
  updatePlayHud();
  state.caseTimer = setInterval(() => {
    if (!state.shift || state.shift.paused || state.awaitingNext || state.shift.finished) return;
    state.caseSecondsLeft -= 1;
    updatePlayHud();
    if (state.caseSecondsLeft <= 0) {
      stopCaseTimer();
      handleVerdict("timeout", true);
    }
  }, 1000);
}

function renderActiveCase() {
  const sh = state.shift;
  if (!sh) return;
  $("guard-idle").hidden = true;

  if (sh.finished) {
    stopCaseTimer();
    $("guard-active").hidden = true;
    renderShiftSummary();
    return;
  }

  const c = getActiveCase(sh);
  if (state.revealTimer) { clearTimeout(state.revealTimer); state.revealTimer = null; }
  state.awaitingNext = false;
  state.lastOutcome = null;
  state.activeStation = null;

  $("guard-summary").hidden = true;
  $("guard-active").hidden = false;
  $("case-feedback").hidden = true;
  $("play-controls-dock").hidden = false;
  $("tutorial-banner").hidden = !c.isTutorial;

  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = false; });

  const isBlackout = Boolean(c.blackout);
  const bBanner = $("blackout-banner");
  if (bBanner) {
    if (state.blackoutBannerTimer) { clearTimeout(state.blackoutBannerTimer); state.blackoutBannerTimer = null; }
    if (isBlackout && !state.blackoutAnnounced) {
      state.blackoutAnnounced = true;
      bBanner.hidden = false;
      bBanner.classList.remove("is-fading");
      state.blackoutBannerTimer = setTimeout(() => {
        bBanner.classList.add("is-fading");
        setTimeout(() => { bBanner.hidden = true; }, 450);
      }, 2800);
    } else if (!isBlackout) {
      state.blackoutAnnounced = false;
      bBanner.hidden = true;
      bBanner.classList.remove("is-fading");
    }
  }
  if (state.room) {
    state.room.setPaused(sh.paused);
    state.room.setLightingMode(isBlackout ? "blackout" : "normal");
    state.room.setCase(c, sh.inspected);
  }

  state.caseSecondsLeft = c.timeLimitSec;
  renderStationReadout(null);
  updatePlayHud();

  if (sh.timedMode && !c.isTutorial) startCaseClock();
  else stopCaseTimer();
}

function handleVerdict(verdict, timedOut = false) {
  const sh = state.shift;
  if (!sh || sh.finished || state.awaitingNext) return;
  if (sh.paused && !timedOut) return;
  stopCaseTimer();

  if (state.awaitingNext || state.consequenceActive) return;
  state.lastChecksLeft = remainingInspections(sh);
  const out = submitDecision(sh, verdict, { timedOut, history: state.history });
  if (!out) return;

  state.lastOutcome = out;
  state.awaitingNext = true;
  state.consequenceActive = true;
  const foldEl = $("facts-fold");
  if (foldEl) foldEl.open = false;
  const c = out.caseObj;
  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = true; });
  $("play-controls-dock").hidden = true;
  $("tutorial-banner").hidden = true;
  const overviewBtn = $("room-overview-btn");
  if (overviewBtn) overviewBtn.hidden = true;

  const fb = $("case-feedback");
  fb.className = "case-feedback " + (out.correct ? "correct" : "wrong");
  const takeawayEl = $("feedback-takeaway");
  if (takeawayEl) takeawayEl.textContent = c.takeaway || c.explanation;
  fb.hidden = true;

  const hintEl = $("consequence-hint");
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (hintEl) hintEl.hidden = reduced;

  const finishConsequenceReveal = () => {
    state.consequenceActive = false;
    if (hintEl) hintEl.hidden = true;
    if (state.awaitingNext) {
      fb.hidden = false;
      const nb = $("next-case-btn");
      if (nb) nb.focus();
    }
  };

  if (state.room) {
    state.room.setInspected(new Set([STATIONS.RECEIPT, STATIONS.BADGE, STATIONS.SCALE, STATIONS.MONITOR]), null);
    if (sh.finished && sh.won) state.room.setLightingMode("sunrise");
    const isSunriseWin = Boolean(sh.finished && sh.won);
    state.room.playConsequence({
      verdict: timedOut ? "suspicious" : verdict,
      correct: out.correct,
      direction: c.direction,
      onDone: isSunriseWin && !reduced ? () => {
        // Hold briefly so the sunrise camera rise + light shafts play out (~2.8s total, skippable via Enter/tap)
        setTimeout(() => { if (state.consequenceActive) finishConsequenceReveal(); }, 1350);
      } : finishConsequenceReveal,
    });
  } else {
    finishConsequenceReveal();
  }

  // Fallback timer so reveal ALWAYS fires even if tab/raf is throttled
  if (state.revealTimer) clearTimeout(state.revealTimer);
  state.revealTimer = setTimeout(() => {
    if (state.consequenceActive) {
      if (state.room) state.room.skipConsequence();
      finishConsequenceReveal();
    }
  }, reduced ? 20 : (sh.finished && sh.won ? 2900 : 1650));

  if (out.timedOut) {
    $("feedback-verdict").textContent = `Time ran out — Expected ${out.expected.toUpperCase()} (-34% trust)`;
  } else if (out.correct) {
    $("feedback-verdict").textContent = out.isTutorial
      ? `Practice check confirmed — ${out.expected.toUpperCase()}.`
      : `Right call — ${out.expected.toUpperCase()}`;
  } else {
    $("feedback-verdict").textContent = out.isTutorial
      ? `Practice check noted — expected ${out.expected.toUpperCase()} (no trust lost in guide).`
      : `Wrong call — Expected ${out.expected.toUpperCase()} (you chose ${out.chosen.toUpperCase()}, -34% trust)`;
  }

  const badge = $("feedback-source-badge");
  if (c.isChanged) {
    badge.textContent = "CHANGED FOR TRAINING";
    badge.className = "source-badge drill";
  } else {
    badge.textContent = "REAL · SOLANA MAINNET";
    badge.className = "source-badge real";
  }

  $("feedback-evidence").textContent = c.explanation;
  const factsEl = $("feedback-facts");
  if (factsEl) {
    if (!c.isChanged && Array.isArray(c.solanaFacts) && c.solanaFacts.length > 0) {
      factsEl.hidden = false;
      factsEl.innerHTML = "<strong>Facts from Solana mainnet:</strong><ul>" +
        c.solanaFacts.map((f) => "<li>" + esc(f) + "</li>").join("") +
        "</ul>";
    } else {
      factsEl.hidden = false;
      factsEl.innerHTML = "<strong>Training drill:</strong> " + esc(c.changeSummary || "Changed for practice — no real Solana record.");
    }
  }
  $("feedback-tech").textContent = c.techDetail;

  // NEVER show a real signature or explorer link on a changed case!
  $("feedback-explorer").innerHTML = (!c.isChanged && c.signature)
    ? txLink(c.signature, "View on Solana Explorer →")
    : '<span class="fine">Training drill · no real account</span>';

  const nextBtn = $("next-case-btn");
  if (sh.finished) {
    if (sh.won) {
      nextBtn.textContent = "View winning shift card →";
      const hourChip = $("hud-hour");
      if (hourChip) hourChip.textContent = "06:00 AM · Sunrise — Shift Complete";
      const bBanner = $("blackout-banner");
      if (bBanner) bBanner.hidden = true;
      if (state.room) {
        state.room.focusOverview();
        state.room.setLightingMode("sunrise");
      }
    } else {
      nextBtn.textContent = "View shift report (Trust 0%) →";
    }
  } else if (out.isTutorial) {
    nextBtn.textContent = "Start Hour 1 (12 movements) →";
  } else {
    nextBtn.textContent = "Next movement →";
  }

  updatePlayHud();
  nextBtn.focus();

  if (!out.correct) {
    sound.playWrongConsequence();
  } else if (sh.finished && sh.won) {
    sound.playSunrise();
  } else if (verdict === VERDICTS.NORMAL) {
    sound.playVerdictNormal();
  } else if (verdict === VERDICTS.SUSPICIOUS) {
    sound.playVerdictSuspicious();
  } else {
    sound.playVerdictUnknown();
  }
}

function renderShiftSummary() {
  const sh = state.shift;
  if (!sh) return;
  const info = gradeShift(sh);
  recordShiftOutcome(sh);

  $("guard-summary").hidden = false;
  const badgeEl = $("summary-badge");
  badgeEl.textContent = info.badge;
  badgeEl.className = "grade-circle mono" + (sh.won ? "" : " loss");

  $("summary-eyebrow").textContent = sh.overtime
    ? `Overtime Ended · ${sh.score} Cases Cleared`
    : (sh.won ? "Sunrise Reached · Shift Won" : "Trust Hit 0% · Shift Lost");
  $("summary-grade").textContent = info.rank;
  $("summary-note").textContent = info.note;

  $("summary-score").textContent = sh.overtime ? `${sh.score} cleared` : `${sh.score} / ${sh.cases.length}`;
  const modeTag = $("summary-mode-tag");
  if (modeTag) {
    modeTag.textContent = sh.mode === "daily"
      ? `DAILY SHIFT · ${sh.dailyDate} UTC`
      : sh.overtime
        ? `ENDLESS OVERTIME · ${sh.score} CLEARED`
        : "STANDARD 3-HOUR SHIFT";
  }
  $("summary-streak").textContent = String(sh.bestStreak);
  $("summary-trust").textContent = sh.trust + "%";
  $("summary-missed").textContent = sh.missedClues.length > 0 ? sh.missedClues[0] : "None — spotless watch";

  // Render inline preview of the Shareable Result Card PNG
  if (state.room && sh.won) state.room.setLightingMode("sunrise");
  if (state.data) {
    const cardCanvas = drawShiftCard({
      shift: sh,
      gradeInfo: info,
      vaultText: Number(state.data.vault.amountText).toFixed(2),
    });
    const imgEl = $("summary-card-img");
    if (imgEl) imgEl.src = cardCanvas.toDataURL("image/png");
  }

  $("summary-log").innerHTML = sh.results.map((r) => {
    const c = r.caseObj;
    const tag = c.isChanged
      ? '<span class="source-badge drill">CHANGED</span>'
      : '<span class="source-badge real">REAL</span>';
    const mark = r.correct
      ? '<span style="color:var(--green)">✓ Right</span>'
      : '<span style="color:var(--red)">✗ ' + esc(r.timedOut ? "Timed out" : "Expected " + r.expected) + "</span>";
    const link = (!c.isChanged && c.signature) ? " · " + txLink(c.signature, "Explorer") : "";
    return '<div class="summary-row"><span>' + tag + " H" + c.hour + " · " + esc(c.headline) + link + "</span><span>" + mark + "</span></div>";
  }).join("");
}

function setPaused(paused) {
  const sh = state.shift;
  if (!sh || sh.finished) return;
  sh.paused = Boolean(paused);
  if (state.room) state.room.setPaused(sh.paused);
  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = sh.paused || state.awaitingNext; });
  updatePlayHud();
}


const STORAGE_KEY = "percolator_watch_guard_v1";

function loadDeviceRecords() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { overtimeUnlocked: false, overtimeBest: 0, dailyStreak: 0, lastDailyWinDate: null };
    const parsed = JSON.parse(raw);
    return {
      overtimeUnlocked: Boolean(parsed.overtimeUnlocked),
      overtimeBest: Math.max(0, Number(parsed.overtimeBest) || 0),
      dailyStreak: Math.max(0, Number(parsed.dailyStreak) || 0),
      lastDailyWinDate: parsed.lastDailyWinDate || null,
    };
  } catch {
    return { overtimeUnlocked: false, overtimeBest: 0, dailyStreak: 0, lastDailyWinDate: null };
  }
}

function saveDeviceRecords(rec) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
  } catch {}
}

function recordShiftOutcome(sh) {
  const rec = loadDeviceRecords();
  if (sh.overtime) {
    if (sh.score > rec.overtimeBest) rec.overtimeBest = sh.score;
  } else if (sh.won) {
    rec.overtimeUnlocked = true;
    if (sh.mode === "daily" && sh.dailyDate) {
      if (rec.lastDailyWinDate !== sh.dailyDate) {
        const prev = rec.lastDailyWinDate ? new Date(rec.lastDailyWinDate + "T00:00:00Z") : null;
        const curr = new Date(sh.dailyDate + "T00:00:00Z");
        const diffDays = prev ? Math.round((curr - prev) / 86400000) : 0;
        rec.dailyStreak = diffDays === 1 ? rec.dailyStreak + 1 : 1;
        rec.lastDailyWinDate = sh.dailyDate;
      }
    }
  }
  saveDeviceRecords(rec);
  syncDeviceRecordsUI();
  return rec;
}

function syncDeviceRecordsUI() {
  const rec = loadDeviceRecords();
  const todayUtc = getUtcDateKey();
  const dateEl = $("daily-date-label");
  if (dateEl) dateEl.textContent = todayUtc;
  const streakEl = $("rec-daily-streak");
  if (streakEl) streakEl.textContent = String(rec.dailyStreak);
  const otEl = $("rec-overtime-best");
  if (otEl) otEl.textContent = rec.overtimeBest > 0 ? `${rec.overtimeBest} cases` : "—";

  const otBtn = $("start-overtime-btn");
  if (otBtn) {
    otBtn.disabled = !rec.overtimeUnlocked;
    otBtn.textContent = rec.overtimeUnlocked
      ? `Overtime (Best: ${rec.overtimeBest})`
      : "Overtime (Win to unlock)";
  }
  const sumOtBtn = $("summary-overtime-btn");
  if (sumOtBtn) {
    sumOtBtn.hidden = !rec.overtimeUnlocked;
  }
  const sumRec = $("summary-device-records");
  if (sumRec) {
    sumRec.textContent = `Saved on this device · Daily streak: ${rec.dailyStreak} · Overtime best: ${rec.overtimeBest > 0 ? rec.overtimeBest + " cases" : "—"}`;
  }
}

function startNewShift({ includeTutorial = true, mode = "standard" } = {}) {
  if (!state.history) return;
  stopCaseTimer();
  state.consequenceActive = false;
  state.awaitingNext = false;
  const untimedChecked = $("untimed-checkbox") ? $("untimed-checkbox").checked : false;
  if (mode === "daily") {
    state.shift = createDailyShift(state.history, getUtcDateKey(), { timedMode: !untimedChecked });
  } else if (mode === "overtime") {
    state.shift = createOvertimeShift(state.history, Date.now() ^ Math.floor(Math.random() * 1e9), {
      timedMode: !untimedChecked,
    });
  } else {
    state.shift = createShift(state.history, Date.now() ^ Math.floor(Math.random() * 1e9), {
      timedMode: !untimedChecked,
      includeTutorial,
    });
  }
  setFocusMode(true);
  renderActiveCase();
}

function exitShift() {
  stopCaseTimer();
  setFocusMode(false);
  $("guard-active").hidden = true;
  $("guard-summary").hidden = true;
  $("guard-idle").hidden = false;
  state.shift = null;
}

/* ==================== TIME REPLAY ==================== */
function renderReplayAt(idx, animateVault = true) {
  if (!state.history || !state.history.events.length) return;
  const events = state.history.events;
  const safe = Math.max(0, Math.min(events.length - 1, idx));
  state.replayIndex = safe;

  const ev = events[safe];
  const slider = $("replay-slider");
  if (slider) {
    slider.max = String(events.length - 1);
    slider.value = String(safe);
  }
  const pos = $("replay-pos");
  if (pos) pos.textContent = `${safe + 1} / ${events.length}`;

  $("rp-utc").textContent = ev.utc.replace("T", " ").replace(".000Z", " UTC");
  $("rp-phase").textContent = ev.phase === "setup" ? "Pre-round setup deposit" : "Round 17 live movement";

  const deltaEl = $("rp-delta");
  deltaEl.textContent = fmtSignedMoney(ev.deltaUsd);
  deltaEl.style.color = ev.direction === "in" ? "var(--green)" : "var(--amber)";
  $("rp-balance").textContent = "Balance: $" + grouped(ev.balanceAfterUsd);

  $("rp-program").textContent = ev.programName;
  $("rp-ix").textContent = ev.instructionType + " (" + ev.instructionCode + ")";
  $("rp-sig").innerHTML = txLink(ev.signature, short(ev.signature, 10, 8));

  let note = ev.knownAccounts && ev.knownAccounts.length
    ? "Accounts: " + ev.knownAccounts.join(", ")
    : "Certified Percolator program";
  if (ev.poolProof) {
    const before = (Number(ev.poolProof.poolBeforeMicro) / 1e6).toFixed(2);
    const after = (Number(ev.poolProof.poolAfterMicro) / 1e6).toFixed(2);
    note = `Pool proof (0x34/0x35): $${before} → $${after}`;
  }
  $("rp-note").textContent = note;

  drawReplayChart($("replay-canvas"), events, safe);

  const fillBar = $("replay-fill-bar");
  const fillVal = $("replay-fill-val");
  const deltaPill = $("replay-delta-pill");
  const pct = Math.max(2, Math.min(100, (Number(ev.balanceAfterUsd) / 10000) * 100));
  if (fillBar) fillBar.style.setProperty("--fill", pct.toFixed(1) + "%");
  if (fillVal) fillVal.textContent = fmtMoney(ev.balanceAfterUsd);
  if (deltaPill) {
    deltaPill.textContent = fmtSignedMoney(ev.deltaUsd);
    deltaPill.style.color = ev.direction === "in" ? "var(--green)" : "var(--amber)";
  }

  if (animateVault && state.scene && state.alarmFixtureId === "live") {
    state.scene.setBalance(Number(ev.balanceAfterUsd), Number(ev.deltaUsd));
  }
}

function stopReplay() {
  state.replayPlaying = false;
  if (state.replayTimer) {
    clearInterval(state.replayTimer);
    state.replayTimer = null;
  }
  const btn = $("replay-play");
  if (btn) {
    btn.textContent = "Play";
    btn.setAttribute("aria-pressed", "false");
  }
}

function startReplay() {
  if (!state.history || !state.history.events.length) return;
  if (state.replayIndex >= state.history.events.length - 1) renderReplayAt(0, true);
  state.replayPlaying = true;
  const btn = $("replay-play");
  if (btn) {
    btn.textContent = "Pause";
    btn.setAttribute("aria-pressed", "true");
  }
  const stepMs = state.replaySpeed === 12 ? 45 : (state.replaySpeed === 4 ? 130 : 380);
  if (state.replayTimer) clearInterval(state.replayTimer);
  state.replayTimer = setInterval(() => {
    if (state.replayIndex >= state.history.events.length - 1) {
      stopReplay();
      return;
    }
    renderReplayAt(state.replayIndex + 1, true);
  }, stepMs);
}

function initReplay() {
  if (!state.history || !state.history.events.length) return;
  const events = state.history.events;

  const sub = $("replay-subtitle");
  if (sub) {
    sub.textContent = `All ${events.length} real balance-changing mainnet transactions (${state.history.summary.setupCount} setup + ${state.history.summary.roundCount} Round 17), reconciled from $0.00 to $${grouped(state.history.liveBalanceUsd)} with ${state.history.summary.gaps.length} gaps.`;
  }
  const heroRec = $("hero-reconciled");
  if (heroRec) heroRec.textContent = `${events.length} real moves tracked`;

  const slider = $("replay-slider");
  slider.addEventListener("input", () => { stopReplay(); renderReplayAt(Number(slider.value), true); });
  $("replay-play").addEventListener("click", () => { if (state.replayPlaying) stopReplay(); else startReplay(); sound.playTick(); });
  $("replay-prev").addEventListener("click", () => { stopReplay(); renderReplayAt(state.replayIndex - 1, true); sound.playTick(); });
  $("replay-next").addEventListener("click", () => { stopReplay(); renderReplayAt(state.replayIndex + 1, true); sound.playTick(); });

  document.querySelectorAll(".speed-btn").forEach((b) => {
    b.addEventListener("click", () => {
      state.replaySpeed = Number(b.dataset.speed) || 1;
      document.querySelectorAll(".speed-btn").forEach((x) => {
        const on = x === b;
        x.classList.toggle("active", on);
        x.setAttribute("aria-pressed", String(on));
      });
      if (state.replayPlaying) startReplay();
    });
  });

  const findMilestone = (name) => {
    if (name === "setup") return Math.max(0, state.history.summary.setupCount - 1);
    if (name === "round-start") return Math.max(0, events.findIndex((e) => e.phase === "round"));
    if (name === "dec26-topup") return Math.max(0, events.findIndex((e) => e.utc.startsWith("2026-12-26T09:51:")));
    if (name === "reward") return Math.max(0, events.findIndex((e) => e.kind === "reward-auction"));
    return events.length - 1;
  };
  document.querySelectorAll(".milestone-btn").forEach((b) => {
    b.addEventListener("click", () => { stopReplay(); renderReplayAt(findMilestone(b.dataset.milestone), true); sound.playTick(); });
  });

  const canvas = $("replay-canvas");
  let dragging = false;
  const scrubFromClientX = (clientX) => {
    const rect = canvas.getBoundingClientRect();
    const padL = 54;
    const padR = 16;
    const rel = Math.max(0, Math.min(1, (clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR)));
    stopReplay();
    renderReplayAt(Math.round(rel * (events.length - 1)), true);
  };
  canvas.addEventListener("pointerdown", (e) => { dragging = true; canvas.setPointerCapture(e.pointerId); scrubFromClientX(e.clientX); });
  canvas.addEventListener("pointermove", (e) => { if (dragging) scrubFromClientX(e.clientX); });
  canvas.addEventListener("pointerup", () => { dragging = false; });
  canvas.addEventListener("pointercancel", () => { dragging = false; });
  canvas.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); stopReplay(); renderReplayAt(state.replayIndex - 1, true); }
    else if (e.key === "ArrowRight") { e.preventDefault(); stopReplay(); renderReplayAt(state.replayIndex + 1, true); }
    else if (e.key === "Home") { e.preventDefault(); stopReplay(); renderReplayAt(0, true); }
    else if (e.key === "End") { e.preventDefault(); stopReplay(); renderReplayAt(events.length - 1, true); }
    else if (e.key === " ") { e.preventDefault(); if (state.replayPlaying) stopReplay(); else startReplay(); }
  });

  renderReplayAt(events.length - 1, false);
}

/* ==================== SNAPSHOT EXPORT & CARDS ==================== */
function exportJson() {
  const d = state.data;
  if (!d) return "{}";
  return JSON.stringify({
    mode: state.mode,
    slot: d.slot,
    blockTime: d.blockTime,
    vault: d.vault,
    programs: d.programs.map((p) => ({ name: p.name, address: p.address, burned: p.burned, hashMatches: p.hashMatches })),
    historySummary: state.history ? state.history.summary : null,
  }, null, 2);
}

async function copyText(text, noteEl, label) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  if (noteEl) {
    noteEl.textContent = label;
    setTimeout(() => { if (noteEl.textContent === label) noteEl.textContent = ""; }, 2600);
  }
}

function downloadCanvasPng(canvas, filename, noteEl) {
  const url = canvas.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  if (noteEl) {
    noteEl.textContent = "Saved " + filename;
    setTimeout(() => { noteEl.textContent = ""; }, 2600);
  }
}

function drawSnapshotCard() {
  const d = state.data;
  const c = document.createElement("canvas");
  c.width = 1200;
  c.height = 630;
  const g = c.getContext("2d");
  const mono = "ui-monospace, Menlo, Consolas, monospace";
  const sans = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  g.fillStyle = "#080f12";
  g.fillRect(0, 0, 1200, 630);
  g.strokeStyle = "#1f3238";
  g.lineWidth = 2;
  g.strokeRect(24, 24, 1152, 582);

  g.fillStyle = "#2ef2a0";
  g.font = "700 18px " + mono;
  g.fillText("PERCOLATOR WATCH · SOLANA MAINNET ROUND 17", 64, 86);
  g.fillStyle = "#edf4f2";
  g.font = "800 72px " + mono;
  g.fillText("$" + grouped(d.vault.amountText), 64, 190);
  g.fillStyle = "#93aba5";
  g.font = "500 24px " + sans;
  g.fillText("DEX USDC Vault · Start prize $6,504.00 · Read-only watch", 64, 240);

  const burned = d.programs.filter((p) => p.burned).length;
  const matched = d.programs.filter((p) => p.hashMatches).length;
  g.fillStyle = "#2ef2a0";
  g.font = "600 26px " + mono;
  g.fillText(`Programs: ${burned}/${d.programs.length} burned · ${matched}/${d.programs.length} hashes match`, 64, 340);
  g.fillStyle = "#edf4f2";
  g.font = "500 22px " + mono;
  g.fillText("Slot " + Number(d.slot).toLocaleString("en-US") + " · " + (d.blockTime ? utc(d.blockTime) : d.capturedAtUtc), 64, 400);
  g.fillStyle = "#6f8681";
  g.font = "500 16px " + mono;
  g.fillText("beautyofhelin.github.io/percolator-watch · No wallet connection · No tracking", 64, 566);
  return c;
}

/* ==================== LIVE RPC SCAN & AUTO-REFRESH ==================== */
let autoTimer = null;
let autoSeconds = 60;

async function scanLive() {
  const rescanBtn = $("rescan");
  if (rescanBtn) rescanBtn.disabled = true;
  state.failures = [];
  try {
    const live = await scanMainnet(state.round, state.customRpc ? { rpc: state.customRpc } : {});
    state.data = live;
    state.mode = "live";
    setBanner("", "");
  } catch (e) {
    state.failures.push(String(e && e.message ? e.message : e));
    state.mode = "snapshot";
    setBanner("Cannot reach public Solana mainnet RPC right now. Showing last verified snapshot instead (no false vault alarm).", "warn");
  } finally {
    if (rescanBtn) rescanBtn.disabled = false;
    renderAll();
  }
}

function toggleAuto() {
  const btn = $("auto");
  const cd = $("countdown");
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
    btn.textContent = "Auto-refresh: Off";
    btn.setAttribute("aria-pressed", "false");
    cd.hidden = true;
    return;
  }
  autoSeconds = 60;
  btn.textContent = "Auto-refresh: On";
  btn.setAttribute("aria-pressed", "true");
  cd.hidden = false;
  cd.textContent = countdownLabel(autoSeconds);
  autoTimer = setInterval(() => {
    autoSeconds -= 1;
    if (autoSeconds <= 0) {
      autoSeconds = 60;
      scanLive();
    }
    cd.textContent = countdownLabel(autoSeconds);
  }, 1000);
}

/* ==================== GLOBAL KEYBOARD & BOOTSTRAP ==================== */
function bindEvents() {
  const soundBtn = $("sound-toggle");
  const toggleSound = () => {
    sound.setEnabled(!sound.enabled);
    soundBtn.setAttribute("aria-pressed", String(sound.enabled));
    $("sound-label").textContent = sound.enabled ? "Sound: On" : "Sound: Off";
    if (sound.enabled) sound.playTick();
  };
  soundBtn.addEventListener("click", toggleSound);

  // Hero CTAs
  $("start-shift-btn").addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: true }); });
  $("jump-replay-btn").addEventListener("click", () => { sound.playTick(); $("replay").scrollIntoView({ behavior: "smooth", block: "start" }); });

  // Shift launch & controls
  syncDeviceRecordsUI();
  $("guard-begin-btn").addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: true, mode: "standard" }); });
  const dailyBtn = $("start-daily-btn");
  if (dailyBtn) dailyBtn.addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false, mode: "daily" }); });
  const otBtn = $("start-overtime-btn");
  if (otBtn) otBtn.addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false, mode: "overtime" }); });
  const sumDailyBtn = $("summary-daily-btn");
  if (sumDailyBtn) sumDailyBtn.addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false, mode: "daily" }); });
  const sumOtBtn = $("summary-overtime-btn");
  if (sumOtBtn) sumOtBtn.addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false, mode: "overtime" }); });
  const roomCanvasEl = $("room-canvas");
  if (roomCanvasEl) {
    roomCanvasEl.addEventListener("pointerdown", () => {
      if (state.consequenceActive && state.room) {
        state.room.skipConsequence();
      }
    });
  }
  $("guard-begin-fast-btn").addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false }); });
  $("new-shift-btn").addEventListener("click", () => { sound.playTick(); startNewShift({ includeTutorial: false }); });
  $("shift-exit-btn").addEventListener("click", () => { sound.playTick(); exitShift(); });
  $("summary-exit-btn").addEventListener("click", () => { sound.playTick(); exitShift(); });
  $("skip-tutorial-btn").addEventListener("click", () => {
    if (!state.shift) return;
    state.shift.tutorialDone = true;
    state.shift.inspected = new Set();
    sound.playTick();
    renderActiveCase();
  });

  $("shift-pause-btn").addEventListener("click", () => {
    if (!state.shift || state.shift.finished) return;
    setPaused(!state.shift.paused);
    sound.playTick();
  });
  $("shift-untimed-btn").addEventListener("click", () => {
    if (!state.shift || state.shift.finished) return;
    state.shift.timedMode = !state.shift.timedMode;
    if (state.shift.timedMode) startCaseClock();
    else stopCaseTimer();
    updatePlayHud();
    sound.playTick();
  });

  document.querySelectorAll(".station-tab").forEach((b) => {
    b.addEventListener("click", () => handleSelectStation(b.dataset.station));
  });
  document.querySelectorAll(".verdict-btn").forEach((b) => {
    b.addEventListener("click", () => handleVerdict(b.dataset.verdict));
  });
  $("next-case-btn").addEventListener("click", () => { sound.playTick(); renderActiveCase(); });
  const ovBtn = $("room-overview-btn");
  if (ovBtn) ovBtn.addEventListener("click", () => { sound.playTick(); handleRoomOverview(); });

  $("download-shift-card").addEventListener("click", () => {
    if (!state.shift || !state.data) return;
    const canvas = drawShiftCard({
      shift: state.shift,
      gradeInfo: gradeShift(state.shift),
      vaultText: Number(state.data.vault.amountText).toFixed(2),
    });
    downloadCanvasPng(canvas, "percolator-night-guard-shift.png", $("shift-card-note"));
  });

  // Auto-pause on window blur so switching tabs never unfairly drains the timer
  window.addEventListener("blur", () => {
    if (state.shift && !state.shift.finished && state.shift.timedMode && !state.shift.paused && !state.awaitingNext) {
      setPaused(true);
    }
  });

  // Existing controls
  $("rescan").addEventListener("click", scanLive);
  $("auto").addEventListener("click", toggleAuto);
  $("copy-json").addEventListener("click", () => copyText(exportJson(), $("action-note"), "JSON copied"));
  $("png").addEventListener("click", () => {
    if (!state.data) return;
    downloadCanvasPng(drawSnapshotCard(), "percolator-watch-snapshot.png", $("action-note"));
  });

  const rpcToggle = $("rpc-toggle");
  const rpcBox = $("rpc-box");
  rpcToggle.addEventListener("click", () => {
    const open = rpcBox.hidden;
    rpcBox.hidden = !open;
    rpcToggle.setAttribute("aria-expanded", String(open));
    if (open) $("rpc-input").focus();
  });
  rpcBox.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = $("rpc-input").value.trim();
    if (!val) return;
    state.customRpc = val;
    scanLive();
  });
  $("rpc-clear").addEventListener("click", () => {
    state.customRpc = null;
    $("rpc-input").value = "";
    scanLive();
  });

  document.querySelectorAll(".filter").forEach((b) => {
    b.addEventListener("click", () => applyFilter(b.dataset.filter));
  });

  const copyCaBtn = $("copy-ca");
  if (copyCaBtn) {
    copyCaBtn.addEventListener("click", () => {
      const ca = $("token-ca").textContent.trim();
      copyText(ca, $("copy-ca-note"), "Copied");
    });
  }

  // Global keyboard controls (Q/W/E/R inspect, 1/2/3 decide, Enter next, P pause, M sound, Escape exit)
  window.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const k = e.key.toLowerCase();
    if (k === "m") { toggleSound(); return; }

    if (state.shift && !$("guard-active").hidden) {
      if (k === "p" && !state.shift.finished) { e.preventDefault(); setPaused(!state.shift.paused); return; }
      if (e.key === "Escape") { e.preventDefault(); if (state.activeStation) handleRoomOverview(); else exitShift(); return; }

      if (!state.shift.paused && !state.awaitingNext) {
        if (k === "q") { e.preventDefault(); handleSelectStation(STATIONS.RECEIPT); }
        else if (k === "w") { e.preventDefault(); handleSelectStation(STATIONS.BADGE); }
        else if (k === "e") { e.preventDefault(); handleSelectStation(STATIONS.SCALE); }
        else if (k === "r") { e.preventDefault(); handleSelectStation(STATIONS.MONITOR); }
        else if (k === "0") { e.preventDefault(); handleRoomOverview(); }
        else if (k === "1" || k === "n") { e.preventDefault(); handleVerdict(VERDICTS.NORMAL); }
        else if (k === "2" || k === "s") { e.preventDefault(); handleVerdict(VERDICTS.SUSPICIOUS); }
        else if (k === "3" || k === "u") { e.preventDefault(); handleVerdict(VERDICTS.UNKNOWN); }
      } else if (state.consequenceActive && e.key === "Enter") {
        e.preventDefault();
        if (state.room) state.room.skipConsequence();
      } else if (state.awaitingNext && !state.consequenceActive && e.key === "Enter") {
        e.preventDefault();
        sound.playTick();
        renderActiveCase();
      }
    }
  });

  window.addEventListener("resize", () => {
    if (state.scene) state.scene.render();
    if (state.room) state.room.render();
    if (state.history) drawReplayChart($("replay-canvas"), state.history.events, state.replayIndex);
  });
}

async function boot() {
  updateElapsed();
  setInterval(updateElapsed, 1000);

  // Initialize 3D Hero Vault after first paint so headline & Start CTA never wait
  const initHero3D = () => {
    if (state.scene) return;
    state.scene = new HeroVault3D($("vault-canvas"));
    if (state.data?.vault?.amountText) state.scene.setBalance(Number(state.data.vault.amountText));
    state.scene.start();
  };
  if (typeof requestAnimationFrame !== "undefined") {
    requestAnimationFrame(() => setTimeout(initHero3D, 0));
  } else {
    initHero3D();
  }

  state.room = new VaultRoomStage($("room-canvas"), handleSelectStation);
  state.room.start();

  initAlarmFixtures();
  bindEvents();

  const [round, audit, snapshot, history] = await Promise.all([
    fetch("./data/round.json").then((r) => r.json()),
    fetch("./data/audit.json").then((r) => r.json()),
    fetch("./data/snapshot.json").then((r) => r.json()),
    fetch("./data/history.json").then((r) => r.json()),
  ]);

  state.round = round;
  state.audit = audit;
  state.history = history;

  if (validSnapshot(snapshot)) {
    state.data = snapshot;
    state.mode = "snapshot";
  }

  renderAudit();
  renderAll();
  initReplay();

  scanLive();
}

boot().catch((err) => {
  console.error("Boot failed:", err);
  setBanner("Failed to load local vault data.", "bad");
});
