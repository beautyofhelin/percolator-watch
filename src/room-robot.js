import * as THREE from "../vendor/three.module.min.js";

function drawRobotBadgeTexture(canvas, { label = "VAULT UNIT", readable = true, mode = "idle" } = {}) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;

  ctx.fillStyle = "#081018";
  ctx.fillRect(0, 0, w, h);

  const accent =
    mode === "suspicious" ? "#ef4444" :
    mode === "unknown" ? "#f59e0b" :
    mode === "normal" ? "#22c55e" :
    "#38bdf8";

  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  // Bright top ID bar
  ctx.fillStyle = accent;
  ctx.fillRect(14, 14, w - 28, 42);
  ctx.fillStyle = "#040b12";
  ctx.font = "900 24px ui-monospace, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("COURIER ID", w / 2, 36);

  // Large readable badge name on chest (legible at overview!)
  ctx.fillStyle = readable ? "#ffffff" : "#fbbf24";
  ctx.font = "900 34px system-ui, sans-serif";
  const txt = readable ? String(label || "VAULT UNIT").slice(0, 16) : "UNREADABLE";
  ctx.fillText(txt, w / 2, 102);

  // Status pill
  ctx.fillStyle = accent;
  ctx.font = "900 22px ui-monospace, Menlo, monospace";
  const statusTxt =
    mode === "normal" ? "CLEARED" :
    mode === "suspicious" ? "HALTED" :
    mode === "unknown" ? "ON HOLD" :
    "READY";
  ctx.fillText(statusTxt, w / 2, 152);
}

/**
 * Recognisable, grounded industrial vault courier robot:
 * - Twin rubber track pods with spinning brass road wheels
 * - Brushed titanium-slate torso with readable illuminated chest ID badge
 * - Two articulated mechanical arms physically holding the cash tray
 * - Sculpted head with glowing optical sensor visor, lens & status beacon
 * - Short alive idle motion and clear at-a-glance verdict reactions
 */
