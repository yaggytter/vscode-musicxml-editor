import { createHash } from 'node:crypto';
import { type Entry, type Heard, moved, type Outcome, perform } from '../edit/editor';
import type { Intent } from '../edit/intents';
import { reject } from '../edit/rejection';
import { applyReplacements, findNote, type Replacement } from '../edit/scoreDraft';
import { trackOffset } from '../edit/trackOffset';
import { Performance } from '../playback/performance';
import { inspectSource } from '../score/inspectSource';
import { drumSound, type MidiSound, partSounds } from '../score/midiSound';
import { firstNote, noteAtOffset, noteRange } from '../score/navigate';
import type { NoteAddress } from '../score/noteAddress';
import { indexScore, type Range, type ScoreIndex } from '../score/scoreIndex';
import type { PitchView } from './previewState';

/** An action that was worked out but not written yet. */
export interface Plan extends Outcome {
  readonly source: string;
}

interface MeasurePlace {
  readonly part: number;
  readonly measure: number;
}

const NO_ENTRY: Entry = { value: undefined, instrument: undefined };

/** The selection and the entry settings of one preview, kept in step with the text of the score. */
// Ontology: objectTypes.ScorePreview (REQ-010, REQ-011)
export class ScoreSession {
  private source: string;
  private cachedIndex: ScoreIndex | undefined;
  /** Texts known to be readable scores. Checking a large score again takes too long after every edit. */
  private readonly readable = new Set<string>();
  private address: NoteAddress | undefined;
  /** Where the selected note is in the text, until the changed text is read again. */
  private anchor: number | undefined;
  private entrySettings = NO_ENTRY;
  private readonly changedAt = new Map<string, number>();
  private replacedAt = 0;

  constructor(source: string) {
    this.source = source;
  }

  get text(): string {
    return this.source;
  }

  get entry(): Entry {
    return this.entrySettings;
  }

  get selected(): NoteAddress | undefined {
    if (this.anchor !== undefined) {
      const index = this.index;
      if (!index) return undefined;
      this.address = noteAtOffset(index, this.anchor);
      this.anchor = undefined;
    }
    return this.address;
  }

  get selectedRange(): Range | undefined {
    const { selected, index } = this;
    return selected && index && noteRange(index, selected);
  }

  /** Undefined while the text cannot be read as a score. */
  get index(): ScoreIndex | undefined {
    if (this.cachedIndex) return this.cachedIndex;
    const key = hashOf(this.source);
    if (!this.readable.has(key)) {
      if (inspectSource(this.source).sourceState !== 'readable') return undefined;
      this.readable.add(key);
    }
    this.cachedIndex = indexScore(this.source);
    return this.cachedIndex;
  }

  isKnownReadable(source: string): boolean {
    return this.readable.has(hashOf(source));
  }

  // Ontology: actionTypes.selectNote (REQ-010, REQ-011)
  select(address: NoteAddress, drawnRevision: number): void {
    const index = this.requireIndex();
    const changed = Math.max(this.replacedAt, this.changedAt.get(keyOf(address)) ?? 0);
    if (changed > drawnRevision) reject('この小節は表示したあとに変わっています。表示が更新されてから、もう一度選んでください。');
    findNote(index, address);
    this.moveTo(address);
  }

  // Ontology: actionTypes.followSourceCursor (REQ-011)
  followCursor(offset: number): boolean {
    const found = this.index && noteAtOffset(this.index, offset);
    if (!found) return false;
    this.moveTo(found);
    return true;
  }

  /** Works out what an intent does. The caller writes the text and then accepts the plan. */
  plan(intent: Intent, view: PitchView): Plan {
    const index = this.requireIndex();
    const { selected } = this;
    if (!selected) {
      const first = intent.type === 'move' ? firstNote(index) : undefined;
      if (!first) return reject('先に音符か休符を選んでください。');
      return { ...moved(first, this.entrySettings), source: this.source };
    }
    const outcome = perform(index, selected, view, this.entrySettings, intent);
    return { ...outcome, source: applyReplacements(this.source, outcome.replacements) };
  }

