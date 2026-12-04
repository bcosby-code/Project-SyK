export type IngredientId =
  | 'mooncap'
  | 'ember_pepper'
  | 'starlight_berry'
  | 'whisper_herb'
  | 'dragon_truffle'
  | 'phoenix_spice'
  | 'celestial_dew';

export type SpellId = 'ignite' | 'stir' | 'enchant';

export type HeatLevel = 'warm' | 'simmer' | 'dragonfire';

export interface IngredientDef {
  id: IngredientId;
  name: string;
  shortName: string;
  aspect: string;
  colorHex: string;
  glowHex: string;
  rarity: 'base' | 'rare';
  flavorNote: string;
  unlockHint?: string;
  cooktopSlot: number;
}

export interface RecipeDef {
  id: string;
  name: string;
  required: IngredientId[];
  preferredSpell?: SpellId;
  baseCrowns: number;
  dishColor: string;
  accentColor: string;
  vessel: 'chalice' | 'platter' | 'bowl' | 'tart';
  description: string;
  rare?: boolean;
}

export interface CraftedDish {
  id: string;
  recipeId: string;
  name: string;
  ingredients: IngredientId[];
  spellsUsed: SpellId[];
  heatLevel: HeatLevel;
  potency: number;
  crowns: number;
  dishColor: string;
  accentColor: string;
  vessel: 'chalice' | 'platter' | 'bowl' | 'tart';
  description: string;
  isRare: boolean;
}

export interface OrderDef {
  id: string;
  patronName: string;
  patronTitle: string;
  desiredRecipeId: string;
  bonusCrowns: number;
}

export interface CookingStateSnapshot {
  selectedIngredients: IngredientId[];
  unlockedRare: IngredientId[];
  activeSpells: SpellId[];
  heatLevel: HeatLevel;
  stirStacks: number;
  potency: number;
  readyDish: CraftedDish | null;
  crowns: number;
  dishesBrewed: number;
  dishesServed: number;
  discoveredRecipes: string[];
  currentOrder: OrderDef;
  lastEventMessage: string;
  recentlyUnlocked: IngredientId[];
}

export const BASE_INGREDIENTS: readonly IngredientDef[] = [
  {
    id: 'mooncap',
    name: 'Mooncap Mushroom',
    shortName: 'Mooncap',
    aspect: 'Lunar',
    colorHex: '#4ea8de',
    glowHex: '#80edff',
    rarity: 'base',
    flavorNote: 'Velvety night-blooming cap humming with silver dew.',
    cooktopSlot: 0,
  },
  {
    id: 'ember_pepper',
    name: 'Ember Pepper',
    shortName: 'Ember',
    aspect: 'Fire',
    colorHex: '#f94144',
    glowHex: '#ff9f1c',
    rarity: 'base',
    flavorNote: 'Crackling crimson pod harvested near volcanic forges.',
    cooktopSlot: 1,
  },
  {
    id: 'starlight_berry',
    name: 'Starlight Berry',
    shortName: 'Starberry',
    aspect: 'Astral',
    colorHex: '#9d4edd',
    glowHex: '#ffd166',
    rarity: 'base',
    flavorNote: 'Faceted violet fruit that chimes softly when pinched.',
    cooktopSlot: 2,
  },
  {
    id: 'whisper_herb',
    name: 'Whispering Herb',
    shortName: 'Herb',
    aspect: 'Verdant',
    colorHex: '#2ec4b6',
    glowHex: '#a7f3d0',
    rarity: 'base',
    flavorNote: 'Braided emerald fronds breathing mint and pine mist.',
    cooktopSlot: 3,
  },
  {
    id: 'dragon_truffle',
    name: 'Dragonscale Truffle',
    shortName: 'Truffle',
    aspect: 'Earthen',
    colorHex: '#c98a3a',
    glowHex: '#f4a261',
    rarity: 'base',
    flavorNote: 'Iridescent plated tuber prized by castle banquets.',
    cooktopSlot: 4,
  },
] as const;

