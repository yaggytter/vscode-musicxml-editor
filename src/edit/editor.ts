import type { PitchView } from '../preview/previewState';
import type { NoteAddress } from '../score/noteAddress';
import { isNote, type NoteInfo, place } from '../score/measure';
import { moveSelection } from '../score/navigate';
import { byPosition, type PercussionInstrument, percussionOf, isPercussionPart } from '../score/percussion';
import { indexScore, type ScoreIndex } from '../score/scoreIndex';
import type { Pitch } from '../score/transposition';
import { valueOfNote } from './changeLength';
import type { Intent } from './intents';
import type { NoteValue } from './noteValue';
import { movePitch, nearestPitch, pitchAbove, pitchFrame, type PitchFrame } from './pitchMoves';
import { reject } from './rejection';
import { applyReplacements, type EditResult, findNote, type NoteContext, readMeasure, type Replacement } from './scoreDraft';
import {
  addChordNote,
  addPercussionChordNote,
  changeDuration,
  changePercussionInstrument,
  changePitch,
  deleteNote,
  enterNote,
  enterPercussionNote,
} from './scoreEdits';

/** What the next entered note will be. */
export interface Entry {
  readonly value: NoteValue | undefined;
  readonly instrument: string | undefined;
}

export interface Outcome {
  readonly replacements: readonly Replacement[];
  readonly selected: NoteAddress;
  readonly entry: Entry;
  /** What to sound, so that the user hears what was selected or edited. */
  readonly heard?: Heard | undefined;
}

/** A note of the edited score, or the instrument chosen for entry. */
export type Heard = { readonly note: NoteAddress } | { readonly instrument: string };

const MIDDLE_OF_TREBLE: Pitch = { step: 'B', alter: 0, octave: 4 };
const MIDDLE_OF_BASS: Pitch = { step: 'D', alter: 0, octave: 3 };
const MIDDLE_OF_C_CLEF: Pitch = { step: 'C', alter: 0, octave: 4 };

/** Turns what the user asked for into one action of the ontology. Throws EditRejection when it is not allowed. */
export function perform(index: ScoreIndex, selected: NoteAddress, view: PitchView, entry: Entry, intent: Intent): Outcome {
  const context = findNote(index, selected);
  const { note } = context.target;
  const instruments = percussionOf(index, selected.part);
  const stay = (next: Partial<Outcome>): Outcome => ({ replacements: [], selected, entry, ...next });
  const edited = (result: EditResult): Outcome => ({
    replacements: result.replacements,
    selected: result.advances ? following(index, result) : result.selected,
    entry,
    heard: { note: result.selected },
  });
  const chosen = (next: Entry): Outcome => stay({ entry: next, heard: next.instrument === undefined ? undefined : { instrument: next.instrument } });

  switch (intent.type) {
    case 'move':
      return moved(moveSelection(index, selected, intent.move), entry);
    case 'shift':
      if (instruments.length > 0 && note.kind !== 'pitched') {
        if (intent.unit !== 'step') reject('ドラム譜では、↑↓ で打楽器を切り替えます。');
        if (note.kind === 'rest') return chosen({ ...entry, instrument: cycled(instruments, entry.instrument, intent.direction) });
        return edited(changePercussionInstrument(index, selected, neighbour(context, instruments, intent.direction), instruments));
      }
      return edited(changePitch(index, selected, inFrame(context, view, (pitch, frame) => movePitch(pitch, intent.unit, intent.direction, frame.fifths))));
    case 'accidental':
      return edited(changePitch(index, selected, inFrame(context, view, (pitch) => ({ ...pitch, alter: intent.alter }))));
    case 'letter':
      if (note.kind === 'rest') {
        const frame = pitchFrame(context.state.pitch, note.staff, view);
        const pitch = frame.toWritten(nearestPitch(intent.step, frame.toView(reference(index, context)), frame.fifths));
        return edited(enterNote(index, selected, pitch, entryValue(entry, context), isPercussionPart(index, selected.part)));
      }
      return edited(changePitch(index, selected, inFrame(context, view, (pitch, frame) => nearestPitch(intent.step, pitch, frame.fifths))));
    case 'addLetter':
      return edited(addChordNote(index, selected, inFrame(context, view, (pitch, frame) => pitchAbove(intent.step, pitch, frame.fifths))));
    case 'length':
      return withLength(index, selected, entry, { name: intent.name, dots: 0 });
    case 'dot': {
      const value = valueOfNote(note, context.state.divisions);
      return withLength(index, selected, entry, { ...value, dots: value.dots === 0 ? 1 : 0 });
    }
    case 'delete':
      // What is left did not change, so there is nothing to hear.
      return { ...edited(deleteNote(index, selected)), heard: undefined };
    case 'instrument':
      return chosen(chooseEntryInstrument(entry, instrumentOf(instruments, intent.id)));
    case 'cycleInstrument':
      return chosen({ ...entry, instrument: cycled(instruments, entry.instrument, intent.direction === 1 ? -1 : 1) });
    case 'enterInstrument':
      return edited(enterPercussionNote(index, selected, instrumentOf(instruments, entryInstrumentFor(instruments, entry)), entryValue(entry, context), instruments));
    case 'addInstrument':
      return edited(addPercussionChordNote(index, selected, instrumentOf(instruments, entryInstrumentFor(instruments, entry)), instruments));
  }
}

