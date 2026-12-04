import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_INGREDIENTS,
  RARE_INGREDIENTS,
  CookingEngine,
  parseVoiceCommand,
  clampPitchAngle,
  MIN_PITCH_RAD,
  MAX_PITCH_RAD,
} from './cookingEngine';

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
