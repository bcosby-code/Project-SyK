import * as THREE from 'three';
import * as xb from 'xrblocks';
import type { VRGestureId } from '../game/cookingEngine';
import type { HandTrackingStatus } from './RealHandTracker';
import {
  FINGERTIP_JOINTS,
  HAND_BONE_PAIRS,
  WEBXR_HAND_JOINTS,
  type HandJointMap,
} from './handGestureClassifier';
import {
  GESTURE_TUTORIAL_STEPS,
  TutorialProgressTracker,
  type TutorialSnapshot,
  type TutorialStepId,
} from './gestureTutorialData';

export interface HandGestureTutorialCallbacks {
  onStartGame: () => void;
  onPoseMatched?: (gesture: VRGestureId) => void;
}

const _upAxis = new THREE.Vector3(0, 1, 0);
const _posA = new THREE.Vector3();
const _posB = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _quat = new THREE.Quaternion();

/**
 * Self-contained Pre-Game VR & Desktop Pinch & Cooktop Schematic Tutorial.
 * Teaches the reliable Pinch-Only workflow (Pinch Ingredients, Pinch Spell Runes,
 * Pinch Cauldron to Brew, Pinch Clear Rune, and Say "Hands" / Pinch Brass Bell)
 * with a live 3D Ghost Pinch Reference Hand floating beside the card.
 */
export class HandGestureTutorial {
  readonly group = new THREE.Group();

  private readonly tracker = new TutorialProgressTracker();
  private readonly callbacks: HandGestureTutorialCallbacks;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private readonly card: xb.UICard;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private prevTexture: THREE.CanvasTexture | null = null;
  private readonly schematicImage: xb.UIImage;
  private readonly viewToggleBtn: xb.UIButton;
  private readonly stepCounterText: xb.UIText;

  // 3D Articulated Ghost Pinch Reference Hand floating beside the tutorial card
  private readonly ghostRoot = new THREE.Group();
  private readonly ghostJointMeshes = new Map<string, THREE.Mesh>();
  private readonly ghostBones: Array<{ from: string; to: string; mesh: THREE.Mesh }> = [];
  private readonly ghostJointMat: THREE.MeshStandardMaterial;
  private readonly ghostTipMat: THREE.MeshStandardMaterial;
  private readonly ghostBoneMat: THREE.MeshStandardMaterial;
  private readonly ghostHaloMat: THREE.MeshBasicMaterial;
  private readonly ghostHalo: THREE.Mesh;

  private active = false;
  private elapsed = 0;

  constructor(callbacks: HandGestureTutorialCallbacks) {
    this.callbacks = callbacks;
    this.group.name = 'PreGameHandGestureTutorial';
    this.group.visible = false;

    this.canvas = document.createElement('canvas');
    this.canvas.width = 1280;
    this.canvas.height = 620;
    const context = this.canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D context for gesture tutorial schematic.');
    }
    this.ctx = context;
    this.texture = this.createCanvasTexture();

    this.schematicImage = new xb.UIImage({
      src: this.texture,
      ariaLabel: 'VR Pinch and Cooktop Schematic Diagram',
      pointerEvents: 'none',
      style: {
        width: '100%',
        height: 410,
        objectFit: 'contain',
        borderRadius: 14,
      },
    });

    this.stepCounterText = new xb.UIText({
      text: 'STEP 1 OF 5  ·  PINCH-ONLY VR CONTROLS & COOKTOP STATIONS',
      style: {
        fontSize: 18,
        fontWeight: 'bold',
        color: '#f5cc78',
        textAlign: 'center',
        width: '100%',
      },
    });

    const navBtnStyle = {
      flexGrow: 1,
      backgroundColor: '#3a291f',
      color: '#fff4df',
      borderColor: '#d9a441',
      borderWidth: 1.5,
      fontSize: 19,
      fontWeight: 'bold' as const,
      ':hover': { backgroundColor: '#543b2a' },
    };

    const prevBtn = new xb.UIButton({
      label: 'Previous',
      icon: 'arrow_back',
      style: navBtnStyle,
      onClick: () => {
        this.tracker.prev();
        this.renderSchematic();
      },
    });

