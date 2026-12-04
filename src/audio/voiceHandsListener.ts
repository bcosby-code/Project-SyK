import { parseVoiceCommand } from '../game/cookingEngine';

export type VoiceCommandType = 'call_waiter' | 'cast_ignite' | 'cast_stir' | 'cast_enchant';
export type VoiceEngineMode = 'speech-api' | 'mic-vad';
export type VoiceStatus = 'off' | 'starting' | 'listening' | 'blocked' | 'unsupported';

export interface VoiceListenerCallbacks {
  onStatusChange: (status: VoiceStatus, detail: string, mode?: VoiceEngineMode) => void;
  onCommand: (command: VoiceCommandType, heardText: string, mode: VoiceEngineMode) => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

/**
 * Pure, deterministic acoustic detector used when Web Speech API is unavailable
 * (e.g. Firefox, Meta Quest Browser, Wolvic, or offline VR browsers).
 * Distinguishes deliberate spoken callouts ("Hands!") from ambient room noise,
 * short clicks/taps (< 120ms), and low-frequency rumbles.
 */
export class AcousticHandsDetector {
  private noiseFloor = 0.012;
  private calibratedMs = 0;
  private inSpeech = false;
  private speechMs = 0;
  private silenceMs = 0;
  private peakSpeechRatio = 0;
  private peakRms = 0;
  private cooldownMs = 0;

  reset(): void {
    this.noiseFloor = 0.012;
    this.calibratedMs = 0;
    this.inSpeech = false;
    this.speechMs = 0;
    this.silenceMs = 0;
    this.peakSpeechRatio = 0;
    this.peakRms = 0;
    this.cooldownMs = 0;
  }

  /**
   * Feeds a single frame of microphone audio metrics.
   * Returns `'call_waiter'` when a crisp spoken callout completes.
   */
  processFrame(rms: number, speechBandRatio: number, dtMs: number): 'call_waiter' | null {
    const dt = Math.max(1, Math.min(dtMs, 250));

    if (this.cooldownMs > 0) {
      this.cooldownMs = Math.max(0, this.cooldownMs - dt);
    }

    // Initial 320ms ambient floor calibration
    if (this.calibratedMs < 320) {
      this.calibratedMs += dt;
      const clampedRms = Math.min(rms, 0.04);
      this.noiseFloor = this.noiseFloor * 0.8 + clampedRms * 0.2;
      return null;
    }

    const onsetThreshold = Math.max(0.026, this.noiseFloor * 2.6);
    const releaseThreshold = Math.max(0.015, this.noiseFloor * 1.65);
    const isVocalEnergy = speechBandRatio >= 0.34;

    if (!this.inSpeech) {
      // Gently adapt noise floor only when below onset
      if (rms < onsetThreshold) {
        const clamped = Math.max(0.004, Math.min(rms, 0.045));
        this.noiseFloor = this.noiseFloor * 0.96 + clamped * 0.04;
      } else if (isVocalEnergy && this.cooldownMs <= 0) {
        this.inSpeech = true;
        this.speechMs = dt;
        this.silenceMs = 0;
        this.peakSpeechRatio = speechBandRatio;
        this.peakRms = rms;
      }
      return null;
    }

    // Currently tracking a spoken utterance
    if (rms >= releaseThreshold && speechBandRatio >= 0.25) {
      this.speechMs += dt;
      this.silenceMs = 0;
      if (speechBandRatio > this.peakSpeechRatio) {
        this.peakSpeechRatio = speechBandRatio;
      }
      if (rms > this.peakRms) {
        this.peakRms = rms;
      }

      // Reject continuous drone/music (> 1800ms nonstop)
      if (this.speechMs > 1800) {
        this.inSpeech = false;
        this.speechMs = 0;
        this.silenceMs = 0;
      }
      return null;
    }

    this.silenceMs += dt;
    if (this.silenceMs >= 200) {
      const validDuration = this.speechMs >= 120 && this.speechMs <= 1650;
      const validVoiceProfile = this.peakSpeechRatio >= 0.42 && this.peakRms >= onsetThreshold;
      this.inSpeech = false;
      this.speechMs = 0;
      this.silenceMs = 0;

      if (validDuration && validVoiceProfile && this.cooldownMs <= 0) {
        this.cooldownMs = 2000;
        return 'call_waiter';
      }
    }

    return null;
  }
}

/**
 * Dual-tier voice command listener built for both desktop and standalone VR headsets:
 * - Tier 1: Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) with
 *   automatic `no-speech` recovery and multi-alternative matching.
 * - Tier 2: Universal Web Audio microphone voice-callout detector (`getUserMedia` +
 *   `AnalyserNode`) whenever Web Speech API is absent or blocked (e.g. Firefox,
 *   Meta Quest Browser, Wolvic, or offline VR headsets).
 */
export class VoiceHandsListener {
  private readonly callbacks: VoiceListenerCallbacks;
  private desired = false;
  private status: VoiceStatus = 'off';
  private activeMode: VoiceEngineMode | null = null;

