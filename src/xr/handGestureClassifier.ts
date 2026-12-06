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

/**
 * World-space height (meters) below which a VR hand is considered lowered into
 * the safe Neutral / Rest Zone (hands resting at your sides or lap below the
 * 0.92 m stone cooktop). Local origin poses (|wrist.y| < 0.05) used by the
 * tutorial 3D reference hand bypass the world-height rest check.
 */
export const NEUTRAL_REST_MAX_WRIST_Y = 0.84;

export interface HandPoseClassification {
  gesture: VRGestureId | null;
  confidence: number;
  pinchRatio: number;
  /** True whenever the hand is in a safe Neutral / Resting position (open fingers or lowered below cooktop). */
  isNeutralRest: boolean;
  /** Reason the hand is safely ignored by gesture tracking. */
  restReason: 'lowered' | 'open-neutral' | 'curled-neutral' | 'incomplete' | null;
}

function dist(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * Returns true if the hand is lowered into the safe Neutral Rest Zone
 * (e.g., resting comfortably at your sides or lap below the 0.92 m cooktop).
 */
export function isHandLoweredToRest(joints: HandJointMap): boolean {
  const wrist = joints['wrist'];
  if (!wrist) return false;
  // Ignore local-origin synthetic poses (wrist at ~0,0,0) used for reference models
  const isWorldSpacePose = Math.abs(wrist.y) > 0.05 || Math.abs(wrist.z) > 0.05;
  return isWorldSpacePose && wrist.y < NEUTRAL_REST_MAX_WRIST_Y;
}

/**
 * Calibrated, hysteresis-stabilized Pinch + Neutral Rest classifier for 25-joint WebXR hands.
 *
 * - **Neutral / Rest Hand (Ignored by Tracking)**:
 *   1. Hands lowered below the stone cooktop (`wrist.y < 0.84 m`, e.g. resting in lap or at sides), OR
 *   2. Relaxed open hand with thumb & index comfortably apart (`pinchDist >= ~3.6 cm`), OR
 *   3. Curled fist where index tip is tucked into palm.
 * - **Deliberate Pinch**:
 *   Enters only when thumb & index tips genuinely meet (`<= 2.2 cm` / `0.25 * palmScale`) while
 *   the hand is raised in the active kitchen zone. Uses a hysteresis band (`<= 3.4 cm` to hold)
 *   so minor 1–2 mm optical tracking jitter never causes rapid re-triggering.
 */
export function classifyHandPose(
  joints: HandJointMap,
  wasPinching = false,
): HandPoseClassification {
  const wrist = joints['wrist'];
  const thumbTip = joints['thumb-tip'];
  const indexTip = joints['index-finger-tip'];
  const middleMcp = joints['middle-finger-phalanx-proximal'] ?? joints['middle-finger-metacarpal'];

  if (!wrist || !thumbTip || !indexTip || !middleMcp) {
    return {
      gesture: null,
      confidence: 0,
      pinchRatio: 1,
      isNeutralRest: true,
      restReason: 'incomplete',
    };
  }

  // Palm reference length (wrist -> middle knuckle, typically ~0.085m - 0.105m)
  const palmScale = Math.max(0.055, dist(wrist, middleMcp));
  const pinchDist = dist(thumbTip, indexTip);
  const pinchRatio = pinchDist / palmScale;

  // 1. Safe Rest Zone: lowered hand at sides / lap is NEVER tracked for gestures
  if (isHandLoweredToRest(joints)) {
    return {
      gesture: null,
      confidence: 0,
      pinchRatio,
      isNeutralRest: true,
      restReason: 'lowered',
    };
  }

  // 2. Guard against closed fists where a tightly curled index tip sits near the thumb
  const indexExtension = dist(wrist, indexTip) / palmScale;
  if (indexExtension < 1.15) {
    return {
      gesture: null,
      confidence: 0,
      pinchRatio,
      isNeutralRest: true,
      restReason: 'curled-neutral',
    };
  }

  // 3. Deliberate Pinch threshold with hysteresis band:
  //    - Tighter enter threshold (~2.2 cm) prevents loose resting fingers from misfiring
  //    - Wider exit threshold (~3.4 cm) prevents jitter-flicker while holding a pinch
  const enterThreshold = Math.max(0.022, palmScale * 0.25);
  const exitThreshold = Math.max(0.034, palmScale * 0.38);
  const activeThreshold = wasPinching ? exitThreshold : enterThreshold;

  if (pinchDist <= activeThreshold) {
    const confidence = Math.max(0.65, Math.min(1, 1 - pinchDist / (activeThreshold * 1.35)));
    return {
      gesture: 'pinch',
      confidence,
      pinchRatio,
      isNeutralRest: false,
      restReason: null,
    };
  }

  // 4. Open / Relaxed Neutral Hand — safely ignored so the player can rest anytime
  return {
    gesture: null,
    confidence: 0,
    pinchRatio,
    isNeutralRest: true,
    restReason: 'open-neutral',
  };
}

/**
 * Per-hand deliberate Pinch hold stabilizer with mandatory Neutral release.
 * - Requires a steady intentional pinch (`110 ms`) before firing (eliminates twitchy accidental triggers).
 * - Survives brief 1–3 frame optical tracking dropouts (`70 ms` grace window).
 * - Requires the hand to return cleanly to Neutral for `160 ms` before a new pinch can fire.
 */
export class GestureHoldStabilizer {
  private candidate: VRGestureId | null = null;
  private holdMs = 0;
  private missMs = 0;
  private neutralRestMs = 200;
  private activeTriggered: VRGestureId | null = null;
  private cooldownMs = 0;

  static readonly HOLD_MS = 110;
  static readonly DROPOUT_GRACE_MS = 70;
  static readonly NEUTRAL_RELEASE_MS = 160;
  static readonly COOLDOWN_MS = 550;

  reset(): void {
    this.candidate = null;
    this.holdMs = 0;
    this.missMs = 0;
    this.neutralRestMs = GestureHoldStabilizer.NEUTRAL_RELEASE_MS;
    this.activeTriggered = null;
    this.cooldownMs = 0;
  }

  getActivePose(): VRGestureId | null {
    return this.activeTriggered ?? this.candidate;
  }

  isReleasedToNeutral(): boolean {
    return this.candidate === null && this.activeTriggered === null && this.neutralRestMs >= GestureHoldStabilizer.NEUTRAL_RELEASE_MS;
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
      if (this.missMs < GestureHoldStabilizer.DROPOUT_GRACE_MS && this.candidate !== null) {
        return { triggered: null, active: this.candidate };
      }
      this.candidate = null;
      this.holdMs = 0;
      this.activeTriggered = null;
      this.neutralRestMs = Math.min(500, this.neutralRestMs + dt);
      return { triggered: null, active: null };
    }

    this.missMs = 0;

    // Must have spent enough time in Neutral since the last completed pinch before starting a new one
    if (this.candidate === null && this.neutralRestMs < GestureHoldStabilizer.NEUTRAL_RELEASE_MS) {
      return { triggered: null, active: null };
    }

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
      if (this.holdMs >= GestureHoldStabilizer.HOLD_MS && this.cooldownMs <= 0) {
        this.activeTriggered = detected;
        this.cooldownMs = GestureHoldStabilizer.COOLDOWN_MS;
        this.neutralRestMs = 0;
        return { triggered: detected, active: detected };
      }
      return { triggered: null, active: detected };
    }

    return { triggered: null, active: detected };
  }
}

