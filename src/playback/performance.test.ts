// Ontology: actionTypes.startPlayback
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { indexScore } from '../score/scoreIndex';
import { Performance, type PlayedNote } from './performance';
import { note, rest, score, START } from './testScore';

const TIE = { start: '<tie type="start"/>', stop: '<tie type="stop"/>' };

function play(source: string, from?: { part: number; measure: number; note: number }): readonly PlayedNote[] {
  const performance = new Performance(indexScore(source), from);
  const notes: PlayedNote[] = [];
  for (;;) {
    const passage = performance.next(1);
    notes.push(...passage.notes);
    if (passage.isLast) return notes;
  }
}
const times = (notes: readonly PlayedNote[]) => notes.map(({ key, at, sounds }) => [key, Number(at.toFixed(3)), Number(sounds.toFixed(3))]);

describe('REQ-030 startPlayback: when notes sound', () => {
  it('plays 120 quarter notes a minute unless told otherwise', () => {
    expect(times(play(score([{ bars: [START + note('C4', 1) + rest(1) + note('A4', 2)] }])))).toEqual([[60, 0, 0.5], [69, 1, 1]]);
  });

  it('follows tempo changes, also in the middle of a measure and from a metronome mark', () => {
    const slow = '<direction><direction-type><words>x</words></direction-type><sound tempo="60"/></direction>';
    const mark = '<direction><direction-type><metronome><beat-unit>half</beat-unit><per-minute>c. 60</per-minute></metronome></direction-type></direction>';
    const bars = [START + note('C4', 2) + slow + note('D4', 2), mark + note('E4', 4)];
    expect(times(play(score([{ bars }])))).toEqual([[60, 0, 1], [62, 1, 2], [64, 3, 2]]);
  });

  it('starts at the selected note, in the tempo that holds there', () => {
    const bars = [`${START}<sound tempo="60"/>${note('C4', 4)}`, note('D4', 2) + note('E4', 2)];
    expect(times(play(score([{ bars }]), { part: 0, measure: 1, note: 1 }))).toEqual([[64, 0, 2]]);
  });

  it('sounds tied notes once, across measures, and shows each of them', () => {
    const bars = [START + note('C4', 2) + note('D4', 2, TIE.start), note('D4', 4, TIE.stop)];
    const notes = play(score([{ bars }]));
    expect(times(notes)).toEqual([[60, 0, 1], [62, 1, 3], [62, 2, 0]]);
    expect(notes.map(({ noteId, duration }) => [noteId, duration])).toEqual([['mxl-n0-0-0', 1], ['mxl-n0-0-1', 1], ['mxl-n0-1-0', 2]]);
  });

  it('sounds the end of a tie when playing starts there', () => {
    const bars = [START + note('D4', 4, TIE.start), note('D4', 4, TIE.stop)];
    expect(times(play(score([{ bars }]), { part: 0, measure: 1, note: 0 }))).toEqual([[62, 0, 2]]);
  });

  it('keeps the parts together, whatever their divisions and voices', () => {
    const first = START + note('C4', 4);
    const second = `<attributes><divisions>8</divisions></attributes>${note('E4', 32)}<backup><duration>16</duration></backup>${note('G4', 16)}`;
    expect(times(play(score([{ bars: [first, note('C5', 4)] }, { bars: [second, note('E5', 32)] }])))).toEqual([
      [60, 0, 2], [64, 0, 2], [67, 1, 1], [72, 2, 2], [76, 2, 2],
    ]);
  });

  it('follows divisions that change in the middle of a measure', () => {
    const bars = [`${START}${note('C4', 2)}<attributes><divisions>2</divisions></attributes>${note('D4', 4)}`];
    expect(times(play(score([{ bars }])))).toEqual([[60, 0, 1], [62, 1, 1]]);
  });

  it('keeps a tie over a barline when another part has a longer measure', () => {
    const tied = [START + note('C4', 4, TIE.start), note('C4', 4, TIE.stop)];
    const longer = [START + note('E4', 5), note('E4', 4)];
    expect(times(play(score([{ bars: tied }, { bars: longer }]))).filter(([key]) => key === 60)).toEqual([[60, 0, 4], [60, 2.5, 0]]);
  });

  it('moves a tempo mark by its offset when that is meant for playing', () => {
    const mark = (sound: string) => `<direction><direction-type><words>x</words></direction-type><offset${sound}>2</offset><sound tempo="60"/></direction>`;
    expect(times(play(score([{ bars: [START + mark(' sound="yes"') + note('C4', 4)] }])))).toEqual([[60, 0, 3]]);
    expect(times(play(score([{ bars: [START + mark('') + note('C4', 4)] }])))).toEqual([[60, 0, 4]]);
  });

  it('gives a short first measure its own length', () => {
    expect(times(play(score([{ bars: [START + note('G4', 1), note('C5', 4)] }])))).toEqual([[67, 0, 0.5], [72, 0.5, 2]]);
  });

  it('leaves out grace notes and cue notes', () => {
    const grace = '<note><grace/><pitch><step>B</step><octave>4</octave></pitch></note>';
    const cue = '<note><cue/><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration></note>';
    expect(times(play(score([{ bars: [START + grace + note('C5', 2) + cue] }])))).toEqual([[72, 0, 1]]);
  });

  it('starts a repeated measure at its first pass', () => {
    const bars = [START + note('C4', 4), `${note('D4', 4)}<barline><repeat direction="backward"/></barline>`];
    expect(play(score([{ bars }]), { part: 0, measure: 1, note: 0 }).map(({ key }) => key)).toEqual([62, 60, 62]);
  });

  it('hands out a long score piece by piece', () => {
    const performance = new Performance(indexScore(score([{ bars: [START + note('C4', 4), ...Array.from({ length: 9 }, () => note('C4', 4))] }])));
    const first = performance.next(4);
    expect(first).toMatchObject({ from: 0, until: 4, isLast: false });
    expect(first.notes).toHaveLength(2);
    expect(performance.next(4)).toMatchObject({ from: 4, until: 8 });
    expect(performance.next(100)).toMatchObject({ until: 20, isLast: true });
  });

  it('REQ-030 NFR-001: plays the sample band score at sounding pitch, with drums', () => {
    const notes = play(readFileSync('test/fixtures/band.musicxml', 'utf8'));
    // The clarinet in B flat reads F sharp 5 and sounds E 5.
    expect(notes.find(({ noteId }) => noteId === 'mxl-n0-0-0')).toMatchObject({ key: 76, program: 72 });
    expect(notes.find(({ noteId }) => noteId === 'mxl-n3-0-0')).toMatchObject({ key: 49, program: undefined });
  });
});
