import * as THREE from 'three';
import * as xb from 'xrblocks';
import type { VRGestureId } from '../game/cookingEngine';
import {
  FINGERTIP_JOINTS,
  GestureHoldStabilizer,
  HAND_BONE_PAIRS,
  WEBXR_HAND_JOINTS,
  classifyHandPose,
  type HandJointMap,
  type HandSide,
  type Vec3,
} from './handGestureClassifier';

export interface HandTrackingStatus {
  leftTracked: boolean;
  rightTracked: boolean;
  leftPose: VRGestureId | null;
  rightPose: VRGestureId | null;
  source: 'webxr' | 'simulator' | 'none';
}

export interface RealHandCallbacks {
  onGestureTriggered: (side: HandSide, gesture: VRGestureId) => void;
  onPinchAction: (
    side: HandSide,
    pinchPoint: THREE.Vector3,
    aimOrigin: THREE.Vector3,
    aimDirection: THREE.Vector3,
  ) => void;
  onIndexTouch: (side: HandSide, tipPosition: THREE.Vector3) => void;
}

const GESTURE_GLOW_COLORS: Record<VRGestureId, number> = {
  pinch: 0xffe066,
  spread: 0xff6b2b,
  point: 0x38bdf8,
  'open-palm': 0xfacc15,
  'thumbs-up': 0x34d399,
  'thumbs-down': 0xf87171,
  fist: 0xc084fc,
};

const DEFAULT_HAND_COLOR = 0xe8c47a;
const _upAxis = new THREE.Vector3(0, 1, 0);
const _posA = new THREE.Vector3();
const _posB = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _pinchPoint = new THREE.Vector3();
const _aimOrigin = new THREE.Vector3();
const _aimDir = new THREE.Vector3();
const _tipVec = new THREE.Vector3();
const _worldPos = new THREE.Vector3();

interface HandVisualRig {
  root: THREE.Group;
  jointMeshes: Map<string, THREE.Mesh>;
  bones: Array<{ from: string; to: string; mesh: THREE.Mesh }>;
  jointMat: THREE.MeshStandardMaterial;
  tipMat: THREE.MeshStandardMaterial;
  boneMat: THREE.MeshStandardMaterial;
  palmRing: THREE.Mesh;
}

/**
 * Direct WebXR Real-Hand Registration, Visualization & Gesture Pipeline.
 *
 * Reads live 25-joint poses directly from `session.inputSources` via `frame.getJointPose`
 * every frame (with automatic fallback to `xb.core.input.controllerHands` and
 * `xb.core.input.hands` for simulator / alternate runtimes), repairs missing hand aliases,
 * renders zero-CDN glowing medieval alchemist hands, and runs calibrated human-hand
 * gesture recognition + bare-hand pinch/touch interaction.
 */
export class RealHandTracker {
  readonly group = new THREE.Group();

  private readonly callbacks: RealHandCallbacks;
  private readonly rigs: Record<HandSide, HandVisualRig>;
  private readonly stabilizers: Record<HandSide, GestureHoldStabilizer> = {
    left: new GestureHoldStabilizer(),
    right: new GestureHoldStabilizer(),
  };
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly sharedJointGeo: THREE.SphereGeometry;
  private readonly sharedTipGeo: THREE.SphereGeometry;
  private readonly sharedBoneGeo: THREE.CylinderGeometry;
  private readonly sharedRingGeo: THREE.TorusGeometry;

  private status: HandTrackingStatus = {
    leftTracked: false,
    rightTracked: false,
    leftPose: null,
    rightPose: null,
    source: 'none',
  };

  constructor(callbacks: RealHandCallbacks) {
    this.callbacks = callbacks;
    this.group.name = 'RealHandTrackerRig';
    this.group.xb = { pointerEvents: 'none' };

    this.sharedJointGeo = this.track(new THREE.SphereGeometry(0.0065, 10, 8));
    this.sharedTipGeo = this.track(new THREE.SphereGeometry(0.009, 12, 10));
    this.sharedBoneGeo = this.track(new THREE.CylinderGeometry(0.0036, 0.0044, 1, 8));
    this.sharedRingGeo = this.track(new THREE.TorusGeometry(0.025, 0.003, 8, 24));

    this.rigs = {
      left: this.createHandRig('left'),
      right: this.createHandRig('right'),
    };
  }

