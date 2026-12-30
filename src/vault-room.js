// Interactive Illuminated Vault Room Stage for Percolator Watch Night Guard (Round 2).
// Play happens inside this vault chamber: money visibly moves through the vault door,
// the tank scale reacts, overhead spotlight tracks the active station, and players
// inspect 4 physical stations directly by mouse, touch, or keyboard.

import { STATIONS, fmtMoney, fmtSignedMoney } from "./guard.js";

const TWO_PI = Math.PI * 2;

export class VaultRoomStage {
  constructor(canvas, onSelectStation) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onSelectStation = onSelectStation || (() => {});
    this.reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    this.caseObj = null;
    this.inspected = new Set([STATIONS.RECEIPT]);
    this.activeStation = STATIONS.RECEIPT;
    this.hoveredStation = null;
    this.paused = false;

    this.balanceDisplay = 8959.98;
    this.targetBalance = 8959.98;
    this.dialAngle = 0;
    this.targetDial = 0;
    this.spotX = 0.5;
    this.targetSpotX = 0.5;
    this.feedbackFlash = 0; // >0 green right, <0 red wrong
    this.shake = 0;
    this.time = 0;
    this.packets = [];
    this.hotspots = {};
    this._raf = null;
    this._lastTs = 0;

    this.bindPointer();
    this.resize();
  }

  bindPointer() {
    if (!this.canvas) return;
    const hitTest = (clientX, clientY) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      for (const [id, box] of Object.entries(this.hotspots)) {
        if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) {
          return id;
        }
      }
      return null;
    };

    this.canvas.addEventListener("pointermove", (e) => {
      const hit = hitTest(e.clientX, e.clientY);
      this.hoveredStation = hit;
      this.canvas.style.cursor = hit ? "pointer" : "default";
    });

    this.canvas.addEventListener("pointerleave", () => {
      this.hoveredStation = null;
      this.canvas.style.cursor = "default";
    });

    this.canvas.addEventListener("pointerdown", (e) => {
      const hit = hitTest(e.clientX, e.clientY);
      if (hit) {
        e.preventDefault();
        this.onSelectStation(hit);
      }
    });
  }

  resize() {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(260, Math.round(rect.width || 720));
    const h = Math.max(155, Math.round(rect.height || 260));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.w = w;
    this.h = h;
    this.dpr = dpr;
  }

  setCase(caseObj, inspectedSet, activeStation) {
    const isNew = !this.caseObj || !caseObj || this.caseObj.id !== caseObj.id;
    this.caseObj = caseObj;
    this.inspected = new Set(inspectedSet || [STATIONS.RECEIPT]);
    this.setActiveStation(activeStation || STATIONS.RECEIPT);

    if (caseObj) {
      this.targetBalance = caseObj.scaleUsd;
      if (isNew) {
        this.balanceDisplay = caseObj.beforeUsd;
        this.targetDial += caseObj.direction === "in" ? 1.4 : -1.6;
        this.spawnPackets(caseObj.direction, Math.abs(caseObj.deltaUsd));
      }
    }
    if (this.reducedMotion) {
      this.balanceDisplay = this.targetBalance;
      this.render();
    }
  }

  setActiveStation(station) {
    this.activeStation = station;
    const mapX = {
      [STATIONS.RECEIPT]: 0.22,
      [STATIONS.BADGE]: 0.22,
      [STATIONS.SCALE]: 0.80,
      [STATIONS.CAMERA]: 0.78,
    };
    this.targetSpotX = mapX[station] ?? 0.5;
    if (this.reducedMotion) {
      this.spotX = this.targetSpotX;
      this.render();
    }
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    if (this.reducedMotion) this.render();
  }

  triggerFeedback(correct) {
    this.feedbackFlash = correct ? 1 : -1;
    this.shake = correct || this.reducedMotion ? 0 : 1;
    if (this.reducedMotion) this.render();
  }

  spawnPackets(direction, amountUsd) {
    if (this.reducedMotion) return;
    const n = Math.min(20, Math.max(7, Math.round(Math.log10(amountUsd + 2) * 7)));
    for (let i = 0; i < n; i++) {
      this.packets.push({
        dir: direction,
        t: -i * 0.045,
        speed: 0.95 + Math.random() * 0.45,
        arc: (Math.random() - 0.5) * 28,
        r: 2.2 + Math.random() * 2.4,
      });
    }
  }

  start() {
    if (this.reducedMotion) {
      this.balanceDisplay = this.targetBalance;
      this.render();
      return;
    }
    if (this._raf) return;
    const tick = (ts) => {
      const dt = Math.min(0.05, this._lastTs ? (ts - this._lastTs) / 1000 : 0.016);
      this._lastTs = ts;
      if (!this.paused) this.update(dt);
      this.render();
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  stop() {
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = null;
    }
  }

  update(dt) {
    this.time += dt;
    this.balanceDisplay += (this.targetBalance - this.balanceDisplay) * Math.min(1, dt * 5.2);
    this.dialAngle += (this.targetDial - this.dialAngle) * Math.min(1, dt * 4.5);
    this.spotX += (this.targetSpotX - this.spotX) * Math.min(1, dt * 6);
    if (this.feedbackFlash > 0) this.feedbackFlash = Math.max(0, this.feedbackFlash - dt * 1.4);
    else if (this.feedbackFlash < 0) this.feedbackFlash = Math.min(0, this.feedbackFlash + dt * 1.2);
    this.shake = Math.max(0, this.shake - dt * 3.8);

    for (let i = this.packets.length - 1; i >= 0; i--) {
      this.packets[i].t += dt * this.packets[i].speed;
      if (this.packets[i].t > 1.1) this.packets.splice(i, 1);
    }
  }

  render() {
    this.resize();
    const g = this.ctx;
    const w = this.w;
    const h = this.h;
    const compact = w < 520 || h < 190;
    const c = this.caseObj;

    g.save();
    g.scale(this.dpr, this.dpr);

    // Subtle impact shake on wrong call (never when reduced-motion)
    if (this.shake > 0 && !this.reducedMotion) {
      const mag = this.shake * 5;
      g.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    // 1. Deep Illuminated Vault Chamber Backdrop
    const bg = g.createRadialGradient(w * this.spotX, h * 0.14, 14, w * 0.5, h * 0.55, Math.max(w, h) * 0.85);
    bg.addColorStop(0, "#172930");
    bg.addColorStop(0.5, "#0b1418");
    bg.addColorStop(1, "#05090c");
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);

    // Feedback ambient wash (emerald for right, crimson for wrong)
    if (Math.abs(this.feedbackFlash) > 0.01) {
      g.fillStyle = this.feedbackFlash > 0
        ? `rgba(46, 242, 160, ${(this.feedbackFlash * 0.22).toFixed(3)})`
        : `rgba(255, 92, 108, ${(Math.abs(this.feedbackFlash) * 0.26).toFixed(3)})`;
      g.fillRect(0, 0, w, h);
    }

    // Chamber floor & steel wall seams
    const floorY = h * 0.82;
    g.strokeStyle = "rgba(140, 195, 190, 0.06)";
    g.lineWidth = 1;
    for (let x = 64; x < w; x += 64) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, floorY); g.stroke();
    }
    const floorGrad = g.createLinearGradient(0, floorY, 0, h);
    floorGrad.addColorStop(0, "#0d171c");
    floorGrad.addColorStop(1, "#040709");
    g.fillStyle = floorGrad;
    g.fillRect(0, floorY, w, h - floorY);
    g.strokeStyle = "rgba(100, 165, 160, 0.16)";
    g.beginPath(); g.moveTo(0, floorY); g.lineTo(w, floorY); g.stroke();

    // Overhead tracking spotlight cone
    const sx = w * this.spotX;
    const beam = g.createLinearGradient(sx, 0, sx, h);
    beam.addColorStop(0, "rgba(74, 240, 185, 0.15)");
    beam.addColorStop(0.65, "rgba(46, 242, 160, 0.03)");
    beam.addColorStop(1, "rgba(0, 0, 0, 0)");
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(sx - 18, 0);
    g.lineTo(sx + 18, 0);
    g.lineTo(sx + (compact ? 115 : 165), h);
    g.lineTo(sx - (compact ? 115 : 165), h);
    g.closePath();
    g.fill();

    // 2. Center Vault Door (armored steel circle + rotating wheel + bolts)
    const doorCx = w * 0.50;
    const doorCy = h * 0.49;
    const doorR = Math.min(w * 0.145, h * 0.34);

    // Armored arch shadow
    const archGrad = g.createRadialGradient(doorCx, doorCy, doorR * 0.85, doorCx, doorCy, doorR * 1.32);
    archGrad.addColorStop(0, "rgba(0,0,0,0.85)");
    archGrad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = archGrad;
    g.beginPath(); g.arc(doorCx, doorCy, doorR * 1.32, 0, TWO_PI); g.fill();

    // 8 Steel bolts
    const boltShift = this.packets.length > 0 ? 0.82 : 1.0;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TWO_PI + Math.PI / 8;
      g.save();
      g.translate(doorCx, doorCy);
      g.rotate(a);
      g.fillStyle = "#6c848f";
      g.beginPath();
      g.roundRect(doorR * 0.86, -3.5, doorR * (0.22 * boltShift), 7, 2.5);
      g.fill();
      g.restore();
    }

    // Status halo ring
    const ringCol = this.feedbackFlash < -0.1 ? "#ff5c6c"
      : (c && c.vaultFrozen && this.inspected.has(STATIONS.SCALE) ? "#f2b33d" : "#2ef2a0");
    g.save();
    g.strokeStyle = ringCol;
    g.lineWidth = 2.6;
    g.shadowColor = ringCol;
    g.shadowBlur = 12;
    g.beginPath(); g.arc(doorCx, doorCy, doorR * 0.96, 0, TWO_PI); g.stroke();
    g.restore();

    // Steel disc
    const disc = g.createRadialGradient(doorCx - doorR * 0.25, doorCy - doorR * 0.25, 4, doorCx, doorCy, doorR * 0.92);
    disc.addColorStop(0, "#364b55");
    disc.addColorStop(0.6, "#1b272e");
    disc.addColorStop(1, "#0d1418");
    g.fillStyle = disc;
    g.beginPath(); g.arc(doorCx, doorCy, doorR * 0.92, 0, TWO_PI); g.fill();

    // Rotating wheel spokes
    g.save();
    g.translate(doorCx, doorCy);
    g.rotate(this.dialAngle);
    g.strokeStyle = "#9ab3be";
    g.lineWidth = Math.max(3, doorR * 0.08);
    g.lineCap = "round";
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TWO_PI;
      g.beginPath();
      g.moveTo(Math.cos(a) * doorR * 0.14, Math.sin(a) * doorR * 0.14);
      g.lineTo(Math.cos(a) * doorR * 0.56, Math.sin(a) * doorR * 0.56);
      g.stroke();
    }
    g.beginPath(); g.arc(0, 0, doorR * 0.56, 0, TWO_PI); g.stroke();
    g.fillStyle = ringCol;
    g.beginPath(); g.arc(0, 0, Math.max(3.5, doorR * 0.09), 0, TWO_PI); g.fill();
    g.restore();

    // Overlapping traffic "NEXT AT DOOR" brass warning indicator (Hour 2 & 3)
    if (c && c.overlapping && !c.isTutorial) {
      const blink = this.reducedMotion ? 0.9 : (0.55 + 0.45 * Math.sin(this.time * 5));
      g.save();
      g.globalAlpha = blink;
      g.fillStyle = "rgba(242, 179, 61, 0.18)";
      g.strokeStyle = "#f2b33d";
      g.lineWidth = 1.2;
      const nw = compact ? 92 : 112;
      g.beginPath(); g.roundRect(doorCx - nw / 2, 8, nw, 20, 6); g.fill(); g.stroke();
      g.fillStyle = "#ffd98a";
      g.font = "700 9.5px ui-monospace, Menlo, Consolas, monospace";
      g.textAlign = "center";
      g.fillText("NEXT AT DOOR", doorCx, 21);
      g.restore();
    }

    // 3. Layout the 4 Interactive Physical Stations around the Vault Door
    const padX = compact ? 8 : 14;
    const padY = compact ? 8 : 12;
    const leftW = Math.max(104, Math.min(188, w * 0.30));
    const rightW = Math.max(104, Math.min(188, w * 0.30));
    const topH = Math.max(58, (h - padY * 3) * 0.45);
    const botH = Math.max(58, (h - padY * 3) * 0.52);

    const boxes = {
      [STATIONS.BADGE]: { x: padX, y: padY, w: leftW, h: topH },
      [STATIONS.RECEIPT]: { x: padX, y: padY * 2 + topH, w: leftW, h: botH },
      [STATIONS.CAMERA]: { x: w - rightW - padX, y: padY, w: rightW, h: topH * 0.86 },
      [STATIONS.SCALE]: { x: w - rightW - padX, y: padY * 2 + topH * 0.86, w: rightW, h: h - (padY * 3 + topH * 0.86) },
    };
    this.hotspots = boxes;

    // Animated money packets flying between vault door and scale tank
    const pipeX1 = doorCx + doorR * 0.98;
    const pipeX2 = boxes[STATIONS.SCALE].x;
    const pipeY = doorCy;
    if (pipeX2 > pipeX1 + 6) {
      g.strokeStyle = "rgba(120, 175, 175, 0.25)";
      g.lineWidth = 4;
      g.beginPath(); g.moveTo(pipeX1, pipeY); g.lineTo(pipeX2, pipeY); g.stroke();
    }
    for (const p of this.packets) {
      if (p.t < 0 || p.t > 1) continue;
      const px = p.dir === "in" ? pipeX1 + (pipeX2 - pipeX1) * p.t : pipeX2 - (pipeX2 - pipeX1) * p.t;
      const py = pipeY + Math.sin(p.t * Math.PI) * p.arc * 0.4;
      const col = p.dir === "in" ? "#2ef2a0" : "#f2b33d";
      g.save();
      g.globalAlpha = Math.sin(p.t * Math.PI);
      g.fillStyle = col;
      g.shadowColor = col;
      g.shadowBlur = 8;
      g.beginPath(); g.arc(px, py, p.r, 0, TWO_PI); g.fill();
      g.restore();
    }

    // Helper to draw each interactive station frame
    const drawStationFrame = (id, title, keyHint, hasAmbientTell) => {
      const b = boxes[id];
      const active = this.activeStation === id;
      const hovered = this.hoveredStation === id;
      const checked = this.inspected.has(id);

      g.save();
      g.fillStyle = active ? "rgba(16, 36, 42, 0.92)" : "rgba(9, 17, 21, 0.86)";
      g.strokeStyle = active ? "#2ef2a0" : (hovered ? "#63b3a5" : (checked ? "rgba(46,242,160,0.38)" : "rgba(130, 170, 170, 0.24)"));
      g.lineWidth = active ? 2 : 1.2;
      g.beginPath();
      g.roundRect(b.x, b.y, b.w, b.h, 10);
      g.fill();
      g.stroke();

      // Title bar
      g.fillStyle = active ? "#2ef2a0" : "#9cb5ae";
      g.font = `700 ${compact ? 9.5 : 10.5}px ui-monospace, Menlo, Consolas, monospace`;
      g.textAlign = "left";
      g.fillText(title, b.x + 9, b.y + 16);

      // Key hint pill
      g.fillStyle = "rgba(255,255,255,0.08)";
      g.beginPath(); g.roundRect(b.x + b.w - 22, b.y + 5, 16, 15, 4); g.fill();
      g.fillStyle = "#d9ece7";
      g.font = "700 9px ui-monospace, Menlo, Consolas, monospace";
      g.textAlign = "center";
      g.fillText(keyHint, b.x + b.w - 14, b.y + 16);

      // Ambient sensor tell (subtle amber indicator dot on uninspected flagged station in Hour 3 or Tutorial)
      if (hasAmbientTell && !checked) {
        const pulse = this.reducedMotion ? 1 : (0.5 + 0.5 * Math.sin(this.time * 5.5));
        g.globalAlpha = pulse;
        g.fillStyle = "#f2b33d";
        g.shadowColor = "#f2b33d";
        g.shadowBlur = 8;
        g.beginPath();
        g.arc(b.x + b.w - 30, b.y + 12, 3.8, 0, TWO_PI);
        g.fill();
      }
      g.restore();
      return b;
    };

    // Station 1: BADGE SCANNER (Top-Left) — physical card reader + LED strip
    const bBadge = drawStationFrame(STATIONS.BADGE, "BADGE", "W", c && (c.hour === 3 || c.isTutorial) && c.roomTell === STATIONS.BADGE);
    g.textAlign = "left";
    // Scanner slot visual
    const slotY = bBadge.y + bBadge.h - 14;
    g.fillStyle = "rgba(4, 10, 13, 0.9)";
    g.fillRect(bBadge.x + 9, slotY, bBadge.w - 18, 5);
    g.fillStyle = (c && this.inspected.has(STATIONS.BADGE)) ? "#2ef2a0" : "rgba(110, 150, 150, 0.35)";
    g.fillRect(bBadge.x + 9, slotY, (bBadge.w - 18) * ((c && this.inspected.has(STATIONS.BADGE)) ? 0.72 : 0.25), 5);
    if (c && this.inspected.has(STATIONS.BADGE)) {
      g.fillStyle = "#edf4f2";
      g.font = `700 ${compact ? 10.5 : 12.5}px -apple-system, BlinkMacSystemFont, sans-serif`;
      g.fillText(c.badgeName.slice(0, compact ? 15 : 22), bBadge.x + 9, bBadge.y + 34);
      g.fillStyle = "#8aa59e";
      g.font = "600 9px ui-monospace, Menlo, Consolas, monospace";
      g.fillText(c.badgeCode, bBadge.x + 9, bBadge.y + 47);
    } else {
      g.fillStyle = "#7c9992";
      g.font = "600 10px ui-monospace, Menlo, Consolas, monospace";
      g.fillText("Tap to scan", bBadge.x + 9, bBadge.y + 36);
    }

    // Station 2: RECEIPT TRAY (Bottom-Left — ALWAYS visible, free)
    const bRec = drawStationFrame(STATIONS.RECEIPT, "RECEIPT", "Q", false);
    if (c) {
      g.fillStyle = c.direction === "in" ? "#2ef2a0" : "#f2b33d";
      g.font = `700 ${compact ? 11.5 : 14}px ui-monospace, Menlo, Consolas, monospace`;
      g.fillText(fmtSignedMoney(c.deltaUsd), bRec.x + 9, bRec.y + 35);
      g.fillStyle = "#b7ccc6";
      g.font = `500 ${compact ? 9 : 10.5}px ui-monospace, Menlo, Consolas, monospace`;
      g.fillText("Bef " + fmtMoney(c.beforeUsd), bRec.x + 9, bRec.y + 50);
      g.fillText("Aft " + fmtMoney(c.afterUsd), bRec.x + 9, bRec.y + 63);
    }

    // Station 3: CAMERA LOG (Top-Right) — mini night-vision monitor with scanlines & REC LED
    const bCam = drawStationFrame(STATIONS.CAMERA, "CAMERA", "R", c && (c.hour === 3 || c.isTutorial) && c.roomTell === STATIONS.CAMERA);
    const monX = bCam.x + 9;
    const monY = bCam.y + 23;
    const monW = bCam.w - 18;
    const monH = Math.max(24, bCam.h - 32);
    g.fillStyle = "rgba(4, 11, 14, 0.92)";
    g.strokeStyle = "rgba(110, 160, 155, 0.22)";
    g.lineWidth = 1;
    g.beginPath(); g.roundRect(monX, monY, monW, monH, 5); g.fill(); g.stroke();
    // Subtle scanlines
    g.strokeStyle = "rgba(46, 242, 160, 0.06)";
    for (let sy = monY + 4; sy < monY + monH - 2; sy += 4) {
      g.beginPath(); g.moveTo(monX + 2, sy); g.lineTo(monX + monW - 2, sy); g.stroke();
    }
    if (c && this.inspected.has(STATIONS.CAMERA)) {
      g.fillStyle = c.cameraClear ? "#2ef2a0" : "#f2b33d";
      g.beginPath(); g.arc(monX + 8, monY + 11, 3, 0, TWO_PI); g.fill();
      g.font = `700 ${compact ? 9.5 : 11}px ui-monospace, Menlo, Consolas, monospace`;
      g.fillText(c.cameraClear ? "FEED CLEAR" : "FEED CUT", monX + 16, monY + 15);
      g.fillStyle = "#8aa59e";
      g.font = "500 8.5px ui-monospace, Menlo, Consolas, monospace";
      g.fillText(c.timeLabel.slice(0, compact ? 14 : 20), monX + 7, monY + Math.min(monH - 5, 29));
    } else {
      g.fillStyle = "#7c9992";
      g.font = "600 9.5px ui-monospace, Menlo, Consolas, monospace";
      g.fillText("Tap to check", monX + 8, monY + Math.min(monH - 6, 17));
    }

    // Station 4: VAULT SCALE & LOCK (Bottom-Right) — illuminated glass liquid tank + $6,504 line + lock/seal
    const bScale = drawStationFrame(STATIONS.SCALE, "SCALE & LOCK", "E", c && (c.hour === 3 || c.isTutorial) && c.roomTell === STATIONS.SCALE);
    const tankX = bScale.x + 9;
    const tankY = bScale.y + 23;
    const tankW = bScale.w - 18;
    const tankH = Math.max(22, bScale.h - 54);

    // Glass tank shell
    g.fillStyle = "rgba(5, 11, 15, 0.94)";
    g.strokeStyle = "rgba(140, 190, 185, 0.28)";
    g.lineWidth = 1;
    g.beginPath(); g.roundRect(tankX, tankY, tankW, tankH, 6); g.fill(); g.stroke();

    // Luminous gradient liquid fill (vertical fill inside glass chamber!)
    const fillPct = Math.max(0.08, Math.min(1, this.balanceDisplay / 10000));
    const fillH = Math.max(4, (tankH - 6) * fillPct);
    const fillY = tankY + tankH - 3 - fillH;
    const tankGrad = g.createLinearGradient(0, fillY, 0, tankY + tankH);
    if (c && c.vaultFrozen && this.inspected.has(STATIONS.SCALE)) {
      tankGrad.addColorStop(0, "rgba(242, 179, 61, 0.85)");
      tankGrad.addColorStop(1, "rgba(145, 92, 20, 0.35)");
    } else {
      tankGrad.addColorStop(0, "rgba(46, 242, 160, 0.85)");
      tankGrad.addColorStop(0.55, "rgba(22, 156, 112, 0.52)");
      tankGrad.addColorStop(1, "rgba(10, 80, 62, 0.30)");
    }
    g.fillStyle = tankGrad;
    g.beginPath(); g.roundRect(tankX + 3, fillY, tankW - 6, fillH, 4); g.fill();

    // Horizontal glass measurement ticks
    g.strokeStyle = "rgba(5, 12, 15, 0.42)";
    g.lineWidth = 1;
    for (let ly = tankY + tankH - 10; ly > fillY + 2; ly -= 8) {
      g.beginPath(); g.moveTo(tankX + 4, ly); g.lineTo(tankX + tankW - 4, ly); g.stroke();
    }

    // Specular glass highlight strip on left edge
    g.fillStyle = "rgba(255, 255, 255, 0.08)";
    g.fillRect(tankX + 5, tankY + 4, 4, tankH - 8);

    // $6,504 start line
    const prizeLineY = tankY + tankH - 3 - (tankH - 6) * 0.6504;
    g.save();
    g.strokeStyle = "#f2b33d";
    g.lineWidth = 1;
    g.setLineDash([3, 3]);
    g.beginPath(); g.moveTo(tankX + 2, prizeLineY); g.lineTo(tankX + tankW - 2, prizeLineY); g.stroke();
    g.restore();

    if (c && this.inspected.has(STATIONS.SCALE)) {
      g.fillStyle = "#edf4f2";
      g.font = `700 ${compact ? 9.5 : 11}px ui-monospace, Menlo, Consolas, monospace`;
      g.fillText("Tank " + fmtMoney(c.scaleUsd), bScale.x + 9, bScale.y + bScale.h - 18);
      g.fillStyle = (c.vaultFrozen || !c.sealIntact) ? "#ff8895" : "#8aa59e";
      g.font = "600 8.5px ui-monospace, Menlo, Consolas, monospace";
      const stTxt = (c.vaultFrozen ? "FROZEN" : "OPEN") + " · " + (c.sealIntact ? "SEAL OK" : "BROKEN");
      g.fillText(stTxt, bScale.x + 9, bScale.y + bScale.h - 6);
    } else {
      g.fillStyle = "#7c9992";
      g.font = "600 9.5px ui-monospace, Menlo, Consolas, monospace";
      g.fillText("Tap to weigh", bScale.x + 9, bScale.y + bScale.h - 9);
    }

    // Pause scrim
    if (this.paused) {
      g.fillStyle = "rgba(5, 10, 13, 0.72)";
      g.fillRect(0, 0, w, h);
      g.fillStyle = "#edf4f2";
      g.font = "800 18px ui-monospace, Menlo, Consolas, monospace";
      g.textAlign = "center";
      g.fillText("SHIFT PAUSED", w / 2, h / 2 + 6);
    }

    g.restore();
  }
}
