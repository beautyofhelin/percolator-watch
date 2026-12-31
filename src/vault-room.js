// Real 3D Architectural Vault Room for Percolator Watch (Night Guard).
// Built with locally vendored Three.js + automatic architectural 2D Canvas fallback
// when WebGL is disabled or context is lost.
// Features: render-on-demand, auto quality scaling for phones/software WebGL,
// animated vault door, size-scaled rolling cash trays, close-up camera inspection,
// physical glass reserve & balance scale, badge scanner laser, chain log monitor,
// rotating alarm beacon, and direct 3D raycast picking + bounded drag look.

import * as THREE from "../vendor/three.module.min.js";
import { STATIONS } from "./guard.js";
import { createRoomSkyWindow, drawSkyBackdrop } from "./room-sky.js";
import { createRoomProps } from "./room-props.js";
import { createRoomEvents } from "./room-events.js";
import { createDeliveryRobot } from "./room-robot.js";

function reducedMotionPreferred() {
  return typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function makeCanvas(w, h, drawFn) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (ctx) drawFn(ctx, w, h);
  return c;
}

function createProceduralTextures() {
  // Brushed dark steel bump map
  const steelBump = makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y++) {
      const v = 114 + ((y * 19) % 28);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, w, 1);
    }
    for (let i = 0; i < 220; i++) {
      const x = (i * 73) % w;
      const y = (i * 41) % h;
      const len = 30 + (i % 70);
      const v = 96 + (i % 64);
      ctx.fillStyle = `rgba(${v},${v},${v},0.32)`;
      ctx.fillRect(x, y, len, 1);
    }
  });
  const bumpTex = new THREE.CanvasTexture(steelBump);
  bumpTex.wrapS = bumpTex.wrapT = THREE.RepeatWrapping;
  bumpTex.repeat.set(2, 2);

  // Architectural poured concrete floor with tile seams
  const floorCanvas = makeCanvas(512, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, "#24343f");
    g.addColorStop(0.5, "#1d2b35");
    g.addColorStop(1, "#263742");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // Subtle speckle
    for (let i = 0; i < 1400; i++) {
      const x = (i * 197 + 13) % w;
      const y = (i * 313 + 29) % h;
      const v = 22 + (i % 20);
      ctx.fillStyle = `rgba(${v},${v + 8},${v + 12},0.35)`;
      ctx.fillRect(x, y, 2, 2);
    }
    // Expansion joint grid
    ctx.strokeStyle = "rgba(6, 10, 13, 0.75)";
    ctx.lineWidth = 3;
    for (let p = 0; p <= w; p += 128) {
      ctx.beginPath();
      ctx.moveTo(p, 0); ctx.lineTo(p, h); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p); ctx.lineTo(w, p); ctx.stroke();
    }
    ctx.strokeStyle = "rgba(70, 105, 118, 0.12)";
    ctx.lineWidth = 1;
    for (let p = 2; p < w; p += 128) {
      ctx.beginPath();
      ctx.moveTo(p, 0); ctx.lineTo(p, h); ctx.stroke();
    }
  });
  const floorTex = new THREE.CanvasTexture(floorCanvas);
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(4, 4);
  floorTex.colorSpace = THREE.SRGBColorSpace;

  // Fluted dark slate concrete wall
  const wallCanvas = makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#1d2b35";
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) {
      const g = ctx.createLinearGradient(x, 0, x + 16, 0);
      g.addColorStop(0, "#16222b");
      g.addColorStop(0.5, "#283a47");
      g.addColorStop(1, "#16222b");
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 16, h);
    }
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.fillRect(0, 126, w, 4);
  });
  const wallTex = new THREE.CanvasTexture(wallCanvas);
  wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
  wallTex.repeat.set(5, 2);
  wallTex.colorSpace = THREE.SRGBColorSpace;

  return { bumpTex, floorTex, wallTex };
}

function drawReceiptTexture(ctx, w, h, c, inspected, stampLabel = null) {
  const s = w / 768;
  ctx.save();
  ctx.scale(s, s);
  const W = 768, H = Math.round(h / s);

  // Warm matte ledger paper (no blown-out pure white glare)
  ctx.fillStyle = "#ded6c3";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, W - 36, H - 36);

  ctx.fillStyle = "#0b1520";
  ctx.fillRect(36, 36, W - 72, 118);
  ctx.fillStyle = "#f8fafc";
  ctx.font = "900 62px ui-monospace, Menlo, monospace";
  ctx.fillText("RECEIPT", 66, 116);

  if (!c || !inspected) {
    ctx.fillStyle = "#05080f";
    ctx.font = "900 84px system-ui, sans-serif";
    ctx.fillText("SLIP", 66, 330);
    ctx.fillText("READY", 66, 428);
    ctx.fillStyle = "#b45309";
    ctx.fillRect(66, 476, W - 132, 24);
    ctx.fillStyle = "#0f172a";
    ctx.font = "800 56px system-ui, sans-serif";
    ctx.fillText("Tap to read", 66, 588);
    ctx.restore();
    return;
  }

  ctx.fillStyle = "#05080f";
  ctx.font = "900 46px system-ui, sans-serif";
  ctx.fillText((c.movementRole || c.headline || "").slice(0, 26), 54, 224);

  const rows = [
    ["BEFORE", c.beforeText, "#000000"],
    ["CHANGE", c.deltaText, c.direction === "in" ? "#023828" : "#7f1d1d"],
    ["AFTER", c.afterText, "#000000"],
  ];
  let y = 286;
  for (const [label, val, col] of rows) {
    ctx.fillStyle = "#090d14";
    ctx.font = "900 40px ui-monospace, Menlo, monospace";
    ctx.fillText(label, 54, y);
    ctx.fillStyle = col;
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.6;
    ctx.font = "900 74px ui-monospace, Menlo, monospace";
    ctx.strokeText(val || "", 54, y + 72);
    ctx.fillText(val || "", 54, y + 72);
    y += 156;
  }

  // Dedicated bottom stamp box (high contrast border, never overlaps numbers)
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 5;
  ctx.strokeRect(48, 762, W - 96, 150);
  if (stampLabel) {
    ctx.save();
    ctx.translate(W * 0.5, 838);
    ctx.rotate(-0.04);
    const col = stampLabel === "CLEARED" ? "#044e37" : stampLabel === "BLOCKED" ? "#991b1b" : "#92400e";
    ctx.strokeStyle = col;
    ctx.lineWidth = 14;
    ctx.strokeRect(-234, -52, 468, 104);
    ctx.fillStyle = col;
    ctx.font = "900 74px ui-monospace, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(stampLabel, 0, 4);
    ctx.restore();
  } else {
    ctx.fillStyle = "#334155";
    ctx.font = "800 32px ui-monospace, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.fillText("GUARD STAMP AREA", W * 0.5, 846);
    ctx.textAlign = "left";
  }
  ctx.restore();
}


function drawPortraitReceipt(ctx, w, h, c, inspected, stampLabel, ratio, detail = false) {
  // Draw in the wide clipboard's physical proportions, then map onto the existing texture.
  const W = 1536, H = Math.round(W / ratio);
  ctx.save();
  ctx.scale(w / W, h / H);
  ctx.fillStyle = "#f4ecd9";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, W - 20, H - 20);

  const headerH = detail ? 150 : Math.round(H * 0.23);
  ctx.fillStyle = "#0b1520";
  ctx.fillRect(20, 20, W - 40, headerH - 12);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  const titleSize = Math.min(82, Math.floor((headerH - 12) * 0.82));
  ctx.font = "900 " + titleSize + "px system-ui, sans-serif";
  ctx.fillText("RECEIPT", 48, 20 + (headerH - 12) / 2);

  const fit = (text, maxSize, maxWidth, weight = 900) => {
    let size = maxSize;
    do {
      ctx.font = weight + " " + size + "px system-ui, sans-serif";
      if (ctx.measureText(text).width <= maxWidth) break;
      size -= 2;
    } while (size > 20);
  };

  if (!c || !inspected) {
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "right";
    ctx.font = "800 70px system-ui, sans-serif";
    ctx.fillText(c?.movementRole || "Vault slip", W - 48, 20 + (headerH - 12) / 2);
    ctx.textAlign = "center";
    ctx.fillStyle = "#05080f";
    fit("Tap to read", 170, W - 120);
    ctx.fillText("Tap to read", W / 2, headerH + (H - headerH) * 0.48);
    ctx.fillStyle = "#b45309";
    ctx.fillRect(48, H - 65, W - 96, 12);
    ctx.restore();
    return;
  }

  if (stampLabel) {
    const col = stampLabel === "CLEARED" ? "#003d2c" : stampLabel === "BLOCKED" ? "#5c080d" : "#502b00";
    ctx.fillStyle = col;
    ctx.fillRect(W - 450, 27, 420, headerH - 26);
    ctx.strokeStyle = "#fff8e7";
    ctx.lineWidth = 3;
    ctx.strokeRect(W - 445, 32, 410, headerH - 36);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    fit(stampLabel, Math.min(80, Math.floor((headerH - 26) * 0.94)), 380);
    ctx.fillText(stampLabel, W - 240, 20 + (headerH - 12) / 2);
    ctx.fillStyle = "#e2e8f0";
    ctx.textAlign = "left";
    const role = c.movementRole || "";
    fit(role, 60, W - 450 - 470, 700);
    ctx.fillText(role, 450, 20 + (headerH - 12) / 2);
  } else {
    ctx.fillStyle = "#e2e8f0";
    ctx.textAlign = "right";
    const role = c.movementRole || "";
    fit(role, 68, W - 540, 700);
    ctx.fillText(role, W - 48, 20 + (headerH - 12) / 2);
  }

  if (detail) {
    const detailRows = [
      ["BEFORE", c.beforeText || "", "#05080f"],
      ["CHANGE", c.deltaText || "", c.direction === "in" ? "#025c3c" : "#9f1720"],
      ["AFTER", c.afterText || "", "#05080f"],
    ];
    const top = 20 + headerH;
    const sectionH = (H - top - 24) / 3;
    detailRows.forEach(([label, value, color], i) => {
      const y = top + sectionH * i;
      if (i > 0) {
        ctx.fillStyle = "#b8ae98";
        ctx.fillRect(48, y - 2, W - 96, 4);
      }
      ctx.textAlign = "left";
      ctx.fillStyle = "#0f172a";
      ctx.font = "900 84px system-ui, sans-serif";
      ctx.fillText(label, 64, y + sectionH * 0.20);
      ctx.textAlign = "center";
      ctx.fillStyle = color;
      fit(value, Math.min(290, Math.floor(sectionH * 0.60)), W - 140);
      ctx.fillText(value, W / 2, y + sectionH * 0.61);
    });
    ctx.restore();
    return;
  }

  const rows = [
    ["BEFORE", c.beforeText || "", "#05080f"],
    ["CHANGE", c.deltaText || "", c.direction === "in" ? "#025c3c" : "#9f1720"],
    ["AFTER", c.afterText || "", "#05080f"],
  ];
  const start = 20 + headerH;
  const rowH = (H - start - 25) / 3;
  rows.forEach(([label, value, color], i) => {
    const cy = start + rowH * (i + 0.5);
    if (i > 0) {
      ctx.fillStyle = "#b8ae98";
      ctx.fillRect(48, start + rowH * i - 2, W - 96, 4);
    }
    ctx.textAlign = "left";
    ctx.fillStyle = "#1e293b";
    ctx.font = "800 76px system-ui, sans-serif";
    ctx.fillText(label, 48, cy);
    ctx.textAlign = "right";
    ctx.fillStyle = color;
    fit(value, Math.min(132, Math.floor(rowH * 0.94)), W - 48 - 395);
    ctx.fillText(value, W - 48, cy);
  });
  ctx.restore();
}

function drawBadgeTexture(ctx, w, h, c, inspected) {
  const s = w / 768;
  ctx.save();
  ctx.scale(s, s);
  const W = 768, H = Math.round(h / s);

  ctx.fillStyle = "#0b161e";
  ctx.fillRect(0, 0, W, H);

  const accent = !inspected ? "#38bdf8" : (!c?.badgeReadable ? "#f59e0b" : c?.badgeApproved ? "#2dd4bf" : "#f87171");
  ctx.fillStyle = "#162632";
  ctx.fillRect(20, 20, W - 40, H - 40);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 12;
  ctx.strokeRect(20, 20, W - 40, H - 40);

  ctx.fillStyle = !inspected ? "#1a364c" : (!c?.badgeReadable ? "#78350f" : c?.badgeApproved ? "#065f46" : "#7f1d1d");
  ctx.fillRect(28, 28, W - 56, 108);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "900 52px ui-monospace, Menlo, monospace";
  ctx.fillText("BADGE SCAN", 58, 102);

  if (!c || !inspected) {
    ctx.fillStyle = "#f1f5f9";
    ctx.font = "900 86px system-ui, sans-serif";
    ctx.fillText("BADGE", 58, 288);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "800 50px system-ui, sans-serif";
    ctx.fillText("Tap to scan", 58, 390);
    ctx.restore();
    return;
  }

  ctx.fillStyle = "#ffffff";
  ctx.font = "900 66px system-ui, sans-serif";
  ctx.fillText((c.badgeName || "Unreadable").slice(0, 18), 58, 266);

  const statusText = !c.badgeReadable
    ? "CANNOT READ"
    : c.badgeApproved ? "VERIFIED PROGRAM" : "UNVERIFIED PROGRAM";
  ctx.fillStyle = !c.badgeReadable ? "#fde68a" : c.badgeApproved ? "#6ee7b7" : "#fecaca";
  ctx.font = "900 48px ui-monospace, Menlo, monospace";
  ctx.fillText(statusText, 58, 384);
  ctx.restore();
}

