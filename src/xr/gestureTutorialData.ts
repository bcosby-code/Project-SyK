import type { VRGestureId } from '../game/cookingEngine';
import type { HandJointMap } from './handGestureClassifier';

export interface GestureTutorialStep {
  id: VRGestureId;
  title: string;
  action: string;
  accentHex: string;
  accentColorInt: number;
  shortCue: string;
  setupRules: readonly [string, string, string];
  avoidTip: string;
  referencePose: HandJointMap;
}

interface PoseBuilderOpts {
  extended: { index: boolean; middle: boolean; ring: boolean; pinky: boolean };
  spread?: number;
  thumbMode: 'pinch' | 'up' | 'down' | 'tucked' | 'relaxed-out';
}

/**
 * Generates an anatomically accurate 25-joint WebXR right-hand reference pose
 * centered around wrist (0, 0, 0) in meters for both the 3D ghost reference hand
 * and unit-test verification against `classifyHandPose`.
 */
export function buildReferenceHandPose(opts: PoseBuilderOpts): HandJointMap {
  const spread = opts.spread ?? 0.002;
  const wrist = { x: 0, y: 0, z: 0 };
  const joints: HandJointMap = { wrist };

  const fingerDefs: Array<{
    key: 'index' | 'middle' | 'ring' | 'pinky';
    prefix: string;
    metaX: number;
    mcpX: number;
    mcpY: number;
    lengthScale: number;
    spreadMult: number;
  }> = [
    { key: 'index', prefix: 'index-finger', metaX: -0.016, mcpX: -0.028, mcpY: 0.088, lengthScale: 1.0, spreadMult: -1.6 },
    { key: 'middle', prefix: 'middle-finger', metaX: -0.004, mcpX: -0.008, mcpY: 0.094, lengthScale: 1.08, spreadMult: -0.45 },
    { key: 'ring', prefix: 'ring-finger', metaX: 0.009, mcpX: 0.013, mcpY: 0.089, lengthScale: 1.0, spreadMult: 0.65 },
    { key: 'pinky', prefix: 'pinky-finger', metaX: 0.021, mcpX: 0.033, mcpY: 0.08, lengthScale: 0.82, spreadMult: 1.85 },
  ];

  for (const f of fingerDefs) {
    const meta = { x: f.metaX, y: 0.036, z: 0.003 };
    const mcp = { x: f.mcpX, y: f.mcpY, z: 0 };
    joints[`${f.prefix}-metacarpal`] = meta;
    joints[`${f.prefix}-phalanx-proximal`] = mcp;

    const L = f.lengthScale;
    if (opts.extended[f.key]) {
      const pip = {
        x: mcp.x + f.spreadMult * spread * 0.42,
        y: mcp.y + 0.038 * L,
        z: -0.003,
      };
      const dip = {
        x: mcp.x + f.spreadMult * spread * 0.74,
        y: mcp.y + 0.064 * L,
        z: -0.006,
      };
      const tip = {
        x: mcp.x + f.spreadMult * spread,
        y: mcp.y + 0.084 * L,
        z: -0.008,
      };
      joints[`${f.prefix}-phalanx-intermediate`] = pip;
      joints[`${f.prefix}-phalanx-distal`] = dip;
      joints[`${f.prefix}-tip`] = tip;
    } else {
      // Comfortably curled finger folded toward upper palm
      const pip = {
        x: mcp.x,
        y: mcp.y + 0.02 * L,
        z: 0.026,
      };
      const dip = {
        x: mcp.x,
        y: mcp.y - 0.004 * L,
        z: 0.032,
      };
      const tip = {
        x: mcp.x,
        y: mcp.y - 0.02 * L,
        z: 0.022,
      };
      joints[`${f.prefix}-phalanx-intermediate`] = pip;
      joints[`${f.prefix}-phalanx-distal`] = dip;
      joints[`${f.prefix}-tip`] = tip;
    }
  }

  // Thumb chain (right hand: thumb on -X side)
  const thumbMeta = { x: -0.028, y: 0.026, z: 0.012 };
  const thumbProx = { x: -0.046, y: 0.052, z: 0.018 };
  joints['thumb-metacarpal'] = thumbMeta;
  joints['thumb-phalanx-proximal'] = thumbProx;

  if (opts.thumbMode === 'pinch') {
    const idxTip = joints['index-finger-tip']!;
    // Arch index slightly forward toward thumb tip for natural pinch silhouette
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
    void idxTip;
  } else if (opts.thumbMode === 'up') {
    joints['thumb-phalanx-distal'] = { x: -0.052, y: 0.095, z: 0.016 };
    joints['thumb-tip'] = { x: -0.054, y: 0.132, z: 0.014 };
  } else if (opts.thumbMode === 'down') {
    // Rotate whole fist downward-facing thumb orientation for unmistakable Thumbs Down
    joints['thumb-metacarpal'] = { x: -0.028, y: 0.018, z: 0.014 };
    joints['thumb-phalanx-proximal'] = { x: -0.046, y: -0.006, z: 0.018 };
    joints['thumb-phalanx-distal'] = { x: -0.052, y: -0.048, z: 0.016 };
    joints['thumb-tip'] = { x: -0.054, y: -0.088, z: 0.014 };
  } else if (opts.thumbMode === 'tucked') {
    // Thumb wrapped neatly horizontally across front of curled fingers (Fist)
    joints['thumb-phalanx-distal'] = { x: -0.022, y: 0.048, z: 0.044 };
    joints['thumb-tip'] = { x: 0.004, y: 0.044, z: 0.046 };
  } else {
    // Relaxed side thumb for Flat Palm / Spread / Point
    joints['thumb-phalanx-distal'] = { x: -0.062, y: 0.076, z: 0.014 };
    joints['thumb-tip'] = { x: -0.074, y: 0.098, z: 0.012 };
  }

  return joints;
}

