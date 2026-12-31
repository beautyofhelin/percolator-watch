import * as THREE from "../vendor/three.module.min.js";

function makeContactShadowTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  g.addColorStop(0, "rgba(0, 0, 0, 0.52)");
  g.addColorStop(0.6, "rgba(0, 0, 0, 0.22)");
  g.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

function makeClockFaceTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#0e1a22";
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(128, 128, 114, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const major = i % 3 === 0;
    const r0 = major ? 88 : 98;
    const r1 = 110;
    ctx.strokeStyle = major ? "#e2e8f0" : "#64748b";
    ctx.lineWidth = major ? 5 : 2.5;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0);
    ctx.lineTo(128 + Math.cos(a) * r1, 128 + Math.sin(a) * r1);
    ctx.stroke();
  }

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "800 22px ui-monospace, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("12", 128, 62);
  ctx.fillText("3", 194, 128);
  ctx.fillText("6", 128, 194);
  ctx.fillText("9", 62, 128);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeDepositBoxTexture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#192630";
  ctx.fillRect(0, 0, 512, 512);
  const cols = 4, rows = 5;
  const pad = 8;
  const cw = (512 - pad * (cols + 1)) / cols;
  const rh = (512 - pad * (rows + 1)) / rows;
  let num = 101;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const x = pad + col * (cw + pad);
      const y = pad + r * (rh + pad);
      const g = ctx.createLinearGradient(x, y, x + cw, y + rh);
      g.addColorStop(0, "#415968");
      g.addColorStop(1, "#2a3c48");
      ctx.fillStyle = g;
      ctx.fillRect(x, y, cw, rh);
      ctx.strokeStyle = "#627f91";
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, cw - 2, rh - 2);
      // Brass keyhole + number plate
      ctx.fillStyle = "#c59746";
      ctx.beginPath();
      ctx.arc(x + cw - 18, y + rh / 2, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#0e171e";
      ctx.fillRect(x + cw - 20, y + rh / 2 - 1, 4, 5);
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "700 16px ui-monospace, Menlo, monospace";
      ctx.fillText(String(num++), x + 10, y + 26);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRoomProps(scene, deskGroup, { steelDark, steelBright, brassMat }) {
  const disposables = [];
  const shadowTex = makeContactShadowTexture();
  disposables.push(shadowTex);

  const addShadow = (parent, w, d, x, y, z) => {
    const mat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    disposables.push(mat);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // === 1. ARCHITECTURAL BASEBOARDS, DADO RAIL & CONDUIT PIPES (Back Wall) ===
  const baseboard = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.18, 0.08), steelDark);
  baseboard.position.set(0, 0.09, -3.36);
  scene.add(baseboard);

  const dadoLeft = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.07, 0.07), steelBright);
  dadoLeft.position.set(-4.35, 1.56, -3.36);
  scene.add(dadoLeft);

  const dadoRight = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.07, 0.07), steelBright);
  dadoRight.position.set(4.35, 1.56, -3.36);
  scene.add(dadoRight);

  // Horizontal & vertical steel conduit pipes clamped cleanly to the back wall
  const pipeMat = new THREE.MeshStandardMaterial({ color: 0x526b7a, metalness: 0.82, roughness: 0.28 });
  disposables.push(pipeMat);
  for (const py of [2.98, 3.12]) {
    const pLeft = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 3.1, 10), pipeMat);
    pLeft.rotation.z = Math.PI / 2;
    pLeft.position.set(-3.7, py, -3.33);
    scene.add(pLeft);

    const pRight = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 3.1, 10), pipeMat);
    pRight.rotation.z = Math.PI / 2;
    pRight.position.set(3.7, py, -3.33);
    scene.add(pRight);
  }
  // Vertical conduit drops into monitor & tank area with bolted clamps
  for (const px of [-4.45, -2.55, 2.55, 4.45]) {
    const vPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 3.12, 10), pipeMat);
    vPipe.position.set(px, 1.56, -3.33);
    scene.add(vPipe);
    for (const cy of [0.65, 1.75, 2.85]) {
      const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 0.08), steelDark);
      clamp.position.set(px, cy, -3.34);
      scene.add(clamp);
    }
  }

  // Floor armored cable running cleanly from monitor stand to back wall
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x162028, roughness: 0.82, metalness: 0.15 });
  disposables.push(cableMat);
  const floorCable = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 8), cableMat);
  floorCable.rotation.x = Math.PI / 2;
  floorCable.position.set(-2.55, 0.025, -2.28);
  scene.add(floorCable);

  // === 2. RECESSED SAFETY-DEPOSIT BOX LOCKERS (Back-Right & Left Wall) ===
  const boxTex = makeDepositBoxTexture();
  disposables.push(boxTex);
  const boxFaceMat = new THREE.MeshStandardMaterial({ map: boxTex, roughness: 0.42, metalness: 0.55 });
  disposables.push(boxFaceMat);

  // Back-right locker bank (clearly visible in overview)
  const lockerFrameR = new THREE.Mesh(new THREE.BoxGeometry(1.62, 1.88, 0.16), steelDark);
  lockerFrameR.position.set(3.85, 1.85, -3.33);
  scene.add(lockerFrameR);
  const lockerFaceR = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 1.74), boxFaceMat);
  lockerFaceR.position.set(3.85, 1.85, -3.245);
  scene.add(lockerFaceR);

  // Left-wall locker bank
  const lockerFrameL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.1, 2.2), steelDark);
  lockerFrameL.position.set(-5.12, 1.88, -0.8);
  scene.add(lockerFrameL);
  const lockerFaceL = new THREE.Mesh(new THREE.PlaneGeometry(2.04, 1.94), boxFaceMat);
  lockerFaceL.rotation.y = Math.PI / 2;
  lockerFaceL.position.set(-5.035, 1.88, -0.8);
  scene.add(lockerFaceL);

  // === 3. WORKING ANALOG WALL CLOCK (Shows live shift hour 1 / 2 / 3 / 4) ===
  const clockGroup = new THREE.Group();
  clockGroup.position.set(1.88, 3.04, -3.32);
  scene.add(clockGroup);

  const clockBack = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.08, 28), steelDark);
  clockBack.rotation.x = Math.PI / 2;
  clockGroup.add(clockBack);

  const clockBezel = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.032, 12, 32), brassMat);
  clockBezel.position.z = 0.04;
  clockGroup.add(clockBezel);

  const clockFaceTex = makeClockFaceTexture();
  disposables.push(clockFaceTex);
  const clockFaceMat = new THREE.MeshStandardMaterial({ map: clockFaceTex, roughness: 0.35 });
  disposables.push(clockFaceMat);
  const clockFace = new THREE.Mesh(new THREE.CircleGeometry(0.32, 28), clockFaceMat);
  clockFace.position.z = 0.044;
  clockGroup.add(clockFace);

  const hourPivot = new THREE.Group();
  hourPivot.position.z = 0.052;
  clockGroup.add(hourPivot);
  const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.16, 0.012), brassMat);
  hourHand.position.y = 0.065;
  hourPivot.add(hourHand);

  const minPivot = new THREE.Group();
  minPivot.position.z = 0.058;
  clockGroup.add(minPivot);
  const minHand = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.22, 0.012), steelBright);
  minHand.position.y = 0.095;
  minPivot.add(minHand);

  const centerPin = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.025, 12), brassMat);
  centerPin.rotation.x = Math.PI / 2;
  centerPin.position.z = 0.062;
  clockGroup.add(centerPin);

  // === 4. GROUNDED GUARD DESK PROPS (All resting flush at DESK_Y = 1.03) ===
  const DESK_Y = 1.03;

  // Soft contact shadows under Badge & Receipt stations too
  const badgeShadow = addShadow(deskGroup, 1.02, 0.86, -1.04, DESK_Y + 0.002, 0.02);
  const receiptShadow = addShadow(deskGroup, 0.88, 0.98, 0.96, DESK_Y + 0.002, 0.05);

  // 4A. Articulated Brass & Enamel Guard Desk Lamp (Left corner of desk)
  const lampGroup = new THREE.Group();
  lampGroup.position.set(-1.74, DESK_Y, -0.22);
  lampGroup.rotation.y = 0.55;
  deskGroup.add(lampGroup);
  addShadow(deskGroup, 0.52, 0.52, -1.74, DESK_Y + 0.002, -0.22);

  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.055, 20), brassMat);
  lampBase.position.y = 0.0275;
  lampBase.castShadow = true;
  lampGroup.add(lampBase);

  const stemLower = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.38, 12), brassMat);
  stemLower.position.set(-0.04, 0.21, 0);
  stemLower.rotation.z = 0.18;
  lampGroup.add(stemLower);

  const stemUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.34, 12), brassMat);
  stemUpper.position.set(0.05, 0.44, 0);
  stemUpper.rotation.z = -0.68;
  lampGroup.add(stemUpper);

  const shadeMat = new THREE.MeshStandardMaterial({ color: 0x0f5132, roughness: 0.28, metalness: 0.32 });
  disposables.push(shadeMat);
  const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.15, 0.14, 18, 1, false), shadeMat);
  lampShade.position.set(0.19, 0.48, 0);
  lampShade.rotation.z = -0.32;
  lampGroup.add(lampShade);

  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d1, emissive: 0xffd27d, emissiveIntensity: 1.35, roughness: 0.2,
  });
  disposables.push(lampBulbMat);
  const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.052, 14, 10), lampBulbMat);
  lampBulb.position.set(0.19, 0.41, 0);
  lampGroup.add(lampBulb);

  // 4B. Guard's Ceramic Coffee Mug on Cork Coaster (Right side of desk)
  const mugGroup = new THREE.Group();
  mugGroup.position.set(1.78, DESK_Y, 0.28);
  deskGroup.add(mugGroup);
  const mugShadow = addShadow(deskGroup, 0.34, 0.34, 1.78, DESK_Y + 0.002, 0.28);

  const corkMat = new THREE.MeshStandardMaterial({ color: 0x8b623b, roughness: 0.92 });
  const mugMat = new THREE.MeshStandardMaterial({ color: 0xdbe4ea, roughness: 0.36, metalness: 0.08 });
  const coffeeMat = new THREE.MeshStandardMaterial({ color: 0x24140a, roughness: 0.18 });
  disposables.push(corkMat, mugMat, coffeeMat);

  const coaster = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.014, 20), corkMat);
  coaster.position.y = 0.007;
  mugGroup.add(coaster);

  const mugBody = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.075, 0.155, 20), mugMat);
  mugBody.position.y = 0.091;
  mugBody.castShadow = true;
  mugGroup.add(mugBody);

  const coffeeTop = new THREE.Mesh(new THREE.CircleGeometry(0.072, 18), coffeeMat);
  coffeeTop.rotation.x = -Math.PI / 2;
  coffeeTop.position.y = 0.162;
  mugGroup.add(coffeeTop);

  const mugHandle = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.012, 10, 18, Math.PI), mugMat);
  mugHandle.rotation.z = -Math.PI / 2;
  mugHandle.position.set(0.082, 0.092, 0);
  mugGroup.add(mugHandle);

  // 4C. Brass Vault Key Ring with 3 Keys resting flat on desk (Back-right of desk)
  const keysGroup = new THREE.Group();
  keysGroup.position.set(1.72, DESK_Y + 0.008, -0.26);
  keysGroup.rotation.y = -0.35;
  deskGroup.add(keysGroup);
  const keysShadow = addShadow(deskGroup, 0.32, 0.24, 1.72, DESK_Y + 0.002, -0.26);

  const keyRing = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.007, 8, 20), brassMat);
  keyRing.rotation.x = Math.PI / 2;
  keysGroup.add(keyRing);

  for (let k = 0; k < 3; k++) {
    const keyPivot = new THREE.Group();
    keyPivot.rotation.y = -0.5 + k * 0.45;
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.008, 0.018), brassMat);
    shaft.position.set(0.095, 0, 0);
    keyPivot.add(shaft);
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.008, 0.022), brassMat);
    tooth.position.set(0.13, 0, 0.015);
    keyPivot.add(tooth);
    keysGroup.add(keyPivot);
  }

  // 4D. Ink Pad & Guard's Rubber Approval Stamp (Right next to Receipt Clipboard)
  const inkPadMat = new THREE.MeshStandardMaterial({ color: 0x102820, roughness: 0.85 });
  disposables.push(inkPadMat);
  const inkPad = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.026, 0.14), steelDark);
  inkPad.position.set(1.48, DESK_Y + 0.013, 0.02);
  deskGroup.add(inkPad);
  const inkFoam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.008, 0.11), inkPadMat);
  inkFoam.position.set(1.48, DESK_Y + 0.028, 0.02);
  deskGroup.add(inkFoam);

  const stampGroup = new THREE.Group();
  const stampRestPos = new THREE.Vector3(1.48, DESK_Y + 0.032, 0.02);
  stampGroup.position.copy(stampRestPos);
  deskGroup.add(stampGroup);

  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b3e26, roughness: 0.62 });
  disposables.push(woodMat);
  const stampBase = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.024, 0.075), steelDark);
  stampBase.position.y = 0.012;
  stampGroup.add(stampBase);
  const stampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.024, 0.085, 14), brassMat);
  stampStem.position.y = 0.062;
  stampGroup.add(stampStem);
  const stampKnob = new THREE.Mesh(new THREE.SphereGeometry(0.034, 14, 12), woodMat);
  stampKnob.position.y = 0.115;
  stampGroup.add(stampKnob);

  function update({ hour = 1, sunriseMix = 0, blackoutMix = 0, caseProgress = 0 } = {}) {
    // Analog wall clock shows shift hour (1:00 -> 2:00 -> 3:00 -> 4:00 sunrise)
    const displayHour = sunriseMix > 0.45 ? 6 : Math.max(3, Math.min(5, hour + 2));
    const minutes = sunriseMix > 0.45 ? 0 : Math.min(55, Math.floor(caseProgress * 60));
    const hAngle = -((displayHour + minutes / 60) / 12) * Math.PI * 2;
    const mAngle = -(minutes / 60) * Math.PI * 2;
    hourPivot.rotation.z = hAngle;
    minPivot.rotation.z = mAngle;

    // Desk lamp bulb dims in blackout, warms in sunrise
    lampBulbMat.emissiveIntensity = Math.max(0.08, 1.35 * (1 - blackoutMix * 0.92));
  }

  function dispose() {
    for (const d of disposables) {
      if (d && typeof d.dispose === "function") d.dispose();
    }
  }

  return {
    clockGroup,
    lampGroup,
    mugGroup, mugShadow, keysGroup, keysShadow, badgeShadow, receiptShadow, inkPad, inkFoam,
    stampGroup,
    stampRestPos,
    update,
    dispose,
  };
}
