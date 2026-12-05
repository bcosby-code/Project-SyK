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
  extendedCount: number;
  spreadRatio: number;
  thumbDirY: number;
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function len(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

function dist(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function normalize(v: Vec3): Vec3 {
  const l = len(v);
  if (l < 1e-6) return { x: 0, y: 0, z: 0 };
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

function fingerExtensionState(
  wrist: Vec3,
  mcp: Vec3 | undefined,
  pip: Vec3 | undefined,
  tip: Vec3 | undefined,
  palmScale: number,
): { extended: boolean; curled: boolean; score: number } {
  if (!mcp || !tip) {
    return { extended: false, curled: false, score: 0.5 };
  }

  const tipFromWrist = dist(tip, wrist);
  const mcpFromWrist = Math.max(dist(mcp, wrist), palmScale * 0.65);
  const ratio = tipFromWrist / mcpFromWrist;

  // Straightness via mcp->pip vs pip->tip cosine when intermediate joint exists
  let straightCos = 0.5;
  if (pip) {
    const v1 = normalize(sub(pip, mcp));
    const v2 = normalize(sub(tip, pip));
    straightCos = dot(v1, v2); // +1 straight, -1 folded back
  }

  // Real human hands: extended fingers reach >1.52x wrist-to-mcp and stay fairly straight (>0.35)
  const extended = ratio >= 1.52 && straightCos >= 0.35;
  // Curled fingers pull tip back near or below knuckle distance (<1.34x) or bend sharply (<0.15)
  const curled = ratio <= 1.36 || straightCos <= 0.15;

  const ratioScore = Math.max(0, Math.min(1, (ratio - 1.15) / 0.65));
  const cosScore = Math.max(0, Math.min(1, (straightCos + 0.2) / 1.1));
  return { extended, curled, score: ratioScore * 0.6 + cosScore * 0.4 };
}

/**
 * Calibrated, scale-invariant, orientation-tolerant real-hand gesture classifier
 * for standard 25-joint WebXR hand tracking (Meta Quest, Galaxy XR, Vision Pro, Pico, etc.).
 * Designed specifically for real human hands rather than synthetic rigid poses.
 */
export function classifyHandPose(joints: HandJointMap): HandPoseClassification {
  const wrist = joints['wrist'];
  const thumbTip = joints['thumb-tip'];
  const indexTip = joints['index-finger-tip'];
  const middleTip = joints['middle-finger-tip'];
  const ringTip = joints['ring-finger-tip'];
  const pinkyTip = joints['pinky-finger-tip'];

  const indexMcp = joints['index-finger-phalanx-proximal'] ?? joints['index-finger-metacarpal'];
  const middleMcp = joints['middle-finger-phalanx-proximal'] ?? joints['middle-finger-metacarpal'];
  const ringMcp = joints['ring-finger-phalanx-proximal'] ?? joints['ring-finger-metacarpal'];
  const pinkyMcp = joints['pinky-finger-phalanx-proximal'] ?? joints['pinky-finger-metacarpal'];

  if (!wrist || !thumbTip || !indexTip || !middleMcp) {
    return {
      gesture: null,
      confidence: 0,
      pinchRatio: 1,
      extendedCount: 0,
      spreadRatio: 0,
      thumbDirY: 0,
    };
  }

  // Palm reference length (wrist -> middle knuckle, typically ~0.085m - 0.105m)
  const palmScale = Math.max(0.055, dist(wrist, middleMcp));

  const indexState = fingerExtensionState(
    wrist,
    indexMcp,
    joints['index-finger-phalanx-intermediate'],
    indexTip,
    palmScale,
  );
  const middleState = fingerExtensionState(
    wrist,
    middleMcp,
    joints['middle-finger-phalanx-intermediate'],
    middleTip,
    palmScale,
  );
  const ringState = fingerExtensionState(
    wrist,
    ringMcp,
    joints['ring-finger-phalanx-intermediate'],
    ringTip,
    palmScale,
  );
  const pinkyState = fingerExtensionState(
    wrist,
    pinkyMcp,
    joints['pinky-finger-phalanx-intermediate'],
    pinkyTip,
    palmScale,
  );

  // Thumb geometry
  const thumbBase = joints['thumb-phalanx-proximal'] ?? joints['thumb-metacarpal'] ?? wrist;
  const thumbVec = sub(thumbTip, thumbBase);
  const thumbLen = len(thumbVec);
  const thumbDir = normalize(thumbVec);
  const thumbDirY = thumbDir.y;
  const thumbExtended = thumbLen >= palmScale * 0.42;

  const pinchDist = dist(thumbTip, indexTip);
  const pinchRatio = pinchDist / palmScale;

  const fourFingers = [indexState, middleState, ringState, pinkyState];
  const extendedCount = fourFingers.filter((f) => f.extended).length;
  const curledCount = fourFingers.filter((f) => f.curled).length;

  // Compute adjacent fingertip spread among the 4 main fingers
  const tipPairs: number[] = [];
  if (indexTip && middleTip) tipPairs.push(dist(indexTip, middleTip) / palmScale);
  if (middleTip && ringTip) tipPairs.push(dist(middleTip, ringTip) / palmScale);
  if (ringTip && pinkyTip) tipPairs.push(dist(ringTip, pinkyTip) / palmScale);
  const spreadRatio =
    tipPairs.length > 0 ? tipPairs.reduce((a, b) => a + b, 0) / tipPairs.length : 0;

  // 1. PINCH: thumb tip and index tip touching / very close (< 3.4cm on average hand)
  // Avoid triggering pinch during a tight closed fist where all 4 fingers are curled into palm
  const pinchThreshold = Math.max(0.032, palmScale * 0.36);
  const isFistLike = curledCount >= 4 && !indexState.extended && dist(indexTip, wrist) < palmScale * 1.15;
  if (pinchDist <= pinchThreshold && !isFistLike) {
    const conf = Math.max(0.55, Math.min(1, 1 - pinchDist / (pinchThreshold * 1.35)));
    return { gesture: 'pinch', confidence: conf, pinchRatio, extendedCount, spreadRatio, thumbDirY };
  }

  // 2. THUMBS UP / THUMBS DOWN: thumb clearly extended vertically while fingers are curled
  const thumbAwayFromIndex =
    indexMcp ? dist(thumbTip, indexMcp) / palmScale >= 0.48 : thumbExtended;
  if (curledCount >= 3 && !indexState.extended && thumbExtended && thumbAwayFromIndex) {
    if (thumbDirY >= 0.42) {
      return {
        gesture: 'thumbs-up',
        confidence: Math.min(1, 0.55 + thumbDirY * 0.45),
        pinchRatio,
        extendedCount,
        spreadRatio,
        thumbDirY,
      };
    }
    if (thumbDirY <= -0.42) {
      return {
        gesture: 'thumbs-down',
        confidence: Math.min(1, 0.55 + Math.abs(thumbDirY) * 0.45),
        pinchRatio,
        extendedCount,
        spreadRatio,
        thumbDirY,
      };
    }
  }

  // 3. POINT: index clearly extended, middle + ring + pinky curled (tolerate relaxed pinky/ring)
  if (
    indexState.extended &&
    middleState.curled &&
    (ringState.curled || pinkyState.curled) &&
    extendedCount <= 1
  ) {
    return {
      gesture: 'point',
      confidence: Math.min(1, 0.6 + indexState.score * 0.35),
      pinchRatio,
      extendedCount,
      spreadRatio,
      thumbDirY,
    };
  }

  // 4. SPREAD vs FLAT PALM: at least 3 of 4 main fingers extended (real hands often have a slightly relaxed pinky)
  if (extendedCount >= 3 && indexState.extended && middleState.extended) {
    // Wide finger separation => SPREAD (Ignis Fire)
    // Fingers together => FLAT PALM (Rune Glaze)
    if (spreadRatio >= 0.36) {
      return {
        gesture: 'spread',
        confidence: Math.min(1, 0.55 + (spreadRatio - 0.25) * 1.4),
        pinchRatio,
        extendedCount,
        spreadRatio,
        thumbDirY,
      };
    }
    return {
      gesture: 'open-palm',
      confidence: Math.min(1, 0.65 + (0.4 - spreadRatio)),
      pinchRatio,
      extendedCount,
      spreadRatio,
      thumbDirY,
    };
  }

  // 5. FIST: all 4 main fingers curled and thumb is NOT strongly pointing up/down
  if (curledCount >= 4 && Math.abs(thumbDirY) < 0.42) {
    return {
      gesture: 'fist',
      confidence: 0.82,
      pinchRatio,
      extendedCount,
      spreadRatio,
      thumbDirY,
    };
  }

  return { gesture: null, confidence: 0, pinchRatio, extendedCount, spreadRatio, thumbDirY };
}

/**
 * Pure per-hand gesture hold stabilizer so transitions between poses don't accidentally
 * misfire, while intentional poses fire snappily (~120ms hold, 40ms for pinch).
 */
export class GestureHoldStabilizer {
  private candidate: VRGestureId | null = null;
  private holdMs = 0;
  private activeTriggered: VRGestureId | null = null;
  private cooldownMs = 0;

  reset(): void {
    this.candidate = null;
    this.holdMs = 0;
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
      this.candidate = null;
      this.holdMs = 0;
      this.activeTriggered = null;
      return { triggered: null, active: null };
    }

    if (detected !== this.candidate) {
      this.candidate = detected;
      this.holdMs = dt;
      // Release previous trigger lock once the hand changes pose
      if (this.activeTriggered !== detected) {
        this.activeTriggered = null;
      }
      return { triggered: null, active: detected };
    }

    this.holdMs += dt;
    const requiredHoldMs = detected === 'pinch' ? 40 : 120;
    if (
      this.activeTriggered !== detected &&
      this.holdMs >= requiredHoldMs &&
      this.cooldownMs <= 0
    ) {
      this.activeTriggered = detected;
      this.cooldownMs = detected === 'pinch' ? 320 : 850;
      return { triggered: detected, active: detected };
    }

    return { triggered: null, active: detected };
  }
}
