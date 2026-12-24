import type { MidiSound } from '../score/midiSound';

export interface NoteOutput {
  readonly now: number;
  start(): Promise<void>;
  play(sound: MidiSound, at: number, seconds: number): void;
  stopNotes(): void;
  suspend(): void;
}

const NOTE_SECONDS = 0.5;
/** Keeps the sound hardware ready while the user is working. */
const IDLE_MS = 5000;

/** Sounds one note at a time, so that quick key presses do not pile up. */
// Ontology: actionTypes.selectNote (REQ-031)
export class NoteSound {
  private latest: MidiSound | undefined;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly output: NoteOutput,
    private readonly onProblem: (message: string) => void,
  ) {}

  async sound(sound: MidiSound): Promise<void> {
    this.latest = sound;
    clearTimeout(this.idleTimer);
    try {
      await this.output.start();
    } catch (error) {
      if (this.latest === sound) this.onProblem(`音を出せませんでした: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    // A newer note was asked for while the sound source was starting.
    if (this.latest !== sound) return;
    this.output.stopNotes();
    this.output.play(sound, this.output.now, NOTE_SECONDS);
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.output.suspend(), IDLE_MS);
  }
}
