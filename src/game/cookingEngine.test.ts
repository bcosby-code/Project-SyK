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
import { AcousticHandsDetector } from '../audio/voiceHandsListener';
import {
  classifyHandPose,
  GestureHoldStabilizer,
  type HandJointMap,
} from '../xr/handGestureClassifier';

test('defines exactly 5 base whimsical ingredients, 2 rare ingredients, and complete VR gesture schematic', () => {
  assert.equal(BASE_INGREDIENTS.length, 5);
  assert.equal(RARE_INGREDIENTS.length, 2);
  assert.equal(VR_GESTURE_SCHEMATIC.length, 7);
  const gestureIds = new Set(VR_GESTURE_SCHEMATIC.map((g) => g.id));
  for (const required of ['pinch', 'spread', 'point', 'open-palm', 'thumbs-up', 'thumbs-down', 'fist']) {
    assert.ok(gestureIds.has(required as never), `missing VR gesture ${required}`);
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

test('buildOrderDirections shows streamlined gesture-based directions only for current order', () => {
  const engine = new CookingEngine();
  const initial = buildOrderDirections(engine.getSnapshot());
  assert.equal(initial.dishName, 'Astral Mooncap Bisque');
  assert.equal(initial.stepsText.split('\n').length, 4);
  assert.ok(initial.stepsText.includes('1. PINCH:'));
  assert.ok(initial.stepsText.includes('○ Mooncap'));
  assert.ok(initial.stepsText.includes('○ Starberry'));
  assert.ok(initial.stepsText.includes('2. POINT:'));
  assert.ok(initial.stepsText.includes('3. THUMBS UP:'));
  assert.ok(initial.stepsText.includes('4. SAY "HANDS":'));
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
  assert.ok(nextOrder.stepsText.includes('2. SPREAD:'));
  assert.ok(!nextOrder.stepsText.includes('Mooncap'));
});

test('AcousticHandsDetector triggers immediately within 120ms of vocal onset with zero trailing-silence delay', () => {
  const detector = new AcousticHandsDetector();

  // Fast calibration on quiet room hum (8 frames × 20ms = 160ms)
  for (let i = 0; i < 8; i++) {
    assert.equal(detector.processFrame(0.01, 0.3, 20), null);
  }

  // Brief click (40ms spike) followed by silence -> must NOT trigger
  assert.equal(detector.processFrame(0.14, 0.7, 20), null);
  assert.equal(detector.processFrame(0.14, 0.7, 20), null);
  for (let i = 0; i < 8; i++) {
    assert.equal(detector.processFrame(0.008, 0.2, 20), null);
  }

  // Low-frequency rumble (poor speechBandRatio) -> must NOT trigger
  for (let i = 0; i < 10; i++) {
    assert.equal(detector.processFrame(0.09, 0.12, 20), null);
  }
  for (let i = 0; i < 8; i++) {
    assert.equal(detector.processFrame(0.008, 0.2, 20), null);
  }

  // Spoken "Hands" -> MUST trigger immediately during onset (<= 120ms) WITHOUT waiting for silence!
  let triggerAtMs = -1;
  for (let i = 1; i <= 6; i++) {
    const res = detector.processFrame(0.095, 0.72, 20);
    if (res === 'call_waiter') {
      triggerAtMs = i * 20;
      break;
    }
  }
  assert.ok(triggerAtMs > 0 && triggerAtMs <= 120, `expected <=120ms trigger, got ${triggerAtMs}ms`);

  // Continued frames of the same spoken word must NOT double-trigger
  for (let i = 0; i < 6; i++) {
    assert.equal(detector.processFrame(0.095, 0.72, 20), null);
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

test('classifyHandPose accurately classifies all 7 real human VR hand gestures', () => {
  // 1. PINCH
  const pinch = classifyHandPose(
    makeRealisticHand({
      extended: { index: true, middle: true, ring: true, pinky: false },
      thumbDir: 'pinch',
    }),
  );
  assert.equal(pinch.gesture, 'pinch');

  // 2. SPREAD (wide fingers -> Ignis Fire)
  const spread = classifyHandPose(
    makeRealisticHand({
      extended: { index: true, middle: true, ring: true, pinky: true },
      spread: 0.032,
      thumbDir: 'neutral',
    }),
  );
  assert.equal(spread.gesture, 'spread');

  // 3. FLAT PALM (fingers together -> Rune Glaze)
  const palm = classifyHandPose(
    makeRealisticHand({
      extended: { index: true, middle: true, ring: true, pinky: true },
      spread: 0.003,
      thumbDir: 'neutral',
    }),
  );
  assert.equal(palm.gesture, 'open-palm');

  // 4. POINT (index only -> Arcane Swirl)
  const point = classifyHandPose(
    makeRealisticHand({
      extended: { index: true, middle: false, ring: false, pinky: false },
      thumbDir: 'neutral',
    }),
  );
  assert.equal(point.gesture, 'point');

  // 5. THUMBS UP (Brew Dish)
  const thumbsUp = classifyHandPose(
    makeRealisticHand({
      extended: { index: false, middle: false, ring: false, pinky: false },
      thumbDir: 'up',
    }),
  );
  assert.equal(thumbsUp.gesture, 'thumbs-up');

  // 6. THUMBS DOWN (Clear Pot)
  const thumbsDown = classifyHandPose(
    makeRealisticHand({
      extended: { index: false, middle: false, ring: false, pinky: false },
      thumbDir: 'down',
    }),
  );
  assert.equal(thumbsDown.gesture, 'thumbs-down');

  // 7. FIST (Call Waiter backup)
  const fist = classifyHandPose(
    makeRealisticHand({
      extended: { index: false, middle: false, ring: false, pinky: false },
      thumbDir: 'neutral',
    }),
  );
  assert.equal(fist.gesture, 'fist');
});

test('GestureHoldStabilizer requires brief intentional hold and prevents double-firing', () => {
  const stab = new GestureHoldStabilizer();
  assert.equal(stab.update('spread', 40).triggered, null);
  assert.equal(stab.update('spread', 40).triggered, null);
  assert.equal(stab.update('spread', 50).triggered, 'spread');
  // Holding same pose does not double-fire
  assert.equal(stab.update('spread', 100).triggered, null);
  // Switching pose clears lock cleanly
  assert.equal(stab.update(null, 50).active, null);
});