  // Tier 1: Web Speech API
  private speechRec: SpeechRecognition | null = null;
  private restartTimer: number | null = null;
  private networkRetries = 0;
  private lastCommandMs = 0;

  // Tier 2: Web Audio Mic Fallback
  private mediaStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private timeBuf: Float32Array<ArrayBuffer> | null = null;
  private freqBuf: Uint8Array<ArrayBuffer> | null = null;
  private pollTimer: number | null = null;
  private lastPollMs = 0;
  private readonly acousticDetector = new AcousticHandsDetector();

  constructor(callbacks: VoiceListenerCallbacks) {
    this.callbacks = callbacks;
  }

  getStatus(): VoiceStatus {
    return this.status;
  }

  getMode(): VoiceEngineMode | null {
    return this.activeMode;
  }

  isActiveOrStarting(): boolean {
    return this.desired || this.status === 'listening' || this.status === 'starting';
  }

  async start(options: { userInitiated: boolean }): Promise<void> {
    if (this.desired && (this.status === 'listening' || this.status === 'starting')) {
      return;
    }

    const SpeechApi = getSpeechRecognitionCtor();
    const hasMicApi = Boolean(
      typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia,
    );

    if (!SpeechApi && !hasMicApi) {
      this.desired = false;
      this.activeMode = null;
      this.emitStatus(
        'unsupported',
        'No microphone API detected in this browser — use Say "Hands!" button or press H.',
      );
      return;
    }

    this.desired = true;
    this.networkRetries = 0;
    this.emitStatus('starting', 'Connecting microphone for "Hands" voice command…');

    // Tier 1: Prefer Web Speech API when available
    if (SpeechApi) {
      // On explicit click/tap, request mic permission up front so browsers reliably
      // surface the permission prompt even inside iframes or WebXR sessions.
      if (options.userInitiated && hasMicApi) {
        try {
          const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
          for (const track of probe.getTracks()) track.stop();
        } catch {
          this.desired = false;
          this.activeMode = null;
          this.emitStatus(
            'blocked',
            'Microphone blocked — tap to grant permission, or press Say "Hands!".',
          );
          return;
        }
      }
      if (!this.desired) return;
      this.startSpeechApiSession(SpeechApi, options.userInitiated);
      return;
    }

    // Tier 2: Universal VR / Firefox Microphone Voice Listener (no SpeechRecognition API needed!)
    await this.startMicVadSession(options.userInitiated);
  }

  stop(): void {
    this.desired = false;
    this.activeMode = null;
    this.clearRestartTimer();
    this.teardownSpeechRec();
    this.teardownMicVad();
    this.emitStatus('off', 'Tap to listen for "Hands" voice command');
  }

  dispose(): void {
    this.desired = false;
    this.activeMode = null;
    this.clearRestartTimer();
    this.teardownSpeechRec();
    this.teardownMicVad();
  }

  private emitStatus(status: VoiceStatus, detail: string, mode?: VoiceEngineMode): void {
    this.status = status;
    this.callbacks.onStatusChange(status, detail, mode);
  }

