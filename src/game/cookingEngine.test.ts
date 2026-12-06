import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_INGREDIENTS,
  RARE_INGREDIENTS,
  VR_GESTURE_SCHEMATIC,
  CookingEngine,
  buildOrderDirections,
  parseVoiceCommand,
  clampPitchAngle,
  MIN_PITCH_RAD,
  MAX_PITCH_RAD,
} from './cookingEngine';
import {
  AcousticHandsDetector,
  computeVocalBandRatio,
} from '../audio/voiceHandsListener';
import {
  classifyHandPose,
  GestureHoldStabilizer,
  SingleGestureCoordinator,
  isHandLoweredToRest,
  type HandJointMap,
} from '../xr/handGestureClassifier';
import {
  GESTURE_TUTORIAL_STEPS,
  TutorialProgressTracker,
  buildPinchReferencePose,
} from '../xr/gestureTutorialData';
import {
  bindHandTrackingVRSessionManager,
  requestHandTrackingVRSession,
  type WebXRSessionManagerLike,
} from '../xr/xrHandSession';

test('defines exactly 5 base whimsical ingredients, 2 rare ingredients, and Pinch-only cooktop schematic', () => {
  assert.equal(BASE_INGREDIENTS.length, 5);
  assert.equal(RARE_INGREDIENTS.length, 2);
  assert.equal(VR_GESTURE_SCHEMATIC.length, 7);
  const schematicIds = new Set(VR_GESTURE_SCHEMATIC.map((g) => g.id));
  for (const required of [
    'pinch-ingredient',
    'ignite',
    'stir',
    'enchant',
    'brew',
    'clear',
    'call-waiter',
  ]) {
    assert.ok(schematicIds.has(required as never), `missing cooktop control ${required}`);
  }
});

test('strictly recognizes ONLY the exact word "Hands" for voice command', () => {
  assert.equal(parseVoiceCommand('Hands'), 'call_waiter');
  assert.equal(parseVoiceCommand('Hands!'), 'call_waiter');
  assert.equal(parseVoiceCommand('hands please!'), 'call_waiter');
  assert.equal(parseVoiceCommand('Chef says hands now'), 'call_waiter');

  // Must reject non-"Hands" words strictly
  assert.equal(parseVoiceCommand('hand'), null);
  assert.equal(parseVoiceCommand('Hans'), null);
  assert.equal(parseVoiceCommand('waiter'), null);
  assert.equal(parseVoiceCommand('service'), null);
  assert.equal(parseVoiceCommand('serve'), null);
  assert.equal(parseVoiceCommand('Order up'), null);
  assert.equal(parseVoiceCommand('ignite the cauldron'), null);
  assert.equal(parseVoiceCommand('stir the brew'), null);
  assert.equal(parseVoiceCommand('enchant with runes'), null);
  assert.equal(parseVoiceCommand('random chatter'), null);
});

test('clamps vertical vision pitch angles safely within bounds', () => {
  assert.equal(clampPitchAngle(0.4), 0.4);
  assert.equal(clampPitchAngle(3.0), MAX_PITCH_RAD);
  assert.equal(clampPitchAngle(-3.0), MIN_PITCH_RAD);
});