export function createDeliveryRobot(trayGroup, { steelDark, steelBright, brassMat }) {
  const disposables = [];
  const root = new THREE.Group();
  trayGroup.add(root);

  const armorMat = new THREE.MeshStandardMaterial({ color: 0x4e687c, metalness: 0.62, roughness: 0.34 });
  const armorLightMat = new THREE.MeshStandardMaterial({ color: 0x7390a6, metalness: 0.55, roughness: 0.32 });
  const jointMat = new THREE.MeshStandardMaterial({ color: 0x22303c, metalness: 0.78, roughness: 0.36 });
  const treadMat = new THREE.MeshStandardMaterial({ color: 0x11171e, metalness: 0.18, roughness: 0.90 });
  const visorGlassMat = new THREE.MeshStandardMaterial({ color: 0x071018, metalness: 0.85, roughness: 0.12 });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.8,
    roughness: 0.15,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.2,
    roughness: 0.2,
  });
  disposables.push(armorMat, armorLightMat, jointMat, treadMat, visorGlassMat, eyeMat, beaconMat);

  // === 1. GROUNDED TWIN TRACK PODS & SPINNING ROAD WHEELS ===
  const wheels = [];
  const wheelGeo = new THREE.CylinderGeometry(0.044, 0.044, 0.055, 14);
  const hubGeo = new THREE.CylinderGeometry(0.020, 0.020, 0.064, 10);
  disposables.push(wheelGeo, hubGeo);

  for (const sx of [-0.21, 0.21]) {
    // Track pod housing grounded on the chute deck
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.095, 0.58), treadMat);
    pod.position.set(sx, 0.052, -0.02);
    pod.castShadow = true;
    pod.receiveShadow = true;
    root.add(pod);

    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.03, 0.54), armorMat);
    guard.position.set(sx, 0.105, -0.02);
    root.add(guard);

    for (const wz of [-0.21, -0.02, 0.17]) {
      const wg = new THREE.Group();
      wg.position.set(sx, 0.046, wz);
      const tire = new THREE.Mesh(wheelGeo, jointMat);
      tire.rotation.z = Math.PI / 2;
      wg.add(tire);
      const hub = new THREE.Mesh(hubGeo, brassMat);
      hub.rotation.z = Math.PI / 2;
      wg.add(hub);
      root.add(wg);
      wheels.push(wg);
    }
  }

  // Chassis bridge connecting both tracks
  const chassisBridge = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.075, 0.52), jointMat);
  chassisBridge.position.set(0, 0.085, -0.04);
  chassisBridge.castShadow = true;
  root.add(chassisBridge);

  // === 2. UPPER BODY GROUP (Animates subtle idle breathing & verdict posture) ===
  const bodyGroup = new THREE.Group();
  bodyGroup.position.set(0, 0.14, -0.22);
  root.add(bodyGroup);

  // Waist hydraulic column
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.10, 14), jointMat);
  waist.position.set(0, 0.05, 0);
  bodyGroup.add(waist);

  // Sculpted brushed-steel torso (clearly visible above cash bundles!)
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.22), armorMat);
  torso.position.set(0, 0.26, 0);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyGroup.add(torso);

  // Light titanium chest frame & brass shoulder trim for strong silhouette contrast
  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.07, 0.24), armorLightMat);
  chestPlate.position.set(0, 0.41, 0);
  bodyGroup.add(chestPlate);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.105, 0.06, 14), brassMat);
  collar.position.set(0, 0.465, 0);
  bodyGroup.add(collar);

  // === 3. READABLE ILLUMINATED CHEST ID BADGE (Faces guard directly!) ===
  const badgeCanvas = document.createElement("canvas");
  badgeCanvas.width = 320;
  badgeCanvas.height = 192;
  drawRobotBadgeTexture(badgeCanvas, { label: "VAULT UNIT", readable: true, mode: "idle" });
  const badgeTex = new THREE.CanvasTexture(badgeCanvas);
  badgeTex.colorSpace = THREE.SRGBColorSpace;
  disposables.push(badgeTex);

  const badgeMat = new THREE.MeshStandardMaterial({
    map: badgeTex,
    emissive: 0x0b1622,
    emissiveMap: badgeTex,
    emissiveIntensity: 0.75,
    roughness: 0.28,
  });
  disposables.push(badgeMat);

  const badgeHousing = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.21, 0.03), steelDark);
  badgeHousing.position.set(0, 0.28, 0.118);
  bodyGroup.add(badgeHousing);

  const badgeScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.335, 0.19), badgeMat);
  badgeScreen.position.set(0, 0.28, 0.135);
  bodyGroup.add(badgeScreen);

  // === 4. ARTICULATED MECHANICAL ARMS HOLDING THE CASH TRAY ===
  const arms = [];
  for (const side of [-1, 1]) {
    const armPivot = new THREE.Group();
    armPivot.position.set(side * 0.25, 0.36, 0.02);
    bodyGroup.add(armPivot);

    // Shoulder joint ball
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), brassMat);
    armPivot.add(shoulder);

    // Upper arm angled down-forward
    const upperArm = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.22, 0.07), armorLightMat);
    upperArm.position.set(side * 0.02, -0.10, 0.06);
    upperArm.rotation.x = -0.52;
    upperArm.castShadow = true;
    armPivot.add(upperArm);

    // Brass elbow joint
    const elbow = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.08, 10), brassMat);
    elbow.rotation.z = Math.PI / 2;
    elbow.position.set(side * 0.02, -0.20, 0.13);
    armPivot.add(elbow);

    // Forearm extending forward along the side of the cash stack
    const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.065, 0.28), armorMat);
    forearm.position.set(side * 0.015, -0.21, 0.26);
    forearm.castShadow = true;
    armPivot.add(forearm);

    // Steel clamp hand gripping the cash tray rail
    const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.085, 0.09), steelBright);
    clamp.position.set(side * -0.01, -0.21, 0.40);
    armPivot.add(clamp);

    arms.push({ pivot: armPivot, side });
  }

  // === 5. SCULPTED HEAD WITH OPTICAL VISOR, EYE LENS & STATUS BEACON ===
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.59, 0.01);
  bodyGroup.add(headGroup);

  const headShell = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.18, 0.22), armorLightMat);
  headShell.castShadow = true;
  headGroup.add(headShell);

  const headCrown = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.035, 0.18), armorMat);
  headCrown.position.y = 0.10;
  headGroup.add(headCrown);

  // Recessed dark visor faceplate
  const visorRecess = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.095, 0.03), visorGlassMat);
  visorRecess.position.set(0, 0.005, 0.105);
  headGroup.add(visorRecess);

  // Glowing horizontal optical sensor strip + bright center eye lens
  const eyeBar = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.026, 0.016), eyeMat);
  eyeBar.position.set(0, 0.005, 0.120);
  headGroup.add(eyeBar);

  const eyeLens = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.030, 0.020, 14), eyeMat);
  eyeLens.rotation.x = Math.PI / 2;
  eyeLens.position.set(0, 0.005, 0.122);
  headGroup.add(eyeLens);

  // Side ear sensor pods + small brass antenna
  for (const sx of [-0.17, 0.17]) {
    const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.035, 12), brassMat);
    ear.rotation.z = Math.PI / 2;
    ear.position.set(sx, 0.01, 0);
    headGroup.add(ear);
  }
  const antStem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.010, 0.11, 8), steelBright);
  antStem.position.set(0.11, 0.15, -0.02);
  headGroup.add(antStem);

  // Top status beacon dome
  const beaconBase = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.025, 12), steelDark);
  beaconBase.position.set(0, 0.125, 0);
  headGroup.add(beaconBase);

  const beaconDome = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 10), beaconMat);
  beaconDome.position.set(0, 0.145, 0);
  headGroup.add(beaconDome);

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

    // Spin road wheels proportionally to travel distance
    if (Math.abs(dz) > 0.0001) {
      const spin = dz / 0.044;
      for (const w of wheels) w.rotation.x += spin;
    }

    let targetPitch = 0;
    let targetYaw = Math.sin(time * 1.15) * 0.14; // short curious idle scan
    let targetRoll = 0;
    let targetBodyY = 0.14 + Math.sin(time * 2.2) * 0.010; // gentle hydraulic idle breath
    let targetArmRotX = Math.sin(time * 2.2) * 0.02;

    if (mode === "normal") {
      eyeMat.color.setHex(0x22c55e);
      eyeMat.emissive.setHex(0x22c55e);
      eyeMat.emissiveIntensity = 1.9;
      beaconMat.color.setHex(0x22c55e);
      beaconMat.emissive.setHex(0x22c55e);
      beaconMat.emissiveIntensity = 1.6;
      targetPitch = Math.sin(time * 5.0) * 0.10; // calm approving nod
      targetYaw = 0;
      targetArmRotX = -0.04;
    } else if (mode === "suspicious") {
      eyeMat.color.setHex(0xef4444);
      eyeMat.emissive.setHex(0xef4444);
      const pulse = 1.6 + 1.4 * Math.abs(Math.sin(time * 8.0));
      eyeMat.emissiveIntensity = pulse;
      beaconMat.color.setHex(0xef4444);
      beaconMat.emissive.setHex(0xef4444);
      beaconMat.emissiveIntensity = pulse * 1.3;
      targetPitch = 0.36; // clearly lowered head behind gate!
      targetYaw = Math.sin(time * 10.0) * 0.05;
      targetBodyY = 0.115; // crouched halt posture
      targetArmRotX = 0.14;
    } else if (mode === "unknown") {
      eyeMat.color.setHex(0xf59e0b);
      eyeMat.emissive.setHex(0xf59e0b);
      eyeMat.emissiveIntensity = 1.4 + 0.4 * Math.sin(time * 3.0);
      beaconMat.color.setHex(0xf59e0b);
      beaconMat.emissive.setHex(0xf59e0b);
      beaconMat.emissiveIntensity = 1.35;
      targetPitch = 0.22; // standby wait under evidence hold
      targetRoll = 0.12;
      targetYaw = 0;
      targetBodyY = 0.125;
      targetArmRotX = 0.05;
    } else {
      eyeMat.color.setHex(0x38bdf8);
      eyeMat.emissive.setHex(0x38bdf8);
      eyeMat.emissiveIntensity = blackoutMix > 0.35 ? 2.1 : 1.5;
      beaconMat.color.setHex(0x38bdf8);
      beaconMat.emissive.setHex(0x38bdf8);
      beaconMat.emissiveIntensity = 0.85;
    }

    const k = Math.min(1, dt * 7.5);
    bodyGroup.position.y += (targetBodyY - bodyGroup.position.y) * k;
    headGroup.rotation.x += (targetPitch - headGroup.rotation.x) * k;
    headGroup.rotation.y += (targetYaw - headGroup.rotation.y) * k;
    headGroup.rotation.z += (targetRoll - headGroup.rotation.z) * k;
    for (const a of arms) {
      a.pivot.rotation.x += (targetArmRotX - a.pivot.rotation.x) * k;
    }
  }

  function dispose() {
    for (const d of disposables) {
      if (d && typeof d.dispose === "function") d.dispose();
    }
  }

  return { root, setBadge, setMode, update, dispose };
}
