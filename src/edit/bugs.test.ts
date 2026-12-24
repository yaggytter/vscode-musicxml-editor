// Ontology: actionTypes.changeDuration
// Ontology: actionTypes.deleteNote
// Ontology: actionTypes.changePercussionInstrument
// Ontology: actionTypes.followSourceCursor
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ScoreSession } from '../preview/scoreSession';
import { noteAtOffset, noteRange } from '../score/navigate';
import { percussionOf } from '../score/percussion';
import { indexScore } from '../score/scoreIndex';
import { perform } from './editor';
import { EditRejection } from './rejection';
import { applyReplacements, type EditResult } from './scoreDraft';
import { addChordNote, changeDuration, changePercussionInstrument, changePitch, deleteNote } from './scoreEdits';

type Extra = { slurs?: string; beam?: string; ties?: string; voice?: string; front?: string; chord?: boolean };
const LENGTHS: Record<number, string> = { 1: '16th', 2: 'eighth', 4: 'quarter', 8: 'half', 16: 'whole' };

/** A note with divisions of 4 per quarter. Slurs and ties are written as "stop start". */
function note(step: string, duration: number, { slurs = '', beam, ties = '', voice = '1', front = '', chord }: Extra = {}): string {
  const list = (text: string, make: (type: string) => string) => text.split(' ').filter(Boolean).map(make).join('');
  const notations = list(ties, (type) => `<tied type="${type}"/>`) + list(slurs, (type) => `<slur type="${type}" number="1"/>`);
  const sound = step === 'R' ? '<rest/>' : `<pitch><step>${step}</step><octave>5</octave></pitch>`;
  return `<note>${front}${chord ? '<chord/>' : ''}${sound}${front.includes('grace') ? '' : `<duration>${duration}</duration>`}${list(ties, (type) => `<tie type="${type}"/>`)}<voice>${voice}</voice><type>${LENGTHS[duration]}</type>${
    beam ? `<beam number="1">${beam}</beam>` : ''
  }${notations ? `<notations>${notations}</notations>` : ''}</note>`;
}
const ATTRIBUTES = '<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
const score = (...bars: string[]) =>
  `<score-partwise><part-list><score-part id="P"/></part-list><part id="P">${bars.map((bar, index) => `<measure number="${index + 1}">${index === 0 ? ATTRIBUTES : ''}${bar}</measure>`).join('')}</part></score-partwise>`;
const at = (number: number, measure = 0, part = 0) => ({ part, measure, note: number });
const half = { name: 'half', dots: 0 } as const;
function after(source: string, edit: (index: ReturnType<typeof indexScore>) => EditResult): string {
  return applyReplacements(source, edit(indexScore(source)).replacements);
}
/** What each note carries, such as "C slur:start" */
const marks = (source: string, name: string) =>
  [...source.matchAll(/<note>[\s\S]*?<\/note>/g)].map(([xml]) => {
    const found = [...xml.matchAll(name === 'beam' ? /<beam number="1">(\w+)</g : new RegExp(`<${name} type="(\\w+)"`, 'g'))].map(([, type]) => type);
    return [/<step>(\w)/.exec(xml)?.[1] ?? 'R', ...found].join(' ');
  });

describe('selection in compact files', () => {
  const source = score(note('C', 4) + note('D', 4) + note('E', 4) + note('F', 4));

  it('REQ-011 followSourceCursor: the start of a note belongs to that note', () => {
    const index = indexScore(source);
    const range = noteRange(index, at(2));
    expect(noteAtOffset(index, range?.start ?? 0)).toEqual(at(2));
    expect(noteAtOffset(index, noteRange(index, at(3))?.end ?? 0)).toEqual(at(3));
  });

  it('REQ-011 selectNote: a change before the notes does not move the selection', () => {
    const session = new ScoreSession(source);
    session.select(at(2), 1);
    session.replaceText(` ${source}`, [{ start: 0, end: 0, text: ' ' }], 2);
    expect(session.selected).toEqual(at(2));
  });
});

