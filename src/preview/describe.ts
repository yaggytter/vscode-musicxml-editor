import { valueOfNote } from '../edit/changeLength';
import { type Entry, entryInstrumentFor } from '../edit/editor';
import { pitchFrame } from '../edit/pitchMoves';
import { findNote } from '../edit/scoreDraft';
import type { NoteAddress } from '../score/noteAddress';
import { byPosition, percussionOf } from '../score/percussion';
import type { ScoreIndex } from '../score/scoreIndex';
import { childText, parseElement } from '../score/xmlTree';
import type { EntryView, PitchView } from './previewState';

const VALUE_NAMES: Readonly<Record<string, string>> = {
  whole: '全', half: '二分', quarter: '四分', eighth: '八分', '16th': '16分', '32nd': '32分', '64th': '64分',
};
const SIGNS: Readonly<Record<string, string>> = { '-2': '𝄫', '-1': '♭', '0': '', '1': '♯', '2': '𝄪' };

/** The selected note in words, for the toolbar and for screen readers. */
export function describeNote(index: ScoreIndex, address: NoteAddress, view: PitchView): string {
  const { target, state, measure } = findNote(index, address);
  const { note } = target;
  const value = valueOfNote(note, state.divisions);
  const length = `${value.dots > 0 ? '付点' : ''}${VALUE_NAMES[value.name] ?? ''}`;
  const sound = () => {
    if (note.pitch) {
      const { step, alter, octave } = pitchFrame(state.pitch, note.staff, view).toView(note.pitch);
      return `${step}${SIGNS[String(alter)] ?? ''}${octave}`;
    }
    return percussionOf(index, address.part).find(({ id }) => id === note.instrument)?.name ?? '打楽器';
  };
  const text = note.kind === 'rest' ? `${length}休符` : `${sound()} ${note.isGrace ? '装飾音' : `${length}音符`}`;
  const number = /\snumber\s*=\s*["']([^"']*)["']/.exec(measure.open)?.[1] ?? String(address.measure + 1);
  return `${partName(index, address.part)} ${number} 小節 ${text}`.trim();
}

export function describeEntry(index: ScoreIndex | undefined, part: number | undefined, entry: Entry): EntryView {
  const instruments = index && part !== undefined ? percussionOf(index, part) : [];
  return {
    noteValue: entry.value?.name,
    dots: entry.value?.dots ?? 0,
    instrument: entryInstrumentFor(instruments, entry),
    instruments: byPosition(instruments).map(({ id, name }) => ({ id, name })),
  };
}

function partName(index: ScoreIndex, part: number): string {
  const range = index.parts[part];
  const header = index.source.slice(0, index.parts[0]?.start ?? 0);
  const definition = [...header.matchAll(/<score-part\s[\s\S]*?<\/score-part>/g)]
    .map(([xml]) => parseElement(xml))
    .find(({ attributes }) => attributes.id === range?.id);
  return (definition && childText(definition, 'part-name')) ?? '';
}
