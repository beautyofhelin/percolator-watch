import { scanMainnet, validSnapshot } from "./chain.js";
import { formatElapsed, vaultStatus, countdownLabel } from "./status.js";

const $ = (id) => document.getElementById(id);
const EXPLORER = "https://explorer.solana.com";
const state = { round: null, audit: null, data: null, mode: "loading", customRpc: null, filter: "all", failures: [] };

const short = (s, a = 4, b = 4) => (s && s.length > a + b + 1 ? s.slice(0, a) + "…" + s.slice(-b) : s || "—");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const utc = (t) => (t ? new Date(t * 1000).toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC") : "—");
const addrLink = (a, label) => '<a class="addr" href="' + EXPLORER + "/address/" + esc(a) + '" target="_blank" rel="noopener" title="' + esc(a) + '">' + esc(label || a) + "</a>";

function grouped(amountText) {
  const [w, f] = amountText.split(".");
  return w.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "." + f;
}

function setBanner(text, kind) {
  const b = $("banner");
  if (!text) { b.hidden = true; b.textContent = ""; return; }
  b.hidden = false;
  b.textContent = text;
  b.className = "banner" + (kind === "error" ? " error" : "");
}

function renderStatus() {
  const d = state.data;
  if (!d) return;
  $("vault-balance").textContent = grouped(d.vault.amountText);
  $("vault-label").textContent = state.mode === "live" ? "DEX USDC vault, live" : "DEX USDC vault, cached snapshot";
  $("vault-frozen").textContent = d.vault.frozen ? "vault is frozen" : "vault not frozen";
  const burned = d.programs.filter((p) => p.burned).length;
  $("burn-count").textContent = burned + " / " + d.programs.length;
  $("slot-value").textContent = d.slot.toLocaleString("en-US");
  $("time-value").textContent = (state.mode === "live" ? "Live · " : "Snapshot · ") + (d.blockTime ? utc(d.blockTime) : d.capturedAtUtc);
  const vs = vaultStatus(d.vault.amount);
  const pill = $("vault-status");
  pill.textContent = vs.label;
  pill.dataset.kind = vs.kind;
  pill.title = (state.mode === "live" ? "Live vault balance " : "Cached vault balance ") + grouped(d.vault.amountText) + " USDC";
  const dot = $("net-dot");
  dot.className = "dot " + (state.mode === "live" ? "live" : "cached");
  $("net-label").textContent = state.mode === "live" ? "MAINNET · LIVE" : "MAINNET · CACHED";
}

function renderPrograms() {
  const d = state.data;
  $("program-list").innerHTML = d.programs.map((p) => {
    const badge = p.burned
      ? '<span class="badge badge-proved" data-burned="yes">BURNED</span>'
      : '<span class="badge badge-bad" data-burned="no">AUTHORITY SET</span>';
    const hashLine = p.hashMatches
      ? '<span class="hash-ok">Matches certified build</span>'
      : '<span class="badge badge-bad">HASH DIFFERS</span>';
    return '<article class="prog" data-program="' + esc(p.id) + '">'
      + '<div class="prog-top"><h3>' + esc(p.name) + "</h3>" + badge + "</div>"
      + '<p class="prog-role">' + esc(p.role) + "</p>"
      + '<div class="kv"><span>Program</span>' + addrLink(p.address) + "</div>"
      + '<div class="kv"><span>ProgramData</span>' + addrLink(p.programData) + "</div>"
      + '<div class="kv"><span>Upgrade authority option byte</span><code>' + esc(p.authorityOption) + (p.burned ? " · Authority: none" : " · " + esc(p.upgradeAuthority)) + "</code></div>"
      + '<div class="kv"><span>Deployed at slot</span><code>' + esc(Number(p.deploySlot).toLocaleString("en-US")) + "</code></div>"
      + '<div class="kv"><span>SHA-256, certified 54c7ebe</span><span class="hash">' + esc(p.certifiedSha256) + "</span>" + hashLine + "</div>"
      + "</article>";
  }).join("");
}

function liveCell(entry, row) {
  if (!row || !row.exists) return '<span class="live-main">Account not found</span>';
  const ownerName = state.round.programs.find((p) => p.address === row.owner);
  const status = "Exists · owner " + (ownerName ? ownerName.name : short(row.owner)) + " · " + row.dataSize + " bytes";
  if (entry.kind === "portfolio") {
    return '<span class="live-main">Capital ' + esc(grouped(row.capitalText)) + ' USDC</span><span class="live-sub">' + esc(status) + " · " + row.legs.length + " open position" + (row.legs.length === 1 ? "" : "s") + "</span>";
  }
  return '<span class="live-main">Pool amount ' + esc(grouped(row.marketRecordedText)) + ' USDC</span><span class="live-sub">' + esc(status) + " · " + esc(grouped(units(row.totalShares))) + " shares</span>";
}

function units(raw) {
  const v = BigInt(raw);
  return (v / 1000000n).toString() + "." + (v % 1000000n).toString().padStart(6, "0");
}

function renderAccounts() {
  const d = state.data;
  const rows = state.round.prizes.map((p) => ({ entry: p, keeper: false })).concat([{ entry: { ...state.round.keeper, kind: "portfolio" }, keeper: true }]);
  $("accounts-body").innerHTML = rows.map(({ entry, keeper }) => {
    const row = d.accounts.find((a) => a.id === entry.id);
    return '<tr' + (keeper ? ' class="keeper"' : "") + ' data-account="' + esc(entry.id) + '">'
      + '<td data-label="Role"><span class="role-name">' + esc(entry.role) + "</span>" + (keeper ? ' <span class="badge badge-assumed">NOT A PRIZE</span>' : "") + '<div class="role-detail">' + esc(entry.detail) + "</div></td>"
      + '<td data-label="Start" class="num">' + (keeper ? "—" : "$" + esc(entry.startUsd)) + "</td>"
      + '<td data-label="Live on chain">' + liveCell(entry, row) + "</td>"
      + '<td data-label="Account">' + addrLink(entry.address) + "</td>"
      + "</tr>";
  }).join("");
}

function renderAudit() {
  const a = state.audit;
  $("proved-list").innerHTML = a.proved.map((p) => '<li class="card" id="proved-' + esc(p.id) + '"><div class="card-head"><h4>' + esc(p.title) + '</h4><a class="file" href="' + esc(p.url) + '" target="_blank" rel="noopener">' + esc(p.file) + "</a></div><p>" + esc(p.text) + "</p></li>").join("");
  $("assumed-list").innerHTML = a.assumed.map((p) => '<li class="card assumed" id="assumed-' + esc(p.id) + '"><div class="card-head"><h4>' + esc(p.title) + '</h4><a class="file tag" href="' + esc(p.url) + '" target="_blank" rel="noopener">' + esc(p.tag) + "</a></div><p>" + esc(p.text) + '</p><p><span class="badge badge-assumed">' + esc(p.kind.toUpperCase()) + "</span></p></li>").join("");
}

function applyFilter(f) {
  state.filter = f;
  document.querySelectorAll(".pill").forEach((b) => {
    const on = b.dataset.filter === f;
    b.classList.toggle("is-on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  const grid = $("audit-grid");
  grid.classList.toggle("only-proved", f === "proved");
  grid.classList.toggle("only-assumed", f === "assumed");
  grid.querySelector('[data-col="proved"]').hidden = f === "assumed";
  grid.querySelector('[data-col="assumed"]').hidden = f === "proved";
}

function renderSigs() {
  const d = state.data;
  if (d.signaturesOk === false) {
    $("sig-body").innerHTML = '<tr><td colspan="4">The latest vault transactions could not be read from the RPC this time. The other values on this page are not affected. Click Rescan live to try again.</td></tr>';
    return;
  }
  if (!d.signatures.length) {
    $("sig-body").innerHTML = '<tr><td colspan="4">No recent vault transactions were returned.</td></tr>';
    return;
  }
  $("sig-body").innerHTML = d.signatures.map((s) => "<tr>"
    + '<td data-label="Slot" class="num">' + esc(s.slot.toLocaleString("en-US")) + "</td>"
    + '<td data-label="Time (UTC)" class="num">' + esc(utc(s.blockTime)) + "</td>"
    + '<td data-label="Status">' + (s.err ? '<span class="badge badge-bad">FAILED</span>' : '<span class="badge badge-proved">SUCCESS</span>') + "</td>"
    + '<td data-label="Signature"><a class="addr" href="' + EXPLORER + "/tx/" + esc(s.signature) + '" target="_blank" rel="noopener" title="' + esc(s.signature) + '">' + esc(short(s.signature, 10, 10)) + "</a></td>"
    + "</tr>").join("");
}

function renderAll() {
  renderStatus();
  renderPrograms();
  renderAccounts();
  renderSigs();
}

function exportJson() {
  const d = state.data;
  return JSON.stringify({
    project: "Percolator Watch",
    round: 17,
    source: state.mode,
    slot: d.slot,
    timeUtc: d.blockTime ? utc(d.blockTime) : d.capturedAtUtc,
    vault: d.vault,
    startPrizeUsd: state.round.startPrizeUsd,
    programs: d.programs,
    accounts: d.accounts,
    signatures: d.signatures,
  }, null, 2);
}

async function copyJson() {
  const text = exportJson();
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
  $("action-note").textContent = "JSON copied";
}

function drawCard() {
  const d = state.data;
  const c = document.createElement("canvas");
  c.width = 1200;
  c.height = 630;
  const g = c.getContext("2d");
  g.fillStyle = "#07090a";
  g.fillRect(0, 0, 1200, 630);
  g.strokeStyle = "rgba(46,242,160,0.07)";
  for (let x = 0; x <= 1200; x += 48) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 630); g.stroke(); }
  for (let y = 0; y <= 630; y += 48) { g.beginPath(); g.moveTo(0, y); g.lineTo(1200, y); g.stroke(); }
  g.fillStyle = "#2ef2a0";
  g.fillRect(0, 0, 10, 630);
  const mono = "ui-monospace, Menlo, Consolas, monospace";
  g.fillStyle = "#2ef2a0";
  g.font = "600 20px " + mono;
  g.fillText("PERCOLATOR WATCH  ·  SOLANA MAINNET  ·  ROUND 17", 56, 70);
  g.fillStyle = "#e7efec";
  g.font = "700 64px Inter, Arial, sans-serif";
  g.fillText("Bug bounty status", 56, 150);
  g.fillStyle = "#8fa39d";
  g.font = "18px " + mono;
  g.fillText("DEX USDC VAULT, " + (state.mode === "live" ? "LIVE" : "CACHED SNAPSHOT"), 56, 220);
  g.fillStyle = "#2ef2a0";
  g.font = "700 84px " + mono;
  g.fillText(grouped(d.vault.amountText) + " USDC", 56, 305);
  g.fillStyle = "#e7efec";
  g.font = "26px " + mono;
  g.fillText("Start prize  $6,504.00  across 8 accounts", 56, 365);
  const burned = d.programs.filter((p) => p.burned).length;
  const matched = d.programs.filter((p) => p.hashMatches).length;
  g.fillStyle = burned === 5 ? "#2ef2a0" : "#f2b33d";
  g.fillText("Upgrade keys burned  " + burned + " / 5", 56, 415);
  g.fillStyle = matched === 5 ? "#2ef2a0" : "#f2b33d";
  g.fillText("Program hashes match certified 54c7ebe  " + matched + " / 5", 56, 460);
  g.fillStyle = "#8fa39d";
  g.font = "20px " + mono;
  g.fillText("Slot " + d.slot.toLocaleString("en-US") + "   " + (d.blockTime ? utc(d.blockTime) : d.capturedAtUtc), 56, 520);
  g.fillStyle = "#647873";
  g.font = "18px " + mono;
  g.fillText("Read-only community tracker · @beautyofhelin · not affiliated with aeyakovenko", 56, 575);
  return c;
}

function downloadPng() {
  const c = drawCard();
  c.toBlob((blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "percolator-watch-round-17.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    $("action-note").textContent = "PNG card downloaded";
  }, "image/png");
}

async function loadJson(path) {
  const res = await fetch(path, { cache: "no-cache" });
  if (!res.ok) throw new Error("could not load " + path);
  return res.json();
}

/** Why the live scan failed, from the errors of every endpoint that was tried. */
function failureReason() {
  const list = state.failures.length ? state.failures : [];
  const statuses = list.map((e) => e && e.status);
  const custom = !!state.customRpc;
  const who = custom ? "Your custom RPC" : "The public RPC";
  if (statuses.includes(429)) return who + " is rate-limiting requests (429).";
  if (statuses.includes(403)) return who + " refused the request (403).";
  if (statuses.includes("timeout")) return who + " did not answer within 12 seconds.";
  const http = statuses.find((s) => typeof s === "number" && s >= 400);
  if (http) return who + " answered with an error (HTTP " + http + ").";
  return who + " did not answer.";
}

function failureBanner() {
  const d = state.data;
  const when = d.blockTime ? utc(d.blockTime) : d.capturedAtUtc;
  return "Not live. " + failureReason() + " Showing the last data this page has: slot " + d.slot.toLocaleString("en-US") + ", " + when + ". Click Rescan live to try again, or set a custom RPC.";
}

async function rescan() {
  const btn = $("rescan");
  btn.disabled = true;
  $("action-note").textContent = "Reading mainnet…";
  try {
    const live = await scanMainnet(state.round, { rpc: state.customRpc || undefined });
    state.data = live;
    state.mode = "live";
    state.failures = [];
    setBanner("");
    $("action-note").textContent = live.signaturesOk === false ? "Live scan done, but the vault transactions could not be read" : "Live scan done";
  } catch (e) {
    state.mode = "cached";
    state.failures = e && Array.isArray(e.failures) && e.failures.length ? e.failures : [e];
    setBanner(failureBanner(), "error");
    $("action-note").textContent = "";
  } finally {
    btn.disabled = false;
    renderAll();
    document.body.dataset.mode = state.mode;
  }
}

function tickElapsed() {
  $("elapsed").textContent = formatElapsed(Date.now());
}

/* Auto-refresh: off by default. One timer chain, cleared when switched off. */
const AUTO_SECONDS = 60;
const auto = { on: false, timer: null, nextAt: 0, busy: false };

function stopAutoTimers() {
  if (auto.timer !== null) { clearTimeout(auto.timer); auto.timer = null; }
}

function scheduleAuto() {
  stopAutoTimers();
  if (!auto.on) return;
  auto.nextAt = Date.now() + AUTO_SECONDS * 1000;
  autoTick();
}

function autoTick() {
  if (!auto.on) return;
  const left = (auto.nextAt - Date.now()) / 1000;
  if (left <= 0) {
    $("countdown").textContent = "Scanning…";
    runAutoScan();
    return;
  }
  $("countdown").textContent = countdownLabel(left);
  auto.timer = setTimeout(autoTick, 250);
}

async function runAutoScan() {
  if (!auto.on) return;
  if (auto.busy) { auto.timer = setTimeout(autoTick, 500); return; }
  auto.busy = true;
  try { await rescan(); } finally { auto.busy = false; }
  if (auto.on) scheduleAuto();
}

function setAuto(on) {
  auto.on = on;
  const btn = $("auto");
  btn.setAttribute("aria-pressed", on ? "true" : "false");
  btn.textContent = on ? "Auto-refresh: On (60s)" : "Auto-refresh: Off";
  const cd = $("countdown");
  if (on) {
    cd.hidden = false;
    scheduleAuto();
  } else {
    stopAutoTimers();
    cd.hidden = true;
    cd.textContent = "";
  }
}

/* System map: jump to the matching card or section and highlight it. */
function jumpTo(target) {
  let el = null;
  if (target && target.startsWith("program-")) el = document.querySelector('[data-program="' + target.slice(8) + '"]');
  else if (target) el = document.getElementById(target);
  if (!el) return;
  if (target.startsWith("proved-") && state.filter === "assumed") applyFilter("all");
  if (target.startsWith("assumed-") && state.filter === "proved") applyFilter("all");
  const top = el.getBoundingClientRect().top + window.scrollY - 76;
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: Math.max(0, top), behavior: reduce ? "auto" : "smooth" });
  document.querySelectorAll(".flash").forEach((n) => n.classList.remove("flash"));
  void el.offsetWidth;
  el.classList.add("flash");
  setTimeout(() => el.classList.remove("flash"), 1900);
}

