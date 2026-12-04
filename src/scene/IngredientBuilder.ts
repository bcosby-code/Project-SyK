import * as THREE from 'three';
import * as xb from 'xrblocks';
import type { CraftedDish, IngredientDef, IngredientId } from '../game/cookingEngine';

/**
 * Interactive 3D whimsical ingredient perched on the stone cooktop.
 * Supports XR Blocks gesture selection (pinch, point, direct touch, mouse click).
 */
export class WhimsicalIngredientActor extends xb.Script {
  readonly def: IngredientDef;
  private readonly onPick: (id: IngredientId) => void;
  private readonly visuals = new THREE.Group();
  private readonly selectionRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshStandardMaterial>;
  private readonly lockDome?: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private readonly basePos = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();
  private isSelected = false;
  private isHovered = false;
  private isUnlocked = true;
  private hopProgress = 1;
  private bobPhase = 0;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  constructor(
    def: IngredientDef,
    position: THREE.Vector3,
    onPick: (id: IngredientId) => void,
  ) {
    super();
    this.def = def;
    this.onPick = onPick;
    this.name = `Ingredient: ${def.name}`;
    this.position.copy(position);
    this.basePos.copy(position);
    this.targetPos.copy(position);
    this.bobPhase = def.cooktopSlot * 1.15;

    // Grounded carved wooden/stone coaster plate
    const coasterGeo = this.track(new THREE.CylinderGeometry(0.088, 0.096, 0.016, 20));
    const coasterMat = this.track(
      new THREE.MeshStandardMaterial({
        color: def.rarity === 'rare' ? 0xc99a3a : 0x5c4330,
        roughness: def.rarity === 'rare' ? 0.3 : 0.78,
        metalness: def.rarity === 'rare' ? 0.78 : 0.08,
      }),
    );
    const coaster = new THREE.Mesh(coasterGeo, coasterMat);
    coaster.position.y = 0.008;
    coaster.receiveShadow = true;
    this.add(coaster);

    // Selection glow ring right around the coaster
    const ringGeo = this.track(new THREE.RingGeometry(0.092, 0.118, 28));
    const ringMat = this.track(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(def.glowHex),
        emissive: new THREE.Color(def.glowHex),
        emissiveIntensity: 0.35,
        roughness: 0.25,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.55,
      }),
    );
    this.selectionRing = new THREE.Mesh(ringGeo, ringMat);
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.position.y = 0.012;
    this.add(this.selectionRing);

    // Build bespoke multi-part 3D whimsical sculpture
    this.buildVisualModel();
    this.visuals.position.y = 0.018;
    this.add(this.visuals);

    // Generous invisible hit proxy so pinching/pointing in VR is effortless
    const hitGeo = this.track(new THREE.CylinderGeometry(0.11, 0.11, 0.22, 12));
    const hitMat = this.track(
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      }),
    );
    const hitProxy = new THREE.Mesh(hitGeo, hitMat);
    hitProxy.position.y = 0.11;
    this.add(hitProxy);

    // Optional arcane seal dome for rare ingredients while locked
    if (def.rarity === 'rare') {
      const domeGeo = this.track(
        new THREE.SphereGeometry(0.105, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      );
      const domeMat = this.track(
        new THREE.MeshStandardMaterial({
          color: 0xa8dadc,
          emissive: 0x3b82f6,
          emissiveIntensity: 0.25,
          transparent: true,
          opacity: 0.38,
          roughness: 0.1,
          metalness: 0.2,
          depthWrite: false,
        }),
      );
      this.lockDome = new THREE.Mesh(domeGeo, domeMat);
      this.lockDome.position.y = 0.016;
      this.add(this.lockDome);
      this.isUnlocked = false;
    }
  }

  private track<T extends { dispose: () => void }>(res: T): T {
    this.disposables.push(res);
    return res;
  }

  private buildVisualModel(): void {
    const primaryColor = new THREE.Color(this.def.colorHex);
    const glowColor = new THREE.Color(this.def.glowHex);

    switch (this.def.id) {
      case 'mooncap': {
        // 1. Curved luminous cream stem
        const stemCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(0.012, 0.045, 0.008),
          new THREE.Vector3(-0.006, 0.095, 0),
        ]);
        const stemMat = this.track(
          new THREE.MeshStandardMaterial({ color: 0xe6e8f0, roughness: 0.72 }),
        );
        this.visuals.add(
          new THREE.Mesh(this.track(new THREE.TubeGeometry(stemCurve, 12, 0.02, 10, false)), stemMat),
        );
        // 2. Bioluminescent azure dome cap
        const capMat = this.track(
          new THREE.MeshStandardMaterial({
            color: primaryColor,
            emissive: glowColor,
            emissiveIntensity: 0.42,
            roughness: 0.32,
          }),
        );
        const cap = new THREE.Mesh(
          this.track(new THREE.SphereGeometry(0.068, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.58)),
          capMat,
        );
        cap.position.y = 0.075;
        this.visuals.add(cap);
        // 3. Underside gills
        const gillMat = this.track(
          new THREE.MeshStandardMaterial({
            color: 0xc2f0ff,
            emissive: 0x60d5ff,
            emissiveIntensity: 0.3,
            roughness: 0.55,
          }),
        );
        const gills = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.062, 0.02, 0.016, 18)), gillMat);
        gills.position.y = 0.078;
        this.visuals.add(gills);
        // 4. Glowing moon spots on cap
        const spotMat = this.track(
          new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: glowColor, emissiveIntensity: 1.2 }),
        );
        const spotGeo = this.track(new THREE.SphereGeometry(0.011, 8, 8));
        const spots: Array<[number, number, number]> = [
          [0.036, 0.12, 0.022],
          [-0.032, 0.125, 0.024],
          [0.0, 0.136, -0.028],
          [0.022, 0.112, -0.042],
        ];
        for (const [x, y, z] of spots) {
          const s = new THREE.Mesh(spotGeo, spotMat);
          s.position.set(x, y, z);
          this.visuals.add(s);
        }
        // 5. Tiny twin sprout mushroom beside it
        const miniStem = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.008, 0.01, 0.04, 8)), stemMat);
        miniStem.position.set(-0.045, 0.02, 0.03);
        miniStem.rotation.z = 0.25;
        this.visuals.add(miniStem);
        const miniCap = new THREE.Mesh(
          this.track(new THREE.SphereGeometry(0.026, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)),
          capMat,
        );
        miniCap.position.set(-0.052, 0.035, 0.03);
        this.visuals.add(miniCap);
        break;
      }

      case 'ember_pepper': {
        // Curved fiery crimson pepper body
        const bodyCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.025, 0.022, 0.01),
          new THREE.Vector3(0.015, 0.045, 0.0),
          new THREE.Vector3(0.036, 0.095, -0.01),
          new THREE.Vector3(0.005, 0.145, 0.0),
        ]);
        const pepperMat = this.track(
          new THREE.MeshStandardMaterial({
            color: primaryColor,
            emissive: 0xd9381e,
            emissiveIntensity: 0.45,
            roughness: 0.22,
            metalness: 0.1,
          }),
        );
        const body = new THREE.Mesh(
          this.track(new THREE.TubeGeometry(bodyCurve, 16, 0.028, 12, false)),
          pepperMat,
        );
        this.visuals.add(body);

        // Tapered fiery tip
        const tip = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.028, 0.05, 12)), pepperMat);
        tip.position.set(-0.044, 0.018, 0.014);
        tip.rotation.z = 1.25;
        this.visuals.add(tip);

        // Golden calyx crown & curled stem
        const crownMat = this.track(
          new THREE.MeshStandardMaterial({ color: 0x3a7d44, roughness: 0.65 }),
        );
        const crown = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.032, 0.03, 7)), crownMat);
        crown.position.set(0.005, 0.155, 0);
        this.visuals.add(crown);

        const stem = new THREE.Mesh(
          this.track(new THREE.TorusGeometry(0.018, 0.005, 8, 12, Math.PI * 1.15)),
          crownMat,
        );
        stem.position.set(-0.005, 0.174, 0);
        this.visuals.add(stem);

        // Floating glowing ember sparks around pepper
        const sparkMat = this.track(
          new THREE.MeshStandardMaterial({ color: 0xffe066, emissive: glowColor, emissiveIntensity: 1.6 }),
        );
        const sparkGeo = this.track(new THREE.OctahedronGeometry(0.01, 0));
        const sparks: Array<[number, number, number]> = [
          [-0.045, 0.11, 0.03],
          [0.055, 0.08, -0.025],
          [0.02, 0.175, 0.035],
        ];
        for (const [x, y, z] of sparks) {
          const sp = new THREE.Mesh(sparkGeo, sparkMat);
          sp.position.set(x, y, z);
          this.visuals.add(sp);
        }
        break;
      }

      case 'starlight_berry': {
        // Crystalline astral berry cluster
        const berryMat = this.track(
          new THREE.MeshStandardMaterial({
            color: primaryColor,
            emissive: 0x7b2cbf,
            emissiveIntensity: 0.5,
            roughness: 0.18,
            metalness: 0.28,
            flatShading: true,
          }),
        );
        const leafMat = this.track(
          new THREE.MeshStandardMaterial({
            color: 0x2a9d8f,
            roughness: 0.55,
            metalness: 0.15,
          }),
        );
        const haloMat = this.track(
          new THREE.MeshStandardMaterial({
            color: glowColor,
            emissive: glowColor,
            emissiveIntensity: 1.1,
            roughness: 0.2,
            metalness: 0.8,
          }),
        );

        const mainBerry = new THREE.Mesh(this.track(new THREE.IcosahedronGeometry(0.046, 0)), berryMat);
        mainBerry.position.set(0, 0.068, 0);
        this.visuals.add(mainBerry);

        const subCoords: Array<[number, number, number, number]> = [
          [-0.038, 0.038, 0.02, 0.028],
          [0.038, 0.042, 0.018, 0.03],
          [0.0, 0.04, -0.04, 0.027],
        ];
        for (const [x, y, z, r] of subCoords) {
          const b = new THREE.Mesh(this.track(new THREE.IcosahedronGeometry(r, 0)), berryMat);
          b.position.set(x, y, z);
          this.visuals.add(b);
        }

        // Fan of crystalline leaves
        const leafGeo = this.track(new THREE.ConeGeometry(0.022, 0.068, 4));
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + 0.4;
          const leaf = new THREE.Mesh(leafGeo, leafMat);
          leaf.position.set(Math.cos(a) * 0.045, 0.022, Math.sin(a) * 0.045);
          leaf.rotation.z = -Math.cos(a) * 0.9;
          leaf.rotation.x = Math.sin(a) * 0.9;
          this.visuals.add(leaf);
        }

        // Tilted astral gold halo ring
        const halo = new THREE.Mesh(this.track(new THREE.TorusGeometry(0.062, 0.005, 8, 24)), haloMat);
        halo.position.y = 0.088;
        halo.rotation.x = Math.PI * 0.36;
        halo.rotation.y = 0.4;
        this.visuals.add(halo);
        break;
      }

      case 'whisper_herb': {
        // Miniature terracotta alchemist pot
        const potMat = this.track(
          new THREE.MeshStandardMaterial({ color: 0xb55d3c, roughness: 0.82 }),
        );
        const pot = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.046, 0.032, 0.052, 14)), potMat);
        pot.position.y = 0.026;
        this.visuals.add(pot);
        const potRim = new THREE.Mesh(this.track(new THREE.TorusGeometry(0.046, 0.008, 8, 16)), potMat);
        potRim.rotation.x = Math.PI / 2;
        potRim.position.y = 0.05;
        this.visuals.add(potRim);

        // Swirling verdant herb fronds
        const herbMat = this.track(
          new THREE.MeshStandardMaterial({
            color: primaryColor,
            emissive: 0x10b981,
            emissiveIntensity: 0.32,
            roughness: 0.48,
          }),
        );
        const frondGeo = this.track(new THREE.ConeGeometry(0.018, 0.11, 5));
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const frond = new THREE.Mesh(frondGeo, herbMat);
          frond.position.set(Math.cos(a) * 0.024, 0.092, Math.sin(a) * 0.024);
          frond.rotation.z = -Math.cos(a) * 0.42;
          frond.rotation.x = Math.sin(a) * 0.42;
          this.visuals.add(frond);
        }
        // Floating glowing pollen motes
        const moteMat = this.track(
          new THREE.MeshStandardMaterial({ color: glowColor, emissive: glowColor, emissiveIntensity: 1.4 }),
        );
        const moteGeo = this.track(new THREE.SphereGeometry(0.008, 8, 8));
        [
          [0.035, 0.15, 0.01],
          [-0.03, 0.165, -0.02],
          [0.0, 0.18, 0.025],
        ].forEach(([x, y, z]) => {
          const m = new THREE.Mesh(moteGeo, moteMat);
          m.position.set(x, y, z);
          this.visuals.add(m);
        });
        break;
      }

      case 'dragon_truffle': {
        // Obsidian-bronze plated dragonscale truffle
        const truffleMat = this.track(
          new THREE.MeshStandardMaterial({
            color: 0x4b3621,
            roughness: 0.58,
            metalness: 0.35,
            flatShading: true,
          }),
        );
        const scaleMat = this.track(
          new THREE.MeshStandardMaterial({
            color: primaryColor,
            emissive: 0x9c5518,
            emissiveIntensity: 0.32,
            roughness: 0.28,
            metalness: 0.72,
            flatShading: true,
          }),
        );

        const core = new THREE.Mesh(this.track(new THREE.DodecahedronGeometry(0.056, 0)), truffleMat);
        core.scale.set(1.15, 0.85, 1.0);
        core.position.y = 0.052;
        this.visuals.add(core);

        // Layered dragonscale ridge plates
        const plateGeo = this.track(new THREE.ConeGeometry(0.024, 0.04, 4));
        const plateOffsets: Array<[number, number, number, number]> = [
          [0, 0.102, 0, 0],
          [0.038, 0.075, 0.02, -0.6],
          [-0.038, 0.075, 0.02, 0.6],
          [0.026, 0.075, -0.035, -0.5],
          [-0.026, 0.075, -0.035, 0.5],
        ];
        for (const [x, y, z, rz] of plateOffsets) {
          const plate = new THREE.Mesh(plateGeo, scaleMat);
          plate.position.set(x, y, z);
          plate.rotation.z = rz;
          this.visuals.add(plate);
        }
        break;
      }

      case 'phoenix_spice': {
        // Rare Ingredient 1: Ornate brass chalice holding glowing Phoenix Feather Plume
        const cupMat = this.track(
          new THREE.MeshStandardMaterial({ color: 0xd9a84e, roughness: 0.24, metalness: 0.88 }),
        );
        const cup = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.044, 0.026, 0.055, 16)), cupMat);
        cup.position.y = 0.028;
        this.visuals.add(cup);

        const featherMat = this.track(
          new THREE.MeshStandardMaterial({
            color: primaryColor,
            emissive: glowColor,
            emissiveIntensity: 0.85,
            roughness: 0.25,
          }),
        );
        const plume = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.032, 0.135, 6)), featherMat);
        plume.position.y = 0.105;
        plume.rotation.z = -0.18;
        this.visuals.add(plume);

        const sidePlume = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.022, 0.095, 6)), featherMat);
        sidePlume.position.set(-0.022, 0.092, 0.01);
        sidePlume.rotation.z = 0.32;
        this.visuals.add(sidePlume);
        break;
      }

      case 'celestial_dew': {
        // Rare Ingredient 2: Floating faceted crystal vial with celestial orb
        const silverMat = this.track(
          new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.2, metalness: 0.85 }),
        );
        const stand = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.03, 0.045, 0.03, 14)), silverMat);
        stand.position.y = 0.015;
        this.visuals.add(stand);

        const dewMat = this.track(
          new THREE.MeshStandardMaterial({
            color: primaryColor,
            emissive: glowColor,
            emissiveIntensity: 0.9,
            roughness: 0.12,
            metalness: 0.2,
          }),
        );
        const drop = new THREE.Mesh(this.track(new THREE.OctahedronGeometry(0.048, 1)), dewMat);
        drop.scale.set(0.85, 1.35, 0.85);
        drop.position.y = 0.095;
        this.visuals.add(drop);

        const orbit = new THREE.Mesh(this.track(new THREE.TorusGeometry(0.068, 0.005, 8, 24)), silverMat);
        orbit.position.y = 0.095;
        orbit.rotation.x = Math.PI * 0.35;
        this.visuals.add(orbit);
        break;
      }
    }
  }

  setUnlocked(unlocked: boolean): void {
    this.isUnlocked = unlocked;
    if (this.lockDome) {
      this.lockDome.visible = !unlocked;
    }
  }

  setSelected(selected: boolean): void {
    if (selected && !this.isSelected) {
      this.hopProgress = 0;
    }
    this.isSelected = selected;
  }

  onHoverEnter(): void {
    this.isHovered = true;
  }

  onHoverExit(): void {
    this.isHovered = false;
  }

  onObjectSelectStart(event: xb.SelectEvent): void {
    event.stopPropagation();
    this.onPick(this.def.id);
  }

  onObjectTouchStart(event: xb.ObjectTouchStartEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.onPick(this.def.id);
  }

  updateActor(dt: number, elapsed: number): void {
    // Smooth hop feedback when pinched/selected
    if (this.hopProgress < 1) {
      this.hopProgress = Math.min(1, this.hopProgress + dt * 3.4);
    }
    const hopArc = Math.sin(this.hopProgress * Math.PI) * 0.09;

    const hoverLift = this.isHovered && this.isUnlocked ? 0.025 : 0;
    const selectLift = this.isSelected ? 0.045 : 0;
    const idleBob = this.isUnlocked ? Math.sin(elapsed * 2.2 + this.bobPhase) * 0.009 : 0;

    this.visuals.position.y = 0.018 + idleBob + hoverLift + selectLift + hopArc;
    this.visuals.rotation.y += dt * (this.isSelected ? 1.8 : this.isHovered ? 1.1 : 0.35);

    const targetScale = this.isSelected ? 1.16 : this.isHovered && this.isUnlocked ? 1.09 : 1.0;
    const nextScale = THREE.MathUtils.damp(this.visuals.scale.x, targetScale, 10, dt);
    this.visuals.scale.setScalar(nextScale);

    const ringMat = this.selectionRing.material;
    const targetEmissive = !this.isUnlocked ? 0.08 : this.isSelected ? 2.4 : this.isHovered ? 1.35 : 0.35;
    ringMat.emissiveIntensity = THREE.MathUtils.damp(ringMat.emissiveIntensity, targetEmissive, 10, dt);
    ringMat.opacity = !this.isUnlocked ? 0.2 : this.isSelected ? 0.95 : this.isHovered ? 0.8 : 0.45;
  }

  dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}

