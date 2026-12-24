import type { Move } from '../score/navigate';
import type { NoteValueName } from './noteValue';
import type { PitchUnit } from './pitchMoves';

/** What a key press or a toolbar button in the score asks for. */
export type Intent =
  | { readonly type: 'move'; readonly move: Move }
  | { readonly type: 'shift'; readonly unit: PitchUnit; readonly direction: 1 | -1 }
  | { readonly type: 'letter'; readonly step: string }
  | { readonly type: 'addLetter'; readonly step: string }
  | { readonly type: 'accidental'; readonly alter: number }
  | { readonly type: 'length'; readonly name: NoteValueName }
  | { readonly type: 'dot' }
  | { readonly type: 'delete' }
  | { readonly type: 'instrument'; readonly id: string }
  | { readonly type: 'cycleInstrument'; readonly direction: 1 | -1 }
  | { readonly type: 'enterInstrument' }
  | { readonly type: 'addInstrument' };

export interface KeyPress {
  readonly key: string;
  readonly code: string;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}

const LENGTH_KEYS: readonly NoteValueName[] = ['64th', '32nd', '16th', 'eighth', 'quarter', 'half', 'whole'];
const PLAIN_KEYS: ReadonlyMap<string, Intent> = new Map(Object.entries<Intent>({
  '.': { type: 'dot' },
  Delete: { type: 'delete' },
  Backspace: { type: 'delete' },
  '[': { type: 'cycleInstrument', direction: -1 },
  ']': { type: 'cycleInstrument', direction: 1 },
  Enter: { type: 'enterInstrument' },
  '-': { type: 'accidental', alter: -1 },
}));
/** Some keyboard layouts need Shift for these. */
const ANY_SHIFT_KEYS: ReadonlyMap<string, Intent> = new Map(Object.entries<Intent>({
  '+': { type: 'accidental', alter: 1 },
  '=': { type: 'accidental', alter: 0 },
}));

/** The key bindings of the score. Undefined leaves the key to VS Code. */
export function intentOf({ key, code, shiftKey, altKey, ctrlKey, metaKey }: KeyPress): Intent | undefined {
  const isCommand = ctrlKey || metaKey;
  const vertical = key === 'ArrowUp' ? 1 : key === 'ArrowDown' ? -1 : undefined;
  if (vertical !== undefined) {
    if (shiftKey) return altKey || isCommand ? undefined : { type: 'move', move: vertical > 0 ? 'up' : 'down' };
    if (altKey && isCommand) return undefined;
    return { type: 'shift', unit: altKey ? 'semitone' : isCommand ? 'octave' : 'step', direction: vertical };
  }
  if (altKey) return undefined;
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    if (shiftKey) return undefined;
    const isNext = key === 'ArrowRight';
    if (isCommand) return { type: 'move', move: isNext ? 'nextMeasure' : 'previousMeasure' };
    return { type: 'move', move: isNext ? 'next' : 'previous' };
  }
  if (isCommand) return undefined;
  const letter = /^[a-gA-G]$/.test(key) ? key.toUpperCase() : undefined;
  if (letter) return { type: shiftKey ? 'addLetter' : 'letter', step: letter };
  const sign = ANY_SHIFT_KEYS.get(key);
  if (sign) return sign;
  if (shiftKey) return key === 'Enter' ? { type: 'addInstrument' } : undefined;
  const length = /^(?:Digit|Numpad)([1-7])$/.exec(code)?.[1];
  const name = length && LENGTH_KEYS[Number(length) - 1];
  return name ? { type: 'length', name } : PLAIN_KEYS.get(key);
}
