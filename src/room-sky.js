import * as THREE from "../vendor/three.module.min.js";

// Procedural city skyline layout (deterministic)
const BUILDINGS = [
  { x: 0.01, w: 0.055, h: 0.42, lit: [0, 2, 5] },
  { x: 0.07, w: 0.042, h: 0.58, lit: [1, 3, 6, 8] },
  { x: 0.115, w: 0.068, h: 0.36, lit: [0, 4] },
  { x: 0.19, w: 0.048, h: 0.66, lit: [2, 4, 7, 9] },
  { x: 0.245, w: 0.055, h: 0.48, lit: [1, 5] },
  { x: 0.305, w: 0.044, h: 0.54, lit: [0, 3, 7] },
  { x: 0.355, w: 0.072, h: 0.39, lit: [2, 6] },
  { x: 0.435, w: 0.052, h: 0.72, lit: [1, 4, 8, 11] },
  { x: 0.495, w: 0.06, h: 0.45, lit: [0, 5] },
  { x: 0.56, w: 0.045, h: 0.34, lit: [2, 6] },
  { x: 0.612, w: 0.065, h: 0.36, lit: [1, 3] },
  { x: 0.685, w: 0.054, h: 0.68, lit: [0, 4, 8, 10] },
  { x: 0.745, w: 0.046, h: 0.52, lit: [2, 5] },
  { x: 0.798, w: 0.066, h: 0.44, lit: [1, 6] },
  { x: 0.87, w: 0.05, h: 0.61, lit: [0, 3, 7] },
  { x: 0.928, w: 0.062, h: 0.38, lit: [2, 4] },
];

const STARS = Array.from({ length: 68 }, (_, i) => ({
  x: ((i * 73 + 19) % 100) / 100,
  y: ((i * 41 + 7) % 58) / 100 + 0.04,
  r: (i % 3 === 0 ? 1.8 : 1.15),
  phase: i * 1.37,
}));

