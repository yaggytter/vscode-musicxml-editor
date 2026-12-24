// Ontology: actionTypes.startPlayback
import { describe, expect, it } from 'vitest';
import { findNote } from '../edit/scoreDraft';
import { note, score, START } from '../playback/testScore';
import { partSounds } from './midiSound';
import { indexScore } from './scoreIndex';

function soundOf(definition: string, bar: string, number = 0) {
  const index = indexScore(score([{ definition, bars: [START + bar] }]));
  const { target, state } = findNote(index, { part: 0, measure: 0, note: number });
  return partSounds(index, 0)(target, state);
}
const named = (name: string) => soundOf(`<part-name>${name}</part-name>`, note('C4', 4))?.program;
const drum = (step: string, octave: number, extra = '') =>
  `<note><unpitched><display-step>${step}</display-step><display-octave>${octave}</display-octave></unpitched><duration>1</duration>${extra}</note>`;

describe('REQ-030 startPlayback: what notes sound like', () => {
  it('takes the program and volume from the file', () => {
    const definition = '<part-name>Flute</part-name><score-instrument id="I1"><instrument-name>x</instrument-name></score-instrument><midi-instrument id="I1"><midi-program>41</midi-program><volume>50</volume></midi-instrument>';
    expect(soundOf(definition, note('C4', 4))).toEqual({ key: 60, program: 41, volume: 0.5 });
  });

  it('follows the instrument of the note', () => {
    const instrument = (id: string, program: number) => `<midi-instrument id="${id}"><midi-program>${program}</midi-program></midi-instrument>`;
    const definition = `<part-name>Reeds</part-name>${instrument('I1', 74)}${instrument('I2', 72)}`;
    expect(soundOf(definition, note('C4', 4, '<instrument id="I2"/>'))?.program).toBe(72);
  });

  it('chooses the program by name when the file has none', () => {
    const names = { Violin: 41, 'Violoncello': 43, 'Contrabass': 44, 'Bass Clarinet': 72, 'Bass Trombone': 58, 'Horn in F': 61, 'English Horn': 70, 'Alto Sax': 66, 'Electric Guitar': 28, Bass: 34, 'トランペット': 57, Something: 1 };
    expect(Object.fromEntries(Object.keys(names).map((name) => [name, named(name)]))).toEqual(names);
  });

  it('chooses the program by the name of the instrument that a note names', () => {
    const instrument = (id: string, name: string) => `<score-instrument id="${id}"><instrument-name>${name}</instrument-name></score-instrument>`;
    const definition = `<part-name>Reeds</part-name>${instrument('I1', 'Flute')}${instrument('I2', 'Alto Saxophone')}`;
    expect(soundOf(definition, note('C4', 4, '<instrument id="I2"/>'))?.program).toBe(66);
    expect(soundOf(definition, note('C4', 4))?.program).toBe(74);
  });

  it('sounds transposing instruments at their real pitch, octaves included', () => {
    const transpose = (xml: string) => `<attributes><transpose>${xml}</transpose></attributes>${note('C4', 4)}`;
    expect(soundOf('<part-name>Clarinet</part-name>', transpose('<diatonic>-1</diatonic><chromatic>-2</chromatic>'))?.key).toBe(58);
    expect(soundOf('<part-name>Guitar</part-name>', transpose('<chromatic>0</chromatic><octave-change>-1</octave-change>'))?.key).toBe(48);
  });

  it('takes the key of a drum from the file, and from its place on the staff without one', () => {
    const definition = '<part-name>Drums</part-name><score-instrument id="I1"><instrument-name>Snare</instrument-name></score-instrument><score-instrument id="I2"><instrument-name>?</instrument-name></score-instrument><midi-instrument id="I1"><midi-unpitched>41</midi-unpitched></midi-instrument>';
    expect(soundOf(definition, drum('C', 5, '<instrument id="I1"/>'))).toEqual({ key: 40, program: undefined, volume: 0.8 });
    expect(soundOf(definition, drum('G', 5, '<instrument id="I2"/><notehead>x</notehead>'))?.key).toBe(42);
    expect(soundOf('<part-name>Drums</part-name>', drum('F', 4))?.key).toBe(35);
    expect(soundOf('<part-name>Drums</part-name>', drum('C', 3))?.key).toBe(38);
  });

  it('is silent for a rest', () => expect(soundOf('<part-name>x</part-name>', '<note><rest/><duration>4</duration></note>')).toBeUndefined());
});
