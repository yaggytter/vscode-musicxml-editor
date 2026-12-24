import { readMeasure } from '../edit/scoreDraft';
import { isNote, type Item, place, type PlacedItem } from '../score/measure';
import { type MidiSound, partSounds, type SoundOf } from '../score/midiSound';
import { type NoteAddress, noteId } from '../score/noteAddress';
import { foldAttributes, type PartState, stateBeforeMeasure } from '../score/partState';
import { type ScoreIndex, textOf } from '../score/scoreIndex';
import { playOrder } from './playOrder';
import { DEFAULT_TEMPO, mayChangeTempo, secondsBetween, type TempoChange, tempoChanges } from './tempo';

/** A note to play. Times are in seconds from the start of playing. */
export interface PlayedNote extends MidiSound {
  readonly noteId: string;
  readonly at: number;
  /** How long the note itself lasts, to show it in the score. */
  readonly duration: number;
  /** How long it sounds, with the notes tied to it. 0 for a note that a tie already sounds. */
  readonly sounds: number;
}

/** A piece of the score to play. */
export interface Passage {
  readonly from: number;
  readonly until: number;
  readonly notes: readonly PlayedNote[];
  readonly isLast: boolean;
}

/** A note of a measure, in quarter notes from its start. */
interface BarNote {
  readonly id: string;
  readonly part: number;
  readonly onset: number;
  readonly length: number;
  /** Nothing follows in the measure of its own part. */
  readonly isAtEnd: boolean;
  readonly tiesTo: boolean;
  readonly tiesFrom: boolean;
  readonly sound: MidiSound;
}

interface Bar {
  readonly length: number;
  readonly changes: readonly TempoChange[];
  readonly notes: readonly BarNote[];
}

interface PlayedBar extends Bar {
  readonly start: number;
  readonly startTempo: number;
}

const EPSILON = 1e-6;
/** Triplets are often rounded to whole divisions. */
const TIE_TOLERANCE = 0.02;
const FOUR_FOUR = 4;

/** Reads a score measure by measure as it is played, so that long scores start at once. */
// Ontology: actionTypes.startPlayback (REQ-030)
export class Performance {
  private readonly order: readonly number[];
  private readonly sounds: readonly SoundOf[];
  private readonly states: PartState[][];
  private readonly bars = new Map<number, Bar>();
  /** The measures played so far and those looked at for ties, by their place in the order. */
  private readonly played = new Map<number, PlayedBar>();
  /** Notes that sound as a part of the note before them, by place in the order and id. */
  private readonly covered = new Set<string>();
  private readonly first: number;
  private readonly firstOnset: number;
  private position: number;

  constructor(
    private readonly index: ScoreIndex,
    from?: NoteAddress,
  ) {
    this.order = playOrder(index);
    this.sounds = index.parts.map((_, part) => partSounds(index, part));
    this.states = index.parts.map(() => []);
    // An ending or a coda can leave a measure out. Then the next one that is played comes first.
    const reached = from ? this.order.indexOf(from.measure) : 0;
    const later = from && reached < 0 ? this.order.findIndex((measure) => measure >= from.measure) : reached;
    this.first = later < 0 ? this.order.length : later;
    this.position = this.first;
    this.firstOnset = from && reached >= 0 ? this.onsetOf(from) : 0;
  }

  /** The next piece, at least this long unless the score ends. */
  next(seconds: number): Passage {
    const from = this.startOf(this.position);
    const notes: PlayedNote[] = [];
    let until = from;
    while (this.position < this.order.length && until - from < seconds - EPSILON) {
      notes.push(...this.notesOf(this.position));
      this.position += 1;
      until = this.startOf(this.position);
    }
    return { from, until, notes: notes.toSorted((a, b) => a.at - b.at), isLast: this.position >= this.order.length };
  }

  private notesOf(position: number): readonly PlayedNote[] {
    const bar = this.barAt(position);
    if (!bar) return [];
    const isBeforeStart = ({ onset }: BarNote) => position === this.first && onset < this.firstOnset - EPSILON;
    return bar.notes.filter((note) => !isBeforeStart(note)).map((note) => ({
      ...note.sound,
      noteId: note.id,
      at: bar.start + this.seconds(bar, 0, note.onset),
      duration: this.seconds(bar, note.onset, note.onset + note.length),
      sounds: this.covered.has(`${position} ${note.id}`) ? 0 : this.soundingLength(position, bar, note),
    }));
  }

  /** Follows the ties, and marks the notes that they reach. */
  private soundingLength(position: number, bar: PlayedBar, first: BarNote): number {
    let total = 0;
    let at = position;
    let current: PlayedBar | undefined = bar;
    let note: BarNote | undefined = first;
    while (current && note) {
      total += this.seconds(current, note.onset, note.onset + note.length);
      if (!note.tiesTo || note.length <= 0) break;
      const end: number = note.onset + note.length;
      // Another part can have a longer measure, so the part itself says where its measure ends.
      const isAtEnd: boolean = note.isAtEnd;
      if (isAtEnd) at += 1;
      current = isAtEnd ? this.barAt(at) : current;
      const onset: number = isAtEnd ? 0 : end;
      note = current?.notes.find(
        (next) =>
          next.tiesFrom && next.part === first.part && next.sound.key === first.sound.key && Math.abs(next.onset - onset) < TIE_TOLERANCE && !this.covered.has(`${at} ${next.id}`),
      );
      if (note) this.covered.add(`${at} ${note.id}`);
    }
    return total;
  }