export interface CoordinatedHandFrame {
  leftActive: VRGestureId | null;
  rightActive: VRGestureId | null;
  triggeredHand: HandSide | null;
  triggeredGesture: VRGestureId | null;
  lockedHand: HandSide | null;
  inGlobalCooldown: boolean;
}

/**
 * Global One-Gesture-At-A-Time Coordinator across BOTH hands and native WebXR select events.
 *
 * Guarantees:
 * 1. Only ONE hand can perform a gesture at a time (if the right hand is pinching, the left
 *    hand is completely locked out until the right hand releases back to Neutral).
 * 2. A shared 650 ms global refractory lock prevents ANY two cooktop buttons, ingredients,
 *    or overlapping select/pinch pipelines from firing back-to-back or simultaneously.
 */
export class SingleGestureCoordinator {
  static readonly GLOBAL_ACTION_LOCK_MS = 650;

  private readonly stabilizers: Record<HandSide, GestureHoldStabilizer> = {
    left: new GestureHoldStabilizer(),
    right: new GestureHoldStabilizer(),
  };
  private lockedHand: HandSide | null = null;
  private globalCooldownMs = 0;
  private lastActionEpochMs = -10_000;

  reset(): void {
    this.stabilizers.left.reset();
    this.stabilizers.right.reset();
    this.lockedHand = null;
    this.globalCooldownMs = 0;
  }