test('brewing matches recipes, applies spell multipliers, and unlocks rare ingredients', () => {
  const engine = new CookingEngine();

  // Rare ingredients start locked
  assert.equal(engine.isIngredientUnlocked('phoenix_spice'), false);
  assert.equal(engine.isIngredientUnlocked('celestial_dew'), false);
  assert.equal(engine.selectIngredient('phoenix_spice').ok, false);

  // Select 2 ingredients + cast spells
  assert.equal(engine.selectIngredient('ember_pepper').ok, true);
  assert.equal(engine.selectIngredient('dragon_truffle').ok, true);
  engine.castSpell('ignite');
  engine.castSpell('stir');

  const brewRes = engine.brew();
  assert.equal(brewRes.ok, true);
  assert.equal(brewRes.dish?.recipeId, 'dragonfire_roast');
  assert.ok((brewRes.dish?.crowns ?? 0) > 110);

  // Ignite + Ember Pepper unlocks Phoenix Feather Spice
  assert.equal(engine.isIngredientUnlocked('phoenix_spice'), true);

  // Cannot brew another dish until current dish is served
  engine.selectIngredient('mooncap');
  engine.selectIngredient('starlight_berry');
  assert.equal(engine.brew().reason, 'pass_occupied');

  // Serve dish via waiter ("Hands") -> earns crowns and unlocks Celestial Dewdrop
  const serveRes = engine.serveReadyDish();
  assert.equal(serveRes.ok, true);
  assert.ok(serveRes.earnedCrowns > 0);
  assert.equal(engine.isIngredientUnlocked('celestial_dew'), true);
  assert.equal(engine.getSnapshot().dishesServed, 1);
  assert.equal(engine.getSnapshot().readyDish, null);
});

test('toggling a selected ingredient removes it and supports up to 3 ingredients', () => {
  const engine = new CookingEngine();
  engine.selectIngredient('mooncap');
  engine.selectIngredient('whisper_herb');
  engine.selectIngredient('starlight_berry');
  assert.equal(engine.selectIngredient('dragon_truffle').ok, false);

  // Deselect mooncap
  engine.selectIngredient('mooncap');
  assert.deepEqual(engine.getSnapshot().selectedIngredients, [
    'whisper_herb',
    'starlight_berry',
  ]);
});

test('buildOrderDirections shows streamlined Pinch & cooktop rune directions only for current order', () => {
  const engine = new CookingEngine();
  const initial = buildOrderDirections(engine.getSnapshot());
  assert.equal(initial.dishName, 'Astral Mooncap Bisque');
  assert.equal(initial.stepsText.split('\n').length, 4);
  assert.ok(initial.stepsText.includes('1. PINCH:'));
  assert.ok(initial.stepsText.includes('○ Mooncap'));
  assert.ok(initial.stepsText.includes('○ Starberry'));
  assert.ok(initial.stepsText.includes('2. PINCH SWIRL RUNE:'));
  assert.ok(initial.stepsText.includes('3. PINCH CAULDRON:'));
  assert.ok(initial.stepsText.includes('4. SAY "HANDS" / BELL:'));
  assert.ok(!initial.stepsText.includes('Truffle'));

  engine.selectIngredient('mooncap');
  engine.castSpell('stir');
  const mid = buildOrderDirections(engine.getSnapshot());
  assert.ok(mid.stepsText.includes('✓ Mooncap'));
  assert.ok(mid.stepsText.includes('○ Starberry'));
  assert.ok(mid.stepsText.includes('✓ Swirl Spell'));

  engine.selectIngredient('starlight_berry');
  engine.brew();
  const brewed = buildOrderDirections(engine.getSnapshot());
  assert.ok(brewed.stepsText.includes('✓ Plated!'));

  // Serving advances to the next order (Dragonfire Truffle Roast)
  engine.serveReadyDish();
  const nextOrder = buildOrderDirections(engine.getSnapshot());
  assert.equal(nextOrder.dishName, 'Dragonfire Truffle Roast');
  assert.ok(nextOrder.stepsText.includes('○ Ember'));
  assert.ok(nextOrder.stepsText.includes('○ Truffle'));
  assert.ok(nextOrder.stepsText.includes('2. PINCH IGNIS RUNE:'));
  assert.ok(!nextOrder.stepsText.includes('Mooncap'));
});

