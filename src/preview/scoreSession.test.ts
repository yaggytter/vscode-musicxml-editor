// Ontology: actionTypes.selectNote
// Ontology: actionTypes.followSourceCursor
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Intent } from '../edit/intents';
import { EditRejection } from '../edit/rejection';
import { applyReplacements, type Replacement } from '../edit/scoreDraft';
import { describeEntry, describeNote } from './describe';
import { ScoreSession } from './scoreSession';

const band = readFileSync('test/fixtures/band.musicxml', 'utf8');
const at = (part: number, measure: number, note: number) => ({ part, measure, note });

function perform(session: ScoreSession, intent: Intent, revision: number) {
  const before = session.text;
  const plan = session.plan(intent, 'written');
  const measures = session.accept(plan, revision);
  return { before, plan, measures };
}

/** The change that takes `after` back to `before`, as an undo reports it. */
function inverse(before: string, replacements: readonly Replacement[]): readonly Replacement[] {
  let shift = 0;
  return replacements
    .toSorted((a, b) => a.start - b.start)
    .map(({ start, end, text }) => {
      const undone = { start: start + shift, end: start + shift + text.length, text: before.slice(start, end) };
      shift += text.length - (end - start);
      return undone;
    });
}

describe('selection', () => {
  it('REQ-010 selectNote: selects one note, and the next selection replaces it', () => {
    const session = new ScoreSession(band);
    session.select(at(0, 0, 0), 1);
    session.select(at(3, 0, 1), 1);
    expect(session.selected).toEqual(at(3, 0, 1));
    const { start, end } = session.selectedRange ?? { start: 0, end: 0 };
    expect(band.slice(start, end)).toMatch(/^<note[\s>][\s\S]*<\/note>$/);
  });

  it('REQ-011 selectNote: rejects a note of a measure that changed after it was drawn', () => {
    const session = new ScoreSession(band);
    session.select(at(0, 0, 0), 1);
    perform(session, { type: 'length', name: 'eighth' }, 2);
    expect(() => session.select(at(0, 0, 1), 1)).toThrow(EditRejection);
    session.select(at(0, 0, 1), 2);
    session.select(at(0, 1, 0), 1);
    expect(session.selected).toEqual(at(0, 1, 0));
  });

  it('REQ-011 selectNote: rejects everything drawn before the text was changed elsewhere', () => {
    const session = new ScoreSession(band);
    session.replaceText(` ${band}`, [{ start: 0, end: 0, text: ' ' }], 2);
    expect(() => session.select(at(0, 1, 0), 1)).toThrow(EditRejection);
  });

  it('REQ-026 selectNote: rejects while the text is not a readable score', () => {
    const session = new ScoreSession(`${band}<broken`);
    expect(() => session.select(at(0, 0, 0), 1)).toThrow('楽譜として読めない');
    expect(() => session.plan({ type: 'delete' }, 'written')).toThrow('楽譜として読めない');
  });

  it('REQ-010 selectNote: starts at the first note when nothing is selected', () => {
    const session = new ScoreSession(band);
    expect(() => session.plan({ type: 'delete' }, 'written')).toThrow('先に音符');
    perform(session, { type: 'move', move: 'next' }, 1);
    expect(session.selected).toEqual(at(0, 0, 0));
  });

  it('REQ-011 followSourceCursor: selects the note at the cursor and keeps it outside of notes', () => {
    const session = new ScoreSession(band);
    session.select(at(0, 1, 0), 1);
    const offset = session.selectedRange?.start ?? 0;
    session.select(at(0, 0, 0), 1);
    expect(session.followCursor(offset + 8)).toBe(true);
    expect(session.selected).toEqual(at(0, 1, 0));
    expect(session.followCursor(3)).toBe(false);
    expect(session.selected).toEqual(at(0, 1, 0));
  });
});

describe('text changes', () => {
  it('REQ-011 selectNote: the selection stays on its note when text before it changes', () => {
    const session = new ScoreSession(band);
    session.select(at(0, 0, 1), 1);
    const start = session.selectedRange?.start ?? 0;
    const first = band.lastIndexOf('<note', start - 1);
    session.replaceText(band.slice(0, first) + band.slice(start), [{ start: first, end: start, text: '' }], 2);
    expect(session.selected).toEqual(at(0, 0, 0));
  });

  it('REQ-011 selectNote: the selection waits while the text is broken', () => {
    const session = new ScoreSession(band);
    session.select(at(0, 1, 0), 1);
    session.replaceText(`<${band}`, [{ start: 0, end: 0, text: '<' }], 2);
    expect(session.selected).toBeUndefined();
    session.replaceText(band, [{ start: 0, end: 1, text: '' }], 3);
    expect(session.selected).toEqual(at(0, 1, 0));
  });

  it('NFR-002 undo: gives back the exact text and touches only the edited measures', () => {
    const session = new ScoreSession(band);
    session.select(at(3, 0, 1), 1);
    const { before, plan, measures } = perform(session, { type: 'delete' }, 2);
    expect(measures).toEqual([0]);
    const undo = inverse(before, plan.replacements);
    expect(applyReplacements(plan.source, undo)).toBe(band);
    expect(session.isKnownReadable(band)).toBe(true);
    expect(session.stepBack(band, undo, 3)).toEqual([0]);
    expect(session.selected).toEqual(at(3, 0, 1));
    expect(() => session.select(at(0, 1, 0), 1)).not.toThrow();
  });
});

describe('description', () => {
  it('REQ-004 describeNote: names the pitch as the view shows it', () => {
    const index = new ScoreSession(band).index;
    if (!index) throw new Error('unreadable');
    const written = describeNote(index, at(0, 0, 0), 'written');
    expect(written).toMatch(/Clarinet.* 1 小節 /);
    expect(describeNote(index, at(0, 0, 0), 'sounding')).not.toBe(written);
    expect(describeNote(index, at(3, 0, 1), 'written')).toMatch(/Drumset.*八分音符/);
    expect(describeEntry(index, 0, { value: undefined, instrument: undefined }).instruments).toEqual([]);
    expect(describeEntry(index, 3, { value: undefined, instrument: undefined }).instruments).toHaveLength(6);
  });
});
