import type { PassageMessage } from '../preview/messages';
import type { PlayedNote } from '../playback/performance';

export interface PlayerOutput {
  readonly now: number;
  readonly latency: number;
  start(): Promise<void>;
  play(note: PlayedNote, at: number, seconds: number): void;
  silence(): void;
  unmute(): void;
  suspend(): void;
}

interface PlayerEvents {
  readonly onSounding: (noteIds: ReadonlySet<string>, part: number) => void;
  readonly onNeedMore: (run: number) => void;
  readonly onEnd: (run: number, problem?: string) => void;
}

const TICK_MS = 25;
/** Notes are handed to the audio clock this early, so that a busy page does not make them late. */
const LOOKAHEAD_S = 0.3;
const START_DELAY_S = 0.1;
/** Ask for more when less than this is left. */
const RESERVE_S = 4;
/** Lets the last notes fade out. */
const FADE_S = 0.6;

/** Plays the passages that the host sends, in time with the audio clock. */
// Ontology: actionTypes.startPlayback (REQ-030)
export class Player {
  private run: number | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;
  private latest: PassageMessage | undefined;
  private waiting: readonly PlayedNote[] = [];
  private started: readonly PlayedNote[] = [];
  private isAsking = false;
  /** The audio time at which the first note sounds. */
  private origin = 0;
  /** Drums that were handed over before a stop are still on their way until then. */
  private mutedUntil = 0;
  private shown: ReadonlySet<string> = new Set();

  constructor(
    private readonly output: PlayerOutput,
    private readonly events: PlayerEvents,
  ) {}

  receive(message: PassageMessage): void {
    const { run, passage } = message;
    if (run !== this.run) {
      this.stop();
      this.begin(message);
      return;
    }
    this.isAsking = false;
    this.latest = message;
    this.waiting = [...this.waiting, ...passage.notes];
    // When the host was busy for too long, the music waits instead of rushing.
    this.origin = Math.max(this.origin, this.output.now - passage.from);
  }

  // Ontology: actionTypes.stopPlayback (REQ-030)
  stop(): void {
    if (this.run === undefined) return;
    this.run = undefined;
    this.latest = undefined;
    clearInterval(this.timer);
    this.timer = undefined;
    this.output.silence();
    this.mutedUntil = this.output.now + LOOKAHEAD_S;
    this.show(new Set(), 0);
    this.output.suspend();
  }

  private begin(message: PassageMessage): void {
    const { run, passage } = message;
    this.run = run;
    this.latest = message;
    this.waiting = passage.notes;
    this.started = [];
    this.isAsking = false;
    this.output.start().then(
      () => {
        if (this.run !== run) return;
        this.origin = Math.max(this.output.now, this.mutedUntil) + START_DELAY_S;
        this.timer = setInterval(() => this.tick(run), TICK_MS);
      },
      (error: unknown) => {
        if (this.run === run) this.end(run, `再生できませんでした: ${error instanceof Error ? error.message : String(error)}`);
      },
    );
  }

  private tick(run: number): void {
    const { latest } = this;
    if (!latest || this.output.now < this.mutedUntil) return;
    this.output.unmute();
    const time = this.output.now - this.origin;
    const due = this.waiting.filter(({ at }) => at < time + LOOKAHEAD_S);
    this.waiting = this.waiting.slice(due.length);
    for (const note of due) if (note.sounds > 0) this.output.play(note, this.origin + note.at, note.sounds);

    const heard = time - this.output.latency;
    this.started = [...this.started, ...due].filter(({ at, duration }) => at + duration > heard);
    this.show(new Set(this.started.filter(({ at }) => at <= heard).map(({ noteId }) => noteId)), latest.part);

    if (latest.passage.isLast) {
      if (heard >= latest.passage.until + FADE_S) this.end(run);
    } else if (!this.isAsking && latest.passage.until - time < RESERVE_S) {
      this.isAsking = true;
      this.events.onNeedMore(run);
    }
  }

  // Ontology: actionTypes.endPlayback (REQ-030)
  private end(run: number, problem?: string): void {
    this.stop();
    this.events.onEnd(run, problem);
  }

  private show(noteIds: ReadonlySet<string>, part: number): void {
    if (noteIds.size === this.shown.size && [...noteIds].every((id) => this.shown.has(id))) return;
    this.shown = noteIds;
    this.events.onSounding(noteIds, part);
  }
}
