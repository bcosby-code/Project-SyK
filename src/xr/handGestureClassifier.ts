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
  spreadExpansion: number;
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

interface FingerState {
  extended: boolean;
  curled: boolean;
  score: number;
}

/**
 * Anatomically invariant finger extension/curl evaluator for real human WebXR hands.
 * Uses three complementary scale-invariant metrics with near-zero dead zone so relaxed
 * human curls (Point, Thumbs Up/Down, Fist) and natural extensions (Flat Palm, Spread, Point)
 * are always classified decisively.
 */
function fingerExtensionState(
  wrist: Vec3,
  mcp: Vec3 | undefined,
  pip: Vec3 | undefined,
  dip: Vec3 | undefined,
  tip: Vec3 | undefined,
  palmScale: number,
): FingerState {
  if (!mcp || !tip) {
    return { extended: false, curled: false, score: 0.5 };
  }

  const tipFromWrist = dist(tip, wrist);
  const mcpFromWrist = Math.max(dist(mcp, wrist), palmScale * 0.6);
  const ratio = tipFromWrist / mcpFromWrist;

  let straightCos = 0.5;
  let tipBeyondPip = ratio / 1.32;
  let curlRatio = 0.8;

  if (pip) {
    const pipFromWrist = Math.max(0.015, dist(pip, wrist));
    tipBeyondPip = tipFromWrist / pipFromWrist;

    const v1 = normalize(sub(pip, mcp));
    const v2 = normalize(sub(tip, pip));
    straightCos = dot(v1, v2); // +1 straight, -1 folded back

    const chainLen = dip
      ? dist(mcp, pip) + dist(pip, dip) + dist(dip, tip)
      : dist(mcp, pip) + dist(pip, tip);
    curlRatio = dist(mcp, tip) / Math.max(0.01, chainLen);
  }

  // Real human extended finger: fingertip reaches well past PIP knuckle and stays reasonably straight
  const extended =
    (tipBeyondPip >= 1.12 && curlRatio >= 0.72 && straightCos >= 0.15) ||
    (ratio >= 1.48 && straightCos >= 0.2);

  // Real human curled finger: fingertip bends back near/behind PIP or folds below chord threshold
  const curled =
    !extended &&
    (tipBeyondPip <= 1.12 || curlRatio <= 0.74 || ratio <= 1.46 || straightCos <= 0.28);

  const ratioScore = Math.max(0, Math.min(1, (ratio - 1.1) / 0.65));
  const cosScore = Math.max(0, Math.min(1, (straightCos + 0.15) / 1.05));
  return { extended, curled, score: ratioScore * 0.55 + cosScore * 0.45 };
}

