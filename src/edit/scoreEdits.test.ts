// Ontology: actionTypes.changePitch
// Ontology: actionTypes.changePercussionInstrument
// Ontology: actionTypes.changeDuration
// Ontology: actionTypes.enterNote
// Ontology: actionTypes.enterPercussionNote
// Ontology: actionTypes.addChordNote
// Ontology: actionTypes.addPercussionChordNote
// Ontology: actionTypes.deleteNote
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { NoteAddress } from '../score/noteAddress';
import { isNote, place } from '../score/measure';
import { isPercussionPart, percussionOf } from '../score/percussion';
import { indexScore } from '../score/scoreIndex';
import type { NoteValue } from './noteValue';
import { EditRejection } from './rejection';
import { applyReplacements, type EditResult, readMeasure } from './scoreDraft';
import {
  addChordNote,
  addPercussionChordNote,
  changeDuration,
  changePercussionInstrument,
  changePitch,
  deleteNote,
  enterNote,
  enterPercussionNote,
} from './scoreEdits';

const band = readFileSync('test/fixtures/band.musicxml', 'utf8');
const TYPES: Record<string, [string, number]> = { w: ['whole', 16], h: ['half', 8], q: ['quarter', 4], e: ['eighth', 2], s: ['16th', 1] };

/** Writes a note such as "C#5q", "Rq", "+E5q" (chord), "C5q~" (tie start), "~C5q" (tie stop). */
function n(text: string, extra = '', voice = '1'): string {
  const [, stop, chord, name, alter, octave, type = 'q', dot, start] = /^(~?)(\+?)([A-GR])([#b]?)(\d?)([whqes])(\.?)(~?)$/.exec(text) ?? [];
  const [typeName, length] = TYPES[type] ?? ['quarter', 4];
  const alterXml = alter ? `<alter>${alter === '#' ? 1 : -1}</alter>` : '';
  const sound = name === 'R' ? '<rest/>' : `<pitch><step>${name}</step>${alterXml}<octave>${octave}</octave></pitch>`;
  const ties = [...(stop ? ['stop'] : []), ...(start ? ['start'] : [])];
  return `<note>${chord ? '<chord/>' : ''}${sound}<duration>${dot ? length * 1.5 : length}</duration>${ties
    .map((tie) => `<tie type="${tie}"/>`)
    .join('')}<voice>${voice}</voice><type>${typeName}</type>${dot ? '<dot/>' : ''}${extra}${
    ties.length > 0 ? `<notations>${ties.map((tie) => `<tied type="${tie}"/>`).join('')}</notations>` : ''
  }</note>`;
}
const bar = (...notes: string[]) => notes.map((text) => (text.startsWith('<') ? text : n(text))).join('');
function score(...bars: string[]): string {
  const attributes =
    '<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
  return `<score-partwise><part-list><score-part id="P"/></part-list><part id="P">${bars
    .map((content, index) => `<measure number="${index + 1}">${index === 0 ? attributes : ''}${content}</measure>`)
    .join('')}</part></score-partwise>`;
}

/** Shows a measure in the notation of `n`, with "'" for shown accidentals and "|" between voices. */
function read(source: string, measure = 0, part = 0): string {
  const items = place(readMeasure(indexScore(source), part, measure)?.items ?? []);
  return items
    .flatMap((item) => {
      if (item.name === 'backup') return ['|'];
      if (!isNote(item)) return [];
      const { note } = item;
      const sign = note.pitch?.alter === 1 ? '#' : note.pitch?.alter === -1 ? 'b' : '';
      const name = note.pitch ? `${note.pitch.step}${sign}${note.accidental ? "'" : ''}${note.pitch.octave}` : note.kind === 'rest' ? 'R' : (note.instrument ?? '?');
      const value = note.value ? { '16th': 's', '32nd': 't', '64th': 'x' }[note.value.name as string] ?? note.value.name.charAt(0) : '?';
      return [`${note.tiesFrom ? '~' : ''}${note.isChordMember ? '+' : ''}${name}${value}${'.'.repeat(note.value?.dots ?? 0)}${note.tiesTo ? '~' : ''}`];
    })
    .join(' ');
}

const beamsIn = (source: string) => [...source.matchAll(/<beam number="1">(\w+)</g)].map(([, kind]) => kind);
const at = (note: number, measure = 0, part = 0): NoteAddress => ({ part, measure, note });
const value = (name: NoteValue['name'], dots = 0): NoteValue => ({ name, dots });
function after(source: string, edit: (index: ReturnType<typeof indexScore>) => EditResult): string {
  return applyReplacements(source, edit(indexScore(source)).replacements);
}
const pitch = (step: string, octave: number, alter = 0) => ({ step, alter, octave });

describe('changePitch', () => {
  it('REQ-020 changePitch: changes only the note', () => {
    const source = score(bar('C5q', 'D5q', 'E5h'));
    expect(after(source, (index) => changePitch(index, at(1), pitch('F', 5)))).toBe(source.replace('<step>D</step>', '<step>F</step>'));
  });

  it('REQ-020 changePitch: shows an accidental and corrects later notes', () => {
    const source = score(bar('C5q', 'C5q', 'C5h'));
    const result = after(source, (index) => changePitch(index, at(1), pitch('C', 5, 1)));
    expect(read(result)).toBe("C5q C#'5q C'5h");
    expect(read(after(result, (index) => changePitch(index, at(1), pitch('D', 5))))).toBe("C5q D5q C'5h");
  });

  it('REQ-020 changePitch: moves all tied notes, also across the bar line', () => {
    const source = score(bar('Rh', 'C5h~'), bar('~C5q~', '~C5q', 'C5h'));
    const result = after(source, (index) => changePitch(index, at(0, 1), pitch('D', 5, 1)));
    expect(read(result)).toBe("Rh D#'5h~");
    expect(read(result, 1)).toBe('~D#5q~ ~D#5q C5h');
  });

  it('REQ-020 changePitch: rejects rests and drum notes', () => {
    const index = indexScore(score(bar('Rw')));
    expect(() => changePitch(index, at(0), pitch('C', 5))).toThrow(EditRejection);
    expect(() => changePitch(indexScore(band), at(0, 0, 3), pitch('C', 5))).toThrow(EditRejection);
  });

  it('REQ-020 changePitch: rejects octaves outside 0 to 9', () => {
    const index = indexScore(score(bar('C5w')));
    expect(() => changePitch(index, at(0), pitch('C', 10))).toThrow(EditRejection);
    expect(() => changePitch(index, at(0), pitch('B', -1))).toThrow(EditRejection);
    expect(changePitch(index, at(0), pitch('C', 9)).replacements).toHaveLength(1);
  });

  it.each([
    ['REQ-026 changePitch', (index: ReturnType<typeof indexScore>, to: NoteAddress) => changePitch(index, to, pitch('C', 5))],
    ['REQ-026 changeDuration', (index: ReturnType<typeof indexScore>, to: NoteAddress) => changeDuration(index, to, value('half'))],
    ['REQ-026 enterNote', (index: ReturnType<typeof indexScore>, to: NoteAddress) => enterNote(index, to, pitch('C', 5), value('half'), false)],
    ['REQ-026 addChordNote', (index: ReturnType<typeof indexScore>, to: NoteAddress) => addChordNote(index, to, pitch('C', 5))],
    ['REQ-026 deleteNote', (index: ReturnType<typeof indexScore>, to: NoteAddress) => deleteNote(index, to)],
  ])('%s: rejects a note that is not in the source', (_, edit) => {
    expect(() => edit(indexScore(score(bar('C5w'))), at(5))).toThrow(EditRejection);
    expect(() => edit(indexScore(score(bar('C5w'))), at(0, 7))).toThrow(EditRejection);
  });
});

describe('changeDuration', () => {
  const change = (source: string, note: number, to: NoteValue) => after(source, (index) => changeDuration(index, at(note), to));

  it('REQ-022 changeDuration: fills the rest of a shortened note with rests', () => {
    expect(read(change(score(bar('C5h', 'D5h')), 0, value('eighth')))).toBe('C5e Re Rq D5h');
  });

  it('REQ-022 changeDuration: takes time from the notes that follow', () => {
    expect(read(change(score(bar('C5q', 'D5e', 'E5e', 'F5h')), 0, value('half')))).toBe('C5h F5h');
    expect(read(change(score(bar('C5q', 'D5h', 'E5q')), 0, value('half')))).toBe('C5h D5q E5q');
  });

  it('REQ-022 changeDuration: ties the pieces that one value cannot write', () => {
    const source = score(bar('C5s', 'D5h', 'Rq', 'Re', 'Rs'));
    expect(read(change(source, 0, value('quarter')))).toBe('C5q D5q~ ~D5s Rq Re Rs');
  });

  it('REQ-022 changeDuration: rejects lengths across the bar line', () => {
    const index = indexScore(score(bar('C5h', 'D5h')));
    expect(() => changeDuration(index, at(1), value('whole'))).toThrow('小節線');
    expect(changeDuration(index, at(0), value('whole')).replacements).toHaveLength(1);
  });

  it('REQ-022 changeDuration: uses the real length of a pickup bar', () => {
    const source = score(bar('C5q')).replace('<measure number="1">', '<measure number="0" implicit="yes">');
    expect(() => changeDuration(indexScore(source), at(0), value('half'))).toThrow('小節線');
  });

  it('REQ-022 changeDuration: rejects tuplets, in the note and in what it would overlap', () => {
    const triplet = '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
    const index = indexScore(score(bar('C5q', n('D5q', triplet), n('E5q', triplet), 'F5q')));
    expect(() => changeDuration(index, at(0), value('half'))).toThrow('連符');
    expect(() => changeDuration(index, at(1), value('half'))).toThrow('連符');
  });

  it('REQ-022 changeDuration: rejects grace notes', () => {
    const source = score(bar('<note><grace/><pitch><step>B</step><octave>4</octave></pitch><voice>1</voice><type>eighth</type></note>', 'C5w'));
    expect(() => changeDuration(indexScore(source), at(0), value('half'))).toThrow('装飾音');
  });

  it('REQ-022 changeDuration: rejects a voice that is interrupted by another', () => {
    const index = indexScore(score(bar('C5q', n('D5q', '', '2'), 'E5h')));
    expect(() => changeDuration(index, at(0), value('half'))).toThrow(EditRejection);
  });

  it('REQ-022 changeDuration: changes the whole chord and leaves other voices alone', () => {
    const source = score(bar('C5q', '+E5q', 'Rq', 'Rh') + '<backup><duration>16</duration></backup>' + n('C4w', '', '2'));
    expect(read(change(source, 1, value('half')))).toBe('C5h +E5h Rh | C4w');
  });

  it('REQ-022 changeDuration: grows a voice that ends early', () => {
    const source = score(bar('C5q') + '<backup><duration>4</duration></backup>' + n('C4w', '', '2'));
    const result = change(source, 0, value('half'));
    expect(read(result)).toBe('C5h | C4w');
    expect(result).toContain('<backup><duration>8</duration></backup>');
  });

  it('REQ-022 changeDuration: refines the divisions of the measure when it has to', () => {
    const source = score(bar('C5q', 'Rq', 'Rh'), bar('D5w'));
    const result = change(source, 0, value('32nd'));
    expect(read(result)).toBe('C5t Rt Rs Re Rq Rh');
    expect(result).toContain('<divisions>8</divisions>');
    expect(result).toContain('<measure number="2"><attributes><divisions>4</divisions></attributes>');
  });

  it('REQ-022 changeDuration: cuts ties that no longer meet', () => {
    const source = score(bar('C5h', 'D5h~'), bar('~D5h', 'Rh'));
    const result = after(source, (index) => changeDuration(index, at(1), value('quarter')));
    expect(read(result)).toBe('C5h D5q Rq');
    expect(read(result, 1)).toBe('D5h Rh');
    expect(read(change(score(bar('C5q~', '~C5q', 'Rh')), 0, value('half')))).toBe('C5h Rh');
  });

  it('REQ-022 changeDuration: keeps the moment of chord names between the notes', () => {
    const harmony = '<harmony><root><root-step>C</root-step></root><kind>major</kind></harmony>';
    const result = change(score(bar('C5q', harmony, 'D5q', 'E5h')), 0, value('half'));
    expect(result).toContain('<kind>major</kind><offset>-4</offset></harmony>');
  });

  it('REQ-022 changeDuration: beams by beat', () => {
    const result = change(score(bar('C5q', 'D5e', 'Re', 'Rh')), 0, value('eighth'));
    expect(read(result)).toBe('C5e Re D5e Re Rh');
    expect(result).not.toContain('<beam');
    const beamed = change(score(bar('C5e', 'Re', 'D5q', 'Rh')), 1, value('eighth'));
    expect(read(beamed)).toBe('C5e Re D5q Rh');
    const joined = after(score(bar('C5e', 'Re', 'Rh', 'Rq')), (index) => enterNote(index, at(1), pitch('D', 5), value('eighth'), false));
    expect([...joined.matchAll(/<beam number="1">(\w+)</g)].map(([, kind]) => kind)).toEqual(['begin', 'end']);
  });

  it('REQ-022 changeDuration: keeps a slur whose end is overwritten', () => {
    const slur = (type: string) => `<notations><slur type="${type}" number="1"/></notations>`;
    const result = change(score(bar(n('C5q', slur('start')), 'D5q', n('E5q', slur('stop')), 'F5q')), 1, value('half'));
    expect(read(result)).toBe('C5q D5h F5q');
    expect([...result.matchAll(/<slur/g)]).toHaveLength(2);
  });
});

describe('enterNote', () => {
  const enter = (source: string, note: number, to: NoteValue) => after(source, (index) => enterNote(index, at(note), pitch('G', 4, 1), to, false));

  it('REQ-023 enterNote: writes a note into a whole-measure rest', () => {
    const source = score('<note><rest measure="yes"/><duration>16</duration></note>');
    const result = enterNote(indexScore(source), at(0), pitch('G', 4, 1), value('quarter'), false);
    expect(read(applyReplacements(source, result.replacements))).toBe("G#'4q Rq Rh");
    expect(result.advances).toBe(true);
  });

  it('REQ-023 enterNote: rejects anything but a rest', () => {
    expect(() => enter(score(bar('C5w')), 0, value('quarter'))).toThrow('休符');
  });

  it('REQ-023 enterNote: rejects percussion parts', () => {
    const index = indexScore(band);
    const source = after(band, () => deleteNote(index, at(0, 0, 3)));
    const drums = indexScore(source);
    expect(() => enterNote(drums, at(0, 0, 3), pitch('C', 5), value('eighth'), isPercussionPart(drums, 3))).toThrow('打楽器');
  });

  it('REQ-023 enterNote: rejects lengths across the bar line', () => {
    expect(() => enter(score(bar('C5h', 'Rh')), 1, value('whole'))).toThrow('小節線');
  });

  it('REQ-023 enterNote: rejects tuplets and interrupted voices', () => {
    const triplet = '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
    expect(() => enter(score(bar(n('Rq', triplet), 'Rh')), 0, value('quarter'))).toThrow('連符');
    expect(() => enter(score(bar('Rq', n('D5q', '', '2'), 'Rh')), 0, value('half'))).toThrow(EditRejection);
  });
});

describe('addChordNote', () => {
  it('REQ-024 addChordNote: adds a note of the same length and selects it', () => {
    const source = score(bar('C5h.', 'Rq'));
    const result = addChordNote(indexScore(source), at(0), pitch('E', 5));
    expect(read(applyReplacements(source, result.replacements))).toBe('C5h. +E5h. Rq');
    expect(result.selected).toEqual(at(1));
  });

  it('REQ-024 addChordNote: rejects rests and pitches that are there already', () => {
    const index = indexScore(score(bar('C5h', '+E5h', 'Rh')));
    expect(() => addChordNote(index, at(2), pitch('E', 5))).toThrow(EditRejection);
    expect(() => addChordNote(index, at(0), pitch('E', 5))).toThrow('同じ音');
  });
});

describe('deleteNote', () => {
  it('REQ-025 deleteNote: leaves a rest of the same length', () => {
    const source = score(bar('C5q~', '~C5q', 'E5h'));
    expect(read(after(source, (index) => deleteNote(index, at(0))))).toBe('Rq C5q E5h');
  });

  it('REQ-025 deleteNote: takes only one note out of a chord', () => {
    const source = score(bar('C5h', '+E5h~', '+G5h', '~E5h'));
    const first = after(source, (index) => deleteNote(index, at(0)));
    expect(read(first)).toBe('E5h~ +G5h ~E5h');
    expect(read(after(source, (index) => deleteNote(index, at(1))))).toBe('C5h +G5h E5h');
    expect(deleteNote(indexScore(source), at(2)).selected).toEqual(at(1));
  });

  it('REQ-025 deleteNote: rejects rests', () => {
    expect(() => deleteNote(indexScore(score(bar('Rw'))), at(0))).toThrow('休符');
  });

  it('REQ-025 deleteNote: corrects accidentals and beams around the gap', () => {
    const beam = (kind: string) => `<beam number="1">${kind}</beam>`;
    const source = score(bar(n('C#5e', `<accidental>sharp</accidental>${beam('begin')}`), n('C#5e', beam('continue')), n('C#5e', beam('end')), 'Re', 'Rh'));
    const result = after(source, (index) => deleteNote(index, at(0)));
    expect(read(result)).toBe("Re C#'5e C#5e Re Rh");
    expect(beamsIn(result)).toEqual(['begin', 'end']);
  });
});

describe('drums', () => {
  const index = indexScore(band);
  const instruments = percussionOf(index, 3);
  const named = (name: string) => {
    const found = instruments.find((item) => item.name === name);
    if (!found) throw new Error(name);
    return found;
  };
  const foreign = { ...named('Snare'), id: 'other' };

  it('REQ-021 percussion: reads places from the score, and uses the usual one for unused instruments', () => {
    expect(named('Closed Hi-Hat')).toMatchObject({ displayStep: 'G', displayOctave: 5, notehead: 'x' });
    expect(named('Ride Cymbal')).toMatchObject({ displayStep: 'F', displayOctave: 5, notehead: 'x' });
  });

  it('REQ-021 changePercussionInstrument: changes sound, place and notehead together', () => {
    const result = after(band, () => changePercussionInstrument(index, at(1, 0, 3), named('Snare'), instruments));
    const items = place(readMeasure(indexScore(result), 3, 0)?.items ?? []).filter(isNote);
    expect(items[1]?.note).toMatchObject({ instrument: 'P1-I38', display: { step: 'C', octave: 5 } });
    expect(items[1]?.xml).not.toContain('notehead');
  });

  it('REQ-021 changePercussionInstrument: rejects pitched notes, foreign instruments and notes without one', () => {
    expect(() => changePercussionInstrument(index, at(0), named('Snare'), instruments)).toThrow('打楽器の音だけ');
    expect(() => changePercussionInstrument(index, at(1, 0, 3), foreign, instruments)).toThrow('定義されていない');
    const bare = indexScore(band.replaceAll(/<instrument id="[^"]*"\/>/g, ''));
    expect(() => changePercussionInstrument(bare, at(1, 0, 3), named('Snare'), instruments)).toThrow('指定がない');
  });

  it('REQ-026 changePercussionInstrument / REQ-026 enterPercussionNote / REQ-026 addPercussionChordNote: reject missing notes', () => {
    expect(() => changePercussionInstrument(index, at(99, 0, 3), named('Snare'), instruments)).toThrow(EditRejection);
    expect(() => enterPercussionNote(index, at(99, 0, 3), named('Snare'), value('eighth'), instruments)).toThrow(EditRejection);
    expect(() => addPercussionChordNote(index, at(99, 0, 3), named('Snare'), instruments)).toThrow(EditRejection);
  });

  it('REQ-023 enterPercussionNote: writes into a rest, with the stem of its voice', () => {
    const drums = indexScore(after(band, () => deleteNote(index, at(1, 0, 3))));
    const result = after(drums.source, () => enterPercussionNote(drums, at(1, 0, 3), named('Snare'), value('16th'), instruments));
    const notes = place(readMeasure(indexScore(result), 3, 0)?.items ?? []).filter(isNote);
    expect(notes[1]?.note).toMatchObject({ kind: 'percussion', instrument: 'P1-I38', stem: 'up', value: { name: '16th' } });
    expect(notes[2]?.note.kind).toBe('rest');
  });

  it('REQ-023 enterPercussionNote: rejects notes, foreign instruments, tuplets, bar lines and interrupted voices', () => {
    const enter = (source: string, note: number, to: NoteValue, instrument = named('Snare')) =>
      enterPercussionNote(indexScore(source), at(note), instrument, to, instruments);
    const triplet = '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
    expect(() => enter(score(bar('C5w')), 0, value('half'))).toThrow('休符');
    expect(() => enter(score(bar('Rw')), 0, value('half'), foreign)).toThrow('定義されていない');
    expect(() => enter(score(bar(n('Rq', triplet), 'Rh')), 0, value('quarter'))).toThrow('連符');
    expect(() => enter(score(bar('Rh', 'Rh')), 1, value('whole'))).toThrow('小節線');
    expect(() => enter(score(bar('Rq', n('D5q', '', '2'), 'Rh')), 0, value('half'))).toThrow(EditRejection);
  });

  it('REQ-024 addPercussionChordNote: adds another instrument, once', () => {
    const result = addPercussionChordNote(index, at(1, 0, 3), named('Crash Cymbal'), instruments);
    const added = indexScore(applyReplacements(band, result.replacements));
    expect(place(readMeasure(added, 3, 0)?.items ?? []).filter(isNote)[2]?.note).toMatchObject({ isChordMember: true, instrument: 'P1-I49' });
    expect(() => addPercussionChordNote(added, at(1, 0, 3), named('Crash Cymbal'), instruments)).toThrow('同じ打楽器');
  });

  it('REQ-024 addPercussionChordNote: rejects pitched notes and foreign instruments', () => {
    expect(() => addPercussionChordNote(index, at(0), named('Snare'), instruments)).toThrow('打楽器の音だけ');
    expect(() => addPercussionChordNote(index, at(1, 0, 3), foreign, instruments)).toThrow('定義されていない');
  });
});

describe('layout of the file', () => {
  it('NFR-001 enterNote: writes new elements in the style of the file and touches nothing else', () => {
    const crlf = band.replaceAll('\n', '\r\n');
    const result = after(crlf, (index) => changeDuration(index, at(0, 3), value('half')));
    expect(result.replace(/\r\n/g, '')).not.toContain('\n');
    const rest = ['<note>', '  <rest/>', '  <duration>8</duration>', '  <voice>1</voice>', '  <type>half</type>', '</note>'];
    expect(result).toContain(rest.map((line) => `      ${line}`).join('\r\n'));
    expect(read(result, 3)).toBe('Eb5h Rh');
    const [before, now] = [crlf, result].map((source) => source.split('<measure number="4">')[0]);
    expect(now).toBe(before);
  });
});

// Cases found by the review of the change against the ontology.
describe('review cases', () => {
  const beam = (kind: string) => `<beam number="1">${kind}</beam>`;
  const four = (first: string, ...others: string[]) =>
    score(bar(n(first, `<stem>up</stem>${beam('begin')}`), ...others, n('D5e', `<stem>up</stem>${beam('continue')}`), n('E5e', `<stem>up</stem>${beam('continue')}`), n('F5e', `<stem>up</stem>${beam('end')}`), 'Rh'));
  const clef = '<attributes><clef><sign>F</sign><line>4</line></clef></attributes>';

  it('REQ-022 changeDuration: rejects when the voice goes on after a <backup>', () => {
    const source = score(bar('C5q') + '<backup><duration>4</duration></backup>' + n('D4q', '', '2') + bar('E5q', 'F5h'));
    expect(() => changeDuration(indexScore(source), at(0), value('half'))).toThrow(EditRejection);
  });

  it('REQ-022 changeDuration: rejects when a clef changes inside the range', () => {
    const index = indexScore(score(bar('C5q', clef, 'D5q', 'E5h')));
    expect(() => changeDuration(index, at(0), value('half'))).toThrow(EditRejection);
    expect(changeDuration(index, at(1), value('half')).replacements).not.toHaveLength(0);
  });

  it('REQ-022 changeDuration: a measure rest that is shortened becomes an ordinary rest', () => {
    const source = score('<note><rest measure="yes"/><duration>16</duration></note>');
    const result = after(source, (index) => changeDuration(index, at(0), value('quarter')));
    expect(result).not.toContain('measure="yes"');
    expect(read(result)).toBe('Rq Rq Rh');
  });

  it('REQ-022 changeDuration: changes nothing when the length is the same', () => {
    expect(changeDuration(indexScore(four('C5e')), at(0), value('eighth')).replacements).toEqual([]);
  });

  it('REQ-022 changeDuration: keeps the beams and stems outside the range', () => {
    const source = four('C5e');
    const result = after(source, (index) => changeDuration(index, at(3), value('16th')));
    expect(read(result)).toBe('C5e D5e E5e F5s Rs Rh');
    expect(beamsIn(result)).toEqual(['begin', 'continue', 'continue', 'end']);
  });

  it('REQ-025 deleteNote: a chord member goes without touching beams and stems', () => {
    const source = four('C5e', '+G5e');
    const result = after(source, (index) => deleteNote(index, at(1)));
    expect(result).toBe(four('C5e'));
  });

  it('REQ-025 deleteNote: the note left over keeps its own fingering and slur', () => {
    const own = '<notations><slur type="start" number="1"/><technical><fingering>3</fingering></technical></notations>';
    const other = '<notations><technical><fingering>1</fingering></technical><articulations><staccato/></articulations></notations>';
    const result = after(score(bar(n('C5h', other), n('+E5h', own), 'Rh')), (index) => deleteNote(index, at(0)));
    expect(read(result)).toBe('E5h Rh');
    for (const kept of ['<slur type="start"', '<fingering>3<', '<staccato/>']) expect(result).toContain(kept);
    expect(result).not.toContain('<fingering>1<');
  });

  it('REQ-025 deleteNote: removes a grace note and selects its neighbour', () => {
    const grace = '<note><grace/><pitch><step>B</step><octave>4</octave></pitch><voice>1</voice><type>eighth</type></note>';
    const source = score(bar('C5w', grace));
    const result = deleteNote(indexScore(source), at(1));
    expect(applyReplacements(source, result.replacements)).toBe(score(bar('C5w')));
    expect(result.selected).toEqual(at(0));
  });

  it.each([
    ['REQ-025 deleteNote', (index: ReturnType<typeof indexScore>) => deleteNote(index, at(0))],
    ['REQ-022 changeDuration', (index: ReturnType<typeof indexScore>) => changeDuration(index, at(0), value('half'))],
  ])('%s: shows the accidental that a cut tie had covered', (_, edit) => {
    const source = score(bar(n('C#5w~', '<accidental>sharp</accidental>')), bar('~C#5w'));
    expect(read(after(source, edit), 1)).toBe("C#'5w");
  });

  it('REQ-023 enterNote / REQ-024 addChordNote: reject octaves outside 0 to 9', () => {
    const index = indexScore(score(bar('C5h', 'Rh')));
    expect(() => enterNote(index, at(1), pitch('C', 10), value('half'), false)).toThrow('0〜9');
    expect(() => addChordNote(index, at(0), pitch('C', 10))).toThrow('0〜9');
    expect(addChordNote(index, at(0), pitch('C', 9)).replacements).toHaveLength(1);
  });

  it('REQ-021 changePercussionInstrument: rejects an instrument that is in the chord already', () => {
    const index = indexScore(band);
    const instruments = percussionOf(index, 3);
    const [first, second] = instruments;
    if (!first || !second) throw new Error('no instruments');
    const one = after(band, () => changePercussionInstrument(index, at(1, 0, 3), first, instruments));
    const two = after(one, (next) => addPercussionChordNote(next, at(1, 0, 3), second, instruments));
    expect(() => changePercussionInstrument(indexScore(two), at(1, 0, 3), second, instruments)).toThrow('すでに');
  });
});
