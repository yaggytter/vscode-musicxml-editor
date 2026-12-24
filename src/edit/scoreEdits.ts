import type { NoteAddress } from '../score/noteAddress';
import { chordOf, isNote, type Item, NOTE_ORDER, place, type PlacedNote } from '../score/measure';
import type { PercussionInstrument } from '../score/percussion';
import type { ScoreIndex } from '../score/scoreIndex';
import type { Pitch } from '../score/transposition';
import { childText, escapeXml, parseElement, setChildren } from '../score/xmlTree';
import { fixAccidentals } from './accidentals';
import { rebeam, rebeamGraces } from './beams';
import { changeLength, cutTie, cutTieBeyond, requireResizable } from './changeLength';
import type { NoteValue } from './noteValue';
import { children, mapNotations, newItem, notationsOf, addNotations, pitchXml, set, toRest, withSound } from './noteXml';
import { reject } from './rejection';
import { type EditResult, findNote, type NoteContext, noteNumber, readMeasure, replaceMeasure, type Replacement } from './scoreDraft';
import { moveSlurEnds } from './slurs';
import { addressOf, tiedChain, tiedNote } from './ties';

const LOWEST_OCTAVE = 0;
const HIGHEST_OCTAVE = 9;

// Ontology: actionTypes.changePitch (REQ-020, NFR-001)
export function changePitch(index: ScoreIndex, address: NoteAddress, pitch: Pitch): EditResult {
  const context = findNote(index, address);
  if (context.target.note.kind !== 'pitched') reject('音高を変えられるのは、音高のある音符だけです。');
  requireRange(pitch);

  const chain = tiedChain(index, address);
  const measures = [...new Set(chain.map(({ measure }) => measure))];
  const replacements = measures.flatMap((measure) => {
    const notes = chain.filter((item) => item.measure === measure);
    const first = findNote(index, notes[0] ?? address);
    const changed = notes.map(({ note }) => first.placed.filter(isNote)[note]).filter((item) => item !== undefined);
    const items = first.measure.items.map((item, position): Item => {
      const note = changed.find((candidate) => candidate.index === position);
      if (!note) return item;
      const moved = withSound(item.xml, pitchXml(pitch));
      return { ...item, xml: hasFreeStem(first, note) ? set(moved, 'stem', undefined) : moved };
    });
    const affected = [pitch, ...changed.flatMap(({ note }) => note.pitch ?? [])];
    const edited = changed.find(({ note }) => !note.tiesFrom)?.index ?? changed[0]?.index;
    return replaceMeasure(index, address.part, measure, fixAccidentals(items, first.target.note.staff, affected, edited, first.startState));
  });
  return { replacements, selected: address };
}

/** A stem may turn when its note moves, unless a beam or a second voice decides its direction. */
function hasFreeStem({ placed }: NoteContext, { index, note }: PlacedNote): boolean {
  const voices = new Set(placed.flatMap((item) => (item.note?.staff === note.staff ? [item.note.voice] : [])));
  return voices.size === 1 && chordOf(placed, index).every((item) => !item.note.beam);
}

// Ontology: actionTypes.changePercussionInstrument (REQ-021, NFR-001)
export function changePercussionInstrument(
  index: ScoreIndex,
  address: NoteAddress,
  instrument: PercussionInstrument,
  instruments: readonly PercussionInstrument[],
): EditResult {
  const { target, measure } = findNote(index, address);
  if (target.note.kind !== 'percussion') reject('打楽器を切り替えられるのは、打楽器の音だけです。');
  if (!target.note.instrument) reject('この音符には打楽器の指定がないため、切り替えられません。');
  requireOwnInstrument(instrument, instruments);
  const chain = tiedChain(index, address);
  const isTaken = chain.some((item) => {
    const tied = findNote(index, item);
    return tied.chord.some((member) => member.index !== tied.target.index && member.note.instrument === instrument.id);
  });
  if (isTaken) reject('同じ打楽器の音が、ここにすでにあります。');
  const replacements = [...new Set(chain.map((item) => item.measure))].flatMap((number) => {
    const items = number === address.measure ? measure.items : (readMeasure(index, address.part, number)?.items ?? []);
    const changed = chain.filter((item) => item.measure === number).map(({ note }) => note);
    const isChanged = (position: number) => items[position]?.name === 'note' && changed.includes(noteNumber(items, position));
    return replaceMeasure(index, address.part, number, items.map((item, position) =>
      isChanged(position) ? { ...item, xml: withInstrument(item.xml, instrument) } : item));
  });
  return { replacements, selected: address };
}

