import type { NoteAddress } from '../score/noteAddress';
import { chordOf, isNote, type Item, NOTE_ORDER, type NoteInfo, place, type PlacedItem, type PlacedNote, readNote } from '../score/measure';
import { type PartState, stateBeforeMeasure } from '../score/partState';
import type { ScoreIndex } from '../score/scoreIndex';
import { child, childNumber, parseElement, setChildren } from '../score/xmlTree';
import { fixAccidentals } from './accidentals';
import { rebeam } from './beams';
import { changesDivisions, finerFactor, refineMeasure, restoreDivisions } from './divisions';
import { type NoteValue, quartersOf, splitForNotes, splitForRests, valueOf } from './noteValue';
import { addNotations, children, newItem, notationsOf, pitchXml, restXml, set, withLength, withoutTie } from './noteXml';
import { reject } from './rejection';
import { type NoteContext, readMeasure, replaceMeasure, type Replacement } from './scoreDraft';
import { dropSlurs, pairSlurs } from './slurs';
import { tiedNote } from './ties';

const NOT_CONTIGUOUS = 'この長さには変えられません。長さの変わる範囲が、同じ声部の音符と休符だけで続いていません。';
const NOT_WRITABLE = 'この長さには変えられません。残りの長さを音符で表せません。';

/** Moving these in time would change what follows them. */
const FIXED_IN_TIME = ['attributes', 'sound', 'figured-bass'];

interface Output extends Item {
  /** Position in the original measure, to find tie partners. */
  readonly from?: number;
  /** The only side on which a piece of a split note is tied to other notes. */
  readonly tieSide?: 'start' | 'stop';
}

export interface Lengthened {
  readonly items: readonly Item[];
  /** Changes in the measures next to this one. */
  readonly neighbours: readonly Replacement[];
}

/**
 * Gives a note or rest a new length. Shorter leaves rests, longer takes the time from
 * what follows in the voice. The rest of the measure keeps its place in time.
 */
export function changeLength(index: ScoreIndex, context: NoteContext, value: NoteValue, sound?: (xml: string) => string): Lengthened {
  const { address, target, startState } = context;
  if (!sound && isAlready(value, context)) return { items: context.measure.items, neighbours: [] };
  if (changesDivisions(context.placed)) reject(NOT_CONTIGUOUS);
  const wanted = quartersOf(value) * startState.divisions;
  const factor = finerFactor(wanted) ?? reject(NOT_WRITABLE);
  const measure = factor === 1 ? context.measure.items : refineMeasure(context.measure.items, factor, startState);
  const placed = place(measure);
  const state = { ...startState, divisions: startState.divisions * factor };
  // Refining can add <attributes> in front, which moves the note.
  const head = placed[target.index + (measure.length - context.measure.items.length)] as PlacedNote;
  const chord = chordOf(placed, head.index);
  const first = chord[0] ?? head;
  requireTogether(chord);
  const length = wanted * factor;
  const old = first.note.duration;
  const end = first.onset + length;
  if (end > measureLength(context, factor)) reject('小節線を越える長さにはできません。');

  const work = new Rewrite(index, address, placed, state);
  const before = placed.slice(0, first.index).map(keep);
  const group = chord.map((item): Output => ({ ...keep(item), xml: withLength(sound ? sound(item.xml) : item.xml, length, value) }));
  const rest = placed.slice(first.index + chord.length);
  const after = length < old ? work.leaveRests(first, end, old - length, chord, rest) : work.takeTime(first, end, length - old, rest);

  const joined = work.unlink([...before, ...work.withSlurs(group), ...after]);
  const beamed = rebeam(joined.items, first.note.voice, first.onset, Math.max(end, first.onset + old), state);
  const pitches = work.untied.flatMap(({ note }) => (note.pitch ? [note.pitch] : []));
  const items = fixAccidentals(beamed, first.note.staff, pitches, undefined, state);
  return { items, neighbours: restore(index, address, factor, startState, joined.touched) };
}

function isAlready(value: NoteValue, { target, startState }: NoteContext): boolean {
  const { note } = target;
  const isSameLength = Math.abs(quartersOf(value) * startState.divisions - note.duration) < 1e-6;
  return isSameLength && (!note.value || (note.value.name === value.name && note.value.dots === value.dots));
}

