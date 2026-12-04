import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as xb from 'xrblocks';
import { SoundEngine } from '../audio/soundEngine';
import {
  ALL_INGREDIENTS,
  CookingEngine,
  clampPitchAngle,
  getIngredientById,
  getRecipeById,
  parseVoiceCommand,
  type IngredientId,
  type SpellId,
} from '../game/cookingEngine';
import { HudOverlay, type MicStatus } from '../ui/HudOverlay';
import { WhimsicalIngredientActor, buildPlatedDishMesh } from './IngredientBuilder';
import { MagicParticles } from './MagicParticles';
import { buildMedievalKitchen, type KitchenHandles } from './MedievalKitchen';
import { WaiterCharacter } from './WaiterCharacter';

type SpeechRecognitionCtor = new () => SpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

const COOKTOP_Y = 0.92;
const INGREDIENT_POSITIONS: Record<IngredientId, THREE.Vector3> = {
  mooncap: new THREE.Vector3(-0.72, COOKTOP_Y, -0.82),
  ember_pepper: new THREE.Vector3(-0.36, COOKTOP_Y, -0.72),
  starlight_berry: new THREE.Vector3(0.0, COOKTOP_Y, -0.68),
  whisper_herb: new THREE.Vector3(0.36, COOKTOP_Y, -0.72),
  dragon_truffle: new THREE.Vector3(0.72, COOKTOP_Y, -0.82),
  phoenix_spice: new THREE.Vector3(-0.82, COOKTOP_Y, -1.24),
  celestial_dew: new THREE.Vector3(0.42, COOKTOP_Y, -1.32),
};

