import * as THREE from "../vendor/three.module.min.js";

function drawRobotBadgeTexture(canvas, badgeName, mode) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const isSusp = mode === "suspicious";
  const isUnk = mode === "unknown";
  const isNorm = mode === "normal";

  // Dark satin chassis readout bezel
  ctx.fillStyle = "#081016";
  ctx.fillRect(0, 0, w, h);

  const accent = isSusp ? "#ef4444" : isUnk ? "#f59e0b" : isNorm ? "#34d399" : "#38bdf8";
  const statusTxt = isSusp ? "HALTED" : isUnk ? "ON HOLD" : isNorm ? "CLEARED" : "READY";

  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  ctx.strokeRect(7, 7, w - 14, h - 14);

  // Header strip
  ctx.fillStyle = accent;
  ctx.fillRect(14, 14, w - 28, 36);
  ctx.fillStyle = "#061016";
  ctx.font = "900 22px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("COURIER ID", w / 2, 32);

  // Readable badge name
  const label = (badgeName || "VAULT UNIT").toUpperCase();
  const shortLabel = label.length > 15 ? label.slice(0, 14) + "…" : label;
  ctx.fillStyle = "#f1f5f9";
  ctx.font = "800 32px system-ui, -apple-system, sans-serif";
  ctx.fillText(shortLabel, w / 2, 86);

  // Status pill
  ctx.fillStyle = isSusp ? "rgba(239,68,68,0.28)" : isUnk ? "rgba(245,158,11,0.28)" : isNorm ? "rgba(52,211,153,0.28)" : "rgba(56,189,248,0.22)";
  ctx.fillRect(36, 114, w - 72, 32);
  ctx.fillStyle = accent;
  ctx.font = "800 22px ui-monospace, monospace";
  ctx.fillText(statusTxt, w / 2, 130);
}