  private seconds(bar: PlayedBar, from: number, to: number): number {
    const tempo = bar.changes.findLast(({ onset }) => onset <= from + EPSILON)?.tempo ?? bar.startTempo;
    return secondsBetween(bar.changes.filter(({ onset }) => onset > from + EPSILON), tempo, from, to);
  }

  private startOf(position: number): number {
    if (position === this.first) return 0;
    const before = this.barAt(position - 1);
    return before ? before.start + this.seconds(before, 0, before.length) : 0;
  }

  private barAt(position: number): PlayedBar | undefined {
    const known = this.played.get(position);
    const measure = this.order[position];
    if (known || measure === undefined) return known;
    const bar = this.readBar(measure);
    const before = position === this.first ? undefined : this.barAt(position - 1);
    const startTempo = before ? (before.changes.at(-1)?.tempo ?? before.startTempo) : this.tempoBefore(position);
    const start = before ? this.startOf(position) : 0;
    const played: PlayedBar = { ...bar, start, startTempo };
    // Playing starts at the selected note, so the measure itself started earlier.
    const moved = before ? played : { ...played, start: -this.seconds(played, 0, this.firstOnset) };
    this.played.set(position, moved);
    return moved;
  }

  private tempoBefore(position: number): number {
    for (let earlier = position - 1; earlier >= 0; earlier -= 1) {
      const measure = this.order[earlier] ?? 0;
      const mayChange = this.index.parts.some(({ measures }) => measures[measure] && mayChangeTempo(textOf(this.index, measures[measure])));
      const last = mayChange ? this.readBar(measure).changes.at(-1) : undefined;
      if (last) return last.tempo;
    }
    return DEFAULT_TEMPO;
  }

  private onsetOf(address: NoteAddress): number {
    // Rests are not among the notes to play, so the place is read from the measure.
    return this.placedItems(address.part, address.measure).filter(isNote)[address.note]?.onset ?? 0;
  }

  private readBar(measure: number): Bar {
    const known = this.bars.get(measure);
    if (known) return known;
    const parts = this.index.parts.map((_, part) => this.readPart(part, measure));
    const length = Math.max(0, ...parts.map((part) => part.length));
    const bar: Bar = {
      length: length > EPSILON ? length : this.usualLength(measure),
      changes: parts.flatMap(({ changes }) => changes).toSorted((a, b) => a.onset - b.onset),
      notes: parts.flatMap(({ notes }) => notes),
    };
    this.bars.set(measure, bar);
    return bar;
  }

  private readPart(part: number, measure: number): Bar {
    const items = this.placedItems(part, measure);
    const length = Math.max(0, ...items.map(({ end }) => end));
    const soundOf = this.sounds[part];
    let state = this.stateBefore(part, measure);
    let number = -1;
    const notes: BarNote[] = [];
    for (const item of items) {
      if (item.name === 'attributes') state = foldAttributes(state, item.xml);
      if (!isNote(item)) continue;
      number += 1;
      const sound = item.note.isGrace || item.note.isCue ? undefined : soundOf?.(item, state);
      if (!sound) continue;
      notes.push({
        id: noteId({ part, measure, note: number }),
        part,
        onset: item.onset,
        length: item.end - item.onset,
        isAtEnd: item.end >= length - TIE_TOLERANCE,
        tiesTo: item.note.tiesTo,
        tiesFrom: item.note.tiesFrom,
        sound,
      });
    }
    return { length, changes: tempoChanges(items, positive(state.divisions)), notes };
  }

  private usualLength(measure: number): number {
    const time = this.index.parts.length > 0 ? this.stateBefore(0, measure + 1).time : undefined;
    return time ? (time.beats * FOUR_FOUR) / time.beatType : FOUR_FOUR;
  }

  private placedItems(part: number, measure: number): readonly PlacedItem[] {
    const items = readMeasure(this.index, part, measure)?.items ?? [];
    return placeInQuarters(items, this.stateBefore(part, measure).divisions);
  }

  /** What the attributes say before a measure. Kept, since every measure builds on the one before. */
  private stateBefore(part: number, measure: number): PartState {
    const known = (this.states[part] ??= []);
    known[0] ??= stateBeforeMeasure(this.index, part, 0);
    for (let next = known.length; next <= measure; next += 1) {
      const ranges = this.index.parts[part]?.measures[next - 1]?.attributes ?? [];
      known[next] = ranges.reduce((state, range) => foldAttributes(state, textOf(this.index, range)), known[next - 1] as PartState);
    }
    return known[measure] as PartState;
  }
}

/** Places the items in quarter notes, also when the divisions change on the way. */
function placeInQuarters(items: readonly Item[], startDivisions: number): readonly PlacedItem[] {
  let divisions = positive(startDivisions);
  let position = 0;
  let chordOnset = 0;
  return place(items).map((item) => {
    if (item.name === 'attributes') divisions = positive(Number(/<divisions[^>]*>\s*([\d.]+)/.exec(item.xml)?.[1] ?? divisions));
    const length = (item.end - item.onset) / divisions;
    if (item.note?.isChordMember && !item.note.isGrace) return { ...item, onset: chordOnset, end: chordOnset + length };
    const onset = position;
    position += length;
    if (item.note && !item.note.isGrace) chordOnset = onset;
    return { ...item, onset, end: position };
  });
}

function positive(divisions: number): number {
  return divisions > 0 ? divisions : 1;
}