describe('slurs', () => {
  const lengthen = (source: string, number: number) => marks(after(source, (index) => changeDuration(index, at(number), half)), 'slur');

  it('REQ-022 changeDuration: keeps slurs that only touch at the changed notes', () => {
    const separate = score(note('C', 4, { slurs: 'start' }) + note('D', 4, { slurs: 'stop' }) + note('E', 4, { slurs: 'start' }) + note('F', 4, { slurs: 'stop' }));
    expect(lengthen(separate, 1)).toEqual(['C start', 'D stop start', 'F stop']);
    const chained = score(note('C', 4, { slurs: 'start' }) + note('D', 4, { slurs: 'stop start' }) + note('E', 4) + note('F', 4, { slurs: 'stop' }));
    expect(lengthen(chained, 0)).toEqual(['C start', 'E', 'F stop']);
  });

  it('REQ-022 changeDuration: removes a slur that loses both ends', () => {
    const source = score(note('C', 4) + note('D', 2, { slurs: 'start' }) + note('E', 2, { slurs: 'stop' }) + note('F', 8));
    expect(lengthen(source, 0)).toEqual(['C', 'F']);
  });

  it('REQ-022 changeDuration: keeps the slur end of a rest that becomes shorter', () => {
    const source = score(note('C', 4) + note('R', 8, { slurs: 'start' }) + note('F', 4, { slurs: 'stop' }));
    expect(lengthen(source, 0)).toEqual(['C start', 'R', 'F stop']);
  });

  it('REQ-025 deleteNote: a grace note takes its slur along, or hands it on', () => {
    const grace = (slurs: string) => note('B', 2, { front: '<grace/>', slurs });
    const remove = (source: string, number: number) => marks(after(source, (index) => deleteNote(index, at(number))), 'slur');
    expect(remove(score(grace('start') + note('C', 16, { slurs: 'stop' })), 0)).toEqual(['C']);
    expect(remove(score(grace('start') + note('C', 8) + note('D', 8, { slurs: 'stop' })), 0)).toEqual(['C start', 'D stop']);
  });

  it('REQ-025 deleteNote: a chord keeps a slur written on the deleted member', () => {
    const source = score(note('C', 8, { slurs: 'start' }) + note('D', 8) + note('F', 8, { slurs: 'stop', chord: true }));
    expect(marks(after(source, (index) => deleteNote(index, at(2))), 'slur')).toEqual(['C start', 'D stop']);
  });
});

describe('beams', () => {
  it('REQ-022 changeDuration: updates beams that a file writes on every chord note', () => {
    const source = score(note('C', 2, { beam: 'begin' }) + note('E', 2, { beam: 'begin', chord: true }) + note('D', 2, { beam: 'end' }) + note('R', 4) + note('R', 8));
    const result = after(source, (index) => changeDuration(index, at(0), { name: 'quarter', dots: 0 }));
    expect(marks(result, 'beam')).toEqual(['C', 'E', 'R', 'R']);
  });

  it('REQ-022 changeDuration: puts beams over a rest right', () => {
    const bar = (rest: string) => score(note('C', 1, { beam: 'begin' }) + rest + note('D', 2, { beam: 'end' }) + note('R', 4) + note('R', 8));
    const result = after(bar(note('R', 1)), (index) => changeDuration(index, at(2), { name: '16th', dots: 0 }));
    expect(marks(result, 'beam').slice(0, 3)).toEqual(['C', 'R', 'D']);
    const elsewhere = after(bar(note('R', 1)), (index) => changeDuration(index, at(4), { name: 'quarter', dots: 0 }));
    expect(marks(elsewhere, 'beam').slice(0, 3)).toEqual(['C begin', 'R', 'D end']);
  });

  it('REQ-025 deleteNote: beams the grace notes that are left', () => {
    const grace = (step: string, beam: string) => note(step, 1, { front: '<grace/>', beam });
    const two = score(grace('A', 'begin') + grace('B', 'end') + note('C', 16));
    expect(marks(after(two, (index) => deleteNote(index, at(0))), 'beam')).toEqual(['B', 'C']);
    const three = score(grace('A', 'begin') + grace('B', 'continue') + grace('D', 'end') + note('C', 16));
    expect(marks(after(three, (index) => deleteNote(index, at(0))), 'beam')).toEqual(['B begin', 'D end', 'C']);
  });
});

