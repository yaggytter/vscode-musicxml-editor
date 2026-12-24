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

// Cases found by the review of the change against the ontology.
describe('review cases', () => {
  const note = (sound: string, duration: number, rest = '<voice>1</voice>') => `<note>${sound}<duration>${duration}</duration>${rest}</note>`;
  const low = '<pitch><step>C</step><octave>2</octave></pitch>';
  const part = (id: string, beats: number, clef: string, bars: readonly string[]) =>
    `<part id="${id}">${bars
      .map((bar, index) => `<measure number="${index + 1}">${index === 0 ? `<attributes><divisions>1</divisions><time><beats>${beats}</beats><beat-type>4</beat-type></time><clef><sign>${clef}</sign></clef></attributes>` : ''}${bar}</measure>`)
      .join('')}</part>`;
  const score = (list: string, ...parts: string[]) => `<score-partwise><part-list>${list}</part-list>${parts.join('')}</score-partwise>`;
  const pitched = (beats: number, ...bars: string[]) => score('<score-part id="P"><part-name>P</part-name></score-part>', part('P', beats, 'G', bars));

  it('REQ-023 enterNote: takes the octave from the last note of the voice, however far back', () => {
    const rest = note('<rest/>', 4);
    const source = pitched(4, note(low, 4), rest, rest, rest, rest, rest);
    const result = run([{ type: 'letter', step: 'D' }], at(0, 5, 0), 'written', source);
    expect(noteAt({ source: result.source, selected: at(0, 5, 0) }).pitch).toEqual(pitch('D', 2));
  });

  it.each([
    [3, { name: 'half', dots: 1 }],
    [5, { name: 'whole', dots: 0 }],
  ])('REQ-023 enterNote: fills a %i/4 measure rest with the longest value that fits', (beats, value) => {
    const source = pitched(beats, note('<rest measure="yes"/>', beats, '<voice>1</voice><type>whole</type>'));
    expect(noteAt({ ...run([{ type: 'letter', step: 'C' }], at(0, 0, 0), 'written', source), selected: at(0, 0, 0) }).value).toEqual(value);
  });

  it('REQ-023 enterNote: rejects drum parts that define no instruments', () => {
    const drums = part('D', 4, 'percussion', [note('<rest/>', 4)]);
    const source = score('<score-part id="D"><part-name>D</part-name></score-part>', drums);
    expect(() => run([{ type: 'letter', step: 'C' }], at(0, 0, 0), 'written', source)).toThrow('打楽器');
  });

  it('REQ-023 enterNote: the selection stays in the voice', () => {
    const second = `<backup><duration>4</duration></backup>${note('<rest/>', 4, '<voice>2</voice>')}`;
    const source = pitched(4, note(low, 4) + second, note(low, 4), note(low, 4) + second);
    const result = run([{ type: 'letter', step: 'C' }], at(0, 0, 1), 'written', source);
    expect(result.selected).toEqual(at(0, 2, 1));
  });

  it('REQ-023 enterPercussionNote: uses an instrument of its own part when another part chose the last one', () => {
    const define = (id: string) => `<score-part id="${id}"><part-name>${id}</part-name><score-instrument id="${id}-I"><instrument-name>I</instrument-name></score-instrument></score-part>`;
    const source = score(define('A') + define('B'), part('A', 4, 'percussion', [note('<rest/>', 4)]), part('B', 4, 'percussion', [note('<rest/>', 4)]));
    const chosen = run([{ type: 'instrument', id: 'A-I' }], at(0, 0, 0), 'written', source);
    const { replacements } = perform(indexScore(source), at(1, 0, 0), 'written', chosen.entry, { type: 'enterInstrument' });
    expect(applyReplacements(source, replacements)).toContain('<instrument id="B-I"/>');
  });

  it('REQ-023 chooseEntryInstrument: never changes the score', () => {
    const instrument = percussionOf(indexScore(band), DRUMS)[0]?.id ?? '';
    expect(run([{ type: 'instrument', id: instrument }], at(DRUMS, 0, 1)).source).toBe(band);
  });

  it('REQ-021 changePercussionInstrument: skips what sounds at the same moment in other voices', () => {
    const index = indexScore(band);
    const moments = findNote(index, at(DRUMS, 0, 0)).placed.flatMap(({ note: info, onset }) => (info && onset === 0 ? [info] : []));
    const own = moments[0]?.instrument;
    const others = moments.slice(1).map(({ instrument }) => instrument);
    expect(others.length).toBeGreaterThan(0);
    let state = run([], at(DRUMS, 0, 0));
    for (let count = 0; count < 6; count += 1) {
      try {
        state = run([{ type: 'shift', unit: 'step', direction: -1 }], state.selected, 'written', state.source);
      } catch (error) {
        expect(error).toBeInstanceOf(EditRejection);
      }
      expect(others).not.toContain(noteAt(state).instrument);
    }
    expect(noteAt(state).instrument).not.toBe(own);
  });
});