export const RARE_INGREDIENTS: readonly IngredientDef[] = [
  {
    id: 'phoenix_spice',
    name: 'Phoenix Feather Spice',
    shortName: 'Phoenix',
    aspect: 'Solar',
    colorHex: '#ff6b35',
    glowHex: '#ffe66d',
    rarity: 'rare',
    flavorNote: 'Golden-scarlet dust that ignites dishes with radiant warmth.',
    unlockHint: 'Brew 2 magical dishes OR cast Ignis Hearth while brewing with Ember Pepper.',
    cooktopSlot: 5,
  },
  {
    id: 'celestial_dew',
    name: 'Celestial Dewdrop',
    shortName: 'Dewdrop',
    aspect: 'Aether',
    colorHex: '#72efdd',
    glowHex: '#e0aaff',
    rarity: 'rare',
    flavorNote: 'Crystalline teardrop condensed from twilight constellations.',
    unlockHint: 'Call "Hands!" to serve 1 dish with the Waiter OR earn 180 Gold Crowns.',
    cooktopSlot: 6,
  },
] as const;

export const ALL_INGREDIENTS: readonly IngredientDef[] = [
  ...BASE_INGREDIENTS,
  ...RARE_INGREDIENTS,
];

export const RECIPES: readonly RecipeDef[] = [
  {
    id: 'astral_bisque',
    name: 'Astral Mooncap Bisque',
    required: ['mooncap', 'starlight_berry'],
    preferredSpell: 'stir',
    baseCrowns: 95,
    dishColor: '#5e60ce',
    accentColor: '#80edff',
    vessel: 'bowl',
    description: 'Swirling sapphire veloute crowned with shimmering star-dust.',
  },
  {
    id: 'dragonfire_roast',
    name: 'Dragonfire Truffle Roast',
    required: ['ember_pepper', 'dragon_truffle'],
    preferredSpell: 'ignite',
    baseCrowns: 110,
    dishColor: '#b54524',
    accentColor: '#ffba08',
    vessel: 'platter',
    description: 'Seared scale-crust truffle glazed in molten ember reduction.',
  },
  {
    id: 'moonlit_elixir',
    name: 'Moonlit Herb Elixir',
    required: ['mooncap', 'whisper_herb'],
    preferredSpell: 'enchant',
    baseCrowns: 90,
    dishColor: '#2ec4b6',
    accentColor: '#cbf3f0',
    vessel: 'chalice',
    description: 'Effervescent emerald draught that murmurs ancient lullabies.',
  },
  {
    id: 'ember_tart',
    name: 'Starlit Ember Tart',
    required: ['ember_pepper', 'starlight_berry'],
    preferredSpell: 'ignite',
    baseCrowns: 105,
    dishColor: '#d62828',
    accentColor: '#ffd166',
    vessel: 'tart',
    description: 'Sweet-heat flaky galette sparkling with candied constellations.',
  },
  {
    id: 'forest_medley',
    name: 'Sovereign Forest Ragout',
    required: ['whisper_herb', 'dragon_truffle'],
    preferredSpell: 'stir',
    baseCrowns: 100,
    dishColor: '#588157',
    accentColor: '#dda15e',
    vessel: 'bowl',
    description: 'Hearty castle tavern stew fragrant with wild thyme and truffle.',
  },
  {
    id: 'grand_trinity',
    name: 'Archmage Banquet Platter',
    required: ['mooncap', 'ember_pepper', 'dragon_truffle'],
    preferredSpell: 'enchant',
    baseCrowns: 150,
    dishColor: '#9b2226',
    accentColor: '#e9c46a',
    vessel: 'platter',
    description: 'A tri-elemental royal feast radiating lunar and ember harmony.',
  },
  {
    id: 'phoenix_feast',
    name: 'Phoenix Crown Feast',
    required: ['phoenix_spice', 'dragon_truffle'],
    preferredSpell: 'ignite',
    baseCrowns: 210,
    dishColor: '#ff5400',
    accentColor: '#ffdd00',
    vessel: 'platter',
    description: 'Mythic golden banquet perfumed with immortal ember plumes.',
    rare: true,
  },
  {
    id: 'celestial_ambrosia',
    name: 'Celestial Ambrosia Chalice',
    required: ['celestial_dew', 'starlight_berry'],
    preferredSpell: 'enchant',
    baseCrowns: 225,
    dishColor: '#64dfdf',
    accentColor: '#f72585',
    vessel: 'chalice',
    description: 'Levitation-grade starlight nectar poured from silver frost.',
    rare: true,
  },
];