function setupMap() {
  document.querySelectorAll(".map a[data-target]").forEach((a) => {
    a.addEventListener("click", (ev) => {
      ev.preventDefault();
      jumpTo(a.dataset.target);
    });
  });
}


// Puts a solid dark plate behind every system-map edge label, so connector lines never run through the label text.
const SVG_NS = "http://www.w3.org/2000/svg";
function fitLabelPlates() {
  document.querySelectorAll(".map .edge").forEach((edge) => {
    const text = edge.querySelector("text.lbl");
    if (!text) return;
    let box;
    try { box = text.getBBox(); } catch { return; }
    if (!box || !box.width || !box.height) return;
    let plate = edge.querySelector("rect.lbl-bg");
    if (!plate) {
      plate = document.createElementNS(SVG_NS, "rect");
      plate.setAttribute("class", "lbl-bg");
      plate.setAttribute("rx", "4");
      edge.insertBefore(plate, text);
    }
    const px = 5, py = 3;
    plate.setAttribute("x", (box.x - px).toFixed(1));
    plate.setAttribute("y", (box.y - py).toFixed(1));
    plate.setAttribute("width", (box.width + px * 2).toFixed(1));
    plate.setAttribute("height", (box.height + py * 2).toFixed(1));
  });
}

async function main() {
  const [round, audit, snapshot] = await Promise.all([loadJson("data/round.json"), loadJson("data/audit.json"), loadJson("data/snapshot.json")]);
  state.round = round;
  state.audit = audit;
  if (!validSnapshot(snapshot)) throw new Error("snapshot is not valid");
  state.data = snapshot;
  state.mode = "cached";
  renderAudit();
  renderAll();
  try {
    const saved = localStorage.getItem("percolator-watch-rpc");
    if (saved) { state.customRpc = saved; $("rpc-input").value = saved; }
  } catch { /* storage may be blocked */ }

  $("rescan").addEventListener("click", async () => { if (auto.busy) return; auto.busy = true; try { await rescan(); } finally { auto.busy = false; } if (auto.on) scheduleAuto(); });
  $("auto").addEventListener("click", () => setAuto(!auto.on));
  tickElapsed();
  setInterval(tickElapsed, 1000);
  setupMap();
  $("png").addEventListener("click", downloadPng);
  $("copy-json").addEventListener("click", copyJson);
  $("copy-ca").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("token-ca").textContent.trim());
      $("copy-ca-note").textContent = "Copied";
    } catch {
      const range = document.createRange();
      range.selectNodeContents($("token-ca"));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      $("copy-ca-note").textContent = "Address selected. Copy it with Ctrl+C or Cmd+C.";
    }
  });
  $("rpc-toggle").addEventListener("click", () => {
    const box = $("rpc-box");
    box.hidden = !box.hidden;
    $("rpc-toggle").setAttribute("aria-expanded", box.hidden ? "false" : "true");
  });
  $("rpc-box").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const v = $("rpc-input").value.trim();
    if (!/^https:\/\//.test(v)) { $("action-note").textContent = "RPC URL must start with https://"; return; }
    state.customRpc = v;
    try { localStorage.setItem("percolator-watch-rpc", v); } catch { /* ignore */ }
    rescan();
  });
  $("rpc-clear").addEventListener("click", () => {
    state.customRpc = null;
    $("rpc-input").value = "";
    try { localStorage.removeItem("percolator-watch-rpc"); } catch { /* ignore */ }
    rescan();
  });
  document.querySelectorAll(".pill").forEach((b) => b.addEventListener("click", () => applyFilter(b.dataset.filter)));

  fitLabelPlates();
  window.addEventListener("resize", fitLabelPlates);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitLabelPlates);

  await rescan();
}

main().catch(() => {
  setBanner("Could not load the page data. Reload to try again.", "error");
});

window.__percolatorWatch = { state, exportJson, drawCard, auto };
