import * as THREE from 'three';

export type WaiterState = 'idle_hidden' | 'approaching' | 'bowing' | 'serving_depart' | 'returning_empty';

export interface WaiterCallbacks {
  onArrivedAtPass: () => { hasDish: boolean; dishMesh: THREE.Group | null };
  onServedComplete: () => void;
}

/**
 * Sir Barnaby — Composite articulated medieval fantasy tavern waiter!
 * Enters from the dining hall archway whenever the chef says "Hands!",
 * walks smoothly with distance-synced gait, bows politely at the stone cooktop pass,
 * lifts the plated magical dish onto his silver cloche platter, and serves the dining hall.
 */
export class WaiterCharacter {
  readonly group = new THREE.Group();
  private readonly torsoGroup = new THREE.Group();
  private readonly leftLegPivot = new THREE.Group();
  private readonly rightLegPivot = new THREE.Group();
  private readonly leftArmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly trayAnchor = new THREE.Group();
  private readonly clocheDome: THREE.Mesh;
  private carriedDish: THREE.Group | null = null;

  private state: WaiterState = 'idle_hidden';
  private stateTimer = 0;
  private walkDistance = 0;
  private readonly spawnPos = new THREE.Vector3();
  private readonly stopPos = new THREE.Vector3();
  private readonly callbacks: WaiterCallbacks;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  constructor(
    spawnPos: THREE.Vector3,
    stopPos: THREE.Vector3,
    callbacks: WaiterCallbacks,
  ) {
    this.spawnPos.copy(spawnPos);
    this.stopPos.copy(stopPos);
    this.callbacks = callbacks;
    this.group.name = 'SirBarnabyWaiter';
    this.group.position.copy(spawnPos);
    this.group.visible = false;

    const tunicMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x5c1a24, roughness: 0.78 }),
    );
    const apronMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.85 }),
    );
    const trouserMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x262322, roughness: 0.88 }),
    );
    const skinMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xe8be9e, roughness: 0.65 }),
    );
    const hairMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x3b281c, roughness: 0.8 }),
    );
    const goldMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xd9a84e, roughness: 0.25, metalness: 0.88 }),
    );
    const silverMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xd8e0ea, roughness: 0.18, metalness: 0.92 }),
    );

    // Articulated legs (bottom-center pivot at y=0)
    const legGeo = this.track(new THREE.CylinderGeometry(0.068, 0.056, 0.68, 12));
    const bootGeo = this.track(new THREE.BoxGeometry(0.11, 0.09, 0.2));

    this.leftLegPivot.position.set(-0.12, 0.72, 0);
    const leftLeg = new THREE.Mesh(legGeo, trouserMat);
    leftLeg.position.y = -0.34;
    const leftBoot = new THREE.Mesh(bootGeo, hairMat);
    leftBoot.position.set(0, -0.675, 0.04);
    this.leftLegPivot.add(leftLeg, leftBoot);
    this.group.add(this.leftLegPivot);

    this.rightLegPivot.position.set(0.12, 0.72, 0);
    const rightLeg = new THREE.Mesh(legGeo, trouserMat);
    rightLeg.position.y = -0.34;
    const rightBoot = new THREE.Mesh(bootGeo, hairMat);
    rightBoot.position.set(0, -0.675, 0.04);
    this.rightLegPivot.add(rightLeg, rightBoot);
    this.group.add(this.rightLegPivot);

    // Torso pivot (for polite waist bow!)
    this.torsoGroup.position.set(0, 0.74, 0);
    this.group.add(this.torsoGroup);

    // Medieval velvet waistcoat torso
    const torso = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.21, 0.17, 0.56, 16)),
      tunicMat,
    );
    torso.position.y = 0.28;
    torso.castShadow = true;
    this.torsoGroup.add(torso);

    // Crisp white tavern apron + gold waist sash
    const apron = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.185, 0.215, 0.52, 16, 1, false, -Math.PI * 0.45, Math.PI * 0.9)),
      apronMat,
    );
    apron.position.set(0, 0.02, 0.01);
    this.torsoGroup.add(apron);

    const belt = new THREE.Mesh(this.track(new THREE.TorusGeometry(0.18, 0.022, 8, 20)), goldMat);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 0.14;
    this.torsoGroup.add(belt);

    // Ruffled Elizabethan collar & bowtie
    const collar = new THREE.Mesh(this.track(new THREE.TorusGeometry(0.12, 0.032, 10, 20)), apronMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.57;
    this.torsoGroup.add(collar);

    // Head, expressive mustache & jaunty medieval velvet beret
    const head = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.145, 18, 16)), skinMat);
    head.position.y = 0.72;
    head.castShadow = true;
    this.torsoGroup.add(head);

    const eyeGeo = this.track(new THREE.SphereGeometry(0.017, 8, 8));
    const eyeMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.2 }));
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(-0.052, 0.74, 0.125);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.052, 0.74, 0.125);
    this.torsoGroup.add(eyeL, eyeR);

    // Curled tavern mustache & cheerful nose
    const stacheGeo = this.track(new THREE.CapsuleGeometry(0.018, 0.06, 6, 8));
    const stache = new THREE.Mesh(stacheGeo, hairMat);
    stache.rotation.z = Math.PI / 2;
    stache.position.set(0, 0.675, 0.14);
    this.torsoGroup.add(stache);

    const nose = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.022, 10, 10)), skinMat);
    nose.position.set(0, 0.708, 0.145);
    this.torsoGroup.add(nose);

    const bowtie = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.085, 0.032, 0.024)), goldMat);
    bowtie.position.set(0, 0.555, 0.135);
    this.torsoGroup.add(bowtie);

    // Jaunty medieval beret + gold feather pin
    const beret = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.175, 0.135, 0.075, 16)), tunicMat);
    beret.position.set(0.015, 0.855, -0.01);
    beret.rotation.z = -0.14;
    this.torsoGroup.add(beret);

    const feather = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.02, 0.16, 6)), goldMat);
    feather.position.set(0.14, 0.91, 0.02);
    feather.rotation.z = -0.55;
    this.torsoGroup.add(feather);

    // Left arm (draped tavern towel over forearm)
    this.leftArmPivot.position.set(-0.24, 0.5, 0);
    const armGeo = this.track(new THREE.CylinderGeometry(0.048, 0.042, 0.44, 10));
    const leftArm = new THREE.Mesh(armGeo, tunicMat);
    leftArm.position.y = -0.2;
    const towel = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.09, 0.22, 0.12)), apronMat);
    towel.position.set(0, -0.24, 0.07);
    this.leftArmPivot.add(leftArm, towel);
    this.torsoGroup.add(this.leftArmPivot);

    // Right arm (raised to hold the gleaming silver serving platter!)
    this.rightArmPivot.position.set(0.24, 0.5, 0);
    const rightArm = new THREE.Mesh(armGeo, tunicMat);
    rightArm.position.set(0, -0.14, 0.12);
    rightArm.rotation.x = -Math.PI * 0.36;
    this.rightArmPivot.add(rightArm);

    // Silver Platter + Domed Cloche attached to Waiter's right hand
    this.trayAnchor.position.set(0.04, -0.08, 0.34);
    const tray = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.22, 0.19, 0.016, 24)), silverMat);
    this.trayAnchor.add(tray);

    this.clocheDome = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.175, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5)),
      silverMat,
    );
    this.clocheDome.position.y = 0.012;
    const clocheKnob = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.024, 10, 10)), goldMat);
    clocheKnob.position.y = 0.185;
    this.clocheDome.add(clocheKnob);
    this.clocheDome.visible = false;
    this.trayAnchor.add(this.clocheDome);

    this.rightArmPivot.add(this.trayAnchor);
    this.torsoGroup.add(this.rightArmPivot);
  }

  private track<T extends { dispose: () => void }>(res: T): T {
    this.disposables.push(res);
    return res;
  }

  getState(): WaiterState {
    return this.state;
  }

  isBusy(): boolean {
    return this.state !== 'idle_hidden';
  }

  summon(): boolean {
    if (this.state !== 'idle_hidden') return false;
    this.clearCarriedDish();
    // Step immediately out of the archway threshold so the chef sees Sir Barnaby react on frame 1
    this.group.position.copy(this.spawnPos).lerp(this.stopPos, 0.28);
    this.group.visible = true;
    this.clocheDome.visible = false;
    this.state = 'approaching';
    this.stateTimer = 0;
    this.walkDistance = 0;
    return true;
  }

  private clearCarriedDish(): void {
    if (this.carriedDish) {
      this.trayAnchor.remove(this.carriedDish);
      this.carriedDish = null;
    }
    this.clocheDome.visible = false;
  }

  update(dt: number): void {
    if (this.state === 'idle_hidden') return;

    const speed = 3.8;
    let moving = false;

    if (this.state === 'approaching') {
      const dx = this.stopPos.x - this.group.position.x;
      const dz = this.stopPos.z - this.group.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.04) {
        moving = true;
        const step = Math.min(dist, speed * dt);
        this.group.position.x += (dx / dist) * step;
        this.group.position.z += (dz / dist) * step;
        this.walkDistance += step;
        this.group.rotation.y = Math.atan2(dx, dz);
      } else {
        this.group.position.copy(this.stopPos);
        // Face chef / stone cooktop pass politely
        this.group.rotation.y = Math.atan2(-0.85, 0.75);
        this.state = 'bowing';
        this.stateTimer = 0;
      }
    } else if (this.state === 'bowing') {
      this.stateTimer += dt;
      // Snappy polite bow forward then straighten up
      const bowPhase = Math.sin(Math.min(1, this.stateTimer / 0.4) * Math.PI);
      this.torsoGroup.rotation.x = bowPhase * 0.28;
      this.leftArmPivot.rotation.x = -bowPhase * 0.45;

      if (this.stateTimer >= 0.42) {
        this.torsoGroup.rotation.x = 0;
        this.leftArmPivot.rotation.x = 0;
        const result = this.callbacks.onArrivedAtPass();
        if (result.hasDish) {
          if (result.dishMesh) {
            result.dishMesh.position.set(0, 0.012, 0);
            result.dishMesh.scale.setScalar(0.9);
            this.trayAnchor.add(result.dishMesh);
            this.carriedDish = result.dishMesh;
          }
          this.clocheDome.visible = true;
          this.state = 'serving_depart';
        } else {
          this.state = 'returning_empty';
        }
        this.stateTimer = 0;
      }
    } else if (this.state === 'serving_depart' || this.state === 'returning_empty') {
      const dx = this.spawnPos.x - this.group.position.x;
      const dz = this.spawnPos.z - this.group.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.06) {
        moving = true;
        const step = Math.min(dist, speed * 1.05 * dt);
        this.group.position.x += (dx / dist) * step;
        this.group.position.z += (dz / dist) * step;
        this.walkDistance += step;
        this.group.rotation.y = Math.atan2(dx, dz);
      } else {
        const wasServing = this.state === 'serving_depart';
        this.clearCarriedDish();
        this.group.visible = false;
        this.state = 'idle_hidden';
        this.stateTimer = 0;
        if (wasServing) {
          this.callbacks.onServedComplete();
        }
      }
    }

    // Distance-synced walking gait & bounce (zero foot-skating!)
    if (moving) {
      const stride = Math.sin(this.walkDistance * 6.5);
      this.leftLegPivot.rotation.x = stride * 0.45;
      this.rightLegPivot.rotation.x = -stride * 0.45;
      this.leftArmPivot.rotation.x = -stride * 0.25;
      this.group.position.y = Math.abs(Math.sin(this.walkDistance * 6.5)) * 0.028;
    } else {
      this.leftLegPivot.rotation.x = THREE.MathUtils.damp(this.leftLegPivot.rotation.x, 0, 10, dt);
      this.rightLegPivot.rotation.x = THREE.MathUtils.damp(this.rightLegPivot.rotation.x, 0, 10, dt);
      this.group.position.y = THREE.MathUtils.damp(this.group.position.y, 0, 10, dt);
    }
  }

  dispose(): void {
    this.clearCarriedDish();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
