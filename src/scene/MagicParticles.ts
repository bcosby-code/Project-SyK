import * as THREE from 'three';

interface Particle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
  scale: number;
  color: THREE.Color;
}

const MAX_PARTICLES = 120;
const _dummy = new THREE.Object3D();

/**
 * Zero-GC pooled InstancedMesh particle system for cauldron steam/bubbles,
 * rising hearth embers, ingredient sparkles, and spell bursts.
 */
export class MagicParticles {
  readonly mesh: THREE.InstancedMesh;
  private readonly particles: Particle[] = [];
  private cursor = 0;
  private ambientTimer = 0;

  constructor() {
    const geo = new THREE.IcosahedronGeometry(0.022, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.75,
      roughness: 0.35,
      transparent: true,
      opacity: 0.88,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        life: 1,
        scale: 1,
        color: new THREE.Color(0xffffff),
      });
      this.mesh.setMatrixAt(i, zeroMat);
      this.mesh.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  emitBurst(origin: THREE.Vector3, colorHex: string | number, count = 14, speed = 0.55): void {
    const baseCol = new THREE.Color(colorHex);
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
      p.active = true;
      p.age = 0;
      p.life = 0.55 + Math.random() * 0.65;
      p.scale = 0.55 + Math.random() * 0.85;
      p.pos.copy(origin);
      p.pos.x += (Math.random() - 0.5) * 0.14;
      p.pos.z += (Math.random() - 0.5) * 0.14;

      const angle = Math.random() * Math.PI * 2;
      const radial = (0.25 + Math.random() * 0.75) * speed;
      p.vel.set(
        Math.cos(angle) * radial,
        0.35 + Math.random() * speed * 1.2,
        Math.sin(angle) * radial,
      );
      p.color.copy(baseCol);
    }
  }

  update(dt: number, cauldronPos: THREE.Vector3, cauldronColor: THREE.Color, dishPos?: THREE.Vector3): void {
    this.ambientTimer += dt;
    if (this.ambientTimer >= 0.14) {
      this.ambientTimer = 0;
      // Gentle cauldron bubble/steam
      this.emitBurst(cauldronPos, cauldronColor.getHex(), 2, 0.16);
      // Warm hearth ember rising beneath the stone cooktop
      _dummy.position.set(
        (Math.random() - 0.5) * 0.45,
        0.35,
        -1.05 + (Math.random() - 0.5) * 0.25,
      );
      this.emitBurst(_dummy.position, 0xff7b00, 1, 0.14);

      if (dishPos) {
        this.emitBurst(dishPos, 0xfff3b0, 1, 0.12);
      }
    }

    let dirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _dummy.position.set(0, -10, 0);
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.mesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      const t = p.age / p.life;
      p.pos.addScaledVector(p.vel, dt);
      p.vel.y *= 0.985;
      const currentScale = p.scale * (1 - t * t);

      _dummy.position.copy(p.pos);
      _dummy.rotation.set(p.age * 2.5, p.age * 1.8, 0);
      _dummy.scale.setScalar(Math.max(0.001, currentScale));
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
      this.mesh.setColorAt(i, p.color);
    }

    if (dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