export function createDeliveryRobot(trayGroup, { steelDark, steelBright, brassMat }) {
  const disposables = [];
  const root = new THREE.Group();
  // Refined ~70% scale so the courier reads as a tasteful industrial vault unit, never a bulky toy
  root.scale.setScalar(0.72);
  trayGroup.add(root);

  // Dark satin graphite-slate palette with brushed gunmetal & subtle muted brass trim
  const satinBodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e2933,
    metalness: 0.70,
    roughness: 0.34,
  });
  const satinCowlMat = new THREE.MeshStandardMaterial({
    color: 0x2c3b48,
    metalness: 0.66,
    roughness: 0.30,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x10171d,
    metalness: 0.55,
    roughness: 0.52,
  });
  const mutedBrassMat = new THREE.MeshStandardMaterial({
    color: 0x9b7e46,
    metalness: 0.78,
    roughness: 0.32,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x0b1014,
    metalness: 0.15,
    roughness: 0.88,
  });
  const visorGlassMat = new THREE.MeshStandardMaterial({
    color: 0x050a0f,
    metalness: 0.92,
    roughness: 0.10,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.5,
    roughness: 0.15,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.1,
    roughness: 0.2,
  });
  disposables.push(satinBodyMat, satinCowlMat, darkTrimMat, mutedBrassMat, rubberMat, visorGlassMat, eyeMat, beaconMat);

  // === 1. LOW-PROFILE ROUNDED TRACK PODS & RECESSED WHEELS ===
  const wheels = [];
  const podCapGeo = new THREE.CapsuleGeometry(0.052, 0.34, 8, 14);
  const wheelGeo = new THREE.CylinderGeometry(0.044, 0.044, 0.058, 14);
  const hubGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.064, 10);
  disposables.push(podCapGeo, wheelGeo, hubGeo);

  for (const sx of [-1, 1]) {
    const pod = new THREE.Mesh(podCapGeo, rubberMat);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(sx * 0.21, 0.056, -0.02);
    pod.castShadow = true;
    root.add(pod);

    const fender = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.34, 12), satinBodyMat);
    fender.rotation.x = Math.PI / 2;
    fender.scale.set(1.25, 1, 0.72);
    fender.position.set(sx * 0.21, 0.095, -0.02);
    root.add(fender);

    for (const wz of [-0.14, 0.0, 0.14]) {
      const wg = new THREE.Group();
      wg.position.set(sx * 0.21, 0.048, wz - 0.02);
      const wMesh = new THREE.Mesh(wheelGeo, darkTrimMat);
      wMesh.rotation.z = Math.PI / 2;
      wg.add(wMesh);
      const hub = new THREE.Mesh(hubGeo, mutedBrassMat);
      hub.rotation.z = Math.PI / 2;
      wg.add(hub);
      root.add(wg);
      wheels.push(wg);
    }
  }

  // Smooth oval base deck bridging the tracks
  const baseDeck = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.22, 0.06, 20), satinBodyMat);
  baseDeck.scale.set(1.12, 1, 1.05);
  baseDeck.position.set(0, 0.10, -0.04);
  baseDeck.castShadow = true;
  root.add(baseDeck);

  // === 2. SCULPTED TAPERED UPPER BODY ===
  const bodyGroup = new THREE.Group();
  bodyGroup.position.set(0, 0.13, -0.10);
  root.add(bodyGroup);

  // Articulated waist column
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.10, 18), darkTrimMat);
  waist.position.set(0, 0.05, 0);
  bodyGroup.add(waist);

  const waistRing = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.012, 10, 24), mutedBrassMat);
  waistRing.rotation.x = Math.PI / 2;
  waistRing.position.set(0, 0.09, 0);
  bodyGroup.add(waistRing);

  // Rounded tapered torso shell (elliptical cylinder + smooth domed shoulder cowl)
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.15, 0.34, 24), satinBodyMat);
  torso.scale.set(1.15, 1, 0.78);
  torso.position.set(0, 0.26, 0);
  torso.castShadow = true;
  bodyGroup.add(torso);

  const shoulderCowl = new THREE.Mesh(new THREE.SphereGeometry(0.195, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), satinCowlMat);
  shoulderCowl.scale.set(1.14, 0.55, 0.78);
  shoulderCowl.position.set(0, 0.42, 0);
  shoulderCowl.castShadow = true;
  bodyGroup.add(shoulderCowl);

  // Collar ring
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.105, 0.075, 18), darkTrimMat);
  collar.position.set(0, 0.52, 0.01);
  bodyGroup.add(collar);

  // === 3. FLUSH CHEST ID DISPLAY (Readable at overview) ===
  const badgeCanvas = document.createElement("canvas");
  badgeCanvas.width = 360;
  badgeCanvas.height = 160;
  drawRobotBadgeTexture(badgeCanvas, "VAULT UNIT", "idle");
  const badgeTex = new THREE.CanvasTexture(badgeCanvas);
  badgeTex.colorSpace = THREE.SRGBColorSpace;
  badgeTex.anisotropy = 8;
  const badgeMat = new THREE.MeshStandardMaterial({
    map: badgeTex,
    emissive: 0xffffff,
    emissiveMap: badgeTex,
    emissiveIntensity: 0.78,
    roughness: 0.22,
    metalness: 0.1,
  });
  disposables.push(badgeTex, badgeMat);

  const badgeBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.21, 18, 1, false, -0.78, 1.56), darkTrimMat);
  badgeBezel.scale.set(1.16, 1, 0.84);
  badgeBezel.position.set(0, 0.27, 0.018);
  bodyGroup.add(badgeBezel);

  const badgeScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.145), badgeMat);
  badgeScreen.position.set(0, 0.275, 0.168);
  badgeScreen.rotation.x = -0.05;
  bodyGroup.add(badgeScreen);

  // === 4. SLEEK ARTICULATED CYLINDRICAL ARMS GRIPPING CASH ===
  const arms = [];
  for (const sx of [-1, 1]) {
    const armPivot = new THREE.Group();
    armPivot.position.set(sx * 0.235, 0.37, 0.02);
    bodyGroup.add(armPivot);

    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 12), mutedBrassMat);
    armPivot.add(shoulder);

    const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.14, 6, 12), satinCowlMat);
    upperArm.position.set(sx * 0.018, -0.10, 0.05);
    upperArm.rotation.x = -0.45;
    upperArm.castShadow = true;
    armPivot.add(upperArm);

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 10), darkTrimMat);
    elbow.position.set(sx * 0.022, -0.19, 0.11);
    armPivot.add(elbow);

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.17, 6, 12), satinBodyMat);
    forearm.position.set(sx * 0.01, -0.20, 0.22);
    forearm.rotation.x = Math.PI / 2 - 0.10;
    forearm.castShadow = true;
    armPivot.add(forearm);

    const clamp = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.06, 6, 10), steelBright);
    clamp.rotation.x = Math.PI / 2;
    clamp.position.set(sx * -0.008, -0.205, 0.33);
    armPivot.add(clamp);

    arms.push({ pivot: armPivot, sx });
  }

  // === 5. SCULPTED ROUNDED OPTICAL SENSOR POD HEAD ===
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.59, 0.015);
  bodyGroup.add(headGroup);

  // Sleek horizontal capsule visor shell (no blocky rectangle!)
  const headShell = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.17, 10, 18), satinCowlMat);
  headShell.rotation.z = Math.PI / 2;
  headShell.scale.set(1, 1, 0.92);
  headShell.castShadow = true;
  headGroup.add(headShell);

  // Recessed dark glass optical band
  const visorBand = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.14, 8, 16), visorGlassMat);
  visorBand.rotation.z = Math.PI / 2;
  visorBand.scale.set(1, 0.72, 0.65);
  visorBand.position.set(0, 0.0, 0.066);
  headGroup.add(visorBand);

  // Glowing horizontal optical strip & central lens
  const eyeBar = new THREE.Mesh(new THREE.CapsuleGeometry(0.013, 0.13, 6, 12), eyeMat);
  eyeBar.rotation.z = Math.PI / 2;
  eyeBar.position.set(0, 0.0, 0.102);
  headGroup.add(eyeBar);

  const eyeLens = new THREE.Mesh(new THREE.SphereGeometry(0.024, 14, 10), eyeMat);
  eyeLens.scale.set(1.15, 0.85, 0.5);
  eyeLens.position.set(0, 0.0, 0.106);
  headGroup.add(eyeLens);

  // Low-profile top status ring beacon
  const beaconRing = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.010, 8, 20), beaconMat);
  beaconRing.rotation.x = Math.PI / 2;
  beaconRing.position.set(0, 0.086, 0);
  headGroup.add(beaconRing);

  const beaconCap = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), beaconMat);
  beaconCap.position.set(0, 0.082, 0);
  headGroup.add(beaconCap);

  let mode = "idle";
  let lastBadge = "VAULT UNIT";
  let modeTimer = 0;
  let animTime = 0;

  function setMode(nextMode) {
    const m = nextMode || "idle";
    if (m !== mode) {
      mode = m;
      modeTimer = 0;
      drawRobotBadgeTexture(badgeCanvas, lastBadge, mode);
      badgeTex.needsUpdate = true;
    }
  }

  function setBadge(name) {
    const clean = name || "VAULT UNIT";
    if (clean !== lastBadge) {
      lastBadge = clean;
      drawRobotBadgeTexture(badgeCanvas, lastBadge, mode);
      badgeTex.needsUpdate = true;
    }
  }

  function update(dt, optsOrElapsed = {}, maybeSpeed = 0) {
    const safeDt = Math.max(0, Math.min(0.1, Number(dt) || 0.016));
    modeTimer += safeDt;
    animTime += safeDt;
    const elapsed = typeof optsOrElapsed === "number" && Number.isFinite(optsOrElapsed) ? optsOrElapsed : animTime;
    const travelSpeed = typeof optsOrElapsed === "object" && optsOrElapsed && Number.isFinite(optsOrElapsed.travelSpeed)
      ? optsOrElapsed.travelSpeed
      : (Number.isFinite(maybeSpeed) ? maybeSpeed : 0);

    const spin = travelSpeed * safeDt * 8.5;
    if (Math.abs(spin) > 0.0001) {
      for (const w of wheels) w.rotation.x += spin;
    }

    if (mode === "suspicious") {
      const flash = 0.5 + 0.5 * Math.sin(elapsed * 12);
      eyeMat.color.setHex(0xff3b4d);
      eyeMat.emissive.setHex(0xef4444);
      eyeMat.emissiveIntensity = 1.6 + flash * 1.4;
      beaconMat.color.setHex(0xff3b4d);
      beaconMat.emissive.setHex(0xdc2626);
      beaconMat.emissiveIntensity = 1.3 + flash * 1.8;

      bodyGroup.position.y = 0.105;
      headGroup.rotation.x = 0.42;
      headGroup.rotation.y = Math.sin(elapsed * 7) * 0.18;
      headGroup.rotation.z = 0;
      for (const a of arms) a.pivot.rotation.x = 0.14;
    } else if (mode === "unknown") {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4.0);
      eyeMat.color.setHex(0xfbbf24);
      eyeMat.emissive.setHex(0xd97706);
      eyeMat.emissiveIntensity = 1.2 + pulse * 0.9;
      beaconMat.color.setHex(0xfbbf24);
      beaconMat.emissive.setHex(0xd97706);
      beaconMat.emissiveIntensity = 1.0 + pulse * 1.0;

      bodyGroup.position.y = 0.125 + Math.sin(elapsed * 2.2) * 0.008;
      headGroup.rotation.x = 0.12;
      headGroup.rotation.y = Math.sin(elapsed * 1.4) * 0.24;
      headGroup.rotation.z = 0.20;
      for (const a of arms) a.pivot.rotation.x = 0.05;
    } else if (mode === "normal") {
      eyeMat.color.setHex(0x34d399);
      eyeMat.emissive.setHex(0x10b981);
      eyeMat.emissiveIntensity = 1.85;
      beaconMat.color.setHex(0x34d399);
      beaconMat.emissive.setHex(0x10b981);
      beaconMat.emissiveIntensity = 1.25;

      const nod = Math.sin(Math.min(modeTimer * 5.0, Math.PI)) * 0.20;
      bodyGroup.position.y = 0.13 + Math.sin(elapsed * 4.5) * 0.008;
      headGroup.rotation.x = nod;
      headGroup.rotation.y = 0;
      headGroup.rotation.z = 0;
      for (const a of arms) a.pivot.rotation.x = -0.05;
    } else {
      const breath = Math.sin(elapsed * 2.6);
      const scan = Math.sin(elapsed * 1.15) * 0.18;
      eyeMat.color.setHex(0x38bdf8);
      eyeMat.emissive.setHex(0x0284c7);
      eyeMat.emissiveIntensity = 1.35 + breath * 0.25;
      beaconMat.color.setHex(0x38bdf8);
      beaconMat.emissive.setHex(0x0284c7);
      beaconMat.emissiveIntensity = 0.85 + breath * 0.25;

      bodyGroup.position.y = 0.13 + breath * 0.010;
      headGroup.rotation.x = breath * 0.04;
      headGroup.rotation.y = scan;
      headGroup.rotation.z = Math.sin(elapsed * 0.85) * 0.03;
      for (const a of arms) a.pivot.rotation.x = breath * 0.035;
    }
  }

  function dispose() {
    for (const d of disposables) {
      if (d && typeof d.dispose === "function") d.dispose();
    }
  }

  return { group: root, setMode, setBadge, update, dispose };
}