    const nextBtn = new xb.UIButton({
      label: 'Next Step',
      icon: 'arrow_forward',
      style: navBtnStyle,
      onClick: () => {
        this.tracker.next();
        this.renderSchematic();
      },
    });

    this.viewToggleBtn = new xb.UIButton({
      label: 'View All 5',
      icon: 'grid_view',
      style: {
        ...navBtnStyle,
        backgroundColor: '#2d2438',
        borderColor: '#a78bfa',
        color: '#ede9fe',
        ':hover': { backgroundColor: '#413454' },
      },
      onClick: () => {
        this.tracker.toggleViewMode();
        this.renderSchematic();
      },
    });

    const startBtn = new xb.UIButton({
      label: 'Start Cooking',
      icon: 'play_arrow',
      style: {
        flexGrow: 1.35,
        backgroundColor: '#256c47',
        color: '#ecfdf5',
        borderColor: '#6ee7b7',
        borderWidth: 2,
        fontSize: 20,
        fontWeight: 'bold',
        ':hover': { backgroundColor: '#2f8558' },
      },
      onClick: () => this.callbacks.onStartGame(),
    });

    this.card = new xb.UICard({
      size: { width: 1.06, height: 'auto' },
      pixelSize: 0.00118,
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        gap: 10,
        padding: 18,
        backgroundColor: 'rgba(16, 11, 10, 0.97)',
        borderColor: '#e2b14c',
        borderWidth: 2.5,
        borderRadius: 20,
      },
      children: [
        new xb.UIText({
          text: 'PINCH & COOKTOP SCHEMATIC TUTORIAL',
          style: {
            fontSize: 28,
            fontWeight: 'bold',
            color: '#fff8e7',
            textAlign: 'center',
            width: '100%',
          },
        }),
        this.stepCounterText,
        this.schematicImage,
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 10 },
          children: [prevBtn, nextBtn, this.viewToggleBtn, startBtn],
        }),
      ],
    });
    this.card.name = 'Hand Gesture Tutorial Card';
    this.card.position.set(-0.14, 1.56, -0.88);
    this.group.add(this.card);

    // 2. Build 3D Articulated Ghost PINCH Reference Hand floating cleanly to the right
    const jointGeo = this.track(new THREE.SphereGeometry(0.011, 12, 10));
    const tipGeo = this.track(new THREE.SphereGeometry(0.0155, 14, 12));
    const boneGeo = this.track(new THREE.CylinderGeometry(0.006, 0.007, 1, 10));
    const haloGeo = this.track(new THREE.TorusGeometry(0.16, 0.0045, 10, 42));

    this.ghostJointMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xf7d68d,
        emissive: 0x7c5318,
        emissiveIntensity: 0.65,
        roughness: 0.28,
        metalness: 0.45,
      }),
    );
    this.ghostTipMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffe066,
        emissiveIntensity: 1.35,
        roughness: 0.18,
        metalness: 0.25,
      }),
    );
    this.ghostBoneMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xe6b85c,
        emissive: 0x5c3c10,
        emissiveIntensity: 0.45,
        roughness: 0.35,
        metalness: 0.55,
      }),
    );
    this.ghostHaloMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffe066,
        transparent: true,
        opacity: 0.55,
      }),
    );

    const tipSet = new Set(FINGERTIP_JOINTS);
    const handContainer = new THREE.Group();
    handContainer.name = 'GhostHandSkeleton';
    handContainer.scale.setScalar(1.38);
    handContainer.position.set(0, -0.09, 0);
    handContainer.xb = { pointerEvents: 'none' };

    for (const jointName of WEBXR_HAND_JOINTS) {
      const isTip = tipSet.has(jointName);
      const mesh = new THREE.Mesh(
        isTip ? tipGeo : jointGeo,
        isTip ? this.ghostTipMat : this.ghostJointMat,
      );
      mesh.xb = { pointerEvents: 'none' };
      handContainer.add(mesh);
      this.ghostJointMeshes.set(jointName, mesh);
    }

    for (const [from, to] of HAND_BONE_PAIRS) {
      const mesh = new THREE.Mesh(boneGeo, this.ghostBoneMat);
      mesh.xb = { pointerEvents: 'none' };
      handContainer.add(mesh);
      this.ghostBones.push({ from, to, mesh });
    }

    this.ghostHalo = new THREE.Mesh(haloGeo, this.ghostHaloMat);
    this.ghostHalo.position.set(0, 0.03, -0.02);
    this.ghostHalo.scale.setScalar(0.86);
    this.ghostHalo.xb = { pointerEvents: 'none' };

    this.ghostRoot.name = '3DGhostReferenceHand';
    this.ghostRoot.xb = { pointerEvents: 'none' };
    this.ghostRoot.position.set(0.56, 1.56, -0.86);
    this.ghostRoot.add(handContainer, this.ghostHalo);
    this.group.add(this.ghostRoot);

    this.renderSchematic();
  }

  private createCanvasTexture(): THREE.CanvasTexture {
    const tex = new THREE.CanvasTexture(this.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  private track<T extends { dispose: () => void }>(res: T): T {
    this.disposables.push(res);
    return res;
  }

  isActive(): boolean {
    return this.active;
  }

  show(): void {
    this.active = true;
    this.group.visible = true;
    this.renderSchematic();
  }

  hide(): void {
    this.active = false;
    this.group.visible = false;
  }

  nextStep(): void {
    this.tracker.next();
    this.renderSchematic();
  }

  prevStep(): void {
    this.tracker.prev();
    this.renderSchematic();
  }

  toggleView(): void {
    this.tracker.toggleViewMode();
    this.renderSchematic();
  }

  getSnapshot(): TutorialSnapshot {
    return this.tracker.getSnapshot();
  }

  update(dt: number, handStatus?: HandTrackingStatus): void {
    if (!this.active) return;
    this.elapsed += dt;

    this.ghostRoot.rotation.y = Math.sin(this.elapsed * 1.15) * 0.42 - 0.22;
    this.ghostRoot.position.y = 1.56 + Math.sin(this.elapsed * 2.0) * 0.012;
    this.ghostHalo.rotation.z = this.elapsed * 0.35;

    if (handStatus) {
      const livePose = handStatus.rightPose ?? handStatus.leftPose ?? null;
      const { newlyVerified, changed } = this.tracker.recordLivePose(livePose);
      if (newlyVerified && livePose) {
        this.callbacks.onPoseMatched?.(livePose);
      }
      if (changed) {
        this.renderSchematic();
      }
    }
  }

  private renderSchematic(): void {
    const snap = this.tracker.getSnapshot();
    const { currentStep, viewMode } = snap;

    this.viewToggleBtn.label = viewMode === 'step' ? 'View All 5' : 'Step View';
    if (viewMode === 'step') {
      const verified = snap.pinchVerified ? '  ·  PINCH VERIFIED ✓' : '';
      this.stepCounterText.text = `STEP ${snap.stepIndex + 1} OF ${snap.totalSteps}: ${currentStep.title}${verified}`;
    } else {
      this.stepCounterText.text = `ALL 5 PINCH & COOKTOP SCHEMATICS  ·  ONE GESTURE + VOICE "HANDS"`;
    }

    this.card.position.x = viewMode === 'step' ? -0.14 : 0;
    this.ghostRoot.visible = viewMode === 'step';
    this.applyGhostHandPose(currentStep.referencePose, currentStep.accentColorInt, snap.livePinching);

    if (viewMode === 'step') {
      this.drawStepSchematic(snap);
    } else {
      this.drawOverviewGrid(snap);
    }

    const oldPrev = this.prevTexture;
    this.prevTexture = this.texture;
    this.texture = this.createCanvasTexture();
    this.schematicImage.src = this.texture;
    if (oldPrev) {
      oldPrev.dispose();
    }

    document.body.dataset.tutorialStep = `${snap.stepIndex + 1}/${snap.totalSteps}`;
    document.body.dataset.tutorialGesture = currentStep.id;
    document.body.dataset.tutorialView = viewMode;
  }

  private applyGhostHandPose(pose: HandJointMap, accentHex: number, matched: boolean): void {
    const glow = matched ? 0x34d399 : accentHex;
    this.ghostTipMat.emissive.setHex(glow);
    this.ghostTipMat.emissiveIntensity = matched ? 1.85 : 1.35;
    this.ghostJointMat.emissive.setHex(matched ? 0x166534 : 0x7c5318);
    this.ghostHaloMat.color.setHex(glow);
    this.ghostHaloMat.opacity = matched ? 0.9 : 0.55;

    for (const [name, mesh] of this.ghostJointMeshes.entries()) {
      const p = pose[name];
      if (!p) {
        mesh.visible = false;
        continue;
      }
      mesh.position.set(p.x, p.y, p.z);
      mesh.visible = true;
    }

    for (const bone of this.ghostBones) {
      const a = pose[bone.from];
      const b = pose[bone.to];
      if (!a || !b) {
        bone.mesh.visible = false;
        continue;
      }
      _posA.set(a.x, a.y, a.z);
      _posB.set(b.x, b.y, b.z);
      const boneLen = _posA.distanceTo(_posB);
      if (boneLen < 0.002) {
        bone.mesh.visible = false;
        continue;
      }
      _mid.addVectors(_posA, _posB).multiplyScalar(0.5);
      _dir.subVectors(_posB, _posA).normalize();
      _quat.setFromUnitVectors(_upAxis, _dir);

      bone.mesh.position.copy(_mid);
      bone.mesh.quaternion.copy(_quat);
      bone.mesh.scale.set(1, boneLen, 1);
      bone.mesh.visible = true;
    }
  }

  private drawStepSchematic(snap: TutorialSnapshot): void {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const step = snap.currentStep;

    ctx.clearRect(0, 0, W, H);
    this.fillRoundedRect(ctx, 4, 4, W - 8, H - 8, 22, '#1a120e', '#8c662a', 3);

    // Left Schematic Box
    const boxX = 28;
    const boxY = 26;
    const boxW = 500;
    const boxH = H - 52;
    this.fillRoundedRect(
      ctx,
      boxX,
      boxY,
      boxW,
      boxH,
      20,
      '#120d0b',
      snap.livePinching ? '#34d399' : step.accentHex,
      3.5,
    );

    // Subtle schematic grid
    ctx.save();
    ctx.strokeStyle = 'rgba(226, 177, 76, 0.09)';
    ctx.lineWidth = 1;
    for (let gx = boxX + 40; gx < boxX + boxW; gx += 40) {
      ctx.beginPath();
      ctx.moveTo(gx, boxY + 12);
      ctx.lineTo(gx, boxY + boxH - 12);
      ctx.stroke();
    }
    for (let gy = boxY + 40; gy < boxY + boxH; gy += 40) {
      ctx.beginPath();
      ctx.moveTo(boxX + 12, gy);
      ctx.lineTo(boxX + boxW - 12, gy);
      ctx.stroke();
    }
    ctx.restore();

    this.drawStationDiagram(ctx, step.id, boxX + boxW * 0.5, boxY + boxH * 0.5, 1.38, step.accentHex);

    ctx.fillStyle = '#f5cc78';
    ctx.font = 'bold 23px "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(step.shortCue.toUpperCase(), boxX + boxW * 0.5, boxY + boxH - 22);

    // Right Column
    const rx = 562;
    const rw = W - rx - 32;

    const dotY = 44;
    for (let i = 0; i < snap.totalSteps; i++) {
      const dx = rx + 14 + i * 36;
      const isCurrent = i === snap.stepIndex;
      ctx.beginPath();
      ctx.arc(dx, dotY, isCurrent ? 11 : 7.5, 0, Math.PI * 2);
      ctx.fillStyle = isCurrent ? step.accentHex : i < snap.stepIndex ? '#34d399' : '#3a2c24';
      ctx.fill();
      if (isCurrent) {
        ctx.strokeStyle = '#fff8e7';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = step.accentHex;
    ctx.font = 'bold 46px "Segoe UI", Roboto, sans-serif';
    ctx.fillText(step.title, rx, 122);

    ctx.fillStyle = '#fff8e7';
    ctx.font = 'bold 25px "Segoe UI", Roboto, sans-serif';
    ctx.fillText(step.action, rx, 162);

    // HOW IT WORKS section
    this.fillRoundedRect(ctx, rx, 188, rw, 236, 16, '#241913', 'rgba(226, 177, 76, 0.45)', 2);
    ctx.fillStyle = '#f5cc78';
    ctx.font = 'bold 20px "Segoe UI", Roboto, sans-serif';
    ctx.fillText('HOW IT WORKS', rx + 22, 222);

    step.setupRules.forEach((rule, idx) => {
      const ry = 266 + idx * 54;
      ctx.beginPath();
      ctx.arc(rx + 34, ry - 8, 15, 0, Math.PI * 2);
      ctx.fillStyle = step.accentHex;
      ctx.fill();
      ctx.fillStyle = '#140e0b';
      ctx.font = 'bold 19px "Segoe UI", Roboto, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(idx + 1), rx + 34, ry - 1);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#fff8ec';
      ctx.font = '600 22px "Segoe UI", Roboto, sans-serif';
      this.drawWrappedText(ctx, rule, rx + 62, ry, rw - 82, 26);
    });

    // Tip Box (wrapped cleanly)
    this.fillRoundedRect(ctx, rx, 440, rw, 70, 12, '#2d1f15', '#d9a441', 1.5);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 19px "Segoe UI", Roboto, sans-serif';
    this.drawWrappedText(ctx, `TIP:  ${step.avoidTip}`, rx + 18, 468, rw - 36, 25);

    // Live VR Pinch Test Bar
    const barBg = snap.livePinching ? '#14452f' : snap.pinchVerified ? '#163529' : '#1f1924';
    const barBorder = snap.livePinching ? '#34d399' : snap.pinchVerified ? '#4ade80' : '#7c6f8a';
    this.fillRoundedRect(ctx, rx, 524, rw, 68, 14, barBg, barBorder, 2.5);

    ctx.textAlign = 'center';
    ctx.font = 'bold 23px "Segoe UI", Roboto, sans-serif';
    if (snap.livePinching) {
      ctx.fillStyle = '#6ee7b7';
      ctx.fillText('PERFECT!  PINCH DETECTED ON YOUR REAL HAND!', rx + rw * 0.5, 566);
    } else if (snap.pinchVerified) {
      ctx.fillStyle = '#86efac';
      ctx.fillText('PINCH VERIFIED ✓  Tap "Next Step" or "Start Cooking"', rx + rw * 0.5, 566);
    } else {
      ctx.fillStyle = '#d8d0e4';
      ctx.fillText('Test your PINCH in VR anytime (or tap Next / Start Cooking)', rx + rw * 0.5, 566);
    }
  }

  private drawOverviewGrid(snap: TutorialSnapshot): void {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;

    ctx.clearRect(0, 0, W, H);
    this.fillRoundedRect(ctx, 4, 4, W - 8, H - 8, 22, '#1a120e', '#8c662a', 3);

    const padX = 28;
    const padY = 24;
    const gap = 18;

    // Row 1: 3 cards (Pinch Pose, Ingredients, Spell Runes)
    // Row 2: 2 cards centered (Cauldron & Clear, Say "Hands" / Bell)
    const cardW = (W - padX * 2 - gap * 2) / 3;
    const cardH = (H - padY * 2 - gap) / 2;

    GESTURE_TUTORIAL_STEPS.forEach((step, idx) => {
      const row = idx < 3 ? 0 : 1;
      const col = idx < 3 ? idx : idx - 3;
      const rowOffset = row === 1 ? (cardW + gap) * 0.5 : 0;
      const cx = padX + rowOffset + col * (cardW + gap);
      const cy = padY + row * (cardH + gap);

      this.fillRoundedRect(
        ctx,
        cx,
        cy,
        cardW,
        cardH,
        16,
        '#140e0c',
        snap.pinchVerified && idx === 0 ? '#34d399' : step.accentHex,
        2.5,
      );

      this.drawStationDiagram(ctx, step.id, cx + cardW * 0.5, cy + 114, 0.62, step.accentHex);

      ctx.textAlign = 'center';
      ctx.fillStyle = step.accentHex;
      ctx.font = 'bold 23px "Segoe UI", Roboto, sans-serif';
      ctx.fillText(step.title, cx + cardW * 0.5, cy + 212);

      ctx.fillStyle = '#fff8ec';
      ctx.font = '600 18px "Segoe UI", Roboto, sans-serif';
      ctx.fillText(step.shortCue, cx + cardW * 0.5, cy + 240);

      ctx.fillStyle = '#cbbba4';
      ctx.font = '600 15px "Segoe UI", Roboto, sans-serif';
      ctx.fillText(step.action.split('(')[0].trim(), cx + cardW * 0.5, cy + 264);
    });
  }

  private drawStationDiagram(
    ctx: CanvasRenderingContext2D,
    stepId: TutorialStepId,
    cx: number,
    cy: number,
    scale: number,
    accent: string,
  ): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    const drawArrow = (x1: number, y1: number, x2: number, y2: number, color: string) => {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      const head = 11;
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(angle - 0.5), y2 - head * Math.sin(angle - 0.5));
      ctx.lineTo(x2 - head * Math.cos(angle + 0.5), y2 - head * Math.sin(angle + 0.5));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    if (stepId === 'pinch-pose') {
      // Crisp Pinch Hand Silhouette
      this.fillRoundedRect(ctx, -46, 8, 96, 82, 24, '#2a1e18', '#d9a441', 4);
      ctx.lineCap = 'round';
      // Back fingers
      ctx.strokeStyle = '#b59469';
      ctx.lineWidth = 19;
      ctx.beginPath();
      ctx.moveTo(12, 8);
      ctx.lineTo(28, -56);
      ctx.stroke();
      ctx.strokeStyle = '#594435';
      ctx.lineWidth = 14;
      ctx.stroke();

      ctx.strokeStyle = '#b59469';
      ctx.lineWidth = 18;
      ctx.beginPath();
      ctx.moveTo(32, 14);
      ctx.lineTo(52, -40);
      ctx.stroke();
      ctx.strokeStyle = '#594435';
      ctx.lineWidth = 13;
      ctx.stroke();

      // Index + Thumb pinch arch
      ctx.strokeStyle = '#fff8e7';
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.moveTo(-10, 8);
      ctx.quadraticCurveTo(-8, -64, -40, -46);
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 16;
      ctx.stroke();

      ctx.strokeStyle = '#fff8e7';
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.moveTo(-42, 46);
      ctx.quadraticCurveTo(-74, -4, -44, -36);
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 16;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(-42, -41, 16, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 224, 102, 0.38)';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      drawArrow(-82, -62, -58, -48, '#ffffff');
      drawArrow(-6, -78, -28, -56, '#ffffff');
    } else if (stepId === 'pinch-ingredients') {
      // Stone cooktop arc with 5 glowing ingredient medallions + pinch ray
      this.fillRoundedRect(ctx, -125, -4, 250, 96, 18, '#2b2420', '#d9a441', 3);
      const colors = ['#4ea8de', '#f94144', '#9d4edd', '#2ec4b6', '#c98a3a'];
      const xs = [-90, -45, 0, 45, 90];
      const ys = [36, 52, 58, 52, 36];
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.arc(xs[i], ys[i], 18, 0, Math.PI * 2);
        ctx.fillStyle = colors[i];
        ctx.fill();
        ctx.strokeStyle = '#fff8e7';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      // Highlight ray pinching Mooncap & Starberry
      drawArrow(0, -82, 0, 26, '#ffe066');
      ctx.beginPath();
      ctx.arc(0, -90, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#ffe066';
      ctx.fill();
      ctx.fillStyle = '#140e0b';
      ctx.font = 'bold 14px "Segoe UI", Roboto, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('PINCH', 0, -110);
      ctx.fillStyle = '#ffe066';
      ctx.font = 'bold 16px "Segoe UI", Roboto, sans-serif';
      ctx.fillText('PINCH ANY ITEM', 0, -110);
    } else if (stepId === 'pinch-spells') {
      // 3 Glowing Cooktop Spell Rune Pedestals: IGNIS, SWIRL, GLAZE
      const runes = [
        { x: -88, y: 12, col: '#ff6b2b', name: 'IGNIS' },
        { x: 0, y: -24, col: '#38bdf8', name: 'SWIRL' },
        { x: 88, y: 12, col: '#facc15', name: 'GLAZE' },
      ];
      for (const r of runes) {
        this.fillRoundedRect(ctx, r.x - 38, r.y - 38, 76, 86, 16, '#261d17', r.col, 3.5);
        // Crystal diamond
        ctx.beginPath();
        ctx.moveTo(r.x, r.y - 26);
        ctx.lineTo(r.x + 18, r.y - 2);
        ctx.lineTo(r.x, r.y + 20);
        ctx.lineTo(r.x - 18, r.y - 2);
        ctx.closePath();
        ctx.fillStyle = r.col;
        ctx.fill();
        ctx.strokeStyle = '#fff8e7';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fillStyle = '#fff8e7';
        ctx.font = 'bold 15px "Segoe UI", Roboto, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(r.name, r.x, r.y + 40);
      }
      drawArrow(0, -104, 0, -68, '#ffe066');
    } else if (stepId === 'pinch-cauldron') {
      // Glowing Cauldron (Brew) + Crimson Clear Rune beside it
      ctx.beginPath();
      ctx.arc(-20, 20, 56, 0, Math.PI * 2);
      ctx.fillStyle = '#1e1c22';
      ctx.fill();
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 6;
      ctx.stroke();
      // Bubbling emerald broth
      ctx.beginPath();
      ctx.ellipse(-20, -12, 42, 14, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#34d399';
      ctx.fill();
      ctx.fillStyle = '#ecfdf5';
      ctx.font = 'bold 20px "Segoe UI", Roboto, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('BREW', -20, 32);
      drawArrow(-20, -96, -20, -34, '#34d399');

      // Crimson Clear Rune
      this.fillRoundedRect(ctx, 56, -8, 66, 66, 14, '#2a1618', '#f87171', 3);
      ctx.strokeStyle = '#f87171';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(74, 8);
      ctx.lineTo(104, 38);
      ctx.moveTo(104, 8);
      ctx.lineTo(74, 38);
      ctx.stroke();
      ctx.fillStyle = '#fecaca';
      ctx.font = 'bold 14px "Segoe UI", Roboto, sans-serif';
      ctx.fillText('CLEAR', 89, 76);
    } else if (stepId === 'hands-bell') {
      // Brass Service Bell + Voice Sound Waves ("HANDS!")
      // Sound waves
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 4;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(-62, -24, 24 + i * 16, -0.7, 0.7);
        ctx.stroke();
      }
      ctx.fillStyle = '#f3e8ff';
      ctx.font = 'bold 24px "Segoe UI", Roboto, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('"HANDS!"', -58, -68);

      // Brass Service Bell Dome
      ctx.beginPath();
      ctx.arc(38, 30, 48, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = '#d9a84e';
      ctx.fill();
      ctx.strokeStyle = '#fff8e7';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      this.fillRoundedRect(ctx, -18, 28, 112, 18, 8, '#3b2c20', '#f5cc78', 2.5);
      this.fillRoundedRect(ctx, 28, -28, 20, 14, 5, '#ffe066', '#fff8e7', 2);
      drawArrow(38, -86, 38, -36, '#ffe066');
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 16px "Segoe UI", Roboto, sans-serif';
      ctx.fillText('OR PINCH BELL', 38, 72);
    }

    ctx.restore();
  }

  private fillRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fill: string,
    stroke?: string,
    lineWidth = 2,
  ): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  private drawWrappedText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    lineHeight: number,
  ): void {
    const words = text.split(/\s+/);
    let line = '';
    let curY = y;
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(candidate).width > maxWidth) {
        ctx.fillText(line, x, curY);
        line = word;
        curY += lineHeight;
      } else {
        line = candidate;
      }
    }
    if (line) {
      ctx.fillText(line, x, curY);
    }
  }

  dispose(): void {
    this.texture.dispose();
    if (this.prevTexture) {
      this.prevTexture.dispose();
      this.prevTexture = null;
    }
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