  private clearRestartTimer(): void {
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  private teardownSpeechRec(): void {
    const old = this.speechRec;
    this.speechRec = null;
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

  private teardownMicVad(): void {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
      this.mediaStream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.timeBuf = null;
    this.freqBuf = null;
    this.acousticDetector.reset();
  }

  private startSpeechApiSession(SpeechApi: SpeechRecognitionCtor, userInitiated: boolean): void {
    this.clearRestartTimer();
    this.teardownSpeechRec();
    if (!this.desired) return;

    try {
      const rec = new SpeechApi();
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 3;
      rec.lang = 'en-US';

      rec.onstart = () => {
        if (this.speechRec !== rec) return;
        this.activeMode = 'speech-api';
        this.networkRetries = 0;
        this.emitStatus(
          'listening',
          'Listening! Say "Hands" aloud to summon Sir Barnaby (or Ignis / Swirl / Glaze).',
          'speech-api',
        );
      };

      rec.onresult = (ev: SpeechRecognitionEvent) => {
        if (this.speechRec !== rec) return;
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const result = ev.results[i];
          if (!result) continue;
          for (let j = 0; j < result.length; j++) {
            const transcript = result[j]?.transcript ?? '';
            if (this.handleTranscript(transcript)) {
              break;
            }
          }
        }
      };

      rec.onerror = (ev: SpeechRecognitionErrorEvent) => {
        if (this.speechRec !== rec) return;
        const err = ev.error;

        if (err === 'no-speech' || err === 'aborted') {
          return;
        }

        if (err === 'not-allowed' || err === 'audio-capture') {
          this.desired = false;
          this.activeMode = null;
          this.clearRestartTimer();
          this.emitStatus(
            'blocked',
            'Microphone permission needed — tap Voice to allow mic, or press Say "Hands!".',
          );
          return;
        }

        // If cloud speech service is unavailable in VR headset browser, seamlessly fall
        // back to the local Web Audio microphone listener!
        if (err === 'service-not-allowed' || err === 'network') {
          this.networkRetries += 1;
          if (err === 'service-not-allowed' || this.networkRetries >= 2) {
            this.teardownSpeechRec();
            void this.startMicVadSession(userInitiated);
          }
        }
      };

      rec.onend = () => {
        if (this.speechRec !== rec) return;
        if (this.desired) {
          const delayMs = this.networkRetries > 0 ? 1000 : 250;
          this.restartTimer = window.setTimeout(() => {
            this.restartTimer = null;
            this.startSpeechApiSession(SpeechApi, false);
          }, delayMs);
        } else if (this.status === 'listening' || this.status === 'starting') {
          this.emitStatus('off', 'Tap to listen for "Hands" voice command');
        }
      };

      this.speechRec = rec;
      rec.start();
    } catch {
      // If SpeechRecognition fails to start, fall back to universal mic listener
      void this.startMicVadSession(userInitiated);
    }
  }

  private async startMicVadSession(userInitiated: boolean): Promise<void> {
    this.clearRestartTimer();
    this.teardownSpeechRec();
    this.teardownMicVad();

    if (!this.desired) return;

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.desired = false;
      this.activeMode = null;
      this.emitStatus(
        'unsupported',
        'Microphone API unavailable — use Say "Hands!" button or press H.',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      if (!this.desired) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        for (const track of stream.getTracks()) track.stop();
        this.desired = false;
        this.emitStatus('unsupported', 'Web Audio unavailable — use Say "Hands!" button.');
        return;
      }

      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.45;
      source.connect(analyser);

      this.mediaStream = stream;
      this.audioCtx = ctx;
      this.analyser = analyser;
      this.timeBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      this.freqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      this.acousticDetector.reset();
      this.lastPollMs = performance.now();
      this.activeMode = 'mic-vad';

      this.pollTimer = window.setInterval(() => this.pollMicFrame(), 40);

      this.emitStatus(
        'listening',
        'VR Mic Active! Say "Hands!" clearly aloud to summon Sir Barnaby.',
        'mic-vad',
      );
    } catch {
      this.desired = false;
      this.activeMode = null;
      this.emitStatus(
        'blocked',
        userInitiated
          ? 'Microphone permission denied — allow mic access or click Say "Hands!".'
          : 'Tap Voice button in VR or HUD to grant microphone access for "Hands!".',
      );
    }
  }

  private pollMicFrame(): void {
    if (!this.desired || !this.analyser || !this.timeBuf || !this.freqBuf || !this.audioCtx) {
      return;
    }

    const now = performance.now();
    const dtMs = now - this.lastPollMs;
    this.lastPollMs = now;

    this.analyser.getFloatTimeDomainData(this.timeBuf);
    this.analyser.getByteFrequencyData(this.freqBuf);

    // Compute time-domain RMS
    let sumSq = 0;
    for (let i = 0; i < this.timeBuf.length; i++) {
      const s = this.timeBuf[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / this.timeBuf.length);

    // Compute ratio of energy in the human vocal formant band (180Hz - 3600Hz)
    const nyquist = this.audioCtx.sampleRate / 2;
    const binHz = nyquist / this.freqBuf.length;
    const lowBin = Math.max(1, Math.floor(180 / binHz));
    const highBin = Math.min(this.freqBuf.length - 1, Math.ceil(3600 / binHz));

    let speechEnergy = 0;
    let totalEnergy = 0;
    for (let i = 1; i < this.freqBuf.length; i++) {
      const v = this.freqBuf[i];
      totalEnergy += v;
      if (i >= lowBin && i <= highBin) {
        speechEnergy += v;
      }
    }
    const speechBandRatio = totalEnergy > 1 ? speechEnergy / totalEnergy : 0;

    const triggered = this.acousticDetector.processFrame(rms, speechBandRatio, dtMs);
    if (triggered === 'call_waiter') {
      const triggerNow = performance.now();
      if (triggerNow - this.lastCommandMs >= 1600) {
        this.lastCommandMs = triggerNow;
        this.callbacks.onCommand('call_waiter', 'Hands!', 'mic-vad');
      }
    }
  }

  private handleTranscript(transcript: string): boolean {
    const cmd = parseVoiceCommand(transcript);
    if (!cmd) return false;

    const now = performance.now();
    if (now - this.lastCommandMs < 1500) {
      return true;
    }
    this.lastCommandMs = now;
    this.callbacks.onCommand(cmd, transcript.trim(), 'speech-api');
    return true;
  }
}
