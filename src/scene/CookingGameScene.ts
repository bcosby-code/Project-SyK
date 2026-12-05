import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as xb from 'xrblocks';
import { SoundEngine } from '../audio/soundEngine';
import {
  VoiceHandsListener,
  type VoiceCommandType,
  type VoiceEngineMode,
  type VoiceStatus,
} from '../audio/voiceHandsListener';
import {
  ALL_INGREDIENTS,
  CookingEngine,
  VR_GESTURE_SCHEMATIC,
  buildOrderDirections,
  clampPitchAngle,
  getIngredientById,
  getRecipeById,
  type IngredientId,
  type PinchStationId,
  type SpellId,
  type VRGestureId,
} from '../game/cookingEngine';
import { HudOverlay } from '../ui/HudOverlay';
import { HandGestureTutorial } from '../xr/HandGestureTutorial';
import { RealHandTracker, type HandTrackingStatus } from '../xr/RealHandTracker';
import type { HandSide } from '../xr/handGestureClassifier';
import { WhimsicalIngredientActor, buildPlatedDishMesh } from './IngredientBuilder';
import { MagicParticles } from './MagicParticles';
import { buildMedievalKitchen, type KitchenHandles } from './MedievalKitchen';
import { PinchStationActor, type PinchStationConfig } from './PinchStationActor';
import { WaiterCharacter } from './WaiterCharacter';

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