export const GESTURE_TUTORIAL_STEPS: readonly GestureTutorialStep[] = [
  {
    id: 'pinch',
    title: 'PINCH',
    action: 'Pick Ingredients & Tap VR Buttons',
    accentHex: '#ffe066',
    accentColorInt: 0xffe066,
    shortCue: 'Touch thumb + index tips',
    setupRules: [
      'Bring your THUMB tip and INDEX tip together (< 3 cm)',
      'Keep your other 3 fingers relaxed or gently open',
      'Pinch near an ingredient or aim at it from seated distance',
    ],
    avoidTip: 'Do not curl all 4 fingers into a tight fist while pinching.',
    referencePose: buildReferenceHandPose({
      extended: { index: true, middle: true, ring: true, pinky: false },
      spread: 0.004,
      thumbMode: 'pinch',
    }),
  },
  {
    id: 'point',
    title: 'POINT',
    action: 'Cast Arcane Swirl Spell (3x Stack)',
    accentHex: '#38bdf8',
    accentColorInt: 0x38bdf8,
    shortCue: 'Index straight, 3 fingers curled',
    setupRules: [
      'Extend ONLY your INDEX finger straight out',
      'Curl your MIDDLE, RING, and PINKY fingers into your palm',
      'Hold steady for ~0.1s to swirl the cauldron (+18% each)',
    ],
    avoidTip: 'Keep your middle finger curled down so it stays distinct from Flat Palm.',
    referencePose: buildReferenceHandPose({
      extended: { index: true, middle: false, ring: false, pinky: false },
      thumbMode: 'tucked',
    }),
  },
  {
    id: 'open-palm',
    title: 'FLAT PALM',
    action: 'Cast Rune Glaze Spell (+30% Value)',
    accentHex: '#facc15',
    accentColorInt: 0xfacc15,
    shortCue: '4 fingers straight & TOGETHER',
    setupRules: [
      'Extend all 4 main fingers straight upright',
      'Press your fingers TOGETHER side-by-side (NO gaps)',
      'Hold flat and steady for ~0.1s to enchant with Rune Glaze',
    ],
    avoidTip: 'Keep fingertips touching — fanning them apart triggers SPREAD instead.',
    referencePose: buildReferenceHandPose({
      extended: { index: true, middle: true, ring: true, pinky: true },
      spread: 0.001,
      thumbMode: 'relaxed-out',
    }),
  },
  {
    id: 'spread',
    title: 'SPREAD',
    action: 'Cast Ignis Fire Spell (+15% / +35%)',
    accentHex: '#ff6b2b',
    accentColorInt: 0xff6b2b,
    shortCue: '4 fingers fanned WIDE apart',
    setupRules: [
      'Extend all 4 main fingers straight out',
      'Fan your fingertips WIDE apart (wider than your knuckles)',
      'Hold steady for ~0.1s to blaze the hearth to Dragonfire',
    ],
    avoidTip: 'Spread clearly wide so your fingertips separate well past knuckle width.',
    referencePose: buildReferenceHandPose({
      extended: { index: true, middle: true, ring: true, pinky: true },
      spread: 0.022,
      thumbMode: 'relaxed-out',
    }),
  },
  {
    id: 'thumbs-up',
    title: 'THUMBS UP',
    action: 'Brew Selected Ingredients',
    accentHex: '#34d399',
    accentColorInt: 0x34d399,
    shortCue: '4 fingers curled, thumb UP',
    setupRules: [
      'Curl all 4 fingers cleanly into a fist',
      'Extend your THUMB straight UP well above your knuckles',
      'Hold steady for ~0.1s once 2-3 ingredients are in the pot',
    ],
    avoidTip: 'Keep your index finger curled down so your thumb stays clear of the index tip.',
    referencePose: buildReferenceHandPose({
      extended: { index: false, middle: false, ring: false, pinky: false },
      thumbMode: 'up',
    }),
  },
  {
    id: 'thumbs-down',
    title: 'THUMBS DOWN',
    action: 'Clear Cauldron & Reset Pot',
    accentHex: '#f87171',
    accentColorInt: 0xf87171,
    shortCue: '4 fingers curled, thumb DOWN',
    setupRules: [
      'Curl all 4 fingers cleanly into a fist',
      'Point your THUMB straight DOWN below your knuckles',
      'Hold steady for ~0.1s to empty your cauldron',
    ],
    avoidTip: 'Angle your thumb clearly downward rather than sideways across your fingers.',
    referencePose: buildReferenceHandPose({
      extended: { index: false, middle: false, ring: false, pinky: false },
      thumbMode: 'down',
    }),
  },
  {
    id: 'fist',
    title: 'CLOSED FIST',
    action: 'Summon Sir Barnaby (Voice "Hands" Backup)',
    accentHex: '#c084fc',
    accentColorInt: 0xc084fc,
    shortCue: 'All 4 curled, thumb tucked flat',
    setupRules: [
      'Curl all 4 main fingers tightly into your palm',
      'Tuck your THUMB sideways across your curled fingers',
      'Hold steady ~0.1s — or simply say "Hands" aloud anytime!',
    ],
    avoidTip: 'Keep your thumb tucked sideways so it does not trigger Thumbs Up or Down.',
    referencePose: buildReferenceHandPose({
      extended: { index: false, middle: false, ring: false, pinky: false },
      thumbMode: 'tucked',
    }),
  },
];

