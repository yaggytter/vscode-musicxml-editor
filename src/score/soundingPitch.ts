import { SaxesParser } from 'saxes';
import {
  forSoundingView,
  NO_TRANSPOSITION,
  type Transposition,
  transposeKey,
  transposePitch,
  usualDiatonic,
} from './transposition';

interface Element {
  readonly name: string;
  readonly number: string | undefined;
  /** Range of the content, without the element's own tags. */
  readonly start: number;
  end: number;
  text: string;
  readonly children: Element[];
}

interface Patch {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

interface StaffPitch {
  readonly declared: Transposition;
  readonly effective: Transposition;
  readonly writtenFifths: number;
}

/** Pitch settings by staff number. ALL_STAVES holds those that name no staff. */
type PartPitch = ReadonlyMap<string, StaffPitch>;

const ALL_STAVES = '';
const START: StaffPitch = { declared: NO_TRANSPOSITION, effective: NO_TRANSPOSITION, writtenFifths: 0 };

/** Elements handled as a whole when they close. They are not kept in their parents, to save memory. */
const UNITS = new Set(['attributes', 'note', 'harmony']);

const ACCIDENTALS = new Map([
  [-2, 'flat-flat'],
  [-1, 'flat'],
  [0, 'natural'],
  [1, 'sharp'],
  [2, 'double-sharp'],
]);

/**
 * Returns a copy of a readable score at sounding pitch, for display only.
 *
 * The rendering engine has its own option for this, but it ignores instrument
 * changes in the middle of a part and also moves octave-transposing instruments.
 */
// Ontology: actionTypes.changePitchView (REQ-004)
export function toSoundingPitch(source: string): string {
  const parser = new SaxesParser();
  const patches: Patch[] = [];
  const stack: Element[] = [];
  let part: PartPitch = new Map();

  const addText = (text: string) => {
    const current = stack.at(-1);
    if (current) current.text += text;
  };
  parser.on('text', addText);
  parser.on('cdata', addText);
  parser.on('opentag', ({ name, attributes }) => {
    if (name === 'part') part = new Map();
    const start = parser.position;
    stack.push({ name, number: attributes.number, start, end: start, text: '', children: [] });
  });
  parser.on('closetag', ({ isSelfClosing }) => {
    const element = stack.pop();
    if (!element) return;
    if (!isSelfClosing) element.end = source.lastIndexOf('</', parser.position - 1);

    if (element.name === 'attributes') {
      const change = changeAttributes(element, part);
      part = change.part;
      patches.push(...change.patches);
    } else if (element.name === 'note' || element.name === 'harmony') {
      const { effective } = pitchOf(part, child(element, 'staff')?.text.trim() ?? '1');
      if (effective !== NO_TRANSPOSITION) {
        patches.push(...(element.name === 'note' ? moveNote(element, effective) : moveHarmony(element, effective)));
      }
    } else if (stack.some(({ name }) => UNITS.has(name))) {
      stack.at(-1)?.children.push(element);
    }
  });
  parser.write(source).close();
  return applyPatches(source, patches);
}

function child(element: Element, name: string): Element | undefined {
  return element.children.find((candidate) => candidate.name === name);
}

function numberOf(element: Element, name: string): number | undefined {
  const text = child(element, name)?.text.trim();
  const value = text ? Number(text) : Number.NaN;
  return Number.isFinite(value) ? value : undefined;
}

function pitchOf(part: PartPitch, staff: string): StaffPitch {
  return part.get(staff) ?? part.get(ALL_STAVES) ?? START;
}

function readTransposition(element: Element): Transposition {
  const chromatic = numberOf(element, 'chromatic') ?? 0;
  const diatonic = numberOf(element, 'diatonic') ?? usualDiatonic(chromatic);
  const octaves = numberOf(element, 'octave-change') ?? 0;
  return { diatonic: diatonic + octaves * 7, chromatic: chromatic + octaves * 12 };
}

function changeAttributes(attributes: Element, part: PartPitch): { part: PartPitch; patches: readonly Patch[] } {
  const keys = attributes.children.filter(({ name }) => name === 'key');
  const transposes = attributes.children.filter(({ name }) => name === 'transpose');
  if (keys.length === 0 && transposes.length === 0) return { part, patches: [] };

  const next = new Map(part);
  const change = (number: string | undefined, values: Partial<StaffPitch>) => {
    // A setting without a staff number replaces those of every staff.
    const staves = number === undefined ? new Set([ALL_STAVES, ...next.keys()]) : [number];
    for (const staff of staves) next.set(staff, { ...pitchOf(next, staff), ...values });
  };
  for (const transpose of transposes) change(transpose.number, { declared: readTransposition(transpose) });
  for (const key of keys) {
    const fifths = numberOf(key, 'fifths');
    if (fifths !== undefined) change(key.number, { writtenFifths: fifths });
  }
  const isKeyMissing = keys.length === 0;
  let insertedKeys = '';
  for (const [staff, pitch] of next) {
    const key = transposeKey(pitch.writtenFifths, forSoundingView(pitch.declared));
    const hasMoved = key.transposition.chromatic !== pitchOf(part, staff).effective.chromatic;
    next.set(staff, { ...pitch, effective: key.transposition });
    // Without a written key, the sounding key still differs from it.
    if (isKeyMissing && hasMoved) {
      insertedKeys += `<key${staff === ALL_STAVES ? '' : ` number="${staff}"`}><fifths>${key.fifths}</fifths></key>`;
    }
  }
  return { part: next, patches: [...moveKeys(keys, next), ...insertAfterDivisions(attributes, insertedKeys)] };
}

function moveKeys(keys: readonly Element[], part: PartPitch): readonly Patch[] {
  return keys.flatMap((key) => {
    const fifths = numberOf(key, 'fifths');
    const { declared } = pitchOf(part, key.number ?? '1');
    const by = forSoundingView(declared);
    if (fifths === undefined || by === NO_TRANSPOSITION) return [];
    // Also drops <cancel>, which names the written key before this one.
    return [{ start: key.start, end: key.end, text: `<fifths>${transposeKey(fifths, by).fifths}</fifths>` }];
  });
}

function insertAfterDivisions(attributes: Element, text: string): readonly Patch[] {
  if (!text) return [];
  const divisions = child(attributes, 'divisions');
  const at = divisions ? divisions.end + '</divisions>'.length : attributes.start;
  return [{ start: at, end: at, text }];
}

function moveNote(note: Element, by: Transposition): readonly Patch[] {
  const pitch = child(note, 'pitch');
  const step = pitch && child(pitch, 'step')?.text.trim();
  const octave = pitch && numberOf(pitch, 'octave');
  if (!pitch || !step || octave === undefined) return [];
  const moved = transposePitch({ step, alter: numberOf(pitch, 'alter') ?? 0, octave }, by);
  const text = `<step>${moved.step}</step>${alterElement('alter', moved.alter)}<octave>${moved.octave}</octave>`;

  // The key moves with the notes, so an accidental stays where it is and only its name changes.
  const accidental = child(note, 'accidental');
  const name = ACCIDENTALS.get(moved.alter);
  return [
    { start: pitch.start, end: pitch.end, text },
    ...(accidental && name ? [{ start: accidental.start, end: accidental.end, text: name }] : []),
  ];
}

function moveHarmony(harmony: Element, by: Transposition): readonly Patch[] {
  return harmony.children.flatMap((element) => {
    const prefix = element.name;
    const step = child(element, `${prefix}-step`)?.text.trim();
    if ((prefix !== 'root' && prefix !== 'bass') || !step) return [];
    const moved = transposePitch({ step, alter: numberOf(element, `${prefix}-alter`) ?? 0, octave: 0 }, by);
    const text = `<${prefix}-step>${moved.step}</${prefix}-step>${alterElement(`${prefix}-alter`, moved.alter)}`;
    return [{ start: element.start, end: element.end, text }];
  });
}

function alterElement(name: string, alter: number): string {
  return alter === 0 ? '' : `<${name}>${alter}</${name}>`;
}

function applyPatches(source: string, patches: readonly Patch[]): string {
  const pieces: string[] = [];
  let position = 0;
  for (const patch of patches.toSorted((a, b) => a.start - b.start)) {
    pieces.push(source.slice(position, patch.start), patch.text);
    position = patch.end;
  }
  pieces.push(source.slice(position));
  return pieces.join('');
}