const PINCH_STATION_CONFIGS: readonly PinchStationConfig[] = [
  {
    id: 'ignite',
    label: 'IGNIS',
    position: new THREE.Vector3(-0.46, COOKTOP_Y, -1.04),
    colorHex: '#ff6b2b',
    glowHex: '#ff9f1c',
    hitRadius: 0.1,
    hitHeight: 0.2,
  },
  {
    id: 'stir',
    label: 'SWIRL',
    position: new THREE.Vector3(-0.32, COOKTOP_Y, -1.34),
    colorHex: '#38bdf8',
    glowHex: '#7dd3fc',
    hitRadius: 0.1,
    hitHeight: 0.2,
  },
  {
    id: 'enchant',
    label: 'GLAZE',
    position: new THREE.Vector3(0.44, COOKTOP_Y, -1.04),
    colorHex: '#eab308',
    glowHex: '#fde047',
    hitRadius: 0.1,
    hitHeight: 0.2,
  },
  {
    id: 'clear',
    label: 'CLEAR',
    position: new THREE.Vector3(-0.56, COOKTOP_Y, -1.36),
    colorHex: '#ef4444',
    glowHex: '#fca5a5',
    hitRadius: 0.095,
    hitHeight: 0.19,
  },
  {
    id: 'brew',
    label: 'BREW CAULDRON',
    position: new THREE.Vector3(0.0, COOKTOP_Y, -1.13),
    colorHex: '#10b981',
    glowHex: '#6ee7b7',
    hitRadius: 0.24,
    hitHeight: 0.34,
  },
  {
    id: 'call-waiter',
    label: 'SERVICE BELL',
    position: new THREE.Vector3(0.97, COOKTOP_Y, -1.13),
    colorHex: '#d9a84e',
    glowHex: '#ffe066',
    hitRadius: 0.11,
    hitHeight: 0.16,
  },
];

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
  private readonly pinchStations = new Map<PinchStationId, PinchStationActor>();
  private readonly particles = new MagicParticles();

  private kitchen!: KitchenHandles;
  private waiter!: WaiterCharacter;
  private hud!: HudOverlay;

  private platedDishMesh: THREE.Group | null = null;
  private hearthPointLight!: THREE.PointLight;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;

  // World-Space Spatial UI (XR Blocks UICard / UIButton / UIScrollView)
  // Left-flank enlarged Order Request Directions Card (current ordered food only)
  private orderCard!: xb.UICard;
  private orderDishTitleText!: xb.UIText;
  private orderPatronText!: xb.UIText;
  private orderDirectionsText!: xb.UIText;

  // Right-flank VR Kitchen Controls & Clickable Voice Card
  private vrControlsCard!: xb.UICard;
  private vrHandsStatusText!: xb.UIText;
  private vrStatusText!: xb.UIText;
  private spatialVoiceBtn!: xb.UIButton;
  private spatialBrewBtn!: xb.UIButton;
  private spatialWaiterBtn!: xb.UIButton;
  private spatialGuideBtn!: xb.UIButton;
  private guideCard!: xb.UICard;
  private guideRareText!: xb.UIText;

  // Direct WebXR Real-Hand Registration & Pinch-Only Pipeline
  private realHandTracker!: RealHandTracker;
  private gestureTutorial!: HandGestureTutorial;
  private tutorialActive = false;
  private lastHandStatusKey = '';
  private readonly touchedTargetLatch: Record<
    HandSide,
    { kind: 'ingredient'; id: IngredientId } | { kind: 'station'; id: PinchStationId } | null
  > = {
    left: null,
    right: null,
  };
  private readonly rayToTarget = new THREE.Vector3();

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

  // Dual-tier VR + Desktop Voice Command Listener ("Hands")
  private voiceListener!: VoiceHandsListener;
  private voiceBaseLabel = 'Enable Voice "Hands"';
  private lastVoiceBarStr = '';
  private elapsed = 0;
  private sessionActive = false;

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

    // Build Pinch-Activated 3D Cooktop Runes (Ignis, Swirl, Glaze, Clear), Brew Cauldron & Service Bell
    for (const cfg of PINCH_STATION_CONFIGS) {
      const station = new PinchStationActor(cfg, (id) => this.handlePinchStation(id));
      this.pinchStations.set(cfg.id, station);
      this.add(station);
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

    // Build Direct WebXR Real-Hand Tracker & Articulated Alchemist Hands (Pinch-Only!)
    this.realHandTracker = new RealHandTracker({
      onPinchAction: (side, pinchPoint, aimOrigin, aimDir) =>
        this.handleRealHandPinch(side, pinchPoint, aimOrigin, aimDir),
      onIndexTouch: (side, tipPos) => this.handleRealHandTouch(side, tipPos),
    });
    this.add(this.realHandTracker.group);

    // Build XR Blocks World-Space Spatial UI Cards
    this.buildSpatialUI();

    // Build Pre-Game Pinch & Cooktop Schematic Tutorial
    this.gestureTutorial = new HandGestureTutorial({
      onStartGame: () => this.finishTutorialAndStartGame(),
      onPoseMatched: () => this.sound.playUnlockRare(),
    });
    this.add(this.gestureTutorial.group);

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

    // Initialize Dual-Tier Voice Listener (Web Speech API + Universal VR Mic Fallback)
    this.voiceListener = new VoiceHandsListener({
      onStatusChange: (status, detail, mode) => this.handleVoiceStatusChange(status, detail, mode),
      onCommand: (cmd, heardText, mode) => this.handleVoiceCommand(cmd, heardText, mode),
      onAudioLevel: (level) => this.handleVoiceAudioLevel(level),
    });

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
    // 1. Enlarged Left-Flank Floating Window — Streamlined Order Request Directions + VR Hand Gesture Schematic
    // Uses larger pixelSize (0.00145) + bold/heavy typography for crisp, effortless legibility in VR.
    this.orderDishTitleText = new xb.UIText({
      text: 'Astral Mooncap Bisque',
      style: {
        fontSize: 38,
        fontWeight: 'bold',
        lineHeight: 1.15,
        color: '#fff8e7',
        textAlign: 'left',
      },
    });

    this.orderPatronText = new xb.UIText({
      text: 'Lady Isolde  ·  +45 Cr Bonus',
      style: {
        fontSize: 23,
        fontWeight: 'bold',
        lineHeight: 1.25,
        color: '#f5cc78',
        textAlign: 'left',
      },
    });

    this.orderDirectionsText = new xb.UIText({
      text: '1. PINCH:  ○ Mooncap (Blue)  +  ○ Starberry (Violet)',
      style: {
        fontSize: 25,
        fontWeight: 'bold',
        lineHeight: 1.5,
        color: '#ffffff',
        textAlign: 'left',
        whiteSpace: 'pre-line',
        width: '100%',
      },
    });

    // Build compact 2-column VR Hand Gesture Schematic tiles (controllers optional!)
    const gestureTiles = VR_GESTURE_SCHEMATIC.slice(0, 6);
    const gestureRows: xb.UIPanel[] = [];
    for (let i = 0; i < gestureTiles.length; i += 2) {
      const left = gestureTiles[i];
      const right = gestureTiles[i + 1];
      const rowChildren = [left, right]
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .map(
          (item) =>
            new xb.UIPanel({
              style: {
                flexGrow: 1,
                flexBasis: 0,
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingTop: 8,
                paddingBottom: 8,
                paddingLeft: 12,
                paddingRight: 12,
                borderRadius: 10,
                backgroundColor: 'rgba(48, 34, 24, 0.92)',
                borderColor: 'rgba(217, 164, 65, 0.45)',
                borderWidth: 1.5,
              },
              children: [
                new xb.UIText({
                  text: item.pose,
                  style: {
                    fontSize: 19,
                    fontWeight: 'bold',
                    color: '#ffd166',
                    textAlign: 'left',
                  },
                }),
                new xb.UIText({
                  text: item.action,
                  style: {
                    fontSize: 19,
                    fontWeight: 'bold',
                    color: '#ffffff',
                    textAlign: 'right',
                  },
                }),
              ],
            }),
        );

      gestureRows.push(
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 10 },
          children: rowChildren,
        }),
      );
    }

    const gestureSchematicBox = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'column',
        gap: 8,
        padding: 14,
        borderRadius: 14,
        backgroundColor: 'rgba(28, 20, 15, 0.94)',
        borderColor: 'rgba(217, 164, 65, 0.55)',
        borderWidth: 1.5,
      },
      children: [
        new xb.UIText({
          text: 'VR PINCH & COOKTOP CONTROLS (NO CONTROLLERS)',
          style: {
            fontSize: 18,
            fontWeight: 'bold',
            color: '#f5cc78',
            textAlign: 'left',
          },
        }),
        ...gestureRows,
        new xb.UIText({
          text: 'SAY "HANDS" or PINCH BELL  →  Summon Sir Barnaby',
          style: {
            fontSize: 20,
            fontWeight: 'bold',
            color: '#93f5c8',
            textAlign: 'center',
            width: '100%',
          },
        }),
      ],
    });

    this.orderCard = new xb.UICard({
      size: { width: 1.06, height: 'auto' },
      pixelSize: 0.00145,
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: 12,
        padding: 22,
        backgroundColor: 'rgba(18, 12, 10, 0.97)',
        borderColor: '#e2b14c',
        borderWidth: 2.5,
        borderRadius: 20,
      },
      children: [
        new xb.UIText({
          text: 'CURRENT ORDER DIRECTIONS',
          style: {
            fontSize: 19,
            fontWeight: 'bold',
            color: '#e8b95b',
            textAlign: 'left',
          },
        }),
        this.orderDishTitleText,
        this.orderPatronText,
        new xb.UIPanel({
          style: {
            width: '100%',
            padding: 16,
            borderRadius: 14,
            backgroundColor: 'rgba(36, 25, 19, 0.94)',
            borderColor: 'rgba(226, 177, 76, 0.55)',
            borderWidth: 1.5,
          },
          children: [this.orderDirectionsText],
        }),
        gestureSchematicBox,
      ],
    });
    this.orderCard.name = 'Order Request Directions Card';
    this.orderCard.position.set(-1.04, 1.52, -1.12);
    this.orderCard.rotation.y = 0.28;
    this.add(this.orderCard);

    // 2. Right-Flank VR Kitchen Controls & Clickable Voice "Hands" Card
    const darkBtnStyle = {
      flexGrow: 1,
      backgroundColor: '#3a291f',
      color: '#fae8c8',
      borderColor: '#b9893d',
      borderWidth: 1.5,
      fontSize: 18,
      ':hover': { backgroundColor: '#543b2a' },
    };

    const goldBtnStyle = {
      width: '100%' as const,
      backgroundColor: '#c88d2e',
      color: '#1a110b',
      borderColor: '#f5d388',
      borderWidth: 1.5,
      fontSize: 18,
      ':hover': { backgroundColor: '#dfa13c' },
    };

    this.spatialVoiceBtn = new xb.UIButton({
      label: 'Enable Voice "Hands"',
      icon: 'mic',
      ariaLabel: 'Toggle Voice Recognition for Hands in VR',
      style: {
        width: '100%',
        backgroundColor: '#3a291f',
        color: '#fae8c8',
        borderColor: '#e2b561',
        borderWidth: 2,
        fontSize: 19,
        fontWeight: 'bold',
        ':hover': { backgroundColor: '#543b2a' },
      },
      onClick: () => this.toggleVoiceListening(),
    });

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

    this.vrHandsStatusText = new xb.UIText({
      text: 'HANDS: Raise bare hands in VR',
      style: {
        fontSize: 20,
        fontWeight: 'bold',
        lineHeight: 1.3,
        color: '#fde68a',
        textAlign: 'center',
        width: '100%',
      },
    });

    this.vrStatusText = new xb.UIText({
      text: 'Say "Hands" aloud or pinch Voice above.',
      style: {
        fontSize: 17,
        fontWeight: 'bold',
        lineHeight: 1.32,
        color: '#f1e4d1',
        textAlign: 'center',
        width: '100%',
      },
    });

    this.vrControlsCard = new xb.UICard({
      size: { width: 0.8, height: 'auto' },
      pixelSize: 0.00135,
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        gap: 10,
        padding: 18,
        backgroundColor: 'rgba(18, 12, 10, 0.96)',
        borderColor: '#e2b14c',
        borderWidth: 2,
        borderRadius: 18,
      },
      children: [
        new xb.UIText({
          text: 'KITCHEN & VOICE',
          style: { fontSize: 21, fontWeight: 'bold', color: '#f7d68d', textAlign: 'center', width: '100%' },
        }),
        new xb.UIPanel({
          style: {
            width: '100%',
            paddingTop: 8,
            paddingBottom: 8,
            paddingLeft: 12,
            paddingRight: 12,
            borderRadius: 10,
            backgroundColor: 'rgba(38, 28, 20, 0.94)',
            borderColor: 'rgba(226, 177, 76, 0.55)',
            borderWidth: 1.5,
          },
          children: [this.vrHandsStatusText],
        }),
        this.spatialVoiceBtn,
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
        this.vrStatusText,
      ],
    });
    this.vrControlsCard.name = 'VR Kitchen & Voice Controls';
    this.vrControlsCard.position.set(1.06, 1.76, -1.1);
    this.vrControlsCard.rotation.y = -0.3;
    this.add(this.vrControlsCard);

    // 3. Expandable World-Space Grimoire Instructions Card (Opened behind clickable button!)
    this.guideRareText = new xb.UIText({
      text: '• Phoenix Feather Spice [LOCKED]: Brew 2 dishes OR cast Ignis + Ember Pepper.\n• Celestial Dewdrop [LOCKED]: Say "Hands!" to serve 1 dish OR reach 180 Crowns.',
      style: {
        fontSize: 17,
        lineHeight: 1.4,
        color: '#fde68a',
        whiteSpace: 'pre-line',
      },
    });

    const guideScroll = new xb.UIScrollView({
      ariaLabel: 'Grimoire Cooking Guide',
      style: { flexGrow: 1, flexBasis: 0, minHeight: 240, gap: 14 },
      children: [
        new xb.UIText({
          text: 'VR PINCH & COOKTOP CONTROLS (CONTROLLERS OPTIONAL)\n• PINCH INGREDIENT: Add or remove in cauldron\n• PINCH IGNIS RUNE: Ignis Fire (+15% / +35%)\n• PINCH SWIRL RUNE: Arcane Swirl (3× +18%)\n• PINCH GLAZE RUNE: Rune Glaze (+30%)\n• PINCH CAULDRON: Brew Dish  |  PINCH CLEAR RUNE: Reset\n• SAY "HANDS" or PINCH BELL: Summon Sir Barnaby immediately',
          style: {
            fontSize: 20,
            fontWeight: 'bold',
            lineHeight: 1.45,
            color: '#ffffff',
            whiteSpace: 'pre-line',
          },
        }),
        new xb.UIText({
          text: 'UNLOCKING RARE INGREDIENTS',
          style: { fontSize: 21, fontWeight: 'bold', color: '#f7d68d' },
        }),
        this.guideRareText,
      ],
    });

    this.guideCard = new xb.UICard({
      size: { width: 0.78, height: 0.72 },
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        gap: 12,
        padding: 20,
        backgroundColor: 'rgba(26, 19, 15, 0.96)',
        borderColor: '#d9a441',
        borderWidth: 2,
        borderRadius: 18,
      },
      children: [
        new xb.UIText({
          text: "ALCHEMIST'S GRIMOIRE",
          style: { fontSize: 24, fontWeight: 'bold', color: '#f7d68d', textAlign: 'center' },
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
    this.guideCard.position.set(0, 1.68, -0.96);
    this.guideCard.rotation.y = 0;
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

    // Show Hand Gesture Schematic Tutorial ahead of starting the game without altering gameplay UI
    this.tutorialActive = true;
    document.body.dataset.state = 'tutorial';
    this.orderCard.visible = false;
    this.vrControlsCard.visible = false;
    this.guideCard.visible = false;
    this.particles.mesh.visible = false;
    this.hud.setVisible(false);
    this.gestureTutorial.show();
    this.syncUI();
  }

  private finishTutorialAndStartGame(): void {
    if (!this.tutorialActive) return;
    this.tutorialActive = false;
    this.gestureTutorial.hide();

    // Reveal the exact unchanged gameplay interface
    this.orderCard.visible = true;
    this.vrControlsCard.visible = true;
    this.particles.mesh.visible = true;
    this.hud.setVisible(true);
    document.body.dataset.state = 'playing';

    // Start listening automatically (falls back cleanly to universal VR Mic when Web Speech API is absent)
    void this.voiceListener.start({ userInitiated: false });
    this.syncUI();
  }

  private handlePinchStation(id: PinchStationId): void {
    if (this.tutorialActive) return;
    this.pinchStations.get(id)?.triggerPulse();
    if (id === 'ignite') {
      this.showStatusBanner('Pinched Ignis Rune — Casting Ignis Hearth!', 2200);
      this.handleCastSpell('ignite');
    } else if (id === 'stir') {
      this.showStatusBanner('Pinched Swirl Rune — Casting Arcane Swirl!', 2200);
      this.handleCastSpell('stir');
    } else if (id === 'enchant') {
      this.showStatusBanner('Pinched Glaze Rune — Casting Rune Glaze!', 2200);
      this.handleCastSpell('enchant');
    } else if (id === 'brew') {
      this.handleBrew();
    } else if (id === 'clear') {
      this.showStatusBanner('Pinched Clear Rune — Cauldron Emptied!', 2000);
      this.handleClearCauldron();
    } else if (id === 'call-waiter') {
      this.handleCallWaiter('bell');
    }
  }

  private handleRealHandPinch(
    side: HandSide,
    pinchPoint: THREE.Vector3,
    aimOrigin: THREE.Vector3,
    aimDir: THREE.Vector3,
  ): void {
    if (this.tutorialActive) return;

    // 1. Direct proximity pinch on any cooktop ingredient OR pinch station (within generous radius)
    let bestHit:
      | { kind: 'ingredient'; id: IngredientId; dist: number }
      | { kind: 'station'; id: PinchStationId; dist: number }
      | null = null;

    for (const def of ALL_INGREDIENTS) {
      if (!this.engine.isIngredientUnlocked(def.id)) continue;
      const d = pinchPoint.distanceTo(INGREDIENT_POSITIONS[def.id]);
      if (d < 0.15 && (!bestHit || d < bestHit.dist)) {
        bestHit = { kind: 'ingredient', id: def.id, dist: d };
      }
    }
    for (const station of this.pinchStations.values()) {
      const limit = Math.max(0.15, station.hitRadius + 0.05);
      const d = pinchPoint.distanceTo(station.hitCenterWorld);
      if (d < limit && (!bestHit || d < bestHit.dist)) {
        bestHit = { kind: 'station', id: station.stationId, dist: d };
      }
    }

    // 2. Seated / arm's-length pinch: test hand aim ray against all ingredients & cooktop stations
    if (!bestHit) {
      let bestRayScore = 0.15;
      for (const def of ALL_INGREDIENTS) {
        if (!this.engine.isIngredientUnlocked(def.id)) continue;
        const pos = INGREDIENT_POSITIONS[def.id];
        this.rayToTarget.subVectors(pos, aimOrigin);
        const along = this.rayToTarget.dot(aimDir);
        if (along < 0.08 || along > 2.5) continue;
        const perp = Math.sqrt(Math.max(0, this.rayToTarget.lengthSq() - along * along));
        if (perp < bestRayScore) {
          bestRayScore = perp;
          bestHit = { kind: 'ingredient', id: def.id, dist: perp };
        }
      }
      for (const station of this.pinchStations.values()) {
        this.rayToTarget.subVectors(station.hitCenterWorld, aimOrigin);
        const along = this.rayToTarget.dot(aimDir);
        if (along < 0.08 || along > 2.5) continue;
        const perp = Math.sqrt(Math.max(0, this.rayToTarget.lengthSq() - along * along));
        const maxPerp = Math.min(bestRayScore, Math.max(0.14, station.hitRadius));
        if (perp < maxPerp) {
          bestRayScore = perp;
          bestHit = { kind: 'station', id: station.stationId, dist: perp };
        }
      }
    }

    if (!bestHit) return;
    const handTag = side === 'left' ? 'Left' : 'Right';
    if (bestHit.kind === 'ingredient') {
      this.showStatusBanner(`${handTag} Pinch — ${getIngredientById(bestHit.id).shortName}!`, 1800);
      this.handleSelectIngredient(bestHit.id);
    } else {
      this.handlePinchStation(bestHit.id);
    }
  }

  private handleRealHandTouch(side: HandSide, tipPos: THREE.Vector3): void {
    if (this.tutorialActive) return;
    const latched = this.touchedTargetLatch[side];
    if (latched) {
      const targetPos =
        latched.kind === 'ingredient'
          ? INGREDIENT_POSITIONS[latched.id]
          : this.pinchStations.get(latched.id)?.hitCenterWorld;
      if (!targetPos || tipPos.distanceTo(targetPos) > 0.17) {
        this.touchedTargetLatch[side] = null;
      }
      return;
    }

    for (const def of ALL_INGREDIENTS) {
      if (!this.engine.isIngredientUnlocked(def.id)) continue;
      if (tipPos.distanceTo(INGREDIENT_POSITIONS[def.id]) <= 0.11) {
        this.touchedTargetLatch[side] = { kind: 'ingredient', id: def.id };
        this.handleSelectIngredient(def.id);
        return;
      }
    }

    for (const station of this.pinchStations.values()) {
      const touchDist = station.stationId === 'brew' ? 0.18 : 0.11;
      if (tipPos.distanceTo(station.hitCenterWorld) <= touchDist) {
        this.touchedTargetLatch[side] = { kind: 'station', id: station.stationId };
        this.handlePinchStation(station.stationId);
        return;
      }
    }
  }

  private updateHandTrackingReadout(handStatus: HandTrackingStatus): void {
    const poseLabel = (p: VRGestureId | null): string => (p === 'pinch' ? 'PINCH' : 'Ready');

    const key = `${handStatus.leftTracked}|${handStatus.rightTracked}|${handStatus.leftPose ?? ''}|${handStatus.rightPose ?? ''}`;
    if (key === this.lastHandStatusKey) return;
    this.lastHandStatusKey = key;

    const trackedList: string[] = [];
    if (handStatus.leftTracked) trackedList.push('L ✓');
    if (handStatus.rightTracked) trackedList.push('R ✓');

    const activePose = handStatus.rightPose ?? handStatus.leftPose;
    if (trackedList.length > 0) {
      const poseText = `  ·  ${poseLabel(activePose)}`;
      this.vrHandsStatusText.text = `HANDS: ${trackedList.join('  ')}${poseText}`;
      this.vrHandsStatusText.style.color = '#6ee7b7';
    } else {
      this.vrHandsStatusText.text = 'HANDS: Pinch cooktop items in VR';
      this.vrHandsStatusText.style.color = '#fde68a';
    }

    document.body.dataset.handsTracked = trackedList.length > 0 ? trackedList.join(',') : 'none';
    document.body.dataset.handPose = activePose ?? 'none';
  }

  private handleSelectIngredient(id: IngredientId): void {
    if (this.tutorialActive) return;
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

  private handleCallWaiter(
    source: 'voice' | 'button' | 'spatial' | 'key' | 'bell',
    heardPhrase?: string,
  ): void {
    if (this.waiter.isBusy()) {
      this.showStatusBanner('Sir Barnaby is already hurrying to the serving pass!');
      return;
    }
    this.sound.playWaiterBell();
    this.voiceListener?.suppressAcousticFor(1800);
    this.waiter.summon();
    this.particles.emitBurst(this.kitchen.servingPassPos, 0xffd166, 12, 0.35);

    const hasDish = Boolean(this.engine.getSnapshot().readyDish);
    const prefix =
      source === 'voice' && heardPhrase
        ? `Heard "${heardPhrase}" — `
        : source === 'bell'
          ? 'Rang Brass Bell — '
          : 'Chef called "Hands" — ';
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
    if (this.vrStatusText) {
      this.vrStatusText.text = message;
    }
  }

  private handleVoiceStatusChange(
    status: VoiceStatus,
    detail: string,
    mode?: VoiceEngineMode,
  ): void {
    this.hud.setMicStatus(status, detail, mode);
    this.updateSpatialVoiceButton(status, mode);
    if (status === 'blocked' || status === 'unsupported') {
      this.showStatusBanner(detail, 5000);
    } else if (status === 'listening') {
      this.showStatusBanner(detail, 3500);
    }
  }

  private updateSpatialVoiceButton(status: VoiceStatus, mode?: VoiceEngineMode): void {
    if (!this.spatialVoiceBtn) return;
    // Always keep the VR Voice button clickable so players in VR can toggle or retry mic permission
    this.spatialVoiceBtn.disabled = false;
    this.lastVoiceBarStr = '';

    if (status === 'listening') {
      this.voiceBaseLabel = mode === 'mic-vad' ? 'VR Mic: "Hands" ON' : 'Voice: "Hands" ON';
      this.spatialVoiceBtn.label = this.voiceBaseLabel;
      this.spatialVoiceBtn.icon = 'mic';
      this.spatialVoiceBtn.style.backgroundColor = '#255c43';
      this.spatialVoiceBtn.style.borderColor = '#6ee7b7';
      this.spatialVoiceBtn.style.color = '#ecfdf5';
    } else if (status === 'starting') {
      this.voiceBaseLabel = 'Starting Mic...';
      this.spatialVoiceBtn.label = this.voiceBaseLabel;
      this.spatialVoiceBtn.icon = 'mic';
      this.spatialVoiceBtn.style.backgroundColor = '#5c4119';
      this.spatialVoiceBtn.style.borderColor = '#fbbf24';
      this.spatialVoiceBtn.style.color = '#fef3c7';
    } else if (status === 'blocked') {
      this.voiceBaseLabel = 'Allow Mic ("Hands")';
      this.spatialVoiceBtn.label = this.voiceBaseLabel;
      this.spatialVoiceBtn.icon = 'mic_off';
      this.spatialVoiceBtn.style.backgroundColor = '#7a222d';
      this.spatialVoiceBtn.style.borderColor = '#fca5a5';
      this.spatialVoiceBtn.style.color = '#fee2e2';
    } else {
      this.voiceBaseLabel = 'Enable Voice "Hands"';
      this.spatialVoiceBtn.label = this.voiceBaseLabel;
      this.spatialVoiceBtn.icon = 'mic';
      this.spatialVoiceBtn.style.backgroundColor = '#3a291f';
      this.spatialVoiceBtn.style.borderColor = '#e2b561';
      this.spatialVoiceBtn.style.color = '#fae8c8';
    }
  }

  private handleVoiceAudioLevel(level: number): void {
    if (!this.spatialVoiceBtn || this.voiceListener.getStatus() !== 'listening') return;
    const bars = Math.min(4, Math.floor(level * 5));
    const meter = bars > 0 ? `  [${'|'.repeat(bars)}${'.'.repeat(4 - bars)}]` : '';
    if (meter === this.lastVoiceBarStr) return;
    this.lastVoiceBarStr = meter;
    this.spatialVoiceBtn.label = `${this.voiceBaseLabel}${meter}`;
    document.body.dataset.micLevel = level.toFixed(2);
  }

  private toggleVoiceListening(): void {
    if (this.voiceListener.isActiveOrStarting()) {
      this.voiceListener.stop();
      this.showStatusBanner('Voice listening paused. Tap Voice or press H anytime.', 3000);
    } else {
      void this.voiceListener.start({ userInitiated: true });
    }
  }

  private handleVoiceCommand(
    cmd: VoiceCommandType,
    heardPhrase: string,
    _mode: VoiceEngineMode,
  ): void {
    if (cmd === 'call_waiter') {
      this.handleCallWaiter('voice', heardPhrase);
    }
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
      this.voiceListener?.suppressAcousticFor(2600);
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

    if (this.tutorialActive) {
      if (event.code === 'ArrowRight' && !event.repeat) {
        event.preventDefault();
        this.gestureTutorial.nextStep();
      } else if (event.code === 'ArrowLeft' && !event.repeat) {
        event.preventDefault();
        this.gestureTutorial.prevStep();
      } else if (event.code === 'KeyV' && !event.repeat) {
        this.gestureTutorial.toggleView();
      } else if ((event.code === 'Enter' || event.code === 'Space') && !event.repeat) {
        event.preventDefault();
        this.finishTutorialAndStartGame();
      }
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

    // Highlight active/recommended 3D Pinch Stations (Order Spell Rune, Brew Cauldron, Service Bell)
    const orderRecipe = getRecipeById(snap.currentOrder.desiredRecipeId);
    const preferredSpell = orderRecipe?.preferredSpell;
    const canBrew = snap.selectedIngredients.length >= 2 && !snap.readyDish;
    this.pinchStations
      .get('ignite')
      ?.setHighlighted(snap.activeSpells.includes('ignite') || preferredSpell === 'ignite');
    this.pinchStations
      .get('stir')
      ?.setHighlighted(snap.activeSpells.includes('stir') || preferredSpell === 'stir');
    this.pinchStations
      .get('enchant')
      ?.setHighlighted(snap.activeSpells.includes('enchant') || preferredSpell === 'enchant');
    this.pinchStations.get('brew')?.setHighlighted(canBrew);
    this.pinchStations.get('clear')?.setHighlighted(snap.selectedIngredients.length > 0);
    this.pinchStations.get('call-waiter')?.setHighlighted(Boolean(snap.readyDish) && !waiterBusy);

    // Update Enlarged Left Order Request Directions Card (current ordered food only)
    const directions = buildOrderDirections(snap);
    this.orderDishTitleText.text = directions.dishName;
    this.orderPatronText.text = directions.patronLine;
    this.orderDirectionsText.text = directions.stepsText;

    // Update Right VR Kitchen Controls Card
    this.vrStatusText.text = snap.lastEventMessage;
    this.spatialBrewBtn.disabled = !canBrew;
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
    document.body.dataset.orderCardDish = directions.dishName;
    document.body.dataset.orderCardSteps = directions.stepsText;
  }

  update(): void {
    const dt = Math.min(xb.getDeltaTime() || 0.016, 0.05);
    this.elapsed += dt;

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

    // Update whimsical ingredient actors & pinch cooktop stations
    for (const actor of this.ingredientActors.values()) {
      actor.updateActor(dt, this.elapsed);
    }
    for (const station of this.pinchStations.values()) {
      station.updateStation(dt, this.elapsed);
    }

    // Gentle hover rotation on freshly plated dish on the stone serving pass
    if (this.platedDishMesh) {
      this.platedDishMesh.rotation.y += dt * 0.55;
    }

    // Update Direct WebXR Real-Hand Registration, 3D Articulated Hands & Pinch Classifier
    let handStatus: HandTrackingStatus | undefined;
    if (this.realHandTracker) {
      handStatus = this.realHandTracker.update(dt);
      this.updateHandTrackingReadout(handStatus);
    }

    // Update Pre-Game Pinch & Cooktop Schematic Tutorial
    if (this.tutorialActive && this.gestureTutorial) {
      this.gestureTutorial.update(dt, handStatus);
    }

    // Drive WebXR frame-synchronized microphone sound tracking for "Hands"
    this.voiceListener?.tick();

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
    this.voiceListener?.dispose();
    this.realHandTracker?.dispose();
    this.gestureTutorial?.dispose();
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('pointerdown', this.onPointerDownLook);
    window.removeEventListener('pointermove', this.onPointerMoveLook);
    window.removeEventListener('pointerup', this.onPointerUpLook);
    window.removeEventListener('blur', this.onWindowBlur);

    this.kitchen?.dispose();
    this.waiter?.dispose();
    this.particles.dispose();
    for (const actor of this.ingredientActors.values()) {
      actor.dispose();
    }
    for (const station of this.pinchStations.values()) {
      station.dispose();
    }
    this.envRenderTarget?.dispose();
    this.hud?.dispose();
    this.sound.dispose();
  }
}
