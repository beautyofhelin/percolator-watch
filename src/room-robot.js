import * as THREE from "../vendor/three.module.min.js";

function drawRobotBadgeTexture(canvas, { label = "UNIT-01", readable = true, mode = "idle" } = {}) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = "#0b141c";
  ctx.fillRect(0, 0, w, h);

  const borderColor =
    mode === "suspicious" ? "#ef4444" :
    mode === "unknown" ? "#f59e0b" :
    mode === "normal" ? "#22c55e" :
    "#38bdf8";

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, w - 12, h - 12);

  // Header strip
  ctx.fillStyle = borderColor;
  ctx.fillRect(10, 10, w - 20, 32);
  ctx.fillStyle = "#061018";
  ctx.font = "800 18px ui-monospace, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("VAULT COURIER PASS", w / 2, 27);

  // Badge label or garbled static if unreadable
  ctx.fillStyle = readable ? "#f1f5f9" : "#f59e0b";
  ctx.font = "800 24px Inter, system-ui, sans-serif";
  const text = readable ? String(label || "DESK UNIT").slice(0, 18) : "### UNREADABLE ###";
  ctx.fillText(text, w / 2, 76);

  // Status line
  ctx.fillStyle = borderColor;
  ctx.font = "700 16px ui-monospace, Menlo, monospace";
  const statusTxt =
    mode === "normal" ? "CLEARED · PROCEED" :
    mode === "suspicious" ? "HALTED · GATE LOCK" :
    mode === "unknown" ? "STANDBY · HOLD" :
    "AWAITING CLEARANCE";
  ctx.fillText(statusTxt, w / 2, 112);
}

/**
 * Grounded industrial vault delivery robot that rides along the armored chute,
 * carries the cash bundles on its flatbed deck, displays a readable chest ID badge,
 * and physically reacts to Normal, Suspicious, Unknown, and revealed truth states.
 */
