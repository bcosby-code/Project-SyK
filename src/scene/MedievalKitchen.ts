import * as THREE from 'three';
import {
  createContactShadowTexture,
  createFloorTextures,
  createStarrySkyTexture,
  createStoneCooktopTextures,
  createStoneWallTextures,
  createWoodTextures,
} from './textures';
import type { HeatLevel } from '../game/cookingEngine';

export interface KitchenHandles {
  group: THREE.Group;
  cauldronWorldPos: THREE.Vector3;
  servingPassPos: THREE.Vector3;
  waiterStopPos: THREE.Vector3;
  waiterSpawnPos: THREE.Vector3;
  update: (dt: number, elapsed: number, state: {
    heatLevel: HeatLevel;
    stirSpeed: number;
    enchanted: boolean;
    liquidColor: THREE.Color;
  }) => void;
  dispose: () => void;
}

export function buildMedievalKitchen(maxAnisotropy = 4): KitchenHandles {
  const group = new THREE.Group();
  group.name = 'MedievalKitchen';

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  const stoneTopTex = createStoneCooktopTextures(maxAnisotropy);
  const wallTex = createStoneWallTextures(maxAnisotropy);
  const woodTex = createWoodTextures(maxAnisotropy);
  const floorTex = createFloorTextures(maxAnisotropy);
  const shadowTex = track(createContactShadowTexture());
  const skyTex = track(createStarrySkyTexture());

  track(stoneTopTex.map);
  track(stoneTopTex.bumpMap);
  track(wallTex.map);
  track(wallTex.bumpMap);
  track(woodTex.map);
  track(woodTex.bumpMap);
  track(floorTex.map);
  track(floorTex.bumpMap);

  // Shared PBR Materials with distinct roughness/metalness variation
  const cooktopMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: stoneTopTex.map,
      bumpMap: stoneTopTex.bumpMap,
      bumpScale: 0.025,
      roughness: 0.82,
      metalness: 0.06,
    }),
  );
  const wallMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd9cbb8,
      map: wallTex.map,
      bumpMap: wallTex.bumpMap,
      bumpScale: 0.032,
      roughness: 0.92,
      metalness: 0.04,
    }),
  );
  const woodMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd8c3aa,
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.024,
      roughness: 0.74,
      metalness: 0.05,
    }),
  );
  const floorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xc9bdb0,
      map: floorTex.map,
      bumpMap: floorTex.bumpMap,
      bumpScale: 0.022,
      roughness: 0.88,
      metalness: 0.05,
    }),
  );
  const ironMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x26282e,
      roughness: 0.42,
      metalness: 0.84,
    }),
  );
  const copperMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xa44a20,
      roughness: 0.36,
      metalness: 0.82,
    }),
  );
  const brassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd9a84e,
      roughness: 0.25,
      metalness: 0.9,
    }),
  );
  const curtainMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x7c1d28,
      roughness: 0.85,
      metalness: 0.02,
    }),
  );
  const waxMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf4e8c8,
      roughness: 0.65,
      metalness: 0.0,
    }),
  );
  const flameMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: 0xff7b00,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    }),
  );
  const emberMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b120c,
      emissive: 0xff4500,
      emissiveIntensity: 1.4,
      roughness: 0.85,
    }),
  );
  const liquidMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.95,
      roughness: 0.16,
      metalness: 0.12,
    }),
  );
  const runeRingMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.25,
      roughness: 0.3,
      metalness: 0.7,
      transparent: true,
      opacity: 0.65,
    }),
  );
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    }),
  );

  // 1. Flagstone Floor & Cozy Hearth Rug
  const floorGeo = track(new THREE.PlaneGeometry(7.2, 7.2));
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  const rugGeo = track(new THREE.BoxGeometry(2.1, 0.018, 1.15));
  const rugMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x6f2232,
      roughness: 0.94,
      metalness: 0.0,
    }),
  );
  const rug = new THREE.Mesh(rugGeo, rugMat);
  rug.position.set(0, 0.012, -0.05);
  rug.receiveShadow = true;
  group.add(rug);

  const rugTrimGeo = track(new THREE.BoxGeometry(1.94, 0.02, 1.0));
  const rugTrimMat = track(
    new THREE.MeshStandardMaterial({ color: 0xba8d3e, roughness: 0.82 }),
  );
  const rugTrim = new THREE.Mesh(rugTrimGeo, rugTrimMat);
  rugTrim.position.set(0, 0.014, -0.05);
  group.add(rugTrim);

  const rugInnerGeo = track(new THREE.BoxGeometry(1.78, 0.022, 0.86));
  const rugInner = new THREE.Mesh(rugInnerGeo, rugMat);
  rugInner.position.set(0, 0.016, -0.05);
  group.add(rugInner);

  // 2. Medieval Stone Walls & Timber Pillars (Full 360 room so VR look-around feels complete)
  const backWallGeo = track(new THREE.BoxGeometry(7.2, 4.1, 0.24));
  const backWall = new THREE.Mesh(backWallGeo, wallMat);
  backWall.position.set(0, 2.05, -2.55);
  backWall.receiveShadow = true;
  group.add(backWall);

  const frontWall = new THREE.Mesh(backWallGeo, wallMat);
  frontWall.position.set(0, 2.05, 3.2);
  group.add(frontWall);

  const sideWallGeo = track(new THREE.BoxGeometry(0.24, 4.1, 6.0));
  const leftWall = new THREE.Mesh(sideWallGeo, wallMat);
  leftWall.position.set(-3.45, 2.05, 0.3);
  leftWall.receiveShadow = true;
  group.add(leftWall);

  // Right wall split around Dining Hall Archway (waiter entry!)
  const rightWallFrontGeo = track(new THREE.BoxGeometry(0.24, 4.1, 3.3));
  const rightWallFront = new THREE.Mesh(rightWallFrontGeo, wallMat);
  rightWallFront.position.set(3.45, 2.05, 1.65);
  group.add(rightWallFront);

  const rightWallTopGeo = track(new THREE.BoxGeometry(0.24, 1.45, 2.6));
  const rightWallTop = new THREE.Mesh(rightWallTopGeo, wallMat);
  rightWallTop.position.set(3.45, 3.38, -1.25);
  group.add(rightWallTop);

  // Dining hall warm backdrop alcove beyond the archway so Waiter walks from a real space
  const alcoveBackGeo = track(new THREE.BoxGeometry(0.2, 3.2, 3.0));
  const alcoveMat = track(
    new THREE.MeshStandardMaterial({ color: 0x2a1d19, roughness: 0.92 }),
  );
  const alcoveBack = new THREE.Mesh(alcoveBackGeo, alcoveMat);
  alcoveBack.position.set(4.6, 1.6, -1.25);
  group.add(alcoveBack);

  // Archway Stone Jambs & Velvet Tavern Curtains
  const jambGeo = track(new THREE.BoxGeometry(0.38, 2.75, 0.34));
  const jambLeft = new THREE.Mesh(jambGeo, cooktopMat);
  jambLeft.position.set(3.38, 1.375, -0.05);
  group.add(jambLeft);
  const jambRight = new THREE.Mesh(jambGeo, cooktopMat);
  jambRight.position.set(3.38, 1.375, -2.35);
  group.add(jambRight);

  const lintelGeo = track(new THREE.BoxGeometry(0.42, 0.32, 2.68));
  const lintel = new THREE.Mesh(lintelGeo, woodMat);
  lintel.position.set(3.38, 2.72, -1.2);
  group.add(lintel);

  const curtainGeo = track(new THREE.CylinderGeometry(0.14, 0.22, 2.55, 12));
  const curtainA = new THREE.Mesh(curtainGeo, curtainMat);
  curtainA.position.set(3.26, 1.32, -0.22);
  group.add(curtainA);
  const curtainB = new THREE.Mesh(curtainGeo, curtainMat);
  curtainB.position.set(3.26, 1.32, -2.18);
  group.add(curtainB);

  // Corner & mid timber pillars
  const pillarGeo = track(new THREE.BoxGeometry(0.28, 4.0, 0.28));
  const pillarCoords: Array<[number, number]> = [
    [-3.3, -2.4],
    [3.3, -2.4],
    [-3.3, 0.4],
    [-3.3, 3.0],
    [3.3, 3.0],
  ];
  for (const [px, pz] of pillarCoords) {
    const p = new THREE.Mesh(pillarGeo, woodMat);
    p.position.set(px, 2.0, pz);
    group.add(p);
  }

  // 3. Vaulted Timber Ceiling & Starlit Clerestory (Rewards looking UP!)
  const ceilingGeo = track(new THREE.PlaneGeometry(7.2, 6.2));
  const ceilingMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x35251a,
      roughness: 0.9,
      side: THREE.DoubleSide,
    }),
  );
  const ceiling = new THREE.Mesh(ceilingGeo, ceilingMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, 3.95, 0.3);
  group.add(ceiling);

  const rafterGeo = track(new THREE.BoxGeometry(7.0, 0.22, 0.24));
  for (let i = 0; i < 4; i++) {
    const rafter = new THREE.Mesh(rafterGeo, woodMat);
    rafter.position.set(0, 3.65, -1.8 + i * 1.45);
    group.add(rafter);
  }

  // Gothic Leaded Window on Left-Back Wall showing Starry Twilight Sky
  const windowGroup = new THREE.Group();
  windowGroup.position.set(-1.95, 2.25, -2.41);
  const skyPaneGeo = track(new THREE.PlaneGeometry(1.1, 1.35));
  const skyPaneMat = track(
    new THREE.MeshBasicMaterial({ map: skyTex }),
  );
  const skyPane = new THREE.Mesh(skyPaneGeo, skyPaneMat);
  windowGroup.add(skyPane);

  const mullionV = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 1.38, 0.08)), woodMat);
  windowGroup.add(mullionV);
  const mullionH = new THREE.Mesh(track(new THREE.BoxGeometry(1.14, 0.06, 0.08)), woodMat);
  mullionH.position.y = 0.1;
  windowGroup.add(mullionH);
  const sill = new THREE.Mesh(track(new THREE.BoxGeometry(1.3, 0.12, 0.24)), cooktopMat);
  sill.position.set(0, -0.7, 0.06);
  windowGroup.add(sill);
  group.add(windowGroup);

  // 4. Hanging Medieval Wrought-Iron Candle Chandelier (Directly above — spectacular when panning UP!)
  const chandelier = new THREE.Group();
  chandelier.position.set(0, 2.52, -0.95);
  const wheelRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.68, 0.035, 10, 32)),
    ironMat,
  );
  wheelRing.rotation.x = Math.PI / 2;
  chandelier.add(wheelRing);

  const innerWheel = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.32, 0.02, 8, 24)),
    brassMat,
  );
  innerWheel.rotation.x = Math.PI / 2;
  chandelier.add(innerWheel);

  const chainGeo = track(new THREE.CylinderGeometry(0.015, 0.015, 1.35, 8));
  const centerChain = new THREE.Mesh(chainGeo, ironMat);
  centerChain.position.y = 0.72;
  chandelier.add(centerChain);

  const spokeGeo = track(new THREE.CylinderGeometry(0.014, 0.014, 1.36, 8));
  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(spokeGeo, ironMat);
    spoke.rotation.z = Math.PI / 2;
    spoke.rotation.y = (i * Math.PI) / 4;
    chandelier.add(spoke);
  }

  const candleFlames: THREE.Mesh[] = [];
  const candleGeo = track(new THREE.CylinderGeometry(0.025, 0.028, 0.14, 10));
  const flameGeo = track(new THREE.ConeGeometry(0.024, 0.075, 8));
  const dripPlateGeo = track(new THREE.CylinderGeometry(0.055, 0.04, 0.016, 12));

  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const cx = Math.cos(angle) * 0.68;
    const cz = Math.sin(angle) * 0.68;

    const plate = new THREE.Mesh(dripPlateGeo, brassMat);
    plate.position.set(cx, 0.035, cz);
    chandelier.add(plate);

    const candle = new THREE.Mesh(candleGeo, waxMat);
    candle.position.set(cx, 0.11, cz);
    chandelier.add(candle);

    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(cx, 0.215, cz);
    chandelier.add(flame);
    candleFlames.push(flame);
  }
  group.add(chandelier);

  // Hanging Copper Pot Rack (Back-overhead, visible looking up!)
  const potRack = new THREE.Group();
  potRack.position.set(0, 2.28, -1.52);
  const rackBar = new THREE.Mesh(track(new THREE.BoxGeometry(1.75, 0.045, 0.06)), ironMat);
  potRack.add(rackBar);

  const panBodyGeo = track(new THREE.CylinderGeometry(0.14, 0.12, 0.04, 18));
  const panHandleGeo = track(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 8));
  const panOffsets = [-0.62, -0.22, 0.22, 0.62];
  panOffsets.forEach((ox, idx) => {
    const pan = new THREE.Group();
    pan.position.set(ox, -0.24 - (idx % 2) * 0.05, 0);
    const body = new THREE.Mesh(panBodyGeo, copperMat);
    body.rotation.x = Math.PI / 2;
    pan.add(body);
    const handle = new THREE.Mesh(panHandleGeo, ironMat);
    handle.position.y = 0.19;
    pan.add(handle);
    potRack.add(pan);
  });
  group.add(potRack);

  // 5. HERO CENTERPIECE: Carved Stone Cooktop Island & Hearth Alcove
  const cooktopGroup = new THREE.Group();
  cooktopGroup.name = 'StoneCooktop';
  cooktopGroup.position.set(0, 0, -1.05);

  // Contact shadow under island
  const islandShadow = new THREE.Mesh(track(new THREE.PlaneGeometry(2.65, 1.35)), shadowMat);
  islandShadow.rotation.x = -Math.PI / 2;
  islandShadow.position.y = 0.008;
  cooktopGroup.add(islandShadow);

  // Left & right carved stone piers supporting the cooktop
  const pierGeo = track(new THREE.BoxGeometry(0.56, 0.82, 0.82));
  const leftPier = new THREE.Mesh(pierGeo, cooktopMat);
  leftPier.position.set(-0.78, 0.41, 0);
  leftPier.castShadow = true;
  leftPier.receiveShadow = true;
  cooktopGroup.add(leftPier);

  const rightPier = new THREE.Mesh(pierGeo, cooktopMat);
  rightPier.position.set(0.78, 0.41, 0);
  rightPier.castShadow = true;
  rightPier.receiveShadow = true;
  cooktopGroup.add(rightPier);

  // Back wall of hearth alcove
  const hearthBack = new THREE.Mesh(track(new THREE.BoxGeometry(1.15, 0.82, 0.16)), wallMat);
  hearthBack.position.set(0, 0.41, -0.34);
  cooktopGroup.add(hearthBack);

  // Thick Beveled Stone Cooktop Slab (top surface strictly at y = 0.92m!)
  const slabGeo = track(new THREE.BoxGeometry(2.26, 0.1, 0.96));
  const slab = new THREE.Mesh(slabGeo, cooktopMat);
  slab.position.set(0, 0.87, 0);
  slab.castShadow = true;
  slab.receiveShadow = true;
  cooktopGroup.add(slab);

  // Decorative hammered brass trim along front edge of stone cooktop
  const frontTrim = new THREE.Mesh(track(new THREE.BoxGeometry(2.28, 0.025, 0.025)), brassMat);
  frontTrim.position.set(0, 0.905, 0.485);
  cooktopGroup.add(frontTrim);

  // Hearth Firewood & Glowing Ember Bed under the Stone Cooktop (Visible when looking DOWN!)
  const logGeo = track(new THREE.CylinderGeometry(0.06, 0.065, 0.65, 10));
  const logMat = track(
    new THREE.MeshStandardMaterial({ color: 0x3b2316, roughness: 0.92 }),
  );
  const logA = new THREE.Mesh(logGeo, logMat);
  logA.rotation.z = Math.PI / 2;
  logA.rotation.y = 0.25;
  logA.position.set(-0.04, 0.14, 0.04);
  cooktopGroup.add(logA);

  const logB = new THREE.Mesh(logGeo, logMat);
  logB.rotation.z = Math.PI / 2;
  logB.rotation.y = -0.3;
  logB.position.set(0.05, 0.22, -0.02);
  cooktopGroup.add(logB);

  const emberBed = new THREE.Mesh(track(new THREE.DodecahedronGeometry(0.28, 1)), emberMat);
  emberBed.scale.set(1.4, 0.45, 0.9);
  emberBed.position.set(0, 0.14, 0.0);
  cooktopGroup.add(emberBed);

  // Hearth flame tongues under the cooktop
  const hearthFlames: THREE.Mesh[] = [];
  const hearthFlameGeo = track(new THREE.ConeGeometry(0.08, 0.26, 8));
  for (let i = 0; i < 5; i++) {
    const hf = new THREE.Mesh(hearthFlameGeo, flameMat);
    hf.position.set((i - 2) * 0.11, 0.28, (i % 2 === 0 ? 0.03 : -0.04));
    cooktopGroup.add(hf);
    hearthFlames.push(hf);
  }

  // Iron grate bars across the stone hearth front
  const grateBarGeo = track(new THREE.CylinderGeometry(0.012, 0.012, 0.65, 8));
  for (let i = -2; i <= 2; i++) {
    const bar = new THREE.Mesh(grateBarGeo, ironMat);
    bar.position.set(i * 0.18, 0.4, 0.38);
    cooktopGroup.add(bar);
  }

  // 6. Bubbling Wrought-Iron Cauldron on the Stone Cooktop
  const cauldronGroup = new THREE.Group();
  cauldronGroup.name = 'AlchemistCauldron';
  cauldronGroup.position.set(0, 0.92, -0.08);

  // Rune circle engraved around cauldron base
  const runeRing = new THREE.Mesh(
    track(new THREE.RingGeometry(0.24, 0.295, 32)),
    runeRingMat,
  );
  runeRing.rotation.x = -Math.PI / 2;
  runeRing.position.y = 0.004;
  cauldronGroup.add(runeRing);

  // Lathe-turned cauldron belly for authentic medieval curved profile
  const lathePoints = [
    new THREE.Vector2(0.0, 0.02),
    new THREE.Vector2(0.14, 0.025),
    new THREE.Vector2(0.22, 0.11),
    new THREE.Vector2(0.23, 0.22),
    new THREE.Vector2(0.185, 0.28),
    new THREE.Vector2(0.21, 0.305),
    new THREE.Vector2(0.19, 0.31),
    new THREE.Vector2(0.165, 0.27),
  ];
  const cauldronBodyGeo = track(new THREE.LatheGeometry(lathePoints, 28));
  const cauldronBody = new THREE.Mesh(cauldronBodyGeo, ironMat);
  cauldronBody.castShadow = true;
  cauldronBody.receiveShadow = true;
  cauldronGroup.add(cauldronBody);

  // Brass side handles on cauldron
  const handleGeo = track(new THREE.TorusGeometry(0.042, 0.01, 8, 16));
  const handleL = new THREE.Mesh(handleGeo, brassMat);
  handleL.position.set(-0.22, 0.23, 0);
  handleL.rotation.y = Math.PI / 2;
  cauldronGroup.add(handleL);
  const handleR = new THREE.Mesh(handleGeo, brassMat);
  handleR.position.set(0.22, 0.23, 0);
  handleR.rotation.y = Math.PI / 2;
  cauldronGroup.add(handleR);

  // Glowing Magical Liquid Surface inside Cauldron
  const liquidGeo = track(new THREE.CircleGeometry(0.175, 24));
  const liquidMesh = new THREE.Mesh(liquidGeo, liquidMat);
  liquidMesh.rotation.x = -Math.PI / 2;
  liquidMesh.position.y = 0.265;
  cauldronGroup.add(liquidMesh);

  // Animated Brass Stirring Ladle
  const ladlePivot = new THREE.Group();
  ladlePivot.position.set(0, 0.26, 0);
  const ladleShaft = new THREE.Mesh(track(new THREE.CylinderGeometry(0.008, 0.011, 0.42, 8)), woodMat);
  ladleShaft.position.set(0.06, 0.12, 0);
  ladleShaft.rotation.z = -0.34;
  ladlePivot.add(ladleShaft);
  const ladleCup = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.036, 12, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55)),
    brassMat,
  );
  ladleCup.position.set(0.0, -0.05, 0);
  ladlePivot.add(ladleCup);
  cauldronGroup.add(ladlePivot);

  cooktopGroup.add(cauldronGroup);

  // 7. Serving Pass Slate Plinth & Brass Service Bell (Right side of Stone Cooktop)
  const passGroup = new THREE.Group();
  passGroup.position.set(0.76, 0.92, -0.22);
  const passMat = track(
    new THREE.MeshStandardMaterial({ color: 0x3b3835, roughness: 0.48, metalness: 0.25 }),
  );
  const passPlinth = new THREE.Mesh(track(new THREE.CylinderGeometry(0.2, 0.22, 0.026, 24)), passMat);
  passPlinth.position.y = 0.013;
  passGroup.add(passPlinth);

  const passRim = new THREE.Mesh(track(new THREE.TorusGeometry(0.2, 0.009, 8, 28)), brassMat);
  passRim.rotation.x = Math.PI / 2;
  passRim.position.y = 0.026;
  passGroup.add(passRim);

  // Cute Brass Service Bell beside the pass ("Hands!")
  const bellBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.042, 0.046, 0.014, 16)), ironMat);
  bellBase.position.set(0.21, 0.007, 0.14);
  passGroup.add(bellBase);
  const bellDome = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.038, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55)),
    brassMat,
  );
  bellDome.position.set(0.21, 0.014, 0.14);
  passGroup.add(bellDome);
  const bellButton = new THREE.Mesh(track(new THREE.CylinderGeometry(0.01, 0.01, 0.012, 10)), brassMat);
  bellButton.position.set(0.21, 0.054, 0.14);
  passGroup.add(bellButton);

  cooktopGroup.add(passGroup);

  // Stone Chimney Hood & Spice Shelf behind the cooktop
  const hoodGeo = track(new THREE.CylinderGeometry(0.55, 1.12, 1.7, 4));
  const hood = new THREE.Mesh(hoodGeo, cooktopMat);
  hood.rotation.y = Math.PI / 4;
  hood.position.set(0, 3.05, -2.05);
  group.add(hood);

  // Wooden apothecary shelf on back-right wall with glowing elixir bottles
  const shelf = new THREE.Mesh(track(new THREE.BoxGeometry(1.45, 0.06, 0.28)), woodMat);
  shelf.position.set(1.65, 1.82, -2.32);
  group.add(shelf);

  const bottleGeo = track(new THREE.CylinderGeometry(0.04, 0.055, 0.17, 12));
  const corkGeo = track(new THREE.CylinderGeometry(0.02, 0.018, 0.04, 8));
  const potionColors = [0x4ea8de, 0xf94144, 0x9d4edd, 0x2ec4b6, 0xf59e0b];
  potionColors.forEach((col, i) => {
    const pMat = track(
      new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 0.45,
        roughness: 0.18,
        metalness: 0.1,
      }),
    );
    const bottle = new THREE.Mesh(bottleGeo, pMat);
    bottle.position.set(1.15 + i * 0.24, 1.94, -2.3);
    group.add(bottle);

    const cork = new THREE.Mesh(corkGeo, woodMat);
    cork.position.set(1.15 + i * 0.24, 2.04, -2.3);
    group.add(cork);
  });

  // Wall Torch Sconces flanking the kitchen
  const sconcePositions: Array<[number, number, number]> = [
    [-3.26, 2.05, -0.9],
    [3.26, 2.05, 0.85],
    [0.0, 2.25, 3.0],
  ];
  const bracketGeo = track(new THREE.BoxGeometry(0.08, 0.26, 0.08));
  for (const [sx, sy, sz] of sconcePositions) {
    const bracket = new THREE.Mesh(bracketGeo, ironMat);
    bracket.position.set(sx, sy, sz);
    group.add(bracket);
    const sFlame = new THREE.Mesh(flameGeo, flameMat);
    sFlame.scale.setScalar(1.35);
    sFlame.position.set(sx, sy + 0.19, sz);
    group.add(sFlame);
    candleFlames.push(sFlame);
  }

  group.add(cooktopGroup);

  const cauldronWorldPos = new THREE.Vector3(0, 1.19, -1.13);
  const servingPassPos = new THREE.Vector3(0.76, 0.948, -1.27);
  const waiterStopPos = new THREE.Vector3(1.16, 0, -1.16);
  const waiterSpawnPos = new THREE.Vector3(2.95, 0, -1.2);

  let ladleAngle = 0;

  return {
    group,
    cauldronWorldPos,
    servingPassPos,
    waiterStopPos,
    waiterSpawnPos,
    update: (dt, elapsed, state) => {
      // Gentle chandelier sway & candle flicker
      chandelier.rotation.z = Math.sin(elapsed * 0.6) * 0.015;
      for (let i = 0; i < candleFlames.length; i++) {
        const f = candleFlames[i];
        const flicker = 0.88 + Math.sin(elapsed * 9.5 + i * 1.7) * 0.14;
        f.scale.y = flicker;
      }

      // Hearth flame intensity scales with cauldron heat level
      const heatBoost =
        state.heatLevel === 'dragonfire' ? 1.85 : state.heatLevel === 'simmer' ? 1.35 : 0.95;
      emberMat.emissiveIntensity = 1.0 + heatBoost * 0.55 + Math.sin(elapsed * 6.5) * 0.2;
      for (let i = 0; i < hearthFlames.length; i++) {
        const hf = hearthFlames[i];
        hf.scale.y = heatBoost * (0.85 + Math.sin(elapsed * 11 + i * 2.1) * 0.25);
        hf.scale.x = 0.9 + Math.cos(elapsed * 8 + i) * 0.15;
      }

      // Liquid color smooth interpolation & bubble bob
      liquidMat.color.lerp(state.liquidColor, Math.min(1, dt * 4));
      liquidMat.emissive.lerp(state.liquidColor, Math.min(1, dt * 4));
      liquidMat.emissiveIntensity = 0.65 + heatBoost * 0.35;
      liquidMesh.position.y = 0.262 + Math.sin(elapsed * (3 + heatBoost * 2)) * 0.006;

      // Ladle stirring rotation
      const spinRate = 0.7 + state.stirSpeed * 2.4;
      ladleAngle += dt * spinRate;
      ladlePivot.rotation.y = ladleAngle;

      // Enchantment rune ring glow
      const targetRuneEmissive = state.enchanted ? 2.2 : 0.25;
      runeRingMat.emissiveIntensity = THREE.MathUtils.lerp(
        runeRingMat.emissiveIntensity,
        targetRuneEmissive,
        Math.min(1, dt * 5),
      );
      runeRing.rotation.z = elapsed * (state.enchanted ? 1.2 : 0.2);
    },
    dispose: () => {
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}
