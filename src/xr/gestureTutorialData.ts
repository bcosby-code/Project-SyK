import type { VRGestureId } from '../game/cookingEngine';
import type { HandJointMap } from './handGestureClassifier';

export type TutorialStepId =
  | 'pinch-pose'
  | 'pinch-ingredients'
  | 'pinch-spells'
  | 'pinch-cauldron'
  | 'hands-bell';

export interface GestureTutorialStep {
  id: TutorialStepId;
  title: string;
  action: string;
  accentHex: string;
  accentColorInt: number;
  shortCue: string;
  setupRules: readonly [string, string, string];
  avoidTip: string;
  referencePose: HandJointMap;
}

/**
 * Generates an anatomically accurate 25-joint WebXR right-hand PINCH pose
 * centered around wrist (0, 0, 0) in meters for the 3D ghost reference hand
 * and unit-test verification against `classifyHandPose`.
 */
export function buildPinchReferencePose(): HandJointMap {
  const wrist = { x: 0, y: 0, z: 0 };
  const joints: HandJointMap = { wrist };

  const fingerDefs: Array<{
    key: 'index' | 'middle' | 'ring' | 'pinky';
    prefix: string;
    metaX: number;
    mcpX: number;
    mcpY: number;
    lengthScale: number;
    extended: boolean;
  }> = [
    { key: 'index', prefix: 'index-finger', metaX: -0.016, mcpX: -0.028, mcpY: 0.088, lengthScale: 1.0, extended: true },
    { key: 'middle', prefix: 'middle-finger', metaX: -0.004, mcpX: -0.008, mcpY: 0.094, lengthScale: 1.08, extended: true },
    { key: 'ring', prefix: 'ring-finger', metaX: 0.009, mcpX: 0.013, mcpY: 0.089, lengthScale: 1.0, extended: true },
    { key: 'pinky', prefix: 'pinky-finger', metaX: 0.021, mcpX: 0.033, mcpY: 0.08, lengthScale: 0.82, extended: false },
  ];

  for (const f of fingerDefs) {
    const meta = { x: f.metaX, y: 0.036, z: 0.003 };
    const mcp = { x: f.mcpX, y: f.mcpY, z: 0 };
    joints[`${f.prefix}-metacarpal`] = meta;
    joints[`${f.prefix}-phalanx-proximal`] = mcp;

    const L = f.lengthScale;
    if (f.extended) {
      joints[`${f.prefix}-phalanx-intermediate`] = { x: mcp.x, y: mcp.y + 0.038 * L, z: -0.003 };
      joints[`${f.prefix}-phalanx-distal`] = { x: mcp.x, y: mcp.y + 0.064 * L, z: -0.006 };
      joints[`${f.prefix}-tip`] = { x: mcp.x, y: mcp.y + 0.084 * L, z: -0.008 };
    } else {
      joints[`${f.prefix}-phalanx-intermediate`] = { x: mcp.x, y: mcp.y + 0.02 * L, z: 0.026 };
      joints[`${f.prefix}-phalanx-distal`] = { x: mcp.x, y: mcp.y - 0.004 * L, z: 0.032 };
      joints[`${f.prefix}-tip`] = { x: mcp.x, y: mcp.y - 0.02 * L, z: 0.022 };
    }
  }

  // Arch index and thumb tips neatly together for a crystal-clear Pinch silhouette
  const thumbMeta = { x: -0.028, y: 0.026, z: 0.012 };
  const thumbProx = { x: -0.046, y: 0.052, z: 0.018 };
  joints['thumb-metacarpal'] = thumbMeta;
  joints['thumb-phalanx-proximal'] = thumbProx;

  joints['index-finger-phalanx-intermediate'] = { x: -0.028, y: 0.118, z: 0.022 };
  joints['index-finger-phalanx-distal'] = { x: -0.032, y: 0.126, z: 0.042 };
  joints['index-finger-tip'] = { x: -0.036, y: 0.118, z: 0.056 };
  const pinchedTip = joints['index-finger-tip']!;

  joints['thumb-phalanx-distal'] = {
    x: (thumbProx.x + pinchedTip.x) * 0.52,
    y: (thumbProx.y + pinchedTip.y) * 0.56,
    z: (thumbProx.z + pinchedTip.z) * 0.62,
  };
  joints['thumb-tip'] = {
    x: pinchedTip.x - 0.004,
    y: pinchedTip.y - 0.006,
    z: pinchedTip.z - 0.002,
  };

  return joints;
}

const PINCH_POSE = buildPinchReferencePose();

/**
 * Pinch-Only Pre-Game Tutorial Steps:
 * Every cooking action works via reliable Pinch (on glowing cooktop items/runes/cauldron/bell)
 * or saying "Hands" aloud — zero fragile static hand shapes required!
 */