  private track<T extends { dispose: () => void }>(res: T): T {
    this.disposables.push(res);
    return res;
  }

  private createHandRig(side: HandSide): HandVisualRig {
    const root = new THREE.Group();
    root.name = `AlchemistHand_${side}`;
    root.visible = false;
    root.xb = { pointerEvents: 'none' };

    const jointMat = this.track(
      new THREE.MeshStandardMaterial({
        color: DEFAULT_HAND_COLOR,
        emissive: 0x6b4a16,
        emissiveIntensity: 0.45,
        roughness: 0.32,
        metalness: 0.55,
      }),
    );

    const tipMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xfff3c4,
        emissive: DEFAULT_HAND_COLOR,
        emissiveIntensity: 0.95,
        roughness: 0.2,
        metalness: 0.3,
      }),
    );

    const boneMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xc99c52,
        emissive: 0x4a310e,
        emissiveIntensity: 0.35,
        roughness: 0.4,
        metalness: 0.65,
      }),
    );

    const tipSet = new Set(FINGERTIP_JOINTS);
    const jointMeshes = new Map<string, THREE.Mesh>();
    for (const jointName of WEBXR_HAND_JOINTS) {
      const isTip = tipSet.has(jointName);
      const mesh = new THREE.Mesh(
        isTip ? this.sharedTipGeo : this.sharedJointGeo,
        isTip ? tipMat : jointMat,
      );
      mesh.visible = false;
      mesh.xb = { pointerEvents: 'none' };
      root.add(mesh);
      jointMeshes.set(jointName, mesh);
    }

    const bones: Array<{ from: string; to: string; mesh: THREE.Mesh }> = [];
    for (const [from, to] of HAND_BONE_PAIRS) {
      const mesh = new THREE.Mesh(this.sharedBoneGeo, boneMat);
      mesh.visible = false;
      mesh.xb = { pointerEvents: 'none' };
      root.add(mesh);
      bones.push({ from, to, mesh });
    }

    const palmRing = new THREE.Mesh(this.sharedRingGeo, tipMat);
    palmRing.visible = false;
    palmRing.xb = { pointerEvents: 'none' };
    root.add(palmRing);

    this.group.add(root);
    return { root, jointMeshes, bones, jointMat, tipMat, boneMat, palmRing };
  }

  getStatus(): HandTrackingStatus {
    return { ...this.status };
  }

  update(dt: number): HandTrackingStatus {
    const dtMs = dt * 1000;
    const sampled = this.sampleAllHands();

    const nextStatus: HandTrackingStatus = {
      leftTracked: Boolean(sampled.left),
      rightTracked: Boolean(sampled.right),
      leftPose: null,
      rightPose: null,
      source: sampled.source,
    };

    for (const side of ['left', 'right'] as const) {
      const joints = sampled[side];
      const rig = this.rigs[side];
      const stabilizer = this.stabilizers[side];

      if (!joints) {
        rig.root.visible = false;
        stabilizer.reset();
        continue;
      }

      const classified = classifyHandPose(joints);
      const { triggered, active } = stabilizer.update(classified.gesture, dtMs);
      if (side === 'left') nextStatus.leftPose = active;
      else nextStatus.rightPose = active;

      // Update glowing 3D articulated hand skeleton
      this.updateHandRig(rig, joints, active);

      // Emit continuous index fingertip position for direct bare-hand ingredient touch
      const indexTip = joints['index-finger-tip'];
      if (indexTip) {
        _tipVec.set(indexTip.x, indexTip.y, indexTip.z);
        this.callbacks.onIndexTouch(side, _tipVec);
      }

      // Emit triggered gesture / pinch action
      if (triggered === 'pinch') {
        const thumbTip = joints['thumb-tip'];
        const wrist = joints['wrist'];
        const indexMcp = joints['index-finger-phalanx-proximal'] ?? joints['index-finger-metacarpal'];
        if (thumbTip && indexTip) {
          _pinchPoint.set(
            (thumbTip.x + indexTip.x) * 0.5,
            (thumbTip.y + indexTip.y) * 0.5,
            (thumbTip.z + indexTip.z) * 0.5,
          );
          if (wrist && indexMcp) {
            _aimOrigin.set(wrist.x, wrist.y, wrist.z);
            _aimDir.set(indexMcp.x - wrist.x, indexMcp.y - wrist.y, indexMcp.z - wrist.z).normalize();
          } else {
            _aimOrigin.copy(_pinchPoint);
            _aimDir.set(0, 0, -1);
          }
          this.callbacks.onPinchAction(side, _pinchPoint, _aimOrigin, _aimDir);
        }
      } else if (triggered) {
        this.callbacks.onGestureTriggered(side, triggered);
      }
    }

    this.status = nextStatus;
    return nextStatus;
  }

  private sampleAllHands(): {
    left: HandJointMap | null;
    right: HandJointMap | null;
    source: 'webxr' | 'simulator' | 'none';
  } {
    let left: HandJointMap | null = null;
    let right: HandJointMap | null = null;
    let source: 'webxr' | 'simulator' | 'none' = 'none';

    const renderer = xb.core.renderer as THREE.WebGLRenderer | undefined;
    const xr = renderer?.xr;

    // 1. Primary path: Direct WebXR XRSession.inputSources + XRFrame.getJointPose()
    // Works on EVERY WebXR hand-tracking headset even if Three.js/XRBlocks missed 'connected'
    if (xr?.isPresenting) {
      const session = xr.getSession?.();
      const frame = xr.getFrame?.();
      const refSpace = xr.getReferenceSpace?.();

      if (session && frame && refSpace && typeof frame.getJointPose === 'function') {
        const inputSources = Array.from(session.inputSources ?? []);
        let fallbackSide: HandSide = 'left';

        for (const inputSource of inputSources) {
          const xrHand = inputSource.hand;
          if (!xrHand) continue;

          const joints: HandJointMap = {};
          let validJoints = 0;

          for (const jointName of WEBXR_HAND_JOINTS) {
            const xrJointSpace = xrHand.get(jointName as XRHandJoint);
            if (!xrJointSpace) continue;
            const pose = frame.getJointPose(xrJointSpace, refSpace);
            if (!pose) continue;
            const p = pose.transform.position;
            joints[jointName] = { x: p.x, y: p.y, z: p.z };
            validJoints += 1;
          }

          if (validJoints < 6 && typeof xrHand.entries === 'function') {
            for (const [jointName, xrJointSpace] of xrHand.entries()) {
              if (!xrJointSpace) continue;
              const pose = frame.getJointPose(xrJointSpace, refSpace);
              if (!pose) continue;
              const p = pose.transform.position;
              joints[String(jointName)] = { x: p.x, y: p.y, z: p.z };
              validJoints += 1;
            }
          }

          if (validJoints >= 6) {
            const side: HandSide =
              inputSource.handedness === 'left'
                ? 'left'
                : inputSource.handedness === 'right'
                  ? 'right'
                  : fallbackSide;
            if (side === 'left') left = joints;
            else right = joints;
            fallbackSide = side === 'left' ? 'right' : 'left';
            source = 'webxr';
          }
        }
      }
    }

    // 2. Secondary path: Read XR Blocks / Three.js controllerHands & input.hands
    // (Covers Simulator POSE mode and any runtime that populates hand.joints directly)
    const input = xb.core.input as unknown as {
      hands?: Array<{ visible?: boolean; joints?: Record<string, THREE.Object3D>; updateMatrixWorld?: (force?: boolean) => void }>;
      controllerHands?: Array<{ visible?: boolean; joints?: Record<string, THREE.Object3D>; updateMatrixWorld?: (force?: boolean) => void }>;
      controllers?: Array<{ inputSource?: XRInputSource }>;
      setHandAlias?: (index: number, hand: unknown) => void;
    } | undefined;

    if ((!left || !right) && input) {
      const isXR = Boolean(xr?.isPresenting);
      // First check controllerHands[0..3] and repair any missing aliases
      const controllerHands = input.controllerHands ?? [];
      const controllers = input.controllers ?? [];
      for (let i = 0; i < controllerHands.length; i++) {
        const cHand = controllerHands[i];
        if (!cHand?.joints || (!isXR && !cHand.visible)) continue;
        const handedness = controllers[i]?.inputSource?.handedness;
        const side: HandSide =
          handedness === 'left' ? 'left' : handedness === 'right' ? 'right' : i % 2 === 0 ? 'left' : 'right';
        if (side === 'left' && !left) {
          const parsed = this.extractJointsFromThreeHand(cHand, isXR);
          if (parsed) {
            left = parsed;
            if (source === 'none') source = isXR ? 'webxr' : 'simulator';
            if (input.hands?.[0] !== cHand) input.setHandAlias?.(0, cHand);
          }
        } else if (side === 'right' && !right) {
          const parsed = this.extractJointsFromThreeHand(cHand, isXR);
          if (parsed) {
            right = parsed;
            if (source === 'none') source = isXR ? 'webxr' : 'simulator';
            if (input.hands?.[1] !== cHand) input.setHandAlias?.(1, cHand);
          }
        }
      }

      // Check standard input.hands[0] (left) and input.hands[1] (right)
      const hands = input.hands ?? [];
      if (!left && hands[0]?.joints && (isXR || hands[0].visible)) {
        const parsed = this.extractJointsFromThreeHand(hands[0], isXR);
        if (parsed) {
          left = parsed;
          if (source === 'none') source = isXR ? 'webxr' : 'simulator';
        }
      }
      if (!right && hands[1]?.joints && (isXR || hands[1].visible)) {
        const parsed = this.extractJointsFromThreeHand(hands[1], isXR);
        if (parsed) {
          right = parsed;
          if (source === 'none') source = isXR ? 'webxr' : 'simulator';
        }
      }
    }

    return { left, right, source };
  }

  private extractJointsFromThreeHand(
    hand: {
      visible?: boolean;
      joints?: Record<string, THREE.Object3D>;
      updateMatrixWorld?: (force?: boolean) => void;
    },
    allowHiddenHand: boolean,
  ): HandJointMap | null {
    if (!hand.joints || (!allowHiddenHand && !hand.visible)) return null;
    // CRITICAL: Force matrixWorld refresh BEFORE reading positions so joints are never stale/identity!
    hand.updateMatrixWorld?.(true);

    const map: HandJointMap = {};
    let count = 0;
    for (const jointName of WEBXR_HAND_JOINTS) {
      const jointObj = hand.joints[jointName];
      if (!jointObj || jointObj.visible === false) continue;
      jointObj.getWorldPosition(_worldPos);
      // Skip uninitialized origin joints if all zeros
      if (
        Math.abs(_worldPos.x) < 1e-6 &&
        Math.abs(_worldPos.y) < 1e-6 &&
        Math.abs(_worldPos.z) < 1e-6
      ) {
        continue;
      }
      map[jointName] = { x: _worldPos.x, y: _worldPos.y, z: _worldPos.z };
      count += 1;
    }

    return count >= 6 ? map : null;
  }

  private updateHandRig(
    rig: HandVisualRig,
    joints: HandJointMap,
    activePose: VRGestureId | null,
  ): void {
    rig.root.visible = true;

    const glowHex = activePose ? GESTURE_GLOW_COLORS[activePose] : DEFAULT_HAND_COLOR;
    rig.tipMat.emissive.setHex(glowHex);
    rig.tipMat.emissiveIntensity = activePose ? 1.55 : 0.75;
    rig.jointMat.emissive.setHex(activePose ? glowHex : 0x6b4a16);
    rig.jointMat.emissiveIntensity = activePose ? 0.8 : 0.4;

    // Position all tracked joints
    for (const [name, mesh] of rig.jointMeshes.entries()) {
      const p: Vec3 | undefined = joints[name];
      if (!p) {
        mesh.visible = false;
        continue;
      }
      mesh.position.set(p.x, p.y, p.z);
      mesh.visible = true;
    }

    // Orient and scale finger bone cylinders between connected joints
    for (const bone of rig.bones) {
      const a = joints[bone.from];
      const b = joints[bone.to];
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

    // Center glowing rune ring over palm (midpoint between wrist and middle knuckle)
    const wrist = joints['wrist'];
    const middleMcp = joints['middle-finger-phalanx-proximal'] ?? joints['middle-finger-metacarpal'];
    if (wrist && middleMcp) {
      rig.palmRing.position.set(
        (wrist.x + middleMcp.x) * 0.5,
        (wrist.y + middleMcp.y) * 0.5,
        (wrist.z + middleMcp.z) * 0.5,
      );
      _dir.set(middleMcp.x - wrist.x, middleMcp.y - wrist.y, middleMcp.z - wrist.z).normalize();
      rig.palmRing.quaternion.setFromUnitVectors(_upAxis, _dir);
      rig.palmRing.visible = true;
    } else {
      rig.palmRing.visible = false;
    }
  }

  dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