test('AcousticHandsDetector ignores ambient noise, clicks, rumbles, and long chatter while firing on a deliberate standalone "Hands!"', () => {
  const detector = new AcousticHandsDetector();

  // Calibrate on quiet room hum (14 frames × 20ms = 280ms)
  for (let i = 0; i < 14; i++) {
    assert.equal(detector.processFrame(0.012, 0.35, 20), null);
  }

  // Quiet background sound / breath (rms 0.032 < 0.055 onset) -> must NOT trigger
  for (let i = 0; i < 12; i++) {
    assert.equal(detector.processFrame(0.032, 0.65, 20), null);
  }
  for (let i = 0; i < 8; i++) {
    assert.equal(detector.processFrame(0.01, 0.25, 20), null);
  }

  // Sharp clap / click (80ms loud spike < 140ms min word length) -> must NOT trigger
  for (let i = 0; i < 4; i++) {
    assert.equal(detector.processFrame(0.14, 0.65, 20), null);
  }
  for (let i = 0; i < 8; i++) {
    assert.equal(detector.processFrame(0.01, 0.25, 20), null);
  }

  // Low-frequency rumble / broadband noise (poor vocal purity) -> must NOT trigger
  for (let i = 0; i < 14; i++) {
    assert.equal(detector.processFrame(0.11, 0.25, 20), null);
  }
  for (let i = 0; i < 8; i++) {
    assert.equal(detector.processFrame(0.01, 0.25, 20), null);
  }

  // Continuous background sentence (> 680ms) -> must NOT trigger
  for (let i = 0; i < 40; i++) {
    assert.equal(detector.processFrame(0.095, 0.72, 20), null);
  }
  // Wait out post-chatter cooldown
  for (let i = 0; i < 55; i++) {
    assert.equal(detector.processFrame(0.01, 0.25, 20), null);
  }

  // Deliberate standalone call of "Hands!" (260ms clear voice + 100ms end-of-word silence) -> MUST trigger!
  for (let i = 0; i < 13; i++) {
    assert.equal(detector.processFrame(0.1, 0.72, 20), null);
  }
  let fired = false;
  for (let i = 0; i < 6; i++) {
    if (detector.processFrame(0.01, 0.25, 20) === 'call_waiter') {
      fired = true;
      break;
    }
  }
  assert.equal(fired, true, 'expected deliberate standalone "Hands!" call to trigger');

  // Immediate follow-up during cooldown must NOT double-trigger
  for (let i = 0; i < 13; i++) {
    assert.equal(detector.processFrame(0.1, 0.72, 20), null);
  }
  for (let i = 0; i < 6; i++) {
    assert.equal(detector.processFrame(0.01, 0.25, 20), null);
  }
});

