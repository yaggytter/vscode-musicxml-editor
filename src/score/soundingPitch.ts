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
  readonly contentStart: number;
  /** Text and range of the direct children seen so far. */
  readonly children: Map<string, Leaf>;
  text: string;
}

interface Leaf {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

interface Patch {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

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
  return applyPatches(source, collectPatches(source));
}

function collectPatches(source: string): readonly Patch[] {
  const parser = new SaxesParser();
  const patches: Patch[] = [];
  const stack: Element[] = [];
  let part = startOfPart();

  parser.on('opentag', (tag) => {
    if (tag.name === 'part') part = startOfPart();
    stack.push({ name: tag.name, contentStart: parser.position, children: new Map(), text: '' });
  });
  parser.on('text', (text) => {
    const current = stack.at(-1);
    if (current) current.text += text;
  });
  parser.on('closetag', (tag) => {
    const element = stack.pop();
    if (!element || tag.isSelfClosing) return;
    const leaf: Leaf = {
      start: element.contentStart,
      end: source.lastIndexOf('</', parser.position - 1),
      text: element.text.trim(),
    };
    const parent = stack.at(-1);
    parent?.children.set(element.name, leaf);

    switch (element.name) {
      case 'key':
        // <transpose> comes after <key>, so the key is only read here.
        parent?.children.set('fifths', element.children.get('fifths') ?? leaf);
        break;
      case 'transpose':
        part = { ...part, declared: readTransposition(element) };
        break;
      case 'attributes': {
        const change = changeKey(element, part);
        part = change.part;
        patches.push(...change.patches);
        break;
      }
      case 'pitch':
        patches.push(...movePitch(element, leaf, part.effective));
        break;
      case 'root':
      case 'bass':
        patches.push(...moveChordName(element, leaf, part.effective));
        break;
      case 'note':
        patches.push(...moveAccidental(element, source, part.effective));
        break;
    }
  });
  parser.write(source).close();
  return patches;
}

interface PartPitch {
  readonly declared: Transposition;
  readonly effective: Transposition;
  readonly writtenFifths: number | undefined;
}

function startOfPart(): PartPitch {
  return { declared: NO_TRANSPOSITION, effective: NO_TRANSPOSITION, writtenFifths: undefined };
}

function numberOf(element: Element, name: string): number | undefined {
  const text = element.children.get(name)?.text;
  if (!text) return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}

function readTransposition(element: Element): Transposition {
  const chromatic = numberOf(element, 'chromatic') ?? 0;
  const diatonic = numberOf(element, 'diatonic') ?? usualDiatonic(chromatic);
  const octaves = numberOf(element, 'octave-change') ?? 0;
  return { diatonic: diatonic + octaves * 7, chromatic: chromatic + octaves * 12 };
}

function changeKey(attributes: Element, part: PartPitch): { part: PartPitch; patches: readonly Patch[] } {
  const fifthsLeaf = attributes.children.get('fifths');
  const hasTranspose = attributes.children.has('transpose');
  if (!fifthsLeaf && !hasTranspose) return { part, patches: [] };

  const writtenFifths = fifthsLeaf ? numberOf(attributes, 'fifths') : part.writtenFifths;
  const wanted = forSoundingView(part.declared);
  if (writtenFifths === undefined) return { part: { ...part, effective: wanted, writtenFifths }, patches: [] };

  const key = transposeKey(writtenFifths, wanted);
  const next = { ...part, effective: key.transposition, writtenFifths };
  if (fifthsLeaf) return { part: next, patches: [{ ...fifthsLeaf, text: String(key.fifths) }] };

  // The instrument changed without a new written key: the sounding key still changes.
  const start = attributes.children.get('divisions')?.end;
  const at = start === undefined ? attributes.contentStart : start + '</divisions>'.length;
  return { part: next, patches: [{ start: at, end: at, text: `<key><fifths>${key.fifths}</fifths></key>` }] };
}

function movePitch(element: Element, content: Leaf, by: Transposition): readonly Patch[] {
  const octave = numberOf(element, 'octave');
  const step = element.children.get('step')?.text;
  if (by === NO_TRANSPOSITION || !step || octave === undefined) return [];
  const moved = transposePitch({ step, alter: numberOf(element, 'alter') ?? 0, octave }, by);
  const text = `<step>${moved.step}</step>${alterElement('alter', moved.alter)}<octave>${moved.octave}</octave>`;
  return [{ start: content.start, end: content.end, text }];
}

function moveChordName(element: Element, content: Leaf, by: Transposition): readonly Patch[] {
  const prefix = element.name;
  const step = element.children.get(`${prefix}-step`)?.text;
  if (by === NO_TRANSPOSITION || !step) return [];
  const moved = transposePitch({ step, alter: numberOf(element, `${prefix}-alter`) ?? 0, octave: 0 }, by);
  const text = `<${prefix}-step>${moved.step}</${prefix}-step>${alterElement(`${prefix}-alter`, moved.alter)}`;
  return [{ start: content.start, end: content.end, text }];
}

function alterElement(name: string, alter: number): string {
  return alter === 0 ? '' : `<${name}>${alter}</${name}>`;
}

/** The key moves with the notes, so an accidental stays where it is and only its name changes. */
function moveAccidental(note: Element, source: string, by: Transposition): readonly Patch[] {
  const accidental = note.children.get('accidental');
  const pitch = note.children.get('pitch');
  if (by === NO_TRANSPOSITION || !accidental || !pitch) return [];
  const xml = source.slice(pitch.start, pitch.end);
  const step = /<step[^>]*>\s*([A-G])/.exec(xml)?.[1];
  const octave = /<octave[^>]*>\s*(\d+)/.exec(xml)?.[1];
  if (!step || !octave) return [];
  const alter = Number(/<alter[^>]*>\s*([-+.\d]+)/.exec(xml)?.[1] ?? 0);
  const name = ACCIDENTALS.get(transposePitch({ step, alter, octave: Number(octave) }, by).alter);
  return name ? [{ start: accidental.start, end: accidental.end, text: name }] : [];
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