export const TAVERN_ORDERS: readonly OrderDef[] = [
  {
    id: 'ord-1',
    patronName: 'Lady Isolde',
    patronTitle: 'Court Astronomer',
    desiredRecipeId: 'astral_bisque',
    bonusCrowns: 45,
  },
  {
    id: 'ord-2',
    patronName: 'Sir Aldric',
    patronTitle: 'Hearth Knight',
    desiredRecipeId: 'dragonfire_roast',
    bonusCrowns: 50,
  },
  {
    id: 'ord-3',
    patronName: 'Archmage Orin',
    patronTitle: 'Tower Sage',
    desiredRecipeId: 'moonlit_elixir',
    bonusCrowns: 45,
  },
  {
    id: 'ord-4',
    patronName: 'Bard Lyra',
    patronTitle: 'Gilded Lute',
    desiredRecipeId: 'ember_tart',
    bonusCrowns: 50,
  },
  {
    id: 'ord-5',
    patronName: 'Baron Vance',
    patronTitle: 'Keep Steward',
    desiredRecipeId: 'forest_medley',
    bonusCrowns: 45,
  },
  {
    id: 'ord-6',
    patronName: 'Queen Seraphina',
    patronTitle: 'Royal Visit',
    desiredRecipeId: 'grand_trinity',
    bonusCrowns: 80,
  },
];

export const MAX_CAULDRON_INGREDIENTS = 3;
export const MIN_CAULDRON_INGREDIENTS = 2;
export const MIN_PITCH_RAD = -1.15;
export const MAX_PITCH_RAD = 1.15;

export function clampPitchAngle(radians: number): number {
  return Math.max(MIN_PITCH_RAD, Math.min(MAX_PITCH_RAD, radians));
}

export function getIngredientById(id: IngredientId): IngredientDef {
  const found = ALL_INGREDIENTS.find((item) => item.id === id);
  if (!found) {
    throw new Error(`Unknown ingredient: ${id}`);
  }
  return found;
}

export function getRecipeById(id: string): RecipeDef | undefined {
  return RECIPES.find((recipe) => recipe.id === id);
}

export const INGREDIENT_COOKTOP_HINTS: Record<IngredientId, string> = {
  mooncap: 'Far Left · Blue Cap',
  ember_pepper: 'Mid-Left · Red Pod',
  starlight_berry: 'Center · Violet Berry',
  whisper_herb: 'Mid-Right · Green Herb',
  dragon_truffle: 'Far Right · Golden Truffle',
  phoenix_spice: 'Back-Left · Rare Solar Jar',
  celestial_dew: 'Back-Right · Rare Aether Vial',
};

const SPELL_DIRECTION_LABELS: Record<SpellId, string> = {
  ignite: 'Ignis Hearth (Spread hand / Ignis)',
  stir: 'Arcane Swirl (Point hand / Swirl)',
  enchant: 'Rune Glaze (Glaze button)',
};

export interface OrderDirections {
  patronLine: string;
  dishName: string;
  dishSubtitle: string;
  stepsText: string;
}

/**
 * Generates step-by-step Order Request Directions exclusively for the currently
 * requested dish, including live completion checkmarks as the player cooks.
 */
