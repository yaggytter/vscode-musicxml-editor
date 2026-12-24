// Ontology: actionTypes.chooseEntryInstrument
// Ontology: actionTypes.changePitch
// Ontology: actionTypes.enterNote
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PitchView } from '../preview/previewState';
import type { NoteAddress } from '../score/noteAddress';
import { byPosition, percussionOf } from '../score/percussion';
import { indexScore } from '../score/scoreIndex';
import { type Entry, perform } from './editor';
import type { Intent } from './intents';
import { movePitch, nearestPitch, pitchAbove } from './pitchMoves';
import { EditRejection } from './rejection';
import { applyReplacements, findNote } from './scoreDraft';

const band = readFileSync('test/fixtures/band.musicxml', 'utf8');
const DRUMS = 3;
const at = (part: number, measure: number, note: number): NoteAddress => ({ part, measure, note });
const NO_ENTRY: Entry = { value: undefined, instrument: undefined };
const pitch = (step: string, octave: number, alter = 0) => ({ step, alter, octave });

function run(intents: readonly Intent[], from: NoteAddress, view: PitchView = 'written', source = band) {
  return intents.reduce(
    ({ source: text, selected, entry }, intent) => {
      const outcome = perform(indexScore(text), selected, view, entry, intent);
      return { source: applyReplacements(text, outcome.replacements), selected: outcome.selected, entry: outcome.entry };
    },
    { source, selected: from, entry: NO_ENTRY },
  );
}
const noteAt = ({ source, selected }: { source: string; selected: NoteAddress }) => findNote(indexScore(source), selected).target.note;

describe('pitch steps', () => {
  it('REQ-020 changePitch: steps follow the key', () => {
    expect(movePitch(pitch('E', 5), 'step', 1, 1)).toEqual(pitch('F', 5, 1));
    expect(movePitch(pitch('C', 5), 'step', -1, -2)).toEqual(pitch('B', 4, -1));
    expect(movePitch(pitch('B', 4), 'octave', 1, 0)).toEqual(pitch('B', 5));
  });

  it('REQ-020 changePitch: semitones prefer notes of the key', () => {
    expect(movePitch(pitch('C', 5), 'semitone', 1, 0)).toEqual(pitch('C', 5, 1));
    expect(movePitch(pitch('D', 5), 'semitone', 1, -3)).toEqual(pitch('E', 5, -1));
    expect(movePitch(pitch('E', 5), 'semitone', 1, 0)).toEqual(pitch('F', 5));
    expect(movePitch(pitch('C', 5), 'semitone', -1, 0)).toEqual(pitch('B', 4));
  });

  it('REQ-020 changePitch: letters take the nearest octave, chord notes go above', () => {
    expect(nearestPitch('B', pitch('C', 5), 0)).toEqual(pitch('B', 4));
    expect(nearestPitch('C', pitch('B', 4), 0)).toEqual(pitch('C', 5));
    expect(pitchAbove('C', pitch('E', 4), 0)).toEqual(pitch('C', 5));
    expect(pitchAbove('E', pitch('E', 4), 0)).toEqual(pitch('E', 5));
  });
});

describe('transposing instruments', () => {
  it('REQ-004 changePitch: a letter names the sounding pitch in the sounding view', () => {
    const written = noteAt(run([{ type: 'letter', step: 'C' }], at(0, 0, 0))).pitch;
    const sounding = noteAt(run([{ type: 'letter', step: 'C' }], at(0, 0, 0), 'sounding')).pitch;
    expect(written?.step).toBe('C');
    // A B flat clarinet writes D to sound C.
    expect(sounding).toMatchObject({ step: 'D' });
  });

  it('REQ-004 enterNote: enters the sounding pitch in the sounding view', () => {
    const { source } = run([{ type: 'delete' }, { type: 'letter', step: 'C' }], at(0, 0, 0), 'sounding');
    expect(noteAt({ source, selected: at(0, 0, 0) })).toMatchObject({ kind: 'pitched', pitch: { step: 'D' } });
  });
});

describe('note entry', () => {
  it('REQ-023 enterNote: enters notes one after another in the chosen length', () => {
    const start = run([{ type: 'delete' }, { type: 'length', name: 'eighth' }, { type: 'letter', step: 'E' }, { type: 'letter', step: 'F' }], at(0, 3, 0));
    const names = [0, 1].map((note) => noteAt({ source: start.source, selected: at(0, 3, note) }));
    expect(names.map(({ pitch: p, value }) => `${p?.step}${value?.name}`)).toEqual(['Eeighth', 'Feighth']);
    expect(start.selected).toEqual(at(0, 3, 2));
  });
});

describe('drums', () => {
  const instruments = byPosition(percussionOf(indexScore(band), DRUMS));

  it('REQ-023 chooseEntryInstrument: is used by the next note entered', () => {
    const snare = instruments.find(({ name }) => name === 'Snare');
    const result = run([{ type: 'delete' }, { type: 'instrument', id: snare?.id ?? '' }, { type: 'enterInstrument' }], at(DRUMS, 0, 1));
    expect(noteAt({ source: result.source, selected: at(DRUMS, 0, 1) }).instrument).toBe(snare?.id);
  });

  it('REQ-023 chooseEntryInstrument: rejects instruments of other parts and pitched parts', () => {
    expect(() => run([{ type: 'instrument', id: 'elsewhere' }], at(DRUMS, 0, 1))).toThrow(EditRejection);
    expect(() => run([{ type: 'instrument', id: instruments[0]?.id ?? '' }], at(0, 0, 0))).toThrow(EditRejection);
    expect(() => run([{ type: 'cycleInstrument', direction: 1 }], at(0, 0, 0))).toThrow(EditRejection);
  });

  it('REQ-021 changePercussionInstrument: arrows go to the next instrument on the staff and back', () => {
    const before = noteAt({ source: band, selected: at(DRUMS, 0, 1) }).instrument;
    const position = instruments.findIndex(({ id }) => id === before);
    const down = run([{ type: 'shift', unit: 'step', direction: -1 }], at(DRUMS, 0, 1));
    expect(instruments.findIndex(({ id }) => id === noteAt(down).instrument)).toBeGreaterThan(position);
    expect(noteAt(run([{ type: 'shift', unit: 'step', direction: 1 }], down.selected, 'written', down.source)).instrument).toBe(before);
  });
});
