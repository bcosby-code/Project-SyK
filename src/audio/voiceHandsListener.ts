import { parseVoiceCommand } from '../game/cookingEngine';

export type VoiceCommandType = 'call_waiter';
export type VoiceEngineMode = 'speech-api' | 'mic-vad';
export type VoiceStatus = 'off' | 'starting' | 'listening' | 'blocked' | 'unsupported';

export interface VoiceListenerCallbacks {
  onStatusChange: (status: VoiceStatus, detail: string, mode?: VoiceEngineMode) => void;
  onCommand: (command: VoiceCommandType, heardText: string, mode: VoiceEngineMode) => void;
  onAudioLevel?: (level: number) => void;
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
 * High-precision single-word vocal detector used ONLY when Web Speech API is
 * unavailable or blocked (e.g. Firefox, Meta Quest Browser, Wolvic).
 *
 * Specifically calibrated to reject ambient room noise, breaths, clicks/claps
 * (< 140ms), continuous speech/background chatter (> 680ms), low-frequency bumps,
 * and high-frequency broadband noise, while firing cleanly on a deliberate
 * standalone spoken call of "Hands!" (~140-680ms voiced burst, > 4x noise floor).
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
  private suppressMs = 0;

  reset(): void {
    this.noiseFloor = 0.012;
    this.calibratedMs = 0;
    this.inSpeech = false;
    this.speechMs = 0;
    this.silenceMs = 0;
    this.peakSpeechRatio = 0;
    this.peakRms = 0;
    this.cooldownMs = 0;
    this.suppressMs = 0;
  }

  /** Temporarily suppresses detection while the game plays loud SFX or waiter speech. */
  suppressFor(durationMs: number): void {
    this.suppressMs = Math.max(this.suppressMs, durationMs);
    this.inSpeech = false;
    this.speechMs = 0;
    this.silenceMs = 0;
  }

  /**
   * Feeds a single frame of microphone audio metrics.
   * `speechBandRatio` is the ratio of mean voiced formant energy (250–3400Hz) to
   * vocal + sub-bass rumble (< 150Hz) + high-frequency noise (> 6000Hz).
   */
  processFrame(rms: number, speechBandRatio: number, dtMs: number): 'call_waiter' | null {
    const dt = Math.max(1, Math.min(dtMs, 250));

    if (this.cooldownMs > 0) {
      this.cooldownMs = Math.max(0, this.cooldownMs - dt);
    }
    if (this.suppressMs > 0) {
      this.suppressMs = Math.max(0, this.suppressMs - dt);
      return null;
    }

    // 240ms ambient floor calibration
    if (this.calibratedMs < 240) {
      this.calibratedMs += dt;
      const clampedRms = Math.min(rms, 0.045);
      this.noiseFloor = this.noiseFloor * 0.8 + clampedRms * 0.2;
      return null;
    }

    // Require clear, intentional vocal projection well above room noise
    const onsetThreshold = Math.max(0.055, this.noiseFloor * 4.0);
    const sustainThreshold = Math.max(0.028, this.noiseFloor * 2.2);
    const isStrongVoice = speechBandRatio >= 0.48;

    if (!this.inSpeech) {
      if (rms < onsetThreshold) {
        const clamped = Math.max(0.005, Math.min(rms, 0.05));
        this.noiseFloor = this.noiseFloor * 0.96 + clamped * 0.04;
      } else if (isStrongVoice && this.cooldownMs <= 0) {
        this.inSpeech = true;
        this.speechMs = dt;
        this.silenceMs = 0;
        this.peakSpeechRatio = speechBandRatio;
        this.peakRms = rms;
      }
      return null;
    }

    // Tracking active vocal burst
    if (rms >= sustainThreshold && speechBandRatio >= 0.36) {
      this.speechMs += dt;
      this.silenceMs = 0;
      if (speechBandRatio > this.peakSpeechRatio) {
        this.peakSpeechRatio = speechBandRatio;
      }
      if (rms > this.peakRms) {
        this.peakRms = rms;
      }

      // Continuous talking, background TV, or music (> 680ms) -> abort, NOT a standalone "Hands!"
      if (this.speechMs > 680) {
        this.inSpeech = false;
        this.speechMs = 0;
        this.silenceMs = 0;
        this.cooldownMs = 900;
      }
      return null;
    }

    // Brief 100ms end-of-word boundary confirmation (rejects clicks < 140ms AND long sentences > 680ms)
    this.silenceMs += dt;
    if (this.silenceMs >= 100) {
      const validSingleWord =
        this.cooldownMs <= 0 &&
        this.speechMs >= 140 &&
        this.speechMs <= 680 &&
        this.peakSpeechRatio >= 0.52 &&
        this.peakRms >= onsetThreshold;

      this.inSpeech = false;
      this.speechMs = 0;
      this.silenceMs = 0;

      if (validSingleWord) {
        this.cooldownMs = 2400;
        return 'call_waiter';
      }
    }

    return null;
  }
}

