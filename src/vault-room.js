// Real 3D Architectural Vault Room for Percolator Watch (Night Guard).
// Built with locally vendored Three.js + automatic architectural 2D Canvas fallback
// when WebGL is disabled or context is lost.
// Features: render-on-demand, auto quality scaling for phones/software WebGL,
// animated vault door, size-scaled rolling cash trays, close-up camera inspection,
// physical glass reserve & balance scale, badge scanner laser, chain log monitor,
// rotating alarm beacon, and direct 3D raycast picking + bounded drag look.

import * as THREE from "../vendor/three.module.min.js";
import { STATIONS } from "./guard.js";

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

function drawReceiptTexture(ctx, w, h, c, inspected) {
  ctx.fillStyle = "#f8f6ef";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#c9c2b0";
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  ctx.fillStyle = "#16222b";
  ctx.fillRect(20, 22, w - 40, 62);
  ctx.fillStyle = "#ecfdf5";
  ctx.font = "800 30px ui-monospace, Menlo, monospace";
  ctx.fillText("RECEIPT", 38, 64);

  if (!c || !inspected) {
    ctx.fillStyle = "#1e293b";
    ctx.font = "800 38px system-ui, sans-serif";
    ctx.fillText("SLIP READY", 36, 210);
    ctx.fillStyle = "#b45309";
    ctx.fillRect(36, 240, w - 72, 10);
    ctx.fillStyle = "#475569";
    ctx.font = "700 28px system-ui, sans-serif";
    ctx.fillText("Tap to read", 36, 300);
    return;
  }

  ctx.fillStyle = "#0f172a";
  ctx.font = "800 24px system-ui, sans-serif";
  ctx.fillText(c.movementRole || c.headline, 30, 122);

  const rows = [
    ["BEFORE", c.beforeText, "#1e293b"],
    ["CHANGE", c.deltaText, c.direction === "in" ? "#047857" : "#b45309"],
    ["AFTER", c.afterText, "#0f172a"],
  ];
  let y = 178;
  for (const [label, val, col] of rows) {
    ctx.fillStyle = "#1e293b";
    ctx.font = "800 24px ui-monospace, Menlo, monospace";
    ctx.fillText(label, 30, y);
    ctx.fillStyle = col;
    ctx.font = "800 38px ui-monospace, Menlo, monospace";
    ctx.fillText(val, 30, y + 42);
    y += 96;
  }
}

function drawBadgeTexture(ctx, w, h, c, inspected) {
  ctx.fillStyle = "#0f1c24";
  ctx.fillRect(0, 0, w, h);

  const accent = !inspected ? "#38bdf8" : (!c?.badgeReadable ? "#f59e0b" : c?.badgeApproved ? "#2dd4bf" : "#f87171");
  ctx.fillStyle = "#192a36";
  ctx.fillRect(12, 12, w - 24, h - 24);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(12, 12, w - 24, h - 24);

  ctx.fillStyle = !inspected ? "#1e3a52" : (!c?.badgeReadable ? "#78350f" : c?.badgeApproved ? "#065f46" : "#7f1d1d");
  ctx.fillRect(16, 16, w - 32, 56);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 26px ui-monospace, Menlo, monospace";
  ctx.fillText("BADGE SCAN", 32, 53);

  if (!c || !inspected) {
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "800 40px system-ui, sans-serif";
    ctx.fillText("BADGE", 32, 148);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 26px system-ui, sans-serif";
    ctx.fillText("Tap to scan", 32, 198);
    return;
  }

  ctx.fillStyle = "#ffffff";
  ctx.font = "800 34px system-ui, sans-serif";
  ctx.fillText(c.badgeName || "Unreadable", 32, 134);

  const statusText = !c.badgeReadable
    ? "CANNOT READ"
    : c.badgeApproved ? "ON GUEST LIST" : "NOT ON GUEST LIST";
  ctx.fillStyle = !c.badgeReadable ? "#fde68a" : c.badgeApproved ? "#6ee7b7" : "#fecaca";
  ctx.font = "800 24px ui-monospace, Menlo, monospace";
  ctx.fillText(statusText, 32, 186);
}

function drawScaleTexture(ctx, w, h, c, inspected) {
  ctx.fillStyle = "#0c1820";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = "#7dd3fc";
  ctx.font = "800 24px ui-monospace, Menlo, monospace";
  ctx.fillText("TANK SCALE", 24, 44);

  if (!c || !inspected) {
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "800 42px system-ui, sans-serif";
    ctx.fillText("SCALE", 24, 134);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 26px system-ui, sans-serif";
    ctx.fillText("Tap to weigh", 24, 186);
    return;
  }

  ctx.fillStyle = "#ecfdf5";
  ctx.font = "800 42px ui-monospace, Menlo, monospace";
  ctx.fillText(c.scaleText || "", 24, 108);

  const lockBad = c.vaultFrozen;
  const sealBad = !c.sealIntact;

  ctx.fillStyle = lockBad ? "#7f1d1d" : "#064e3b";
  ctx.fillRect(22, 128, w - 44, 48);
  ctx.fillStyle = lockBad ? "#fecaca" : "#6ee7b7";
  ctx.font = "800 23px ui-monospace, Menlo, monospace";
  ctx.fillText(lockBad ? "DOOR: FROZEN" : "DOOR: OPEN", 34, 160);

  ctx.fillStyle = sealBad ? "#7f1d1d" : "#064e3b";
  ctx.fillRect(22, 186, w - 44, 48);
  ctx.fillStyle = sealBad ? "#fecaca" : "#6ee7b7";
  ctx.font = "800 23px ui-monospace, Menlo, monospace";
  ctx.fillText(sealBad ? "CODE: UNLOCKED" : "CODE: SEALED", 34, 218);
}