function lerp(a, b, t) {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

function mixRgb(c1, c2, t) {
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(lerp(c1[0], c2[0], k));
  const g = Math.round(lerp(c1[1], c2[1], k));
  const b = Math.round(lerp(c1[2], c2[2], k));
  return `rgb(${r},${g},${b})`;
}

function makeSoftBeamTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext("2d");
  // Horizontal bell curve * vertical fade -> completely feathered beam, zero polygon edges
  const img = ctx.createImageData(c.width, c.height);
  const d = img.data;
  for (let y = 0; y < c.height; y++) {
    const v = y / (c.height - 1); // 0 at top (window), 1 at bottom (floor)
    const vFade = Math.sin(Math.min(1, v * 1.15) * Math.PI * 0.5) * Math.pow(1 - v, 1.35);
    for (let x = 0; x < c.width; x++) {
      const u = (x / (c.width - 1)) * 2 - 1; // -1..1
      const hFade = Math.exp(-u * u * 4.5) * Math.max(0, 1 - Math.abs(u));
      const a = Math.max(0, Math.min(1, hFade * vFade * 0.72));
      const idx = (y * c.width + x) * 4;
      d[idx] = 255;
      d[idx + 1] = 216;
      d[idx + 2] = 148;
      d[idx + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function drawSkyBackdrop(ctx, w, h, { hour = 1, sunriseMix = 0, blackoutMix = 0, t = 0 } = {}) {
  // Base night progression across Hour 1 -> Hour 2 -> Hour 3
  const hFactor = Math.max(0, Math.min(1, (hour - 1) / 2));
  const nightTop = [lerp(8, 5, hFactor), lerp(18, 12, hFactor), lerp(38, 28, hFactor)];
  const nightMid = [lerp(16, 19, hFactor), lerp(32, 26, hFactor), lerp(58, 54, hFactor)];
  const nightBot = [lerp(28, 36, hFactor), lerp(48, 42, hFactor), lerp(76, 68, hFactor)];

  // Stormy darken on blackout
  const darkK = blackoutMix * 0.55;
  const baseTop = nightTop.map((v) => v * (1 - darkK));
  const baseMid = nightMid.map((v) => v * (1 - darkK));
  const baseBot = nightBot.map((v) => v * (1 - darkK));

  // Sunrise palette (deep indigo-violet zenith -> rich coral-amber mid -> glowing gold horizon)
  const dawnTop = [58, 48, 104];
  const dawnMid = [238, 116, 62];
  const dawnBot = [255, 214, 112];

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, mixRgb(baseTop, dawnTop, sunriseMix));
  grad.addColorStop(0.56, mixRgb(baseMid, dawnMid, sunriseMix));
  grad.addColorStop(1, mixRgb(baseBot, dawnBot, sunriseMix));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Stars (fade out cleanly as sunrise arrives)
  const starAlpha = Math.max(0, (1 - sunriseMix * 1.45) * (1 - blackoutMix * 0.5));
  if (starAlpha > 0.02) {
    for (const s of STARS) {
      const tw = 0.55 + 0.45 * Math.sin(t * 1.4 + s.phase);
      ctx.fillStyle = `rgba(226, 240, 255, ${(starAlpha * tw * 0.85).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Crescent moon drifting slowly across the sky during night hours
  if (sunriseMix < 0.75) {
    const moonAlpha = Math.max(0, (1 - sunriseMix * 1.5) * (1 - blackoutMix * 0.45));
    const mx = w * (0.76 - hFactor * 0.12);
    const my = h * (0.24 + hFactor * 0.06);
    ctx.save();
    ctx.globalAlpha = moonAlpha;
    const mGlow = ctx.createRadialGradient(mx, my, 4, mx, my, 38);
    mGlow.addColorStop(0, "rgba(219, 238, 255, 0.45)");
    mGlow.addColorStop(1, "rgba(219, 238, 255, 0)");
    ctx.fillStyle = mGlow;
    ctx.beginPath();
    ctx.arc(mx, my, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e6f1ff";
    ctx.beginPath();
    ctx.arc(mx, my, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = mixRgb(baseTop, dawnTop, sunriseMix);
    ctx.beginPath();
    ctx.arc(mx + 6, my - 3, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Rising sun disc & blazing golden glow dead-center in open Pane 4 (u=0.587, world x=+0.72 — visible on BOTH desktop & phone!)
  if (sunriseMix > 0.02) {
    const sunX = w * 0.587;
    const sunY = h * lerp(0.88, 0.44, sunriseMix);
    // Wide dramatic golden-amber atmospheric bloom
    const halo = ctx.createRadialGradient(sunX, sunY, 18, sunX, sunY, w * 0.46);
    halo.addColorStop(0, `rgba(255, 248, 200, ${(0.98 * sunriseMix).toFixed(3)})`);
    halo.addColorStop(0.16, `rgba(255, 190, 66, ${(0.88 * sunriseMix).toFixed(3)})`);
    halo.addColorStop(0.42, `rgba(244, 104, 34, ${(0.46 * sunriseMix).toFixed(3)})`);
    halo.addColorStop(1, "rgba(244, 104, 34, 0)");
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);

    // Unmistakable, crisp, aspect-corrected rising solar disc partly above the dark skyline
    const rx = 34 + sunriseMix * 18;
    const ry = rx * 1.32;
    ctx.save();
    ctx.translate(sunX, sunY);
    ctx.scale(1, ry / rx);
    const discGrad = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
    discGrad.addColorStop(0, "#ffffff");
    discGrad.addColorStop(0.50, "#fff29e");
    discGrad.addColorStop(0.82, "#ffaa22");
    discGrad.addColorStop(1, "#ff6a00");
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(255, 232, 148, ${Math.min(1, sunriseMix * 1.2).toFixed(3)})`;
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.restore();
  }

  // Soft horizon cloud streaks
  ctx.save();
  ctx.globalAlpha = 0.16 + sunriseMix * 0.22;
  ctx.fillStyle = sunriseMix > 0.3 ? "#ffd6a0" : "#6482a3";
  for (let i = 0; i < 4; i++) {
    const cx = ((i * 0.28 + t * 0.004) % 1.2 - 0.1) * w;
    const cy = h * (0.28 + (i % 3) * 0.14);
    ctx.beginPath();
    ctx.ellipse(cx, cy, 85 + i * 24, 9 + (i % 2) * 4, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Distant city skyline silhouette
  const bColor = mixRgb([10, 18, 28], [38, 24, 34], sunriseMix);
  for (const b of BUILDINGS) {
    const bx = Math.round(b.x * w);
    const bw = Math.round(b.w * w);
    const bh = Math.round(b.h * h * 0.68);
    const by = h - bh;
    ctx.fillStyle = bColor;
    ctx.fillRect(bx, by, bw, bh);

    // Subtle warm golden rim on top edge during sunrise
    if (sunriseMix > 0.15) {
      ctx.fillStyle = `rgba(255, 206, 128, ${(sunriseMix * 0.55).toFixed(3)})`;
      ctx.fillRect(bx, by, bw, 2.5);
    }

    // Lit city windows (dimmed during blackout & sunrise)
    const winAlpha = Math.max(0.08, (1 - sunriseMix * 0.72) * (1 - blackoutMix * 0.55));
    ctx.fillStyle = `rgba(255, 224, 152, ${winAlpha.toFixed(3)})`;
    const cols = Math.max(2, Math.floor(bw / 14));
    const rows = Math.max(2, Math.floor(bh / 18));
    for (const idx of b.lit) {
      const c = idx % cols;
      const r = Math.floor(idx / cols) % rows;
      ctx.fillRect(bx + 5 + c * 12, by + 8 + r * 15, 5, 7);
    }
  }
}

export function createRoomSkyWindow(scene, steelDark, steelBright) {
  const group = new THREE.Group();
  // High clerestory window mounted cleanly along the upper back wall above the vault arch
  group.position.set(0, 3.92, -3.34);
  scene.add(group);

  const winW = 8.4;
  const winH = 1.54;

  // Dynamic sky canvas texture
  const skyCanvas = document.createElement("canvas");
  skyCanvas.width = 1024;
  skyCanvas.height = 256;
  const skyCtx = skyCanvas.getContext("2d");
  drawSkyBackdrop(skyCtx, skyCanvas.width, skyCanvas.height, { hour: 1, sunriseMix: 0, blackoutMix: 0, t: 0 });

  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  const skyMat = new THREE.MeshBasicMaterial({ map: skyTex });
  const skyPane = new THREE.Mesh(new THREE.PlaneGeometry(winW - 0.16, winH - 0.14), skyMat);
  skyPane.position.z = -0.02;
  const windowFrame = new THREE.Group();
  group.add(windowFrame);
  windowFrame.add(skyPane);

  // Outer recessed steel frame & projecting sill
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.16, 0.14, 0.24), steelDark);
  topBar.position.set(0, winH / 2, 0.04);
  windowFrame.add(topBar);

  const sill = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.26, 0.14, 0.34), steelBright);
  sill.position.set(0, -winH / 2, 0.08);
  sill.receiveShadow = true;
  windowFrame.add(sill);

  for (const sx of [-winW / 2, winW / 2]) {
    const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.16, winH + 0.14, 0.24), steelDark);
    jamb.position.set(sx, 0, 0.04);
    windowFrame.add(jamb);
  }

  // Vertical architectural steel mullions
  for (const mx of [-2.8, -1.4, 0, 1.4, 2.8]) {
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.08, winH, 0.14), steelDark);
    mullion.position.set(mx, 0, 0.05);
    windowFrame.add(mullion);
  }
  // Horizontal transom bar
  const transom = new THREE.Mesh(new THREE.BoxGeometry(winW, 0.05, 0.1), steelDark);
  transom.position.set(0, 0.36, 0.04);
  windowFrame.add(transom);

  // Soft-feathered volumetric sunrise shafts streaming from the window into the room
  const beamTex = makeSoftBeamTexture();
  const beamMats = [];
  const beamConfigs = [
    { x: -1.25, rotZ: -0.32, w: 2.8, h: 6.8 },
    { x: 0.75, rotZ: -0.26, w: 3.4, h: 7.2 },
    { x: 2.35, rotZ: -0.20, w: 2.9, h: 6.6 },
  ];
  for (const bc of beamConfigs) {
    const bMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    beamMats.push(bMat);
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(bc.w, bc.h), bMat);
    beam.position.set(bc.x, -2.05, 1.55);
    beam.rotation.x = -0.38;
    beam.rotation.z = bc.rotZ;
    group.add(beam);
  }

  // Subtle window spill light (cool moon at night, blazing warm gold at sunrise)
  const windowSpill = new THREE.PointLight(0x8bb8e8, 2.4, 12, 1.5);
  windowSpill.position.set(0.8, -0.3, 0.9);
  group.add(windowSpill);

  // Warm golden directional sunlight pouring from Pane 4 onto the floor, walls, and guard desk
  const sunSpot = new THREE.SpotLight(0xffb84d, 0, 20, 0.85, 0.55, 1.0);
  sunSpot.position.set(0.75, 4.05, -2.55);
  sunSpot.target.position.set(-0.1, 0.85, 1.65);
  scene.add(sunSpot);
  scene.add(sunSpot.target);

  // Crisp, unmistakable golden window-light pools landing across the floor & desk top during sunrise
  const patchCanvas = document.createElement("canvas");
  patchCanvas.width = 256;
  patchCanvas.height = 256;
  const pctx = patchCanvas.getContext("2d");
  const pg = pctx.createRadialGradient(128, 128, 14, 128, 128, 124);
  pg.addColorStop(0, "rgba(255, 232, 148, 0.92)");
  pg.addColorStop(0.45, "rgba(255, 184, 72, 0.58)");
  pg.addColorStop(0.78, "rgba(245, 142, 42, 0.22)");
  pg.addColorStop(1, "rgba(245, 142, 42, 0)");
  pctx.fillStyle = pg;
  pctx.fillRect(0, 0, 256, 256);
  const patchTex = new THREE.CanvasTexture(patchCanvas);
  const patchMat = new THREE.MeshBasicMaterial({
    map: patchTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const floorSunPatch = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 4.2), patchMat);
  floorSunPatch.rotation.x = -Math.PI / 2;
  floorSunPatch.position.set(0.15, 0.03, 0.65);
  scene.add(floorSunPatch);

  const deskSunPatch = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 1.38), patchMat);
  deskSunPatch.rotation.x = -Math.PI / 2;
  deskSunPatch.position.set(0.05, 1.076, 2.40);
  scene.add(deskSunPatch);

  let lastDrawKey = "";
  let lastDrawTime = -99;

  function update(dt, { hour = 1, sunriseMix = 0, blackoutMix = 0, t = 0 } = {}) {
    const key = `${hour}|${sunriseMix.toFixed(2)}|${blackoutMix.toFixed(2)}`;
    if (key !== lastDrawKey || (t - lastDrawTime > 0.45)) {
      drawSkyBackdrop(skyCtx, skyCanvas.width, skyCanvas.height, { hour, sunriseMix, blackoutMix, t });
      skyTex.needsUpdate = true;
      lastDrawKey = key;
      lastDrawTime = t;
    }

    // Sunrise light shafts + warm golden directional sunlight landing on vault floor & desk
    const sunMix = Math.max(0, sunriseMix * (1 - blackoutMix));
    const shaftOpacity = Math.max(0, Math.min(0.72, sunMix * 0.68));
    for (let i = 0; i < beamMats.length; i++) {
      beamMats[i].opacity = shaftOpacity * (0.90 + 0.10 * Math.sin(t * 0.9 + i));
    }

    sunSpot.intensity = sunMix * 18.0;
    patchMat.opacity = sunMix * 0.94;
    floorSunPatch.visible = sunMix > 0.02;
    deskSunPatch.visible = sunMix > 0.02;

    if (sunMix > 0.04) {
      windowSpill.color.setHex(0xffb84d);
      windowSpill.intensity = 2.6 + sunMix * 28.0;
    } else {
      windowSpill.color.setHex(blackoutMix > 0.5 ? 0x26354d : 0x7aa8d8);
      windowSpill.intensity = Math.max(0.25, 2.4 * (1 - blackoutMix * 0.85));
    }
  }

  function dispose() {
    skyTex.dispose();
    beamTex.dispose();
    skyMat.dispose();
    for (const m of beamMats) m.dispose();
  }

  return { group, windowFrame, update, dispose };
}
