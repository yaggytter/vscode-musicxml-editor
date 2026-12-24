export const NOTE_VALUES = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th'] as const;
export type NoteValueName = (typeof NOTE_VALUES)[number];

export interface NoteValue {
  readonly name: NoteValueName;
  readonly dots: number;
}

const WHOLE_QUARTERS = 4;
const MAX_SPLIT_DOTS = 2;
const EPSILON = 1e-6;

/** Length in quarter notes. */
export function quartersOf({ name, dots }: NoteValue): number {
  return (WHOLE_QUARTERS / 2 ** NOTE_VALUES.indexOf(name)) * (2 - 1 / 2 ** dots);
}

export function isNoteValueName(name: string | undefined): name is NoteValueName {
  return NOTE_VALUES.some((value) => value === name);
}

/** Finds the single value with this length, if there is one. */
export function valueOf(quarters: number, maxDots = MAX_SPLIT_DOTS): NoteValue | undefined {
  for (const name of NOTE_VALUES) {
    for (let dots = 0; dots <= maxDots; dots += 1) {
      if (Math.abs(quartersOf({ name, dots }) - quarters) < EPSILON) return { name, dots };
    }
  }
  return undefined;
}

/** Splits a length into notes to be tied, longest first. Undefined when it cannot be written. */
export function splitForNotes(quarters: number): readonly NoteValue[] | undefined {
  const single = valueOf(quarters);
  if (single) return [single];
  return split(quarters, () => true);
}

/** Splits a length into rests that start on beats of their own size. */
export function splitForRests(quarters: number, onset: number): readonly NoteValue[] | undefined {
  return split(quarters, (length, passed) => {
    const position = (onset + passed) / length;
    return Math.abs(position - Math.round(position)) < EPSILON;
  }) ?? splitForNotes(quarters);
}

function split(quarters: number, canStart: (length: number, passed: number) => boolean): readonly NoteValue[] | undefined {
  const result: NoteValue[] = [];
  let left = quarters;
  while (left > EPSILON) {
    const name = NOTE_VALUES.find((candidate) => {
      const length = quartersOf({ name: candidate, dots: 0 });
      return length <= left + EPSILON && canStart(length, quarters - left);
    });
    if (!name) return undefined;
    result.push({ name, dots: 0 });
    left -= quartersOf({ name, dots: 0 });
  }
  return result;
}