// Ontology: actionTypes.changeDuration (REQ-022, NFR-001)
export function changeDuration(index: ScoreIndex, address: NoteAddress, value: NoteValue): EditResult {
  const context = findNote(index, address);
  requireResizable(context);
  return resized(index, context, value);
}

// Ontology: actionTypes.enterNote (REQ-023, NFR-001)
export function enterNote(index: ScoreIndex, address: NoteAddress, pitch: Pitch, value: NoteValue, isPercussionPart: boolean): EditResult {
  const context = findNote(index, address);
  requireRest(context);
  if (isPercussionPart) reject('打楽器のパートには、音高のある音符を入力できません。');
  requireRange(pitch);
  return { ...resized(index, context, value, (xml) => withSound(xml, pitchXml(pitch)), pitch), advances: true };
}

// Ontology: actionTypes.enterPercussionNote (REQ-023, NFR-001)
export function enterPercussionNote(
  index: ScoreIndex,
  address: NoteAddress,
  instrument: PercussionInstrument,
  value: NoteValue,
  instruments: readonly PercussionInstrument[],
): EditResult {
  const context = findNote(index, address);
  requireRest(context);
  requireOwnInstrument(instrument, instruments);
  return { ...resized(index, context, value, (xml) => withInstrument(xml, instrument)), advances: true };
}

// Ontology: actionTypes.addChordNote (REQ-024, NFR-001)
export function addChordNote(index: ScoreIndex, address: NoteAddress, pitch: Pitch): EditResult {
  const context = findNote(index, address);
  if (context.target.note.kind !== 'pitched') reject('和音の音を加えられるのは、音高のある音符だけです。');
  requireRange(pitch);
  const isSame = ({ note }: PlacedNote) =>
    note.pitch?.step === pitch.step && note.pitch.alter === pitch.alter && note.pitch.octave === pitch.octave;
  if (context.chord.some(isSame)) reject('同じ音が、この和音にすでにあります。');
  return joinChord(index, context, pitchXml(pitch), (xml) => xml, pitch);
}

// Ontology: actionTypes.addPercussionChordNote (REQ-024, NFR-001)
export function addPercussionChordNote(
  index: ScoreIndex,
  address: NoteAddress,
  instrument: PercussionInstrument,
  instruments: readonly PercussionInstrument[],
): EditResult {
  const context = findNote(index, address);
  if (context.target.note.kind !== 'percussion') reject('打楽器の音を加えられるのは、打楽器の音だけです。');
  requireOwnInstrument(instrument, instruments);
  if (context.chord.some(({ note }) => note.instrument === instrument.id)) reject('同じ打楽器の音が、ここにすでにあります。');
  return joinChord(index, context, unpitchedXml(instrument), (xml) => withInstrument(xml, instrument));
}