export type TutorialViewMode = 'step' | 'all';

export interface TutorialSnapshot {
  stepIndex: number;
  totalSteps: number;
  currentStep: GestureTutorialStep;
  viewMode: TutorialViewMode;
  completedIds: VRGestureId[];
  liveMatched: boolean;
  liveDetectedPose: VRGestureId | null;
}

/**
 * Pure state tracker for the pre-game Hand Gesture Schematic Tutorial.
 */
export class TutorialProgressTracker {
  private stepIndex = 0;
  private viewMode: TutorialViewMode = 'step';
  private readonly completed = new Set<VRGestureId>();
  private liveDetectedPose: VRGestureId | null = null;

  getSnapshot(): TutorialSnapshot {
    const currentStep = GESTURE_TUTORIAL_STEPS[this.stepIndex];
    return {
      stepIndex: this.stepIndex,
      totalSteps: GESTURE_TUTORIAL_STEPS.length,
      currentStep,
      viewMode: this.viewMode,
      completedIds: Array.from(this.completed),
      liveMatched: this.liveDetectedPose === currentStep.id,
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
   * Returns `true` the first time the current step's gesture is matched so the scene
   * can play a confirmation chime.
   */
  recordLivePose(pose: VRGestureId | null): { newlyCompleted: boolean; changed: boolean } {
    const prevPose = this.liveDetectedPose;
    this.liveDetectedPose = pose;
    let newlyCompleted = false;
    if (pose !== null && !this.completed.has(pose)) {
      if (this.viewMode === 'all' || pose === GESTURE_TUTORIAL_STEPS[this.stepIndex].id) {
        this.completed.add(pose);
        newlyCompleted = true;
      }
    }
    return { newlyCompleted, changed: prevPose !== pose || newlyCompleted };
  }
}
