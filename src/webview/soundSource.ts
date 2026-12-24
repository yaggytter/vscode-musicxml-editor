import WebAudioTinySynth from 'webaudio-tinysynth';
import type { MidiSound } from '../score/midiSound';

const PITCHED_CHANNEL = 0;
const DRUM_CHANNEL = 9;
const MAX_VELOCITY = 127;
/** Keeps cymbals and a full orchestra from clipping. */
const MASTER_VOLUME = 0.4;
/** Enough for a full orchestra. The sound source drops the oldest notes beyond it. */
const VOICES = 128;
const START_TIMEOUT_MS = 2000;

/** The built-in MIDI sound source. It computes its sounds, so nothing is loaded from anywhere. */
export class SoundSource {
  private synth: WebAudioTinySynth | undefined;

  /** The time of the audio clock, in seconds. */
  get now(): number {
    return this.synth?.getAudioContext().currentTime ?? 0;
  }

  /** How long a sound takes from the clock to the ear. */
  get latency(): number {
    return this.synth?.getAudioContext().outputLatency || 0;
  }

  /** Browsers keep audio off until the user has pressed a key or clicked in the page. */
  async start(): Promise<void> {
    if (!this.synth) {
      this.synth = new WebAudioTinySynth({ voices: VOICES });
      this.unmute();
    }
    const context = this.synth.getAudioContext();
    // Also resumed while it runs, since a suspend may still be on its way.
    let timer: number | undefined;
    const timeout = new Promise<never>((_, fail) => {
      timer = window.setTimeout(() => fail(new Error('音声の出力を開始できません。')), START_TIMEOUT_MS);
    });
    await Promise.race([context.resume(), timeout]).finally(() => clearTimeout(timer));
  }

  play({ key, program, volume }: MidiSound, at: number, seconds: number): void {
    const velocity = Math.round(volume * MAX_VELOCITY);
    if (!this.synth || velocity === 0) return;
    const channel = program === undefined ? DRUM_CHANNEL : PITCHED_CHANNEL;
    // The sound source reads the program when a note is started, so one channel serves every part.
    if (program !== undefined) this.synth.setProgram(channel, Math.min(128, Math.max(1, Math.round(program))) - 1);
    this.synth.noteOn(channel, key, velocity, at);
    this.synth.noteOff(channel, key, at + seconds);
  }

  /** Drums that are already on their way cannot be taken back, so the output is muted too. */
  silence(): void {
    this.synth?.setMasterVol(0);
    this.stopNotes();
  }

  stopNotes(): void {
    this.synth?.allSoundOff(PITCHED_CHANNEL);
  }

  unmute(): void {
    this.synth?.setMasterVol(MASTER_VOLUME);
  }

  /** Lets the sound hardware sleep. */
  suspend(): void {
    void this.synth?.getAudioContext().suspend();
  }
}
