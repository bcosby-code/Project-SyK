import type { VRGestureId } from '../game/cookingEngine';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type HandSide = 'left' | 'right';
export type HandJointMap = Partial<Record<string, Vec3>>;

export const WEBXR_HAND_JOINTS: readonly string[] = [
  'wrist',
  'thumb-metacarpal',
  'thumb-phalanx-proximal',
  'thumb-phalanx-distal',
  'thumb-tip',
  'index-finger-metacarpal',
  'index-finger-phalanx-proximal',
  'index-finger-phalanx-intermediate',
  'index-finger-phalanx-distal',
  'index-finger-tip',
  'middle-finger-metacarpal',
  'middle-finger-phalanx-proximal',
  'middle-finger-phalanx-intermediate',
  'middle-finger-phalanx-distal',
  'middle-finger-tip',
  'ring-finger-metacarpal',
  'ring-finger-phalanx-proximal',
  'ring-finger-phalanx-intermediate',
  'ring-finger-phalanx-distal',
  'ring-finger-tip',
  'pinky-finger-metacarpal',
  'pinky-finger-phalanx-proximal',
  'pinky-finger-phalanx-intermediate',
  'pinky-finger-phalanx-distal',
  'pinky-finger-tip',
] as const;

export const HAND_BONE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  // Thumb
  ['wrist', 'thumb-metacarpal'],
  ['thumb-metacarpal', 'thumb-phalanx-proximal'],
  ['thumb-phalanx-proximal', 'thumb-phalanx-distal'],
  ['thumb-phalanx-distal', 'thumb-tip'],
  // Index
  ['wrist', 'index-finger-metacarpal'],
  ['index-finger-metacarpal', 'index-finger-phalanx-proximal'],
  ['index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate'],
  ['index-finger-phalanx-intermediate', 'index-finger-phalanx-distal'],
  ['index-finger-phalanx-distal', 'index-finger-tip'],
  // Middle
  ['wrist', 'middle-finger-metacarpal'],
  ['middle-finger-metacarpal', 'middle-finger-phalanx-proximal'],
  ['middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate'],
  ['middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal'],
  ['middle-finger-phalanx-distal', 'middle-finger-tip'],
  // Ring
  ['wrist', 'ring-finger-metacarpal'],
  ['ring-finger-metacarpal', 'ring-finger-phalanx-proximal'],
  ['ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate'],
  ['ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal'],
  ['ring-finger-phalanx-distal', 'ring-finger-tip'],
  // Pinky
  ['wrist', 'pinky-finger-metacarpal'],
  ['pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal'],
  ['pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate'],
  ['pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal'],
  ['pinky-finger-phalanx-distal', 'pinky-finger-tip'],
] as const;

export const FINGERTIP_JOINTS: readonly string[] = [
  'thumb-tip',
  'index-finger-tip',
  'middle-finger-tip',
  'ring-finger-tip',
  'pinky-finger-tip',
] as const;

export interface HandPoseClassification {
  gesture: VRGestureId | null;
  confidence: number;
  pinchRatio: number;
}

function dist(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * Dedicated, scale-invariant Pinch classifier for standard 25-joint WebXR hand tracking.
 * All other brittle static hand poses (Thumbs Up, Thumbs Down, Spread, Flat Palm,
 * Point, and Closed Fist) have been removed in favor of Pinch-activated 3D cooktop stations.
 */
export function classifyHandPose(joints: HandJointMap): HandPoseClassification {
  const wrist = joints['wrist'];
  const thumbTip = joints['thumb-tip'];
  const indexTip = joints['index-finger-tip'];
  const middleMcp = joints['middle-finger-phalanx-proximal'] ?? joints['middle-finger-metacarpal'];

  if (!wrist || !thumbTip || !indexTip || !middleMcp) {
    return {
      gesture: null,
      confidence: 0,
      pinchRatio: 1,
    };
  }

  // Palm reference length (wrist -> middle knuckle, typically ~0.085m - 0.105m)
  const palmScale = Math.max(0.055, dist(wrist, middleMcp));
  const pinchDist = dist(thumbTip, indexTip);
  const pinchRatio = pinchDist / palmScale;
  // Guard against closed fists where a tightly curled index tip sits near the thumb
  const indexExtension = dist(wrist, indexTip) / palmScale;

  // Responsive, natural Pinch threshold (~3.2cm on average human hand)
  const pinchThreshold = Math.max(0.03, palmScale * 0.34);
  if (pinchDist <= pinchThreshold && indexExtension >= 1.15) {
    const confidence = Math.max(0.6, Math.min(1, 1 - pinchDist / (pinchThreshold * 1.35)));
    return {
      gesture: 'pinch',
      confidence,
      pinchRatio,
    };
  }

  return {
    gesture: null,
    confidence: 0,
    pinchRatio,
  };
}

/**
 * Jitter-tolerant per-hand Pinch hold stabilizer.
 * Survives brief 1–5 frame optical tracking dropouts (85ms grace window) and
 * fires snappily on intentional Pinch (~35ms hold, 320ms debounce).
 */
export class GestureHoldStabilizer {
  private candidate: VRGestureId | null = null;
  private holdMs = 0;
  private missMs = 0;
  private activeTriggered: VRGestureId | null = null;
  private cooldownMs = 0;

  reset(): void {
    this.candidate = null;
    this.holdMs = 0;
    this.missMs = 0;
    this.activeTriggered = null;
    this.cooldownMs = 0;
  }

  getActivePose(): VRGestureId | null {
    return this.activeTriggered ?? this.candidate;
  }

  update(
    detected: VRGestureId | null,
    dtMs: number,
  ): { triggered: VRGestureId | null; active: VRGestureId | null } {
    const dt = Math.max(0, Math.min(dtMs, 250));
    if (this.cooldownMs > 0) {
      this.cooldownMs = Math.max(0, this.cooldownMs - dt);
    }

    if (detected === null) {
      this.missMs += dt;
      if (this.missMs < 85 && this.candidate !== null) {
        return { triggered: null, active: this.candidate };
      }
      this.candidate = null;
      this.holdMs = 0;
      this.missMs = 0;
      this.activeTriggered = null;
      return { triggered: null, active: null };
    }

    this.missMs = 0;

    if (detected !== this.candidate) {
      this.candidate = detected;
      this.holdMs = dt;
      if (this.activeTriggered !== detected) {
        this.activeTriggered = null;
      }
      return { triggered: null, active: detected };
    }

    this.holdMs += dt;
    if (this.activeTriggered !== detected) {
      if (this.holdMs >= 35 && this.cooldownMs <= 0) {
        this.activeTriggered = detected;
        this.cooldownMs = 320;
        return { triggered: detected, active: detected };
      }
      return { triggered: null, active: detected };
    }

    return { triggered: null, active: detected };
  }
}