// Ontology: actionTypes.deleteNote (REQ-025, NFR-001)
export function deleteNote(index: ScoreIndex, address: NoteAddress): EditResult {
  const context = findNote(index, address);
  const { target, chord, measure, startState } = context;
  if (target.note.kind === 'rest') reject('休符は削除できません。');

  const { items, selected } =
    chord.length > 1 ? removeMember(context) : target.note.isGrace ? removeGrace(context) : { items: restInPlace(context), selected: target.index };
  const beamed = target.note.isGrace || chord.length > 1
    ? items
    : rebeam(items, target.note.voice, target.onset, target.end, startState);
  const pitches = target.note.pitch ? [target.note.pitch] : [];
  const { own, others } = cutTies(index, address);
  const untied = own.reduce<readonly Item[]>((result, { note, type }) => {
    // Numbers after a removed note move up by one.
    const isShifted = result.length < measure.items.length && note > address.note;
    return cutTie(result, isShifted ? note - 1 : note, type);
  }, beamed);
  const done = fixAccidentals(untied, target.note.staff, pitches, undefined, startState);
  return {
    replacements: [...replaceMeasure(index, address.part, address.measure, done), ...others],
    selected: addressOf(address, done, neighbourAt(done, selected, target.note.voice)),
  };
}

function restInPlace({ measure, target }: NoteContext): readonly Item[] {
  return replaceItem(measure.items, target.index, toRest);
}

function removeGrace({ measure, target }: NoteContext): { items: readonly Item[]; selected: number } {
  const { voice } = target.note;
  const left = measure.items.toSpliced(target.index, 1);
  const slurred = moveSlurEnds(left, notationsOf(target.xml, 'slur'), voice, target.index);
  return { items: rebeamGraces(slurred, voice, target.index), selected: target.index };
}

/** The item to select after a removal: preferably in the same voice, what follows first. */
function neighbourAt(items: readonly Item[], index: number, voice: string): number {
  const notes = place(items).filter(isNote);
  const own = notes.filter(({ note }) => note.voice === voice);
  const near = (candidates: readonly PlacedNote[]) => candidates.find((item) => item.index >= index) ?? candidates.at(-1);
  return (near(own) ?? near(notes))?.index ?? index;
}

function removeMember({ measure, target, chord }: NoteContext): { items: readonly Item[]; selected: number } {
  const [first, second] = chord;
  if (!first || !second || target !== first && target.index !== first.index) {
    // A slur belongs to the whole chord, wherever it is written.
    const slurs = notationsOf(target.xml, 'slur');
    const head = first?.index ?? target.index - 1;
    const items = replaceItem(measure.items, head, (xml) => addNotations(xml, slurs)).toSpliced(target.index, 1);
    return { items, selected: chord.findLast(({ index }) => index < target.index)?.index ?? head };
  }
  // The first note carries what belongs to the whole chord, so the next one takes its place there.
  const promoted = takeOver(first.xml, second.xml);
  return { items: replaceItem(measure.items, first.index, () => promoted).toSpliced(second.index, 1), selected: first.index };
}

function takeOver(first: string, second: string): string {
  const names = ['tie', 'instrument', 'accidental', 'notehead', 'notehead-text'];
  const sound = ['pitch', 'unpitched'].flatMap((name) => children(second, name))[0] ?? '<rest/>';
  const replaced = names.reduce((xml, name) => setChildren(xml, name, children(second, name), NOTE_ORDER), withSound(first, sound));
  // Fingerings and the like belong to one note, slurs and articulations to the chord.
  const shared = mapNotations(replaced, (item) => (['tied', 'technical'].includes(parseElement(item).name) ? undefined : item));
  const own = notationsOf(second).filter((item) => !notationsOf(shared).includes(item));
  return addNotations(shared, own);
}

function cutTies(index: ScoreIndex, address: NoteAddress) {
  const cuts = (['previous', 'next'] as const).flatMap((direction) => {
    const partner = tiedNote(index, address, direction);
    return partner ? [{ ...partner, type: direction === 'next' ? ('stop' as const) : ('start' as const) }] : [];
  });
  return {
    own: cuts.filter(({ measure }) => measure === address.measure),
    others: cuts.filter(({ measure }) => measure !== address.measure).flatMap(({ part, measure, note, type }): readonly Replacement[] =>
      replaceMeasure(index, part, measure, cutTieBeyond(index, { part, measure, note }, readMeasure(index, part, measure)?.items ?? [], type)),
    ),
  };
}

