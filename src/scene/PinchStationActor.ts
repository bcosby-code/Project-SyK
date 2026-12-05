import * as THREE from 'three';
import * as xb from 'xrblocks';
import type { PinchStationId } from '../game/cookingEngine';

export interface PinchStationConfig {
  id: PinchStationId;
  label: string;
  position: THREE.Vector3;
  colorHex: string;
  glowHex: string;
  hitRadius: number;
  hitHeight: number;
}

/**
 * Interactive 3D pinch-activated medieval cooktop station (Spell Runes, Brew Cauldron,
 * Clear Rune, and Brass Service Bell). Uses the exact same native WebXR Pinch / Select
 * and Direct Touch pipeline as the stone cooktop ingredients so every cooking action
 * works 100% reliably with bare-hand Pinch alone — zero fragile finger-shape poses!
 */
export class PinchStationActor extends xb.Script {
  readonly stationId: PinchStationId;
  readonly label: string;
  readonly hitCenterWorld = new THREE.Vector3();
  readonly hitRadius: number;

  private readonly onActivate: (id: PinchStationId) => void;
  private readonly visuals = new THREE.Group();
  private readonly ringMesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshStandardMaterial>;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private isHovered = false;
  private isHighlighted = false;
  private pulseProgress = 1;
  private phase = 0;

