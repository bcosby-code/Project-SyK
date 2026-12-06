import {
  ALL_INGREDIENTS,
  BASE_INGREDIENTS,
  RARE_INGREDIENTS,
  RECIPES,
  VR_GESTURE_SCHEMATIC,
  getIngredientById,
  getRecipeById,
  type CookingStateSnapshot,
  type IngredientId,
  type SpellId,
  type VRGestureSchematicItem,
} from '../game/cookingEngine';

function renderGestureSvg(icon: VRGestureSchematicItem['icon']): string {
  const stroke = 'currentColor';
  switch (icon) {
    case 'pinch':
      return `<svg viewBox="0 0 36 36" class="gesture-svg" aria-hidden="true"><circle cx="14" cy="14" r="4" fill="none" stroke="#ffd166" stroke-width="2.2"/><path d="M10 26V17c0-2 2-3 4-3m4 0c2 0 4 1.5 4 4v9M22 17v-5c0-1.5 2.5-1.5 2.5 0v7M24.5 19v-4c0-1.5 2.5-1.5 2.5 0v7c0 5-3.5 9-9 9h-2c-4 0-6-2.5-6-5" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    case 'ignite':
      return `<svg viewBox="0 0 36 36" class="gesture-svg" aria-hidden="true"><path d="M18 6c4 6 8 9.5 8 15a8 8 0 1 1-16 0c0-3.8 2-6.5 4-9 0 2.2 1.2 3.5 2.5 4 0-4 0.5-7 1.5-10z" fill="none" stroke="#ff6b2b" stroke-width="2.2" stroke-linejoin="round"/></svg>`;
    case 'stir':
      return `<svg viewBox="0 0 36 36" class="gesture-svg" aria-hidden="true"><path d="M26 15a8.5 8.5 0 1 0-2.5 7.5M23 11l3 4-4.5 1" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="18" cy="18" r="2.5" fill="#38bdf8"/></svg>`;
    case 'enchant':
      return `<svg viewBox="0 0 36 36" class="gesture-svg" aria-hidden="true"><path d="M18 5l3.5 9.5L31 18l-9.5 3.5L18 31l-3.5-9.5L5 18l9.5-3.5z" fill="none" stroke="#facc15" stroke-width="2.2" stroke-linejoin="round"/></svg>`;
    case 'brew':
      return `<svg viewBox="0 0 36 36" class="gesture-svg" aria-hidden="true"><path d="M10 15h16a7 7 0 0 1 2 5c0 5-4 9-10 9s-10-4-10-9a7 7 0 0 1 2-5zM13 11c0-2 2-3 2-5M21 11c0-2 2-3 2-5" fill="none" stroke="#34d399" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    case 'clear':
      return `<svg viewBox="0 0 36 36" class="gesture-svg" aria-hidden="true"><circle cx="18" cy="18" r="11" fill="none" stroke="#f87171" stroke-width="2.2"/><path d="M13 13l10 10M23 13L13 23" fill="none" stroke="#f87171" stroke-width="2.2" stroke-linecap="round"/></svg>`;
    case 'bell':
    default:
      return `<svg viewBox="0 0 36 36" class="gesture-svg" aria-hidden="true"><path d="M8 25h20M11 25a7 7 0 0 1 14 0M18 11v4M15 11h6" fill="none" stroke="#ffd166" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
}

export type MicStatus = 'off' | 'starting' | 'listening' | 'blocked' | 'unsupported';

export interface HudCallbacks {
  onSelectIngredient: (id: IngredientId) => void;
  onCastSpell: (spell: SpellId) => void;
  onBrew: () => void;
  onClear: () => void;
  onCallWaiter: () => void;
  onToggleGuide: (open?: boolean) => void;
  onPanPitch: (deltaRad: number) => void;
  onResetView: () => void;
  onToggleMic: () => void;
  onToggleMute: () => void;
}

/**
 * World-matched medieval parchment & wrought-iron 2D HUD shell.
 * Keeps >= 85% of the central 3D viewport unobstructed, uses zero backdrop-filter,
 * exposes native accessible controls for desktop/browser interaction, and houses
 * the clickable Grimoire Guide detailing rare unlocks and spell-based cooking.
 */
export class HudOverlay {
  private readonly root: HTMLElement;
  private readonly callbacks: HudCallbacks;

  private crownsEl!: HTMLElement;
  private servedEl!: HTMLElement;
  private orderTextEl!: HTMLElement;
  private statusToastEl!: HTMLElement;
  private micBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private guideBtn!: HTMLButtonElement;
  private brewBtn!: HTMLButtonElement;
  private callWaiterBtn!: HTMLButtonElement;
  private dockEl!: HTMLElement;
  private dockToggleBtn!: HTMLButtonElement;
  private guideModal!: HTMLElement;
  private guideRareList!: HTMLElement;
  private guideRecipeList!: HTMLElement;
  private pitchReadoutEl!: HTMLElement;

  private readonly ingredientBtns = new Map<IngredientId, HTMLButtonElement>();
  private readonly spellBtns = new Map<SpellId, HTMLButtonElement>();
  private dockCollapsed = false;
  private guideOpen = false;
  private micStatus: MicStatus = 'off';
  private muted = false;
  private transientStatus: string | null = null;
  private transientStatusUntil = 0;

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;
    this.root = document.createElement('div');
    this.root.id = 'hearth-hud';
    this.root.className = 'hearth-hud is-hidden';
    this.root.setAttribute('aria-label', "Alchemist's Hearth Kitchen Controls");
    this.buildDom();
    document.body.appendChild(this.root);
  }

  private buildDom(): void {
    // 1. Top Perimeter Row (Left Crest + Right Utility Actions)
    const topBar = document.createElement('div');
    topBar.className = 'hud-top-bar';

    // Top-Left: Gold Crowns, Served, Current Order
    const crest = document.createElement('section');
    crest.className = 'hud-crest';
    crest.setAttribute('aria-label', 'Tavern Kitchen Status');
    crest.innerHTML = `
      <div class="hud-crest-stats">
        <div class="stat-block">
          <span class="stat-kicker">CROWNS</span>
          <span class="stat-value" id="hud-crowns" data-testid="hud-crowns">0</span>
        </div>
        <div class="stat-divider"></div>
        <div class="stat-block">
          <span class="stat-kicker">SERVED</span>
          <span class="stat-value" id="hud-served" data-testid="hud-served">0</span>
        </div>
      </div>
      <div class="hud-order-line" id="hud-order" data-testid="hud-order">
        Order: Lady Isolde awaits Astral Mooncap Bisque
      </div>
    `;
    this.crownsEl = crest.querySelector('#hud-crowns')!;
    this.servedEl = crest.querySelector('#hud-served')!;
    this.orderTextEl = crest.querySelector('#hud-order')!;
    topBar.appendChild(crest);

    // Top-Right: Prominent Clickable Instructions Guide Button + Voice Mic + Mute
    const actions = document.createElement('div');
    actions.className = 'hud-top-actions';

    this.guideBtn = document.createElement('button');
    this.guideBtn.type = 'button';
    this.guideBtn.className = 'hud-btn hud-btn-gold';
    this.guideBtn.setAttribute('aria-label', 'Open Grimoire Instructions Guide');
    this.guideBtn.setAttribute('aria-expanded', 'false');
    this.guideBtn.innerHTML = `
      <svg viewBox="0 0 24 24" class="hud-icon" aria-hidden="true">
        <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16.5H6.5A2.5 2.5 0 0 0 4 22V5.5z" fill="none" stroke="currentColor" stroke-width="1.8"/>
        <path d="M8 7h8M8 11h8M8 15h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      </svg>
      <span>Grimoire Guide</span>
    `;
    this.guideBtn.addEventListener('click', () => {
      this.guideBtn.blur();
      this.callbacks.onToggleGuide();
    });

    this.micBtn = document.createElement('button');
    this.micBtn.type = 'button';
    this.micBtn.className = 'hud-btn';
    this.micBtn.setAttribute('aria-label', 'Toggle Voice Recognition for Hands command');
    this.micBtn.innerHTML = `
      <svg viewBox="0 0 24 24" class="hud-icon" aria-hidden="true">
        <rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/>
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      </svg>
      <span class="mic-label">Voice: Off</span>
    `;
    this.micBtn.addEventListener('click', () => {
      this.micBtn.blur();
      this.callbacks.onToggleMic();
    });

    this.muteBtn = document.createElement('button');
    this.muteBtn.type = 'button';
    this.muteBtn.className = 'hud-btn hud-btn-icon';
    this.muteBtn.setAttribute('aria-label', 'Toggle Sound Mute');
    this.muteBtn.title = 'Mute / Unmute Audio (M)';
    this.muteBtn.innerHTML = `
      <svg viewBox="0 0 24 24" class="hud-icon" aria-hidden="true">
        <path d="M4 9v6h4l5 4V5L8 9H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M16.5 8.5a5 5 0 0 1 0 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      </svg>
    `;
    this.muteBtn.addEventListener('click', () => {
      this.muteBtn.blur();
      this.callbacks.onToggleMute();
    });

    actions.append(this.guideBtn, this.micBtn, this.muteBtn);
    topBar.appendChild(actions);
    this.root.appendChild(topBar);

    // Subtle Single-Line Status Banner (Top-Center, non-blocking)
    this.statusToastEl = document.createElement('div');
    this.statusToastEl.className = 'hud-status-line';
    this.statusToastEl.setAttribute('role', 'status');
    this.statusToastEl.setAttribute('aria-live', 'polite');
    this.statusToastEl.textContent = 'Select 2–3 whimsical ingredients from the stone cooktop.';
    this.root.appendChild(this.statusToastEl);

    // 2. Unified Collapsible Bottom Control Dock
    const dockWrap = document.createElement('div');
    dockWrap.className = 'hud-dock-wrap';

    this.dockToggleBtn = document.createElement('button');
    this.dockToggleBtn.type = 'button';
    this.dockToggleBtn.className = 'hud-dock-toggle';
    this.dockToggleBtn.setAttribute('aria-label', 'Hide or show kitchen controls');
    this.dockToggleBtn.textContent = '▾ Hide Controls';
    this.dockToggleBtn.addEventListener('click', () => {
      this.dockToggleBtn.blur();
      this.dockCollapsed = !this.dockCollapsed;
      this.dockEl.classList.toggle('is-collapsed', this.dockCollapsed);
      this.dockToggleBtn.textContent = this.dockCollapsed ? '▴ Show Controls' : '▾ Hide Controls';
    });

    this.dockEl = document.createElement('div');
    this.dockEl.className = 'hud-dock';

    // Row A: Ingredients (5 Base + 2 Unlockable Rare)
    const ingGroup = document.createElement('div');
    ingGroup.className = 'dock-section';
    ingGroup.setAttribute('aria-label', 'Stone Cooktop Ingredients');
    for (const ing of ALL_INGREDIENTS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dock-chip ${ing.rarity === 'rare' ? 'is-rare' : ''}`;
      btn.dataset.ingredient = ing.id;
      btn.setAttribute('aria-label', `Select ${ing.name}`);
      btn.innerHTML = `<span class="chip-swatch" style="background:${ing.colorHex}"></span><span>${ing.shortName}</span>`;
      btn.addEventListener('click', () => {
        btn.blur();
        this.callbacks.onSelectIngredient(ing.id);
      });
      this.ingredientBtns.set(ing.id, btn);
      ingGroup.appendChild(btn);
    }

    // Row B: Spells, Brew, Say "Hands!" Waiter Call, and Vision Pitch Pan
    const actionRow = document.createElement('div');
    actionRow.className = 'dock-section dock-actions-row';

    const spells: Array<{ id: SpellId; label: string; title: string }> = [
      { id: 'ignite', label: 'Ignis', title: 'Cast Ignis Hearth (Raise Flame)' },
      { id: 'stir', label: 'Swirl', title: 'Cast Arcane Swirl (Stack Resonance)' },
      { id: 'enchant', label: 'Glaze', title: 'Cast Rune Glaze (Seal Enchantment)' },
    ];
    for (const sp of spells) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dock-spell-btn';
      btn.title = sp.title;
      btn.setAttribute('aria-label', sp.title);
      btn.textContent = sp.label;
      btn.addEventListener('click', () => {
        btn.blur();
        this.callbacks.onCastSpell(sp.id);
      });
      this.spellBtns.set(sp.id, btn);
      actionRow.appendChild(btn);
    }

    this.brewBtn = document.createElement('button');
    this.brewBtn.type = 'button';
    this.brewBtn.className = 'dock-primary-btn';
    this.brewBtn.setAttribute('aria-label', 'Brew Magical Dish');
    this.brewBtn.textContent = 'Brew Dish';
    this.brewBtn.addEventListener('click', () => {
      this.brewBtn.blur();
      this.callbacks.onBrew();
    });

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'dock-subtle-btn';
    clearBtn.setAttribute('aria-label', 'Clear Cauldron');
    clearBtn.textContent = 'Clear';
    clearBtn.addEventListener('click', () => {
      clearBtn.blur();
      this.callbacks.onClear();
    });

    this.callWaiterBtn = document.createElement('button');
    this.callWaiterBtn.type = 'button';
    this.callWaiterBtn.className = 'dock-waiter-btn';
    this.callWaiterBtn.setAttribute('aria-label', 'Say Hands to Call Waiter');
    this.callWaiterBtn.textContent = 'Say "Hands!"';
    this.callWaiterBtn.addEventListener('click', () => {
      this.callWaiterBtn.blur();
      this.callbacks.onCallWaiter();
    });

    // Vertical Vision Panning Controls (Desktop simulator mirror for VR headset pitch)
    const panGroup = document.createElement('div');
    panGroup.className = 'dock-pan-group';
    panGroup.setAttribute('aria-label', 'Vision Pan Up and Down');

    const lookUpBtn = document.createElement('button');
    lookUpBtn.type = 'button';
    lookUpBtn.className = 'dock-pan-btn';
    lookUpBtn.setAttribute('aria-label', 'Pan Vision Up');
    lookUpBtn.title = 'Look Up (Arrow Up)';
    lookUpBtn.textContent = 'Look ↑';
    lookUpBtn.addEventListener('click', () => {
      lookUpBtn.blur();
      this.callbacks.onPanPitch(0.28);
    });

    const resetViewBtn = document.createElement('button');
    resetViewBtn.type = 'button';
    resetViewBtn.className = 'dock-pan-btn';
    resetViewBtn.setAttribute('aria-label', 'Center Vision');
    resetViewBtn.title = 'Reset Vision';
    resetViewBtn.textContent = '0°';
    this.pitchReadoutEl = resetViewBtn;
    resetViewBtn.addEventListener('click', () => {
      resetViewBtn.blur();
      this.callbacks.onResetView();
    });

    const lookDownBtn = document.createElement('button');
    lookDownBtn.type = 'button';
    lookDownBtn.className = 'dock-pan-btn';
    lookDownBtn.setAttribute('aria-label', 'Pan Vision Down');
    lookDownBtn.title = 'Look Down (Arrow Down)';
    lookDownBtn.textContent = 'Look ↓';
    lookDownBtn.addEventListener('click', () => {
      lookDownBtn.blur();
      this.callbacks.onPanPitch(-0.28);
    });

    panGroup.append(lookUpBtn, resetViewBtn, lookDownBtn);
    actionRow.append(this.brewBtn, clearBtn, this.callWaiterBtn, panGroup);

    this.dockEl.append(ingGroup, actionRow);
    dockWrap.append(this.dockToggleBtn, this.dockEl);
    this.root.appendChild(dockWrap);

    // 3. Clickable Medieval Grimoire Instructions Guide Modal
    this.guideModal = document.createElement('div');
    this.guideModal.className = 'grimoire-backdrop is-hidden';
    this.guideModal.setAttribute('role', 'dialog');
    this.guideModal.setAttribute('aria-modal', 'true');
    this.guideModal.setAttribute('aria-labelledby', 'grimoire-title');
    this.guideModal.innerHTML = `
      <div class="grimoire-panel">
        <div class="grimoire-header">
          <div>
            <p class="grimoire-kicker">ROYAL TAVERN CODEX</p>
            <h2 id="grimoire-title">Alchemist's Cooking Guide</h2>
          </div>
          <button type="button" class="grimoire-close" aria-label="Close Cooking Guide">✕ Close</button>
        </div>

        <div class="grimoire-body">
          <section class="grimoire-section">
            <h3>1. VR Pinch &amp; Cooktop Schematic (Controllers Optional)</h3>
            <p class="grimoire-lead">Control the entire kitchen with deliberate <strong>Pinch</strong> gestures on glowing stone cooktop runes, ingredients, the cauldron, and the Brass Service Bell — or say strictly <strong>"Hands"</strong> aloud to summon Sir Barnaby. Only <strong>one hand and one action</strong> triggers at a time (release back to open fingers between pinches). To take a break anytime, rest in <strong>Neutral Hand</strong> (fingers relaxed apart or hands lowered below the stone cooktop) so hand tracking safely ignores them.</p>
            <div class="gesture-schematic-grid">
              ${VR_GESTURE_SCHEMATIC.map(
                (item) => `
                <div class="gesture-card">
                  <div class="gesture-card-top">
                    ${renderGestureSvg(item.icon)}
                    <div>
                      <div class="gesture-pose">${item.pose}</div>
                      <div class="gesture-action">${item.action}</div>
                    </div>
                  </div>
                  <p class="gesture-detail">${item.detail}</p>
                </div>
              `,
              ).join('')}
            </div>
          </section>

          <section class="grimoire-section">
            <h3>2. Mastering Spell-Based Cooking</h3>
            <div class="spell-grid">
              <div class="spell-card">
                <strong>Ignis Hearth (PINCH Ignis Rune)</strong>
                <p>Pinch the orange Flame Rune left of the cauldron to raise flame: <em>Warm</em> → <em>Simmer (+15%)</em> → <em>Dragonfire (+35%)</em>. Pair with Ember Pepper to unlock Phoenix Spice.</p>
              </div>
              <div class="spell-card">
                <strong>Arcane Swirl (PINCH Swirl Rune)</strong>
                <p>Pinch the blue Vortex Rune behind the cauldron to spin the brass ladle up to 3 resonance stacks (+18% potency each).</p>
              </div>
              <div class="spell-card">
                <strong>Rune Glaze (PINCH Glaze Rune)</strong>
                <p>Pinch the golden Star Rune right of the cauldron (+30% potency) for maximum Gold Crowns.</p>
              </div>
            </div>
          </section>

          <section class="grimoire-section">
            <h3>3. How to Unlock Rare Ingredients</h3>
            <div class="rare-grid" id="grimoire-rare-list"></div>
          </section>

          <section class="grimoire-section">
            <h3>4. Magical Recipe Compendium</h3>
            <div class="recipe-grid" id="grimoire-recipe-list"></div>
          </section>
        </div>
      </div>
    `;
    this.guideRareList = this.guideModal.querySelector('#grimoire-rare-list')!;
    this.guideRecipeList = this.guideModal.querySelector('#grimoire-recipe-list')!;

    const closeBtn = this.guideModal.querySelector('.grimoire-close') as HTMLButtonElement;
    closeBtn.addEventListener('click', () => {
      this.callbacks.onToggleGuide(false);
    });
    this.guideModal.addEventListener('click', (event) => {
      if (event.target === this.guideModal) {
        this.callbacks.onToggleGuide(false);
      }
    });

    this.root.appendChild(this.guideModal);
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('is-hidden', !visible);
  }

  setGuideOpen(open: boolean): void {
    this.guideOpen = open;
    this.guideModal.classList.toggle('is-hidden', !open);
    this.guideBtn.setAttribute('aria-expanded', String(open));
    document.body.dataset.guide = open ? 'open' : 'closed';
  }

  isGuideOpen(): boolean {
    return this.guideOpen;
  }

  setMicStatus(status: MicStatus, detail?: string, mode?: string): void {
    this.micStatus = status;
    this.micBtn.disabled = false;
    this.micBtn.classList.toggle('is-active', status === 'listening');
    this.micBtn.classList.toggle('is-pending', status === 'starting');
    this.micBtn.classList.toggle('is-warning', status === 'blocked' || status === 'unsupported');
    const label = this.micBtn.querySelector('.mic-label');
    if (label) {
      const labels: Record<MicStatus, string> = {
        off: 'Voice: Off',
        starting: 'Starting Mic…',
        listening: mode === 'mic-vad' ? 'VR Mic: "Hands"' : 'Listening: "Hands"',
        blocked: 'Tap to Allow Mic',
        unsupported: 'Mic Unavailable',
      };
      label.textContent = labels[status];
    }
    this.micBtn.title =
      detail ??
      (status === 'listening'
        ? 'Say "Hands" aloud to summon Sir Barnaby'
        : 'Click to listen for "Hands" voice command');
    document.body.dataset.mic = status;
    document.body.dataset.micMode = mode ?? '';
  }

  setTransientStatus(message: string, durationMs = 4500): void {
    this.transientStatus = message;
    this.transientStatusUntil = performance.now() + durationMs;
    this.statusToastEl.textContent = message;
  }

  clearTransientStatus(): void {
    this.transientStatus = null;
    this.transientStatusUntil = 0;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.muteBtn.classList.toggle('is-active', muted);
    this.muteBtn.setAttribute('aria-label', muted ? 'Unmute Sound' : 'Mute Sound');
  }

  setPitchDegrees(deg: number): void {
    const rounded = Math.round(deg);
    this.pitchReadoutEl.textContent = `${rounded > 0 ? '+' : ''}${rounded}°`;
  }

  renderState(snapshot: CookingStateSnapshot, waiterBusy: boolean): void {
    this.crownsEl.textContent = String(snapshot.crowns);
    this.servedEl.textContent = String(snapshot.dishesServed);

    const desired = getRecipeById(snapshot.currentOrder.desiredRecipeId);
    const desiredName = desired ? desired.name : 'Chef Special';
    this.orderTextEl.textContent = `Order: ${snapshot.currentOrder.patronName} desires ${desiredName} (+${snapshot.currentOrder.bonusCrowns})`;
    if (this.transientStatus && performance.now() < this.transientStatusUntil) {
      this.statusToastEl.textContent = this.transientStatus;
    } else {
      this.transientStatus = null;
      this.statusToastEl.textContent = snapshot.lastEventMessage;
    }

    // Update ingredient chips
    for (const ing of ALL_INGREDIENTS) {
      const btn = this.ingredientBtns.get(ing.id);
      if (!btn) continue;
      const unlocked =
        ing.rarity === 'base' || snapshot.unlockedRare.includes(ing.id);
      const selected = snapshot.selectedIngredients.includes(ing.id);
      btn.disabled = !unlocked;
      btn.classList.toggle('is-selected', selected);
      btn.classList.toggle('is-locked', !unlocked);
      btn.title = unlocked
        ? `${ing.name} (${ing.aspect}) — ${ing.flavorNote}`
        : `Locked Rare Ingredient: ${ing.unlockHint ?? ''}`;
    }

    // Update spell buttons
    for (const [spellId, btn] of this.spellBtns.entries()) {
      const active = snapshot.activeSpells.includes(spellId);
      btn.classList.toggle('is-active', active);
      if (spellId === 'stir' && snapshot.stirStacks > 0) {
        btn.textContent = `Swirl ×${snapshot.stirStacks}`;
      } else if (spellId === 'stir') {
        btn.textContent = 'Swirl';
      } else if (spellId === 'ignite') {
        btn.textContent =
          snapshot.heatLevel === 'dragonfire'
            ? 'Dragonfire'
            : snapshot.heatLevel === 'simmer'
              ? 'Simmer'
              : 'Ignis';
      }
    }

    // Brew & Call Waiter buttons
    const canBrew = snapshot.selectedIngredients.length >= 2 && !snapshot.readyDish;
    this.brewBtn.disabled = !canBrew;
    this.brewBtn.textContent = snapshot.readyDish
      ? 'Dish Ready'
      : `Brew (${snapshot.selectedIngredients.length}/3)`;

    this.callWaiterBtn.disabled = waiterBusy;
    this.callWaiterBtn.classList.toggle('is-ready', Boolean(snapshot.readyDish) && !waiterBusy);
    this.callWaiterBtn.textContent = waiterBusy
      ? 'Waiter En Route…'
      : snapshot.readyDish
        ? 'Say "Hands!" (Serve)'
        : 'Say "Hands!"';

    // Sync Grimoire Rare Unlocks & Recipes dynamically
    this.guideRareList.innerHTML = RARE_INGREDIENTS.map((ing) => {
      const unlocked = snapshot.unlockedRare.includes(ing.id);
      return `
        <div class="rare-card ${unlocked ? 'is-unlocked' : ''}">
          <div class="rare-head">
            <span class="chip-swatch" style="background:${ing.colorHex}"></span>
            <strong>${ing.name}</strong>
            <span class="rare-badge">${unlocked ? 'UNLOCKED' : 'LOCKED'}</span>
          </div>
          <p class="rare-note">${ing.flavorNote}</p>
          <p class="rare-hint"><strong>Unlock Path:</strong> ${ing.unlockHint}</p>
        </div>
      `;
    }).join('');

    this.guideRecipeList.innerHTML = RECIPES.map((recipe) => {
      const discovered = snapshot.discoveredRecipes.includes(recipe.id);
      const reqNames = recipe.required.map((id) => getIngredientById(id).shortName).join(' + ');
      return `
        <div class="recipe-card ${discovered ? 'is-discovered' : ''} ${recipe.rare ? 'is-rare' : ''}">
          <div class="recipe-head">
            <strong>${recipe.name}</strong>
            <span>${recipe.baseCrowns} Cr</span>
          </div>
          <p class="recipe-req">${reqNames}${recipe.preferredSpell ? ` · Best Spell: ${recipe.preferredSpell}` : ''}</p>
        </div>
      `;
    }).join('');

    // Keep base ingredient count visible for accessibility & test telemetry
    document.body.dataset.baseIngredients = String(BASE_INGREDIENTS.length);
  }

  dispose(): void {
    this.root.remove();
  }
}
