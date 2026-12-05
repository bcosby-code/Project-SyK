export const HAND_TRACKING_VR_SESSION_MODE: XRSessionMode = 'immersive-vr';

export const HAND_TRACKING_OPTIONAL_FEATURES = [
  'local-floor',
  'bounded-floor',
  'hand-tracking',
] as const;

export interface WebXRSessionManagerLike {
  mode: XRSessionMode;
  disposed?: boolean;
  xrModeSupported?: boolean;
  currentSession?: XRSession;
  waitingForXRSession?: boolean;
  sessionInit?: XRSessionInit;
  sessionOptions?: XRSessionInit;
  onSessionStartedInternal?: (session: XRSession) => Promise<void>;
  dispatchEvent?: (event: { type: string; error?: unknown }) => void;
  startSession: () => void;
}

/**
 * Requests an immersive-vr WebXR session with explicit hand-tracking and floor
 * reference-space optional features so real hand joints are available in VR.
 */
export function requestHandTrackingVRSession(
  xrSystem?: Pick<XRSystem, 'requestSession'>,
): Promise<XRSession> {
  if (xrSystem) {
    return xrSystem.requestSession('immersive-vr', {
      optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
    });
  }
  if (typeof navigator === 'undefined' || !navigator.xr) {
    return Promise.reject(new Error('WebXR navigator.xr is not available.'));
  }
  return navigator.xr.requestSession('immersive-vr', {
    optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
  });
}

/**
 * Configures XR Blocks' WebXRSessionManager so starting VR always requests
 * `immersive-vr` with deduplicated `['local-floor', 'bounded-floor', 'hand-tracking']`
 * via `requestHandTrackingVRSession()`.
 */
export function bindHandTrackingVRSessionManager(
  manager: WebXRSessionManagerLike | undefined,
  xrSystem?: Pick<XRSystem, 'requestSession'>,
): void {
  if (!manager) return;

  const features = [...HAND_TRACKING_OPTIONAL_FEATURES];
  manager.mode = HAND_TRACKING_VR_SESSION_MODE;
  if (manager.sessionInit) {
    manager.sessionInit.optionalFeatures = [...features];
  }
  if (manager.sessionOptions) {
    manager.sessionOptions.optionalFeatures = [...features];
  }

  manager.startSession = () => {
    if (manager.disposed) throw new Error('WebXRSessionManager has been disposed');
    if (manager.xrModeSupported === undefined) throw new Error('Initialize not yet complete');
    if (!manager.xrModeSupported) throw new Error('WebXR not supported');
    if (manager.currentSession) throw new Error('Session already started');
    if (manager.waitingForXRSession) throw new Error('Waiting for session to start');

    manager.waitingForXRSession = true;
    requestHandTrackingVRSession(xrSystem)
      .then((session) => manager.onSessionStartedInternal?.(session))
      .finally(() => {
        manager.waitingForXRSession = false;
      })
      .catch((err) => {
        console.error('Error requesting hand-tracking VR session:', err);
        if (!manager.disposed) {
          manager.dispatchEvent?.({ type: 'sessionerror', error: err });
        }
      });
  };
}