export function createDeliveryRobot(trayGroup, { steelDark, steelBright, brassMat }) {
  const disposables = [];
  const root = new THREE.Group();
  trayGroup.add(root);

  const chassisMat = new THREE.MeshStandardMaterial({ color: 0x243442, metalness: 0.72, roughness: 0.34 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x3b5063, metalness: 0.65, roughness: 0.38 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111820, metalness: 0.25, roughness: 0.85 });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.35,
    roughness: 0.2,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x22c55e,
    emissiveIntensity: 0.5,
    roughness: 0.25,
  });
  disposables.push(chassisMat, trimMat, wheelMat, visorMat, beaconMat);

  // Lower armored undercarriage sitting cleanly on the chute rollers
  const baseBody = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.62), chassisMat);
  baseBody.position.set(0, 0.055, 0);
  baseBody.castShadow = true;
  baseBody.receiveShadow = true;
  root.add(baseBody);

  // Front & rear rubberized steel bumpers
  for (const bz of [-0.32, 0.32]) {
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.055, 0.04), steelDark);
    bumper.position.set(0, 0.045, bz);
    root.add(bumper);
  }

  // Four grounded wheels tucked inside the chute guide rails (x = ±0.225)
  const wheels = [];
  const wheelGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.045, 14);
  const hubGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.052, 10);
  disposables.push(wheelGeo, hubGeo);
  for (const wx of [-0.225, 0.225]) {
    for (const wz of [-0.20, 0.20]) {
      const wg = new THREE.Group();
      wg.position.set(wx, 0.038, wz);
      const tire = new THREE.Mesh(wheelGeo, wheelMat);
      tire.rotation.z = Math.PI / 2;
      wg.add(tire);
      const hub = new THREE.Mesh(hubGeo, brassMat);
      hub.rotation.z = Math.PI / 2;
      wg.add(hub);
      root.add(wg);
      wheels.push(wg);
    }
  }

  // Rear vertical sensor mast & articulated head (sits behind the cash tray so cash stays completely visible!)
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.26, 0.09), steelBright);
  neck.position.set(0, 0.21, -0.25);
  neck.castShadow = true;
  root.add(neck);

  const shoulderBracket = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 0.11), brassMat);
  shoulderBracket.position.set(0, 0.14, -0.25);
  root.add(shoulderBracket);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.36, -0.24);
  root.add(headGroup);

  const headBox = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.13, 0.16), trimMat);
  headBox.castShadow = true;
  headGroup.add(headBox);

  const headCap = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.025, 0.14), steelDark);
  headCap.position.y = 0.072;
  headGroup.add(headCap);

  // Subtle horizontal optical sensor visor facing the guard
  const visorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.055, 0.02), steelDark);
  visorFrame.position.set(0, 0.005, 0.078);
  headGroup.add(visorFrame);

  const visorStrip = new THREE.Mesh(new THREE.BoxGeometry(0.185, 0.032, 0.015), visorMat);
  visorStrip.position.set(0, 0.005, 0.086);
  headGroup.add(visorStrip);

  // Top status beacon dome
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.03, 12), beaconMat);
  beacon.position.set(0, 0.095, 0);
  headGroup.add(beacon);

  // Front angled chest ID badge plate (visible on the robot facing the guard!)
  const badgeCanvas = document.createElement("canvas");
  badgeCanvas.width = 256;
  badgeCanvas.height = 144;
  drawRobotBadgeTexture(badgeCanvas, { label: "VAULT UNIT", readable: true, mode: "idle" });
  const badgeTex = new THREE.CanvasTexture(badgeCanvas);
  badgeTex.colorSpace = THREE.SRGBColorSpace;
  disposables.push(badgeTex);

  const badgePlateMat = new THREE.MeshStandardMaterial({
    map: badgeTex,
    emissive: 0x0f172a,
    emissiveMap: badgeTex,
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });
  disposables.push(badgePlateMat);

  const badgeHolder = new THREE.Group();
  badgeHolder.position.set(0, 0.105, 0.315);
  badgeHolder.rotation.x = -0.45; // Angled slightly upward toward the guard camera
  root.add(badgeHolder);

  const badgeBack = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.15, 0.02), steelDark);
  badgeHolder.add(badgeBack);

  const badgeFace = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.135), badgePlateMat);
  badgeFace.position.z = 0.012;
  badgeHolder.add(badgeFace);

  let mode = "idle"; // "idle" | "normal" | "suspicious" | "unknown"
  let currentLabel = "VAULT UNIT";
  let currentReadable = true;
  let lastZ = trayGroup.position.z;
  let time = 0;

  function setBadge({ label, readable = true } = {}) {
    currentLabel = label || "VAULT UNIT";
    currentReadable = readable !== false;
    drawRobotBadgeTexture(badgeCanvas, { label: currentLabel, readable: currentReadable, mode });
    badgeTex.needsUpdate = true;
  }

  function setMode(nextMode) {
    if (mode === nextMode) return;
    mode = nextMode || "idle";
    drawRobotBadgeTexture(badgeCanvas, { label: currentLabel, readable: currentReadable, mode });
    badgeTex.needsUpdate = true;
  }

  function update(dt, { blackoutMix = 0 } = {}) {
    time += dt;
    const zNow = trayGroup.position.z;
    const dz = zNow - lastZ;
    lastZ = zNow;

    // Spin grounded wheels proportionally to travel distance
    if (Math.abs(dz) > 0.0001) {
      const spin = dz / 0.046;
      for (const w of wheels) w.rotation.x += spin;
    }

    // Subtle mechanical reactions per verdict mode
    let targetPitch = 0;
    let targetYaw = Math.sin(time * 0.9) * 0.06;
    let targetHeadY = 0.36;

    if (mode === "normal") {
      visorMat.color.setHex(0x22c55e);
      visorMat.emissive.setHex(0x22c55e);
      visorMat.emissiveIntensity = 1.65;
      beaconMat.color.setHex(0x22c55e);
      beaconMat.emissive.setHex(0x22c55e);
      beaconMat.emissiveIntensity = 1.4;
      targetPitch = Math.sin(time * 4.5) * 0.07; // calm confirmation nod
      targetYaw = 0;
    } else if (mode === "suspicious") {
      visorMat.color.setHex(0xef4444);
      visorMat.emissive.setHex(0xef4444);
      const pulse = 1.4 + 1.1 * Math.abs(Math.sin(time * 7.5));
      visorMat.emissiveIntensity = pulse;
      beaconMat.color.setHex(0xef4444);
      beaconMat.emissive.setHex(0xef4444);
      beaconMat.emissiveIntensity = pulse * 1.1;
      targetPitch = 0.14; // locked-down halt posture
      targetYaw = Math.sin(time * 9.0) * 0.04;
    } else if (mode === "unknown") {
      visorMat.color.setHex(0xf59e0b);
      visorMat.emissive.setHex(0xf59e0b);
      visorMat.emissiveIntensity = 1.2 + 0.35 * Math.sin(time * 3.0);
      beaconMat.color.setHex(0xf59e0b);
      beaconMat.emissive.setHex(0xf59e0b);
      beaconMat.emissiveIntensity = 1.1;
      targetPitch = 0.18; // lowered standby under hold hood
      targetHeadY = 0.31;
      targetYaw = 0;
    } else {
      visorMat.color.setHex(0x38bdf8);
      visorMat.emissive.setHex(0x38bdf8);
      visorMat.emissiveIntensity = blackoutMix > 0.35 ? 1.7 : 1.15;
      beaconMat.color.setHex(0x38bdf8);
      beaconMat.emissive.setHex(0x38bdf8);
      beaconMat.emissiveIntensity = 0.45;
    }

    const k = Math.min(1, dt * 7);
    headGroup.rotation.x += (targetPitch - headGroup.rotation.x) * k;
    headGroup.rotation.y += (targetYaw - headGroup.rotation.y) * k;
    headGroup.position.y += (targetHeadY - headGroup.position.y) * k;
  }

  function dispose() {
    for (const d of disposables) {
      if (d && typeof d.dispose === "function") d.dispose();
    }
  }

  return { root, setBadge, setMode, update, dispose };
}