/**
 * Computes voiced speech purity from FFT byte spectrum.
 * Compares mean energy in human voiced formant range (250–3400Hz) against BOTH
 * sub-bass rumble (< 150Hz) AND high-frequency broadband noise/claps/clicks (> 6000Hz)
 * so claps, snaps, keyboard clicks, rustling, and mic hiss score low while a spoken
 * word ("Hands!") scores high.
 */
export function computeVocalBandRatio(freqBuf: Uint8Array, sampleRate: number): number {
  const nyquist = sampleRate / 2;
  const binHz = nyquist / Math.max(1, freqBuf.length);
  const rumbleEnd = Math.max(1, Math.floor(150 / binHz));
  const vocalStart = Math.max(rumbleEnd + 1, Math.floor(250 / binHz));
  const vocalEnd = Math.min(freqBuf.length - 1, Math.ceil(3400 / binHz));
  const highStart = Math.min(freqBuf.length - 1, Math.floor(6000 / binHz));
  const highEnd = Math.min(freqBuf.length - 1, Math.ceil(12000 / binHz));

  let rumbleSum = 0;
  let rumbleCount = 0;
  for (let i = 1; i <= rumbleEnd && i < freqBuf.length; i++) {
    rumbleSum += freqBuf[i];
    rumbleCount += 1;
  }

  let vocalSum = 0;
  let vocalCount = 0;
  for (let i = vocalStart; i <= vocalEnd; i++) {
    vocalSum += freqBuf[i];
    vocalCount += 1;
  }

  let highSum = 0;
  let highCount = 0;
  for (let i = highStart; i <= highEnd; i++) {
    highSum += freqBuf[i];
    highCount += 1;
  }

  const rumbleMean = rumbleCount > 0 ? rumbleSum / rumbleCount : 0;
  const vocalMean = vocalCount > 0 ? vocalSum / vocalCount : 0;
  const highMean = highCount > 0 ? highSum / highCount : 0;
  const denom = vocalMean + rumbleMean + highMean;
  return denom > 1 ? vocalMean / denom : 0;
}

/**
 * Dual-tier voice command listener built for both desktop and standalone VR headsets:
 * - Tier 1 (Primary): Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`)
 *   matching STRICTLY the exact spoken word "Hands" (never overridden by ambient sound!).
 * - Tier 2 (Fallback only when SpeechRecognition is unavailable/unsupported/errored):
 *   Calibrated Web Audio single-word vocal detector with echo suppression and ambient
 *   noise rejection.
 */
export class VoiceHandsListener {
  private readonly callbacks: VoiceListenerCallbacks;
  private desired = false;
  private status: VoiceStatus = 'off';
  private activeMode: VoiceEngineMode | null = null;
  private lastLevelEmitMs = 0;
  private smoothedLevel = 0;

  // Tier 1: Web Speech API
  private speechRec: SpeechRecognition | null = null;
  private restartTimer: number | null = null;
  private startWatchdogTimer: number | null = null;
  private speechEverStarted = false;
  private speechStartFailures = 0;
  private networkRetries = 0;
  private lastCommandMs = 0;
  private lastTriggeredResultIdx = -1;

  // Tier 2 / Live Mic Level Monitor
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

  getAudioLevel(): number {
    return this.smoothedLevel;
  }

  isActiveOrStarting(): boolean {
    return this.desired || this.status === 'listening' || this.status === 'starting';
  }

  /** Suppresses acoustic VAD briefly while game SFX or waiter speech plays out of speakers. */
  suppressAcousticFor(durationMs: number): void {
    this.acousticDetector.suppressFor(durationMs);
  }