/**
 * Builds a composite 3D plated medieval fantasy dish that sits on the serving pass
 * and can later be transferred directly onto the Waiter's silver platter!
 */
export function buildPlatedDishMesh(dish: CraftedDish): THREE.Group {
  const group = new THREE.Group();
  group.name = `PlatedDish: ${dish.name}`;

  const mainCol = new THREE.Color(dish.dishColor);
  const accentCol = new THREE.Color(dish.accentColor);

  const pewterMat = new THREE.MeshStandardMaterial({
    color: dish.isRare ? 0xe9c46a : 0xcbd5e1,
    roughness: 0.25,
    metalness: 0.85,
  });
  const foodMat = new THREE.MeshStandardMaterial({
    color: mainCol,
    emissive: mainCol,
    emissiveIntensity: 0.35,
    roughness: 0.35,
    metalness: 0.1,
  });
  const garnishMat = new THREE.MeshStandardMaterial({
    color: accentCol,
    emissive: accentCol,
    emissiveIntensity: 0.95,
    roughness: 0.2,
    metalness: 0.3,
  });

  // Base charger plate
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.115, 0.018, 24), pewterMat);
  plate.position.y = 0.009;
  group.add(plate);

  if (dish.vessel === 'bowl') {
    const bowl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.072, 0.07, 20),
      new THREE.MeshStandardMaterial({ color: 0x7c4a2a, roughness: 0.7 }),
    );
    bowl.position.y = 0.048;
    group.add(bowl);

    const broth = new THREE.Mesh(new THREE.CircleGeometry(0.104, 20), foodMat);
    broth.rotation.x = -Math.PI / 2;
    broth.position.y = 0.084;
    group.add(broth);

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.015, 10, 10), garnishMat);
      orb.position.set(Math.cos(a) * 0.042, 0.089, Math.sin(a) * 0.042);
      group.add(orb);
    }
  } else if (dish.vessel === 'chalice') {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.036, 0.08, 14), pewterMat);
    stem.position.y = 0.055;
    group.add(stem);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.03, 0.09, 18), pewterMat);
    cup.position.y = 0.135;
    group.add(cup);
    const elixir = new THREE.Mesh(new THREE.CircleGeometry(0.062, 18), foodMat);
    elixir.rotation.x = -Math.PI / 2;
    elixir.position.y = 0.181;
    group.add(elixir);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.006, 8, 24), garnishMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.19;
    group.add(halo);
  } else if (dish.vessel === 'tart') {
    const crust = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.105, 0.042, 16),
      new THREE.MeshStandardMaterial({ color: 0xd4a373, roughness: 0.72 }),
    );
    crust.position.y = 0.038;
    group.add(crust);
    const filling = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.098, 0.012, 16), foodMat);
    filling.position.y = 0.058;
    group.add(filling);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.016, 0), garnishMat);
      gem.position.set(Math.cos(a) * 0.05, 0.076, Math.sin(a) * 0.05);
      group.add(gem);
    }
  } else {
    // Royal Platter Roast
    const roast = new THREE.Mesh(new THREE.DodecahedronGeometry(0.075, 1), foodMat);
    roast.scale.set(1.25, 0.72, 0.92);
    roast.position.y = 0.064;
    group.add(roast);

    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.008, 8, 18), garnishMat);
    crown.rotation.x = Math.PI / 2;
    crown.position.y = 0.115;
    group.add(crown);
  }

  return group;
}
