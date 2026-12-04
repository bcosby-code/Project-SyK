import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_INGREDIENTS,
  RARE_INGREDIENTS,
  CookingEngine,
  buildOrderDirections,
  parseVoiceCommand,
  clampPitchAngle,
  MIN_PITCH_RAD,
  MAX_PITCH_RAD,
} from './cookingEngine';
import { AcousticHandsDetector } from '../audio/voiceHandsListener';

test('defines exactly 5 base whimsical ingredients and 2 unlockable rare ingredients', () => {
  assert.equal(BASE_INGREDIENTS.length, 5);
  assert.equal(RARE_INGREDIENTS.length, 2);
});

test('recognizes "Hands" voice command reliably across phrasing variations', () => {
  assert.equal(parseVoiceCommand('Hands'), 'call_waiter');
  assert.equal(parseVoiceCommand('Hands!'), 'call_waiter');
  assert.equal(parseVoiceCommand('hands please!'), 'call_waiter');
  assert.equal(parseVoiceCommand('Hans'), 'call_waiter');
  assert.equal(parseVoiceCommand('Hey waiter, hands on the pass'), 'call_waiter');
  assert.equal(parseVoiceCommand('Order up'), 'call_waiter');
  assert.equal(parseVoiceCommand('ignite the cauldron'), 'cast_ignite');
  assert.equal(parseVoiceCommand('stir the brew'), 'cast_stir');
  assert.equal(parseVoiceCommand('enchant with runes'), 'cast_enchant');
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

  // Serve dish via waiter ("Hands!") -> earns crowns and unlocks Celestial Dewdrop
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

test('buildOrderDirections shows step-by-step directions only for current ordered food with live checkmarks', () => {
  const engine = new CookingEngine();
  const initial = buildOrderDirections(engine.getSnapshot());
  assert.equal(initial.dishName, 'Astral Mooncap Bisque');
  assert.ok(initial.stepsText.includes('[ ] Mooncap Mushroom'));
  assert.ok(initial.stepsText.includes('[ ] Starlight Berry'));
  assert.ok(!initial.stepsText.includes('Dragonscale Truffle'));

  engine.selectIngredient('mooncap');
  engine.castSpell('stir');
  const mid = buildOrderDirections(engine.getSnapshot());
  assert.ok(mid.stepsText.includes('[✓] Mooncap Mushroom'));
  assert.ok(mid.stepsText.includes('[ ] Starlight Berry'));
  assert.ok(mid.stepsText.includes('[✓] Arcane Swirl'));

  engine.selectIngredient('starlight_berry');
  engine.brew();
  const brewed = buildOrderDirections(engine.getSnapshot());
  assert.ok(brewed.stepsText.includes('[✓] Astral Mooncap Bisque is plated'));

  // Serving advances to the next order (Dragonfire Truffle Roast)
  engine.serveReadyDish();
  const nextOrder = buildOrderDirections(engine.getSnapshot());
  assert.equal(nextOrder.dishName, 'Dragonfire Truffle Roast');
  assert.ok(nextOrder.stepsText.includes('[ ] Ember Pepper'));
  assert.ok(nextOrder.stepsText.includes('[ ] Dragonscale Truffle'));
  assert.ok(!nextOrder.stepsText.includes('Mooncap Mushroom'));
});

test('AcousticHandsDetector triggers on spoken voice burst and ignores clicks and room hum', () => {
  const detector = new AcousticHandsDetector();

  // Calibrate on quiet room hum (10 frames × 40ms = 400ms)
  for (let i = 0; i < 10; i++) {
    assert.equal(detector.processFrame(0.01, 0.3, 40), null);
  }

  // Brief click (40ms spike) followed by silence -> must NOT trigger
  assert.equal(detector.processFrame(0.14, 0.7, 40), null);
  for (let i = 0; i < 8; i++) {
    assert.equal(detector.processFrame(0.008, 0.2, 40), null);
  }

  // Low-frequency rumble (poor speechBandRatio) -> must NOT trigger
  for (let i = 0; i < 10; i++) {
    assert.equal(detector.processFrame(0.09, 0.12, 40), null);
  }
  for (let i = 0; i < 8; i++) {
    assert.equal(detector.processFrame(0.008, 0.2, 40), null);
  }

  // Clear spoken "Hands!" (~320ms vocal burst + 240ms trailing silence) -> MUST trigger
  let triggered: 'call_waiter' | null = null;
  for (let i = 0; i < 8; i++) {
    triggered = detector.processFrame(0.095, 0.72, 40) ?? triggered;
  }
  for (let i = 0; i < 6; i++) {
    triggered = detector.processFrame(0.009, 0.2, 40) ?? triggered;
  }
  assert.equal(triggered, 'call_waiter');
});
