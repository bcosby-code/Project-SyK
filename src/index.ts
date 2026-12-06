import * as xb from 'xrblocks';
import { CookingGameScene } from './scene/CookingGameScene';
import {
  bindHandTrackingVRSessionManager,
  type WebXRSessionManagerLike,
} from './xr/xrHandSession';

function isSoftwareWebGL(): boolean {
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

/**
 * When running on CPU software WebGL (SwiftShader / llvmpipe), paces
 * requestAnimationFrame with a compositor yield gap so CPU WebGL frames
 * never starve Playwright or user interaction. Untouched on real GPUs / VR headsets.
 */
function installSoftwareGlLoopPacing(): void {
  if (!isSoftwareWebGL()) return;
  const nativeRaf = window.requestAnimationFrame.bind(window);
  const nativeCancelRaf = window.cancelAnimationFrame.bind(window);
  const timers = new Map<number, number>();
  let nextHandle = 1;

  window.requestAnimationFrame = (cb: FrameRequestCallback): number => {
    const id = nextHandle++;
    const timer = window.setTimeout(() => {
      timers.delete(id);
      nativeRaf((ts) => cb(ts));
    }, 95);
    timers.set(id, timer);
    return id;
  };

  window.cancelAnimationFrame = (id: number): void => {
    const timer = timers.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timers.delete(id);
    } else {
      nativeCancelRaf(id);
    }
  };
}

async function start(): Promise<void> {
  installSoftwareGlLoopPacing();

  const params = new URLSearchParams(window.location.search);
  const autoStart = params.get('autostart') === '1' || params.has('autostart');

  const options = new xb.Options();
  // Full immersive medieval VR tavern environment (supports native 6DoF VR headset look up & down)
  options.enableVR();
  options.enableHands();
  options.enableGestures();
  options.enableReticles();

  // Keep exact deduplicated floor spaces here; xb.init() appends 'hand-tracking'
  // when options.hands.enabled is true -> ['local-floor', 'bounded-floor', 'hand-tracking'].
  options.webxrOptionalFeatures = ['local-floor', 'bounded-floor'];

  options.gestures.minimumConfidence = 0.65;
  options.gestures.setGestureEnabled('pinch', true);
  options.gestures.setGestureEnabled('point', false);
  options.gestures.setGestureEnabled('spread', false);
  options.gestures.setGestureEnabled('open-palm', false);
  options.gestures.setGestureEnabled('thumbs-up', false);
  options.gestures.setGestureEnabled('thumbs-down', false);
  options.gestures.setGestureEnabled('fist', false);
  options.hands.visualization = false;
  options.hands.visualizeJoints = false;
  options.hands.visualizeMeshes = false;

  // Voice recognition & speech synthesis are managed directly in CookingGameScene
  // with safe interruption handling and automatic no-speech recovery.
  options.permissions.microphone = true;
  options.sound.speechRecognizer.enabled = false;
  options.sound.speechSynthesizer.enabled = false;

  options.setAppTitle("Alchemist's Hearth");
  options.setAppDescription(
    'Craft magical medieval recipes from five whimsical ingredients on a stone cooktop, cast cooking spells, look up and down the candlelit kitchen, and say "Hands!" for your waiter.',
  );
  options.xrButton.showEnterSimulatorButton = true;
  options.simulator.instructions.overlayEnabled = false;
  if (autoStart) {
    options.xrButton.alwaysAutostartSimulator = true;
  }

  xb.add(new CookingGameScene());
  await xb.init(options);

  // Bind explicit navigator.xr.requestSession('immersive-vr', {
  //   optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking']
  // }) for VR hand-tracking sessions.
  const coreWithSession = xb.core as unknown as {
    webXRSessionManager?: WebXRSessionManagerLike;
  };
  bindHandTrackingVRSessionManager(coreWithSession.webXRSessionManager);

  // Add Enter / Space keyboard shortcut on Title screen to launch Simulator / XR cleanly
  window.addEventListener('keydown', (event) => {
    if (document.body.dataset.state !== 'title') return;
    if (event.code === 'Enter' || event.code === 'Space') {
      const xrBtn = document.querySelector<HTMLButtonElement>('#XRButtonWrapper button');
      if (xrBtn) {
        event.preventDefault();
        xrBtn.click();
      }
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  void start();
});