  constructor(config: PinchStationConfig, onActivate: (id: PinchStationId) => void) {
    super();
    this.stationId = config.id;
    this.label = config.label;
    this.hitRadius = config.hitRadius;
    this.onActivate = onActivate;
    this.name = `PinchStation: ${config.label}`;
    this.position.copy(config.position);
    this.hitCenterWorld.set(
      config.position.x,
      config.position.y + config.hitHeight * 0.5,
      config.position.z,
    );
    this.phase = config.position.x * 2.3 + config.position.z * 1.7;

    const accent = new THREE.Color(config.colorHex);
    const glow = new THREE.Color(config.glowHex);

    const isPropOverlay = config.id === 'brew' || config.id === 'call-waiter';

    // Selection / readiness glow ring
    const ringInner = config.id === 'brew' ? 0.215 : config.id === 'call-waiter' ? 0.056 : 0.068;
    const ringOuter = config.id === 'brew' ? 0.248 : config.id === 'call-waiter' ? 0.078 : 0.09;
    const ringGeo = this.track(new THREE.RingGeometry(ringInner, ringOuter, 28));
    const ringMat = this.track(
      new THREE.MeshStandardMaterial({
        color: glow,
        emissive: glow,
        emissiveIntensity: isPropOverlay ? 0.45 : 0.75,
        roughness: 0.22,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: isPropOverlay ? 0.65 : 0.85,
      }),
    );
    this.ringMesh = new THREE.Mesh(ringGeo, ringMat);
    this.ringMesh.rotation.x = -Math.PI / 2;
    this.ringMesh.position.y = config.id === 'brew' ? 0.302 : 0.008;
    this.add(this.ringMesh);

    if (!isPropOverlay) {
      // Carved stone rune plinth sitting grounded on the cooktop
      const plinthMat = this.track(
        new THREE.MeshStandardMaterial({
          color: 0x352c26,
          roughness: 0.78,
          metalness: 0.14,
        }),
      );
      const trimMat = this.track(
        new THREE.MeshStandardMaterial({
          color: 0xd9a84e,
          roughness: 0.28,
          metalness: 0.82,
        }),
      );
      const plinth = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.062, 0.074, 0.024, 8)),
        plinthMat,
      );
      plinth.position.y = 0.012;
      plinth.receiveShadow = true;
      this.add(plinth);

      const trim = new THREE.Mesh(
        this.track(new THREE.TorusGeometry(0.064, 0.0045, 8, 24)),
        trimMat,
      );
      trim.rotation.x = Math.PI / 2;
      trim.position.y = 0.024;
      this.add(trim);

      this.buildRuneEmblem(accent, glow);
      this.visuals.position.y = 0.075;
      this.add(this.visuals);

      // Crisp readable mini stone label facing the player
      this.addPlaqueLabel(config.label, config.glowHex, 0.145);
    } else if (config.id === 'brew') {
      // Subtle floating "BREW" crest right at front rim of cauldron
      this.addPlaqueLabel('PINCH: BREW', '#6ee7b7', 0.335, 0.17);
    } else if (config.id === 'call-waiter') {
      // Crisp floating "BELL" crest just above the physical Brass Service Bell
      this.addPlaqueLabel('BELL / HANDS', '#fde68a', 0.125, 0.0);
    }

    // Generous invisible hit proxy so VR Pinch Ray & Direct Touch never miss
    const hitGeo = this.track(
      new THREE.CylinderGeometry(config.hitRadius, config.hitRadius, config.hitHeight, 14),
    );
    const hitMat = this.track(
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      }),
    );
    const hitProxy = new THREE.Mesh(hitGeo, hitMat);
    hitProxy.position.y = config.hitHeight * 0.5;
    this.add(hitProxy);
  }

  private track<T extends { dispose: () => void }>(res: T): T {
    this.disposables.push(res);
    return res;
  }

  private buildRuneEmblem(accent: THREE.Color, glow: THREE.Color): void {
    const crystalMat = this.track(
      new THREE.MeshStandardMaterial({
        color: accent,
        emissive: glow,
        emissiveIntensity: 0.95,
        roughness: 0.18,
        metalness: 0.32,
      }),
    );

    if (this.stationId === 'ignite') {
      // Flame spire crystal
      const core = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.032, 0.088, 6)), crystalMat);
      core.position.y = 0.015;
      const base = new THREE.Mesh(this.track(new THREE.OctahedronGeometry(0.028, 0)), crystalMat);
      base.position.y = -0.015;
      this.visuals.add(core, base);
    } else if (this.stationId === 'stir') {
      // Arcane vortex double ring + orb
      const outer = new THREE.Mesh(this.track(new THREE.TorusGeometry(0.038, 0.007, 10, 24)), crystalMat);
      outer.rotation.x = Math.PI * 0.32;
      const inner = new THREE.Mesh(this.track(new THREE.TorusGeometry(0.024, 0.0055, 8, 20)), crystalMat);
      inner.rotation.y = Math.PI * 0.45;
      const orb = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.014, 12, 10)), crystalMat);
      this.visuals.add(outer, inner, orb);
    } else if (this.stationId === 'enchant') {
      // Golden diamond star rune
      const gemA = new THREE.Mesh(this.track(new THREE.OctahedronGeometry(0.038, 0)), crystalMat);
      gemA.scale.set(0.85, 1.25, 0.85);
      const halo = new THREE.Mesh(this.track(new THREE.TorusGeometry(0.044, 0.0045, 8, 22)), crystalMat);
      halo.rotation.x = Math.PI / 2;
      this.visuals.add(gemA, halo);
    } else if (this.stationId === 'clear') {
      // Crimson reset X-crest
      const barGeo = this.track(new THREE.BoxGeometry(0.068, 0.015, 0.015));
      const barA = new THREE.Mesh(barGeo, crystalMat);
      barA.rotation.z = Math.PI / 4;
      const barB = new THREE.Mesh(barGeo, crystalMat);
      barB.rotation.z = -Math.PI / 4;
      this.visuals.add(barA, barB);
    }
  }

  private addPlaqueLabel(text: string, colorHex: string, y: number, zOffset = 0.045): void {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 68;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = 'rgba(18, 12, 10, 0.92)';
    ctx.strokeStyle = colorHex;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(4, 4, 248, 60, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fff8e7';
    ctx.font = 'bold 28px "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 35);

    const tex = this.track(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = this.track(
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
      }),
    );
    const plane = new THREE.Mesh(this.track(new THREE.PlaneGeometry(0.15, 0.04)), mat);
    plane.position.set(0, y, zOffset);
    plane.rotation.x = -0.22;
    plane.xb = { pointerEvents: 'none' };
    this.add(plane);
  }

  setHighlighted(highlighted: boolean): void {
    this.isHighlighted = highlighted;
  }

  triggerPulse(): void {
    this.pulseProgress = 0;
  }

  onHoverEnter(): void {
    this.isHovered = true;
  }

  onHoverExit(): void {
    this.isHovered = false;
  }

  onObjectSelectStart(event: xb.SelectEvent): void {
    event.stopPropagation();
    this.triggerPulse();
    this.onActivate(this.stationId);
  }

  onObjectTouchStart(event: xb.ObjectTouchStartEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.triggerPulse();
    this.onActivate(this.stationId);
  }

  updateStation(dt: number, elapsed: number): void {
    if (this.pulseProgress < 1) {
      this.pulseProgress = Math.min(1, this.pulseProgress + dt * 3.8);
    }
    const bounce = Math.sin(this.pulseProgress * Math.PI) * 0.045;

    if (this.visuals.children.length > 0) {
      const hoverLift = this.isHovered ? 0.022 : 0;
      const idleBob = Math.sin(elapsed * 2.5 + this.phase) * 0.008;
      this.visuals.position.y = 0.075 + idleBob + hoverLift + bounce;
      this.visuals.rotation.y += dt * (this.isHighlighted ? 2.2 : this.isHovered ? 1.5 : 0.7);
      const targetScale = this.isHovered ? 1.15 : this.isHighlighted ? 1.08 : 1.0;
      const s = THREE.MathUtils.damp(this.visuals.scale.x, targetScale, 10, dt);
      this.visuals.scale.setScalar(s);
    }

    const ringMat = this.ringMesh.material;
    const pulseWave = this.isHighlighted ? 0.5 + 0.5 * Math.sin(elapsed * 5.2) : 0;
    const targetEmissive = this.isHovered
      ? 2.2
      : this.isHighlighted
        ? 1.45 + pulseWave * 1.1
        : this.stationId === 'brew' || this.stationId === 'call-waiter'
          ? 0.3
          : 0.65;
    ringMat.emissiveIntensity = THREE.MathUtils.damp(ringMat.emissiveIntensity, targetEmissive, 10, dt);
    ringMat.opacity = this.isHovered
      ? 0.96
      : this.isHighlighted
        ? 0.8 + pulseWave * 0.2
        : this.stationId === 'brew' || this.stationId === 'call-waiter'
          ? 0.42
          : 0.78;
  }

  dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
