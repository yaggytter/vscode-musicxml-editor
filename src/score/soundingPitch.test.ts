// Ontology: actionTypes.changePitchView
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { toSoundingPitch } from './soundingPitch';

const band = readFileSync('test/fixtures/band.musicxml', 'utf8');

function partOf(xml: string, id: string): string {
  return xml.match(new RegExp(`<part id="${id}">[\\s\\S]*?</part>`))?.[0] ?? '';
}
function all(xml: string, pattern: RegExp): string[] {
  return [...xml.matchAll(pattern)].map((match) => match[1] ?? '');
}
function pitches(xml: string): string[] {
  return [...xml.matchAll(/<step>(.)<\/step>\s*(?:<alter>(.*?)<\/alter>\s*)?<octave>(.)<\/octave>/g)].map(
    ([, step, alter, octave]) => `${step}${alter ?? ''}${octave}`,
  );
}
const score = (attributes: string, body = '') =>
  `<score-partwise><part id="P"><measure number="1"><attributes>${attributes}</attributes>${body}</measure></part></score-partwise>`;

describe('toSoundingPitch', () => {
  it('REQ-004 changePitchView: follows an instrument change in the middle of a part', () => {
    const clarinet = partOf(toSoundingPitch(band), 'P2');
    expect(all(clarinet, /<fifths>(.*?)<\/fifths>/g)).toEqual(['0', '0']);
    expect(pitches(clarinet)).toEqual(['E5', 'G5', 'F15', 'G5', 'C5', 'D5', 'B-14', 'C5', 'E5', 'G5', 'C5']);
  });

  it('REQ-004 changePitchView: renames accidentals with their notes', () => {
    expect(all(partOf(toSoundingPitch(band), 'P2'), /<accidental>(.*?)<\/accidental>/g)).toEqual(['sharp', 'flat']);
  });

  it.each(['P1', 'P3', 'P4'])('REQ-004 changePitchView: leaves drums and octave instruments (%s) as written', (id) => {
    expect(pitches(partOf(toSoundingPitch(band), id))).toEqual(pitches(partOf(band, id)));
  });

  it('REQ-004 changePitchView: does not carry a transposition into the next part', () => {
    const transposed = score('<transpose><chromatic>-2</chromatic></transpose>');
    const source = transposed.replace(
      '</score-partwise>',
      '<part id="Q"><measure><note><pitch><step>C</step><octave>4</octave></pitch></note></measure></part></score-partwise>',
    );
    expect(pitches(toSoundingPitch(source))).toEqual(['C4']);
  });

  it('REQ-004 changePitchView: moves chord names', () => {
    const source = score(
      '<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>',
      '<harmony><root><root-step>D</root-step></root><kind>major</kind><bass><bass-step>F</bass-step><bass-alter>1</bass-alter></bass></harmony>',
    );
    const result = toSoundingPitch(source);
    expect(result).toContain('<root-step>C</root-step>');
    expect(result).toContain('<bass><bass-step>E</bass-step></bass>');
  });

  it('REQ-004 changePitchView: adds a key when only the instrument changes', () => {
    const source = score('<divisions>1</divisions><key><fifths>0</fifths></key>').replace(
      '</part>',
      '<measure><attributes><transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose></attributes></measure></part>',
    );
    expect(all(toSoundingPitch(source), /<fifths>(.*?)<\/fifths>/g)).toEqual(['0', '-2']);
  });

  it('keeps offsets right with CRLF line ends, emoji and entities', () => {
    const source = score(
      '<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>',
      '<!-- 🎷 -->\r\n<direction>&amp;🎵</direction>\r\n<note><pitch>\r\n<step>D</step>\r\n<octave>4</octave>\r\n</pitch></note>',
    );
    expect(toSoundingPitch(source)).toContain('<!-- 🎷 -->\r\n<direction>&amp;🎵</direction>\r\n<note><pitch><step>C</step><octave>4</octave></pitch></note>');
  });

  const B_FLAT = '<diatonic>-1</diatonic><chromatic>-2</chromatic>';
  const note = (staff: number) => `<note><pitch><step>D</step><octave>4</octave></pitch><staff>${staff}</staff></note>`;

  it('REQ-004 changePitchView: adds the key that a part without one sounds in', () => {
    const result = toSoundingPitch(score(`<divisions>1</divisions><transpose>${B_FLAT}</transpose>`));
    expect(result).toContain('</divisions><key><fifths>-2</fifths></key>');
  });

  it('REQ-004 changePitchView: moves the key of every staff', () => {
    const keys = '<key number="1"><fifths>2</fifths></key><key number="2"><fifths>3</fifths></key>';
    const result = toSoundingPitch(score(`${keys}<transpose>${B_FLAT}</transpose>`, note(1) + note(2)));
    expect(all(result, /<fifths>(.*?)<\/fifths>/g)).toEqual(['0', '1']);
    expect(pitches(result)).toEqual(['C4', 'C4']);
  });

  it('REQ-004 changePitchView: moves only the staff that a transposition names', () => {
    const result = toSoundingPitch(score(`<key><fifths>0</fifths></key><transpose number="2">${B_FLAT}</transpose>`, note(1) + note(2)));
    expect(pitches(result)).toEqual(['D4', 'C4']);
  });

  it('REQ-004 changePitchView: reads CDATA and drops the written key to cancel', () => {
    const key = '<key><cancel>1</cancel><fifths><![CDATA[2]]></fifths></key>';
    const body = '<note><pitch><step><![CDATA[D]]></step><octave>4</octave></pitch></note>';
    const result = toSoundingPitch(score(`${key}<transpose>${B_FLAT}</transpose>`, body));
    expect(result).toContain('<key><fifths>0</fifths></key>');
    expect(pitches(result)).toEqual(['C4']);
  });
});