export function buildOrderDirections(snapshot: CookingStateSnapshot): OrderDirections {
  const order = snapshot.currentOrder;
  const recipe = getRecipeById(order.desiredRecipeId);
  const dishName = recipe ? recipe.name : 'Chef Special';
  const dishSubtitle = recipe ? recipe.description : 'Prepare a magical medieval dish.';
  const patronLine = `${order.patronName} (${order.patronTitle})  ·  +${order.bonusCrowns} Cr Bonus`;

  if (!recipe) {
    return {
      patronLine,
      dishName,
      dishSubtitle,
      stepsText: '1. Select 2–3 ingredients\n2. Brew Dish\n3. Say "Hands!" to serve',
    };
  }

  const dishMatchesOrder = snapshot.readyDish?.recipeId === recipe.id;
  const lines: string[] = [];

  lines.push('STEP 1 · ADD INGREDIENTS TO CAULDRON');
  for (const ingId of recipe.required) {
    const ing = getIngredientById(ingId);
    const done = dishMatchesOrder || snapshot.selectedIngredients.includes(ingId);
    const mark = done ? '[✓]' : '[ ]';
    lines.push(`  ${mark} ${ing.name} (${INGREDIENT_COOKTOP_HINTS[ingId]})`);
  }

  if (recipe.preferredSpell) {
    const spellDone =
      dishMatchesOrder || snapshot.activeSpells.includes(recipe.preferredSpell);
    const mark = spellDone ? '[✓]' : '[ ]';
    lines.push('STEP 2 · CAST BONUS SPELL (+25 Cr)');
    lines.push(`  ${mark} ${SPELL_DIRECTION_LABELS[recipe.preferredSpell]}`);
  }

  const brewStepNum = recipe.preferredSpell ? 3 : 2;
  const serveStepNum = brewStepNum + 1;

  lines.push(`STEP ${brewStepNum} · BREW THE ORDER`);
  if (dishMatchesOrder) {
    lines.push(`  [✓] ${dishName} is plated on the pass!`);
  } else {
    lines.push('  [ ] Press Brew Dish to plate the order');
  }

  lines.push(`STEP ${serveStepNum} · CALL WAITER`);
  lines.push('  [ ] Say "Hands!" aloud to summon Sir Barnaby');

  return {
    patronLine,
    dishName,
    dishSubtitle,
    stepsText: lines.join('\n'),
  };
}

/**
 * Parses a speech recognition transcript to check whether the player summoned
 * the waiter by saying "Hands" (or closely related kitchen pass calls).
 */
