import { describe, expect, it } from 'vitest';
import { forSoundingView, transposeKey, transposePitch, usualDiatonic } from './transposition';

const B_FLAT = { diatonic: -1, chromatic: -2 };

describe('transposition', () => {
  it.each([
    [{ step: 'C', alter: 0, octave: 4 }, { step: 'B', alter: -1, octave: 3 }],
    [{ step: 'F', alter: 1, octave: 5 }, { step: 'E', alter: 0, octave: 5 }],
    [{ step: 'D', alter: -1, octave: 4 }, { step: 'C', alter: -1, octave: 4 }],
  ])('REQ-004 changePitchView: B flat clarinet %o sounds as %o', (written, sounding) => {
    expect(transposePitch(written, B_FLAT)).toEqual(sounding);
  });

  it.each([-12, 0, 12, -24])('REQ-004 changePitchView: %d semitones stay as written', (chromatic) => {
    expect(forSoundingView({ diatonic: 0, chromatic })).toEqual({ diatonic: 0, chromatic: 0 });
  });

  it('REQ-004 changePitchView: moves keys, and respells those without a signature', () => {
    expect(transposeKey(2, B_FLAT).fifths).toBe(0);
    expect(transposeKey(0, { diatonic: -2, chromatic: -3 }).fifths).toBe(3);
    const respelled = transposeKey(-7, B_FLAT);
    expect(respelled.fifths).toBe(3);
    // Written C flat sounds B double-flat, which is spelled A in 3 sharps.
    expect(transposePitch({ step: 'C', alter: -1, octave: 5 }, respelled.transposition)).toEqual({ step: 'A', alter: 0, octave: 4 });
  });

  it('guesses the diatonic part when a file leaves it out', () => {
    expect([-2, -3, -7, -14, 3].map(usualDiatonic)).toEqual([-1, -2, -4, -8, 2]);
  });
});