export const GESTURE_TUTORIAL_STEPS: readonly GestureTutorialStep[] = [
  {
    id: 'pinch-pose',
    title: 'PINCH GESTURE',
    action: 'One Gesture Controls the Whole Kitchen',
    accentHex: '#ffe066',
    accentColorInt: 0xffe066,
    shortCue: '1 Pinch at a time · Open = Rest',
    setupRules: [
      'Firmly touch THUMB + INDEX tips together for a brief moment to Pinch',
      'Only ONE hand & ONE action fires at a time — open fingers between pinches',
      'NEUTRAL REST: Keep fingers relaxed apart or lower hands below the cooktop to pause tracking',
    ],
    avoidTip: 'Need a break? Rest your hands open or down at your sides — Neutral hands glow calm silver and never trigger controls.',
    referencePose: PINCH_POSE,
  },
  {
    id: 'pinch-ingredients',
    title: 'PINCH INGREDIENTS',
    action: 'Add or Remove Magical Ingredients (2–3 per Dish)',
    accentHex: '#38bdf8',
    accentColorInt: 0x38bdf8,
    shortCue: 'Pinch items along front cooktop',
    setupRules: [
      'Aim at any of the 5 glowing ingredients on the stone cooktop and PINCH',
      'Pinch a selected ingredient again to remove it from the cauldron',
      'Check the left Order Directions card for which ingredients to add',
    ],
    avoidTip: 'Unlock 2 rare ingredients on the back shelf by brewing and serving dishes.',
    referencePose: PINCH_POSE,
  },
  {
    id: 'pinch-spells',
    title: 'PINCH SPELL RUNES',
    action: 'Cast Ignis Fire, Arcane Swirl & Rune Glaze',
    accentHex: '#ff6b2b',
    accentColorInt: 0xff6b2b,
    shortCue: 'Pinch the 3 glowing rune stones',
    setupRules: [
      'IGNIS (Orange Rune, left of pot): Pinch to stoke Simmer & Dragonfire',
      'SWIRL (Blue Rune, behind pot): Pinch to spin the arcane ladle (up to 3x)',
      'GLAZE (Gold Rune, right of pot): Pinch to seal golden Rune Glaze (+30%)',
    ],
    avoidTip: 'You can also pinch Ignis, Swirl, or Glaze buttons on the right Kitchen panel.',
    referencePose: PINCH_POSE,
  },
  {
    id: 'pinch-cauldron',
    title: 'PINCH CAULDRON & CLEAR',
    action: 'Brew Your Dish or Reset the Pot',
    accentHex: '#34d399',
    accentColorInt: 0x34d399,
    shortCue: 'Pinch glowing pot to Brew',
    setupRules: [
      'Once 2–3 ingredients are inside, the Cauldron rim glows emerald green',
      'PINCH the Cauldron directly to brew & plate your dish on the pass',
      'Need to restart? PINCH the red CLEAR Rune on the back-left cooktop',
    ],
    avoidTip: 'Brewing with an order’s preferred Spell Rune awards a +25 Gold Crown bonus!',
    referencePose: PINCH_POSE,
  },
  {
    id: 'hands-bell',
    title: 'SAY "HANDS" OR PINCH BELL',
    action: 'Summon Sir Barnaby to Serve Your Dish',
    accentHex: '#c084fc',
    accentColorInt: 0xc084fc,
    shortCue: 'Say "Hands" or pinch Brass Bell',
    setupRules: [
      'When your dish is plated on the right pass, say "Hands" aloud clearly',
      'Or simply PINCH the glowing Brass Service Bell right beside the platter',
      'Sir Barnaby marches out, serves the patron, and awards your Gold Crowns',
    ],
    avoidTip: 'Tap the Mic button on the right panel anytime if your browser asks for mic permission.',
    referencePose: PINCH_POSE,
  },
];

export type TutorialViewMode = 'step' | 'all';

export interface TutorialSnapshot {
  stepIndex: number;
  totalSteps: number;
  currentStep: GestureTutorialStep;
  viewMode: TutorialViewMode;
  pinchVerified: boolean;
  livePinching: boolean;
  liveDetectedPose: VRGestureId | null;
}

/**
 * Pure state tracker for the pre-game Pinch & Cooktop Station Schematic Tutorial.
 */
export class TutorialProgressTracker {
  private stepIndex = 0;
  private viewMode: TutorialViewMode = 'step';
  private pinchVerified = false;
  private liveDetectedPose: VRGestureId | null = null;

  getSnapshot(): TutorialSnapshot {
    const currentStep = GESTURE_TUTORIAL_STEPS[this.stepIndex];
    return {
      stepIndex: this.stepIndex,
      totalSteps: GESTURE_TUTORIAL_STEPS.length,
      currentStep,
      viewMode: this.viewMode,
      pinchVerified: this.pinchVerified,
      livePinching: this.liveDetectedPose === 'pinch',
      liveDetectedPose: this.liveDetectedPose,
    };
  }

  next(): TutorialSnapshot {
    this.viewMode = 'step';
    this.stepIndex = (this.stepIndex + 1) % GESTURE_TUTORIAL_STEPS.length;
    return this.getSnapshot();
  }

  prev(): TutorialSnapshot {
    this.viewMode = 'step';
    this.stepIndex =
      (this.stepIndex - 1 + GESTURE_TUTORIAL_STEPS.length) % GESTURE_TUTORIAL_STEPS.length;
    return this.getSnapshot();
  }

  goTo(index: number): TutorialSnapshot {
    this.viewMode = 'step';
    this.stepIndex = Math.max(0, Math.min(GESTURE_TUTORIAL_STEPS.length - 1, index));
    return this.getSnapshot();
  }

  toggleViewMode(): TutorialSnapshot {
    this.viewMode = this.viewMode === 'step' ? 'all' : 'step';
    return this.getSnapshot();
  }

  /**
   * Feeds a live detected pose from the player's real VR hands.
   * Confirms Pinch on the first detected bare-hand pinch so the scene can play a chime.
   */
  recordLivePose(pose: VRGestureId | null): { newlyVerified: boolean; changed: boolean } {
    const prevPose = this.liveDetectedPose;
    this.liveDetectedPose = pose;
    let newlyVerified = false;
    if (pose === 'pinch' && !this.pinchVerified) {
      this.pinchVerified = true;
      newlyVerified = true;
    }
    return { newlyVerified, changed: prevPose !== pose || newlyVerified };
  }
}