function drawPortraitBadge(ctx, w, h, c) {
  // Tall identification card used only while a portrait player inspects the badge.
  const W = 768, H = 1100;
  ctx.save();
  ctx.scale(w / W, h / H);
  const accent = !c.badgeReadable ? "#f59e0b" : c.badgeApproved ? "#2dd4bf" : "#f87171";
  ctx.fillStyle = "#0b161e";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#142630";
  ctx.fillRect(16, 16, W - 32, H - 32);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 12;
  ctx.strokeRect(16, 16, W - 32, H - 32);
  ctx.fillStyle = !c.badgeReadable ? "#78350f" : c.badgeApproved ? "#065f46" : "#7f1d1d";
  ctx.fillRect(24, 24, W - 48, 130);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const line = (text, y, size, color, weight = 800, maxWidth = 650) => {
    text = String(text || "");
    do {
      ctx.font = weight + " " + size + "px system-ui, sans-serif";
      if (ctx.measureText(text).width <= maxWidth) break;
      size -= 2;
    } while (size > 24);
    ctx.fillStyle = color;
    ctx.fillText(text, W / 2, y);
  };
  const wrapped = (text, y, size, color, maxLines = 2) => {
    const words = String(text || "").split(/\s+/);
    ctx.font = "800 " + size + "px system-ui, sans-serif";
    const lines = [];
    let current = "";
    for (const word of words) {
      const next = current ? current + " " + word : word;
      if (current && ctx.measureText(next).width > 640) {
        lines.push(current);
        current = word;
      } else current = next;
    }
    if (current) lines.push(current);
    if (lines.length > maxLines) {
      const merged = lines.slice(0, maxLines - 1);
      merged.push(lines.slice(maxLines - 1).join(" "));
      lines.splice(0, lines.length, ...merged);
    }
    lines.forEach((l, i) => line(l, y + (i - (lines.length - 1) / 2) * (size * 1.15), size, color));
  };

  line("BADGE SCAN", 91, 58, "#f8fafc", 900);

  // Dedicated identification portrait panel
  ctx.fillStyle = "#0c1b24";
  ctx.beginPath();
  ctx.arc(W / 2, 275, 78, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(W / 2, 254, 25, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(W / 2, 313, 43, 25, 0, Math.PI, 0);
  ctx.fill();

  line(c.badgeName || "Unreadable", 420, 76, "#ffffff", 900);
  const status = !c.badgeReadable ? "CANNOT READ" : c.badgeApproved ? "VERIFIED PROGRAM" : "UNVERIFIED PROGRAM";
  ctx.fillStyle = "#0b161e";
  ctx.fillRect(56, 480, W - 112, 112);
  line(status, 537, 60, !c.badgeReadable ? "#fde68a" : c.badgeApproved ? "#6ee7b7" : "#fecaca", 900);

  ctx.fillStyle = "#3c5360";
  ctx.fillRect(64, 630, W - 128, 3);
  line("BADGE JOB", 678, 34, "#b6c8d1", 700);
  wrapped(c.badgeRole || "Unknown", 770, 47, "#f8fafc", 2);
  ctx.fillStyle = "#3c5360";
  ctx.fillRect(64, 860, W - 128, 3);
  line("THIS DELIVERY", 908, 34, "#b6c8d1", 700);
  wrapped(c.movementRole || "", 992, 54, "#ffffff", 2);
  ctx.restore();
}

function drawScaleTexture(ctx, w, h, c, inspected) {
  const s = w / 768;
  ctx.save();
  ctx.scale(s, s);
  const W = 768, H = Math.round(h / s);

  ctx.fillStyle = "#0a151d";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 12;
  ctx.strokeRect(16, 16, W - 32, H - 32);

  ctx.fillStyle = "#7dd3fc";
  ctx.font = "900 46px ui-monospace, Menlo, monospace";
  ctx.fillText("TANK SCALE", 46, 86);

  if (!c || !inspected) {
    ctx.fillStyle = "#f1f5f9";
    ctx.font = "900 88px system-ui, sans-serif";
    ctx.fillText("SCALE", 46, 268);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "800 50px system-ui, sans-serif";
    ctx.fillText("Tap to weigh", 46, 376);
    ctx.restore();
    return;
  }

  ctx.fillStyle = "#ecfdf5";
  ctx.font = "900 80px ui-monospace, Menlo, monospace";
  ctx.fillText(c.scaleText || "", 46, 210);

  const lockBad = c.vaultFrozen;
  const sealBad = !c.sealIntact;

  ctx.fillStyle = lockBad ? "#7f1d1d" : "#064e3b";
  ctx.fillRect(42, 250, W - 84, 96);
  ctx.fillStyle = lockBad ? "#fecaca" : "#6ee7b7";
  ctx.font = "900 44px ui-monospace, Menlo, monospace";
  ctx.fillText(lockBad ? "DOOR: FROZEN" : "DOOR: OPEN", 64, 314);

  ctx.fillStyle = sealBad ? "#7f1d1d" : "#064e3b";
  ctx.fillRect(42, 368, W - 84, 96);
  ctx.fillStyle = sealBad ? "#fecaca" : "#6ee7b7";
  ctx.font = "900 44px ui-monospace, Menlo, monospace";
  ctx.fillText(sealBad ? "CODE: UNLOCKED" : "CODE: SEALED", 64, 432);
  ctx.restore();
}

function drawMonitorTexture(ctx, w, h, c, inspected) {
  const s = w / 768;
  ctx.save();
  ctx.scale(s, s);
  const W = 768, H = Math.round(h / s);

  ctx.fillStyle = "#08141c";
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = inspected && c && !c.monitorAvailable ? "#f59e0b" : "#2dd4bf";
  ctx.lineWidth = 12;
  ctx.strokeRect(16, 16, W - 32, H - 32);

  ctx.fillStyle = "#5eead4";
  ctx.font = "900 48px ui-monospace, Menlo, monospace";
  ctx.fillText("CHAIN LOG", 46, 88);

  if (!c || !inspected) {
    ctx.fillStyle = "#f1f5f9";
    ctx.font = "900 84px system-ui, sans-serif";
    ctx.fillText("CHAIN LOG", 46, 268);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "800 50px system-ui, sans-serif";
    ctx.fillText("Tap to check", 46, 376);
    ctx.restore();
    return;
  }

  if (!c.monitorAvailable) {
    ctx.fillStyle = "#fbbf24";
    ctx.font = "900 76px ui-monospace, Menlo, monospace";
    ctx.fillText("OFFLINE", 46, 268);
    ctx.fillStyle = "#fde68a";
    ctx.font = "800 46px system-ui, sans-serif";
    ctx.fillText("Log missing", 46, 376);
    ctx.restore();
    return;
  }

  const drawFit = (text, x, y, maxW, basePx, color, weight = 800) => {
    let px = basePx;
    ctx.fillStyle = color;
    while (px > 24) {
      ctx.font = `${weight} ${px}px ui-monospace, Menlo, monospace`;
      if (ctx.measureText(text).width <= maxW) break;
      px -= 2;
    }
    ctx.fillText(text, x, y);
  };
  const maxW = W - 92;
  drawFit(c.monitorTimeLabel || "", 46, 178, maxW, 40, "#f8fafc", 800);

  // Split "Prev #76 ended at $6,968.25" onto a crisp label + full unclipped dollar line
  const prevRaw = String(c.monitorPrevLabel || "");
  const splitM = prevRaw.match(/^(.*?ended at)\s+(\$.+)$/i);
  if (splitM) {
    drawFit(splitM[1], 46, 250, maxW, 34, "#94a3b8", 700);
    drawFit(splitM[2], 46, 326, maxW, 62, "#fcd34d", 900);
  } else {
    drawFit(prevRaw, 46, 296, maxW, 44, "#fcd34d", 900);
  }
  drawFit(c.monitorGapLabel || "", 46, 418, maxW, 38, "#cbd5e1", 800);
  ctx.restore();
}

export class VaultRoomStage {
  constructor(canvas, onSelectStation) {
    this.canvas = canvas;
    if (canvas) canvas.__vaultRoom = this;
    this.onSelectStation = onSelectStation;

    this.caseObj = null;
    this.inspected = new Set();
    this.selectedStation = null;
    this.hoverStation = null;
    this.paused = false;
    this.alarmMode = "clear"; // "clear" | "warn" | "alarm"
    this.lightingMode = "normal"; // "normal" | "blackout" | "sunrise"
    this.blackoutMix = 0;
    this.sunriseMix = 0;
    this.flashTarget = new THREE.Vector3(0, 1.35, 0.2);
    this.flashCurrent = new THREE.Vector3(0, 1.35, 0.2);
    this.pointer2dX = 0.5;
    this.pointer2dY = 0.5;
    this.feedbackPulse = 0;   // >0 emerald right, <0 crimson wrong
    this.shakeTime = 0;

    // Door & tray animation state
    this.doorAngle = 0;
    this.doorTargetAngle = 0;
    this.wheelAngle = 0;
    this.trayX = -0.54;
    this.trayTargetX = -0.54;
    this.trayZ = 1.48;
    this.trayTargetZ = 1.48;
    this.traySizeTier = 1;
    this.receiptLift = 0;
    this.scanSweep = 0;

    // Camera state
    this.camPos = new THREE.Vector3(0, 2.55, 6.2);
    this.camLook = new THREE.Vector3(0, 1.35, -0.5);
    this.camTargetPos = new THREE.Vector3(0, 2.55, 6.2);
    this.camTargetLook = new THREE.Vector3(0, 1.35, -0.5);
    this.dragYaw = 0;
    this.dragPitch = 0;
    this.pointerDown = false;
    this.pointerMoved = false;
    this.downX = 0;
    this.downY = 0;

    // Render-on-demand & performance state
    this.running = false;
    this.visible = true;
    this.rafId = null;
    this.lastFrameMs = 0;
    this.idleSeconds = 0;
    this.needsRender = true;
    this.slowFrames = 0;
    this.qualityTier = "high"; // "high" | "medium" | "low"
    this.rendererMode = "webgl"; // "webgl" | "2d"
    this.rendererInfo = "uninitialized";
    this.width = 900;
    this.height = 460;

    // 2D fallback state
    this.ctx2d = null;
    this.hitBoxes2d = {};

    // Bind handlers
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onPointerLeave = this._onPointerLeave.bind(this);
    this._onResize = this._onResize.bind(this);
    this._onVisibility = this._onVisibility.bind(this);
    this._onContextLost = this._onContextLost.bind(this);
    this._onContextRestored = this._onContextRestored.bind(this);
    this._frame = this._frame.bind(this);

    this._initRenderer();
    this._bindEvents();
  }

  _initRenderer() {
    const force2d = typeof window !== "undefined" && Boolean(window.__FORCE_2D_FALLBACK__);
    if (!force2d) {
      try {
        const renderer = new THREE.WebGLRenderer({
          canvas: this.canvas,
          antialias: true,
          alpha: false,
          preserveDrawingBuffer: true,
          powerPreference: "high-performance",
        });
        const gl = renderer.getContext();
        if (gl && !gl.isContextLost()) {
          this.renderer = renderer;
          this.renderer.outputColorSpace = THREE.SRGBColorSpace;
          this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
          this.renderer.toneMappingExposure = 1.48;
          this.renderer.shadowMap.enabled = true;
          this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.qualityTier = "high";
      this.frameTimes = [];
      this.slowFrames = 0;
      this.isOffscreen = false;
      try {
        const gl = this.renderer.getContext();
        const dbg = gl.getExtension("WEBGL_debug_renderer_info");
        this.rendererName = dbg
          ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "")
          : String(gl.getParameter(gl.RENDERER) || "WebGL");
        this.isSoftwareRenderer = /swiftshader|llvmpipe|software|mesa|microsoft basic/i.test(this.rendererName);
      } catch {
        this.rendererName = "WebGL";
        this.isSoftwareRenderer = false;
      }
          this.rendererMode = "webgl";

          const dbg = gl.getExtension("WEBGL_debug_renderer_info");
          this.rendererInfo = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "WebGL";

          this._buildScene();
          this._resize();
          return;
        }
      } catch (_err) {
        // Fall through to 2D architectural fallback
      }
    }
    this._activate2DFallback();
  }

  _activate2DFallback() {
    if (this.renderer) {
      try { this.renderer.dispose(); } catch (_e) {}
      this.renderer = null;
    }
    this.rendererMode = "2d";
    this.rendererInfo = "Canvas 2D fallback";
    this.ctx2d = this.canvas.getContext("2d");
    this._resize();
    this.wake();
  }

  _buildScene() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f1c24);
    scene.fog = new THREE.FogExp2(0x0f1c24, 0.03);
    this.scene = scene;

    this.camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.1, 40);
    this.raycaster = new THREE.Raycaster();
    this.pointerNdc = new THREE.Vector2();

    const { bumpTex, floorTex, wallTex } = createProceduralTextures();

    // Lighting — architectural vault ambiance
    const hemi = new THREE.HemisphereLight(0x8bb6d8, 0x1d2b38, 1.15);
    scene.add(hemi);
    this.hemiLight = hemi;

    const frontFill = new THREE.DirectionalLight(0xa3c8e4, 0.78);
    frontFill.position.set(-3.2, 4.2, 5.8);
    scene.add(frontFill);
    this.frontFillLight = frontFill;

    const sunriseLight = new THREE.DirectionalLight(0xffcf77, 0);
    sunriseLight.position.set(4.5, 5.2, 3.8);
    scene.add(sunriseLight);
    this.sunriseLight = sunriseLight;

    // Hour 3 Blackout: real soft-edged SpotLight + soft bounced fill light (zero hard polygon edges)
    const flashlight = new THREE.SpotLight(0xfff3d8, 0, 26, 0.56, 0.94, 1.45);
    flashlight.position.set(0, 2.3, 5.8);
    flashlight.target.position.set(0, 1.35, 0);
    scene.add(flashlight, flashlight.target);
    this.flashlight = flashlight;

    const flashBounce = new THREE.PointLight(0xffe9c7, 0, 6.5, 2.0);
    flashBounce.position.set(0, 1.5, 0.5);
    scene.add(flashBounce);
    this.flashBounce = flashBounce;

    const overhead = new THREE.SpotLight(0xe6faf5, 44, 24, Math.PI * 0.4, 0.45, 1.25);
    overhead.position.set(0, 6.2, 1.5);
    overhead.target.position.set(0, 1.0, -1.6);
    overhead.castShadow = true;
    overhead.shadow.mapSize.set(1024, 1024);
    overhead.shadow.bias = -0.0005;
    scene.add(overhead, overhead.target);
    this.overheadLight = overhead;

    // Warm desk lamp light
    const deskLamp = new THREE.PointLight(0xffb454, 19.5, 7.2, 1.65);
    deskLamp.position.set(-1.35, 1.78, 2.45);
    scene.add(deskLamp);
    this.deskLampLight = deskLamp;

    // Subtle emerald vault rim light
    const vaultRim = new THREE.PointLight(0x34d399, 10.0, 11, 1.4);
    vaultRim.position.set(0, 2.3, -2.5);
    scene.add(vaultRim);
    this.vaultRimLight = vaultRim;

    // Shared materials
    const steelDark = new THREE.MeshStandardMaterial({
      color: 0x354b59, metalness: 0.74, roughness: 0.34, bumpMap: bumpTex, bumpScale: 0.015,
    });
    const steelBright = new THREE.MeshStandardMaterial({
      color: 0x89a4b5, metalness: 0.82, roughness: 0.24, bumpMap: bumpTex, bumpScale: 0.01,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xc59746, metalness: 0.85, roughness: 0.28,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex, roughness: 0.72, metalness: 0.14,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex, roughness: 0.78, metalness: 0.18,
    });
    const deskMat = new THREE.MeshStandardMaterial({
      color: 0x263642, roughness: 0.52, metalness: 0.22,
    });

    // === 1. ROOM SHELL ===
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(14, 7), wallMat);
    backWall.position.set(0, 3.5, -3.4);
    backWall.receiveShadow = true;
    scene.add(backWall);

    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(12, 7), wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-5.2, 3.5, 1.5);
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(12, 7), wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(5.2, 3.5, 1.5);
    scene.add(rightWall);

    // Floor rails leading from vault door to desk
    for (const rx of [-0.55, 0.55]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 6.2), steelBright);
      rail.position.set(rx, 0.02, -0.4);
      rail.receiveShadow = true;
      scene.add(rail);
    }

    // === 2. HEAVY VAULT DOOR & ARCHWAY (Center Back) ===
    const archGroup = new THREE.Group();
    archGroup.position.set(0, 1.85, -3.15);
    scene.add(archGroup);
    this.archGroup = archGroup;

    const frameOuter = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.22, 16, 48), steelDark);
    frameOuter.castShadow = true;
    frameOuter.receiveShadow = true;
    archGroup.add(frameOuter);

    // Luminous interior vault chamber recess with inner safe racks
    const recess = new THREE.Mesh(
      new THREE.CylinderGeometry(1.48, 1.48, 1.1, 36),
      new THREE.MeshStandardMaterial({ color: 0x0a1c22, emissive: 0x062925, emissiveIntensity: 0.65, roughness: 0.7, metalness: 0.25 })
    );
    recess.rotation.x = Math.PI / 2;
    recess.position.z = -0.45;
    archGroup.add(recess);

    // Inner vault steel shelving bars visible when heavy door swings open
    for (let sy = -0.65; sy <= 0.65; sy += 0.42) {
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.05, 0.18), steelBright);
      shelf.position.set(0, sy, -0.58);
      archGroup.add(shelf);
    }

    // Architectural vertical wall light strips flanking the vault arch
    const sconceMat = new THREE.MeshBasicMaterial({ color: 0x5eead4, transparent: true, opacity: 0.55 });
    for (const sx of [-2.18, 2.18]) {
      const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.24, 4.8, 0.22), steelDark);
      pilaster.position.set(sx, 0.55, -0.1);
      archGroup.add(pilaster);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 3.6, 0.04), sconceMat);
      strip.position.set(sx, 0.55, 0.03);
      archGroup.add(strip);
    }

    // Warm interior vault lamp
    const innerVaultLight = new THREE.PointLight(0x34d399, 7.5, 6, 1.5);
    innerVaultLight.position.set(0.25, 0.35, -0.15);
    archGroup.add(innerVaultLight);

    // Glowing ring around archway
    this.archGlowMat = new THREE.MeshStandardMaterial({
      color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 1.4, roughness: 0.2,
    });
    const archRing = new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.035, 12, 48), this.archGlowMat);
    archRing.position.z = 0.15;
    archGroup.add(archRing);

    // Hinged heavy vault door pivot on left side
    this.doorPivot = new THREE.Group();
    this.doorPivot.position.set(-1.45, 0, 0.12);
    archGroup.add(this.doorPivot);

    const doorDisk = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.45, 0.26, 36), steelDark);
    doorDisk.rotation.x = Math.PI / 2;
    doorDisk.position.set(1.45, 0, 0);
    doorDisk.castShadow = true;
    this.doorPivot.add(doorDisk);

    const doorRim = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.06, 12, 36), steelBright);
    doorRim.position.set(1.45, 0, 0.13);
    this.doorPivot.add(doorRim);

    // Locking bolts around door perimeter
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.22, 10), steelBright);
      bolt.rotation.z = ang - Math.PI / 2;
      bolt.position.set(1.45 + Math.cos(ang) * 1.32, Math.sin(ang) * 1.32, 0.05);
      this.doorPivot.add(bolt);
    }

    // Rotating handwheel
    this.doorWheel = new THREE.Group();
    this.doorWheel.position.set(1.45, 0, 0.22);
    this.doorPivot.add(this.doorWheel);

    const wheelRing = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.055, 12, 32), steelBright);
    this.doorWheel.add(wheelRing);
    for (let i = 0; i < 4; i++) {
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.12, 10), steelBright);
      spoke.rotation.z = (i * Math.PI) / 4;
      this.doorWheel.add(spoke);
    }
    const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.14, 18), brassMat);
    wheelHub.rotation.x = Math.PI / 2;
    this.doorWheel.add(wheelHub);

    // === 3. ALARM LAMP (Above vault arch) ===
    // === 2B. HIGH CLERESTORY WINDOW (Night sky, skyline & real sunrise) ===
    this.roomSky = createRoomSkyWindow(scene, steelDark, steelBright);

    const alarmGroup = new THREE.Group();
    alarmGroup.position.set(0, 3.36, -2.86);
    scene.add(alarmGroup);
    this.alarmGroup = alarmGroup;

    const alarmBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.16, 18), steelDark);
    alarmGroup.add(alarmBase);
    this.alarmDomeMat = new THREE.MeshStandardMaterial({
      color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 1.2, transparent: true, opacity: 0.88, roughness: 0.15,
    });
    const alarmDome = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 14), this.alarmDomeMat);
    alarmDome.position.y = 0.12;
    alarmGroup.add(alarmDome);

    this.alarmLight = new THREE.PointLight(0x10b981, 3.5, 10, 1.8);
    this.alarmLight.position.set(0, 0.18, 0.35);
    alarmGroup.add(this.alarmLight);

    // === 4. ELEVATED ARMORED CASH TRANSFER TRAY (Glides visibly across desk chute into vault) ===
    this.trayGroup = new THREE.Group();
    this.trayGroup.position.set(-0.54, 1.065, 1.48);
    scene.add(this.trayGroup);

    const cartDeck = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.042, 0.56), steelDark);
    cartDeck.position.y = 0.032;
    cartDeck.castShadow = true;
    cartDeck.receiveShadow = true;
    this.trayGroup.add(cartDeck);

    const cartRim = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.02, 0.58), brassMat);
    cartRim.position.y = 0.054;
    this.trayGroup.add(cartRim);

    // Refined dark-satin delivery robot carrying the cash tray & displaying its chest ID badge
    this.deliveryRobot = createDeliveryRobot(this.trayGroup, { steelDark, steelBright, brassMat });

    // Cash bundle stack container (compact, held neatly between the robot's arms)
    this.cashStacks = new THREE.Group();
    this.cashStacks.position.set(0, 0.095, 0.13);
    this.cashStacks.scale.setScalar(0.90);
    this.trayGroup.add(this.cashStacks);
    this.cashBundleMat = new THREE.MeshStandardMaterial({
      color: 0x16a34a, emissive: 0x064e3b, emissiveIntensity: 0.35, roughness: 0.55,
    });
    this.cashBandMat = new THREE.MeshStandardMaterial({
      color: 0xeab308, roughness: 0.4, metalness: 0.35,
    });
    this._rebuildCashBundles(1);

    // === 5. GUARD DESK (Foreground) ===
    const deskGroup = new THREE.Group();
    deskGroup.position.set(0, 0, 2.55);
    scene.add(deskGroup);
    this.deskGroup = deskGroup;

    const deskTop = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.14, 1.35), deskMat);
    deskTop.position.set(0, 0.96, 0);
    deskTop.receiveShadow = true;
    deskTop.castShadow = true;
    deskGroup.add(deskTop);

    const deskTrim = new THREE.Mesh(new THREE.BoxGeometry(4.44, 0.04, 1.38), steelBright);
    deskTrim.position.set(0, 0.88, 0);
    deskGroup.add(deskTrim);

    const deskBase = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.88, 1.15), steelDark);
    deskBase.position.set(0, 0.44, 0);
    deskGroup.add(deskBase);

    // Portrait phones: continue the desk surface toward the camera instead of showing its dark front.
    this.deskTop = deskTop;
    this.deskTrim = deskTrim;

    const vaultPlinth = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1, 0.22), steelDark);
    vaultPlinth.position.set(0, 0.5, -3.28);
    vaultPlinth.visible = false;
    scene.add(vaultPlinth);
    this.vaultPlinth = vaultPlinth;

    // Interactive pick targets & halo rings
    this.pickables = [];
    this.stationHalos = {};

    const addHalo = (station, parent, radius, x, y, z, rotX = -Math.PI / 2) => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8, transparent: true, opacity: 0.42, side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.82, radius, 32), mat);
      ring.rotation.x = rotX;
      ring.position.set(x, y, z);
      parent.add(ring);
      this.stationHalos[station] = { mesh: ring, mat };
    };

    const registerPick = (station, mesh) => {
      mesh.userData.station = station;
      this.pickables.push(mesh);
    };

    // === STATION A: RECEIPT CLIPBOARD (Right-center of desk) ===
    this.receiptGroup = new THREE.Group();
    this.receiptGroup.position.set(0.96, 1.18, 0.04);
    this.receiptGroup.rotation.x = 0.56;
    this.receiptGroup.rotation.y = -0.14;
    deskGroup.add(this.receiptGroup);

    const boardMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 0.03, 0.94),
      new THREE.MeshStandardMaterial({ color: 0x2c363f, roughness: 0.65 })
    );
    this.receiptGroup.add(boardMesh);
    const clipMesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.09), brassMat);
    clipMesh.position.set(0, 0.03, -0.4);
    this.receiptGroup.add(clipMesh);

    this.receiptCanvas = document.createElement("canvas");
    this.receiptCanvas.width = 768;
    this.receiptCanvas.height = 960;
    this.receiptTex = new THREE.CanvasTexture(this.receiptCanvas);
    this.receiptTex.colorSpace = THREE.SRGBColorSpace;
    const paperMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.68, 0.84),
      new THREE.MeshStandardMaterial({ map: this.receiptTex, roughness: 0.75 })
    );
    paperMesh.rotation.x = -Math.PI / 2;
    paperMesh.position.set(0, 0.022, 0.02);
    this.receiptGroup.add(paperMesh);
    this.receiptPaper = paperMesh;
    paperMesh.material.emissiveMap = this.receiptTex;
    paperMesh.material.emissive.setRGB(0, 0, 0);
    this.receiptClip = clipMesh;

    const receiptHit = new THREE.Mesh(
      new THREE.BoxGeometry(1.05, 0.45, 1.15),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    receiptHit.position.set(0, 0.16, 0);
    this.receiptGroup.add(receiptHit);
    registerPick(STATIONS.RECEIPT, receiptHit);
    addHalo(STATIONS.RECEIPT, deskGroup, 0.54, 0.96, 1.036, 0.05);
    this.receiptHalo = this.stationHalos[STATIONS.RECEIPT].mesh;

    // === STATION B: BADGE SCANNER (Left-center of desk) ===
    this.badgeGroup = new THREE.Group();
    this.badgeGroup.position.set(-1.04, 1.04, 0.04);
    this.badgeGroup.rotation.y = 0.22;
    deskGroup.add(this.badgeGroup);

    const scannerBody = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.16, 0.76), steelDark);
    scannerBody.position.y = 0.08;
    scannerBody.castShadow = true;
    this.badgeGroup.add(scannerBody);

    this.badgeCanvas = document.createElement("canvas");
    this.badgeCanvas.width = 768;
    this.badgeCanvas.height = 512;
    this.badgeTex = new THREE.CanvasTexture(this.badgeCanvas);
    this.badgeTex.colorSpace = THREE.SRGBColorSpace;
    const badgeCard = new THREE.Mesh(
      new THREE.PlaneGeometry(0.76, 0.5),
      new THREE.MeshBasicMaterial({ map: this.badgeTex })
    );
    badgeCard.rotation.x = -Math.PI / 2 + 0.56;
    badgeCard.position.set(0, 0.30, -0.04);
    this.badgeGroup.add(badgeCard);
    this.badgeCard = badgeCard;

    // Sweeping laser bar
    this.laserBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.78, 0.015, 0.025),
      new THREE.MeshBasicMaterial({ color: 0x2dd4bf, transparent: true, opacity: 0.0 })
    );
    this.laserBar.position.set(0, 0.28, 0);
    this.badgeGroup.add(this.laserBar);

    const badgeHit = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.55, 1.0),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    badgeHit.position.set(0, 0.22, 0);
    this.badgeGroup.add(badgeHit);
    registerPick(STATIONS.BADGE, badgeHit);
    addHalo(STATIONS.BADGE, this.badgeGroup, 0.6, 0, 0.015, 0);

    // === STATION C: PHYSICAL GLASS RESERVE & BRASS SCALE (Right side of room) ===
    this.scaleGroup = new THREE.Group();
    this.scaleGroup.position.set(2.55, 0, -1.05);
    this.scaleGroup.rotation.y = -0.35;
    scene.add(this.scaleGroup);

    const scaleBase = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.06, 0.42, 28), steelDark);
    scaleBase.position.y = 0.21;
    scaleBase.castShadow = true;
    scaleBase.receiveShadow = true;
    this.scaleGroup.add(scaleBase);

    const brassCollar = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.06, 12, 32), brassMat);
    brassCollar.rotation.x = Math.PI / 2;
    brassCollar.position.y = 0.44;
    this.scaleGroup.add(brassCollar);

    // Glass cylinder tank
    const tankGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.72, 0.72, 2.35, 28, 1, true),
      new THREE.MeshPhysicalMaterial({
        color: 0xa7f3d0, transparent: true, opacity: 0.24, roughness: 0.1, metalness: 0.1, side: THREE.DoubleSide,
      })
    );
    tankGlass.position.y = 1.62;
    this.scaleGroup.add(tankGlass);

    const tankCap = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.16, 28), steelBright);
    tankCap.position.y = 2.84;
    this.scaleGroup.add(tankCap);

    // Glowing USDC liquid column inside glass tank
    this.liquidMat = new THREE.MeshStandardMaterial({
      color: 0x10b981, emissive: 0x059669, emissiveIntensity: 0.85, roughness: 0.25, transparent: true, opacity: 0.82,
    });
    this.liquidMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 1.0, 24), this.liquidMat);
    this.liquidMesh.position.y = 0.96;
    this.scaleGroup.add(this.liquidMesh);

    // Lower-front console: digital readout on left, brass dial on right -> upper glass liquid level is 100% clear!
    const panelBacking = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.72, 0.12), steelDark);
    panelBacking.position.set(-0.24, 0.52, 0.94);
    panelBacking.rotation.x = -0.14;
    this.scaleGroup.add(panelBacking);

    this.scaleCanvas = document.createElement("canvas");
    this.scaleCanvas.width = 768;
    this.scaleCanvas.height = 512;
    this.scaleTex = new THREE.CanvasTexture(this.scaleCanvas);
    this.scaleTex.colorSpace = THREE.SRGBColorSpace;
    this.scaleScreenMat = new THREE.MeshBasicMaterial({ map: this.scaleTex, color: 0xffffff });
    const scaleScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(1.02, 0.62),
      this.scaleScreenMat
    );
    scaleScreen.position.set(-0.24, 0.53, 1.01);
    scaleScreen.rotation.x = -0.14;
    this.scaleGroup.add(scaleScreen);

    // Mechanical brass balance dial mounted cleanly beside the readout (never blocking the glass liquid!)
    const dialRim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.03, 12, 28), brassMat);
    dialRim.position.set(0.62, 0.58, 0.86);
    this.scaleGroup.add(dialRim);
    const dialFace = new THREE.Mesh(
      new THREE.CircleGeometry(0.18, 24),
      new THREE.MeshBasicMaterial({ color: 0x0b161c })
    );
    dialFace.position.set(0.62, 0.58, 0.855);
    this.scaleGroup.add(dialFace);
    this.scaleNeedle = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.16, 0.02), brassMat);
    this.scaleNeedle.position.set(0.62, 0.58, 0.875);
    this.scaleGroup.add(this.scaleNeedle);

    const scaleHit = new THREE.Mesh(
      new THREE.BoxGeometry(1.85, 3.0, 1.85),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    scaleHit.position.set(0, 1.5, 0.15);
    this.scaleGroup.add(scaleHit);
    registerPick(STATIONS.SCALE, scaleHit);
    addHalo(STATIONS.SCALE, this.scaleGroup, 1.15, 0, 0.03, 0);
    this.scaleConsole = [panelBacking, scaleScreen, dialRim, dialFace, this.scaleNeedle].map(o => ({ o, x: o.position.x, y: o.position.y, z: o.position.z }));

    // === STATION D: WALL CHAIN LOG MONITOR (Left side of room) ===
    this.monitorGroup = new THREE.Group();
    this.monitorGroup.position.set(-2.55, 2.05, -1.15);
    this.monitorGroup.rotation.y = 0.42;
    scene.add(this.monitorGroup);

    const monStand = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 2.05, 12), steelDark);
    monStand.position.set(0, -1.02, -0.18);
    this.monitorGroup.add(monStand);

    const monCase = new THREE.Mesh(new THREE.BoxGeometry(1.72, 1.18, 0.18), steelDark);
    monCase.castShadow = true;
    this.monitorGroup.add(monCase);

    this.monitorCanvas = document.createElement("canvas");
    this.monitorCanvas.width = 768;
    this.monitorCanvas.height = 512;
    this.monitorTex = new THREE.CanvasTexture(this.monitorCanvas);
    this.monitorTex.colorSpace = THREE.SRGBColorSpace;
    this.monScreenMat = new THREE.MeshBasicMaterial({ map: this.monitorTex, color: 0xffffff });
    const monScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(1.56, 1.02),
      this.monScreenMat
    );
    monScreen.position.z = 0.1;
    this.monitorGroup.add(monScreen);

    const monHit = new THREE.Mesh(
      new THREE.BoxGeometry(1.95, 1.45, 0.65),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    this.monitorGroup.add(monHit);
    registerPick(STATIONS.MONITOR, monHit);
    addHalo(STATIONS.MONITOR, this.monitorGroup, 0.92, 0, -2.01, -0.15);

    // === 6. GROUNDED ARCHITECTURAL PROPS & DESK DETAILS ===
    this.roomProps = createRoomProps(scene, deskGroup, { steelDark, steelBright, brassMat });
    this.roomEvents = createRoomEvents(scene, { steelDark, steelBright, brassMat, deskGroup });

    const maxAniso = this.renderer ? Math.min(8, this.renderer.capabilities.getMaxAnisotropy()) : 4;
    for (const tex of [this.receiptTex, this.badgeTex, this.scaleTex, this.monitorTex]) {
      if (tex) {
        tex.anisotropy = maxAniso;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.generateMipmaps = true;
      }
    }

    this._redrawAllTextures();
    this._updateCameraPreset();
  }

  _rebuildCashBundles(tier) {
    if (!this.cashStacks) return;
    while (this.cashStacks.children.length > 0) {
      this.cashStacks.remove(this.cashStacks.children[0]);
    }
    const counts = [1, 4, 9, 16][Math.max(0, Math.min(3, tier))] || 4;
    const geo = new THREE.BoxGeometry(0.20, 0.08, 0.13);
    const bandGeo = new THREE.BoxGeometry(0.052, 0.084, 0.136);

    for (let i = 0; i < counts; i++) {
      const col = counts === 1 ? 0 : (i % 2) - 0.5;
      const row = counts === 1 ? 0 : (Math.floor(i / 2) % 2) - 0.5;
      const layer = Math.floor(i / 4);
      const bundle = new THREE.Mesh(geo, this.cashBundleMat);
      bundle.position.set(col * 0.22, 0.042 + layer * 0.086, row * 0.18);
      bundle.castShadow = true;
      const band = new THREE.Mesh(bandGeo, this.cashBandMat);
      bundle.add(band);
      this.cashStacks.add(bundle);
    }
  }

  _redrawReceiptTexture() {
    const c = this.caseObj;
    const rCtx = this.receiptCanvas.getContext("2d");
    const portrait = this._isPortraitLayout();
    if (rCtx) {
      const stamp = this.roomEvents?.getState().stampLabel || null;
      const inspected = this.inspected.has(STATIONS.RECEIPT);
      if (portrait || this._isLandscapePhone()) {
        const detail = this.selectedStation === STATIONS.RECEIPT;
        // Match the texture to the paper while the receipt unfolds for reading.
        const transform = this._wideReceiptTransform(this.receiptUnfold || 0);
        const depth = transform.depth;
        const paper = this.receiptPaper;
        const paperX = paper ? paper.scale.x : 1;
        const paperY = paper ? paper.scale.y : 1;
        drawPortraitReceipt(rCtx, this.receiptCanvas.width, this.receiptCanvas.height, c, inspected, stamp, (0.68 * transform.width * paperX) / (0.84 * depth * paperY), detail || !portrait);
        this._receiptDrawnDepth = depth;
      } else {
        drawReceiptTexture(rCtx, this.receiptCanvas.width, this.receiptCanvas.height, c, inspected, stamp);
      }
    }
    this.receiptTex.needsUpdate = true;
  }

  _redrawAllTextures() {
    if (this.rendererMode !== "webgl") return;
    const c = this.caseObj;

    this._redrawReceiptTexture();

    const bCtx = this.badgeCanvas.getContext("2d");
    const badgeDetail = Boolean(c && this._isPortraitLayout() && this.selectedStation === STATIONS.BADGE && this.inspected.has(STATIONS.BADGE));
    this._badgeDrawnDetail = badgeDetail;
    if (bCtx) {
      if (badgeDetail) drawPortraitBadge(bCtx, this.badgeCanvas.width, this.badgeCanvas.height, c);
      else drawBadgeTexture(bCtx, this.badgeCanvas.width, this.badgeCanvas.height, c, this.inspected.has(STATIONS.BADGE));
    }
    this.badgeTex.needsUpdate = true;

    const sCtx = this.scaleCanvas.getContext("2d");
    if (sCtx) drawScaleTexture(sCtx, this.scaleCanvas.width, this.scaleCanvas.height, c, this.inspected.has(STATIONS.SCALE));
    this.scaleTex.needsUpdate = true;

    const mCtx = this.monitorCanvas.getContext("2d");
    if (mCtx) drawMonitorTexture(mCtx, this.monitorCanvas.width, this.monitorCanvas.height, c, this.inspected.has(STATIONS.MONITOR));
    this.monitorTex.needsUpdate = true;

    // Update glass reserve liquid level proportional to balance
    if (this.liquidMesh && c) {
      const targetRatio = Math.max(0.18, Math.min(0.95, (c.scaleUsd || 8000) / 11000));
      this.liquidTargetRatio = targetRatio;
      if (typeof this.liquidCurrentRatio !== "number") this.liquidCurrentRatio = targetRatio;
      const h = 2.15 * this.liquidCurrentRatio;
      this.liquidMesh.scale.y = h;
      this.liquidMesh.position.y = 0.45 + h / 2;
      if (c.vaultFrozen && this.inspected.has(STATIONS.SCALE)) {
        this.liquidMat.color.setHex(0xef4444);
        this.liquidMat.emissive.setHex(0x991b1b);
      } else {
        this.liquidMat.color.setHex(0x10b981);
        this.liquidMat.emissive.setHex(0x059669);
      }
    }
  }

  _isPortraitLayout() {
    if ((this.width / Math.max(1, this.height)) < 0.85) return true;
    // Short portrait phones give the room a wide canvas, but still need the phone layout.
    return this.canvas?.id === "room-canvas" && typeof window !== "undefined" &&
      window.innerWidth <= 480 && window.innerHeight > window.innerWidth;
  }

  _isLandscapePhone() {
    return !this._isPortraitLayout() && this.canvas?.id === "room-canvas" && typeof window !== "undefined" &&
      (window.innerHeight <= 440 || (window.innerHeight <= 600 && window.innerWidth <= 1200)) && window.innerWidth >= 560;
  }

  _shortPortraitAmount() {
    if (!this._isPortraitLayout() || this.canvas?.id !== "room-canvas") return 0;
    const aspect = this.width / Math.max(1, this.height);
    return Math.max(0, Math.min(1, (aspect - 0.80) / 0.15));
  }

  _wideReceiptTransform(unfold = 0) {
    const aspect = this.width / Math.max(1, this.height);
    if (this._isLandscapePhone()) {
      return {
        width: 2.10 + (2.85 - 2.10) * unfold,
        depth: 1.20 + (1.85 - 1.20) * unfold,
        tilt: 0.55,
        y: 1.355,
      };
    }
    // Short portrait screens have room on both sides of the receipt.
    const short = this.canvas?.id === "room-canvas" ? Math.max(0, Math.min(1, (aspect - 0.80) / 0.15)) : 0;
    const baseWidth = 3.30 + 1.65 * short;
    const baseDepth = 1 + 0.12 * short;
    return {
      width: baseWidth + (3.30 - baseWidth) * unfold,
      depth: baseDepth + (2.90 - baseDepth) * unfold,
      tilt: 0.55 + 0.22 * short,
      y: 1.31 + 0.15 * short,
    };
  }

  _updateCameraPreset() {
    const aspect = this.width / Math.max(1, this.height);
    const isPortrait = this._isPortraitLayout();
    const isWide = aspect > 1.75;

    if (this.camera) {
      // Keep the portrait room's full width visible as the frame changes between play and verdict.
      const portraitFov = this.selectedStation
        ? 60
        : Math.max(63, 2 * Math.atan(Math.tan(65 * Math.PI / 360) * 0.66 / Math.max(0.3, aspect)) * 180 / Math.PI);
      this.camera.fov = isPortrait ? Math.min(76, portraitFov) : this._isLandscapePhone() && !this.selectedStation ? 48 : isWide ? 41 : 45;
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }

    // Deliberate Portrait Composition (390x844 & 360x640):
    // - Upper band: Clerestory window, skyline, vault door & clock
    // - Mid band: Chain Log (left) & Tank Scale (right) scaled slightly for zero edge clipping
    // - Center focal lane: Delivery Robot holding cash cleanly between upper & lower stations
    // - Lower desk band: Badge (left) & Receipt (right) large, separate, zero overlap
    const isLandscapePhone = !isPortrait && this.canvas?.id === "room-canvas" && typeof window !== "undefined" && (window.innerHeight <= 440 || (window.innerHeight <= 600 && window.innerWidth <= 1200)) && window.innerWidth >= 560;
    const deskZ = isPortrait ? 2.72 : 2.55;
    const evState = this.roomEvents && typeof this.roomEvents.getState === "function" ? this.roomEvents.getState() : null;
    if (!evState || (!evState.active && !evState.verdict)) {
      this.trayTargetX = isPortrait ? -0.22 : isLandscapePhone ? -0.40 : -0.54;
    }
    if (this.deskGroup) this.deskGroup.position.z = deskZ;

    const sideX = isPortrait ? 1.12 : 2.55;
    // Portrait: the vault sits higher on the back wall, with all four stations below it.
    if (this.archGroup) {
      this.archGroup.scale.setScalar(isPortrait ? 0.80 : isLandscapePhone ? 1.00 : 1);
      this.archGroup.position.y = isPortrait ? 2.48 : isLandscapePhone ? 2.39 : 1.85;
      this.archGroup.position.z = isLandscapePhone ? -2.75 : -3.15;
    }
    if (this.alarmGroup) {
      this.alarmGroup.position.set(isPortrait ? -2.72 : isLandscapePhone ? -2.85 : 0, isPortrait ? 3.30 : isLandscapePhone ? 3.55 : 3.36, isPortrait || isLandscapePhone ? -3.30 : -2.86);
      this.alarmGroup.scale.setScalar(isPortrait ? 0.65 : 1);
    }
    if (this.vaultPlinth) {
      this.vaultPlinth.visible = isPortrait || isLandscapePhone;
      this.vaultPlinth.scale.set(isLandscapePhone ? 1.3 : 1, isLandscapePhone ? 1.35 : 1.25, 1);
      this.vaultPlinth.position.y = this.vaultPlinth.scale.y / 2;
      this.vaultPlinth.position.z = isLandscapePhone ? -2.88 : -3.28;
    }
    if (this.roomSky?.group) this.roomSky.group.position.y = isPortrait ? 4.80 : isLandscapePhone ? 4.80 : 3.92;
    if (this.roomSky?.windowFrame) {
      const f = isLandscapePhone ? 0.58 : 1;
      this.roomSky.windowFrame.scale.y = f;
    }
    if (this.roomProps) {
      const props = this.roomProps;
      const place = (o, x, z) => { if (o) { o.position.x = x; o.position.z = z; } };
      place(props.mugGroup, isPortrait ? 0.72 : isLandscapePhone ? 1.72 : 1.78, isPortrait ? -0.4 : isLandscapePhone ? -0.92 : 0.28);
      place(props.mugShadow, isPortrait ? 0.72 : isLandscapePhone ? 1.72 : 1.78, isPortrait ? -0.4 : isLandscapePhone ? -0.92 : 0.28);
      place(props.keysGroup, isPortrait ? 1.48 : isLandscapePhone ? 2.30 : 1.72, isPortrait ? -0.43 : isLandscapePhone ? -0.92 : -0.26);
      place(props.keysShadow, isPortrait ? 1.48 : isLandscapePhone ? 2.30 : 1.72, isPortrait ? -0.43 : isLandscapePhone ? -0.92 : -0.26);
      place(props.badgeShadow, isPortrait ? -0.94 : isLandscapePhone ? -1.20 : -1.04, isPortrait ? -0.36 : 0.02);
      place(props.receiptShadow, isPortrait ? 0 : isLandscapePhone ? 1.10 : 0.96, isPortrait ? 0.72 : isLandscapePhone ? 0.38 : 0.05);
      place(props.inkPad, isPortrait ? 1.1 : isLandscapePhone ? 0.85 : 1.48, isPortrait ? -0.39 : isLandscapePhone ? -0.95 : 0.02);
      place(props.inkFoam, isPortrait ? 1.1 : isLandscapePhone ? 0.85 : 1.48, isPortrait ? -0.39 : isLandscapePhone ? -0.95 : 0.02);
      if (props.stampRestPos) props.stampRestPos.set(isPortrait ? 1.10 : isLandscapePhone ? 0.85 : 1.48, props.stampRestPos.y, isPortrait ? -0.39 : isLandscapePhone ? -0.95 : 0.02);
    }
    if (this.roomProps?.clockGroup) {
      this.roomProps.clockGroup.position.set(isPortrait ? 2.72 : isLandscapePhone ? 3.65 : 1.88, isPortrait ? 3.30 : isLandscapePhone ? 3.48 : 3.04, -3.32);
      this.roomProps.clockGroup.scale.setScalar(isPortrait ? 0.68 : isLandscapePhone ? 0.85 : 1);
    }
    if (this.roomEvents?.securityGateGroup) {
      const gate = this.roomEvents.securityGateGroup;
      // Keep the security barrier on the rear conveyor so it clears every station label.
      gate.scale.set(isPortrait ? 0.52 : isLandscapePhone ? 0.85 : 1, isPortrait ? 0.40 : isLandscapePhone ? 0.62 : 1, 1);
      gate.position.z = isPortrait ? -0.85 : isLandscapePhone ? 1.45 : 0.45;
    }
    if (this.roomEvents?.spurParts) {
      const [deck, rim, leg] = this.roomEvents.spurParts;
      const dx = isPortrait ? 0.34 : isLandscapePhone ? 0.16 : 0;
      const dz = isLandscapePhone ? 0.77 : 0;
      deck.position.set(-0.56 + dx, deck.position.y, 1.48 + dz);
      rim.position.set(-0.83 + dx, rim.position.y, 1.48 + dz);
      leg.position.set(-0.74 + dx, leg.position.y, 1.48 + dz);
    }
    const deepDesk = isPortrait || isLandscapePhone;
    if (this.deskTop && this.deskTrim) {
      this.deskTop.scale.set(isPortrait ? 1.45 : 1, 1, deepDesk ? 3.37 : 1);
      this.deskTop.position.z = deepDesk ? 1.60 : 0;
      this.deskTrim.scale.x = isPortrait ? 1.45 : 1;
      this.deskTrim.position.z = deepDesk ? 3.2 : 0;
    }
    if (this.receiptHalo) {
      const wide = isPortrait || isLandscapePhone;
      const base = wide ? this._wideReceiptTransform(0) : null;
      this.receiptHalo.position.x = isPortrait ? 0 : isLandscapePhone ? 1.10 : 0.96;
      this.receiptHalo.position.z = isPortrait ? 0.70 : isLandscapePhone ? 0.38 : 0.05;
      this.receiptHalo.scale.set(wide ? 2.65 * base.width / 3.30 : 1, wide ? 1.05 * base.depth : 1, 1);
    }

    if (this.monitorGroup && this.scaleGroup) {
      this.monitorGroup.position.set(isPortrait ? -1.16 : isLandscapePhone ? -2.82 : -sideX, isPortrait ? 1.80 : 2.05, isPortrait ? -0.30 : -1.15);
      this.monitorGroup.rotation.y = isPortrait ? 0.20 : 0.42;
      this.monitorGroup.scale.setScalar(isPortrait ? 0.77 : 1.0);
      this.scaleGroup.position.set(isPortrait ? 1.15 : isLandscapePhone ? 3.12 : sideX, 0, isPortrait ? 0.05 : isLandscapePhone ? -1.40 : -1.05);
      this.scaleGroup.rotation.y = isPortrait ? -0.18 : -0.35;
      this.scaleGroup.scale.setScalar(isPortrait ? 0.72 : 1.0);
    }
    if (this.scaleConsole) {
      this.scaleConsole.forEach(({o, x, y, z}, i) => {
        if (isPortrait) {
          // Mount the readout across the front of the reserve tank, above the desk line.
          if (i < 2) {
            o.position.set(x + 0.24, y + 0.88, z - 0.20);
          } else {
            // Keep the brass dial on the front of the tank, above the readout.
            o.position.set(x - 0.62, y + 1.52, z - 0.10);
          }
        } else if (isLandscapePhone) {
          // Raise the reserve readout above the wide foreground receipt.
          o.position.set(x, y + 0.68, z);
        } else {
          o.position.set(x, y, z);
        }
      });
    }
    if (this.badgeGroup && this.receiptGroup) {
      this.badgeGroup.position.x = isPortrait ? -0.94 : isLandscapePhone ? -1.20 : -1.04;
      this.badgeGroup.position.z = isPortrait ? -0.38 : 0.0;
      this.badgeGroup.rotation.y = isPortrait ? 0.08 : 0.22;
      this.badgeGroup.scale.setScalar(isPortrait ? 1.06 : isLandscapePhone ? 0.94 : 1);
      const wide = isPortrait || isLandscapePhone;
      const layout = this._wideReceiptTransform(this.receiptUnfold || 0);
      this.receiptGroup.position.x = isPortrait ? 0 : isLandscapePhone ? 1.10 : 0.96;
      this.receiptGroup.position.z = isPortrait ? 0.70 : isLandscapePhone ? 0.38 : 0.0;
      this.receiptGroup.rotation.y = wide ? 0 : -0.14;
      this.receiptGroup.scale.set(wide ? layout.width : 1, 1, wide ? layout.depth : 1);
      this.receiptClip.visible = !wide;
      const textureKey = (isPortrait ? "portrait" : isLandscapePhone ? "landscape" : "desktop") +
        (wide ? ":" + this._wideReceiptTransform(0).width.toFixed(2) : "") +
        (isPortrait && this.selectedStation === STATIONS.BADGE ? ":badge" : "");
      if (this._receiptPortrait !== textureKey) {
        this._receiptPortrait = textureKey;
        this._redrawAllTextures();
      }
    }

    if (this.badgeGroup && this.receiptGroup) {
      const short = this._shortPortraitAmount();
      if (short > 0) {
        // Free the foreground for a wider receipt on short portrait phones.
        this.badgeGroup.position.x -= 0.50 * short;
        this.badgeGroup.position.z -= 0.62 * short;
        if (this.scaleGroup) {
          this.scaleGroup.position.x += 0.40 * short;
          this.scaleGroup.position.z -= 0.45 * short;
        }
        if (this.roomProps?.badgeShadow) {
          this.roomProps.badgeShadow.position.x = this.badgeGroup.position.x;
          this.roomProps.badgeShadow.position.z = this.badgeGroup.position.z + 0.02;
        }
      }
    }

    const st = this.selectedStation;
    const rx = isPortrait ? 0 : 0.96;
    const bx = isPortrait ? -0.94 : -1.04;
    const rz = deskZ + (isPortrait ? 0.70 : isLandscapePhone ? 0.38 : 0.0);
    const bz = deskZ + (isPortrait ? -0.38 : 0.0);
    if (st === STATIONS.RECEIPT) {
      if (isPortrait) {
        // Keep the full unfolded receipt and its right-aligned dollar figures inside narrow 360-390px screens.
        let distance = Math.max(4.05, (0.94 / Math.max(0.4, aspect)) * 3.45);
        if (aspect >= 0.85) distance = Math.max(distance, 4.85);
        const tilt = 0.65;
        this.camTargetPos.set(0, 1.98 + distance * Math.cos(tilt), rz + distance * Math.sin(tilt));
        this.camTargetLook.set(0, 1.98, rz);
        this.flashTarget.set(0, 2.0, rz);
      } else if (isLandscapePhone) {
        const distance = Math.max(3.25, 3.9 / Math.max(0.8, aspect));
        const tilt = 0.78;
        const x = 1.10;
        this.camTargetPos.set(x, 1.91 + distance * Math.cos(tilt), rz + distance * Math.sin(tilt));
        this.camTargetLook.set(x, 1.91, rz);
        this.flashTarget.set(x, 1.91, rz);
      } else {
        this.camTargetPos.set(rx + 0.02, 2.18, rz + 1.32);
        this.camTargetLook.set(rx, 1.24, rz - 0.02);
        this.flashTarget.set(rx, 1.24, rz);
      }
    } else if (st === STATIONS.BADGE && isPortrait && this.badgeGroup) {
      // Center a raised, taller badge card and leave comfortable space around it.
      const tilt = 1.20;
      const cardW = 0.76 * 1.20 * 1.06;
      const cardH = cardW / (768 / 1100);
      const tan = 2 * Math.tan(Math.PI / 6);
      const distance = Math.max(cardW / (0.84 * tan * Math.max(0.4, aspect)), cardH / (0.78 * tan));
      const by = 1.04 + 1.06 * 1.18;
      const cardX = this.badgeGroup.position.x - 0.04 * Math.sin(0.08);
      const cardZ = deskZ + this.badgeGroup.position.z - 0.04 * Math.cos(0.08);
      this.camTargetPos.set(cardX + distance * Math.sin(tilt) * Math.sin(0.08), by + distance * Math.cos(tilt), cardZ + distance * Math.sin(tilt) * Math.cos(0.08));
      this.camTargetLook.set(cardX, by - cardH * 0.02, cardZ);
      this.flashTarget.set(bx, by, cardZ);
    } else if (st === STATIONS.BADGE) {
      this.camTargetPos.set(bx + (isPortrait ? 0.12 : -0.02), isPortrait ? 2.30 : 2.10, bz + (isPortrait ? 1.95 : 1.26));
      this.camTargetLook.set(bx, isPortrait ? 1.40 : 1.30, bz - 0.02);
      this.flashTarget.set(bx, 1.30, rz);
    } else if (st === STATIONS.SCALE) {
      // Positioned cleanly IN FRONT of the desk so the Receipt clipboard NEVER overlaps the Tank Scale screen
      const sx = isPortrait ? 1.10 : sideX;
      if (isPortrait) {
        this.camTargetPos.set(sx + 0.22, 2.35, 2.65);
        this.camTargetLook.set(sx - 0.03, 1.27, 0.25);
        this.flashTarget.set(sx - 0.03, 1.10, 0.65);
      } else if (isLandscapePhone) {
        this.camTargetPos.set(sx - 0.80, 2.05, 2.65);
        this.camTargetLook.set(sx - 0.03, 1.00, -0.30);
        this.flashTarget.set(sx - 0.06, 1.12, -0.68);
      } else {
        this.camTargetPos.set(sx - 0.68, 1.52, 1.65);
        this.camTargetLook.set(sx - 0.06, 1.12, -0.68);
        this.flashTarget.set(sx - 0.06, 1.12, -0.68);
      }
    } else if (st === STATIONS.MONITOR) {
      const mx = isPortrait ? -1.10 : -sideX;
      if (isPortrait) {
        this.camTargetPos.set(mx + 0.20, 2.30, 2.00);
        this.camTargetLook.set(mx, 1.48, -0.30);
        this.flashTarget.set(mx, 1.80, -0.30);
      } else if (isLandscapePhone) {
        this.camTargetPos.set(mx + 0.48, 2.05, 1.45);
        this.camTargetLook.set(mx, 1.98, -1.15);
        this.flashTarget.set(mx, 2.00, -1.05);
      } else {
        this.camTargetPos.set(mx + 0.85, 2.02, 1.68);
        this.camTargetLook.set(mx, 2.00, -1.15);
        this.flashTarget.set(mx, 2.00, -1.05);
      }
    } else if (this.lightingMode === "sunrise") {
      // Share-worthy sunrise payoff: blazing sun disc in Pane 4, golden shafts, sunlit floor/desk & unclipped stations
      this.camTargetPos.set(isPortrait ? -0.04 : isLandscapePhone ? 0 : -0.06, isPortrait ? 4.55 : isLandscapePhone ? 2.85 : 2.86, isPortrait ? 6.35 : isLandscapePhone ? 6.45 : 6.46);
      this.camTargetLook.set(isPortrait ? 0.04 : isLandscapePhone ? 0 : 0.08, isPortrait ? 1.48 : isLandscapePhone ? 1.70 : 1.82, isPortrait ? -0.3 : isLandscapePhone ? -0.58 : -0.95);
    } else if (isLandscapePhone) {
      this.camTargetPos.set(0, 2.85, 6.45);
      this.camTargetLook.set(0, 1.70, -0.58);
    } else {
      // Overview framing: vault & window above, robot centered on chute, all 4 stations unclipped & separate below
      this.camTargetPos.set(0, isPortrait ? 4.4 : 2.64, isPortrait ? 6.4 : 6.12);
      this.camTargetLook.set(0, isPortrait ? 1.52 : 1.52, isPortrait ? -0.3 : -0.58);
    }
  }

  // === PUBLIC API ===
  setCase(caseObj, inspectedSet = new Set()) {
    this.caseObj = caseObj;
    this.inspected = new Set(inspectedSet);
    this.selectedStation = null;
    this.alarmMode = "clear";
    this.feedbackPulse = 0;

    if (caseObj) {
      const absAmt = Math.abs(Number(caseObj.deltaUsd) || 0);
      this.traySizeTier = absAmt >= 500 ? 3 : absAmt >= 50 ? 2 : absAmt >= 5 ? 1 : 0;
      this._rebuildCashBundles(this.traySizeTier);

      const isPortNow = this._isPortraitLayout();
      const deskZNow = (this.deskGroup ? this.deskGroup.position.z : 2.55) - (isPortNow ? 0.42 : 0.0);
      if (this.roomEvents) this.roomEvents.resetForNewCase(deskZNow);
      // Pre-move tank level slightly offset so player sees the tank respond to the movement
      const baseRatio = Math.max(0.18, Math.min(0.95, ((caseObj.beforeUsd ?? caseObj.scaleUsd ?? 8000)) / 11000));
      this.liquidCurrentRatio = baseRatio;
      // Door opens wide for delivery; robot crosses center chute while moving, then waits off-axis beside chute!
      this.doorTargetAngle = -0.88;
      const waitX = isPortNow ? -0.22 : (this.canvas?.id === "room-canvas" && typeof window !== "undefined" && (window.innerHeight <= 440 || (window.innerHeight <= 600 && window.innerWidth <= 1200)) && window.innerWidth >= 560 ? -0.40 : -0.54);
      const waitZ = 1.48;
      this.trayX = 0;
      this.trayTargetX = waitX;
      if (caseObj.direction === "in") {
        this.trayZ = deskZNow + 0.75;
        this.trayTargetZ = waitZ;
      } else {
        this.trayZ = -2.35;
        this.trayTargetZ = waitZ;
      }
    } else {
      this.doorTargetAngle = 0;
      this.trayTargetZ = -2.0;
    }

    this._redrawAllTextures();
    this._updateCameraPreset();
    this.wake();
  }

  setInspected(inspectedSet, selectedStation = null) {
    const newlySelected = selectedStation && selectedStation !== this.selectedStation;
    this.inspected = new Set(inspectedSet);
    this.selectedStation = selectedStation;
    if (newlySelected && selectedStation === STATIONS.BADGE) {
      this.scanSweep = 1.0;
    }
    this._redrawAllTextures();
    this._updateCameraPreset();
    this.wake();
  }

  focusOverview() {
    const wasReceipt = this.selectedStation === STATIONS.RECEIPT;
    this.selectedStation = null;
    if (wasReceipt && (this._isPortraitLayout() || this._isLandscapePhone())) this._redrawReceiptTexture();
    if (this._badgeDrawnDetail && this.rendererMode === "webgl") this._redrawAllTextures();
    this.dragYaw = 0;
    this.dragPitch = 0;
    this._updateCameraPreset();
    this.wake();
  }

  triggerFeedback(correct) {
    if (correct) {
      this.feedbackPulse = 1.0;
      this.alarmMode = "clear";
      this.doorTargetAngle = 0; // Door closes cleanly
    } else {
      this.feedbackPulse = -1.0;
      this.alarmMode = "alarm";
      this.shakeTime = reducedMotionPreferred() ? 0 : 0.45;
    }
    this.wake();
  }

  playConsequence({ verdict, expectedVerdict, correct, direction, onDone } = {}) {
    const deskZNow = this.deskGroup ? this.deskGroup.position.z : 2.55;
    this.selectedStation = null;
    this._fastCamTimer = 0;
    if (this.receiptUnfold) {
      this.receiptUnfold = 0;
      if (this.receiptGroup && (this._isPortraitLayout() || this._isLandscapePhone())) {
        const base = this._wideReceiptTransform(0);
        this.receiptGroup.scale.set(base.width, 1, base.depth);
        this.receiptGroup.position.y = base.y;
        this.receiptPaper.scale.set(1, 1, 1);
        this.receiptPaper.position.z = 0.02;
        this.receiptGroup.rotation.x = base.tilt;
      }
    }
    this._updateCameraPreset();
    // Snap to the overview so the mid-verdict frame never stays in a close-up that clips a station.
    if (this.camera) {
      this.camPos.copy(this.camTargetPos);
      this.camLook.copy(this.camTargetLook);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook.x, this.camLook.y, this.camLook.z);
    }
    this.trayTargetX = 0;
    if (this.deliveryRobot) {
      this.deliveryRobot.setMode(verdict || "idle");
    }
    if (this.roomEvents) {
      this.roomEvents.startConsequence({
        verdict,
        expectedVerdict: expectedVerdict || this.caseObj?.expected || verdict,
        correct: Boolean(correct),
        direction: direction || this.caseObj?.direction || "in",
        deskZ: deskZNow,
        reducedMotion: reducedMotionPreferred(),
        onDone: () => {
          if (this.deliveryRobot) {
            const st = this.roomEvents.getState();
            this.deliveryRobot.setMode(st.verdict || "idle");
          }
          this._redrawAllTextures();
          if (typeof onDone === "function") onDone();
        },
      });
    } else if (typeof onDone === "function") {
      onDone();
    }
    if (!correct) {
      this.shakeTime = reducedMotionPreferred() ? 0 : 0.48;
      this.feedbackPulse = -1;
    } else {
      this.feedbackPulse = 1;
    }
    this._redrawAllTextures();
    this.wake();
  }

  skipConsequence() {
    if (this.roomEvents && this.roomEvents.skipConsequence()) {
      this._redrawAllTextures();
      this.wake();
      return true;
    }
    return false;
  }

  setLightingMode(mode) {
    this.lightingMode = mode || "normal";
    this._updateCameraPreset();
    this.wake();
  }

  _aimFlashlightAtClient(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    this.pointer2dX = nx;
    this.pointer2dY = ny;
    // Map normalized screen coordinates into room coordinates cleanly
    this.flashTarget.set((nx - 0.5) * 6.4, 3.1 - ny * 2.5, -0.4 + ny * 2.4);
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    this.wake();
  }

  getPerfStats() {
    const arr = this.frameTimes || [];
    const sorted = [...arr].sort((a, b) => a - b);
    const avgMs = arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
    const p95Ms = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
    return {
      rendererMode: this.rendererMode,
      rendererName: this.rendererName || (this.rendererMode === "2d" ? "Canvas2D" : "WebGL"),
      isSoftwareRenderer: Boolean(this.isSoftwareRenderer),
      qualityTier: this.qualityTier || "high",
      avgFrameMs: +avgMs.toFixed(2),
      p95FrameMs: +p95Ms.toFixed(2),
      samples: arr.length,
      isOffscreen: Boolean(this.isOffscreen),
    };
  }

  getTelemetry() {
    return {
      rendererMode: this.rendererMode,
      rendererInfo: this.rendererInfo,
      qualityTier: this.qualityTier,
      selectedStation: this.selectedStation,
      width: this.width,
      height: this.height,
    };
  }

  render() {
    this._resize();
    this.wake();
  }

  start() {
    this.running = true;
    this.wake();
  }

  stop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  wake() {
    this.idleSeconds = 0;
    this.needsRender = true;
    if (this.running && this.visible && !document.hidden && !this.rafId) {
      this.lastFrameMs = performance.now();
      this.rafId = requestAnimationFrame(this._frame);
    }
  }

  // === EVENTS ===
  _bindEvents() {
    this.canvas.addEventListener("pointerdown", this._onPointerDown);
    window.addEventListener("pointermove", this._onPointerMove);
    window.addEventListener("pointerup", this._onPointerUp);
    this.canvas.addEventListener("pointerleave", this._onPointerLeave);
    window.addEventListener("resize", this._onResize);
    document.addEventListener("visibilitychange", this._onVisibility);
    this.canvas.addEventListener("webglcontextlost", this._onContextLost, false);
    this.canvas.addEventListener("webglcontextrestored", this._onContextRestored, false);

    if (typeof ResizeObserver !== "undefined") {
      this._resizeRaf = 0;
      this._ro = new ResizeObserver(() => {
        if (this._resizeRaf) return;
        this._resizeRaf = requestAnimationFrame(() => {
          this._resizeRaf = 0;
          if (!this.disposed) this._resize();
        });
      });
      this._ro.observe(this.canvas);
    }
    if (typeof IntersectionObserver !== "undefined") {
      this._io = new IntersectionObserver((entries) => {
        const entry = entries[0];
        this.visible = entry ? entry.isIntersecting : true;
        if (this.visible) this.wake();
        else if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = null; }
      }, { threshold: 0.02 });
      this._io.observe(this.canvas);
    }
  }

  _onContextLost(e) {
    e.preventDefault();
    this._activate2DFallback();
  }

  _onContextRestored() {
    this._initRenderer();
    this.wake();
  }

  _onVisibility() {
    if (document.hidden) {
      if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = null; }
    } else {
      this.wake();
    }
  }

  _onResize() {
    this._resize();
  }

  _resize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(240, Math.round(rect.width || this.canvas.clientWidth || 720));
    const h = Math.max(180, Math.round(rect.height || this.canvas.clientHeight || 360));
    if (w === this.width && h === this.height && this.rendererMode === "webgl" && this.renderer) {
      return;
    }
    this.width = w;
    this.height = h;
    const isPhone = w <= 720 || h <= 480;
    const maxDpr = this.qualityTier === "low" ? 1 : (isPhone ? 1.5 : 2);
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);

    if (this.rendererMode === "webgl" && this.renderer) {
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
      this._updateCameraPreset();
      if (this.scene && this.camera) {
        this.renderer.render(this.scene, this.camera);
      }
    } else if (this.ctx2d) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
      this._render2D();
    }
    this.wake();
  }

  _pickAtClient(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    if (this.rendererMode === "2d") {
      for (const [st, b] of Object.entries(this.hitBoxes2d)) {
        if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return st;
      }
      return null;
    }

    if (!this.camera || !this.raycaster) return null;
    this.pointerNdc.x = (x / Math.max(1, rect.width)) * 2 - 1;
    this.pointerNdc.y = -(y / Math.max(1, rect.height)) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickables, false);
    return hits.length > 0 ? hits[0].object.userData.station : null;
  }

  _onPointerDown(e) {
    if (this.paused) return;
    if (this.lightingMode === "blackout") this._aimFlashlightAtClient(e.clientX, e.clientY);
    this.pointerDown = true;
    this.pointerMoved = false;
    this.downX = e.clientX;
    this.downY = e.clientY;
    this.wake();
  }

  _onPointerMove(e) {
    if (this.paused) return;
    if (this.pointerDown) {
      const dx = e.clientX - this.downX;
      const dy = e.clientY - this.downY;
      if (Math.hypot(dx, dy) > 8) {
        this.pointerMoved = true;
        this.dragYaw = Math.max(-0.26, Math.min(0.26, this.dragYaw - e.movementX * 0.0022));
        this.dragPitch = Math.max(-0.12, Math.min(0.12, this.dragPitch - e.movementY * 0.0018));
        this.wake();
      }
      return;
    }
    const rect = this.canvas.getBoundingClientRect();
    if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
      if (this.lightingMode === "blackout") {
        this._aimFlashlightAtClient(e.clientX, e.clientY);
        this.wake();
      }
      const st = this._pickAtClient(e.clientX, e.clientY);
      if (st !== this.hoverStation) {
        this.hoverStation = st;
        this.canvas.style.cursor = st ? "pointer" : "grab";
        this.wake();
      }
    }
  }

  _onPointerUp(e) {
    if (!this.pointerDown) return;
    this.pointerDown = false;
    if (!this.pointerMoved) {
      const st = this._pickAtClient(e.clientX, e.clientY);
      if (st) {
        if (typeof this.onSelectStation === "function") this.onSelectStation(st);
      } else if (this.selectedStation) {
        this.focusOverview();
      }
    }
    this.wake();
  }

  _onPointerLeave() {
    this.hoverStation = null;
    this.canvas.style.cursor = "default";
  }

  // === MAIN LOOP (RENDER-ON-DEMAND + AUTO QUALITY) ===
  _frame(nowMs) {
    this.rafId = null;
    if (!this.running || !this.visible || document.hidden) return;
    const frameStart = performance.now();

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    const rawMs = nowMs - this.lastFrameMs;
    this.lastFrameMs = nowMs;

    // Auto quality reduction on slow devices / software WebGL
    if (this.rendererMode === "webgl" && rawMs > 44 && rawMs < 500) {
      this.slowFrames++;
      if (this.slowFrames === 10 && this.qualityTier === "high") {
        this.qualityTier = "medium";
        if (this.renderer) {
          this.renderer.shadowMap.enabled = false;
          this.renderer.setPixelRatio(1);
        }
      } else if (this.slowFrames === 22 && this.qualityTier === "medium") {
        this.qualityTier = "low";
        if (this.renderer) this.renderer.setPixelRatio(1);
      }
    } else if (rawMs < 30 && this.slowFrames > 0) {
      this.slowFrames--;
    }

    const activeMotion = this._stepAnimation(dt, nowMs * 0.001);

    if (this.rendererMode === "webgl" && this.renderer) {
      this.renderer.render(this.scene, this.camera);
    } else if (this.ctx2d) {
      this._render2D(nowMs * 0.001);
    }

    if (activeMotion || this.needsRender) {
      this.needsRender = false;
      if (!activeMotion) this.idleSeconds += dt;
      else this.idleSeconds = 0;
      const frameDur = performance.now() - frameStart;
      if (this.frameTimes) {
        this.frameTimes.push(frameDur);
        if (this.frameTimes.length > 60) this.frameTimes.shift();
        if (frameDur > 28) {
          this.slowFrames = (this.slowFrames || 0) + 1;
          if (this.slowFrames >= 24 && this.qualityTier === "high" && this.renderer) {
            this.qualityTier = "medium";
            this.renderer.setPixelRatio(1);
            this.renderer.shadowMap.autoUpdate = false;
            this.renderer.shadowMap.needsUpdate = true;
          }
        } else {
          this.slowFrames = Math.max(0, (this.slowFrames || 0) - 1);
        }
      }
      if (this.idleSeconds < 0.9) {
        this.rafId = requestAnimationFrame(this._frame);
      }
    }
  }

  _stepAnimation(dt, t) {
    const instant = reducedMotionPreferred();
    const k = instant ? 1 : Math.min(1, dt * 6.5);
    let moving = false;

    // Door & handwheel
    if (Math.abs(this.doorAngle - this.doorTargetAngle) > 0.003) {
      this.doorAngle += (this.doorTargetAngle - this.doorAngle) * k;
      this.wheelAngle += dt * 3.8;
      moving = true;
    }
    if (this.doorPivot) this.doorPivot.rotation.y = this.doorAngle;
    if (this.doorWheel) this.doorWheel.rotation.z = this.wheelAngle;

    const mobilePortrait = this._isPortraitLayout();
    const mobileLandscape = !mobilePortrait && this.canvas?.id === "room-canvas" && typeof window !== "undefined" && (window.innerHeight <= 440 || (window.innerHeight <= 600 && window.innerWidth <= 1200)) && window.innerWidth >= 560;
    if (this.caseObj && (mobilePortrait || mobileLandscape)) {
      // Keep deliveries in front of the raised vault and behind the wide portrait receipt.
      if (mobilePortrait) {
        this.trayTargetZ = Math.min(this.trayTargetZ, 2.30 - 0.40 * this._shortPortraitAmount());
      } else {
        this.trayTargetZ = Math.max(this.trayTargetZ, 2.25);
      }
    }

    // Rolling cash tray (crosses center chute while travelling, parks cleanly off-axis when waiting)
    const zDist = Math.abs(this.trayZ - this.trayTargetZ);
    const evSt = this.roomEvents && typeof this.roomEvents.getState === "function" ? this.roomEvents.getState() : null;
    const onCenter = Boolean(evSt && (evSt.active || evSt.verdict)) || zDist > 1.15;
    const effectiveTargetX = onCenter ? 0 : this.trayTargetX;
    if (Math.abs(this.trayX - effectiveTargetX) > 0.004) {
      this.trayX += (effectiveTargetX - this.trayX) * (instant ? 1 : Math.min(1, dt * 5.2));
      moving = true;
    }
    if (zDist > 0.005) {
      this.trayZ += (this.trayTargetZ - this.trayZ) * (instant ? 1 : Math.min(1, dt * 5.8));
      moving = true;
    }
    if (this.trayGroup) {
      this.trayGroup.position.x = this.trayX;
      this.trayGroup.position.z = this.trayZ;
    }

    // Receipt lift when focused
    const targetLift = this.selectedStation === STATIONS.RECEIPT ? 1 : 0;
    if (Math.abs(this.receiptLift - targetLift) > 0.005) {
      this.receiptLift += (targetLift - this.receiptLift) * k;
      moving = true;
    }
    if (this.receiptGroup) {
      const portraitReceipt = this._isPortraitLayout();
      const landscapeReceipt = this._isLandscapePhone();
      const upright = portraitReceipt || landscapeReceipt;
      const baseReceipt = this._wideReceiptTransform(0);
      const restTilt = upright ? baseReceipt.tilt : 0;
      const unfoldTarget = upright && this.selectedStation === STATIONS.RECEIPT ? 1 : 0;
      const unfoldNow = this.receiptUnfold || 0;
      let unfoldNext = instant || !upright ? unfoldTarget : unfoldNow + (unfoldTarget - unfoldNow) * k;
      if (Math.abs(unfoldTarget - unfoldNext) < 0.005) unfoldNext = unfoldTarget;
      else moving = true;
      this.receiptUnfold = unfoldNext;
      const wideReceipt = this._wideReceiptTransform(unfoldNext);
      this.receiptGroup.scale.set(upright ? wideReceipt.width : 1, 1, upright ? wideReceipt.depth : 1);
      // Keep the clipboard border thin while the portrait receipt unfolds.
      const paperDepth = wideReceipt.depth;
      this.receiptPaper.scale.set(
        upright ? 1 + unfoldNext * (0.725 / 0.68 - 1) : 1,
        upright ? 1 + unfoldNext * (((0.94 - 0.12 / paperDepth) / 0.84) - 1) : 1,
        1
      );
      this.receiptPaper.position.z = upright ? 0.02 * (1 - unfoldNext) : 0.02;
      this.receiptGroup.position.y = upright ? baseReceipt.y + unfoldNext * ((landscapeReceipt ? 1.91 : 1.98) - baseReceipt.y) : 1.04 + this.receiptLift * 0.22;
      this.receiptGroup.rotation.x = restTilt + (upright ? unfoldNext * ((landscapeReceipt ? 0.78 : 0.65) - restTilt) : this.receiptLift * 0.44);
      if (upright && this.rendererMode === "webgl") {
        const depth = this.receiptGroup.scale.z;
        if (this._receiptDrawnDepth !== undefined && Math.abs(depth - this._receiptDrawnDepth) > 0.0001 && (unfoldNext === unfoldTarget || Math.abs(depth - this._receiptDrawnDepth) > 0.12)) {
          this._redrawReceiptTexture();
        }
      }

      // Move the wide foreground receipt out of the way while another station is inspected.
      const clearForeground = upright && this.selectedStation && this.selectedStation !== STATIONS.RECEIPT;
      const clearTarget = clearForeground ? 1 : 0;
      const clearNow = this.receiptClear ?? 0;
      let clearNext = instant ? clearTarget : clearNow + (clearTarget - clearNow) * Math.min(1, dt * 9);
      if (Math.abs(clearTarget - clearNext) < 0.01) clearNext = clearTarget;
      else moving = true;
      this.receiptClear = clearNext;
      if (upright) {
        this.receiptGroup.position.z = (landscapeReceipt ? 0.38 : 0.70) + clearNext * 2.7;
        this.receiptGroup.position.y -= clearNext * 0.25;
        this.receiptGroup.visible = clearNext < 0.99;
        this.receiptHalo.visible = clearNext < 0.01 && unfoldNext < 0.05;
        this.roomProps.receiptShadow.visible = clearNext < 0.01 && unfoldNext < 0.05;
      } else {
        this.receiptGroup.position.z = 0;
        this.receiptGroup.visible = true;
        this.receiptHalo.visible = true;
        if (this.roomProps?.receiptShadow) this.roomProps.receiptShadow.visible = true;
      }
    }

    // Raise and enlarge the badge for a comfortable portrait close-up.
    if (this.badgeCard) {
      const badgeDetail = Boolean(this.caseObj && this._isPortraitLayout() && this.selectedStation === STATIONS.BADGE && this.inspected.has(STATIONS.BADGE));
      if (this.rendererMode === "webgl" && badgeDetail !== Boolean(this._badgeDrawnDetail)) {
        const bCtx = this.badgeCanvas.getContext("2d");
        if (bCtx) {
          if (badgeDetail) drawPortraitBadge(bCtx, this.badgeCanvas.width, this.badgeCanvas.height, this.caseObj);
          else drawBadgeTexture(bCtx, this.badgeCanvas.width, this.badgeCanvas.height, this.caseObj, this.inspected.has(STATIONS.BADGE));
          this.badgeTex.needsUpdate = true;
        }
        this._badgeDrawnDetail = badgeDetail;
      }
      const badgeTarget = badgeDetail ? 1 : 0;
      const badgeNow = this.badgeUnfold || 0;
      let badgeNext = instant || !this._isPortraitLayout() ? badgeTarget : badgeNow + (badgeTarget - badgeNow) * k;
      if (Math.abs(badgeTarget - badgeNext) < 0.005) badgeNext = badgeTarget;
      else moving = true;
      this.badgeUnfold = badgeNext;
      this.badgeCard.scale.set(1 + 0.20 * badgeNext, 1 + badgeNext * ((0.76 * 1.20 / (768 / 1100)) / 0.5 - 1), 1);
      this.badgeCard.position.set(0, 0.30 + 0.88 * badgeNext, -0.04);
      this.badgeGroup.children[0].visible = badgeNext < 0.15;
      if (this.roomProps?.lampGroup) this.roomProps.lampGroup.visible = badgeNext < 0.15;
      this.badgeCard.rotation.x = -Math.PI / 2 + 0.56 + badgeNext * (1.20 - 0.56);
    }

    // Badge laser sweep: sweeps across card once, then parks clear & invisible below text
    if (this.scanSweep > 0.01) {
      this.scanSweep = Math.max(0, this.scanSweep - dt * 6.5);
      moving = true;
      if (this.laserBar) {
        this.laserBar.visible = true;
        this.laserBar.material.opacity = Math.sin(this.scanSweep * Math.PI) * 0.85;
        this.laserBar.position.z = 0.24 - this.scanSweep * 0.46;
      }
    } else if (this.laserBar) {
      this.laserBar.visible = false;
      this.laserBar.material.opacity = 0;
      this.laserBar.position.z = 0.26;
    }

    // Scale needle wobble when inspected
    if (this.scaleNeedle && this.caseObj) {
      const targetRot = this.inspected.has(STATIONS.SCALE)
        ? (this.caseObj.scaleMatches ? 0 : 0.48)
        : Math.sin(t * 2.2) * 0.08;
      this.scaleNeedle.rotation.z += (targetRot - this.scaleNeedle.rotation.z) * k;
    }

    // Smooth Blackout (Hour 3 climax) & Sunrise (Win) lighting transitions — never a harsh flash
    const targetBlackout = this.lightingMode === "blackout" ? 1 : 0;
    const targetSunrise = this.lightingMode === "sunrise" ? 1 : 0;
    if (Math.abs(this.blackoutMix - targetBlackout) > 0.005) {
      this.blackoutMix += (targetBlackout - this.blackoutMix) * (instant ? 1 : Math.min(1, dt * 3.2));
      moving = true;
    }
    if (Math.abs(this.sunriseMix - targetSunrise) > 0.005) {
      this.sunriseMix += (targetSunrise - this.sunriseMix) * (instant ? 1 : Math.min(1, dt * 2.5));
      moving = true;
    }

    const b = this.blackoutMix;
    const s = this.sunriseMix;
    if (this.scene && this.scene.background && this.scene.background.setRGB) {
      // Shift room mood from cool steel night -> deep blackout -> warm golden sunrise
      const rBg = (0x0c / 255) * (1 - b * 0.75) + s * 0.14;
      const gBg = (0x19 / 255) * (1 - b * 0.78) + s * 0.09;
      const bBg = (0x21 / 255) * (1 - b * 0.75) + s * 0.01;
      this.scene.background.setRGB(rBg, gBg, bBg);
    }
    if (this.hemiLight) {
      this.hemiLight.intensity = 1.38 * (1 - b * 0.96) + s * 2.15;
      const coolSky = new THREE.Color(0x9ed0e6);
      const goldSky = new THREE.Color(0xffc857);
      const coolGnd = new THREE.Color(0x162430);
      const goldGnd = new THREE.Color(0xa65a18);
      this.hemiLight.color.copy(coolSky).lerp(goldSky, s);
      this.hemiLight.groundColor.copy(coolGnd).lerp(goldGnd, s);
    }
    if (this.frontFillLight) {
      this.frontFillLight.intensity = 0.95 * (1 - b) + s * 1.45;
      const coolFill = new THREE.Color(0xb8dcf0);
      const goldFill = new THREE.Color(0xffb84d);
      this.frontFillLight.color.copy(coolFill).lerp(goldFill, s);
    }
    if (this.overheadLight) {
      this.overheadLight.intensity = 44 * (1 - b) + s * 14;
      const coolOver = new THREE.Color(0xdaf0ff);
      const goldOver = new THREE.Color(0xffb84d);
      this.overheadLight.color.copy(coolOver).lerp(goldOver, s);
    }
    if (this.deskLampLight) {
      this.deskLampLight.color.setHex(s > 0.2 ? 0xffb84d : 0xffb454);
      this.deskLampLight.intensity = 19.5 * (1 - b) + s * 9;
    }
    if (this.sunriseLight) {
      this.sunriseLight.color.setHex(0xffb338);
      this.sunriseLight.intensity = s * 8.5;
    }
    if (this.roomSky) {
      const hour = this.caseObj?.hour || 1;
      this.roomSky.update(dt, {
        hour,
        sunriseMix: s,
        blackoutMix: b,
        t,
      });
    }
    if (this.roomProps) {
      const hour = this.caseObj?.hour || 1;
      const caseInHour = this.caseObj ? ((this.caseObj.caseNum - 1) % 4) / 4 : 0;
      this.roomProps.update({ hour, sunriseMix: s, blackoutMix: b, caseProgress: caseInHour });
    }
    if (this.roomEvents) {
      const evState = this.roomEvents.update(dt, { stage: this, roomProps: this.roomProps });
      const mobileFrame = this.canvas?.id === "room-canvas" &&
        (this._isPortraitLayout() || (window.innerHeight <= 440 || (window.innerHeight <= 600 && window.innerWidth <= 1200)));
      if (mobileFrame && this.lightingMode === "sunrise" && !this.roomEvents.isAnimating()) {
        this.roomEvents.securityGateGroup.visible = false;
        this.roomEvents.evidenceHoldGroup.visible = false;
        this.alarmMode = "good";
      }
      {
        const portrait = this._isPortraitLayout();
        const landscape = !portrait && this.canvas?.id === "room-canvas" && (window.innerHeight <= 440 || (window.innerHeight <= 600 && window.innerWidth <= 1200)) && window.innerWidth >= 560;
        const events = this.roomEvents;
        const gate = events.securityGateGroup;
        const pg = events.portraitGateGroup;
        if (pg) {
          pg.visible = portrait && gate.visible;
          events.gateOffsetGroup.visible = !portrait;
          events.gateOffsetGroup.position.y = landscape ? -1.05 : 0;
          if (portrait) {
            // Follow the same dropping motion as the main security gate.
            pg.position.y = Math.max(0, gate.position.y - 1.06);
          }
        }
        if (this.caseObj && portrait) this.trayTargetZ = Math.min(this.trayTargetZ, 2.30 - 0.40 * this._shortPortraitAmount());
        if (this.caseObj && landscape) this.trayTargetZ = Math.max(this.trayTargetZ, 2.25);
        const hood = events.evidenceHoldGroup;
        if (landscape) {
          hood.position.z = this.deskGroup.position.z + 0.02;
          hood.scale.set(0.90, 0.78, 0.82);
        } else {
          hood.scale.set(1, 1, 1);
          if (portrait) hood.position.z = this.deskGroup.position.z - 1.12;
          else if (this._hoodMovedForMobile) hood.position.z = this.deskGroup.position.z - 0.72;
        }
        this._hoodMovedForMobile = portrait || landscape;
       }
      if (this.deliveryRobot) {
        const st = this.roomEvents.getState();
        this.deliveryRobot.setMode(st.verdict || "idle");
        const spd = Math.abs(this.trayZ - this.trayTargetZ) > 0.01 ? (this.trayTargetZ - this.trayZ) * 2.2 : 0;
        this.deliveryRobot.update(dt, { blackoutMix: b, travelSpeed: spd });
      }
      if (this.roomEvents.isAnimating()) moving = true;
      if (evState.wheelSpinBoost > 0 && this.doorWheel) {
        this.doorWheel.rotation.z += dt * 7.5 * evState.wheelSpinBoost;
        moving = true;
      }
      if (evState.wrongJolt > 0) {
        this.shakeTime = Math.max(this.shakeTime, evState.wrongJolt * 0.25);
        moving = true;
      }
    }
    if (this.liquidMesh && typeof this.liquidTargetRatio === "number" && typeof this.liquidCurrentRatio === "number") {
      if (Math.abs(this.liquidTargetRatio - this.liquidCurrentRatio) > 0.001) {
        this.liquidCurrentRatio += (this.liquidTargetRatio - this.liquidCurrentRatio) * Math.min(1, dt * 3.8);
        const lh = 2.15 * this.liquidCurrentRatio;
        this.liquidMesh.scale.y = lh;
        this.liquidMesh.position.y = 0.45 + lh / 2;
        moving = true;
      }
    }
    if (this.vaultRimLight) {
      if (b > 0.35) {
        this.vaultRimLight.color.setHex(0x991b1b);
        this.vaultRimLight.intensity = 2.0;
        this.vaultRimLight.position.set(0, 3.25, -2.35);
      } else if (s > 0.25) {
        this.vaultRimLight.color.setHex(0xfbbf24);
        this.vaultRimLight.intensity = 14.5;
        this.vaultRimLight.position.set(0, 2.5, -2.3);
      } else {
        this.vaultRimLight.color.setHex(0x34d399);
        this.vaultRimLight.intensity = 10.0;
        this.vaultRimLight.position.set(0, 2.3, -2.5);
      }
    }
    if (this.liquidMat) {
      this.liquidMat.emissiveIntensity = 0.85 * (1 - b * 0.65) + s * 0.25;
    }
    if (this.flashlight && this.camera) {
      this.flashlight.intensity = b * 74;
      const fx = this.camera.position.x + 0.14;
      const fy = this.camera.position.y - 0.16;
      const fz = this.camera.position.z - 0.18;
      this.flashlight.position.set(fx, fy, fz);
      if (this.flashCurrent.distanceTo(this.flashTarget) > 0.01) {
        this.flashCurrent.lerp(this.flashTarget, instant ? 1 : Math.min(1, dt * 11));
        moving = true;
      }
      this.flashlight.target.position.copy(this.flashCurrent);
      this.flashlight.target.updateMatrixWorld();

      if (this.flashBounce) {
        this.flashBounce.intensity = b * 4.8;
        // Softly pull bounce light slightly toward the camera from the surface impact point
        this.flashBounce.position.set(
          this.flashCurrent.x + (fx - this.flashCurrent.x) * 0.18,
          this.flashCurrent.y + (fy - this.flashCurrent.y) * 0.18,
          this.flashCurrent.z + (fz - this.flashCurrent.z) * 0.18
        );
      }
    }

    // Dim self-lit station displays in blackout unless inside the flashlight beam
    const deskZNow = this.deskGroup ? this.deskGroup.position.z : 2.55;
    const sideXNow = this.scaleGroup ? this.scaleGroup.position.x : 2.55;
    const beamBright = (wx, wy, wz) => {
      if (b < 0.02) return 1.0;
      const d = Math.hypot(this.flashCurrent.x - wx, this.flashCurrent.y - wy, this.flashCurrent.z - wz);
      const inBeam = Math.max(0, 1 - d / 2.35);
      const dim = 0.18 + inBeam * 0.82;
      return 1 * (1 - b) + dim * b;
    };
    if (this.badgeCardMat) {
      const kB = beamBright(-0.92, 1.15, deskZNow);
      this.badgeCardMat.color.setRGB(kB, kB, kB);
    }
    const portraitNow = this._isPortraitLayout();
    if (this.receiptPaper) {
      const mat = this.receiptPaper.material;
      const keepReadable = (portraitNow && this.canvas?.id === "room-canvas") || this._isLandscapePhone();
      const glow = keepReadable ? s * 0.65 : 0;
      mat.emissive.setRGB(glow, glow, glow);
      const base = keepReadable ? 1 - s * 0.65 : 1;
      mat.color.setRGB(base, base, base);
    }
    if (this.scaleScreenMat) {
      const kS = portraitNow ? beamBright(sideXNow, 1.02, this.scaleGroup.position.z + 0.5) : beamBright(sideXNow, 0.9, -0.95);
      this.scaleScreenMat.color.setRGB(kS, kS, kS);
    }
    if (this.monScreenMat) {
      const kM = portraitNow
        ? beamBright(this.monitorGroup.position.x, this.monitorGroup.position.y, this.monitorGroup.position.z)
        : beamBright(-sideXNow, 2.05, -1.15);
      this.monScreenMat.color.setRGB(kM, kM, kM);
    }

    // Alarm lamp & arch glow
    if (this.alarmDomeMat && this.alarmLight && this.archGlowMat) {
      if (this.alarmMode === "alarm" || this.alarmMode === "bad") {
        const pulse = 0.5 + 0.5 * Math.sin(t * 10);
        this.alarmDomeMat.color.setHex(0xef4444);
        this.alarmDomeMat.emissive.setHex(0xef4444);
        this.alarmDomeMat.emissiveIntensity = 1.0 + pulse * 2.2;
        this.alarmLight.color.setHex(0xef4444);
        this.alarmLight.intensity = 4 + pulse * 10;
        this.archGlowMat.color.setHex(0xef4444);
        this.archGlowMat.emissive.setHex(0xef4444);
        moving = true;
      } else if (this.alarmMode === "hold") {
        const pulse = 0.5 + 0.5 * Math.sin(t * 5);
        this.alarmDomeMat.color.setHex(0xf59e0b);
        this.alarmDomeMat.emissive.setHex(0xf59e0b);
        this.alarmDomeMat.emissiveIntensity = 0.9 + pulse * 1.1;
        this.alarmLight.color.setHex(0xf59e0b);
        this.alarmLight.intensity = 3.2 + pulse * 3.5;
        this.archGlowMat.color.setHex(0xf59e0b);
        this.archGlowMat.emissive.setHex(0xf59e0b);
        moving = true;
      } else if (b > 0.35) {
        this.alarmDomeMat.color.setHex(0x991b1b);
        this.alarmDomeMat.emissive.setHex(0x7f1d1d);
        this.alarmDomeMat.emissiveIntensity = 0.55;
        this.alarmLight.color.setHex(0x991b1b);
        this.alarmLight.intensity = 0.9;
        this.archGlowMat.color.setHex(0x7f1d1d);
        this.archGlowMat.emissive.setHex(0x7f1d1d);
      } else {
        const boost = Math.max(0, this.feedbackPulse);
        this.alarmDomeMat.color.setHex(0x10b981);
        this.alarmDomeMat.emissive.setHex(0x10b981);
        this.alarmDomeMat.emissiveIntensity = 0.8 + boost * 1.4;
        this.alarmLight.color.setHex(0x10b981);
        this.alarmLight.intensity = 2.5 + boost * 4;
        this.archGlowMat.color.setHex(0x10b981);
        this.archGlowMat.emissive.setHex(0x10b981);
      }
    }

    if (this.feedbackPulse !== 0) {
      this.feedbackPulse = Math.abs(this.feedbackPulse) < 0.02 ? 0 : this.feedbackPulse * Math.pow(0.2, dt);
      moving = true;
    }

    // Station halos (emerald = inspected, amber pulse = focus cue, cyan = hover)
    if (this.stationHalos) {
      const focus = new Set(this.caseObj?.focusStations || []);
      for (const [st, obj] of Object.entries(this.stationHalos)) {
        const isInsp = this.inspected.has(st);
        const isHover = this.hoverStation === st || this.selectedStation === st;
        const isFocus = focus.has(st) && !isInsp;
        if (this.selectedStation === st) {
          obj.mat.opacity = 0.08;
        } else if (isInsp) {
          obj.mat.color.setHex(0x10b981);
          obj.mat.opacity = isHover ? 0.72 : 0.36;
        } else if (isFocus) {
          obj.mat.color.setHex(0xf59e0b);
          obj.mat.opacity = 0.35 + 0.35 * (0.5 + 0.5 * Math.sin(t * 4.2));
          if (!instant) moving = true;
        } else if (isHover) {
          obj.mat.color.setHex(0x38bdf8);
          obj.mat.opacity = 0.72;
        } else {
          obj.mat.color.setHex(0x475569);
          obj.mat.opacity = 0.22;
        }
      }
    }

    // Spring-return gentle drag look when not dragging
    if (!this.pointerDown && (Math.abs(this.dragYaw) > 0.002 || Math.abs(this.dragPitch) > 0.002)) {
      this.dragYaw *= Math.pow(0.12, dt);
      this.dragPitch *= Math.pow(0.12, dt);
      moving = true;
    }

    // Smooth camera interpolation + subtle shake on wrong call
    if (this.camera) {
      const distPos = this.camPos.distanceTo(this.camTargetPos);
      const distLook = this.camLook.distanceTo(this.camTargetLook);
      if (distPos > 0.008 || distLook > 0.008) {
        this.camPos.lerp(this.camTargetPos, k);
        this.camLook.lerp(this.camTargetLook, k);
        moving = true;
      }

      let sx = 0, sy = 0;
      if (this.shakeTime > 0) {
        this.shakeTime = Math.max(0, this.shakeTime - dt);
        const amp = this.shakeTime * 0.14;
        sx = Math.sin(t * 58) * amp;
        sy = Math.cos(t * 47) * amp * 0.6;
        moving = true;
      }

      this.camera.position.set(
        this.camPos.x + this.dragYaw * 2.2 + sx,
        this.camPos.y + this.dragPitch * 1.4 + sy,
        this.camPos.z
      );
      this.camera.lookAt(this.camLook.x, this.camLook.y, this.camLook.z);
    }

    return moving;
  }

  // === ARCHITECTURAL 2D CANVAS FALLBACK (WHEN WEBGL OFF OR CONTEXT LOST) ===
  _render2D(t) {
    const ctx = this.ctx2d;
    if (!ctx) return;
    const w = this.width;
    const h = this.height;
    const c = this.caseObj;
    const compact = h < 250;
    const pad = w < 500 ? 8 : 14;
    const gap = w < 500 ? 7 : 12;
    const isRoom = this.canvas.id === "room-canvas";

    if (isRoom && !this.overlayObserver2d && typeof MutationObserver !== "undefined") {
      this.overlayObserver2d = new MutationObserver(() => this.wake());
      for (const id of ["room-overview-btn", "blackout-banner", "tutorial-banner"]) {
        const el = document.getElementById(id);
        if (el) this.overlayObserver2d.observe(el, { attributes: true, attributeFilter: ["hidden"] });
      }
    }

    // Reserve the header for the view label and the HTML controls above the canvas.
    let top = isRoom ? 48 : (compact ? 34 : 40);
    let bottom = h - pad;
    if (isRoom && typeof document !== "undefined") {
      const cr = this.canvas.getBoundingClientRect();
      const sx = cr.width ? w / cr.width : 1;
      const sy = cr.height ? h / cr.height : 1;
      for (const id of ["room-overview-btn", "blackout-banner", "tutorial-banner"]) {
        const el = document.getElementById(id);
        if (!el || el.hidden) continue;
        const br = el.getBoundingClientRect();
        if (!br.width || !br.height) continue;
        if (id === "tutorial-banner") {
          bottom = Math.min(bottom, (br.top - cr.top) * sy - gap);
        } else {
          top = Math.max(top, Math.ceil((br.bottom - cr.top) * sy + gap));
        }
      }
    }

    let boxes;
    let vaultArea;
    const wide = w >= 700 && w > h * 1.15 || (w >= 440 && h < 360 && w > h * 1.35);
    if (wide) {
      const cardW = Math.min(300, Math.floor((w - pad * 2 - gap * 2) * (w >= 700 ? 0.30 : 0.35)));
      const availH = bottom - top;
      const cardH = Math.min(150, Math.floor((availH - gap) / 2));
      const pairH = cardH * 2 + gap;
      const y1 = top + Math.max(0, Math.floor((availH - pairH) / 2));
      const y2 = y1 + cardH + gap;
      const right = w - pad - cardW;
      boxes = {
        [STATIONS.MONITOR]: { x: pad, y: y1, w: cardW, h: cardH },
        [STATIONS.SCALE]:   { x: right, y: y1, w: cardW, h: cardH },
        [STATIONS.BADGE]:   { x: pad, y: y2, w: cardW, h: cardH },
        [STATIONS.RECEIPT]: { x: right, y: y2, w: cardW, h: cardH },
      };
      vaultArea = { x: pad + cardW + gap, y: top, w: right - gap - (pad + cardW + gap), h: availH };
    } else {
      const availH = bottom - top;
      const cardW = Math.floor((w - pad * 2 - gap) / 2);
      let cardH;
      if (compact) {
        // Very short preview canvases put the vault emblem in the header.
        cardH = Math.max(1, Math.floor((availH - gap) / 2));
      } else {
        const minVault = Math.min(110, Math.max(64, availH * 0.28));
        cardH = Math.max(1, Math.min(130, Math.floor((availH - gap * 2 - minVault) / 2)));
      }
      const y1 = bottom - (cardH * 2 + gap);
      const y2 = y1 + cardH + gap;
      boxes = {
        [STATIONS.MONITOR]: { x: pad, y: y1, w: cardW, h: cardH },
        [STATIONS.SCALE]:   { x: w - pad - cardW, y: y1, w: cardW, h: cardH },
        [STATIONS.BADGE]:   { x: pad, y: y2, w: cardW, h: cardH },
        [STATIONS.RECEIPT]: { x: w - pad - cardW, y: y2, w: cardW, h: cardH },
      };
      vaultArea = compact
        ? { x: w - pad - 36, y: 2, w: 32, h: top - 4 }
        : { x: pad, y: top, w: w - pad * 2, h: Math.max(1, y1 - gap - top) };
    }
    this.hitBoxes2d = boxes;

    const showTray = vaultArea.h >= 100;
    const traySpace = showTray ? 38 : 0;
    const r = Math.max(8, Math.min(112, vaultArea.w / 2.7, (vaultArea.h - traySpace - 8) / 2.65));
    const groupH = r * 2.4 + traySpace + (compact ? 0 : 10);
    const vx = vaultArea.x + vaultArea.w / 2;
    const vy = vaultArea.y + Math.max(0, (vaultArea.h - groupH) / 2) + r * 1.2 + (compact ? 0 : 10);
    const floorY = vy + r * 1.18 + 17;

    const bg = ctx.createRadialGradient(vx, vy, 10, w * 0.5, h * 0.4, Math.max(w, h) * 0.72);
    bg.addColorStop(0, "#152b34");
    bg.addColorStop(0.55, "#0d1a22");
    bg.addColorStop(1, "#060c10");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = "rgba(255,255,255,0.025)";
    for (let x = 0; x < w; x += 22) ctx.fillRect(x, 0, 8, Math.min(h, floorY));
    const floorG = ctx.createLinearGradient(0, vy + r * 1.18, 0, h);
    floorG.addColorStop(0, "#111b22");
    floorG.addColorStop(1, "#090f14");
    ctx.fillStyle = floorG;
    const wallBottom = vy + r * 1.18 + 3;
    if (wallBottom < h) ctx.fillRect(0, wallBottom, w, h - wallBottom);

    ctx.save();
    ctx.beginPath();
    ctx.rect(vaultArea.x, vaultArea.y, vaultArea.w, vaultArea.h);
    ctx.clip();
    ctx.save();
    ctx.translate(vx, vy);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.18, 0, Math.PI * 2);
    ctx.fillStyle = "#1a2833";
    ctx.fill();
    ctx.strokeStyle = this.alarmMode === "alarm" ? "#ef4444" : "#2dd4bf";
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r * 1.0, 0, Math.PI * 2);
    ctx.fillStyle = "#082226";
    ctx.fill();

    ctx.translate(-r * 0.16, 0);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.84, r * 0.94, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#243440";
    ctx.fill();
    ctx.strokeStyle = "#7c93a3";
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      const a = this.wheelAngle + (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * -r * 0.44, Math.sin(a) * -r * 0.44);
      ctx.lineTo(Math.cos(a) * r * 0.44, Math.sin(a) * r * 0.44);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.15, 0, Math.PI * 2);
    ctx.fillStyle = "#c59746";
    ctx.fill();
    ctx.restore();


    if (!compact) {
      ctx.beginPath();
      ctx.arc(vx, vy - r * 1.18 - 1, Math.min(10, r * 0.18), Math.PI, 0);
      ctx.fillStyle = this.alarmMode === "alarm" ? "#ef4444" : "#10b981";
      ctx.fill();
    }
    if (showTray) {
      const trayW = Math.min(86, vaultArea.w - 8);
      ctx.fillStyle = "#1f2e38";
      ctx.fillRect(vx - trayW / 2, floorY, trayW, 12);
      const bundles = [1, 2, 3, 4][this.traySizeTier] || 2;
      const step = Math.min(18, (trayW - 12) / 4);
      for (let i = 0; i < bundles; i++) {
        const x = vx - trayW / 2 + 7 + i * step;
        ctx.fillStyle = "#16a34a";
        ctx.fillRect(x, floorY - 11, Math.max(4, step - 3), 11);
        ctx.fillStyle = "#eab308";
        ctx.fillRect(x + 4, floorY - 11, 3, 11);
      }
    }
    ctx.restore();

    const focus = new Set(c?.focusStations || []);
    const drawPanel = (st, b, title, line1, line2, isGlass = false, isPaper = false) => {
      const isInsp = this.inspected.has(st);
      const isSel = this.selectedStation === st;
      const isFoc = focus.has(st) && !isInsp;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, 10);
      ctx.fillStyle = isPaper ? "#ece9df" : isGlass ? "#0b2228" : "#0b161e";
      ctx.fill();
      ctx.save();
      ctx.clip();
      if (isGlass) {
        const fillH = (b.h - 24) * 0.62;
        ctx.fillStyle = c?.vaultFrozen && isInsp ? "rgba(239,68,68,0.4)" : "rgba(16,185,129,0.28)";
        ctx.fillRect(b.x + 8, b.y + b.h - fillH - 8, b.w - 16, fillH);
      }
      ctx.restore();
      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, 10);
      ctx.strokeStyle = isSel ? "#2ef2a0" : isInsp ? "#10b981" : isFoc ? "#f59e0b" : "#335266";
      ctx.lineWidth = isSel ? 3 : 2;
      ctx.stroke();

      const large = b.w >= 210 && b.h >= 100;
      const inset = b.w < 150 ? 9 : 12;
      const spacing = b.h < 78 ? Math.max(15, (b.h - 12) / 3) : (large ? 25 : 21);
      const first = b.y + (b.h - spacing * 3) / 2 + spacing * 0.76;
      const lines = [
        { text: title, size: large ? 12 : 11, weight: 700, family: "ui-monospace, Menlo, monospace", color: isPaper ? "#162028" : "#6ee7b7" },
        { text: line1, size: large ? 18 : 13, weight: 700, family: "system-ui, sans-serif", color: isPaper ? "#111827" : "#f1f5f9" },
        { text: line2, size: large ? 14 : 12, weight: 600, family: "system-ui, sans-serif", color: isPaper ? "#475569" : "#b0bfd0" },
      ];
      ctx.textAlign = "start";
      ctx.textBaseline = "alphabetic";
      lines.forEach((line, i) => {
        let text = String(line.text ?? "");
        let size = line.size;
        ctx.font = line.weight + " " + size + "px " + line.family;
        const maxW = b.w - inset * 2;
        while (size > 10 && ctx.measureText(text).width > maxW) {
          size -= 0.5;
          ctx.font = line.weight + " " + size + "px " + line.family;
        }
        if (ctx.measureText(text).width > maxW) {
          while (text.length && ctx.measureText(text + "…").width > maxW) text = text.slice(0, -1);
          text += "…";
        }
        ctx.fillStyle = line.color;
        ctx.fillText(text, b.x + inset, first + spacing * i);
      });
      ctx.restore();
    };

    drawPanel(
      STATIONS.MONITOR, boxes[STATIONS.MONITOR], "CHAIN LOG",
      this.inspected.has(STATIONS.MONITOR) ? (c?.monitorSeqLabel || "Checked") : "Standby",
      this.inspected.has(STATIONS.MONITOR) ? (c?.monitorGapLabel || "") : "Tap to check order"
    );
    drawPanel(
      STATIONS.SCALE, boxes[STATIONS.SCALE], "RESERVE SCALE",
      this.inspected.has(STATIONS.SCALE) ? (c?.scaleText || "Checked") : "Glass tank",
      this.inspected.has(STATIONS.SCALE) ? (c?.vaultFrozen ? "LOCK FROZEN" : "Lock Open") : "Tap to weigh",
      true
    );
    drawPanel(
      STATIONS.BADGE, boxes[STATIONS.BADGE], "BADGE SCANNER",
      this.inspected.has(STATIONS.BADGE) ? (c?.badgeName || "Checked") : "Badge in slot",
      this.inspected.has(STATIONS.BADGE) ? (c?.badgeCode || "") : "Tap to scan"
    );
    drawPanel(
      STATIONS.RECEIPT, boxes[STATIONS.RECEIPT], "VAULT RECEIPT",
      this.inspected.has(STATIONS.RECEIPT) ? (c?.deltaText || "Checked") : "Folded slip",
      this.inspected.has(STATIONS.RECEIPT) ? ("After " + (c?.afterText || "")) : "Tap to read",
      false, true
    );

    // Hour 3 Blackout 2D flashlight overlay (or Sunrise warm wash)
    if (this.lightingMode === "blackout") {
      const fx = this.selectedStation && this.hitBoxes2d[this.selectedStation]
        ? this.hitBoxes2d[this.selectedStation].x + this.hitBoxes2d[this.selectedStation].w / 2
        : this.pointer2dX * w;
      const fy = this.selectedStation && this.hitBoxes2d[this.selectedStation]
        ? this.hitBoxes2d[this.selectedStation].y + this.hitBoxes2d[this.selectedStation].h / 2
        : this.pointer2dY * h;
      const darkGrad = ctx.createRadialGradient(fx, fy, 12, fx, fy, Math.max(w, h) * 0.52);
      darkGrad.addColorStop(0, "rgba(255, 244, 214, 0.06)");
      darkGrad.addColorStop(0.28, "rgba(24, 14, 14, 0.22)");
      darkGrad.addColorStop(0.58, "rgba(10, 6, 8, 0.68)");
      darkGrad.addColorStop(0.82, "rgba(4, 3, 6, 0.88)");
      darkGrad.addColorStop(1, "rgba(2, 2, 4, 0.94)");
      ctx.fillStyle = darkGrad;
      ctx.fillRect(0, 0, w, h);
    } else if (this.lightingMode === "sunrise") {
      const sunGrad = ctx.createLinearGradient(0, 0, w, h);
      sunGrad.addColorStop(0, "rgba(255, 208, 120, 0.24)");
      sunGrad.addColorStop(1, "rgba(16, 185, 129, 0.08)");
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, w, h);
    }


    const blackoutEl = isRoom ? document.getElementById("blackout-banner") : null;
    const label = { x: pad, y: compact ? 5 : 12, w: 144, h: 24 };
    this.labelBox2d = blackoutEl && !blackoutEl.hidden ? null : label;
    if (this.labelBox2d) {
    ctx.save();
    ctx.fillStyle = "rgba(8, 16, 22, 0.88)";
    ctx.beginPath();
    ctx.roundRect(label.x, label.y, label.w, label.h, 6);
    ctx.fill();
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 12px ui-monospace, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText("2D VAULT VIEW", label.x + label.w / 2, label.y + 16);
    ctx.restore();
    }
  }
}