  accept({ source, replacements, selected, entry }: Plan, revision: number): readonly number[] {
    const measures = replacements.length > 0 ? this.replaceMeasures(source, replacements, revision) : [];
    // An edit of a readable score stays readable.
    if (replacements.length > 0) this.readable.add(hashOf(source));
    this.entrySettings = entry;
    this.moveTo(selected);
    // A measure that held nothing but the deleted note has no neighbour to select.
    if (!this.selectedRange) this.address = undefined;
    return measures;
  }

  /** How a note or an instrument sounds. Undefined for rests. */
  // Ontology: actionTypes.selectNote (REQ-031)
  soundOf(heard: Heard): MidiSound | undefined {
    const { index, selected } = this;
    if (!index) return undefined;
    if ('instrument' in heard) return selected && drumSound(index, selected.part, heard.instrument);
    const { target, state } = findNote(index, heard.note);
    return partSounds(index, heard.note.part)(target, state);
  }

  /** Reads the score as it is now, from the selected note on. */
  // Ontology: actionTypes.startPlayback (REQ-030)
  startPerformance(): Performance {
    return new Performance(this.requireIndex(), this.selected);
  }

  /** Undo and redo of edits made in the score: only the measures they touch change. Undefined if they touch more. */
  stepBack(source: string, replacements: readonly Replacement[], revision: number): readonly number[] | undefined {
    const { index } = this;
    const { selected } = this;
    if (!index || !replacements.every(({ start, end }) => placesOf(index, start, end).length > 0)) return undefined;
    const next = indexScore(source);
    // When measures come or go, the numbers of all later ones change.
    const hasSameMeasures = next.parts.length === index.parts.length && next.parts.every((part, number) => part.measures.length === index.parts[number]?.measures.length);
    if (!hasSameMeasures) return undefined;
    const measures = this.replaceMeasures(source, replacements, revision);
    const now = this.index;
    this.anchor = undefined;
    this.address = selected && now ? nearestExisting(now, selected) : undefined;
    return measures;
  }

  /** The text changed outside the score, for example by typing. */
  replaceText(source: string, changes: readonly Replacement[], revision: number): void {
    const offset = this.anchor ?? (this.address && this.cachedIndex ? noteRange(this.cachedIndex, this.address)?.start : undefined);
    this.anchor =
      offset === undefined
        ? undefined
        : trackOffset(offset, changes.map(({ start, end, text }) => ({ rangeOffset: start, rangeLength: end - start, text })));
    this.address = undefined;
    this.source = source;
    this.cachedIndex = undefined;
    this.replacedAt = revision;
  }

  private replaceMeasures(source: string, replacements: readonly Replacement[], revision: number): readonly number[] {
    const { index } = this;
    const places = index ? replacements.flatMap(({ start, end }) => placesOf(index, start, end)) : [];
    for (const place of places) this.changedAt.set(keyOf(place), revision);
    this.source = source;
    this.cachedIndex = undefined;
    return [...new Set(places.map(({ measure }) => measure))];
  }

  private moveTo(address: NoteAddress): void {
    this.address = address;
    this.anchor = undefined;
  }

  private requireIndex(): ScoreIndex {
    return this.index ?? reject('ソースを楽譜として読めないため、操作できません。ソースの問題を直してください。');
  }
}

function hashOf(source: string): string {
  return createHash('sha1').update(source).digest('base64');
}

function keyOf({ part, measure }: MeasurePlace): string {
  return `${part}-${measure}`;
}

/** The measures that a range of the text touches. Empty when it reaches outside the measures. */
function placesOf(index: ScoreIndex, start: number, end: number): readonly MeasurePlace[] {
  const part = index.parts.findIndex((range) => range.start <= start && end <= range.end);
  const measures = index.parts[part]?.measures ?? [];
  const first = measures.findIndex((range) => range.start <= start && start < range.end);
  const last = measures.findIndex((range) => range.start <= end && end <= range.end);
  if (first < 0 || last < 0) return [];
  return Array.from({ length: Math.max(first, last) - first + 1 }, (_, offset) => ({ part, measure: first + offset }));
}

function nearestExisting(index: ScoreIndex, address: NoteAddress): NoteAddress | undefined {
  for (let { note } = address; note >= 0; note -= 1) {
    if (noteRange(index, { ...address, note })) return { ...address, note };
  }
  return undefined;
}