/** A selection made with the keyboard. */
export function moved(selected: NoteAddress, entry: Entry): Outcome {
  return { replacements: [], selected, entry, heard: { note: selected } };
}

// Ontology: actionTypes.chooseEntryInstrument (REQ-023)
export function chooseEntryInstrument(entry: Entry, instrument: PercussionInstrument): Entry {
  return { ...entry, instrument: instrument.id };
}

function withLength(index: ScoreIndex, selected: NoteAddress, entry: Entry, value: NoteValue): Outcome {
  const result = changeDuration(index, selected, value);
  return { ...result, entry: { ...entry, value }, heard: { note: result.selected } };
}

function following(index: ScoreIndex, { replacements, selected }: EditResult): NoteAddress {
  return moveSelection(indexScore(applyReplacements(index.source, replacements)), selected, 'next');
}

function entryValue(entry: Entry, { target, state }: NoteContext): NoteValue {
  return entry.value ?? valueOfNote(target.note, state.divisions);
}

/** Computes a pitch as the user sees it, and returns it as the file writes it. */
function inFrame({ target, state }: NoteContext, view: PitchView, change: (pitch: Pitch, frame: PitchFrame) => Pitch): Pitch {
  const { pitch, staff } = target.note;
  if (!pitch) return reject(target.note.kind === 'rest' ? '休符には音高がありません。A〜G で音符を入力できます。' : '打楽器の音には音高がありません。');
  const frame = pitchFrame(state.pitch, staff, view);
  return frame.toWritten(change(frame.toView(pitch), frame));
}

/** The pitch that a new note should be close to: the one before it, or the middle of the staff. */
function reference(index: ScoreIndex, { address, target, placed, state }: NoteContext): Pitch {
  const last = (notes: readonly { note: NoteInfo }[]) =>
    notes.findLast(({ note }) => note.pitch && !note.isChordMember && note.voice === target.note.voice)?.note.pitch;
  const here = last(placed.slice(0, target.index).filter(isNote));
  if (here) return here;
  for (let measure = address.measure - 1; measure >= 0; measure -= 1) {
    const found = last(place(readMeasure(index, address.part, measure)?.items ?? []).filter(isNote));
    if (found) return found;
  }
  const clef = state.settings.get(`clef#${target.note.staff}`) ?? state.settings.get('clef#') ?? '';
  const sign = /<sign[^>]*>\s*(\w+)/.exec(clef)?.[1];
  return sign === 'F' ? MIDDLE_OF_BASS : sign === 'C' ? MIDDLE_OF_C_CLEF : MIDDLE_OF_TREBLE;
}

function instrumentOf(instruments: readonly PercussionInstrument[], id: string | undefined): PercussionInstrument {
  if (instruments.length === 0) reject('打楽器が定義されたパートではありません。');
  const found = instruments.find((item) => item.id === id);
  return found ?? reject('このパートで定義されていない打楽器です。');
}

function cycled(instruments: readonly PercussionInstrument[], id: string | undefined, direction: 1 | -1): string | undefined {
  if (instruments.length === 0) return reject('打楽器のパートではありません。');
  const ordered = byPosition(instruments);
  const position = Math.max(0, ordered.findIndex((item) => item.id === id));
  return ordered[(position - direction + ordered.length) % ordered.length]?.id;
}

/** The instrument above or below on the staff, without those that already sound here. */
function neighbour({ placed, target }: NoteContext, instruments: readonly PercussionInstrument[], direction: 1 | -1): PercussionInstrument {
  const taken = placed
    .filter(isNote)
    .filter(({ index, onset }) => index !== target.index && onset === target.onset)
    .map(({ note }) => note.instrument)
    // The way up and down starts from its own place, also when it sounds twice, as in a flam.
    .filter((id) => id !== target.note.instrument);
  const ordered = byPosition(instruments).filter(({ id }) => !taken.includes(id));
  if (!target.note.instrument) return ordered[0] ?? reject('打楽器が定義されていません。');
  const position = ordered.findIndex(({ id }) => id === target.note.instrument);
  return ordered[position - direction] ?? reject('これ以上は切り替えられる打楽器がありません。');
}

/** The entry instrument that applies to a part, for display. */
export function entryInstrumentFor(instruments: readonly PercussionInstrument[], entry: Entry): string | undefined {
  return instruments.find(({ id }) => id === entry.instrument)?.id ?? byPosition(instruments)[0]?.id;
}