// ==================== REAL 3D HERO VAULT CHAMBER (USES FULL ARCHITECTURAL VAULT ROOM) ====================
export class HeroVault3D {
  constructor(canvas) {
    this.canvas = canvas;
    if (canvas) canvas.__heroVault3D = this;
    this.balanceUsd = 8959.98;
    this.startPrizeUsd = 6504;
    this.alarmSeverity = "ok";
    this.stage = new VaultRoomStage(canvas, {});
    this.rendererMode = this.stage.rendererMode;
    this.rendererInfo = this.stage.rendererInfo;
    this._driftRaf = null;
    this._syncShowcaseCase();
  }

  _syncShowcaseCase() {
    const balStr = "$" + Number(this.balanceUsd || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2, maximumFractionDigits: 2,
    });
    const showcaseCase = {
      id: "hero-live",
      direction: "in",
      deltaUsd: 120,
      beforeText: "$8,954.98",
      deltaText: "+$5.00",
      afterText: balStr,
      scaleUsd: Number(this.balanceUsd || 8959.98),
      scaleText: balStr,
      scaleMatches: true,
      vaultFrozen: this.alarmSeverity === "alarm",
      sealIntact: this.alarmSeverity !== "alarm",
      badgeName: "Main Vault Desk",
      badgeApproved: true,
      badgeRoleMatches: true,
      badgeReadable: true,
      badgeCode: "LIVE WATCH",
      monitorAvailable: true,
      monitorOrderOk: true,
      monitorTimeLabel: "Solana Mainnet",
      monitorPrevLabel: "317 real moves tracked",
      monitorGapLabel: "Start prize $6,504.00",
      focusStations: [],
    };
    this.stage.setCase(showcaseCase, new Set(["scale", "monitor", "badge"]));
    this.stage.alarmMode = this.alarmSeverity === "alarm" ? "alarm" : "clear";
    this.stage.doorTargetAngle = this.alarmSeverity === "alarm" ? 0 : -0.78;
    this.rendererMode = this.stage.rendererMode;
    this.rendererInfo = this.stage.rendererInfo;
  }

  setBalance(balanceUsd, startPrizeUsd = 6504) {
    this.balanceUsd = Number(balanceUsd) || 8959.98;
    this.startPrizeUsd = Number(startPrizeUsd) || 6504;
    this._syncShowcaseCase();
  }

  setAlarmState(severity = "ok") {
    this.alarmSeverity = severity;
    this._syncShowcaseCase();
  }

  start() {
    this.stage.start();
    const reduced = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || this._driftRaf) return;
    const t0 = performance.now();
    const tick = (now) => {
      this._driftRaf = requestAnimationFrame(tick);
      if (document.hidden || !this.stage.visible) return;
      const elapsed = (now - t0) / 1000;
      this.stage.dragYaw = Math.sin(elapsed * 0.28) * 0.085;
      this.stage.dragPitch = Math.sin(elapsed * 0.19) * 0.025;
      this.stage.wake();
    };
    this._driftRaf = requestAnimationFrame(tick);
  }

  render() {
    if (this.stage) this.stage.render();
  }

  stop() {
    if (this._driftRaf) {
      cancelAnimationFrame(this._driftRaf);
      this._driftRaf = null;
    }
    this.stage.stop();
  }
}