function makeRealisticHand(opts: {
  extended: { index: boolean; middle: boolean; ring: boolean; pinky: boolean };
  spread?: number;
  thumbDir?: 'up' | 'down' | 'neutral' | 'pinch';
}): HandJointMap {
  const spread = opts.spread ?? 0.018;
  const wrist = { x: 0, y: 1.2, z: -0.4 };
  const joints: HandJointMap = { wrist };

  const fingerDefs: Array<{
    key: 'index' | 'middle' | 'ring' | 'pinky';
    prefix: string;
    xOff: number;
    spreadMult: number;
  }> = [
    { key: 'index', prefix: 'index-finger', xOff: -0.028, spreadMult: -1.5 },
    { key: 'middle', prefix: 'middle-finger', xOff: -0.008, spreadMult: -0.4 },
    { key: 'ring', prefix: 'ring-finger', xOff: 0.012, spreadMult: 0.6 },
    { key: 'pinky', prefix: 'pinky-finger', xOff: 0.032, spreadMult: 1.7 },
  ];

  for (const f of fingerDefs) {
    const mcp = { x: wrist.x + f.xOff, y: wrist.y + 0.088, z: wrist.z };
    joints[`${f.prefix}-phalanx-proximal`] = mcp;
    if (opts.extended[f.key]) {
      // Realistic slight human curve (not laser-straight)
      joints[`${f.prefix}-phalanx-intermediate`] = {
        x: mcp.x + f.spreadMult * spread * 0.45,
        y: mcp.y + 0.042,
        z: mcp.z - 0.005,
      };
      joints[`${f.prefix}-tip`] = {
        x: mcp.x + f.spreadMult * spread,
        y: mcp.y + 0.082,
        z: mcp.z - 0.012,
      };
    } else {
      joints[`${f.prefix}-phalanx-intermediate`] = {
        x: mcp.x,
        y: mcp.y + 0.022,
        z: mcp.z + 0.024,
      };
      joints[`${f.prefix}-tip`] = {
        x: mcp.x,
        y: mcp.y - 0.015,
        z: mcp.z + 0.028,
      };
    }
  }

  const thumbBase = { x: wrist.x - 0.044, y: wrist.y + 0.048, z: wrist.z + 0.012 };
  joints['thumb-phalanx-proximal'] = thumbBase;
  if (opts.thumbDir === 'pinch') {
    const idxTip = joints['index-finger-tip']!;
    joints['thumb-tip'] = { x: idxTip.x - 0.008, y: idxTip.y - 0.006, z: idxTip.z + 0.005 };
  } else if (opts.thumbDir === 'up') {
    joints['thumb-tip'] = { x: thumbBase.x - 0.018, y: thumbBase.y + 0.072, z: thumbBase.z };
  } else if (opts.thumbDir === 'down') {
    joints['thumb-tip'] = { x: thumbBase.x - 0.018, y: thumbBase.y - 0.072, z: thumbBase.z };
  } else {
    joints['thumb-tip'] = { x: thumbBase.x + 0.035, y: thumbBase.y + 0.012, z: thumbBase.z + 0.03 };
  }
  return joints;
}

test('computeVocalBandRatio separates spoken "Hands" from low-frequency rumble and broadband clicks/claps', () => {
  const sampleRate = 48000;
  // Simulate FFT of spoken "Hands": strong vocal formants (250-3400Hz) + moderate sibilance + light noise floor
  const voiceSpectrum = new Uint8Array(512).fill(18);
  for (let i = 5; i <= 75; i++) voiceSpectrum[i] = 155; // voiced vocal band
  for (let i = 100; i <= 180; i++) voiceSpectrum[i] = 95; // "s" sibilance
  const voiceRatio = computeVocalBandRatio(voiceSpectrum, sampleRate);
  assert.ok(voiceRatio >= 0.6, `expected high vocal ratio for "Hands", got ${voiceRatio}`);

  // Simulate low-frequency table bump / AC rumble (<150Hz)
  const rumbleSpectrum = new Uint8Array(512).fill(10);
  for (let i = 1; i <= 3; i++) rumbleSpectrum[i] = 190;
  const rumbleRatio = computeVocalBandRatio(rumbleSpectrum, sampleRate);
  assert.ok(rumbleRatio <= 0.25, `expected low vocal ratio for rumble, got ${rumbleRatio}`);

  // Simulate broadband clap / click / room rustle (flat energy across all bands)
  const clapSpectrum = new Uint8Array(512).fill(120);
  const clapRatio = computeVocalBandRatio(clapSpectrum, sampleRate);
  assert.ok(clapRatio <= 0.4, `expected low vocal ratio for broadband clap, got ${clapRatio}`);
});

