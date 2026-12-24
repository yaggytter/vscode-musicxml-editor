// Ontology: actionTypes.selectNote
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findNote } from '../edit/scoreDraft';
import { type Move, moveSelection, noteAtOffset, noteRange } from './navigate';
import type { NoteAddress } from './noteAddress';
import { indexScore } from './scoreIndex';

const index = indexScore(readFileSync('test/fixtures/band.musicxml', 'utf8'));
const at = (part: number, measure: number, note: number): NoteAddress => ({ part, measure, note });
const move = (from: NoteAddress, ...moves: Move[]) => moves.reduce((address, item) => moveSelection(index, address, item), from);
const note = (address: NoteAddress) => findNote(index, address).target;

describe('moving the selection', () => {
  it('REQ-010 selectNote: next and previous stay in the voice and undo each other', () => {
    const start = at(3, 0, 0);
    const next = move(start, 'next');
    expect(note(next).note.voice).toBe(note(start).note.voice);
    expect(note(next).onset).toBeGreaterThan(note(start).onset);
    expect(move(next, 'previous')).toEqual(start);
  });

  it('REQ-010 selectNote: measures and the edges of the score', () => {
    expect(move(at(0, 0, 1), 'nextMeasure')).toEqual(at(0, 1, 0));
    expect(move(at(0, 0, 0), 'previous')).toEqual(at(0, 0, 0));
    expect(move(at(0, 0, 0), 'up')).toEqual(at(0, 0, 0));
  });

  it('REQ-010 selectNote: down goes through voices and parts at the same moment, and up comes back', () => {
    const down = move(at(0, 0, 0), 'down');
    expect(down.part).toBe(1);
    expect(move(down, 'up')).toEqual(at(0, 0, 0));
    // The guitar plays chords, whose notes come one by one.
    const steps = Array.from({ length: 12 }, (_, count) => move(down, ...Array<Move>(count).fill('down')));
    const drums = steps.find(({ part }) => part === 3) ?? down;
    expect(drums.part).toBe(3);
    expect(note(drums).onset).toBe(0);
    const second = move(drums, 'down');
    expect(second.part).toBe(3);
    expect(second).not.toEqual(drums);
  });

  it('REQ-011 followSourceCursor: finds the note around an offset', () => {
    const range = noteRange(index, at(3, 1, 2));
    expect(noteAtOffset(index, range?.start ?? 0)).toEqual(at(3, 1, 2));
    expect(noteAtOffset(index, (range?.end ?? 0) - 3)).toEqual(at(3, 1, 2));
    expect(noteAtOffset(index, 0)).toBeUndefined();
  });
});
