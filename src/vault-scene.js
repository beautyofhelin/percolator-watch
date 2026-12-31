// High-DPI interactive canvas visuals for Percolator Watch Night Guard:
// 1. Richly lit 3D-feel Night Vault Chamber scene (VaultScene)
// 2. Interactive matched Balance Replay Chart (drawReplayChart)
// 3. Shareable Night Guard Shift Result Card PNG (drawShiftCard)

const TWO_PI = Math.PI * 2;

export class VaultScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.reducedMotion = typeof window !== "undefined" &&
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    this.balanceUsd = 8959.98;
    this.displayBalance = 8959.98;
    this.maxUsd = 10000;
    this.startPrizeUsd = 6504;
    this.alarmState = "clear"; // clear | unexplained-outflow | frozen | program-changed | network-unreachable
    this.simulated = false;

    this.dialAngle = 0;
    this.targetDialAngle = 0;
    this.boltExtend = 1; // 1 = locked, 0.35 = moving
    this.pulse = 0;
    this.time = 0;
    this.particles = [];
    this.dust = Array.from({ length: 26 }, (_, i) => ({
      x: ((i * 73) % 100) / 100,
      y: ((i * 41) % 100) / 100,
      r: 0.8 + (i % 3) * 0.65,
      s: 0.004 + (i % 5) * 0.002,
      p: i * 0.9,
    }));

    this._raf = null;
    this._lastTs = 0;
    this.resize();
  }

  resize() {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(280, Math.round(rect.width || 680));
    const h = Math.max(220, Math.round(rect.height || 340));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.w = w;
    this.h = h;
    this.dpr = dpr;
  }

  setBalance(usd, deltaUsd = 0) {
    const val = Number(usd);
    if (Number.isFinite(val)) this.balanceUsd = Math.max(0, val);
    if (Math.abs(deltaUsd) > 0.000001) {
      this.triggerFlow(deltaUsd > 0 ? "in" : "out", Math.abs(deltaUsd));
    }
    if (this.reducedMotion) {
      this.displayBalance = this.balanceUsd;
      this.render();
    }
  }

  setAlarmState(state, simulated = false) {
    this.alarmState = state || "clear";
    this.simulated = Boolean(simulated);
    if (this.reducedMotion) this.render();
  }

  triggerFlow(direction, amountUsd = 50) {
    this.targetDialAngle += direction === "in" ? 0.95 : -1.15;
    this.pulse = 1;
    if (this.reducedMotion) return;
    const count = Math.min(26, Math.max(8, Math.round(Math.log10(amountUsd + 2) * 8)));
    for (let i = 0; i < count; i++) {
      this.particles.push({
        dir: direction,
        t: -i * 0.035,
        speed: 0.9 + Math.random() * 0.55,
        spread: (Math.random() - 0.5) * 44,
        size: 2.2 + Math.random() * 2.8,
      });
    }
  }

  start() {
    if (this.reducedMotion) {
      this.displayBalance = this.balanceUsd;
      this.render();
      return;
    }
    if (this._raf) return;
    const loop = (ts) => {
      const dt = Math.min(0.05, this._lastTs ? (ts - this._lastTs) / 1000 : 0.016);
      this._lastTs = ts;
      this.update(dt);
      this.render();
      this._raf = requestAnimationFrame(loop);
    };
    this._raf = requestAnimationFrame(loop);
  }

  stop() {
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = null;
    }
  }

  update(dt) {
    this.time += dt;
    this.displayBalance += (this.balanceUsd - this.displayBalance) * Math.min(1, dt * 6.5);
    this.dialAngle += (this.targetDialAngle - this.dialAngle) * Math.min(1, dt * 4.5);
    this.pulse = Math.max(0, this.pulse - dt * 1.4);
    this.boltExtend = 1 - this.pulse * 0.22;

    for (let i = this.particles.length - 1; i >= 0; i--) {
      this.particles[i].t += dt * this.particles[i].speed;
      if (this.particles[i].t > 1.1) this.particles.splice(i, 1);
    }
  }

  palette() {
    if (this.alarmState === "program-changed" || this.alarmState === "frozen") {
      return { accent: "#ff5c6c", glow: "rgba(255, 92, 108, 0.36)", beam: "rgba(255, 86, 106, 0.16)", lamp: "#ff4d5e", label: this.alarmState === "frozen" ? "FROZEN" : "ALERT" };
    }
    if (this.alarmState === "unexplained-outflow") {
      return { accent: "#f5b038", glow: "rgba(245, 176, 56, 0.36)", beam: "rgba(245, 176, 56, 0.16)", lamp: "#f5b038", label: "CHECK" };
    }
    if (this.alarmState === "network-unreachable") {
      return { accent: "#94a9b8", glow: "rgba(148, 169, 184, 0.24)", beam: "rgba(148, 169, 184, 0.08)", lamp: "#8fa3b0", label: "OFFLINE" };
    }
    return { accent: "#2ef2a0", glow: "rgba(46, 242, 160, 0.30)", beam: "rgba(56, 224, 168, 0.13)", lamp: "#2ef2a0", label: "CLEAR" };
  }

  render() {
    this.resize();
    const g = this.ctx;
    const w = this.w;
    const h = this.h;
    const pal = this.palette();
    const compact = w < 500;

    g.save();
    g.scale(this.dpr, this.dpr);

    // 1. Deep Vault Chamber Backdrop
    const bg = g.createRadialGradient(w * 0.42, h * 0.12, 18, w * 0.46, h * 0.55, Math.max(w, h) * 0.85);
    bg.addColorStop(0, "#142228");
    bg.addColorStop(0.45, "#0b1317");
    bg.addColorStop(1, "#05080a");
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);

    // Subtle steel wall panels & seams
    g.strokeStyle = "rgba(160, 210, 200, 0.045)";
    g.lineWidth = 1;
    const panelStep = compact ? 52 : 76;
    for (let x = panelStep; x < w; x += panelStep) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, h * 0.82);
      g.stroke();
    }

    // Perspective chamber floor
    const floorY = h * 0.80;
    const floorGrad = g.createLinearGradient(0, floorY, 0, h);
    floorGrad.addColorStop(0, "#0b1318");
    floorGrad.addColorStop(1, "#040709");
    g.fillStyle = floorGrad;
    g.fillRect(0, floorY, w, h - floorY);

    g.strokeStyle = "rgba(90, 150, 145, 0.11)";
    g.beginPath();
    g.moveTo(0, floorY);
    g.lineTo(w, floorY);
    g.stroke();

    for (let i = -5; i <= 5; i++) {
      g.beginPath();
      g.moveTo(w * 0.5 + i * (w * 0.09), floorY);
      g.lineTo(w * 0.5 + i * (w * 0.22), h);
      g.stroke();
    }

    // 2. Overhead Security Spotlight Cone
    const lampX = compact ? w * 0.5 : w * 0.36;
    const beam = g.createLinearGradient(lampX, 0, lampX, h * 0.88);
    beam.addColorStop(0, pal.beam);
    beam.addColorStop(0.7, "rgba(20, 42, 46, 0.03)");
    beam.addColorStop(1, "rgba(0, 0, 0, 0)");
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(lampX - 24, 0);
    g.lineTo(lampX + 24, 0);
    g.lineTo(lampX + (compact ? 155 : 210), h * 0.92);
    g.lineTo(lampX - (compact ? 155 : 210), h * 0.92);
    g.closePath();
    g.fill();

    // Rotating alert sweep only when real/simulated vault alarm is active
    const isActiveAlarm = this.alarmState === "program-changed" || this.alarmState === "frozen" || this.alarmState === "unexplained-outflow";
    if (isActiveAlarm && !this.reducedMotion) {
      const sweep = Math.sin(this.time * 3.4) * 0.55;
      g.save();
      g.translate(w * 0.5, 16);
      g.rotate(sweep);
      const sg = g.createLinearGradient(0, 0, 0, h * 0.9);
      sg.addColorStop(0, pal.glow);
      sg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = sg;
      g.beginPath();
      g.moveTo(-10, 0);
      g.lineTo(10, 0);
      g.lineTo(110, h * 0.9);
      g.lineTo(-110, h * 0.9);
      g.closePath();
      g.fill();
      g.restore();
    }

    // Ceiling security beacon housing
    g.fillStyle = "#19242a";
    g.fillRect(w * 0.5 - 26, 0, 52, 10);
    const beaconPulse = isActiveAlarm ? 0.55 + 0.45 * Math.sin(this.time * 6) : 0.85;
    g.save();
    g.globalAlpha = beaconPulse;
    g.fillStyle = pal.lamp;
    g.shadowColor = pal.lamp;
    g.shadowBlur = isActiveAlarm ? 18 : 10;
    g.beginPath();
    g.arc(w * 0.5, 13, 5.5, 0, TWO_PI);
    g.fill();
    g.restore();

    // 3. Vault Door Geometry
    const doorCx = compact ? w * 0.34 : w * 0.35;
    const doorCy = compact ? h * 0.47 : h * 0.48;
    const doorR = Math.min(compact ? w * 0.25 : w * 0.21, h * 0.34);

    // Contact shadow on chamber floor
    const floorShadow = g.createRadialGradient(doorCx, floorY + 8, 8, doorCx, floorY + 8, doorR * 1.45);
    floorShadow.addColorStop(0, "rgba(0,0,0,0.65)");
    floorShadow.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = floorShadow;
    g.beginPath();
    g.ellipse(doorCx, floorY + 8, doorR * 1.3, 14, 0, 0, TWO_PI);
    g.fill();

    // Recessed armored steel bulkhead arch with rivets
    const archR = doorR * 1.28;
    const archGrad = g.createRadialGradient(doorCx, doorCy, doorR * 0.9, doorCx, doorCy, archR);
    archGrad.addColorStop(0, "rgba(4, 8, 10, 0.92)");
    archGrad.addColorStop(0.75, "rgba(18, 28, 34, 0.72)");
    archGrad.addColorStop(1, "rgba(6, 11, 14, 0)");
    g.fillStyle = archGrad;
    g.beginPath();
    g.arc(doorCx, doorCy, archR, 0, TWO_PI);
    g.fill();

    // Subtle bulkhead rivets around arch
    g.fillStyle = "rgba(175, 210, 215, 0.22)";
    for (let i = 0; i < 12; i++) {
      const ra = (i / 12) * TWO_PI;
      g.beginPath();
      g.arc(doorCx + Math.cos(ra) * (doorR * 1.19), doorCy + Math.sin(ra) * (doorR * 1.19), 2, 0, TWO_PI);
      g.fill();
    }

    // Outer reinforced casing frame
    const outerGrad = g.createLinearGradient(doorCx - doorR, doorCy - doorR, doorCx + doorR, doorCy + doorR);
    outerGrad.addColorStop(0, "#2d3d45");
    outerGrad.addColorStop(0.5, "#151f24");
    outerGrad.addColorStop(1, "#0b1114");
    g.fillStyle = outerGrad;
    g.beginPath();
    g.arc(doorCx, doorCy, doorR * 1.13, 0, TWO_PI);
    g.fill();
    g.strokeStyle = "rgba(180, 215, 220, 0.16)";
    g.lineWidth = 1.5;
    g.stroke();

    // 8 Heavy Steel Locking Bolts
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TWO_PI + Math.PI / 8;
      const r1 = doorR * 0.88;
      const r2 = doorR * (1.03 + 0.08 * this.boltExtend);
      g.save();
      g.translate(doorCx, doorCy);
      g.rotate(a);
      const bgBolt = g.createLinearGradient(r1, -5, r2, 5);
      bgBolt.addColorStop(0, "#50646e");
      bgBolt.addColorStop(0.5, "#8ca3ad");
      bgBolt.addColorStop(1, "#2a373e");
      g.fillStyle = bgBolt;
      g.beginPath();
      g.roundRect(r1, -4.5, r2 - r1, 9, 3);
      g.fill();
      g.restore();
    }

    // Glowing Status Ring
    g.save();
    g.strokeStyle = pal.accent;
    g.lineWidth = 3 + this.pulse * 2.5;
    g.shadowColor = pal.accent;
    g.shadowBlur = 14 + this.pulse * 12;
    g.beginPath();
    g.arc(doorCx, doorCy, doorR * 0.96, 0, TWO_PI);
    g.stroke();
    g.restore();

    // Main Brushed Steel Vault Door Disc
    const discGrad = g.createRadialGradient(doorCx - doorR * 0.28, doorCy - doorR * 0.28, doorR * 0.08, doorCx, doorCy, doorR * 0.94);
    discGrad.addColorStop(0, "#31434c");
    discGrad.addColorStop(0.55, "#1a252b");
    discGrad.addColorStop(1, "#0d1418");
    g.fillStyle = discGrad;
    g.beginPath();
    g.arc(doorCx, doorCy, doorR * 0.92, 0, TWO_PI);
    g.fill();

    // Precision Dial Ticks
    g.save();
    g.translate(doorCx, doorCy);
    g.rotate(this.dialAngle * 0.4);
    for (let i = 0; i < 36; i++) {
      const ang = (i / 36) * TWO_PI;
      const major = i % 3 === 0;
      g.strokeStyle = major ? "rgba(210, 235, 230, 0.45)" : "rgba(150, 185, 180, 0.18)";
      g.lineWidth = major ? 1.6 : 1;
      g.beginPath();
      g.moveTo(Math.cos(ang) * doorR * (major ? 0.66 : 0.72), Math.sin(ang) * doorR * (major ? 0.66 : 0.72));
      g.lineTo(Math.cos(ang) * doorR * 0.80, Math.sin(ang) * doorR * 0.80);
      g.stroke();
    }
    g.restore();

    // Vault Wheel Spokes
    g.save();
    g.translate(doorCx, doorCy);
    g.rotate(this.dialAngle);
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * TWO_PI;
      g.strokeStyle = "#8ea6b0";
      g.lineWidth = Math.max(4, doorR * 0.075);
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(Math.cos(ang) * doorR * 0.14, Math.sin(ang) * doorR * 0.14);
      g.lineTo(Math.cos(ang) * doorR * 0.56, Math.sin(ang) * doorR * 0.56);
      g.stroke();
    }
    // Outer wheel ring
    g.strokeStyle = "#9bb3bd";
    g.lineWidth = Math.max(5, doorR * 0.08);
    g.beginPath();
    g.arc(0, 0, doorR * 0.56, 0, TWO_PI);
    g.stroke();

    // Center hub
    const hubGrad = g.createRadialGradient(-4, -4, 2, 0, 0, doorR * 0.22);
    hubGrad.addColorStop(0, "#cfe0e6");
    hubGrad.addColorStop(0.5, "#4c626c");
    hubGrad.addColorStop(1, "#182328");
    g.fillStyle = hubGrad;
    g.beginPath();
    g.arc(0, 0, doorR * 0.22, 0, TWO_PI);
    g.fill();

    // Center status core dot
    g.fillStyle = pal.accent;
    g.shadowColor = pal.accent;
    g.shadowBlur = 10;
    g.beginPath();
    g.arc(0, 0, Math.max(4, doorR * 0.065), 0, TWO_PI);
    g.fill();
    g.restore();

    // 4. Luminous Glass USDC Reserve Chamber (Right side)
    const tankX = compact ? w * 0.67 : w * 0.66;
    const tankW = compact ? w * 0.25 : Math.min(185, w * 0.26);
    const tankTop = h * 0.17;
    const tankH = h * 0.60;

    // Chamber frame
    g.fillStyle = "rgba(8, 15, 19, 0.85)";
    g.strokeStyle = "rgba(155, 200, 195, 0.22)";
    g.lineWidth = 1.5;
    g.beginPath();
    g.roundRect(tankX, tankTop, tankW, tankH, 12);
    g.fill();
    g.stroke();

    // Liquid / Bar Fill proportional to balance
    const ratio = Math.max(0.03, Math.min(1, this.displayBalance / this.maxUsd));
    const fillH = (tankH - 12) * ratio;
    const fillY = tankTop + tankH - 6 - fillH;

    const liqGrad = g.createLinearGradient(0, fillY, 0, tankTop + tankH);
    if (isActiveAlarm) {
      liqGrad.addColorStop(0, "rgba(255, 120, 100, 0.85)");
      liqGrad.addColorStop(1, "rgba(160, 42, 48, 0.42)");
    } else if (this.alarmState === "network-unreachable") {
      liqGrad.addColorStop(0, "rgba(148, 175, 190, 0.62)");
      liqGrad.addColorStop(1, "rgba(72, 94, 108, 0.28)");
    } else {
      liqGrad.addColorStop(0, "rgba(46, 242, 160, 0.88)");
      liqGrad.addColorStop(0.55, "rgba(24, 168, 120, 0.55)");
      liqGrad.addColorStop(1, "rgba(12, 92, 72, 0.34)");
    }
    g.save();
    g.beginPath();
    g.roundRect(tankX + 6, fillY, tankW - 12, fillH, 8);
    g.fillStyle = liqGrad;
    g.fill();

    // Subtle horizontal reserve stack segments
    g.strokeStyle = "rgba(5, 12, 14, 0.38)";
    g.lineWidth = 1;
    for (let y = tankTop + tankH - 16; y > fillY + 4; y -= 12) {
      g.beginPath();
      g.moveTo(tankX + 8, y);
      g.lineTo(tankX + tankW - 8, y);
      g.stroke();
    }
    g.restore();

    // $6,504 Start Prize threshold dashed line with crisp non-overlapping badge
    const prizeRatio = this.startPrizeUsd / this.maxUsd;
    const prizeY = tankTop + tankH - 6 - (tankH - 12) * prizeRatio;
    g.save();
    g.strokeStyle = "#f2b33d";
    g.lineWidth = 1.6;
    g.setLineDash([5, 4]);
    g.beginPath();
    g.moveTo(tankX - 6, prizeY);
    g.lineTo(tankX + tankW + 6, prizeY);
    g.stroke();
    g.setLineDash([]);

    const startLabel = "$6,504 START";
    g.font = "700 12px ui-monospace, Menlo, Consolas, monospace";
    const labelW = g.measureText(startLabel).width + 14;
    const labelH = 22;
    const labelX = Math.max(tankX + 4, tankX + (tankW - labelW) / 2);
    const labelY = prizeY - labelH - 7;
    g.fillStyle = "rgba(8, 16, 20, 0.94)";
    g.strokeStyle = "rgba(242, 179, 61, 0.85)";
    g.lineWidth = 1.2;
    g.beginPath();
    g.roundRect(labelX, labelY, labelW, labelH, 6);
    g.fill();
    g.stroke();
    g.fillStyle = "#fcd34d";
    g.textAlign = "center";
    g.fillText(startLabel, labelX + labelW / 2, labelY + 15);
    g.restore();

    // Chamber top & bottom labels
    g.fillStyle = "#9ab2ac";
    g.font = "600 12px ui-monospace, Menlo, Consolas, monospace";
    g.textAlign = "left";
    g.fillText("USDC RESERVE", tankX + 2, tankTop - 10);

    const balStr = "$" + this.displayBalance.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    g.fillStyle = "#edf4f2";
    g.font = "700 " + (compact ? "13px" : "16px") + " ui-monospace, Menlo, Consolas, monospace";
    g.textAlign = "center";
    g.fillText(balStr, tankX + tankW / 2, tankTop + tankH + 22);

    // 5. Conduit Pipe & Animated Flow Particles between Door and Reserve Tank
    const pipeY = doorCy;
    const pipeStart = doorCx + doorR * 1.12;
    const pipeEnd = tankX;
    if (pipeEnd > pipeStart + 8) {
      g.strokeStyle = "rgba(120, 165, 165, 0.28)";
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(pipeStart, pipeY);
      g.lineTo(pipeEnd, pipeY);
      g.stroke();
    }

    for (const p of this.particles) {
      if (p.t < 0 || p.t > 1) continue;
      const px = p.dir === "in"
        ? pipeStart + (pipeEnd - pipeStart) * p.t
        : pipeEnd - (pipeEnd - pipeStart) * p.t;
      const py = pipeY + Math.sin(p.t * Math.PI) * p.spread * 0.35;
      const col = p.dir === "in" ? "#2ef2a0" : "#f5a538";
      g.save();
      g.globalAlpha = Math.sin(p.t * Math.PI);
      g.fillStyle = col;
      g.shadowColor = col;
      g.shadowBlur = 10;
      g.beginPath();
      g.arc(px, py, p.size, 0, TWO_PI);
      g.fill();
      g.restore();
    }

    // 6. Floating Spotlight Dust Motes
    if (!this.reducedMotion) {
      g.fillStyle = "rgba(215, 245, 235, 0.20)";
      for (const d of this.dust) {
        const dx = ((d.x + Math.sin(this.time * 0.3 + d.p) * 0.02) * w + w) % w;
        const dy = ((d.y - this.time * d.s) * h + h) % h;
        g.beginPath();
        g.arc(dx, dy, d.r, 0, TWO_PI);
        g.fill();
      }
    }

    // Subtle live telemetry wave along bottom floor
    g.save();
    g.strokeStyle = pal.accent;
    g.globalAlpha = 0.26;
    g.lineWidth = 1.2;
    g.beginPath();
    const waveY = h - 16;
    for (let x = 16; x < w - 16; x += 6) {
      const phase = (x * 0.045) - this.time * (this.reducedMotion ? 0 : 2.6);
      const amp = (this.pulse * 5 + 1.8) * Math.sin(phase) * Math.cos(phase * 0.35);
      if (x === 16) g.moveTo(x, waveY + amp);
      else g.lineTo(x, waveY + amp);
    }
    g.stroke();
    g.restore();

    // 7. Corner Status Plate
    g.fillStyle = "rgba(8, 14, 17, 0.82)";
    g.strokeStyle = pal.accent;
    g.lineWidth = 1;
    g.beginPath();
    g.roundRect(14, 14, this.simulated ? 186 : 118, 26, 6);
    g.fill();
    g.stroke();
    g.fillStyle = pal.accent;
    g.font = "700 10.5px ui-monospace, Menlo, Consolas, monospace";
    g.textAlign = "left";
    g.fillText(this.simulated ? ("TEST: " + pal.label) : ("STATUS: " + pal.label), 24, 30);

    g.restore();
  }
}

