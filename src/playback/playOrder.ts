import { type ScoreIndex, textOf } from '../score/scoreIndex';

/** What the barlines and sound marks of one measure say about the order of playing. */
interface Marks {
  readonly startsRepeat: boolean;
  /** How often to play the section that ends here. */
  readonly plays: number | undefined;
  readonly endingStart: readonly number[] | undefined;
  readonly endingStops: boolean;
  readonly segno: string | undefined;
  readonly coda: string | undefined;
  readonly toCoda: string | undefined;
  readonly dalSegno: string | undefined;
  readonly daCapo: boolean;
  readonly fine: boolean;
}

interface Ending {
  readonly numbers: readonly number[];
  readonly isLast: boolean;
  readonly closes: boolean;
}

const MARKS = /<!--[\s\S]*?-->|<(repeat|ending|sound)(?=[\s/>])([^>]*)>/g;
const DEFAULT_PLAYS = 2;
/** Keeps a mistyped number from playing one section for hours. */
const MAX_PLAYS = 16;

/** The measures in the order they are played, with repeats, endings and jumps written out. */
// Ontology: actionTypes.startPlayback (REQ-030)
export function playOrder(index: ScoreIndex): readonly number[] {
  const count = Math.max(0, ...index.parts.map(({ measures }) => measures.length));
  const marks = Array.from({ length: count }, (_, measure) => readMarks(index, measure));
  const endings = findEndings(marks);
  const order: number[] = [];
  let sectionStart = 0;
  let pass = 1;
  /** Repeats are not played again after D.C. or D.S. */
  let hasJumped = false;
  let hasReachedCoda = false;

  for (let measure = 0; measure < count; ) {
    const mark = marks[measure];
    const ending = endings[measure];
    if (!mark) break;
    if (mark.startsRepeat && measure !== sectionStart) [sectionStart, pass] = [measure, 1];
    if (ending && !ending.isLast && (hasJumped || !ending.numbers.includes(pass))) {
      // Without a bracket for the last pass, the section ends here.
      if (ending.closes && !endings[measure + 1]) [sectionStart, pass] = [measure + 1, 1];
      measure += 1;
      continue;
    }
    order.push(measure);
    if (hasJumped && mark.fine) break;
    const coda = hasJumped && !hasReachedCoda && mark.toCoda !== undefined ? findCoda(marks, measure, mark.toCoda) : -1;
    if (coda >= 0) {
      hasReachedCoda = true;
      measure = coda;
      continue;
    }
    if (mark.plays !== undefined && !hasJumped && pass < playsOf(mark.plays, ending)) {
      pass += 1;
      measure = sectionStart;
      continue;
    }
    if (mark.plays !== undefined || ending?.closes) [sectionStart, pass] = [measure + 1, 1];
    if (!hasJumped && (mark.daCapo || mark.dalSegno !== undefined)) {
      hasJumped = true;
      measure = mark.daCapo ? 0 : Math.max(0, findSegno(marks, measure, mark.dalSegno));
      continue;
    }
    measure += 1;
  }
  return order;
}

function readMarks(index: ScoreIndex, measure: number): Marks {
  const tags = index.parts.flatMap(({ measures }) => {
    const range = measures[measure];
    return range ? [...textOf(index, range).matchAll(MARKS)].flatMap(([, name, tail]) => (name ? [{ name, tail: tail ?? '' }] : [])) : [];
  });
  const attributes = (name: string, attribute: string) =>
    tags.filter((tag) => tag.name === name).flatMap(({ tail }) => attributeOf(tail, attribute) ?? []);
  const sound = (attribute: string) => attributes('sound', attribute)[0];
  const backward = tags.find(({ name, tail }) => name === 'repeat' && attributeOf(tail, 'direction') === 'backward');
  const endingStart = tags.find(({ name, tail }) => name === 'ending' && attributeOf(tail, 'type') === 'start');
  const plays = Number((backward && attributeOf(backward.tail, 'times')) ?? DEFAULT_PLAYS);
  return {
    startsRepeat: attributes('repeat', 'direction').includes('forward'),
    plays: backward && (plays >= 1 ? Math.min(plays, MAX_PLAYS) : DEFAULT_PLAYS),
    endingStart: endingStart && (attributeOf(endingStart.tail, 'number') ?? '').split(/[\s,]+/).map(Number).filter((number) => number > 0),
    endingStops: attributes('ending', 'type').some((type) => type !== 'start'),
    segno: sound('segno'),
    coda: sound('coda'),
    toCoda: sound('tocoda'),
    dalSegno: sound('dalsegno'),
    daCapo: sound('dacapo') === 'yes',
    fine: sound('fine') !== undefined,
  };
}

function attributeOf(tail: string, name: string): string | undefined {
  return new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`).exec(tail)?.[1];
}

/** The ending bracket over each measure, if any. */
function findEndings(marks: readonly Marks[]): readonly (Ending | undefined)[] {
  let open: readonly number[] | undefined;
  let isFirst = true;
  let isInside = false;
  return marks.map((mark, measure): Ending | undefined => {
    const numbers = mark.endingStart ?? open;
    if (!numbers) {
      isInside = false;
      return undefined;
    }
    if (!open) isFirst = !isInside;
    isInside = true;
    const next = marks[measure + 1];
    const closes = mark.endingStops || !next || next.endingStart !== undefined;
    open = closes ? undefined : numbers;
    const end = closes ? measure : marks.findIndex((later, at) => at > measure && (later.endingStops || marks[at + 1]?.endingStart !== undefined));
    const isFollowed = end >= 0 && marks[end + 1]?.endingStart !== undefined;
    // Some scores have a bracket for the first ending only. It is left out on the last pass.
    const isAlone = isFirst && end >= 0 && marks[end]?.plays !== undefined;
    return { numbers, closes, isLast: !isFollowed && !isAlone };
  });
}

/** An ending for passes 1 and 2 is followed by a third one, unless it is the last. */
function playsOf(plays: number, ending: Ending | undefined): number {
  if (!ending || ending.numbers.length === 0) return plays;
  const last = Math.min(MAX_PLAYS, Math.max(...ending.numbers));
  return ending.isLast ? last : last + 1;
}

function findCoda(marks: readonly Marks[], from: number, name: string): number {
  const named = marks.findIndex(({ coda }) => coda !== undefined && coda === name);
  if (named >= 0) return named;
  const later = marks.findIndex(({ coda }, measure) => measure > from && coda !== undefined);
  return later >= 0 ? later : marks.findIndex(({ coda }) => coda !== undefined);
}

function findSegno(marks: readonly Marks[], from: number, name: string | undefined): number {
  const named = marks.findIndex(({ segno }) => segno !== undefined && segno === name);
  return named >= 0 ? named : marks.findLastIndex(({ segno }, measure) => measure <= from && segno !== undefined);
}
