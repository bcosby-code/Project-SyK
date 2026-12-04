import type { SpellId } from '../game/cookingEngine';

/**
 * Zero-dependency Web Audio synthesizer for whimsical medieval kitchen foley,
 * spell chimes, cauldron bubbles, brass service bell, and rare unlock fanfare.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainPeak = 0.14,
    delay = 0,
    slideTo?: number,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playIngredientPick(slotIndex: number): void {
    // Pentatonic medieval harp notes
    const scale = [392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];
    const base = scale[slotIndex % scale.length];
    const jitter = 0.96 + Math.random() * 0.08;
    this.playTone(base * jitter, 0.24, 'triangle', 0.14, 0);
    this.playTone(base * 1.5 * jitter, 0.18, 'sine', 0.08, 0.04);
    // Soft cauldron plop
    this.playTone(210, 0.12, 'sine', 0.1, 0.09, 340);
  }

  playSpell(spell: SpellId): void {
    if (spell === 'ignite') {
      // Warm roaring fire fifth + crackling low swell
      this.playTone(130, 0.36, 'sawtooth', 0.07, 0, 220);
      this.playTone(329.63, 0.28, 'triangle', 0.12, 0.04, 493.88);
      this.playTone(659.25, 0.24, 'sine', 0.09, 0.1);
    } else if (spell === 'stir') {
      // Liquid arcane swirl arpeggio
      [349.23, 440.0, 523.25, 698.46].forEach((freq, i) => {
        this.playTone(freq, 0.2, 'sine', 0.1, i * 0.06);
      });
    } else {
      // Ethereal crystalline rune glaze
      [587.33, 739.99, 880.0, 1174.66].forEach((freq, i) => {
        this.playTone(freq, 0.32, 'triangle', 0.1, i * 0.05);
      });
    }
  }

  playBrewComplete(isRare: boolean): void {
    const notes = isRare
      ? [392.0, 493.88, 587.33, 783.99, 987.77]
      : [329.63, 392.0, 493.88, 659.25];
    notes.forEach((freq, i) => {
      this.playTone(freq, 0.38, 'triangle', 0.13, i * 0.08);
    });
  }

  playWaiterBell(): void {
    // Classic brass kitchen pass bell ("Hands!")
    this.playTone(1396.91, 0.55, 'sine', 0.15, 0);
    this.playTone(2793.83, 0.35, 'sine', 0.06, 0);
    this.playTone(1396.91, 0.5, 'sine', 0.12, 0.18);
  }

  playWaiterServe(): void {
    // Cheerful tavern coin + lute flourish
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      this.playTone(freq, 0.25, 'triangle', 0.11, i * 0.065);
    });
  }

  playUnlockRare(): void {
    [440, 554.37, 659.25, 880, 1108.73].forEach((freq, i) => {
      this.playTone(freq, 0.45, 'sine', 0.12, i * 0.08);
    });
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