/**
 * Calibrated, scale-invariant, orientation-tolerant real-hand gesture classifier
 * for standard 25-joint WebXR hand tracking (Meta Quest, Galaxy XR, Vision Pro, Pico, etc.).
 * Accurately separates all 7 game gestures on real human hands:
 * Pinch, Point, Flat Palm, Spread, Thumbs Up, Thumbs Down, and Fist.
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
      spreadExpansion: 1,
      thumbDirY: 0,
    };
  }

  // Palm reference length (wrist -> middle knuckle, typically ~0.085m - 0.105m)
  const palmScale = Math.max(0.055, dist(wrist, middleMcp));

  const indexState = fingerExtensionState(
    wrist,
    indexMcp,
    joints['index-finger-phalanx-intermediate'],
    joints['index-finger-phalanx-distal'],
    indexTip,
    palmScale,
  );
  const middleState = fingerExtensionState(
    wrist,
    middleMcp,
    joints['middle-finger-phalanx-intermediate'],
    joints['middle-finger-phalanx-distal'],
    middleTip,
    palmScale,
  );
  const ringState = fingerExtensionState(
    wrist,
    ringMcp,
    joints['ring-finger-phalanx-intermediate'],
    joints['ring-finger-phalanx-distal'],
    ringTip,
    palmScale,
  );
  const pinkyState = fingerExtensionState(
    wrist,
    pinkyMcp,
    joints['pinky-finger-phalanx-intermediate'],
    joints['pinky-finger-phalanx-distal'],
    pinkyTip,
    palmScale,
  );

  // Thumb geometry (use metacarpal/proximal -> tip for clean anatomical direction)
  const thumbRoot = joints['thumb-metacarpal'] ?? joints['thumb-phalanx-proximal'] ?? wrist;
  const thumbProx = joints['thumb-phalanx-proximal'] ?? thumbRoot;
  const thumbVec = sub(thumbTip, thumbRoot);
  const thumbProxVec = sub(thumbTip, thumbProx);
  const thumbLen = len(thumbVec);
  const thumbDir = normalize(thumbVec);
  const thumbProxDir = normalize(thumbProxVec);
  // Use the stronger vertical component of full thumb vs distal thumb segment
  const thumbDirY =
    Math.abs(thumbProxDir.y) > Math.abs(thumbDir.y) ? thumbProxDir.y : thumbDir.y;
  const thumbExtended = thumbLen >= palmScale * 0.44 || len(thumbProxVec) >= palmScale * 0.36;

  const pinchDist = dist(thumbTip, indexTip);
  const pinchRatio = pinchDist / palmScale;

  const fourFingers = [indexState, middleState, ringState, pinkyState];
  const extendedCount = fourFingers.filter((f) => f.extended).length;
  const curledCount = fourFingers.filter((f) => f.curled).length;

  // Compute adjacent fingertip separation relative to both palmScale AND knuckle spacing
  const tipPairs: number[] = [];
  const mcpPairs: number[] = [];
  if (indexTip && middleTip) {
    tipPairs.push(dist(indexTip, middleTip));
    if (indexMcp && middleMcp) mcpPairs.push(dist(indexMcp, middleMcp));
  }
  if (middleTip && ringTip) {
    tipPairs.push(dist(middleTip, ringTip));
    if (middleMcp && ringMcp) mcpPairs.push(dist(middleMcp, ringMcp));
  }
  if (ringTip && pinkyTip) {
    tipPairs.push(dist(ringTip, pinkyTip));
    if (ringMcp && pinkyMcp) mcpPairs.push(dist(ringMcp, pinkyMcp));
  }
  const avgTipDist =
    tipPairs.length > 0 ? tipPairs.reduce((a, b) => a + b, 0) / tipPairs.length : 0;
  const avgMcpDist =
    mcpPairs.length > 0 ? mcpPairs.reduce((a, b) => a + b, 0) / mcpPairs.length : palmScale * 0.22;
  const spreadRatio = avgTipDist / palmScale;
  const spreadExpansion = avgTipDist / Math.max(0.012, avgMcpDist);

  // Average knuckle height for unmistakable Thumbs Up / Thumbs Down detection
  const knuckleYs = [indexMcp?.y, middleMcp?.y, ringMcp?.y, pinkyMcp?.y].filter(
    (v): v is number => v !== undefined,
  );
  const avgKnuckleY =
    knuckleYs.length > 0 ? knuckleYs.reduce((a, b) => a + b, 0) / knuckleYs.length : wrist.y;
  const thumbAboveKnuckles = (thumbTip.y - avgKnuckleY) / palmScale;

  // 1. THUMBS UP / THUMBS DOWN: check BEFORE pinch when fingers are curled so thumb-over-index
  //    never gets misclassified as a pinch, and verify thumb clears knuckles vertically so a
  //    closed fist with tucked thumb never misfires as Thumbs Up!
  const thumbClearOfPalm =
    indexMcp ? dist(thumbTip, indexMcp) / palmScale >= 0.42 : thumbExtended;
  if (curledCount >= 3 && !indexState.extended && thumbExtended && thumbClearOfPalm) {
    if (
      (thumbDirY >= 0.34 && thumbAboveKnuckles >= -0.05) ||
      (thumbAboveKnuckles >= 0.38 && thumbDirY >= 0.18)
    ) {
      return {
        gesture: 'thumbs-up',
        confidence: Math.min(1, 0.6 + Math.max(thumbDirY, 0.3) * 0.4),
        pinchRatio,
        extendedCount,
        spreadRatio,
        spreadExpansion,
        thumbDirY,
      };
    }
    if (
      (thumbDirY <= -0.34 && thumbAboveKnuckles <= 0.05) ||
      (thumbAboveKnuckles <= -0.38 && thumbDirY <= -0.18)
    ) {
      return {
        gesture: 'thumbs-down',
        confidence: Math.min(1, 0.6 + Math.max(Math.abs(thumbDirY), 0.3) * 0.4),
        pinchRatio,
        extendedCount,
        spreadRatio,
        spreadExpansion,
        thumbDirY,
      };
    }
  }

  // 2. PINCH: thumb tip and index tip touching / very close (< ~3cm on average hand)
  const pinchThreshold = Math.max(0.028, palmScale * 0.32);
  const isTightFist = curledCount >= 4 && !indexState.extended && dist(indexTip, wrist) < palmScale * 1.24;
  if (pinchDist <= pinchThreshold && !isTightFist) {
    const conf = Math.max(0.55, Math.min(1, 1 - pinchDist / (pinchThreshold * 1.35)));
    return {
      gesture: 'pinch',
      confidence: conf,
      pinchRatio,
      extendedCount,
      spreadRatio,
      spreadExpansion,
      thumbDirY,
    };
  }

  // 3. POINT: index extended, middle curled, and at least ring or pinky curled
  //    (tolerates naturally relaxed pinky/ring and works regardless of thumb angle)
  if (
    indexState.extended &&
    middleState.curled &&
    (ringState.curled || pinkyState.curled) &&
    extendedCount <= 2
  ) {
    return {
      gesture: 'point',
      confidence: Math.min(1, 0.65 + indexState.score * 0.32),
      pinchRatio,
      extendedCount,
      spreadRatio,
      spreadExpansion,
      thumbDirY,
    };
  }

  // 4. SPREAD vs FLAT PALM: at least 3 of 4 main fingers extended (index + middle extended)
  if (extendedCount >= 3 && indexState.extended && middleState.extended) {
    // Wide fanned fingers => SPREAD (Ignis Fire)
    // Fingers together/parallel => FLAT PALM (Rune Glaze)
    if (spreadExpansion >= 1.48 || spreadRatio >= 0.33) {
      return {
        gesture: 'spread',
        confidence: Math.min(1, 0.6 + Math.max(spreadExpansion - 1.35, spreadRatio - 0.28)),
        pinchRatio,
        extendedCount,
        spreadRatio,
        spreadExpansion,
        thumbDirY,
      };
    }
    return {
      gesture: 'open-palm',
      confidence: Math.min(1, 0.72 + Math.max(0, 1.48 - spreadExpansion) * 0.4),
      pinchRatio,
      extendedCount,
      spreadRatio,
      spreadExpansion,
      thumbDirY,
    };
  }

  // 5. FIST: all 4 main fingers curled and thumb is tucked (already failed Thumbs Up / Down above)
  if (
    curledCount >= 4 &&
    (Math.abs(thumbDirY) < 0.48 || !thumbClearOfPalm || Math.abs(thumbAboveKnuckles) < 0.18)
  ) {
    return {
      gesture: 'fist',
      confidence: 0.82,
      pinchRatio,
      extendedCount,
      spreadRatio,
      spreadExpansion,
      thumbDirY,
    };
  }

  return {
    gesture: null,
    confidence: 0,
    pinchRatio,
    extendedCount,
    spreadRatio,
    spreadExpansion,
    thumbDirY,
  };
}

/**
 * Jitter-tolerant per-hand gesture hold stabilizer.
 * - Survives brief 1–5 frame optical tracking dropouts (90ms grace window) without resetting hold time!
 * - Fires snappily on intentional hold (35ms pinch, 100ms spell/action gestures).
 * - Supports clean re-triggering for repeatable spells if intentionally held or re-shown.
 */