  getLockedHand(): HandSide | null {
    return this.lockedHand;
  }

  isInCooldown(): boolean {
    return this.globalCooldownMs > 0;
  }

  /**
   * Unified single-action gate shared by native WebXR `selectstart`, bare-hand Pinch,
   * and cooktop stations. Ensures only ONE cooking action can fire every 650 ms —
   * eliminating duplicate WebXR-select + hand-tracker double fires and accidental overlap.
   */
  tryAcquireExternalAction(nowMs: number): boolean {
    if (this.globalCooldownMs > 0) return false;
    if (nowMs - this.lastActionEpochMs < SingleGestureCoordinator.GLOBAL_ACTION_LOCK_MS) {
      return false;
    }
    this.lastActionEpochMs = nowMs;
    this.globalCooldownMs = SingleGestureCoordinator.GLOBAL_ACTION_LOCK_MS;
    return true;
  }

  updateHands(
    leftDetected: VRGestureId | null,
    rightDetected: VRGestureId | null,
    dtMs: number,
    nowMs: number,
  ): CoordinatedHandFrame {
    const dt = Math.max(0, Math.min(dtMs, 250));
    if (this.globalCooldownMs > 0) {
      this.globalCooldownMs = Math.max(0, this.globalCooldownMs - dt);
    }

    // Release active-hand lock once that hand has returned cleanly to Neutral
    if (this.lockedHand === 'left' && leftDetected === null && this.stabilizers.left.isReleasedToNeutral()) {
      this.lockedHand = null;
    } else if (
      this.lockedHand === 'right' &&
      rightDetected === null &&
      this.stabilizers.right.isReleasedToNeutral()
    ) {
      this.lockedHand = null;
    }

    // Suppress the opposite hand while one hand owns the gesture lock
    const effLeft = this.lockedHand === 'right' ? null : leftDetected;
    const effRight = this.lockedHand === 'left' ? null : rightDetected;

    const leftRes = this.stabilizers.left.update(effLeft, dt);
    const rightRes = this.stabilizers.right.update(effRight, dt);

    // If neither hand was locked yet, lock onto whichever hand started pinching first (right priority on exact tie)
    if (!this.lockedHand) {
      if (rightRes.active) {
        this.lockedHand = 'right';
      } else if (leftRes.active) {
        this.lockedHand = 'left';
      }
    }

    let triggeredHand: HandSide | null = null;
    let triggeredGesture: VRGestureId | null = null;

    const candidateHand: HandSide | null = rightRes.triggered
      ? 'right'
      : leftRes.triggered
        ? 'left'
        : null;
    const candidateGesture =
      candidateHand === 'right'
        ? rightRes.triggered
        : candidateHand === 'left'
          ? leftRes.triggered
          : null;

    if (candidateHand && candidateGesture) {
      if (this.tryAcquireExternalAction(nowMs)) {
        triggeredHand = candidateHand;
        triggeredGesture = candidateGesture;
        this.lockedHand = candidateHand;
      }
    }

    return {
      leftActive: this.lockedHand === 'right' ? null : leftRes.active,
      rightActive: this.lockedHand === 'left' ? null : rightRes.active,
      triggeredHand,
      triggeredGesture,
      lockedHand: this.lockedHand,
      inGlobalCooldown: this.globalCooldownMs > 0,
    };
  }
}