  /**
   * Call once per animation / WebXR frame so microphone polling runs reliably even
   * inside immersive-vr sessions where browsers throttle setInterval timers.
   */
  tick(): void {
    if (!this.desired || !this.analyser || !this.audioCtx) return;
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
      return;
    }
    const now = performance.now();
    if (now - this.lastPollMs >= 16) {
      this.pollMicFrame();
    }
  }

  async start(options: { userInitiated: boolean; preferAcoustic?: boolean }): Promise<void> {
    if (this.desired && this.status === 'listening') {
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
    this.speechStartFailures = 0;
    this.emitStatus('starting', 'Connecting microphone for "Hands" voice command...');

    if (options.preferAcoustic || !SpeechApi) {
      await this.startMicVadSession(options.userInitiated);
      return;
    }

    // Open mic stream for live sound meter (and permission prompt when userInitiated)
    if (hasMicApi) {
      const micOpened = await this.openMicAnalyser();
      if (!this.desired) return;
      if (!micOpened && options.userInitiated) {
        this.desired = false;
        this.activeMode = null;
        this.emitStatus(
          'blocked',
          'Microphone blocked — tap to grant permission, or press Say "Hands!".',
        );
        return;
      }
    }

    // Start Tier 1 Web Speech API — strictly matches ONLY the spoken word "Hands"!
    this.startSpeechApiSession(SpeechApi, options.userInitiated);
  }

  stop(): void {
    this.desired = false;
    this.activeMode = null;
    this.smoothedLevel = 0;
    this.callbacks.onAudioLevel?.(0);
    this.clearTimers();
    this.teardownSpeechRec();
    this.teardownMicVad();
    this.emitStatus('off', 'Tap to listen for "Hands" voice command');
  }

  dispose(): void {
    this.desired = false;
    this.activeMode = null;
    this.clearTimers();
    this.teardownSpeechRec();
    this.teardownMicVad();
  }

  private emitStatus(status: VoiceStatus, detail: string, mode?: VoiceEngineMode): void {
    this.status = status;
    this.callbacks.onStatusChange(status, detail, mode);
  }

  private clearTimers(): void {
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.startWatchdogTimer !== null) {
      window.clearTimeout(this.startWatchdogTimer);
      this.startWatchdogTimer = null;
    }
  }

  private teardownSpeechRec(): void {
    if (this.startWatchdogTimer !== null) {
      window.clearTimeout(this.startWatchdogTimer);
      this.startWatchdogTimer = null;
    }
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

  private async openMicAnalyser(): Promise<boolean> {
    if (this.analyser && this.audioCtx && this.mediaStream) {
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume().catch(() => {});
      }
      return true;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return false;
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
        return false;
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        for (const track of stream.getTracks()) track.stop();
        return false;
      }

      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.25;
      source.connect(analyser);

      this.mediaStream = stream;
      this.audioCtx = ctx;
      this.analyser = analyser;
      this.timeBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      this.freqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      this.acousticDetector.reset();
      this.lastPollMs = performance.now();

      if (this.pollTimer !== null) {
        window.clearInterval(this.pollTimer);
      }
      this.pollTimer = window.setInterval(() => this.pollMicFrame(), 20);
      return true;
    } catch {
      return false;
    }
  }

  private startSpeechApiSession(SpeechApi: SpeechRecognitionCtor, userInitiated: boolean): void {
    this.clearTimers();
    this.teardownSpeechRec();
    if (!this.desired) return;

    this.speechEverStarted = false;

    try {
      const rec = new SpeechApi();
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 5;
      rec.lang = 'en-US';
      this.lastTriggeredResultIdx = -1;

      // Startup watchdog: if cloud SpeechRecognition hangs and never fires `onstart`
      // within 2.5 seconds, fall back to calibrated Mic VAD.
      this.startWatchdogTimer = window.setTimeout(() => {
        this.startWatchdogTimer = null;
        if (this.speechRec === rec && !this.speechEverStarted && this.desired) {
          this.teardownSpeechRec();
          void this.startMicVadSession(userInitiated);
        }
      }, 2500);

      rec.onstart = () => {
        if (this.speechRec !== rec) return;
        if (this.startWatchdogTimer !== null) {
          window.clearTimeout(this.startWatchdogTimer);
          this.startWatchdogTimer = null;
        }
        this.speechEverStarted = true;
        this.speechStartFailures = 0;
        this.activeMode = 'speech-api';
        this.networkRetries = 0;
        this.emitStatus(
          'listening',
          'Listening strictly for "Hands" — say "Hands" aloud to summon Sir Barnaby.',
          'speech-api',
        );
      };

      rec.onresult = (ev: SpeechRecognitionEvent) => {
        if (this.speechRec !== rec) return;
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          if (i <= this.lastTriggeredResultIdx) continue;
          const result = ev.results[i];
          if (!result) continue;
          for (let j = 0; j < result.length; j++) {
            const transcript = result[j]?.transcript ?? '';
            if (this.handleTranscript(transcript, i)) {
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

        if (err === 'not-allowed') {
          if (this.analyser) {
            this.teardownSpeechRec();
            void this.startMicVadSession(userInitiated);
            return;
          }
          this.desired = false;
          this.activeMode = null;
          this.clearTimers();
          this.emitStatus(
            'blocked',
            'Microphone permission needed — tap Voice to allow mic, or press Say "Hands!".',
          );
          return;
        }

        // Only fall back to local Mic VAD when cloud SpeechRecognition explicitly fails
        if (err === 'service-not-allowed' || err === 'network' || err === 'audio-capture') {
          this.networkRetries += 1;
          if (err !== 'network' || this.networkRetries >= 2) {
            this.teardownSpeechRec();
            void this.startMicVadSession(userInitiated);
          }
        }
      };

      rec.onend = () => {
        if (this.speechRec !== rec) return;
        if (!this.desired) {
          if (this.status === 'listening' || this.status === 'starting') {
            this.emitStatus('off', 'Tap to listen for "Hands" voice command');
          }
          return;
        }

        if (!this.speechEverStarted) {
          this.speechStartFailures += 1;
          if (this.speechStartFailures >= 2) {
            this.teardownSpeechRec();
            void this.startMicVadSession(userInitiated);
            return;
          }
        }

        const delayMs = this.networkRetries > 0 ? 450 : 30;
        this.restartTimer = window.setTimeout(() => {
          this.restartTimer = null;
          this.startSpeechApiSession(SpeechApi, false);
        }, delayMs);
      };

      this.speechRec = rec;
      rec.start();
    } catch {
      void this.startMicVadSession(userInitiated);
    }
  }

  private async startMicVadSession(userInitiated: boolean): Promise<void> {
    this.clearTimers();
    this.teardownSpeechRec();
    if (!this.desired) return;

    const ok = await this.openMicAnalyser();
    if (!this.desired) return;

    if (!ok) {
      this.desired = false;
      this.activeMode = null;
      this.emitStatus(
        'blocked',
        userInitiated
          ? 'Microphone permission denied — allow mic access or click Say "Hands!".'
          : 'Tap Voice button in VR or HUD to allow microphone access for "Hands".',
      );
      return;
    }

    this.activeMode = 'mic-vad';
    this.acousticDetector.reset();
    this.emitStatus(
      'listening',
      'VR Mic Active! Call out "Hands!" clearly to summon Sir Barnaby.',
      'mic-vad',
    );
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

    // Emit normalized 0..1 audio level for live visual mic meter
    const normLevel = Math.min(1, rms * 10);
    this.smoothedLevel = this.smoothedLevel * 0.65 + normLevel * 0.35;
    if (now - this.lastLevelEmitMs >= 65) {
      this.lastLevelEmitMs = now;
      this.callbacks.onAudioLevel?.(this.smoothedLevel);
    }

    // CRITICAL: When Web Speech API is active, ONLY exact transcripts of "Hands" may trigger!
    // Never let ambient sounds or mic-vad override or tear down active SpeechRecognition!
    if (this.activeMode !== 'mic-vad') {
      return;
    }

    const speechBandRatio = computeVocalBandRatio(this.freqBuf, this.audioCtx.sampleRate);
    const triggered = this.acousticDetector.processFrame(rms, speechBandRatio, dtMs);
    if (triggered === 'call_waiter') {
      const triggerNow = performance.now();
      if (triggerNow - this.lastCommandMs >= 2200) {
        this.lastCommandMs = triggerNow;
        this.callbacks.onCommand('call_waiter', 'Hands', 'mic-vad');
      }
    }
  }

  private handleTranscript(transcript: string, resultIdx: number): boolean {
    const cmd = parseVoiceCommand(transcript);
    if (!cmd) return false;

    const now = performance.now();
    if (now - this.lastCommandMs < 1400) {
      this.lastTriggeredResultIdx = resultIdx;
      return true;
    }
    this.lastCommandMs = now;
    this.lastTriggeredResultIdx = resultIdx;
    this.callbacks.onCommand(cmd, 'Hands', 'speech-api');
    return true;
  }
}