test('classifyHandPose recognizes deliberate PINCH and safely ignores Neutral/Rest, lowered, open, and curled hands', () => {
  // 1. Deliberate raised PINCH
  const pinch = classifyHandPose(
    makeRealisticHand({
      extended: { index: true, middle: true, ring: true, pinky: false },
      thumbDir: 'pinch',
    }),
  );
  assert.equal(pinch.gesture, 'pinch');
  assert.equal(pinch.isNeutralRest, false);

  // 2. Lowered Neutral Rest hand (wrist below 0.84m cooktop height) -> IGNORED even if fingers touch!
  const loweredHand = makeRealisticHand({
    extended: { index: true, middle: true, ring: true, pinky: false },
    thumbDir: 'pinch',
  });
  for (const key of Object.keys(loweredHand)) {
    const p = loweredHand[key]!;
    loweredHand[key] = { x: p.x, y: p.y - 0.55, z: p.z }; // wrist at y = 0.65m (lap/sides)
  }
  assert.equal(isHandLoweredToRest(loweredHand), true);
  const loweredResult = classifyHandPose(loweredHand);
  assert.equal(loweredResult.gesture, null);
  assert.equal(loweredResult.isNeutralRest, true);
  assert.equal(loweredResult.restReason, 'lowered');

  // 3. Relaxed open hand -> Neutral Rest
  const openHand = classifyHandPose(
    makeRealisticHand({
      extended: { index: true, middle: true, ring: true, pinky: true },
      spread: 0.015,
      thumbDir: 'neutral',
    }),
  );
  assert.equal(openHand.gesture, null);
  assert.equal(openHand.isNeutralRest, true);
  assert.equal(openHand.restReason, 'open-neutral');

  // 4. Closed fist -> Neutral Rest (never falsely pinches)
  const fist = classifyHandPose(
    makeRealisticHand({
      extended: { index: false, middle: false, ring: false, pinky: false },
      thumbDir: 'neutral',
    }),
  );
  assert.equal(fist.gesture, null);
  assert.equal(fist.isNeutralRest, true);
});

test('GestureHoldStabilizer requires deliberate 110ms hold and mandatory Neutral release before re-triggering', () => {
  const stab = new GestureHoldStabilizer();
  // Brief accidental twitch (60ms < 110ms) must NOT trigger
  assert.equal(stab.update('pinch', 60).triggered, null);
  // Survives brief 2-frame optical dropout (32ms)
  assert.equal(stab.update(null, 32).active, 'pinch');
  // Reaching 110ms deliberate hold triggers once
  assert.equal(stab.update('pinch', 60).triggered, 'pinch');
  // Holding continuously does NOT re-trigger
  assert.equal(stab.update('pinch', 200).triggered, null);
  // Brief release (80ms < 160ms required Neutral release) does NOT allow instant re-trigger
  assert.equal(stab.update(null, 80).active, null);
  assert.equal(stab.update('pinch', 120).triggered, null);
  // Full Neutral release (>= 160ms) + cooldown expiry cleanly resets for next intentional pinch
  assert.equal(stab.update(null, 250).active, null);
  assert.equal(stab.update(null, 350).active, null);
  assert.equal(stab.isReleasedToNeutral(), true);
  assert.equal(stab.update('pinch', 60).triggered, null);
  assert.equal(stab.update('pinch', 60).triggered, 'pinch');
});

test('SingleGestureCoordinator enforces strict one-hand and one-action-at-a-time locking across both hands and WebXR select', () => {
  const coord = new SingleGestureCoordinator();

  // Both hands pinch at the exact same moment -> ONLY ONE hand locks & fires!
  let frame = coord.updateHands('pinch', 'pinch', 60, 1000);
  assert.equal(frame.triggeredHand, null);
  assert.equal(frame.lockedHand, 'right');
  assert.equal(frame.leftActive, null);

  frame = coord.updateHands('pinch', 'pinch', 60, 1060);
  assert.equal(frame.triggeredHand, 'right');
  assert.equal(frame.triggeredGesture, 'pinch');
  assert.equal(frame.leftActive, null);
  assert.equal(frame.inGlobalCooldown, true);

  // Overlapping native WebXR selectstart 20ms later MUST be blocked by the shared 650ms lock!
  assert.equal(coord.tryAcquireExternalAction(1080), false);

  // While right hand is still holding pinch, left hand remains completely suppressed
  frame = coord.updateHands('pinch', 'pinch', 200, 1260);
  assert.equal(frame.triggeredHand, null);
  assert.equal(frame.leftActive, null);

  // Once right hand releases cleanly back to Neutral and 650ms global lock elapses, left hand can take over
  coord.updateHands(null, null, 250, 1510);
  coord.updateHands(null, null, 250, 1760);
  coord.updateHands(null, null, 250, 2010);
  assert.equal(coord.getLockedHand(), null);
  assert.equal(coord.isInCooldown(), false);

  frame = coord.updateHands('pinch', null, 60, 2070);
  assert.equal(frame.lockedHand, 'left');
  frame = coord.updateHands('pinch', null, 60, 2130);
  assert.equal(frame.triggeredHand, 'left');
  assert.equal(frame.triggeredGesture, 'pinch');
});

