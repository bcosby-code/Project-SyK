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
  type GestureTutorialStep,
  type TutorialSnapshot,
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
 * Self-contained Pre-Game VR & Desktop Hand Gesture Schematic Tutorial.
 * Renders ahead of gameplay start with:
 * - High-DPI annotated schematic diagrams for all 7 gestures (Step-by-Step + All-7 Grid)
 * - Live 3D articulated Ghost Reference Hand beside the card matching the exact 25-joint pose
 * - Real-time bare-hand verification badge so players can practice and confirm poses in VR
 * Dismisses cleanly on "Start Cooking" without modifying any existing gameplay UI.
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

  // 3D Articulated Ghost Reference Hand floating beside the tutorial card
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

    // 1. High-DPI CanvasTexture for razor-sharp annotated hand schematics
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
      ariaLabel: 'VR Hand Gesture Schematic Diagram',
      pointerEvents: 'none',
      style: {
        width: '100%',
        height: 410,
        objectFit: 'contain',
        borderRadius: 14,
      },
    });

    this.stepCounterText = new xb.UIText({
      text: 'STEP 1 OF 7  ·  PRACTICE WITH BARE HANDS OR STEP THROUGH',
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
      label: 'Next Gesture',
      icon: 'arrow_forward',
      style: navBtnStyle,
      onClick: () => {
        this.tracker.next();
        this.renderSchematic();
      },
    });

    this.viewToggleBtn = new xb.UIButton({
      label: 'View All 7',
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
          text: 'HAND GESTURE SCHEMATIC TUTORIAL',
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
    // Float cleanly IN FRONT of the cauldron (cauldron is at z = -1.10) at comfortable eye level
    this.card.position.set(-0.14, 1.56, -0.88);
    this.group.add(this.card);

    // 2. Build 3D Articulated Ghost Reference Hand floating cleanly to the right of the card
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
    handContainer.scale.setScalar(1.38); // Enlarged so finger curl & spacing are unmistakable
    handContainer.position.set(0, -0.09, 0);
    handContainer.xb = { pointerEvents: 'none' };

    for (const jointName of WEBXR_HAND_JOINTS) {
      const isTip = tipSet.has(jointName);
      const mesh = new THREE.Mesh(isTip ? tipGeo : jointGeo, isTip ? this.ghostTipMat : this.ghostJointMat);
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

    // Gentle 3D showcase yaw oscillation so the player can inspect finger depth & curl from angles
    this.ghostRoot.rotation.y = Math.sin(this.elapsed * 1.15) * 0.42 - 0.22;
    this.ghostRoot.position.y = 1.56 + Math.sin(this.elapsed * 2.0) * 0.012;
    this.ghostHalo.rotation.z = this.elapsed * 0.35;

    if (handStatus) {
      const livePose = handStatus.rightPose ?? handStatus.leftPose ?? null;
      const { newlyCompleted, changed } = this.tracker.recordLivePose(livePose);
      if (newlyCompleted && livePose) {
        this.callbacks.onPoseMatched?.(livePose);
      }
      if (changed) {
        this.renderSchematic();
      }
    }
  }

  private renderSchematic(): void {
    const snap = this.tracker.getSnapshot();
    const { currentStep, viewMode, completedIds } = snap;

    this.viewToggleBtn.label = viewMode === 'step' ? 'View All 7' : 'Step View';
    if (viewMode === 'step') {
      const verified = completedIds.length > 0 ? `  ·  ${completedIds.length}/7 VERIFIED` : '';
      this.stepCounterText.text =
        `STEP ${snap.stepIndex + 1} OF ${snap.totalSteps}: ${currentStep.title}${verified}`;
    } else {
      this.stepCounterText.text =
        `ALL 7 VR HAND GESTURE SCHEMATICS  ·  ${completedIds.length}/7 VERIFIED`;
    }

    // Center card symmetrically in All-7 grid mode; offset slightly left when 3D Ghost Hand is shown
    this.card.position.x = viewMode === 'step' ? -0.14 : 0;

    // Update 3D Ghost Reference Hand pose & glow color
    this.ghostRoot.visible = viewMode === 'step';
    this.applyGhostHandPose(currentStep.referencePose, currentStep.accentColorInt, snap.liveMatched);

    // Redraw high-DPI schematic canvas and swap CanvasTexture so UIImage updates immediately
    if (viewMode === 'step') {
      this.drawStepSchematic(snap);
    } else {
      this.drawAllSevenGrid(snap);
    }
    const oldPrev = this.prevTexture;
    this.prevTexture = this.texture;
    this.texture = this.createCanvasTexture();
    this.schematicImage.src = this.texture;
    if (oldPrev) {
      oldPrev.dispose();
    }

    // Sync observable tutorial state for testing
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

    // Background panel
    ctx.clearRect(0, 0, W, H);
    this.fillRoundedRect(ctx, 4, 4, W - 8, H - 8, 22, '#1a120e', '#8c662a', 3);

    // Left Schematic Box (Hand Illustration)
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
      snap.liveMatched ? '#34d399' : step.accentHex,
      3.5,
    );

    // Subtle schematic grid inside illustration box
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

    // Draw large, crisp, annotated hand posture schematic
    this.drawHandDiagram(ctx, step.id, boxX + boxW * 0.5, boxY + boxH * 0.52, 1.45, step.accentHex);

    // Bottom caption inside schematic box
    ctx.fillStyle = '#f5cc78';
    ctx.font = 'bold 24px "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(step.shortCue.toUpperCase(), boxX + boxW * 0.5, boxY + boxH - 22);

    // Right Column: Title, Action, Setup Rules, Avoid Tip, Live VR Match Status
    const rx = 562;
    const rw = W - rx - 32;

    // Step indicator dots along top-right
    const dotY = 44;
    for (let i = 0; i < snap.totalSteps; i++) {
      const s = GESTURE_TUTORIAL_STEPS[i];
      const dx = rx + 14 + i * 34;
      const isCurrent = i === snap.stepIndex;
      const isDone = snap.completedIds.includes(s.id);
      ctx.beginPath();
      ctx.arc(dx, dotY, isCurrent ? 11 : 7.5, 0, Math.PI * 2);
      ctx.fillStyle = isDone ? '#34d399' : isCurrent ? step.accentHex : '#3a2c24';
      ctx.fill();
      if (isCurrent) {
        ctx.strokeStyle = '#fff8e7';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    }

    // Gesture Title & Action
    ctx.textAlign = 'left';
    ctx.fillStyle = step.accentHex;
    ctx.font = 'bold 54px "Segoe UI", Roboto, sans-serif';
    ctx.fillText(step.title, rx, 126);

    ctx.fillStyle = '#fff8e7';
    ctx.font = 'bold 28px "Segoe UI", Roboto, sans-serif';
    ctx.fillText(step.action, rx, 168);

    // HOW TO SET YOUR HAND section
    this.fillRoundedRect(ctx, rx, 194, rw, 232, 16, '#241913', 'rgba(226, 177, 76, 0.45)', 2);
    ctx.fillStyle = '#f5cc78';
    ctx.font = 'bold 21px "Segoe UI", Roboto, sans-serif';
    ctx.fillText('HOW TO SET YOUR HAND', rx + 22, 230);

    ctx.fillStyle = '#ffffff';
    ctx.font = '600 24px "Segoe UI", Roboto, sans-serif';
    step.setupRules.forEach((rule, idx) => {
      const ry = 274 + idx * 52;
      // Number badge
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
      ctx.font = '600 23px "Segoe UI", Roboto, sans-serif';
      this.drawWrappedText(ctx, rule, rx + 62, ry, rw - 82, 28);
    });

    // Avoid confusion tip (wrapped so long tips never clip at the right border)
    this.fillRoundedRect(ctx, rx, 440, rw, 70, 12, '#2d1f15', '#d9a441', 1.5);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 19px "Segoe UI", Roboto, sans-serif';
    this.drawWrappedText(ctx, `TIP:  ${step.avoidTip}`, rx + 18, 468, rw - 36, 25);

    // Live VR Hand Practice Feedback Bar
    const matched = snap.liveMatched;
    const isCompleted = snap.completedIds.includes(step.id);
    const barBg = matched ? '#14452f' : isCompleted ? '#163529' : '#1f1924';
    const barBorder = matched ? '#34d399' : isCompleted ? '#4ade80' : '#7c6f8a';
    this.fillRoundedRect(ctx, rx, 522, rw, 70, 14, barBg, barBorder, 2.5);

    ctx.textAlign = 'center';
    ctx.font = 'bold 24px "Segoe UI", Roboto, sans-serif';
    if (matched) {
      ctx.fillStyle = '#6ee7b7';
      ctx.fillText(`PERFECT!  ${step.title} DETECTED ON YOUR HAND!`, rx + rw * 0.5, 565);
    } else if (isCompleted) {
      ctx.fillStyle = '#86efac';
      ctx.fillText(`VERIFIED!  Tap "Next Gesture" or "Start Cooking"`, rx + rw * 0.5, 565);
    } else if (snap.liveDetectedPose) {
      ctx.fillStyle = '#fde68a';
      ctx.fillText(
        `Currently seeing: ${snap.liveDetectedPose.toUpperCase()}  —  Match the 3D hand on the right`,
        rx + rw * 0.5,
        565,
      );
    } else {
      ctx.fillStyle = '#d8d0e4';
      ctx.fillText(
        'Raise bare hand in VR to test this pose  (or tap Next / Start)',
        rx + rw * 0.5,
        565,
      );
    }
  }

  private drawAllSevenGrid(snap: TutorialSnapshot): void {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;

    ctx.clearRect(0, 0, W, H);
    this.fillRoundedRect(ctx, 4, 4, W - 8, H - 8, 22, '#1a120e', '#8c662a', 3);

    const padX = 24;
    const padY = 22;
    const gap = 16;

    // Row 1: 4 cards (Pinch, Point, Flat Palm, Spread)
    // Row 2: 3 cards centered (Thumbs Up, Thumbs Down, Fist)
    const cardW = (W - padX * 2 - gap * 3) / 4;
    const cardH = (H - padY * 2 - gap) / 2;

    GESTURE_TUTORIAL_STEPS.forEach((step, idx) => {
      const row = idx < 4 ? 0 : 1;
      const col = idx < 4 ? idx : idx - 4;
      const rowOffset = row === 1 ? (cardW + gap) * 0.5 : 0;
      const cx = padX + rowOffset + col * (cardW + gap);
      const cy = padY + row * (cardH + gap);
      const done = snap.completedIds.includes(step.id);

      this.fillRoundedRect(
        ctx,
        cx,
        cy,
        cardW,
        cardH,
        16,
        '#140e0c',
        done ? '#34d399' : step.accentHex,
        done ? 3 : 2,
      );

      // Mini hand schematic diagram
      this.drawHandDiagram(ctx, step.id, cx + cardW * 0.5, cy + 120, 0.62, step.accentHex);

      // Gesture title
      ctx.textAlign = 'center';
      ctx.fillStyle = done ? '#6ee7b7' : step.accentHex;
      ctx.font = 'bold 24px "Segoe UI", Roboto, sans-serif';
      ctx.fillText(done ? `${step.title}  ✓` : step.title, cx + cardW * 0.5, cy + 216);

      // Short posture cue
      ctx.fillStyle = '#fff8ec';
      ctx.font = '600 18px "Segoe UI", Roboto, sans-serif';
      ctx.fillText(step.shortCue, cx + cardW * 0.5, cy + 244);

      // Game action
      ctx.fillStyle = '#cbbba4';
      ctx.font = '600 16px "Segoe UI", Roboto, sans-serif';
      ctx.fillText(step.action.split('(')[0].trim(), cx + cardW * 0.5, cy + 268);
    });
  }

  /**
   * Draws an unmistakable, high-contrast anatomical hand posture diagram with
   * glowing extended fingers, clearly folded curled knuckles, and directional arrows.
   */
  private drawHandDiagram(
    ctx: CanvasRenderingContext2D,
    gesture: VRGestureId,
    cx: number,
    cy: number,
    scale: number,
    accent: string,
  ): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    const extFill = accent;
    const extStroke = '#fff8e7';
    const curlFill = '#3d2c22';
    const curlStroke = '#a68863';
    const palmFill = '#2a1e18';
    const palmStroke = '#d9a441';

    const drawCapsule = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      w: number,
      fill: string,
      stroke: string,
      highlightTip = false,
    ) => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = stroke;
      ctx.lineWidth = w + 5;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.strokeStyle = fill;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      if (highlightTip) {
        ctx.beginPath();
        ctx.arc(x2, y2, w * 0.55, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
      ctx.restore();
    };

    const drawCurledKnuckle = (x: number, y: number) => {
      ctx.save();
      ctx.fillStyle = curlFill;
      ctx.strokeStyle = curlStroke;
      ctx.lineWidth = 3;
      this.fillRoundedRect(ctx, x - 13, y - 14, 26, 36, 11, curlFill, curlStroke, 3);
      // Fold crease line
      ctx.beginPath();
      ctx.moveTo(x - 8, y + 4);
      ctx.lineTo(x + 8, y + 4);
      ctx.strokeStyle = '#7c6042';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    };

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
      const head = 12;
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(angle - 0.5), y2 - head * Math.sin(angle - 0.5));
      ctx.lineTo(x2 - head * Math.cos(angle + 0.5), y2 - head * Math.sin(angle + 0.5));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    if (gesture === 'thumbs-up' || gesture === 'thumbs-down') {
      const dir = gesture === 'thumbs-up' ? -1 : 1;
      // Side-view fist body
      this.fillRoundedRect(ctx, -38, -32, 92, 76, 22, palmFill, palmStroke, 4);
      // 4 stacked curled fingers on right side of fist
      for (let i = 0; i < 4; i++) {
        const fy = -22 + i * 17;
        this.fillRoundedRect(ctx, 10, fy, 46, 14, 7, curlFill, curlStroke, 2.5);
      }
      // Prominent extended thumb UP or DOWN
      const thumbStartY = dir < 0 ? -24 : 36;
      const thumbEndY = dir < 0 ? -108 : 114;
      drawCapsule(-14, thumbStartY, -18, thumbEndY, 22, extFill, extStroke, true);
      // Bold direction arrow beside thumb
      drawArrow(-56, thumbStartY, -56, thumbEndY, extFill);
      ctx.restore();
      return;
    }

    if (gesture === 'pinch') {
      // Palm base
      this.fillRoundedRect(ctx, -46, 8, 96, 82, 24, palmFill, palmStroke, 4);
      // Relaxed back fingers
      drawCapsule(12, 8, 28, -56, 15, '#594435', '#b59469', false);
      drawCapsule(32, 14, 52, -40, 14, '#594435', '#b59469', false);
      // Curved index & thumb meeting at glowing pinch point (-34, -46)
      ctx.save();
      ctx.lineCap = 'round';
      // Index arch
      ctx.strokeStyle = extStroke;
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.moveTo(-10, 8);
      ctx.quadraticCurveTo(-8, -64, -40, -46);
      ctx.stroke();
      ctx.strokeStyle = extFill;
      ctx.lineWidth = 16;
      ctx.stroke();
      // Thumb arch
      ctx.strokeStyle = extStroke;
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.moveTo(-42, 46);
      ctx.quadraticCurveTo(-74, -4, -44, -36);
      ctx.stroke();
      ctx.strokeStyle = extFill;
      ctx.lineWidth = 16;
      ctx.stroke();
      ctx.restore();
      // Glowing pinch contact ring + inward arrows
      ctx.beginPath();
      ctx.arc(-42, -41, 16, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 224, 102, 0.35)';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      drawArrow(-82, -62, -58, -48, '#ffffff');
      drawArrow(-6, -78, -28, -56, '#ffffff');
      ctx.restore();
      return;
    }

    // Standard upright palm base for Point, Flat Palm, Spread, Fist
    this.fillRoundedRect(ctx, -56, -4, 112, 92, 28, palmFill, palmStroke, 4);

    if (gesture === 'point') {
      // Extended Index straight up
      drawCapsule(-34, -4, -34, -108, 20, extFill, extStroke, true);
      // Curled Middle, Ring, Pinky
      drawCurledKnuckle(-8, -2);
      drawCurledKnuckle(18, 2);
      drawCurledKnuckle(44, 10);
      // Tucked thumb
      drawCapsule(-56, 38, -20, 20, 18, curlFill, curlStroke, false);
      // Upward pointer highlight arrow
      drawArrow(-68, -22, -68, -98, extFill);
    } else if (gesture === 'open-palm') {
      // All 4 fingers straight & pressed TOGETHER (parallel, zero gap!)
      drawCapsule(-33, -4, -33, -102, 18, extFill, extStroke, true);
      drawCapsule(-11, -6, -11, -112, 18, extFill, extStroke, true);
      drawCapsule(11, -4, 11, -104, 18, extFill, extStroke, true);
      drawCapsule(33, 2, 33, -84, 16, extFill, extStroke, true);
      // Thumb close beside palm
      drawCapsule(-56, 40, -68, -26, 18, extFill, extStroke, false);
      // Inward "TOGETHER" arrows on both sides of fingertips!
      drawArrow(-86, -76, -50, -76, '#ffffff');
      drawArrow(86, -76, 50, -76, '#ffffff');
    } else if (gesture === 'spread') {
      // All 4 fingers fanned WIDE APART!
      drawCapsule(-38, -4, -76, -96, 18, extFill, extStroke, true);
      drawCapsule(-12, -6, -24, -114, 18, extFill, extStroke, true);
      drawCapsule(14, -4, 34, -108, 18, extFill, extStroke, true);
      drawCapsule(40, 2, 84, -78, 16, extFill, extStroke, true);
      // Thumb fanned out wide
      drawCapsule(-56, 40, -106, -10, 18, extFill, extStroke, true);
      // Outward "FAN WIDE" arrows between fingertips!
      drawArrow(-42, -124, -74, -124, '#ffffff');
      drawArrow(42, -124, 76, -124, '#ffffff');
    } else if (gesture === 'fist') {
      // All 4 curled tightly
      drawCurledKnuckle(-36, -2);
      drawCurledKnuckle(-12, -4);
      drawCurledKnuckle(12, -2);
      drawCurledKnuckle(36, 4);
      // Thumb tucked flat sideways across curled fingers
      drawCapsule(-56, 32, 6, 18, 20, extFill, extStroke, false);
      // Subtle horizontal arrow indicating tucked thumb
      drawArrow(-52, 56, 4, 56, extFill);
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