export function parseVoiceCommand(
  transcript: string,
): 'call_waiter' | 'cast_ignite' | 'cast_stir' | 'cast_enchant' | null {
  const normalized = transcript.toLowerCase().replace(/[^a-z0-9\s']/g, ' ').trim();
  if (!normalized) return null;

  // Primary requested voice trigger: "Hands" (plus common Web Speech phonetic variants)
  if (
    /\bhands?\b/.test(normalized) ||
    /\bhans\b/.test(normalized) ||
    /\bhanz\b/.test(normalized) ||
    /\bservice\b/.test(normalized) ||
    /\bwaiter\b/.test(normalized) ||
    /\bserve\b/.test(normalized) ||
    /\border\s+up\b/.test(normalized)
  ) {
    return 'call_waiter';
  }
  if (/\bignis\b|\bignite\b|\bfire\b|\bflame\b/.test(normalized)) {
    return 'cast_ignite';
  }
  if (/\bstir\b|\bswirl\b|\bwhisk\b/.test(normalized)) {
    return 'cast_stir';
  }
  if (/\benchant\b|\bglaze\b|\brune\b/.test(normalized)) {
    return 'cast_enchant';
  }
  return null;
}

export function matchRecipe(selected: IngredientId[]): RecipeDef | null {
  if (selected.length < MIN_CAULDRON_INGREDIENTS) return null;
  const set = new Set(selected);

  // Prefer more specific (3-ingredient or rare) matches first
  const sorted = [...RECIPES].sort((a, b) => {
    const rareDiff = Number(Boolean(b.rare)) - Number(Boolean(a.rare));
    if (rareDiff !== 0) return rareDiff;
    return b.required.length - a.required.length;
  });

  for (const recipe of sorted) {
    if (recipe.required.every((req) => set.has(req))) {
      return recipe;
    }
  }
  return null;
}

export class CookingEngine {
  private selectedIngredients: IngredientId[] = [];
  private unlockedRare = new Set<IngredientId>();
  private activeSpells = new Set<SpellId>();
  private heatLevel: HeatLevel = 'warm';
  private stirStacks = 0;
  private readyDish: CraftedDish | null = null;
  private crowns = 0;
  private dishesBrewed = 0;
  private dishesServed = 0;
  private discoveredRecipes = new Set<string>();
  private orderIndex = 0;
  private dishCounter = 0;
  private lastEventMessage = 'Select 2–3 whimsical ingredients from the stone cooktop.';
  private recentlyUnlocked: IngredientId[] = [];

  getSnapshot(): CookingStateSnapshot {
    return {
      selectedIngredients: [...this.selectedIngredients],
      unlockedRare: [...this.unlockedRare],
      activeSpells: [...this.activeSpells],
      heatLevel: this.heatLevel,
      stirStacks: this.stirStacks,
      potency: this.computePotency(),
      readyDish: this.readyDish ? { ...this.readyDish } : null,
      crowns: this.crowns,
      dishesBrewed: this.dishesBrewed,
      dishesServed: this.dishesServed,
      discoveredRecipes: [...this.discoveredRecipes],
      currentOrder: TAVERN_ORDERS[this.orderIndex % TAVERN_ORDERS.length],
      lastEventMessage: this.lastEventMessage,
      recentlyUnlocked: [...this.recentlyUnlocked],
    };
  }

  isIngredientUnlocked(id: IngredientId): boolean {
    const def = getIngredientById(id);
    if (def.rarity === 'base') return true;
    return this.unlockedRare.has(id);
  }

  selectIngredient(id: IngredientId): { ok: boolean; reason?: string } {
    this.recentlyUnlocked = [];
    if (!this.isIngredientUnlocked(id)) {
      this.lastEventMessage = `${getIngredientById(id).name} is still locked. Check the Grimoire Guide!`;
      return { ok: false, reason: 'locked' };
    }
    if (this.selectedIngredients.includes(id)) {
      // Toggle off when re-selected before brewing
      this.selectedIngredients = this.selectedIngredients.filter((item) => item !== id);
      this.lastEventMessage = `Removed ${getIngredientById(id).shortName} from the cauldron.`;
      return { ok: true };
    }
    if (this.selectedIngredients.length >= MAX_CAULDRON_INGREDIENTS) {
      this.lastEventMessage = 'Cauldron holds 3 ingredients. Brew or clear to swap.';
      return { ok: false, reason: 'full' };
    }
    this.selectedIngredients.push(id);
    this.lastEventMessage = `Added ${getIngredientById(id).name} to the cauldron (${this.selectedIngredients.length}/${MAX_CAULDRON_INGREDIENTS}).`;
    return { ok: true };
  }

  clearCauldron(): void {
    this.selectedIngredients = [];
    this.activeSpells.clear();
    this.heatLevel = 'warm';
    this.stirStacks = 0;
    this.recentlyUnlocked = [];
    this.lastEventMessage = 'Cauldron emptied. Choose fresh ingredients from the stone cooktop.';
  }

  castSpell(spell: SpellId): { ok: boolean; message: string } {
    this.recentlyUnlocked = [];
    this.activeSpells.add(spell);

    if (spell === 'ignite') {
      if (this.heatLevel === 'warm') this.heatLevel = 'simmer';
      else if (this.heatLevel === 'simmer') this.heatLevel = 'dragonfire';
      const label = this.heatLevel === 'dragonfire' ? 'Dragonfire' : 'Golden Simmer';
      this.lastEventMessage = `Ignis Hearth cast! Cauldron flames roar at ${label}.`;
    } else if (spell === 'stir') {
      this.stirStacks = Math.min(3, this.stirStacks + 1);
      this.lastEventMessage = `Arcane Swirl cast! Resonance tier ${this.stirStacks}/3.`;
    } else if (spell === 'enchant') {
      this.lastEventMessage = 'Rune Glaze cast! Golden enchantment seals the brew.';
    }
    return { ok: true, message: this.lastEventMessage };
  }

  computePotency(): number {
    let potency = 100;
    if (this.heatLevel === 'simmer') potency += 15;
    if (this.heatLevel === 'dragonfire') potency += 35;
    potency += this.stirStacks * 18;
    if (this.activeSpells.has('enchant')) potency += 30;
    return potency;
  }

  brew(): { ok: boolean; dish?: CraftedDish; reason?: string } {
    this.recentlyUnlocked = [];
    if (this.selectedIngredients.length < MIN_CAULDRON_INGREDIENTS) {
      this.lastEventMessage = 'Add at least 2 ingredients from the stone cooktop before brewing.';
      return { ok: false, reason: 'not_enough_ingredients' };
    }
    if (this.readyDish) {
      this.lastEventMessage = `Serve "${this.readyDish.name}" first — say "Hands!" to call the Waiter.`;
      return { ok: false, reason: 'pass_occupied' };
    }

    const matched = matchRecipe(this.selectedIngredients);
    const potency = this.computePotency();
    const spellsUsed = [...this.activeSpells];
    const usedEmberWithIgnite =
      this.selectedIngredients.includes('ember_pepper') && this.activeSpells.has('ignite');

    let recipeId = 'mystery_stew';
    let name = "Alchemist's Whimsical Stew";
    let baseCrowns = 70;
    let dishColor = '#6b4c9a';
    let accentColor = '#ffd166';
    let vessel: CraftedDish['vessel'] = 'bowl';
    let description = 'A bubbling bespoke concoction humming with experimental charm.';
    let isRare = false;

    if (matched) {
      recipeId = matched.id;
      name = matched.name;
      baseCrowns = matched.baseCrowns;
      dishColor = matched.dishColor;
      accentColor = matched.accentColor;
      vessel = matched.vessel;
      description = matched.description;
      isRare = Boolean(matched.rare);
      this.discoveredRecipes.add(matched.id);
      if (matched.preferredSpell && this.activeSpells.has(matched.preferredSpell)) {
        baseCrowns += 25;
      }
    }

    const crowns = Math.round(baseCrowns * (potency / 100));
    this.dishCounter += 1;
    const dish: CraftedDish = {
      id: `dish-${this.dishCounter}`,
      recipeId,
      name,
      ingredients: [...this.selectedIngredients],
      spellsUsed,
      heatLevel: this.heatLevel,
      potency,
      crowns,
      dishColor,
      accentColor,
      vessel,
      description,
      isRare,
    };

    this.readyDish = dish;
    this.dishesBrewed += 1;

    // Reset cauldron state for next brew
    this.selectedIngredients = [];
    this.activeSpells.clear();
    this.heatLevel = 'warm';
    this.stirStacks = 0;

    // Check rare unlock condition 1: Phoenix Feather Spice
    if (
      !this.unlockedRare.has('phoenix_spice') &&
      (this.dishesBrewed >= 2 || usedEmberWithIgnite)
    ) {
      this.unlockedRare.add('phoenix_spice');
      this.recentlyUnlocked.push('phoenix_spice');
    }

    const unlockNotice = this.recentlyUnlocked.length
      ? ` Rare unlocked: ${getIngredientById(this.recentlyUnlocked[0]).name}!`
      : '';
    this.lastEventMessage = `Brewed ${dish.name} (${dish.crowns} Crowns)! Say "Hands!" to summon the Waiter.${unlockNotice}`;
    return { ok: true, dish };
  }

  serveReadyDish(): { ok: boolean; earnedCrowns: number; matchedOrder: boolean; dish?: CraftedDish } {
    this.recentlyUnlocked = [];
    if (!this.readyDish) {
      this.lastEventMessage = 'The serving pass is empty! Brew a magical dish first.';
      return { ok: false, earnedCrowns: 0, matchedOrder: false };
    }

    const dish = this.readyDish;
    const order = TAVERN_ORDERS[this.orderIndex % TAVERN_ORDERS.length];
    const matchedOrder = dish.recipeId === order.desiredRecipeId;
    const earnedCrowns = dish.crowns + (matchedOrder ? order.bonusCrowns : 0);

    this.crowns += earnedCrowns;
    this.dishesServed += 1;
    this.readyDish = null;
    if (matchedOrder || this.dishesServed % 2 === 0) {
      this.orderIndex = (this.orderIndex + 1) % TAVERN_ORDERS.length;
    }

    // Check rare unlock condition 2: Celestial Dewdrop
    if (
      !this.unlockedRare.has('celestial_dew') &&
      (this.dishesServed >= 1 || this.crowns >= 180)
    ) {
      this.unlockedRare.add('celestial_dew');
      this.recentlyUnlocked.push('celestial_dew');
    }

    const unlockNotice = this.recentlyUnlocked.length
      ? ` Unlocked rare ingredient: ${getIngredientById(this.recentlyUnlocked[0]).name}!`
      : '';
    const orderNote = matchedOrder
      ? ` ${order.patronName} is delighted (+${order.bonusCrowns} bonus)!`
      : '';
    this.lastEventMessage = `Sir Barnaby served ${dish.name} for +${earnedCrowns} Crowns!${orderNote}${unlockNotice}`;
    return { ok: true, earnedCrowns, matchedOrder, dish };
  }
}