export class GestureHoldStabilizer {
  private candidate: VRGestureId | null = null;
  private holdMs = 0;
  private missMs = 0;
  private activeTriggered: VRGestureId | null = null;
  private cooldownMs = 0;
  private sustainedSinceTriggerMs = 0;

  reset(): void {
    this.candidate = null;
    this.holdMs = 0;
    this.missMs = 0;
    this.activeTriggered = null;
    this.cooldownMs = 0;
    this.sustainedSinceTriggerMs = 0;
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
      // Grace window for brief optical tracking jitter (<= 90ms)
      if (this.missMs < 90 && this.candidate !== null) {
        return { triggered: null, active: this.candidate };
      }
      this.candidate = null;
      this.holdMs = 0;
      this.missMs = 0;
      this.activeTriggered = null;
      this.sustainedSinceTriggerMs = 0;
      return { triggered: null, active: null };
    }

    this.missMs = 0;

    if (detected !== this.candidate) {
      this.candidate = detected;
      this.holdMs = dt;
      this.sustainedSinceTriggerMs = 0;
      if (this.activeTriggered !== detected) {
        this.activeTriggered = null;
      }
      return { triggered: null, active: detected };
    }

    this.holdMs += dt;
    const requiredHoldMs = detected === 'pinch' ? 35 : 100;

    if (this.activeTriggered !== detected) {
      if (this.holdMs >= requiredHoldMs && this.cooldownMs <= 0) {
        this.activeTriggered = detected;
        this.sustainedSinceTriggerMs = 0;
        this.cooldownMs = detected === 'pinch' ? 300 : 850;
        return { triggered: detected, active: detected };
      }
      return { triggered: null, active: detected };
    }

    // Allow intentional sustained holding of repeatable cooking spells to cast again every 1.4s
    const isRepeatableSpell =
      detected === 'spread' || detected === 'point' || detected === 'open-palm';
    if (isRepeatableSpell) {
      this.sustainedSinceTriggerMs += dt;
      if (this.sustainedSinceTriggerMs >= 1400 && this.cooldownMs <= 0) {
        this.sustainedSinceTriggerMs = 0;
        this.cooldownMs = 850;
        return { triggered: detected, active: detected };
      }
    }

    return { triggered: null, active: detected };
  }
}