describe('ties', () => {
  it('REQ-022 changeDuration: keeps the tie inside a note that was split', () => {
    const source = score(note('A', 1) + note('B', 2, { ties: 'start' }) + note('B', 8, { ties: 'stop' }) + note('R', 4) + note('R', 1));
    const result = after(source, (index) => changeDuration(index, at(0), { name: 'quarter', dots: 1 }));
    expect(marks(result, 'tie')).toEqual(['A', 'B start', 'B stop', 'R', 'R']);
  });

  it('REQ-020 changePitch: ends on grace notes that are tied both ways', () => {
    const grace = note('C', 2, { front: '<grace/>', ties: 'stop start' });
    const result = after(score(grace + grace + note('C', 16, { ties: 'stop' })), (index) => changePitch(index, at(0), { step: 'D', alter: 0, octave: 5 }));
    expect(marks(result, 'tie').map((text) => text.charAt(0))).toEqual(['D', 'D', 'D']);
  });

  it('REQ-020 changePitch: follows a tie into another voice', () => {
    const source = score(note('C', 8, { ties: 'start' }) + note('C', 8, { ties: 'stop', voice: '2' }));
    const result = after(source, (index) => changePitch(index, at(0), { step: 'D', alter: 0, octave: 5 }));
    expect(marks(result, 'tie')).toEqual(['D start', 'D stop']);
  });

  it('REQ-021 changePercussionInstrument: changes tied notes together', () => {
    const band = readFileSync('test/fixtures/band.musicxml', 'utf8');
    const instruments = percussionOf(indexScore(band), 3);
    const [from, to] = instruments;
    if (!from || !to) throw new Error('no instruments');
    const drum = (type: string) =>
      `<note><unpitched><display-step>${from.displayStep}</display-step><display-octave>${from.displayOctave}</display-octave></unpitched><duration>16</duration><tie type="${type}"/><instrument id="${from.id}"/><voice>1</voice><type>whole</type></note>`;
    const result = after(score(drum('start'), drum('stop')), (index) => changePercussionInstrument(index, at(0), to, instruments));
    expect([...result.matchAll(/<instrument id="([^"]*)"/g)].map(([, id]) => id)).toEqual([to.id, to.id]);
  });
});

describe('unusual measures', () => {
  const direction = '<direction><direction-type><words>x</words></direction-type></direction>';

  it('REQ-022 changeDuration: rejects a chord with a direction between its notes', () => {
    const source = score(note('C', 4) + direction + note('E', 4, { chord: true }) + note('D', 4) + note('R', 8));
    expect(() => changeDuration(indexScore(source), at(0), half)).toThrow(EditRejection);
    const result = after(source, (index) => deleteNote(index, at(0)));
    expect(marks(result, 'tie')).toEqual(['E', 'D', 'R']);
    expect(result).not.toContain('<chord/>');
  });

  it('REQ-022 changeDuration: a short first measure is a pickup, a short later one is not', () => {
    const source = score(note('C', 4), note('D', 4));
    expect(() => changeDuration(indexScore(source), at(0), half)).toThrow('小節線');
    expect(changeDuration(indexScore(source), at(0, 1), half).replacements).toHaveLength(1);
  });

  it('REQ-024 addChordNote / REQ-022 changeDuration: cue notes stay cue notes', () => {
    const source = score(note('C', 8, { front: '<cue/>' }) + note('R', 8));
    const chord = after(source, (index) => addChordNote(index, at(0), { step: 'E', alter: 0, octave: 5 }));
    expect(chord.match(/<note><cue\/>/g)).toHaveLength(2);
    expect(after(source, (index) => changeDuration(index, at(0), { name: 'quarter', dots: 0 })).match(/<cue\/>/g)).toHaveLength(2);
  });

  it('REQ-011 selectNote: undoing a whole measure makes older drawings unusable', () => {
    const [one, two] = [score(note('C', 16), note('D', 16)), score(note('C', 16), note('E', 16), note('D', 16))];
    const session = new ScoreSession(two);
    session.select(at(0), 1);
    const start = two.indexOf('<measure number="2">');
    const end = two.indexOf('<measure number="3">');
    expect(session.stepBack(one, [{ start, end, text: '' }], 2)).toBeUndefined();
  });
});

describe('drums that share a line or a moment', () => {
  const instruments = ['H G 5', 'S C 5', 'X C 5', 'K F 4'].map((text) => {
    const [id = '', displayStep = '', octave] = text.split(' ');
    return { id, name: id, displayStep, displayOctave: Number(octave), notehead: undefined, midiKey: 38 };
  });
  const [, , , kick] = instruments;
  const drum = (id: string, { chord = false, tie = '', grace = false } = {}) => {
    const { displayStep, displayOctave } = instruments.find((item) => item.id === id) ?? { displayStep: 'C', displayOctave: 5 };
    return `<note>${grace ? '<grace/>' : ''}${chord ? '<chord/>' : ''}<unpitched><display-step>${displayStep}</display-step><display-octave>${displayOctave}</display-octave></unpitched>${grace ? '' : '<duration>16</duration>'}${tie && `<tie type="${tie}"/>`}<instrument id="${id}"/><voice>1</voice><type>whole</type></note>`;
  };
  const drums = (...bars: string[]) => {
    const definitions = instruments.map(({ id }) => `<score-instrument id="${id}"><instrument-name>${id}</instrument-name></score-instrument>`).join('');
    return score(...bars).replace('<score-part id="P"/>', `<score-part id="P"><part-name>D</part-name>${definitions}</score-part>`);
  };
  const heard = (source: string) => [...source.matchAll(/<note>[\s\S]*?<\/note>/g)].map(([xml]) => (/<instrument id="(\w)/.exec(xml)?.[1] ?? 'R') + (xml.includes('<tie ') ? '~' : ''));

  it('REQ-021 changePercussionInstrument: moves from its own place when the same drum sounds twice', () => {
    const source = drums(drum('S', { grace: true }) + drum('S'));
    const move = (direction: 1 | -1) => {
      const { replacements } = perform(indexScore(source), at(1), 'written', { value: undefined, instrument: undefined }, { type: 'shift', unit: 'step', direction });
      return heard(applyReplacements(source, replacements));
    };
    expect(move(1)).toEqual(['S', 'H']);
    expect(move(-1)).toEqual(['S', 'X']);
  });

  it('REQ-021 changePercussionInstrument: follows the tie of the same drum, not of another on the same line', () => {
    const source = drums(drum('S', { tie: 'start' }) + drum('X', { tie: 'start', chord: true }), drum('S', { tie: 'stop' }) + drum('X', { tie: 'stop', chord: true }));
    if (!kick) throw new Error('no kick');
    expect(heard(after(source, (index) => changePercussionInstrument(index, at(1), kick, instruments)))).toEqual(['S~', 'K~', 'S~', 'K~']);
    expect(heard(after(source, (index) => deleteNote(index, at(1))))).toEqual(['S~', 'S~', 'X']);
  });

  it('REQ-021 changePercussionInstrument: rejects a drum that is in the chord of a tied note', () => {
    const source = drums(drum('S', { tie: 'start' }), drum('S', { tie: 'stop' }) + drum('K', { chord: true }));
    if (!kick) throw new Error('no kick');
    expect(() => changePercussionInstrument(indexScore(source), at(0), kick, instruments)).toThrow('すでに');
  });

  it('REQ-022 changeDuration: rejects when the voice goes on behind a <forward>', () => {
    const time = (name: string, duration: number) => `<${name}><duration>${duration}</duration></${name}>`;
    const source = score(note('C', 4) + time('forward', 12) + time('backup', 12) + note('E', 4) + time('forward', 8));
    expect(() => changeDuration(indexScore(source), at(0), half)).toThrow(EditRejection);
  });

  it('REQ-025 deleteNote: the selection stays in the voice after a last grace note', () => {
    const source = score(note('C', 16) + note('B', 2, { front: '<grace/>' }) + '<backup><duration>16</duration></backup>' + note('D', 16, { voice: '2' }));
    expect(deleteNote(indexScore(source), at(1)).selected).toEqual(at(0));
  });
});