function drawMonitorTexture(ctx, w, h, c, inspected) {
  ctx.fillStyle = "#0a171f";
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = inspected && c && !c.monitorAvailable ? "#f59e0b" : "#2dd4bf";
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = "#5eead4";
  ctx.font = "800 26px ui-monospace, Menlo, monospace";
  ctx.fillText("CHAIN LOG", 26, 48);

  if (!c || !inspected) {
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "800 44px system-ui, sans-serif";
    ctx.fillText("CHAIN LOG", 26, 152);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 28px system-ui, sans-serif";
    ctx.fillText("Tap to check", 26, 204);
    return;
  }

  if (!c.monitorAvailable) {
    ctx.fillStyle = "#fbbf24";
    ctx.font = "800 38px ui-monospace, Menlo, monospace";
    ctx.fillText("OFFLINE", 26, 146);
    ctx.fillStyle = "#fde68a";
    ctx.font = "700 24px system-ui, sans-serif";
    ctx.fillText("Log missing", 26, 198);
    return;
  }

  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 24px ui-monospace, Menlo, monospace";
  ctx.fillText(c.monitorTimeLabel || "", 26, 102);

  ctx.fillStyle = "#fcd34d";
  ctx.font = "800 24px ui-monospace, Menlo, monospace";
  ctx.fillText(c.monitorPrevLabel || "", 26, 158);

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "700 22px ui-monospace, Menlo, monospace";
  ctx.fillText(c.monitorGapLabel || "", 26, 212);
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
    this.trayZ = -2.2;
    this.trayTargetZ = 0.25;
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
    const hemi = new THREE.HemisphereLight(0xb5e2ee, 0x2a3d4a, 1.38);
    scene.add(hemi);
    this.hemiLight = hemi;

    const frontFill = new THREE.DirectionalLight(0xcbe8f5, 0.95);
    frontFill.position.set(-3.2, 4.2, 5.8);
    scene.add(frontFill);
    this.frontFillLight = frontFill;

    const sunriseLight = new THREE.DirectionalLight(0xffcf77, 0);
    sunriseLight.position.set(4.5, 5.2, 3.8);
    scene.add(sunriseLight);
    this.sunriseLight = sunriseLight;

    // Hour 3 Blackout Flashlight SpotLight + visible soft volumetric cone
    const flashlight = new THREE.SpotLight(0xfff5dc, 0, 22, 0.36, 0.75, 1.15);
    flashlight.position.set(0, 2.3, 5.8);
    flashlight.target.position.set(0, 1.35, 0);
    scene.add(flashlight, flashlight.target);
    this.flashlight = flashlight;

    const coneGeo = new THREE.ConeGeometry(1.55, 6.2, 24, 1, true);
    coneGeo.translate(0, -3.1, 0);
    coneGeo.rotateX(-Math.PI / 2);
    this.flashConeMat = new THREE.MeshBasicMaterial({
      color: 0xfff3d1,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.flashCone = new THREE.Mesh(coneGeo, this.flashConeMat);
    this.flashCone.visible = false;
    scene.add(this.flashCone);

    const overhead = new THREE.SpotLight(0xe6faf5, 44, 24, Math.PI * 0.4, 0.45, 1.25);
    overhead.position.set(0, 6.2, 1.5);
    overhead.target.position.set(0, 1.0, -1.6);
    overhead.castShadow = true;
    overhead.shadow.mapSize.set(1024, 1024);
    overhead.shadow.bias = -0.0005;
    scene.add(overhead, overhead.target);
    this.overheadLight = overhead;

    // Warm desk lamp light
    const deskLamp = new THREE.PointLight(0xffdca8, 12.5, 11, 1.4);
    deskLamp.position.set(-0.3, 2.2, 3.1);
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
    const alarmGroup = new THREE.Group();
    alarmGroup.position.set(0, 3.88, -2.95);
    scene.add(alarmGroup);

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

    // === 4. ROLLING CASH TRAY CART (Moves in & out by movement size) ===
    this.trayGroup = new THREE.Group();
    this.trayGroup.position.set(0, 0.04, -2.0);
    scene.add(this.trayGroup);

    const cartDeck = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.12, 1.05), steelDark);
    cartDeck.position.y = 0.16;
    cartDeck.castShadow = true;
    cartDeck.receiveShadow = true;
    this.trayGroup.add(cartDeck);

    // Cart wheels
    for (const wx of [-0.55, 0.55]) {
      for (const wz of [-0.36, 0.36]) {
        const wMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 14), steelBright);
        wMesh.rotation.z = Math.PI / 2;
        wMesh.position.set(wx, 0.1, wz);
        this.trayGroup.add(wMesh);
      }
    }

    // Cash bundle stack container (rebuilt by size tier)
    this.cashStacks = new THREE.Group();
    this.cashStacks.position.y = 0.22;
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
    this.receiptGroup.position.set(0.72, 1.04, 0.05);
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
    this.receiptCanvas.width = 384;
    this.receiptCanvas.height = 480;
    this.receiptTex = new THREE.CanvasTexture(this.receiptCanvas);
    this.receiptTex.colorSpace = THREE.SRGBColorSpace;
    const paperMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.68, 0.84),
      new THREE.MeshStandardMaterial({ map: this.receiptTex, roughness: 0.75 })
    );
    paperMesh.rotation.x = -Math.PI / 2;
    paperMesh.position.set(0, 0.022, 0.02);
    this.receiptGroup.add(paperMesh);

    const receiptHit = new THREE.Mesh(
      new THREE.BoxGeometry(1.05, 0.45, 1.15),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    receiptHit.position.set(0, 0.16, 0);
    this.receiptGroup.add(receiptHit);
    registerPick(STATIONS.RECEIPT, receiptHit);
    addHalo(STATIONS.RECEIPT, deskGroup, 0.58, 0.72, 1.036, 0.05);

    // === STATION B: BADGE SCANNER (Left-center of desk) ===
    this.badgeGroup = new THREE.Group();
    this.badgeGroup.position.set(-0.92, 1.04, 0.02);
    this.badgeGroup.rotation.y = 0.22;
    deskGroup.add(this.badgeGroup);

    const scannerBody = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.16, 0.76), steelDark);
    scannerBody.position.y = 0.08;
    scannerBody.castShadow = true;
    this.badgeGroup.add(scannerBody);

    this.badgeCanvas = document.createElement("canvas");
    this.badgeCanvas.width = 384;
    this.badgeCanvas.height = 256;
    this.badgeTex = new THREE.CanvasTexture(this.badgeCanvas);
    this.badgeTex.colorSpace = THREE.SRGBColorSpace;
    const badgeCard = new THREE.Mesh(
      new THREE.PlaneGeometry(0.76, 0.5),
      new THREE.MeshBasicMaterial({ map: this.badgeTex })
    );
    badgeCard.rotation.x = -Math.PI / 2 + 0.22;
    badgeCard.position.set(0, 0.22, -0.02);
    this.badgeGroup.add(badgeCard);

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
    this.scaleCanvas.width = 384;
    this.scaleCanvas.height = 256;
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
    this.monitorCanvas.width = 448;
    this.monitorCanvas.height = 288;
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

    this._redrawAllTextures();
    this._updateCameraPreset();
  }

  _rebuildCashBundles(tier) {
    if (!this.cashStacks) return;
    while (this.cashStacks.children.length > 0) {
      this.cashStacks.remove(this.cashStacks.children[0]);
    }
    const counts = [1, 3, 6, 12][Math.max(0, Math.min(3, tier))] || 3;
    const geo = new THREE.BoxGeometry(0.32, 0.12, 0.18);
    const bandGeo = new THREE.BoxGeometry(0.08, 0.126, 0.186);

    for (let i = 0; i < counts; i++) {
      const col = i % 3;
      const row = Math.floor(i / 3) % 2;
      const layer = Math.floor(i / 6);
      const bundle = new THREE.Mesh(geo, this.cashBundleMat);
      bundle.position.set((col - 1) * 0.36, 0.06 + layer * 0.13, (row - 0.5) * 0.24);
      bundle.castShadow = true;
      const band = new THREE.Mesh(bandGeo, this.cashBandMat);
      bundle.add(band);
      this.cashStacks.add(bundle);
    }
  }

  _redrawAllTextures() {
    if (this.rendererMode !== "webgl") return;
    const c = this.caseObj;

    const rCtx = this.receiptCanvas.getContext("2d");
    if (rCtx) drawReceiptTexture(rCtx, this.receiptCanvas.width, this.receiptCanvas.height, c, this.inspected.has(STATIONS.RECEIPT));
    this.receiptTex.needsUpdate = true;

    const bCtx = this.badgeCanvas.getContext("2d");
    if (bCtx) drawBadgeTexture(bCtx, this.badgeCanvas.width, this.badgeCanvas.height, c, this.inspected.has(STATIONS.BADGE));
    this.badgeTex.needsUpdate = true;

    const sCtx = this.scaleCanvas.getContext("2d");
    if (sCtx) drawScaleTexture(sCtx, this.scaleCanvas.width, this.scaleCanvas.height, c, this.inspected.has(STATIONS.SCALE));
    this.scaleTex.needsUpdate = true;

    const mCtx = this.monitorCanvas.getContext("2d");
    if (mCtx) drawMonitorTexture(mCtx, this.monitorCanvas.width, this.monitorCanvas.height, c, this.inspected.has(STATIONS.MONITOR));
    this.monitorTex.needsUpdate = true;

    // Update glass reserve liquid level proportional to balance
    if (this.liquidMesh && c) {
      const ratio = Math.max(0.18, Math.min(0.95, (c.scaleUsd || 8000) / 11000));
      const h = 2.15 * ratio;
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

  _updateCameraPreset() {
    const aspect = this.width / Math.max(1, this.height);
    const isPortrait = aspect < 0.85;
    const isWide = aspect > 1.75;

    if (this.camera) {
      this.camera.fov = isPortrait ? 52 : isWide ? 40 : 44;
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }

    // Compact portrait layout: pull desk & side stations in so vault + 4 stations fill the vertical phone frame cleanly
    const deskZ = isPortrait ? 1.85 : 2.55;
    if (this.deskGroup) this.deskGroup.position.z = deskZ;
    const sideX = isPortrait ? 1.56 : 2.55;
    if (this.monitorGroup && this.scaleGroup) {
      this.monitorGroup.position.x = -sideX;
      this.scaleGroup.position.x = sideX;
    }

    const st = this.selectedStation;
    if (st === STATIONS.RECEIPT) {
      // Generous top margin so "RECEIPT" header is never cropped on any screen size
      this.camTargetPos.set(0.74, 2.34, deskZ + (isPortrait ? 1.48 : 1.18));
      this.camTargetLook.set(0.72, 1.24, deskZ - 0.04);
      this.flashTarget.set(0.72, 1.22, deskZ);
    } else if (st === STATIONS.BADGE) {
      this.camTargetPos.set(-0.94, 2.18, deskZ + (isPortrait ? 1.45 : 1.12));
      this.camTargetLook.set(-0.92, 1.22, deskZ - 0.02);
      this.flashTarget.set(-0.92, 1.22, deskZ);
    } else if (st === STATIONS.SCALE) {
      this.camTargetPos.set(sideX - (isPortrait ? 0.65 : 0.85), 1.56, isPortrait ? 3.25 : 2.55);
      this.camTargetLook.set(sideX - 0.1, 1.05, -0.68);
      this.flashTarget.set(sideX - 0.1, 1.05, -0.68);
    } else if (st === STATIONS.MONITOR) {
      this.camTargetPos.set(-sideX + (isPortrait ? 0.65 : 0.9), 2.08, isPortrait ? 2.65 : 1.72);
      this.camTargetLook.set(-sideX, 2.05, -1.15);
      this.flashTarget.set(-sideX, 2.05, -1.05);
    } else {
      // Overview framing: fills portrait phone cleanly without dead ceiling or blank floor
      this.camTargetPos.set(0, isPortrait ? 2.46 : 2.58, isPortrait ? 6.55 : 6.18);
      this.camTargetLook.set(0, isPortrait ? 1.46 : 1.38, isPortrait ? -0.45 : -0.55);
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

      // Door opens wide for delivery; cart rolls IN for deposits, OUT for withdrawals
      this.doorTargetAngle = -0.82;
      if (caseObj.direction === "in") {
        this.trayZ = 1.35;
        this.trayTargetZ = -1.65;
      } else {
        this.trayZ = -2.35;
        this.trayTargetZ = 0.45;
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
    this.selectedStation = null;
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

  setLightingMode(mode) {
    this.lightingMode = mode || "normal";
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
      this._ro = new ResizeObserver(() => this._resize());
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

    // Rolling cash tray
    if (Math.abs(this.trayZ - this.trayTargetZ) > 0.005) {
      this.trayZ += (this.trayTargetZ - this.trayZ) * (instant ? 1 : Math.min(1, dt * 3.2));
      moving = true;
    }
    if (this.trayGroup) this.trayGroup.position.z = this.trayZ;

    // Receipt lift when focused
    const targetLift = this.selectedStation === STATIONS.RECEIPT ? 1 : 0;
    if (Math.abs(this.receiptLift - targetLift) > 0.005) {
      this.receiptLift += (targetLift - this.receiptLift) * k;
      moving = true;
    }
    if (this.receiptGroup) {
      this.receiptGroup.position.y = 1.04 + this.receiptLift * 0.22;
      this.receiptGroup.rotation.x = this.receiptLift * 0.44;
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
    if (this.hemiLight) {
      this.hemiLight.intensity = 1.38 * (1 - b * 0.97) + s * 0.65;
      this.hemiLight.color.setHex(s > 0.25 ? 0xffe4a8 : 0xb5e2ee);
    }
    if (this.frontFillLight) this.frontFillLight.intensity = 0.95 * (1 - b);
    if (this.overheadLight) this.overheadLight.intensity = 44 * (1 - b);
    if (this.deskLampLight) this.deskLampLight.intensity = 12.5 * (1 - b);
    if (this.sunriseLight) this.sunriseLight.intensity = s * 2.4;
    if (this.vaultRimLight) {
      if (b > 0.35) {
        this.vaultRimLight.color.setHex(0x991b1b);
        this.vaultRimLight.intensity = 2.2;
        this.vaultRimLight.position.set(0, 3.25, -2.35);
      } else {
        this.vaultRimLight.color.setHex(0x34d399);
        this.vaultRimLight.intensity = 10.0;
        this.vaultRimLight.position.set(0, 2.3, -2.5);
      }
    }
    if (this.liquidMat) {
      this.liquidMat.emissiveIntensity = 0.85 * (1 - b * 0.65);
    }
    if (this.flashlight && this.camera) {
      this.flashlight.intensity = b * 54;
      const fx = this.camera.position.x + 0.18;
      const fy = this.camera.position.y - 0.18;
      const fz = this.camera.position.z - 0.22;
      this.flashlight.position.set(fx, fy, fz);
      if (this.flashCurrent.distanceTo(this.flashTarget) > 0.01) {
        this.flashCurrent.lerp(this.flashTarget, instant ? 1 : Math.min(1, dt * 11));
        moving = true;
      }
      this.flashlight.target.position.copy(this.flashCurrent);
      this.flashlight.target.updateMatrixWorld();

      if (this.flashCone && this.flashConeMat) {
        this.flashCone.visible = b > 0.05;
        this.flashConeMat.opacity = b * 0.095;
        this.flashCone.position.set(fx, fy, fz);
        this.flashCone.lookAt(this.flashCurrent);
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
    if (this.scaleScreenMat) {
      const kS = beamBright(sideXNow, 0.9, -0.95);
      this.scaleScreenMat.color.setRGB(kS, kS, kS);
    }
    if (this.monScreenMat) {
      const kM = beamBright(-sideXNow, 2.05, -1.15);
      this.monScreenMat.color.setRGB(kM, kM, kM);
    }

    // Alarm lamp & arch glow
    if (this.alarmDomeMat && this.alarmLight && this.archGlowMat) {
      if (this.alarmMode === "alarm") {
        const pulse = 0.5 + 0.5 * Math.sin(t * 10);
        this.alarmDomeMat.color.setHex(0xef4444);
        this.alarmDomeMat.emissive.setHex(0xef4444);
        this.alarmDomeMat.emissiveIntensity = 1.0 + pulse * 2.2;
        this.alarmLight.color.setHex(0xef4444);
        this.alarmLight.intensity = 4 + pulse * 10;
        this.archGlowMat.color.setHex(0xef4444);
        this.archGlowMat.emissive.setHex(0xef4444);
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
    const vx = w * 0.5;
    const vy = h * 0.42;

    const bg = ctx.createRadialGradient(vx, vy * 0.55, 20, vx, vy, Math.max(w, h) * 0.72);
    bg.addColorStop(0, "#152b34");
    bg.addColorStop(0.55, "#0d1a22");
    bg.addColorStop(1, "#060c10");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = "rgba(255,255,255,0.025)";
    for (let x = 0; x < w; x += 22) ctx.fillRect(x, 0, 8, h * 0.66);

    const floorY = h * 0.64;
    const floorG = ctx.createLinearGradient(0, floorY, 0, h);
    floorG.addColorStop(0, "#111b22");
    floorG.addColorStop(1, "#090f14");
    ctx.fillStyle = floorG;
    ctx.fillRect(0, floorY, w, h - floorY);

    ctx.strokeStyle = "rgba(94, 234, 212, 0.16)";
    ctx.lineWidth = 2;
    for (const rx of [-0.055, 0.055]) {
      ctx.beginPath();
      ctx.moveTo(vx + w * rx, floorY);
      ctx.lineTo(vx + w * rx * 2.4, h * 0.85);
      ctx.stroke();
    }

    const r = Math.min(w, h) * 0.19;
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

    ctx.beginPath();
    ctx.arc(vx, vy - r * 1.36, 10, Math.PI, 0);
    ctx.fillStyle = this.alarmMode === "alarm" ? "#ef4444" : "#10b981";
    ctx.fill();

    const trayW = 86;
    const trayH = 26;
    ctx.fillStyle = "#1f2e38";
    ctx.fillRect(vx - trayW / 2, floorY - 6, trayW, trayH);
    const bundles = [1, 2, 3, 4][this.traySizeTier] || 2;
    for (let i = 0; i < bundles; i++) {
      ctx.fillStyle = "#16a34a";
      ctx.fillRect(vx - trayW / 2 + 8 + i * 18, floorY - 14, 15, 11);
      ctx.fillStyle = "#eab308";
      ctx.fillRect(vx - trayW / 2 + 13 + i * 18, floorY - 14, 4, 11);
    }

    ctx.fillStyle = "#16222b";
    ctx.fillRect(w * 0.06, h * 0.7, w * 0.88, h * 0.28);
    ctx.fillStyle = "#334e68";
    ctx.fillRect(w * 0.06, h * 0.7, w * 0.88, 3);

    const pad = Math.max(12, w * 0.03);
    const cardW = Math.min(220, Math.max(132, w * 0.24));
    const cardH = Math.min(138, Math.max(92, h * 0.3));

    const boxes = {
      [STATIONS.MONITOR]: { x: pad, y: h * 0.14, w: cardW, h: cardH },
      [STATIONS.SCALE]:   { x: w - cardW - pad, y: h * 0.12, w: cardW, h: cardH + 22 },
      [STATIONS.BADGE]:   { x: w * 0.12, y: h * 0.73, w: cardW, h: h * 0.22 },
      [STATIONS.RECEIPT]: { x: w * 0.88 - cardW, y: h * 0.73, w: cardW, h: h * 0.22 },
    };
    this.hitBoxes2d = boxes;

    const focus = new Set(c?.focusStations || []);
    const drawPanel = (st, b, title, line1, line2, isGlass = false, isPaper = false) => {
      const isInsp = this.inspected.has(st);
      const isSel = this.selectedStation === st;
      const isFoc = focus.has(st) && !isInsp;

      ctx.save();
      ctx.fillStyle = isPaper ? "#ece9df" : isGlass ? "#0b2228" : "#0b161e";
      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, 10);
      ctx.fill();

      if (isGlass) {
        const fillH = Math.max(18, (b.h - 24) * 0.62);
        ctx.fillStyle = c?.vaultFrozen && isInsp ? "rgba(239,68,68,0.4)" : "rgba(16,185,129,0.38)";
        ctx.fillRect(b.x + 8, b.y + b.h - fillH - 8, b.w - 16, fillH);
      }

      ctx.strokeStyle = isSel ? "#2ef2a0" : isInsp ? "#10b981" : isFoc ? "#f59e0b" : "#335266";
      ctx.lineWidth = isSel ? 3 : 2;
      ctx.stroke();

      ctx.fillStyle = isPaper ? "#162028" : "#6ee7b7";
      ctx.font = "700 12px ui-monospace, Menlo, monospace";
      ctx.fillText(title, b.x + 12, b.y + 22);

      ctx.fillStyle = isPaper ? "#111827" : "#f1f5f9";
      ctx.font = "700 13px system-ui, sans-serif";
      ctx.fillText(line1, b.x + 12, b.y + 44);

      ctx.fillStyle = isPaper ? "#475569" : "#94a3b8";
      ctx.font = "600 12px system-ui, sans-serif";
      ctx.fillText(line2, b.x + 12, b.y + 64);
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
      this.inspected.has(STATIONS.SCALE) ? (c?.vaultFrozen ? "LOCK FROZEN" : "Lock Open") : "Tap to weigh & check lock",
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
      const darkGrad = ctx.createRadialGradient(fx, fy, 45, fx, fy, Math.max(w, h) * 0.48);
      darkGrad.addColorStop(0, "rgba(255, 244, 214, 0.08)");
      darkGrad.addColorStop(0.55, "rgba(18, 6, 8, 0.58)");
      darkGrad.addColorStop(1, "rgba(8, 2, 4, 0.84)");
      ctx.fillStyle = darkGrad;
      ctx.fillRect(0, 0, w, h);
    } else if (this.lightingMode === "sunrise") {
      const sunGrad = ctx.createLinearGradient(0, 0, w, h);
      sunGrad.addColorStop(0, "rgba(255, 208, 120, 0.24)");
      sunGrad.addColorStop(1, "rgba(16, 185, 129, 0.08)");
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.fillStyle = "rgba(8, 16, 22, 0.88)";
    ctx.beginPath();
    ctx.roundRect(vx - 72, 8, 144, 24, 6);
    ctx.fill();
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 12px ui-monospace, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.fillText("2D VAULT VIEW", vx, 24);
    ctx.textAlign = "start";
  }
}


// ==================== REAL 3D HERO VAULT CHAMBER (FIRST SCREEN) ====================
export class HeroVault3D {
  constructor(canvas) {
    this.canvas = canvas;
    if (canvas) canvas.__heroVault3D = this;
    this.balanceUsd = 8959.98;
    this.startPrizeUsd = 6504;
    this.alarmSeverity = "ok"; // "ok" | "warn" | "alarm"
    this.rendererMode = "webgl";
    this.rendererInfo = "uninitialized";
    this.width = 560;
    this.height = 360;
    this.running = false;
    this.visible = true;
    this.rafId = null;
    this.t0 = performance.now();

    this._onResize = this._onResize.bind(this);
    this._onVisibility = this._onVisibility.bind(this);
    this._onContextLost = this._onContextLost.bind(this);
    this._frame = this._frame.bind(this);

    this._init();
    window.addEventListener("resize", this._onResize);
    document.addEventListener("visibilitychange", this._onVisibility);
    if (canvas) canvas.addEventListener("webglcontextlost", this._onContextLost, false);
    if (typeof ResizeObserver !== "undefined" && canvas) {
      this._ro = new ResizeObserver(() => this._onResize());
      this._ro.observe(canvas);
    }
    if (typeof IntersectionObserver !== "undefined" && canvas) {
      this._io = new IntersectionObserver((entries) => {
        this.visible = entries[0] ? entries[0].isIntersecting : true;
        if (this.visible && this.running && !this.rafId) this._schedule();
      }, { threshold: 0.02 });
      this._io.observe(canvas);
    }
  }

  _init() {
    const force2d = typeof window !== "undefined" && Boolean(window.__FORCE_2D_FALLBACK__);
    if (!force2d) {
      try {
        const renderer = new THREE.WebGLRenderer({
          canvas: this.canvas, antialias: true, alpha: false, powerPreference: "high-performance",
        });
        const gl = renderer.getContext();
        if (gl && !gl.isContextLost()) {
          this.renderer = renderer;
          this.renderer.outputColorSpace = THREE.SRGBColorSpace;
          this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
          this.renderer.toneMappingExposure = 1.44;
          const dbg = gl.getExtension("WEBGL_debug_renderer_info");
          this.rendererInfo = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "WebGL";
          this.rendererMode = "webgl";
          this._build();
          this._onResize();
          return;
        }
      } catch (_e) {}
    }
    this._activate2D();
  }

  _activate2D() {
    if (this.renderer) { try { this.renderer.dispose(); } catch (_e) {} this.renderer = null; }
    this.rendererMode = "2d";
    this.rendererInfo = "Hero 2D fallback";
    this.ctx2d = this.canvas.getContext("2d");
    this._onResize();
  }

  _onContextLost(e) {
    e.preventDefault();
    this._activate2D();
  }

  _build() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f1c24);
    scene.fog = new THREE.FogExp2(0x0f1c24, 0.036);
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(42, 16 / 10, 0.1, 35);

    const { bumpTex, floorTex, wallTex } = createProceduralTextures();

    scene.add(new THREE.HemisphereLight(0xb8e4f0, 0x263846, 1.35));
    const key = new THREE.DirectionalLight(0xe6faf5, 1.3);
    key.position.set(-2.5, 4.5, 5.2);
    scene.add(key);

    this.rimLight = new THREE.PointLight(0x2dd4bf, 11, 12, 1.4);
    this.rimLight.position.set(0, 2.2, -1.8);
    scene.add(this.rimLight);

    const steelDark = new THREE.MeshStandardMaterial({ color: 0x354b59, metalness: 0.76, roughness: 0.34, bumpMap: bumpTex, bumpScale: 0.015 });
    const steelBright = new THREE.MeshStandardMaterial({ color: 0x89a4b5, metalness: 0.82, roughness: 0.24 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xc59746, metalness: 0.85, roughness: 0.28 });

    // Room shell
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.72, metalness: 0.15 }));
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(12, 6.5), new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.78, metalness: 0.18 }));
    backWall.position.set(0, 3.25, -2.6);
    scene.add(backWall);

    // Inviting half-open vault door (left-center)
    const arch = new THREE.Group();
    arch.position.set(-0.65, 1.75, -2.35);
    scene.add(arch);

    arch.add(new THREE.Mesh(new THREE.TorusGeometry(1.52, 0.2, 14, 42), steelDark));
    const recess = new THREE.Mesh(
      new THREE.CylinderGeometry(1.38, 1.38, 0.9, 32),
      new THREE.MeshStandardMaterial({ color: 0x0a1f24, emissive: 0x063029, emissiveIntensity: 0.8 })
    );
    recess.rotation.x = Math.PI / 2;
    recess.position.z = -0.35;
    arch.add(recess);

    this.archRingMat = new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 1.5 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.036, 10, 42), this.archRingMat);
    ring.position.z = 0.14;
    arch.add(ring);

    const doorPivot = new THREE.Group();
    doorPivot.position.set(-1.35, 0, 0.12);
    doorPivot.rotation.y = -0.62; // Invitingly ajar!
    arch.add(doorPivot);

    const disk = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.35, 0.24, 32), steelDark);
    disk.rotation.x = Math.PI / 2;
    disk.position.x = 1.35;
    doorPivot.add(disk);

    this.wheel = new THREE.Group();
    this.wheel.position.set(1.35, 0, 0.2);
    doorPivot.add(this.wheel);
    this.wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.05, 10, 28), steelBright));
    for (let i = 0; i < 4; i++) {
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.04, 8), steelBright);
      sp.rotation.z = (i * Math.PI) / 4;
      this.wheel.add(sp);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.14, 16), brassMat);
    hub.rotation.x = Math.PI / 2;
    this.wheel.add(hub);

    // Alarm beacon above vault arch
    this.alarmDomeMat = new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 1.4 });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), this.alarmDomeMat);
    dome.position.set(-0.65, 3.62, -2.15);
    scene.add(dome);

    // Cash bundle cart on floor rails
    const cart = new THREE.Group();
    cart.position.set(-0.65, 0.14, -0.35);
    scene.add(cart);
    cart.add(new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.85), steelDark));
    const cashMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, emissive: 0x064e3b, emissiveIntensity: 0.4 });
    for (let i = 0; i < 6; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.16), cashMat);
      b.position.set(((i % 3) - 1) * 0.32, 0.12, (Math.floor(i / 3) - 0.5) * 0.24);
      cart.add(b);
    }

    // Live USDC Glass Reserve Cylinder (right)
    const tankGroup = new THREE.Group();
    tankGroup.position.set(1.75, 0, -1.05);
    scene.add(tankGroup);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.94, 0.36, 24), steelDark);
    base.position.y = 0.18;
    tankGroup.add(base);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.055, 10, 28), brassMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.38;
    tankGroup.add(collar);

    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.66, 0.66, 2.25, 24, 1, true),
      new THREE.MeshPhysicalMaterial({ color: 0xa7f3d0, transparent: true, opacity: 0.24, roughness: 0.1, side: THREE.DoubleSide })
    );
    glass.position.y = 1.52;
    tankGroup.add(glass);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.14, 24), steelBright);
    cap.position.y = 2.7;
    tankGroup.add(cap);

    this.liquidMat = new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x059669, emissiveIntensity: 0.95, transparent: true, opacity: 0.85 });
    this.liquidMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 1.0, 20), this.liquidMat);
    tankGroup.add(this.liquidMesh);

    // Start-prize golden threshold ring around glass tank
    const prizeRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.024, 10, 28),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b })
    );
    prizeRing.rotation.x = Math.PI / 2;
    prizeRing.position.y = 0.4 + 2.05 * (this.startPrizeUsd / 11000);
    tankGroup.add(prizeRing);

    this._syncLiquid();
  }

  _syncLiquid() {
    if (!this.liquidMesh) return;
    const ratio = Math.max(0.16, Math.min(0.95, this.balanceUsd / 11000));
    const h = 2.05 * ratio;
    this.liquidMesh.scale.y = h;
    this.liquidMesh.position.y = 0.4 + h / 2;
  }

  setBalance(usd) {
    const n = Number(usd);
    if (Number.isFinite(n) && n >= 0) {
      this.balanceUsd = n;
      this._syncLiquid();
      if (this.rendererMode === "2d") this._render2D();
    }
  }

  setAlarmState(severity) {
    this.alarmSeverity = severity || "ok";
    const col = this.alarmSeverity === "alarm" ? 0xef4444 : this.alarmSeverity === "warn" ? 0xf59e0b : 0x10b981;
    if (this.archRingMat) { this.archRingMat.color.setHex(col); this.archRingMat.emissive.setHex(col); }
    if (this.alarmDomeMat) { this.alarmDomeMat.color.setHex(col); this.alarmDomeMat.emissive.setHex(col); }
    if (this.rimLight) this.rimLight.color.setHex(col);
    if (this.rendererMode === "2d") this._render2D();
  }

  pulseFlow() {}
  render() { this._onResize(); }

  start() {
    this.running = true;
    this._schedule();
  }

  stop() {
    this.running = false;
    if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = null; }
  }

  _schedule() {
    if (!this.running || !this.visible || document.hidden || this.rafId) return;
    this.rafId = requestAnimationFrame(this._frame);
  }

  _onVisibility() {
    if (document.hidden) {
      if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = null; }
    } else if (this.running) {
      this._schedule();
    }
  }

  _onResize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(220, Math.round(rect.width || this.canvas.clientWidth || 520));
    const h = Math.max(160, Math.round(rect.height || this.canvas.clientHeight || 320));
    this.width = w;
    this.height = h;
    const dpr = Math.min(window.devicePixelRatio || 1, w <= 600 ? 1.5 : 2);
    if (this.rendererMode === "webgl" && this.renderer) {
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.render(this.scene, this.camera);
    } else if (this.ctx2d) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
      this._render2D();
    }
  }

  _frame(now) {
    this.rafId = null;
    if (!this.running || !this.visible || document.hidden) return;
    const t = (now - this.t0) * 0.001;
    const reduced = reducedMotionPreferred();

    if (this.rendererMode === "webgl" && this.renderer) {
      const driftX = reduced ? 0 : Math.sin(t * 0.35) * 0.38;
      const driftY = reduced ? 0 : Math.cos(t * 0.25) * 0.1;
      this.camera.position.set(0.15 + driftX, 2.05 + driftY, 4.95);
      this.camera.lookAt(0.25, 1.48, -1.4);
      if (this.wheel && !reduced) this.wheel.rotation.z = Math.sin(t * 0.4) * 0.18;
      this.renderer.render(this.scene, this.camera);
    } else {
      this._render2D();
    }
    if (!reduced) this._schedule();
  }

  _render2D() {
    const ctx = this.ctx2d;
    if (!ctx) return;
    const w = this.width, h = this.height;
    const bg = ctx.createRadialGradient(w * 0.4, h * 0.35, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.7);
    bg.addColorStop(0, "#19303b");
    bg.addColorStop(1, "#091116");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const accent = this.alarmSeverity === "alarm" ? "#ef4444" : this.alarmSeverity === "warn" ? "#f59e0b" : "#10b981";
    const r = Math.min(w, h) * 0.28;
    ctx.beginPath(); ctx.arc(w * 0.38, h * 0.5, r, 0, Math.PI * 2);
    ctx.fillStyle = "#1b2b36"; ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 4; ctx.stroke();

    const tx = w * 0.72, tw = w * 0.18, th = h * 0.62, ty = h * 0.19;
    ctx.fillStyle = "#0b2228"; ctx.fillRect(tx, ty, tw, th);
    const fillH = th * Math.max(0.16, Math.min(0.95, this.balanceUsd / 11000));
    ctx.fillStyle = "rgba(16,185,129,0.55)"; ctx.fillRect(tx + 4, ty + th - fillH, tw - 8, fillH);
    ctx.strokeStyle = "#64748b"; ctx.lineWidth = 2; ctx.strokeRect(tx, ty, tw, th);
  }
}