/** The length the measure may be filled to: the time signature, or the real length of a pickup. */
function measureLength({ address, measure, placed, startState }: NoteContext, factor: number): number {
  const content = Math.max(0, ...placed.map(({ end }) => end));
  const { time, divisions } = startState;
  const isMarked = /\simplicit\s*=\s*["']yes["']/.test(measure.open);
  const nominal = time ? (time.beats * 4 * divisions) / time.beatType : content;
  const isPickup = isMarked || (address.measure === 0 && content < nominal);
  return factor * (isPickup ? content : Math.max(nominal, content));
}

function restore(index: ScoreIndex, address: NoteAddress, factor: number, state: PartState, touched: ReadonlyMap<number, readonly Item[]>): readonly Replacement[] {
  const next = address.measure + 1;
  const items = touched.get(next) ?? readMeasure(index, address.part, next)?.items;
  if (factor === 1 || !items) return [...touched].flatMap(([measure, changed]) => replaceMeasure(index, address.part, measure, changed));
  const all = new Map([...touched, [next, restoreDivisions(items, state.divisions)]]);
  return [...all].flatMap(([measure, changed]) => replaceMeasure(index, address.part, measure, changed));
}

function keep(item: PlacedItem): Output {
  return { name: item.name, lead: item.lead, xml: item.xml, from: item.index };
}

/** Collects what one rewrite removes, so that ties and slurs can be put right at the end. */
class Rewrite {
  readonly removed: PlacedNote[] = [];
  /** Rests made of deleted notes can still hold ends of slurs. */
  private readonly rewrittenRests: PlacedNote[] = [];
  /** Notes whose tie to the next note no longer holds, though they stay. */
  private readonly loosened: PlacedNote[] = [];

  constructor(
    private readonly index: ScoreIndex,
    private readonly address: NoteAddress,
    private readonly placed: readonly PlacedItem[],
    private readonly state: PartState,
  ) {}

  /** Notes that are gone or have lost a tie, whose accidentals later notes may have relied on. */
  get untied(): readonly PlacedNote[] {
    return [...this.removed, ...this.loosened];
  }

  leaveRests(first: PlacedNote, onset: number, length: number, chord: readonly PlacedNote[], rest: readonly PlacedItem[]): readonly Output[] {
    this.loosened.push(...chord.filter(({ note }) => note.tiesTo));
    return [...this.rests(first, onset, length), ...rest.map(keep)];
  }

  takeTime(first: PlacedNote, end: number, needed: number, rest: readonly PlacedItem[]): readonly Output[] {
    // The voice may go on behind a <backup>, where its notes would be overlapped.
    const back = rest.findIndex(({ name }) => name === 'backup');
    const isElsewhere = back >= 0 && rest.slice(back).some(({ note, onset, end: noteEnd }) =>
      note?.voice === first.note.voice && onset < end && noteEnd > first.end);
    if (isElsewhere) reject(NOT_CONTIGUOUS);
    const output: Output[] = [];
    let left = needed;
    let position = 0;
    while (left > 0 && position < rest.length) {
      const item = rest[position] as PlacedItem;
      if (item.name === 'backup') {
        // The voice ended early: it grows into the free time before the bar line.
        output.push({ ...keep(item), xml: withDuration(item, item.onset - item.end + left) });
        left = 0;
        position += 1;
      } else if (item.name === 'forward') {
        const length = item.end - item.onset;
        if (length > left) output.push({ ...keep(item), xml: withDuration(item, length - left) });
        left = Math.max(0, left - length);
        position += 1;
      } else if (item.note) {
        const chord = item.note.isGrace ? [item as PlacedNote] : chordOf(rest, position);
        if (item.note.voice !== first.note.voice) reject(NOT_CONTIGUOUS);
        requireTogether(chord);
        if (item.note.isInTuplet) reject('この長さには変えられません。連符に重なります。');
        if (item.note.duration > left) output.push(...this.trim(chord, end, item.note.duration - left));
        else this.removed.push(...chord);
        left = Math.max(0, left - item.note.duration);
        position += chord.length;
      } else {
        if (FIXED_IN_TIME.includes(item.name)) reject(NOT_CONTIGUOUS);
        output.push(keepTime(item, end));
        position += 1;
      }
    }
    return [...output, ...rest.slice(position).map(keep)];
  }

  /** Cuts the start off a chord or rest, and ties the pieces when one value cannot write what is left. */
  private trim(chord: readonly PlacedNote[], onset: number, length: number): readonly Output[] {
    const first = chord[0] as PlacedNote;
    if (first.note.kind === 'rest') {
      this.rewrittenRests.push(first);
      return this.rests(first, onset, length);
    }
    const pieces = splitForNotes(length / this.state.divisions) ?? reject(NOT_WRITABLE);
    return pieces.flatMap((piece, position) =>
      chord.map((item): Output => {
        const isLast = position === pieces.length - 1;
        const duration = quartersOf(piece) * this.state.divisions;
        if (position === 0) {
          const xml = withLength(isLast || !item.note.tiesTo ? item.xml : withoutTie(item.xml, 'start'), duration, piece);
          return { ...keep(item), xml: isLast ? xml : tied(xml, false, true), ...(!isLast && { tieSide: 'stop' as const }) };
        }
        const xml = tied(plainCopy(item, duration, piece), true, !isLast || item.note.tiesTo);
        return { ...newItem(this.placed, xml), ...(isLast && { from: item.index, tieSide: 'start' as const }) };
      }),
    );
  }

  private rests(like: PlacedNote, onset: number, length: number): readonly Output[] {
    const { divisions } = this.state;
    const values = splitForRests(length / divisions, onset / divisions) ?? reject(NOT_WRITABLE);
    return values.map((value) => newItem(this.placed, restXml(quartersOf(value) * divisions, value, like)));
  }

  /** Slurs that began or ended on removed notes move to the note that took their time. */
  withSlurs(group: readonly Output[]): readonly Output[] {
    const [first, ...others] = group;
    const taken = [...this.removed, ...this.rewrittenRests].flatMap(({ xml }) => notationsOf(xml, 'slur'));
    if (!first || taken.length === 0) return group;
    const { closed, open } = pairSlurs(notationsOf(first.xml, 'slur'), taken);
    return [{ ...first, xml: addNotations(dropSlurs(first.xml, closed), open) }, ...others];
  }

  /** Removes the other ends of ties that lost a note, here and in the measures next to this one. */
  unlink(items: readonly Output[]): { items: readonly Item[]; touched: ReadonlyMap<number, readonly Item[]> } {
    const cuts: { address: NoteAddress; type: 'start' | 'stop' }[] = [];
    const numberOf = (item: PlacedItem) => this.placed.slice(0, item.index).filter(({ name }) => name === 'note').length;
    const cut = (item: PlacedNote, direction: 'next' | 'previous') => {
      const partner = tiedNote(this.index, { ...this.address, note: numberOf(item) }, direction);
      if (partner) cuts.push({ address: partner, type: direction === 'next' ? 'stop' : 'start' });
    };
    for (const item of this.removed) {
      cut(item, 'next');
      cut(item, 'previous');
    }
    for (const item of this.loosened) {
      cut(item, 'next');
      cuts.push({ address: { ...this.address, note: numberOf(item) }, type: 'start' });
    }
    const noteItems = this.placed.filter(({ name }) => name === 'note');
    const own = cuts.filter(({ address }) => address.measure === this.address.measure);
    const cleaned = items.map((item): Item => {
      const types = own.filter(({ address, type }) =>
        item.from !== undefined && noteItems[address.note]?.index === item.from && (!item.tieSide || item.tieSide === type));
      return { name: item.name, lead: item.lead, xml: types.reduce((xml, { type }) => withoutTie(xml, type), item.xml) };
    });
    const touched = new Map<number, readonly Item[]>();
    for (const { address, type } of cuts) {
      if (address.measure === this.address.measure) continue;
      const measure = touched.get(address.measure) ?? readMeasure(this.index, address.part, address.measure)?.items ?? [];
      touched.set(address.measure, cutTieBeyond(this.index, address, measure, type));
    }
    return { items: cleaned, touched };
  }
}

/** Items between the notes of a chord have no clear place once the chord changes. */
function requireTogether(chord: readonly PlacedNote[]): void {
  const [first, last] = [chord[0], chord.at(-1)];
  if (first && last && last.index - first.index >= chord.length) reject(NOT_CONTIGUOUS);
}

export function cutTie(items: readonly Item[], note: number, type: 'start' | 'stop'): readonly Item[] {
  let number = -1;
  return items.map((item) => {
    if (item.name !== 'note') return item;
    number += 1;
    return number === note ? { ...item, xml: withoutTie(item.xml, type) } : item;
  });
}

/** Cuts a tie in another measure. Its note may need an accidental that the tie made unnecessary. */
export function cutTieBeyond(index: ScoreIndex, { part, measure, note }: NoteAddress, items: readonly Item[], type: 'start' | 'stop'): readonly Item[] {
  const cut = cutTie(items, note, type);
  const info = place(cut).filter(isNote)[note]?.note;
  if (type === 'start' || !info?.pitch) return cut;
  return fixAccidentals(cut, info.staff, [info.pitch], undefined, stateBeforeMeasure(index, part, measure));
}

function withDuration(item: PlacedItem, duration: number): string {
  return item.xml.replace(/(<duration[^>]*>)[^<]*/, `$1${duration}`);
}

const OFFSET_ORDER: Readonly<Record<string, readonly string[]>> = {
  direction: ['direction-type', 'offset', 'footnote', 'level', 'voice', 'staff', 'sound', 'listening'],
  harmony: ['root', 'numeral', 'function', 'kind', 'inversion', 'bass', 'degree', 'frame', 'offset', 'footnote', 'level', 'staff'],
};

/** A direction or chord name between shortened notes keeps its moment through <offset>. */
function keepTime(item: PlacedItem, cursor: number): Output {
  const order = OFFSET_ORDER[item.name];
  if (!order || item.onset === cursor) return keep(item);
  const element = parseElement(item.xml);
  const offset = (childNumber(element, 'offset') ?? 0) + item.onset - cursor;
  const existing = child(element, 'offset');
  if (existing) return { ...keep(item), xml: `${item.xml.slice(0, existing.start)}${offset}${item.xml.slice(existing.end)}` };
  const anchor = element.children.findLast(({ name }) => order.indexOf(name) < order.indexOf('offset') && order.includes(name));
  const at = anchor?.outerEnd ?? element.start;
  const lead = /\s*$/.exec(item.xml.slice(0, element.children[0]?.outerStart ?? 0))?.[0] ?? '';
  return { ...keep(item), xml: `${item.xml.slice(0, at)}${lead}<offset>${offset}</offset>${item.xml.slice(at)}` };
}

/** The same sound without articulations, lyrics or beams, for the later pieces of a split note. */
function plainCopy({ xml, note }: PlacedNote, duration: number, value: NoteValue): string {
  const sound = note.pitch
    ? pitchXml(note.pitch)
    : `<unpitched><display-step>${note.display?.step}</display-step><display-octave>${note.display?.octave}</display-octave></unpitched>`;
  const kept = ['instrument', 'voice', 'stem', 'notehead', 'staff'].flatMap((name) => children(xml, name));
  const bare = `<note>${note.isChordMember ? '<chord/>' : ''}${sound}</note>`;
  const filled = kept.reduce((result, item) => set(result, parseElement(item).name, item), bare);
  return withLength(filled, duration, value);
}

function tied(xml: string, isStop: boolean, isStart: boolean): string {
  const types = [...(isStop ? ['stop'] : []), ...(isStart ? ['start'] : [])];
  const existing = readNote(xml);
  const missing = types.filter((type) => !(type === 'start' ? existing.tiesTo : existing.tiesFrom));
  const ties = [...children(xml, 'tie'), ...missing.map((type) => `<tie type="${type}"/>`)];
  return addNotations(setChildren(xml, 'tie', ties, NOTE_ORDER), missing.map((type) => `<tied type="${type}"/>`));
}

/** The written value, or for a rest that fills an odd measure the longest value that fits. */
export function valueOfNote({ value, duration, isGrace, isInTuplet }: NoteInfo, divisions: number): NoteValue {
  const quarters = duration / divisions;
  if (value && (isGrace || isInTuplet || Math.abs(quartersOf(value) - quarters) < 1e-6)) return value;
  return valueOf(quarters) ?? splitForNotes(quarters)?.[0] ?? value ?? { name: 'quarter', dots: 0 };
}

// Ontology: actionTypes.changeDuration (REQ-022)
export function requireResizable({ target }: NoteContext): void {
  if (target.note.isGrace) reject('装飾音の長さは変えられません。');
  if (target.note.isInTuplet) reject('連符の中の音符の長さは変えられません。');
}
