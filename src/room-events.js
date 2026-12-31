import * as THREE from "../vendor/three.module.min.js";

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t) {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function easeInOutCubic(t) {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function createRoomEvents(scene, { steelDark, steelBright, brassMat, deskGroup }) {
  const disposables = [];
  const TRACK_Y = 1.055;

  // === 1. ELEVATED ARMORED CASH TRANSFER CHUTE (Desk-level bridge from desk to vault mouth) ===
  const chuteGroup = new THREE.Group();
  scene.add(chuteGroup);

  const trackMat = new THREE.MeshStandardMaterial({ color: 0x223340, metalness: 0.72, roughness: 0.36 });
  const rollerMat = new THREE.MeshStandardMaterial({ color: 0x6f8b9c, metalness: 0.85, roughness: 0.25 });
  disposables.push(trackMat, rollerMat);

  // Twin side guide rails spanning from z = -2.95 (vault mouth) to z = +2.85 (front of desk)
  const chuteLen = 5.8;
  const chuteCenterZ = -0.05;
  for (const rx of [-0.28, 0.28]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.075, chuteLen), steelBright);
    rail.position.set(rx, TRACK_Y + 0.02, chuteCenterZ);
    rail.castShadow = true;
    rail.receiveShadow = true;
    chuteGroup.add(rail);
  }
  const chuteBed = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.04, chuteLen), trackMat);
  chuteBed.position.set(0, TRACK_Y - 0.015, chuteCenterZ);
  chuteBed.receiveShadow = true;
  chuteGroup.add(chuteBed);

  // Side staging spur beside the chute so the waiting delivery robot stays off the vault door axis
  const spurDeck = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.045, 0.88), trackMat);
  spurDeck.position.set(-0.56, TRACK_Y - 0.015, 1.48);
  spurDeck.receiveShadow = true;
  chuteGroup.add(spurDeck);
  const spurRim = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.88), steelBright);
  spurRim.position.set(-0.83, TRACK_Y + 0.02, 1.48);
  chuteGroup.add(spurRim);
  const spurLeg = new THREE.Mesh(new THREE.BoxGeometry(0.06, TRACK_Y, 0.06), steelDark);
  spurLeg.position.set(-0.74, TRACK_Y / 2, 1.48);
  chuteGroup.add(spurLeg);

  // Steel roller bars along the chute
  for (let rz = -2.75; rz <= 2.65; rz += 0.36) {
    const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.50, 10), rollerMat);
    roller.rotation.z = Math.PI / 2;
    roller.position.set(0, TRACK_Y + 0.008, rz);
    chuteGroup.add(roller);
  }

  // Grounded steel support legs bolted to the floor between desk and vault
  for (const lz of [-2.2, -0.8, 0.65]) {
    for (const lx of [-0.24, 0.24]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, TRACK_Y, 0.06), steelDark);
      leg.position.set(lx, TRACK_Y / 2, lz);
      chuteGroup.add(leg);
    }
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.05, 0.05), steelDark);
    cross.position.set(0, 0.38, lz);
    chuteGroup.add(cross);
  }

  // === 2. HEAVY IRON SECURITY DROP GATE (Drops on Suspicious verdict) ===
  const securityGateGroup = new THREE.Group();
  const GATE_OPEN_Y = 4.65;
  const GATE_CLOSED_Y = 1.06;
  securityGateGroup.position.set(0, GATE_OPEN_Y, 0.45);
  securityGateGroup.visible = false;
  scene.add(securityGateGroup);

  const gateBarMat = new THREE.MeshStandardMaterial({ color: 0x3b4e5c, metalness: 0.85, roughness: 0.28 });
  const gateStripeMat = new THREE.MeshStandardMaterial({
    color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 0.2, roughness: 0.35,
  });
  disposables.push(gateBarMat, gateStripeMat);

  const gateW = 2.65;
  const gateH = 2.15;
  const gateTop = new THREE.Mesh(new THREE.BoxGeometry(gateW, 0.14, 0.12), steelDark);
  gateTop.position.y = gateH;
  securityGateGroup.add(gateTop);

  const gateBottom = new THREE.Mesh(new THREE.BoxGeometry(gateW, 0.12, 0.12), steelDark);
  gateBottom.position.y = 0.06;
  securityGateGroup.add(gateBottom);

  const gateWarningStrip = new THREE.Mesh(new THREE.BoxGeometry(gateW - 0.12, 0.06, 0.13), gateStripeMat);
  gateWarningStrip.position.y = 0.16;
  securityGateGroup.add(gateWarningStrip);

  for (let i = -4; i <= 4; i++) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, gateH, 10), gateBarMat);
    bar.position.set(i * 0.3, gateH / 2, 0);
    bar.castShadow = true;
    securityGateGroup.add(bar);
  }


  // Portrait lockdown gate surrounds the vault and blocks the conveyor without hiding the door.
  const portraitGateGroup = new THREE.Group();
  portraitGateGroup.position.set(0, 0, -2.35);
  portraitGateGroup.visible = false;
  scene.add(portraitGateGroup);
  const wingMat = new THREE.MeshStandardMaterial({
    color: 0x9aabb5, metalness: 0.55, roughness: 0.32, emissive: 0x25323a,
  });
  disposables.push(wingMat);
  const addGatePart = (w, h, x, y, mat = wingMat, depth = 0.14) => {
    const geo = new THREE.BoxGeometry(w, h, depth);
    disposables.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, 0);
    mesh.castShadow = true;
    portraitGateGroup.add(mesh);
  };
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      addGatePart(i === 1 ? 0.10 : 0.15, 3.65, side * (1.56 + i * 0.21), 2.25);
    }
  }
  for (let i = -5; i <= 5; i++) {
    addGatePart(0.095, 0.78, i * 0.25, 0.88);
  }
  addGatePart(4.15, 0.17, 0, 4.12, steelDark, 0.22);
  addGatePart(4.05, 0.075, 0, 4.12, gateStripeMat, 0.25);
  addGatePart(4.15, 0.13, 0, 1.10, steelDark, 0.20);
  addGatePart(4.05, 0.065, 0, 1.10, gateStripeMat, 0.23);
  addGatePart(4.15, 0.12, 0, 0.43, steelDark, 0.20);
  for (const side of [-1, 1]) {
    addGatePart(0.60, 0.11, side * 1.77, 2.58, steelDark, 0.20);
  }

  // Side barriers stand outside the monitor and reserve tank, where they remain visible.
  for (const side of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.set(side * 2.35, 0, 1.15);
    portraitGateGroup.add(wing);
    const addSide = (w, h, x, y, z = 0, mat = wingMat, depth = 0.14) => {
      const geo = new THREE.BoxGeometry(w, h, depth);
      disposables.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      wing.add(mesh);
      return mesh;
    };
    for (let i = 0; i < 5; i++) {
      addSide(i === 0 || i === 4 ? 0.15 : 0.12, 1.65, (i - 2) * 0.30, 0.85);
    }
    for (const y of [1.70, 0.04]) {
      addSide(1.45, 0.12, 0, y, 0, steelDark, 0.20);
    }
    addSide(1.35, 0.045, 0, 1.70, 0.11, gateStripeMat, 0.03);

    // Connect each side barrier back to the main gate around the vault.
    const start = new THREE.Vector3(side * 1.98, 1.10, 0);
    const end = new THREE.Vector3(side * 1.75, 1.70, 1.15);
    const length = start.distanceTo(end);
    const geo = new THREE.BoxGeometry(0.10, 0.10, length);
    disposables.push(geo);
    const connector = new THREE.Mesh(geo, steelDark);
    connector.position.copy(start).add(end).multiplyScalar(0.5);
    connector.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), end.clone().sub(start).normalize());
    portraitGateGroup.add(connector);
  }

  // Allow the landscape barrier to sit lower while preserving its drop animation.
  const gateOffsetGroup = new THREE.Group();
  for (const child of [...securityGateGroup.children]) gateOffsetGroup.add(child);
  securityGateGroup.add(gateOffsetGroup);

  // === 3. SEALED EVIDENCE HOLD HOOD (Lowers over cash bundle on Unknown verdict) ===
  const evidenceHoldGroup = new THREE.Group();
  const HOLD_OPEN_Y = 3.25;
  const HOLD_CLOSED_Y = TRACK_Y + 0.01;
  evidenceHoldGroup.position.set(0, HOLD_OPEN_Y, 2.2);
  evidenceHoldGroup.visible = false;
  scene.add(evidenceHoldGroup);

  const holdGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xf59e0b,
    emissive: 0xb45309,
    emissiveIntensity: 0.28,
    transparent: true,
    opacity: 0.36,
    roughness: 0.18,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });
  const holdFrameMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24, emissive: 0xd97706, emissiveIntensity: 0.45, metalness: 0.6, roughness: 0.3,
  });
  disposables.push(holdGlassMat, holdFrameMat);

  const hoodW = 0.76, hoodH = 0.92, hoodD = 0.82;
  const hoodBox = new THREE.Mesh(new THREE.BoxGeometry(hoodW, hoodH, hoodD), holdGlassMat);
  hoodBox.position.y = hoodH / 2;
  evidenceHoldGroup.add(hoodBox);

  // Corner amber brackets + top seal cap
  const hoodCap = new THREE.Mesh(new THREE.BoxGeometry(hoodW + 0.06, 0.06, hoodD + 0.06), steelDark);
  hoodCap.position.y = hoodH + 0.02;
  evidenceHoldGroup.add(hoodCap);

  const sealBand = new THREE.Mesh(new THREE.BoxGeometry(hoodW + 0.08, 0.055, hoodD + 0.08), holdFrameMat);
  sealBand.position.y = 0.14;
  evidenceHoldGroup.add(sealBand);

  for (const sx of [-hoodW / 2, hoodW / 2]) {
    for (const sz of [-hoodD / 2, hoodD / 2]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.045, hoodH + 0.02, 0.045), holdFrameMat);
      post.position.set(sx, hoodH / 2, sz);
      evidenceHoldGroup.add(post);
    }
  }

  // === CONSEQUENCE STATE MACHINE ===
  let active = null; // { verdict, correct, direction, elapsed, duration, onDone, skipped }
  let gateY = GATE_OPEN_Y;
  let holdY = HOLD_OPEN_Y;
  let wheelSpinBoost = 0;
  let wrongJolt = 0;
  let lastStampLabel = null; // "CLEARED" | "BLOCKED" | "HELD" | null

  function resetForNewCase(deskZ) {
    active = null;
    gateY = GATE_OPEN_Y;
    securityGateGroup.position.y = GATE_OPEN_Y;
    securityGateGroup.visible = false;
    gateStripeMat.emissiveIntensity = 0.2;
    holdY = HOLD_OPEN_Y;
    evidenceHoldGroup.position.set(0, HOLD_OPEN_Y, deskZ - 0.72);
    evidenceHoldGroup.visible = false;
    wheelSpinBoost = 0;
    wrongJolt = 0;
    lastStampLabel = null;
  }

  function applyFinalTruthState(finalVerdict, direction, deskZ, stage) {
    lastStampLabel = finalVerdict === "normal" ? "CLEARED" : finalVerdict === "suspicious" ? "BLOCKED" : "HOLD";
    if (finalVerdict === "suspicious") {
      securityGateGroup.visible = true;
      gateY = GATE_CLOSED_Y;
      securityGateGroup.position.y = gateY;
      gateStripeMat.emissiveIntensity = 1.9;
      evidenceHoldGroup.visible = false;
      holdY = HOLD_OPEN_Y;
      if (stage) {
        stage.trayTargetZ = Math.max(0.88, deskZ - 0.1);
        stage.alarmMode = "bad";
      }
    } else if (finalVerdict === "unknown") {
      securityGateGroup.visible = false;
      gateY = GATE_OPEN_Y;
      evidenceHoldGroup.visible = true;
      holdY = HOLD_CLOSED_Y;
      evidenceHoldGroup.position.set(0, holdY, deskZ - 0.72);
      if (stage) {
        stage.trayTargetZ = deskZ - 0.1;
        stage.alarmMode = "hold";
      }
    } else {
      securityGateGroup.visible = false;
      gateY = GATE_OPEN_Y;
      evidenceHoldGroup.visible = false;
      holdY = HOLD_OPEN_Y;
      if (stage) {
        stage.trayTargetZ = direction === "in" ? -0.42 : deskZ + 1.45;
        stage.doorTargetAngle = 0;
        stage.alarmMode = "good";
      }
    }
  }

  function startConsequence({ verdict, expectedVerdict = null, correct, direction, deskZ, reducedMotion = false, onDone = null }) {
    const duration = reducedMotion ? 0.01 : 1.35;
    lastStampLabel = verdict === "normal" ? "CLEARED" : verdict === "suspicious" ? "BLOCKED" : "HOLD";
    active = {
      verdict,
      expectedVerdict: expectedVerdict || verdict,
      correct: Boolean(correct),
      direction: direction || "in",
      deskZ,
      elapsed: 0,
      duration,
      onDone,
      doneFired: false,
      truthApplied: false,
    };
    if (!correct && !reducedMotion) {
      wrongJolt = 1.0;
    }
    if (verdict === "unknown") {
      evidenceHoldGroup.visible = true;
      evidenceHoldGroup.position.set(0, HOLD_OPEN_Y, deskZ - 0.72);
    }
    if (reducedMotion) {
      skipConsequence();
    }
  }

  function skipConsequence() {
    if (!active) return false;
    active.elapsed = active.duration;
    // Snap immediately to final visual pose
    if (active.verdict === "suspicious") {
      securityGateGroup.visible = true;
      gateY = GATE_CLOSED_Y;
      securityGateGroup.position.y = gateY;
      gateStripeMat.emissiveIntensity = 2.0;
    } else if (active.verdict === "unknown") {
      evidenceHoldGroup.visible = true;
      holdY = HOLD_CLOSED_Y;
      evidenceHoldGroup.position.set(0, holdY, active.deskZ - 0.72);
    }
    wrongJolt = 0;
    if (!active.correct && active.expectedVerdict && !active.truthApplied) {
      active.truthApplied = true;
      applyFinalTruthState(active.expectedVerdict, active.direction, active.deskZ, null);
    }
    if (!active.doneFired) {
      active.doneFired = true;
      const cb = active.onDone;
      if (typeof cb === "function") cb();
    }
    return true;
  }

  function isAnimating() {
    return Boolean(active && !active.doneFired);
  }

  function update(dt, { stage, roomProps }) {
    if (wrongJolt > 0) {
      wrongJolt = Math.max(0, wrongJolt - dt * 2.8);
    }
    if (wheelSpinBoost > 0) {
      wheelSpinBoost = Math.max(0, wheelSpinBoost - dt * 1.4);
    }

    if (!active) {
      // Smoothly return stamp to rest
      if (roomProps?.stampGroup && roomProps?.stampRestPos) {
        roomProps.stampGroup.position.lerp(roomProps.stampRestPos, Math.min(1, dt * 8));
        roomProps.stampGroup.rotation.z *= Math.max(0, 1 - dt * 8);
      }
      return { wrongJolt, wheelSpinBoost, stampLabel: lastStampLabel };
    }

    active.elapsed = Math.min(active.duration, active.elapsed + dt);
    const p = clamp01(active.elapsed / active.duration);

    if (active.verdict === "normal") {
      // 0..0.45: Stamp arcs from ink pad onto Receipt Clipboard (x=0.72, z=0.05) and returns
      if (roomProps?.stampGroup && roomProps?.stampRestPos) {
        const rest = roomProps.stampRestPos;
        const portraitStamp = stage.receiptGroup && (stage._isPortraitLayout() || stage._isLandscapePhone());
        const landscapeStamp = stage.receiptGroup && stage._isLandscapePhone();
        const target = portraitStamp
          ? new THREE.Vector3(
              stage.receiptGroup.position.x + (landscapeStamp ? 0.42 : 0.88),
              rest.y + (landscapeStamp ? 0.35 : stage.receiptGroup.position.y - 1.31 + 0.48),
              stage.receiptGroup.position.z - (landscapeStamp ? 0.12 : 0.26))
          : new THREE.Vector3(0.96, rest.y + 0.02, 0.14);
        if (p < 0.22) {
          const k = easeInOutCubic(p / 0.22);
          roomProps.stampGroup.position.lerpVectors(rest, target, k);
          roomProps.stampGroup.position.y += Math.sin(k * Math.PI) * 0.28;
        } else if (p < 0.34) {
          roomProps.stampGroup.position.copy(target);
          roomProps.stampGroup.position.y = portraitStamp ? target.y - 0.025 : rest.y - 0.008;
        } else if (p < 0.56) {
          const k = easeInOutCubic((p - 0.34) / 0.22);
          roomProps.stampGroup.position.lerpVectors(target, rest, k);
          roomProps.stampGroup.position.y += Math.sin(k * Math.PI) * 0.22;
        } else {
          roomProps.stampGroup.position.copy(rest);
        }
      }

      // 0.25..0.85: Cash bundle moves INTO vault (deposit) or OUT exit chute (withdrawal)
      if (p >= 0.22) {
        const moveK = easeInOutCubic((p - 0.22) / 0.55);
        const startZ = active.deskZ - 0.1;
        const endZ = active.direction === "in" ? -0.42 : active.deskZ + 1.45;
        stage.trayTargetZ = startZ + (endZ - startZ) * moveK;
      }

      // 0.55..1.0: Heavy vault door swings shut & brass handwheel spins to lock bolts
      if (p >= 0.52) {
        stage.doorTargetAngle = 0;
        wheelSpinBoost = Math.max(wheelSpinBoost, 1.0);
      }

      if (!active.correct) {
        stage.alarmMode = "bad";
      } else {
        stage.alarmMode = "good";
      }
    } else if (active.verdict === "suspicious") {
      // Heavy iron security drop gate slams down cleanly across the track!
      securityGateGroup.visible = true;
      const dropK = easeOutCubic(Math.min(1, p / 0.38));
      gateY = GATE_OPEN_Y + (GATE_CLOSED_Y - GATE_OPEN_Y) * dropK;
      // Subtle bounce at bottom
      if (p > 0.34 && p < 0.52) {
        gateY += Math.sin(((p - 0.34) / 0.18) * Math.PI) * 0.06;
      }
      securityGateGroup.position.y = gateY;
      gateStripeMat.emissiveIntensity = 1.4 + 0.9 * Math.sin(active.elapsed * 16);
      stage.trayTargetZ = Math.max(0.95, active.deskZ - 0.1);
      stage.alarmMode = "bad";
    } else if (active.verdict === "unknown") {
      // Translucent amber sealed evidence hood lowers smoothly over the cash bundle
      evidenceHoldGroup.visible = true;
      const lowerK = easeOutCubic(Math.min(1, p / 0.52));
      holdY = HOLD_OPEN_Y + (HOLD_CLOSED_Y - HOLD_OPEN_Y) * lowerK;
      evidenceHoldGroup.position.set(0, holdY, active.deskZ - 0.72);
      stage.alarmMode = active.correct ? "hold" : "bad";
    }

    if (p >= 1 && !active.doneFired) {
      if (!active.correct && active.expectedVerdict && !active.truthApplied) {
        active.truthApplied = true;
        applyFinalTruthState(active.expectedVerdict, active.direction, active.deskZ, stage);
        if (stage && typeof stage._redrawAllTextures === "function") stage._redrawAllTextures();
      }
      active.doneFired = true;
      const cb = active.onDone;
      if (typeof cb === "function") cb();
    }

    return { wrongJolt, wheelSpinBoost, stampLabel: lastStampLabel };
  }

  function getState() {
    return {
      gateClosed: gateY < 1.8,
      holdClosed: evidenceHoldGroup.visible && holdY < 1.8,
      stampLabel: lastStampLabel,
      verdict: active ? (active.truthApplied ? active.expectedVerdict : active.verdict) : null,
      correct: active ? active.correct : null,
    };
  }

  function dispose() {
    for (const d of disposables) {
      if (d && typeof d.dispose === "function") d.dispose();
    }
  }

  return {
    TRACK_Y,
    chuteGroup,
    spurParts: [spurDeck, spurRim, spurLeg],
    portraitGateGroup,
    gateOffsetGroup,
    securityGateGroup,
    evidenceHoldGroup,
    resetForNewCase,
    startConsequence,
    skipConsequence,
    isAnimating,
    update,
    getState,
    dispose,
  };
}