function resized(index: ScoreIndex, context: NoteContext, value: NoteValue, sound?: (xml: string) => string, pitch?: Pitch): EditResult {
  const { address, target, startState } = context;
  const { items, neighbours } = changeLength(index, context, value, sound);
  const at = place(items).filter(isNote)[address.note];
  const fixed = pitch && at ? fixAccidentals(items, target.note.staff, [pitch], at.index, startState) : items;
  const stemmed = at && sound ? withVoiceStem(fixed, at.index) : fixed;
  return { replacements: [...replaceMeasure(index, address.part, address.measure, stemmed), ...neighbours], selected: address };
}

/** With two voices on a staff, a new note takes the stem direction of its voice. */
function withVoiceStem(items: readonly Item[], index: number): readonly Item[] {
  const placed = place(items);
  const note = placed[index]?.note;
  if (!note) return items;
  const others = placed.filter(isNote).filter((item) => item.index !== index && item.note.staff === note.staff);
  const voices = [...new Set([note.voice, ...others.map((item) => item.note.voice)])].toSorted((a, b) => Number(a) - Number(b));
  if (voices.length < 2) return items;
  const stem = others.find((item) => item.note.voice === note.voice && item.note.stem)?.note.stem ?? (voices[0] === note.voice ? 'up' : 'down');
  return replaceItem(items, index, (xml) => set(xml, 'stem', `<stem>${stem}</stem>`));
}

function joinChord(index: ScoreIndex, context: NoteContext, sound: string, finish: (xml: string) => string, pitch?: Pitch): EditResult {
  const { address, chord, measure, target, startState } = context;
  const last = chord.at(-1) ?? target;
  const kept = ['grace', 'cue', 'duration', 'voice', 'type', 'dot', 'time-modification', 'stem', 'staff'];
  const source = chord[0]?.xml ?? target.xml;
  const parts = kept.flatMap((name) => children(source, name));
  const isFront = (part: string) => /^<(?:grace|cue)\b/.test(part);
  const [front, others] = [parts.filter(isFront), parts.filter((part) => !isFront(part))];
  const xml = finish(`<note>${front.join('')}<chord/>${sound}${others.join('')}</note>`);
  const at = last.index + 1;
  const items = measure.items.toSpliced(at, 0, newItem(measure.items, xml));
  const fixed = pitch ? fixAccidentals(items, target.note.staff, [pitch], at, startState) : items;
  return {
    replacements: replaceMeasure(index, address.part, address.measure, fixed),
    selected: { ...address, note: noteNumber(fixed, at) },
  };
}

function requireRange({ octave }: Pitch): void {
  if (octave < LOWEST_OCTAVE || octave > HIGHEST_OCTAVE) reject('オクターブ 0〜9 の範囲を超えるため、これ以上は動かせません。');
}

function requireRest({ target }: NoteContext): void {
  if (target.note.kind !== 'rest') reject('音符を入力できるのは休符だけです。');
  if (target.note.isInTuplet) reject('連符の中には入力できません。');
}

function requireOwnInstrument({ id }: PercussionInstrument, instruments: readonly PercussionInstrument[]): void {
  if (!instruments.some((item) => item.id === id)) reject('このパートで定義されていない打楽器です。');
}

function unpitchedXml({ displayStep, displayOctave }: PercussionInstrument): string {
  return `<unpitched><display-step>${displayStep}</display-step><display-octave>${displayOctave}</display-octave></unpitched>`;
}

function withInstrument(xml: string, instrument: PercussionInstrument): string {
  const sounded = set(withSound(xml, unpitchedXml(instrument)), 'instrument', `<instrument id="${escapeXml(instrument.id)}"/>`);
  if (childText(parseElement(sounded), 'notehead') === instrument.notehead) return sounded;
  return set(sounded, 'notehead', instrument.notehead && `<notehead>${escapeXml(instrument.notehead)}</notehead>`);
}

function replaceItem(items: readonly Item[], index: number, change: (xml: string) => string): readonly Item[] {
  return items.map((item, position) => (position === index ? { ...item, xml: change(item.xml) } : item));
}