/**
 * High-DPI matched vault balance timeline chart for Time Replay.
 */
export function drawReplayChart(canvas, events, currentIndex) {
  if (!canvas || !events || events.length === 0) return;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(260, Math.round(rect.width || 680));
  const h = Math.max(150, Math.round(rect.height || 180));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext("2d");
  g.save();
  g.scale(dpr, dpr);

  // Reserve extra axis rows when measured labels would collide.
  g.font = "500 10px ui-monospace, Menlo, Consolas, monospace";
  const axisStart = "Dec 25 04:54 UTC";
  const lastRaw = events[events.length - 1].utc;
  const lastDate = "Dec " + lastRaw.slice(8, 10) + " " + lastRaw.slice(11, 16) + " UTC";
  const axisIndex = Math.max(0, Math.min(events.length - 1, currentIndex));
  const axisMovement = "Movement " + (axisIndex + 1) + " / " + events.length;
  const pad = { l: 54, r: 16, t: 18, b: 26 };
  const plotW = w - pad.l - pad.r;
  const startW = g.measureText(axisStart).width;
  const endW = g.measureText(lastDate).width;
  const movementW = g.measureText(axisMovement).width;
  const axisGap = 10;
  const startEnd = pad.l + startW;
  const endStart = w - pad.r - endW;
  const movementStart = pad.l + plotW / 2 - movementW / 2;
  const movementEnd = movementStart + movementW;
  const separateMovement = movementStart < startEnd + axisGap || movementEnd > endStart - axisGap;
  const separateDates = startEnd + axisGap > endStart;
  if (separateMovement || separateDates) pad.b = separateDates && separateMovement ? 58 : 42;
  const plotH = h - pad.t - pad.b;

  g.fillStyle = "#080e11";
  g.fillRect(0, 0, w, h);

  const values = events.map((e) => Number(e.balanceAfterUsd));
  const maxV = Math.max(9500, ...values) * 1.03;
  const minV = 0;

  const xOf = (i) => pad.l + (events.length > 1 ? (i / (events.length - 1)) * plotW : 0);
  const yOf = (v) => pad.t + plotH - ((v - minV) / (maxV - minV)) * plotH;

  // Horizontal grid lines
  g.font = "500 10px ui-monospace, Menlo, Consolas, monospace";
  for (const tick of [0, 3000, 6504, 9000]) {
    const y = yOf(tick);
    g.strokeStyle = tick === 6504 ? "rgba(242, 179, 61, 0.45)" : "rgba(140, 175, 170, 0.12)";
    g.lineWidth = 1;
    if (tick === 6504) g.setLineDash([4, 4]);
    g.beginPath();
    g.moveTo(pad.l, y);
    g.lineTo(w - pad.r, y);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = tick === 6504 ? "#f2b33d" : "#7e9691";
    g.textAlign = "right";
    g.fillText("$" + tick.toLocaleString("en-US"), pad.l - 6, y + 3);
  }

  // Area under balance curve up to currentIndex
  const safeIdx = Math.max(0, Math.min(events.length - 1, currentIndex));

  // Full faint background curve
  g.strokeStyle = "rgba(46, 242, 160, 0.25)";
  g.lineWidth = 1.5;
  g.beginPath();
  for (let i = 0; i < events.length; i++) {
    const x = xOf(i);
    const y = yOf(values[i]);
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();

  // Active scrubbed portion with glowing gradient fill
  const areaGrad = g.createLinearGradient(0, pad.t, 0, pad.t + plotH);
  areaGrad.addColorStop(0, "rgba(46, 242, 160, 0.32)");
  areaGrad.addColorStop(1, "rgba(46, 242, 160, 0.02)");
  g.fillStyle = areaGrad;
  g.beginPath();
  g.moveTo(xOf(0), pad.t + plotH);
  for (let i = 0; i <= safeIdx; i++) {
    g.lineTo(xOf(i), yOf(values[i]));
  }
  g.lineTo(xOf(safeIdx), pad.t + plotH);
  g.closePath();
  g.fill();

  g.strokeStyle = "#2ef2a0";
  g.lineWidth = 2.2;
  g.beginPath();
  for (let i = 0; i <= safeIdx; i++) {
    const x = xOf(i);
    const y = yOf(values[i]);
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();

  // Labelled milestone pins (Setup & Dec 26 +$2,000 Insurance)
  const setupIdx = Math.min(8, events.length - 1);
  if (setupIdx >= 0) {
    const sx = xOf(setupIdx);
    const sy = yOf(values[setupIdx]);
    g.fillStyle = "#7dd3fc";
    g.beginPath();
    g.arc(sx, sy, 3.5, 0, TWO_PI);
    g.fill();
  }
  const dec26Idx = events.findIndex((e) => e.utc.startsWith("2026-12-26T09:51:"));
  if (dec26Idx >= 0) {
    const mx = xOf(dec26Idx);
    const my = yOf(values[dec26Idx]);
    g.fillStyle = "#f2b33d";
    g.beginPath();
    g.arc(mx, my, 4, 0, TWO_PI);
    g.fill();
    g.fillStyle = "rgba(10, 18, 22, 0.88)";
    g.strokeStyle = "rgba(242, 179, 61, 0.55)";
    g.lineWidth = 1;
    const tagW = 110;
    const tagX = Math.min(w - pad.r - tagW, Math.max(pad.l + 4, mx + 8));
    const tagY = Math.max(pad.t + 2, my - 18);
    g.beginPath();
    g.roundRect(tagX, tagY, tagW, 18, 4);
    g.fill();
    g.stroke();
    g.fillStyle = "#f2b33d";
    g.font = "600 9.5px ui-monospace, Menlo, Consolas, monospace";
    g.textAlign = "left";
    g.fillText("Dec 26 +$2,000", tagX + 6, tagY + 12);
  }

  // Active Scrubber Vertical Guide + Scrubber Dot
  const cx = xOf(safeIdx);
  const cy = yOf(values[safeIdx]);
  g.strokeStyle = "rgba(237, 244, 242, 0.45)";
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(cx, pad.t);
  g.lineTo(cx, pad.t + plotH);
  g.stroke();

  g.fillStyle = "#edf4f2";
  g.shadowColor = "#2ef2a0";
  g.shadowBlur = 10;
  g.beginPath();
  g.arc(cx, cy, 4.5, 0, TWO_PI);
  g.fill();
  g.shadowBlur = 0;

  // Bottom axis labels
  g.font = "500 10px ui-monospace, Menlo, Consolas, monospace";
  g.fillStyle = "#7e9691";
  g.textAlign = "left";
  if (separateDates) {
    g.fillText(axisStart, pad.l, h - (separateMovement ? 39 : 23));
    g.textAlign = "right";
    g.fillText(lastDate, w - pad.r, h - (separateMovement ? 23 : 7));
  } else {
    g.fillText(axisStart, pad.l, h - (separateMovement ? 23 : 7));
    g.textAlign = "right";
    g.fillText(lastDate, w - pad.r, h - (separateMovement ? 23 : 7));
  }
  g.fillStyle = "#b4c8c2";
  g.textAlign = "center";
  g.fillText(axisMovement, pad.l + plotW / 2, h - 7);

  g.restore();
}

/**
 * Draw a shareable 1200x630 PNG result card for a completed Night Guard Shift.
 */
export function drawShiftCard({ shift, gradeInfo, vaultText }) {
  const c = document.createElement("canvas");
  c.width = 1200;
  c.height = 630;
  const g = c.getContext("2d");
  const mono = "ui-monospace, Menlo, Consolas, monospace";
  const sans = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

  const won = Boolean(shift.won);
  const accent = won ? "#2ef2a0" : "#ff5c6c";

  // Illuminated night vault backdrop (warm sunrise hint on win)
  const bg = g.createRadialGradient(980, 290, 30, 600, 315, 780);
  bg.addColorStop(0, won ? "#19332f" : "#2d151b");
  bg.addColorStop(0.55, "#0d1820");
  bg.addColorStop(1, "#060b0f");
  g.fillStyle = bg;
  g.fillRect(0, 0, 1200, 630);

  // Outer metallic frame
  g.strokeStyle = "#253e48";
  g.lineWidth = 2;
  g.strokeRect(24, 24, 1152, 582);

  // Right-side architectural steel vault door graphic (centered at x=980, outer r=150 -> left edge 830px, 86px clear of left column!)
  const vx = 980, vy = 290;
  g.save();
  g.beginPath(); g.arc(vx, vy, 150, 0, TWO_PI);
  g.fillStyle = "#12212a"; g.fill();
  g.strokeStyle = won ? "rgba(46, 242, 160, 0.42)" : "rgba(255, 92, 108, 0.45)";
  g.lineWidth = 4; g.stroke();

  g.beginPath(); g.arc(vx, vy, 124, 0, TWO_PI);
  g.fillStyle = "#1b2e3a"; g.fill();
  g.strokeStyle = "#486575"; g.lineWidth = 2.5; g.stroke();

  // Locking bolts around vault door perimeter
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TWO_PI;
    g.fillStyle = "#7a95a6";
    g.beginPath();
    g.arc(vx + Math.cos(a) * 136, vy + Math.sin(a) * 136, 6, 0, TWO_PI);
    g.fill();
  }

  // Vault handwheel spokes behind rank emblem
  g.strokeStyle = "rgba(137, 164, 181, 0.35)";
  g.lineWidth = 6;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 4;
    g.beginPath();
    g.moveTo(vx + Math.cos(a) * -106, vy + Math.sin(a) * -106);
    g.lineTo(vx + Math.cos(a) * 106, vy + Math.sin(a) * 106);
    g.stroke();
  }

  // Rank Emblem Circle
  g.fillStyle = won ? "rgba(11, 34, 29, 0.94)" : "rgba(42, 15, 21, 0.94)";
  g.strokeStyle = accent;
  g.lineWidth = 4.5;
  g.beginPath(); g.arc(vx, vy, 74, 0, TWO_PI); g.fill(); g.stroke();
  g.fillStyle = accent;
  g.font = "800 76px " + mono;
  g.textAlign = "center";
  g.fillText(gradeInfo.badge, vx, vy + 26);
  g.textAlign = "left";
  g.restore();

  // Left column strictly inside x = 62..744 (zero overlap with vault door at x >= 830!)
  g.fillStyle = accent;
  g.font = "700 16px " + mono;
  const cardHeader = shift.mode === "retrain"
    ? "PERCOLATOR WATCH · RETRAIN DRILL · LEVEL " + ((shift.retrainLevel || 0) + 1)
    : shift.mode === "daily"
    ? `PERCOLATOR WATCH · DAILY SHIFT · ${shift.dailyDate || "UTC"} UTC`
    : shift.overtime
      ? `PERCOLATOR WATCH · ENDLESS OVERTIME · ${shift.score} CLEARED`
      : (won ? "PERCOLATOR WATCH · NIGHT SHIFT SURVIVED" : "PERCOLATOR WATCH · SHIFT ENDED EARLY");
  g.fillText(cardHeader, 62, 76);

  g.fillStyle = "#f2faf7";
  g.font = "800 50px " + sans;
  g.fillText(gradeInfo.rank, 62, 138);

  // Word-wrap subtitle cleanly inside 680px width
  g.fillStyle = "#a8c0ba";
  g.font = "400 19px " + sans;
  const words = String(gradeInfo.note || "").split(" ");
  let line = "", ny = 174;
  for (const w of words) {
    const test = line ? line + " " + w : w;
    if (g.measureText(test).width > 680) {
      g.fillText(line, 62, ny);
      line = w;
      ny += 25;
    } else {
      line = test;
    }
  }
  if (line) g.fillText(line, 62, ny);

  // 4 Stat Tiles (each 160px wide, 14px gap -> ends cleanly at x = 744)
  const realHits = shift.results.filter((r) => !r.isChanged && r.correct).length;
  const realTot = shift.results.filter((r) => !r.isChanged).length;
  const chgHits = shift.results.filter((r) => r.isChanged && r.correct).length;
  const chgTot = shift.results.filter((r) => r.isChanged).length;

  const stats = [
    ["SCORE", shift.overtime ? `${shift.score} cleared` : `${shift.score} / ${shift.cases.length}`],
    ["BEST STREAK", String(shift.bestStreak)],
    ["TRUST LEFT", `${shift.trust}%`],
    ["REAL / DRILL", `${realHits}/${realTot} · ${chgHits}/${chgTot}`],
  ];

  stats.forEach(([label, val], idx) => {
    const sx = 62 + idx * 174;
    g.fillStyle = "rgba(12, 24, 30, 0.94)";
    g.strokeStyle = "#263f49";
    g.lineWidth = 1.5;
    g.beginPath(); g.roundRect(sx, 230, 160, 96, 10); g.fill(); g.stroke();
    g.fillStyle = "#8aa39d";
    g.font = "600 12px " + mono;
    g.fillText(label, sx + 12, 258);
    g.fillStyle = "#edf4f2";
    g.font = "700 24px " + mono;
    g.fillText(val, sx + 12, 302);
  });

  // Missed Clue Box (width 682 -> ends cleanly at x = 744)
  const missedText = shift.missedClues && shift.missedClues.length > 0
    ? shift.missedClues[0]
    : "None — spotless watch across all 12 deliveries";
  g.fillStyle = "rgba(12, 22, 27, 0.94)";
  g.strokeStyle = shift.missedClues.length > 0 ? "rgba(242, 179, 61, 0.55)" : "rgba(46, 242, 160, 0.45)";
  g.lineWidth = 1.5;
  g.beginPath(); g.roundRect(62, 348, 682, 74, 10); g.fill(); g.stroke();
  g.fillStyle = shift.missedClues.length > 0 ? "#f2b33d" : "#2ef2a0";
  g.font = "700 12px " + mono;
  g.fillText("MISSED CLUE", 78, 374);
  g.fillStyle = "#edf4f2";
  g.font = "600 18px " + sans;
  g.fillText(missedText.slice(0, 56), 78, 404);

  // Live vault balance (2 decimals, plain wording)
  const balNum = Number(String(vaultText || "8959.98").replace(/[^0-9.]/g, ""));
  const balClean = Number.isFinite(balNum)
    ? balNum.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "8,959.98";

  g.fillStyle = "#8aa39d";
  g.font = "600 14px " + mono;
  g.fillText("PUBLIC VAULT BALANCE", 62, 474);
  g.fillStyle = "#2ef2a0";
  g.font = "800 38px " + mono;
  g.fillText("$" + balClean + " USDC", 62, 520);

  g.fillStyle = "#d9ece7";
  g.font = "700 19px " + mono;
  g.fillText("beautyofhelin.github.io/percolator-watch", 62, 578);

  g.fillStyle = "#8aa39d";
  g.font = "500 14px " + mono;
  g.textAlign = "right";
  g.fillText(shift.timedMode ? "Timed Night Shift · Read-only" : "Untimed Night Shift · Read-only", 1138, 578);
  g.textAlign = "left";

  return c;
}