const _targetLiquidColor = new THREE.Color(0x3b82f6);
const _tempColor = new THREE.Color();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class CookingGameScene extends xb.Script {
  private readonly engine = new CookingEngine();
  private readonly sound = new SoundEngine();
  private readonly ingredientActors = new Map<IngredientId, WhimsicalIngredientActor>();
  private readonly particles = new MagicParticles();

  private kitchen!: KitchenHandles;
  private waiter!: WaiterCharacter;
  private hud!: HudOverlay;

  private platedDishMesh: THREE.Group | null = null;
  private hearthPointLight!: THREE.PointLight;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;

  // World-Space Spatial UI (XR Blocks UICard / UIButton / UIScrollView)
  private craftCard!: xb.UICard;
  private craftOrderText!: xb.UIText;
  private craftCauldronText!: xb.UIText;
  private craftStatusText!: xb.UIText;
  private spatialBrewBtn!: xb.UIButton;
  private spatialWaiterBtn!: xb.UIButton;
  private spatialGuideBtn!: xb.UIButton;
  private guideCard!: xb.UICard;
  private guideRareText!: xb.UIText;

  // Vision Panning State (VR headset tracks natively; desktop simulator pans smoothly up/down & left/right)
  private targetPitch = -0.14;
  private currentPitch = -0.14;
  private targetYaw = 0;
  private currentYaw = 0;
  private panAnimationActive = false;
  private readonly heldKeys = new Set<string>();
  private draggingLook = false;
  private lastDragX = 0;
  private lastDragY = 0;

  // Resilient Web Speech Recognition for saying "Hands!"
  private nativeSpeech: SpeechRecognition | null = null;
  private micDesired = false;
  private micListening = false;
  private micStatus: MicStatus = 'off';
  private micRestartTimer: number | null = null;
  private micRetryCount = 0;
  private lastVoiceTriggerMs = 0;
  private elapsed = 0;
  private sessionActive = false;
  private gestureCooldown = 0;

  // Bound event listeners for clean disposal
  private readonly boundKeyDown = (e: KeyboardEvent) => this.handleKeyDown(e);
  private readonly boundKeyUp = (e: KeyboardEvent) => this.handleKeyUp(e);
  private readonly onPointerDownLook = (e: PointerEvent) => this.handlePointerDownLook(e);
  private readonly onPointerMoveLook = (e: PointerEvent) => this.handlePointerMoveLook(e);
  private readonly onPointerUpLook = () => {
    this.draggingLook = false;
  };
  private readonly onWindowBlur = () => {
    this.heldKeys.clear();
    this.draggingLook = false;
  };
  private readonly onGestureStart = (event: { detail?: { name?: string } }) => {
    const name = event.detail?.name;
    if (!name || this.gestureCooldown > 0) return;
    if (name === 'point') {
      this.gestureCooldown = 1.2;
      this.handleCastSpell('stir');
    } else if (name === 'spread') {
      this.gestureCooldown = 1.2;
      this.handleCastSpell('ignite');
    }
  };

  init(): void {
    const renderer = xb.core.renderer;
    const scene = xb.core.scene;
    const isSoftwareGl = detectSoftwareWebGL();

    // Configure PBR Color Pipeline & Studio Environment Reflections
    if (renderer && 'toneMapping' in renderer) {
      const webglRenderer = renderer as THREE.WebGLRenderer;
      webglRenderer.outputColorSpace = THREE.SRGBColorSpace;
      webglRenderer.toneMapping = THREE.ACESFilmicToneMapping;
      webglRenderer.toneMappingExposure = 1.12;
      webglRenderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      webglRenderer.shadowMap.enabled = !isSoftwareGl;
      webglRenderer.shadowMap.type = THREE.PCFSoftShadowMap;

      const pmrem = new THREE.PMREMGenerator(webglRenderer);
      this.envRenderTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = this.envRenderTarget.texture;
      pmrem.dispose();
    }

    // Warm candlelit twilight atmosphere & fog continuity
    scene.background = new THREE.Color(0x130e14);
    scene.fog = new THREE.FogExp2(0x130e14, 0.085);

    // 3-Point Warm/Cool Medieval Lighting Rig
    const hemi = new THREE.HemisphereLight(0x9fb8e8, 0x4b2e1e, 1.15);
    this.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffe0b2, 1.85);
    keyLight.position.set(1.8, 3.6, 1.4);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 10;
    keyLight.shadow.camera.left = -3;
    keyLight.shadow.camera.right = 3;
    keyLight.shadow.camera.top = 3;
    keyLight.shadow.camera.bottom = -3;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.add(keyLight);

    // Warm Hearth Fire Point Light (illuminates stone cooktop & ingredients from below)
    this.hearthPointLight = new THREE.PointLight(0xff842b, 3.2, 5.5, 1.8);
    this.hearthPointLight.position.set(0, 0.72, -0.82);
    this.add(this.hearthPointLight);

    // Chandelier Overhead Warm Fill (highlights ceiling rafters & copper pots when looking up!)
    const chandelierLight = new THREE.PointLight(0xffcb80, 1.55, 6.2, 1.8);
    chandelierLight.position.set(0, 2.75, -0.82);
    this.add(chandelierLight);

    // Cool moonlight rim from the gothic window
    const moonRim = new THREE.PointLight(0x6e98ff, 1.3, 5.0, 2);
    moonRim.position.set(-1.95, 2.25, -2.0);
    this.add(moonRim);

    // Build Medieval Kitchen & Stone Cooktop
    const maxAniso =
      renderer && 'capabilities' in renderer
        ? (renderer as THREE.WebGLRenderer).capabilities.getMaxAnisotropy()
        : 4;
    this.kitchen = buildMedievalKitchen(maxAniso);
    this.add(this.kitchen.group);

    // Build 5 Base Whimsical Ingredients + 2 Rare Unlockable Ingredients on the Stone Cooktop
    for (const def of ALL_INGREDIENTS) {
      const pos = INGREDIENT_POSITIONS[def.id];
      const actor = new WhimsicalIngredientActor(def, pos, (id) => this.handleSelectIngredient(id));
      this.ingredientActors.set(def.id, actor);
      this.add(actor);
    }

    // Build Pooled Magical Particle System
    this.add(this.particles.mesh);

    // Build Medieval Waiter (Sir Barnaby)
    this.waiter = new WaiterCharacter(
      this.kitchen.waiterSpawnPos,
      this.kitchen.waiterStopPos,
      {
        onArrivedAtPass: () => this.handleWaiterAtPass(),
        onServedComplete: () => this.handleWaiterFinishedServing(),
      },
    );
    this.add(this.waiter.group);

    // Build XR Blocks World-Space Spatial UI Cards
    this.buildSpatialUI();

    // Build Accessible 2D Medieval HUD Overlay & Grimoire Modal
    this.hud = new HudOverlay({
      onSelectIngredient: (id) => this.handleSelectIngredient(id),
      onCastSpell: (spell) => this.handleCastSpell(spell),
      onBrew: () => this.handleBrew(),
      onClear: () => this.handleClearCauldron(),
      onCallWaiter: () => this.handleCallWaiter('button'),
      onToggleGuide: (open) => this.toggleGuide(open),
      onPanPitch: (delta) => this.panPitch(delta),
      onResetView: () => this.resetView(),
      onToggleMic: () => this.toggleVoiceListening(),
      onToggleMute: () => this.toggleMute(),
    });

    // Attach Hand Gesture listeners
    xb.core.gestureRecognition?.addEventListener('gesturestart', this.onGestureStart);

    // Attach desktop look-around & keyboard controls
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('pointerdown', this.onPointerDownLook);
    window.addEventListener('pointermove', this.onPointerMoveLook);
    window.addEventListener('pointerup', this.onPointerUpLook);
    window.addEventListener('blur', this.onWindowBlur);

    this.syncUI();
  }

  private buildSpatialUI(): void {
    // 1. Left-flank Floating Spatial Alchemy Deck (World-space UICard)
    this.craftOrderText = new xb.UIText({
      text: 'Order: Lady Isolde\nAstral Mooncap Bisque',
      style: {
        fontSize: 16,
        lineHeight: 1.3,
        color: '#f5d08a',
        textAlign: 'center',
        whiteSpace: 'pre-line',
      },
    });

    this.craftCauldronText = new xb.UIText({
      text: 'Cauldron: Empty (0/3)\nPotency: 100% · Warm',
      style: {
        fontSize: 16,
        lineHeight: 1.35,
        color: '#f4ece1',
        textAlign: 'center',
        whiteSpace: 'pre-line',
        padding: 10,
        backgroundColor: 'rgba(20, 14, 12, 0.72)',
        borderRadius: 12,
        width: '100%',
      },
    });

    this.craftStatusText = new xb.UIText({
      text: 'Pinch ingredients on the stone cooktop.',
      style: {
        fontSize: 14,
        lineHeight: 1.3,
        color: '#d6c5b3',
        textAlign: 'center',
      },
    });

    const darkBtnStyle = {
      flexGrow: 1,
      backgroundColor: '#3a291f',
      color: '#fae8c8',
      borderColor: '#b9893d',
      borderWidth: 1.5,
      ':hover': { backgroundColor: '#543b2a' },
    };

    const goldBtnStyle = {
      width: '100%' as const,
      backgroundColor: '#c88d2e',
      color: '#1a110b',
      borderColor: '#f5d388',
      borderWidth: 1.5,
      ':hover': { backgroundColor: '#dfa13c' },
    };

    this.spatialBrewBtn = new xb.UIButton({
      label: 'Brew Dish',
      icon: 'science',
      style: {
        ...darkBtnStyle,
        backgroundColor: '#b87e28',
        color: '#1a110b',
        ':hover': { backgroundColor: '#d19234' },
      },
      onClick: () => this.handleBrew(),
    });

    this.spatialWaiterBtn = new xb.UIButton({
      label: 'Say "Hands!"',
      icon: 'room_service',
      style: {
        ...darkBtnStyle,
        backgroundColor: '#7c212e',
        color: '#fff4eb',
        borderColor: '#e2909b',
        ':hover': { backgroundColor: '#9b2b3b' },
      },
      onClick: () => this.handleCallWaiter('spatial'),
    });

    this.spatialGuideBtn = new xb.UIButton({
      label: 'Grimoire Guide',
      icon: 'menu_book',
      style: goldBtnStyle,
      onClick: () => this.toggleGuide(),
    });

    this.craftCard = new xb.UICard({
      size: { width: 0.62, height: 'auto' },
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        gap: 10,
        padding: 16,
        backgroundColor: 'rgba(24, 17, 14, 0.94)',
        borderRadius: 18,
      },
      children: [
        new xb.UIText({
          text: "ALCHEMIST'S HEARTH",
          style: { fontSize: 22, fontWeight: 'bold', color: '#f7d68d', textAlign: 'center' },
        }),
        this.craftOrderText,
        this.craftCauldronText,
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 8 },
          children: [
            new xb.UIButton({
              label: 'Ignis',
              style: darkBtnStyle,
              onClick: () => this.handleCastSpell('ignite'),
            }),
            new xb.UIButton({
              label: 'Swirl',
              style: darkBtnStyle,
              onClick: () => this.handleCastSpell('stir'),
            }),
            new xb.UIButton({
              label: 'Glaze',
              style: darkBtnStyle,
              onClick: () => this.handleCastSpell('enchant'),
            }),
          ],
        }),
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 8 },
          children: [this.spatialBrewBtn, this.spatialWaiterBtn],
        }),
        this.spatialGuideBtn,
        this.craftStatusText,
      ],
    });
    this.craftCard.name = 'Alchemy Craft Card';
    this.craftCard.position.set(-1.05, 1.56, -1.06);
    this.craftCard.rotation.y = 0.42;
    this.add(this.craftCard);

    // 2. Expandable World-Space Grimoire Instructions Card (Opened behind clickable button!)
    this.guideRareText = new xb.UIText({
      text: '• Phoenix Feather Spice [LOCKED]: Brew 2 dishes OR cast Ignis + Ember Pepper.\n• Celestial Dewdrop [LOCKED]: Say "Hands!" to serve 1 dish OR reach 180 Crowns.',
      style: {
        fontSize: 15,
        lineHeight: 1.4,
        color: '#fde68a',
        whiteSpace: 'pre-line',
      },
    });

    const guideScroll = new xb.UIScrollView({
      ariaLabel: 'Grimoire Cooking Guide',
      style: { flexGrow: 1, flexBasis: 0, minHeight: 220, gap: 12 },
      children: [
        new xb.UIText({
          text: 'GESTURE COOKING & "HANDS!"\nPoint, pinch, or touch any of the 5 whimsical ingredients on the stone cooktop to add 2–3 to the cauldron. Tilt your VR headset up/down to admire the chandelier & hearth. Say "Hands" aloud to summon Sir Barnaby the Waiter!',
          style: { fontSize: 15, lineHeight: 1.38, color: '#f4ece1', whiteSpace: 'pre-line' },
        }),
        new xb.UIText({
          text: 'MASTERING SPELL-BASED COOKING\n• Ignis Hearth (Spread hand): Raises fire to Simmer (+15%) and Dragonfire (+35%).\n• Arcane Swirl (Point hand): Stacks 3× swirl resonance (+18% each).\n• Rune Glaze: Illuminates cooktop runes (+30% potency).',
          style: { fontSize: 15, lineHeight: 1.38, color: '#bae6fd', whiteSpace: 'pre-line' },
        }),
        new xb.UIText({
          text: 'UNLOCKING RARE INGREDIENTS',
          style: { fontSize: 17, fontWeight: 'bold', color: '#f7d68d' },
        }),
        this.guideRareText,
      ],
    });

    this.guideCard = new xb.UICard({
      size: { width: 0.62, height: 0.64 },
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        gap: 12,
        padding: 18,
        backgroundColor: 'rgba(26, 19, 15, 0.94)',
        borderRadius: 18,
      },
      children: [
        new xb.UIText({
          text: "ALCHEMIST'S GRIMOIRE",
          style: { fontSize: 22, fontWeight: 'bold', color: '#f7d68d', textAlign: 'center' },
        }),
        guideScroll,
        new xb.UIButton({
          label: 'Close Guide',
          icon: 'close',
          style: { width: '100%' },
          onClick: () => this.toggleGuide(false),
        }),
      ],
    });
    this.guideCard.name = 'Grimoire Instructions Card';
    this.guideCard.position.set(1.02, 1.58, -1.04);
    this.guideCard.rotation.y = -0.4;
    this.guideCard.visible = false;
    this.add(this.guideCard);
  }

  onSimulatorStarted(): void {
    this.enterActiveSession();
  }

  onXRSessionStarted(): void {
    this.enterActiveSession();
  }

  private enterActiveSession(): void {
    this.sessionActive = true;
    document.body.dataset.state = 'playing';
    this.hud.setVisible(true);

    // Position the camera cleanly in front of the stone cooktop on simulator start
    const camera = xb.core.camera;
    if (camera && !xb.core.renderer?.xr?.isPresenting) {
      camera.position.set(0, 1.56, 0.25);
      camera.rotation.order = 'YXZ';
      this.targetPitch = -0.14;
      this.currentPitch = -0.14;
      this.targetYaw = 0;
      this.currentYaw = 0;
      camera.rotation.set(this.currentPitch, this.currentYaw, 0);
    }

    // Attempt continuous speech listening gently (gracefully skips if browser denies mic)
    void this.startVoiceListening(true);
    this.syncUI();
  }

  private handleSelectIngredient(id: IngredientId): void {
    this.hud.clearTransientStatus();
    const res = this.engine.selectIngredient(id);
    const def = getIngredientById(id);
    if (res.ok) {
      this.sound.playIngredientPick(def.cooktopSlot);
      this.particles.emitBurst(INGREDIENT_POSITIONS[id], def.glowHex, 12, 0.42);
      this.particles.emitBurst(this.kitchen.cauldronWorldPos, def.colorHex, 10, 0.35);
    }
    this.syncUI();
  }

  private handleCastSpell(spell: SpellId): void {
    this.engine.castSpell(spell);
    this.sound.playSpell(spell);
    const burstColor =
      spell === 'ignite' ? 0xff7b00 : spell === 'stir' ? 0x60d5ff : 0xfde047;
    this.particles.emitBurst(this.kitchen.cauldronWorldPos, burstColor, 22, 0.72);
    this.syncUI();
  }

  private handleBrew(): void {
    this.hud.clearTransientStatus();
    const res = this.engine.brew();
    if (!res.ok || !res.dish) {
      this.syncUI();
      return;
    }

    this.sound.playBrewComplete(res.dish.isRare);
    this.particles.emitBurst(this.kitchen.cauldronWorldPos, res.dish.accentColor, 28, 0.85);
    this.particles.emitBurst(this.kitchen.servingPassPos, res.dish.dishColor, 20, 0.55);

    // Remove previous dish if any and materialize freshly plated 3D dish on stone serving pass
    this.clearPassDishMesh();
    this.platedDishMesh = buildPlatedDishMesh(res.dish);
    this.platedDishMesh.position.copy(this.kitchen.servingPassPos);
    this.add(this.platedDishMesh);

    const snap = this.engine.getSnapshot();
    if (snap.recentlyUnlocked.length > 0) {
      this.sound.playUnlockRare();
      for (const rareId of snap.recentlyUnlocked) {
        this.particles.emitBurst(INGREDIENT_POSITIONS[rareId], 0xffe66d, 26, 0.75);
      }
    }

    this.syncUI();
  }

  private handleClearCauldron(): void {
    this.hud.clearTransientStatus();
    this.engine.clearCauldron();
    this.syncUI();
  }

  private handleCallWaiter(source: 'voice' | 'button' | 'spatial' | 'key', heardPhrase?: string): void {
    if (this.waiter.isBusy()) {
      this.showStatusBanner('Sir Barnaby is already hurrying to the serving pass!');
      return;
    }
    this.sound.playWaiterBell();
    this.waiter.summon();
    this.particles.emitBurst(this.kitchen.servingPassPos, 0xffd166, 12, 0.35);

    const hasDish = Boolean(this.engine.getSnapshot().readyDish);
    const prefix =
      source === 'voice' && heardPhrase ? `Heard "${heardPhrase}" — ` : 'Chef called "Hands!" — ';
    if (hasDish) {
      this.showStatusBanner(`${prefix}Sir Barnaby is coming to serve your dish!`);
      this.speakTavernLine('Hands! Right away, Chef!');
    } else {
      this.showStatusBanner(`${prefix}Sir Barnaby is checking the pass (brew a dish first!).`);
      this.speakTavernLine('Coming, Chef! Checking the serving pass.');
    }
    this.syncUI();
  }

  private handleWaiterAtPass(): { hasDish: boolean; dishMesh: THREE.Group | null } {
    const snap = this.engine.getSnapshot();
    if (!snap.readyDish) {
      this.showStatusBanner('Sir Barnaby: "The serving pass is empty, Chef — brew 2–3 ingredients first!"');
      this.speakTavernLine('The pass is empty, Chef. Brew a dish first!');
      this.syncUI();
      return { hasDish: false, dishMesh: null };
    }

    const mesh = this.platedDishMesh;
    if (mesh) {
      this.remove(mesh);
      this.platedDishMesh = null;
    }

    const res = this.engine.serveReadyDish();
    if (res.ok) {
      this.hud.clearTransientStatus();
      this.sound.playWaiterServe();
      this.particles.emitBurst(this.kitchen.servingPassPos, 0xffe66d, 24, 0.65);
      const nextSnap = this.engine.getSnapshot();
      if (nextSnap.recentlyUnlocked.length > 0) {
        this.sound.playUnlockRare();
        for (const rareId of nextSnap.recentlyUnlocked) {
          this.particles.emitBurst(INGREDIENT_POSITIONS[rareId], 0x72efdd, 28, 0.8);
        }
      }
      this.speakTavernLine(
        res.matchedOrder
          ? `Splendid ${res.dish?.name}! The patron shall be overjoyed!`
          : `Serving ${res.dish?.name} to the banquet hall!`,
      );
    }

    this.syncUI();
    return { hasDish: true, dishMesh: mesh };
  }

  private handleWaiterFinishedServing(): void {
    this.syncUI();
  }

  private clearPassDishMesh(): void {
    if (this.platedDishMesh) {
      this.remove(this.platedDishMesh);
      this.platedDishMesh = null;
    }
  }

  private toggleGuide(explicitOpen?: boolean): void {
    const next = explicitOpen !== undefined ? explicitOpen : !this.hud.isGuideOpen();
    this.hud.setGuideOpen(next);
    this.guideCard.visible = next;
    this.syncUI();
  }

  private panPitch(deltaRad: number): void {
    const camera = xb.core.camera;
    if (camera && !this.panAnimationActive) {
      this.currentPitch = camera.rotation.x;
      this.targetPitch = camera.rotation.x;
      this.currentYaw = camera.rotation.y;
      this.targetYaw = camera.rotation.y;
    }
    this.targetPitch = clampPitchAngle(this.targetPitch + deltaRad);
    this.panAnimationActive = true;
  }

  private resetView(): void {
    const camera = xb.core.camera;
    if (camera) {
      this.currentPitch = camera.rotation.x;
      this.currentYaw = camera.rotation.y;
    }
    this.targetPitch = -0.14;
    this.targetYaw = 0;
    this.panAnimationActive = true;
  }

  private toggleMute(): void {
    const next = !this.sound.isMuted();
    this.sound.setMuted(next);
    this.hud.setMuted(next);
  }

  private showStatusBanner(message: string, durationMs = 4500): void {
    this.hud.setTransientStatus(message, durationMs);
    if (this.craftStatusText) {
      this.craftStatusText.text = message;
    }
  }

  private setMicUiState(status: MicStatus, detail?: string): void {
    this.micStatus = status;
    this.hud.setMicStatus(status, detail);
  }

  private clearMicRestartTimer(): void {
    if (this.micRestartTimer !== null) {
      window.clearTimeout(this.micRestartTimer);
      this.micRestartTimer = null;
    }
  }

  private detachNativeSpeech(): void {
    const old = this.nativeSpeech;
    this.nativeSpeech = null;
    if (!old) return;
    old.onstart = null;
    old.onresult = null;
    old.onerror = null;
    old.onend = null;
    try {
      old.abort();
    } catch {
      try {
        old.stop();
      } catch {
        // ignore
      }
    }
  }

  private toggleVoiceListening(): void {
    if (this.micDesired || this.micListening) {
      this.stopVoiceListening();
      this.showStatusBanner('Voice listening paused. Press H or click Say "Hands!" anytime.', 3000);
    } else {
      void this.startVoiceListening(false);
    }
  }

  private async startVoiceListening(silentIfUnavailable: boolean): Promise<void> {
    if (this.micDesired && (this.micListening || this.micRestartTimer !== null)) return;

    const SpeechApi = getSpeechRecognitionCtor();
    if (!SpeechApi) {
      this.micDesired = false;
      this.micListening = false;
      this.setMicUiState(
        'unsupported',
        'Voice recognition unsupported in this browser — click Say "Hands!" or press H.',
      );
      if (!silentIfUnavailable) {
        this.showStatusBanner(
          'Voice recognition is unsupported in this browser — click Say "Hands!" or press H.',
        );
      }
      return;
    }

    this.micDesired = true;
    this.micRetryCount = 0;
    this.setMicUiState('starting', 'Connecting microphone for "Hands" command…');

    // On an explicit user click, prompt for microphone permission via getUserMedia
    // first so browsers reliably surface the permission prompt even inside iframes.
    if (!silentIfUnavailable && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        for (const track of stream.getTracks()) {
          track.stop();
        }
      } catch {
        this.micDesired = false;
        this.micListening = false;
        this.setMicUiState(
          'blocked',
          'Microphone permission denied. Allow mic access or click Say "Hands!" / press H.',
        );
        this.showStatusBanner(
          'Microphone blocked — allow mic access in your browser, or press H / click Say "Hands!".',
          5500,
        );
        return;
      }
    }

    if (!this.micDesired || !this.sessionActive) return;
    this.launchSpeechSession(SpeechApi, silentIfUnavailable);
  }

  private launchSpeechSession(SpeechApi: SpeechRecognitionCtor, silentIfUnavailable: boolean): void {
    this.clearMicRestartTimer();
    this.detachNativeSpeech();
    if (!this.micDesired || !this.sessionActive) return;

    try {
      const rec = new SpeechApi();
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 3;
      rec.lang = 'en-US';

      rec.onstart = () => {
        if (this.nativeSpeech !== rec) return;
        this.micListening = true;
        this.micRetryCount = 0;
        this.setMicUiState(
          'listening',
          'Listening! Say "Hands" aloud to summon Sir Barnaby (or say Ignis / Swirl / Glaze).',
        );
        if (!silentIfUnavailable) {
          this.showStatusBanner('Microphone active — say "Hands" aloud to summon Sir Barnaby!', 3500);
        }
      };

      rec.onresult = (ev: SpeechRecognitionEvent) => {
        if (this.nativeSpeech !== rec) return;
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const result = ev.results[i];
          if (!result) continue;
          for (let j = 0; j < result.length; j++) {
            const transcript = result[j]?.transcript ?? '';
            if (this.processVoiceTranscript(transcript)) {
              break;
            }
          }
        }
      };

      rec.onerror = (ev: SpeechRecognitionErrorEvent) => {
        if (this.nativeSpeech !== rec) return;
        const err = ev.error;

        // Silence timeouts ('no-speech') and brief interruptions ('aborted') are
        // normal while cooking — keep micDesired=true so onend auto-restarts!
        if (err === 'no-speech' || err === 'aborted') {
          return;
        }

        if (err === 'not-allowed' || err === 'service-not-allowed' || err === 'audio-capture') {
          this.micDesired = false;
          this.micListening = false;
          this.clearMicRestartTimer();
          this.setMicUiState(
            'blocked',
            'Microphone blocked or unavailable. Click to retry, or press H / click Say "Hands!".',
          );
          if (!silentIfUnavailable) {
            this.showStatusBanner(
              'Microphone blocked — allow mic permission to say "Hands", or press H.',
              5500,
            );
          }
          return;
        }

        if (err === 'network') {
          this.micListening = false;
          this.micRetryCount += 1;
          if (this.micRetryCount > 3) {
            this.micDesired = false;
            this.clearMicRestartTimer();
            this.setMicUiState(
              'blocked',
              'Speech service network error. Click to retry, or press H.',
            );
            if (!silentIfUnavailable) {
              this.showStatusBanner(
                'Voice service unreachable — click Voice to retry, or press H / click Say "Hands!".',
                5000,
              );
            }
          }
        }
      };

      rec.onend = () => {
        if (this.nativeSpeech !== rec) return;
        this.micListening = false;
        if (this.micDesired && this.sessionActive) {
          const delayMs = this.micRetryCount > 0 ? 1200 : 250;
          this.micRestartTimer = window.setTimeout(() => {
            this.micRestartTimer = null;
            this.launchSpeechSession(SpeechApi, true);
          }, delayMs);
        } else if (this.micStatus === 'listening' || this.micStatus === 'starting') {
          this.setMicUiState('off', 'Click to listen for "Hands" voice command');
        }
      };

      this.nativeSpeech = rec;
      rec.start();
    } catch {
      this.micDesired = false;
      this.micListening = false;
      this.setMicUiState(
        'blocked',
        'Could not start microphone. Click to retry, or press H / click Say "Hands!".',
      );
      if (!silentIfUnavailable) {
        this.showStatusBanner('Could not start voice listener — press H or click Say "Hands!".');
      }
    }
  }

  private stopVoiceListening(): void {
    this.micDesired = false;
    this.micListening = false;
    this.clearMicRestartTimer();
    this.detachNativeSpeech();
    this.setMicUiState('off', 'Click to listen for "Hands" voice command');
  }

  private processVoiceTranscript(transcript: string): boolean {
    const cmd = parseVoiceCommand(transcript);
    if (!cmd) return false;

    const now = performance.now();
    if (now - this.lastVoiceTriggerMs < 1500) {
      return true;
    }
    this.lastVoiceTriggerMs = now;

    const cleanPhrase = transcript.trim();
    if (cmd === 'call_waiter') {
      this.handleCallWaiter('voice', cleanPhrase);
    } else if (cmd === 'cast_ignite') {
      this.showStatusBanner(`Heard "${cleanPhrase}" — Casting Ignis Hearth!`, 3000);
      this.handleCastSpell('ignite');
    } else if (cmd === 'cast_stir') {
      this.showStatusBanner(`Heard "${cleanPhrase}" — Casting Arcane Swirl!`, 3000);
      this.handleCastSpell('stir');
    } else if (cmd === 'cast_enchant') {
      this.showStatusBanner(`Heard "${cleanPhrase}" — Casting Rune Glaze!`, 3000);
      this.handleCastSpell('enchant');
    }
    return true;
  }

  private speakTavernLine(text: string): void {
    if (this.sound.isMuted()) return;
    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      return;
    }
    try {
      const synth = window.speechSynthesis;
      const voices = synth.getVoices();
      if (voices.length === 0) return;

      // Cleanly replace any in-flight line so back-to-back waiter dialogue never rejects
      if (synth.speaking || synth.pending) {
        synth.cancel();
      }

      const utterance = new SpeechSynthesisUtterance(text);
      const voice =
        voices.find((v) => v.lang.toLowerCase().startsWith('en') && v.name.includes('Google')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en'));
      if (voice) {
        utterance.voice = voice;
      }
      utterance.lang = 'en-US';
      utterance.pitch = 1.0;
      utterance.rate = 1.05;
      utterance.volume = 0.85;
      utterance.onerror = () => {
        // Ignore browser interruption or autoplay-policy speech errors silently
      };
      synth.speak(utterance);
    } catch {
      // Ignore if speech synthesis is unavailable
    }
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.sessionActive) return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }

    this.heldKeys.add(event.code);

    if (event.code === 'ArrowUp' || event.code === 'ArrowDown' || event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
      event.preventDefault();
    } else if (event.code === 'KeyH' && !event.repeat) {
      this.handleCallWaiter('key');
    } else if (event.code === 'KeyG' && !event.repeat) {
      this.toggleGuide();
    } else if (event.code === 'KeyM' && !event.repeat) {
      this.toggleMute();
    } else if (event.code === 'Escape' && this.hud.isGuideOpen()) {
      this.toggleGuide(false);
    }
  }

  private handleKeyUp(event: KeyboardEvent): void {
    this.heldKeys.delete(event.code);
  }

  private handlePointerDownLook(event: PointerEvent): void {
    if (!this.sessionActive) return;
    // Shift+left-drag pans vision without conflicting with XR Blocks Simulator Hands/User controls
    if (event.button === 0 && event.shiftKey) {
      const camera = xb.core.camera;
      if (camera) {
        this.currentPitch = camera.rotation.x;
        this.targetPitch = camera.rotation.x;
        this.currentYaw = camera.rotation.y;
        this.targetYaw = camera.rotation.y;
      }
      this.draggingLook = true;
      this.lastDragX = event.clientX;
      this.lastDragY = event.clientY;
    }
  }

  private handlePointerMoveLook(event: PointerEvent): void {
    if (!this.draggingLook) return;
    const dx = event.clientX - this.lastDragX;
    const dy = event.clientY - this.lastDragY;
    this.lastDragX = event.clientX;
    this.lastDragY = event.clientY;

    this.targetYaw = THREE.MathUtils.clamp(this.targetYaw - dx * 0.0045, -1.35, 1.35);
    this.targetPitch = clampPitchAngle(this.targetPitch - dy * 0.0045);
  }

  private syncUI(): void {
    const snap = this.engine.getSnapshot();
    const waiterBusy = this.waiter.isBusy();

    // Update 3D ingredient actor states
    for (const [id, actor] of this.ingredientActors.entries()) {
      actor.setUnlocked(this.engine.isIngredientUnlocked(id));
      actor.setSelected(snap.selectedIngredients.includes(id));
    }

    // Update Spatial UICard text & button states
    const orderRecipe = getRecipeById(snap.currentOrder.desiredRecipeId);
    this.craftOrderText.text = `Order: ${snap.currentOrder.patronName}\n${orderRecipe?.name ?? 'Royal Feast'} (+${snap.currentOrder.bonusCrowns})`;

    const ingNames = snap.selectedIngredients.length
      ? snap.selectedIngredients.map((id) => getIngredientById(id).shortName).join(' + ')
      : 'Empty';
    this.craftCauldronText.text = `Cauldron: ${ingNames} (${snap.selectedIngredients.length}/3)\nPotency: ${snap.potency}% · ${snap.heatLevel.toUpperCase()}`;
    this.craftStatusText.text = snap.lastEventMessage;
    this.spatialBrewBtn.disabled = snap.selectedIngredients.length < 2 || Boolean(snap.readyDish);
    this.spatialWaiterBtn.disabled = waiterBusy;

    const phoenixStatus = snap.unlockedRare.includes('phoenix_spice') ? 'UNLOCKED' : 'LOCKED';
    const dewStatus = snap.unlockedRare.includes('celestial_dew') ? 'UNLOCKED' : 'LOCKED';
    this.guideRareText.text =
      `• Phoenix Feather Spice [${phoenixStatus}]: Brew 2 dishes OR cast Ignis + Ember Pepper.\n` +
      `• Celestial Dewdrop [${dewStatus}]: Say "Hands!" to serve 1 dish OR earn 180 Crowns.`;

    // Update 2D medieval HUD
    this.hud.renderState(snap, waiterBusy);

    // Expose live observable telemetry attributes on document.body for verification
    document.body.dataset.crowns = String(snap.crowns);
    document.body.dataset.served = String(snap.dishesServed);
    document.body.dataset.selected = snap.selectedIngredients.join(',');
    document.body.dataset.dish = snap.readyDish ? snap.readyDish.name : '';
    document.body.dataset.waiter = this.waiter.getState();
    document.body.dataset.unlockedRare = snap.unlockedRare.join(',');
  }

  update(): void {
    const dt = Math.min(xb.getDeltaTime() || 0.016, 0.05);
    this.elapsed += dt;
    if (this.gestureCooldown > 0) {
      this.gestureCooldown = Math.max(0, this.gestureCooldown - dt);
    }

    // Smooth vertical & horizontal vision panning in desktop simulator
    // Only drives camera rotation while a pan input or Look ↑/↓ animation is active so
    // XR Blocks Simulator's native User/Hands camera controls are never overwritten.
    const isPresentingXR = Boolean(xb.core.renderer?.xr?.isPresenting);
    if (this.sessionActive && !isPresentingXR) {
      const camera = xb.core.camera;
      const pitchSpeed = 1.15;
      const yawSpeed = 1.25;
      const keyPanning =
        this.heldKeys.has('ArrowUp') ||
        this.heldKeys.has('KeyR') ||
        this.heldKeys.has('ArrowDown') ||
        this.heldKeys.has('KeyF') ||
        this.heldKeys.has('ArrowLeft') ||
        this.heldKeys.has('ArrowRight');

      if (keyPanning && camera && !this.panAnimationActive && !this.draggingLook) {
        this.currentPitch = camera.rotation.x;
        this.targetPitch = camera.rotation.x;
        this.currentYaw = camera.rotation.y;
        this.targetYaw = camera.rotation.y;
      }

      if (this.heldKeys.has('ArrowUp') || this.heldKeys.has('KeyR')) {
        this.targetPitch = clampPitchAngle(this.targetPitch + pitchSpeed * dt);
        this.panAnimationActive = true;
      }
      if (this.heldKeys.has('ArrowDown') || this.heldKeys.has('KeyF')) {
        this.targetPitch = clampPitchAngle(this.targetPitch - pitchSpeed * dt);
        this.panAnimationActive = true;
      }
      if (this.heldKeys.has('ArrowLeft')) {
        this.targetYaw = THREE.MathUtils.clamp(this.targetYaw + yawSpeed * dt, -1.4, 1.4);
        this.panAnimationActive = true;
      }
      if (this.heldKeys.has('ArrowRight')) {
        this.targetYaw = THREE.MathUtils.clamp(this.targetYaw - yawSpeed * dt, -1.4, 1.4);
        this.panAnimationActive = true;
      }

      if (keyPanning || this.draggingLook || this.panAnimationActive) {
        this.currentPitch = THREE.MathUtils.damp(this.currentPitch, this.targetPitch, 9, dt);
        this.currentYaw = THREE.MathUtils.damp(this.currentYaw, this.targetYaw, 9, dt);

        if (
          !keyPanning &&
          !this.draggingLook &&
          Math.abs(this.currentPitch - this.targetPitch) < 0.002 &&
          Math.abs(this.currentYaw - this.targetYaw) < 0.002
        ) {
          this.currentPitch = this.targetPitch;
          this.currentYaw = this.targetYaw;
          this.panAnimationActive = false;
        }

        if (camera) {
          camera.rotation.order = 'YXZ';
          camera.rotation.x = this.currentPitch;
          camera.rotation.y = this.currentYaw;
        }
      } else if (camera) {
        this.currentPitch = camera.rotation.x;
        this.targetPitch = camera.rotation.x;
        this.currentYaw = camera.rotation.y;
        this.targetYaw = camera.rotation.y;
      }

      const pitchDeg = THREE.MathUtils.radToDeg(this.currentPitch);
      this.hud.setPitchDegrees(pitchDeg);
      document.body.dataset.pitch = this.currentPitch.toFixed(2);
    }

    // Compute blended cauldron liquid color from selected ingredients
    const snap = this.engine.getSnapshot();
    if (snap.selectedIngredients.length === 0) {
      _targetLiquidColor.set(0x3b82f6);
    } else {
      _targetLiquidColor.set(0x000000);
      for (const id of snap.selectedIngredients) {
        _tempColor.set(getIngredientById(id).colorHex);
        _targetLiquidColor.add(_tempColor);
      }
      _targetLiquidColor.multiplyScalar(1 / snap.selectedIngredients.length);
    }

    // Update medieval kitchen animations (hearth embers, cauldron liquid, ladle, chandelier)
    this.kitchen.update(dt, this.elapsed, {
      heatLevel: snap.heatLevel,
      stirSpeed: snap.stirStacks,
      enchanted: snap.activeSpells.includes('enchant'),
      liquidColor: _targetLiquidColor,
    });

    // Warm hearth light subtle firelight flicker
    const baseIntensity =
      snap.heatLevel === 'dragonfire' ? 4.4 : snap.heatLevel === 'simmer' ? 3.6 : 2.9;
    this.hearthPointLight.intensity = baseIntensity + Math.sin(this.elapsed * 8.4) * 0.35;

    // Update whimsical ingredient actors
    for (const actor of this.ingredientActors.values()) {
      actor.updateActor(dt, this.elapsed);
    }

    // Gentle hover rotation on freshly plated dish on the stone serving pass
    if (this.platedDishMesh) {
      this.platedDishMesh.rotation.y += dt * 0.55;
    }

    // Update Sir Barnaby the Waiter
    this.waiter.update(dt);

    // Update pooled magical particles
    this.particles.update(
      dt,
      this.kitchen.cauldronWorldPos,
      _targetLiquidColor,
      this.platedDishMesh ? this.kitchen.servingPassPos : undefined,
    );
  }

  dispose(): void {
    this.stopVoiceListening();
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('pointerdown', this.onPointerDownLook);
    window.removeEventListener('pointermove', this.onPointerMoveLook);
    window.removeEventListener('pointerup', this.onPointerUpLook);
    window.removeEventListener('blur', this.onWindowBlur);
    xb.core.gestureRecognition?.removeEventListener('gesturestart', this.onGestureStart);

    this.kitchen?.dispose();
    this.waiter?.dispose();
    this.particles.dispose();
    for (const actor of this.ingredientActors.values()) {
      actor.dispose();
    }
    this.envRenderTarget?.dispose();
    this.hud?.dispose();
    this.sound.dispose();
  }
}