test('pre-game Pinch & Cooktop tutorial has 5 steps and its 3D Pinch reference hand classifies as pinch', () => {
  assert.equal(GESTURE_TUTORIAL_STEPS.length, 5);
  const pinchPose = buildPinchReferencePose();
  const res = classifyHandPose(pinchPose);
  assert.equal(
    res.gesture,
    'pinch',
    `tutorial 3D Pinch reference pose should classify as pinch, got ${res.gesture}`,
  );
});

test('TutorialProgressTracker steps through all 5 cooktop schematics, toggles overview, and verifies live Pinch', () => {
  const tracker = new TutorialProgressTracker();
  assert.equal(tracker.getSnapshot().stepIndex, 0);
  assert.equal(tracker.getSnapshot().currentStep.id, 'pinch-pose');
  assert.equal(tracker.getSnapshot().viewMode, 'step');
  assert.equal(tracker.getSnapshot().pinchVerified, false);

  // Neutral hand does not verify pinch
  assert.equal(tracker.recordLivePose(null).newlyVerified, false);
  assert.equal(tracker.getSnapshot().pinchVerified, false);

  // Live pinch marks pinch verified!
  assert.equal(tracker.recordLivePose('pinch').newlyVerified, true);
  assert.equal(tracker.getSnapshot().pinchVerified, true);
  assert.equal(tracker.getSnapshot().livePinching, true);

  // Next / Prev / Toggle Overview
  assert.equal(tracker.next().currentStep.id, 'pinch-ingredients');
  assert.equal(tracker.toggleViewMode().viewMode, 'all');
  assert.equal(tracker.prev().currentStep.id, 'pinch-pose');
  assert.equal(tracker.prev().stepIndex, 4);
});

test('requestHandTrackingVRSession and manager binding request immersive-vr with local-floor, bounded-floor, and hand-tracking', async () => {
  const calls: Array<{ mode: XRSessionMode; init?: XRSessionInit }> = [];
  const fakeSession = { id: 'mock-xr-session' } as unknown as XRSession;
  const fakeXr = {
    requestSession: async (mode: XRSessionMode, init?: XRSessionInit) => {
      calls.push({ mode, init });
      return fakeSession;
    },
  };

  const direct = await requestHandTrackingVRSession(fakeXr);
  assert.equal(direct, fakeSession);
  assert.deepEqual(calls[0], {
    mode: 'immersive-vr',
    init: { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] },
  });

  let startedSession: XRSession | null = null;
  const manager: WebXRSessionManagerLike = {
    mode: 'immersive-ar',
    xrModeSupported: true,
    sessionInit: { optionalFeatures: ['local-floor', 'unbounded'] },
    sessionOptions: { optionalFeatures: ['local-floor', 'unbounded'] },
    onSessionStartedInternal: async (s) => {
      startedSession = s;
    },
    startSession: () => {},
  };
  bindHandTrackingVRSessionManager(manager, fakeXr);
  assert.equal(manager.mode, 'immersive-vr');
  assert.deepEqual(manager.sessionOptions?.optionalFeatures, [
    'local-floor',
    'bounded-floor',
    'hand-tracking',
  ]);
  manager.startSession();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(startedSession, fakeSession);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], {
    mode: 'immersive-vr',
    init: { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] },
  });
});
