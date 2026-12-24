import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PitchView } from '../preview/previewState';
import { inspectSource } from '../score/inspectSource';
import { isNote, place, voiceEvents } from '../score/measure';
import { stateBeforeMeasure } from '../score/partState';
import { indexScore, type ScoreIndex, textOf } from '../score/scoreIndex';
import type { NoteAddress } from '../score/noteAddress';
import { type Entry, perform } from './editor';
import type { Intent } from './intents';
import { NOTE_VALUES } from './noteValue';
import { EditRejection } from './rejection';
import { applyReplacements, readMeasure } from './scoreDraft';
import { tiedNote } from './ties';

/** Real scores can be added with SCORES=a.musicxml:b.musicxml and more edits with EDITS=1000. */
const FILES = ['test/fixtures/band.musicxml', ...(process.env.SCORES?.split(':') ?? [])];
const EDITS = Number(process.env.EDITS ?? 300);

function randomSource(seed: number): (limit: number) => number {
  let state = seed;
  return (limit) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return (state >> 8) % limit;
  };
}

function randomIntent(random: (limit: number) => number): Intent {
  const pick = <T>(items: readonly T[]) => items[random(items.length)] as T;
  const direction = pick([1, -1] as const);
  const step = pick([...'CDEFGAB']);
  return pick<Intent>([
    { type: 'shift', unit: pick(['step', 'semitone', 'octave'] as const), direction },
    { type: 'letter', step },
    { type: 'letter', step },
    { type: 'addLetter', step },
    { type: 'accidental', alter: pick([-1, 0, 1]) },
    { type: 'length', name: pick(NOTE_VALUES) },
    { type: 'length', name: pick(NOTE_VALUES) },
    { type: 'dot' },
    { type: 'delete' },
    { type: 'cycleInstrument', direction },
    { type: 'enterInstrument' },
    { type: 'addInstrument' },
    { type: 'move', move: pick(['next', 'previous', 'nextMeasure', 'previousMeasure', 'up', 'down'] as const) },
  ]);
}

/** Events of every voice with their time in quarter notes, to compare voices that were not edited. */
function voices(index: ScoreIndex, { part, measure }: NoteAddress): ReadonlyMap<string, string> {
  const items = place(readMeasure(index, part, measure)?.items ?? []);
  const own = items.find(({ name }) => name === 'attributes')?.xml ?? '';
  const divisions = Number(/<divisions>([\d.]+)/.exec(own)?.[1] ?? stateBeforeMeasure(index, part, measure).divisions);
  const names = new Set(items.filter(isNote).map(({ note }) => note.voice));
  const quarter = (time: number) => (time / divisions).toFixed(4);
  return new Map([...names].map((voice) => [voice, voiceEvents(items, voice).map(({ onset, end }) => `${quarter(onset)}-${quarter(end)}`).join(' ')]));
}

/** Pairs of events of one voice that sound at the same time. */
function overlaps(index: ScoreIndex, { part, measure }: NoteAddress): number {
  const items = place(readMeasure(index, part, measure)?.items ?? []);
  return [...new Set(items.filter(isNote).map(({ note }) => note.voice))].reduce((sum, voice) => {
    const events = voiceEvents(items, voice).toSorted((a, b) => a.onset - b.onset);
    return sum + events.filter(({ end }, position) => end > (events[position + 1]?.onset ?? end) + 1e-6).length;
  }, 0);
}

/** Starts of slurs without their stops, or the other way round. No edit may change this. */
function slurBalance({ source }: ScoreIndex): number {
  const count = (type: string) => [...source.matchAll(new RegExp(`<slur\\b[^>]*\\btype="${type}"`, 'g'))].length;
  return count('start') - count('stop');
}

function danglingTies(index: ScoreIndex, address: NoteAddress): number {
  return [-1, 0, 1].reduce((sum, offset) => {
    const measure = address.measure + offset;
    const notes = place(readMeasure(index, address.part, measure)?.items ?? []).filter(isNote);
    return sum + notes.filter(({ note }, position) => {
      const at = { part: address.part, measure, note: position };
      return (note.tiesTo && !tiedNote(index, at, 'next')) || (note.tiesFrom && !tiedNote(index, at, 'previous'));
    }).length;
  }, 0);
}

function brokenBeams(index: ScoreIndex, { part, measure }: NoteAddress): number {
  const items = place(readMeasure(index, part, measure)?.items ?? []);
  return [...new Set(items.filter(isNote).map(({ note }) => note.voice))].reduce((sum, voice) => {
    let isOpen = false;
    let broken = 0;
    for (const { note } of voiceEvents(items, voice)) {
      if (note.beam === 'begin' ? isOpen : note.beam && !isOpen) broken += 1;
      if (!note.beam && isOpen && note.kind !== 'rest') broken += 1;
      if (note.beam) isOpen = note.beam === 'begin' || note.beam === 'continue';
    }
    return sum + broken + (isOpen ? 1 : 0);
  }, 0);
}

describe.each(FILES)('random edits of %s', (file) => {
  it.each(['written', 'sounding'] as const)(`NFR-001: keep ${basename(file)} consistent at %s pitch`, (view: PitchView) => {
    const random = randomSource(basename(file).length * 7919 + view.length);
    let index = indexScore(readFileSync(file, 'utf8'));
    let entry: Entry = { value: undefined, instrument: undefined };
    let selected: NoteAddress = { part: 0, measure: 0, note: 0 };
    let applied = 0;
    for (let count = 0; count < EDITS; count += 1) {
      if (count % 5 === 0) {
        const part = random(index.parts.length);
        const measure = random(index.parts[part]?.measures.length ?? 1);
        const notes = readMeasure(index, part, measure)?.items.filter(({ name }) => name === 'note').length ?? 0;
        if (notes === 0) continue;
        selected = { part, measure, note: random(notes) };
      }
      const intent = randomIntent(random);
      const label = `edit ${count}: ${JSON.stringify(intent)} at ${JSON.stringify(selected)}`;
      let outcome;
      try {
        outcome = perform(index, selected, view, entry, intent);
      } catch (error) {
        if (!(error instanceof EditRejection)) throw new Error(label, { cause: error });
        continue;
      }
      const source = applyReplacements(index.source, outcome.replacements);
      if (outcome.replacements.length > 0) {
        applied += 1;
        const next = indexScore(source);
        check(index, next, selected, label);
        index = next;
      }
      ({ selected, entry } = outcome);
      expect(readMeasure(index, selected.part, selected.measure)?.items.filter(({ name }) => name === 'note').length, label).toBeGreaterThan(selected.note);
    }
    expect(inspectSource(index.source).sourceState).toBe('readable');
    expect(applied).toBeGreaterThan(EDITS / 6);
  }, 60_000);
});

function check(before: ScoreIndex, after: ScoreIndex, at: NoteAddress, label: string): void {
  const voice = place(readMeasure(before, at.part, at.measure)?.items ?? []).filter(isNote)[at.note]?.note.voice;
  const [old, now] = [voices(before, at), voices(after, at)];
  for (const [name, events] of old) if (name !== voice) expect(now.get(name), `${label}, voice ${name}`).toBe(events);
  const edges = (events = '') => [events.split('-')[0], events.split('-').at(-1)];
  const [oldEdges, newEdges] = [edges(old.get(voice ?? '')), edges(now.get(voice ?? ''))];
  expect(newEdges[0], label).toBe(oldEdges[0]);
  expect(Number(newEdges[1]), label).toBeGreaterThanOrEqual(Number(oldEdges[1]));
  expect(slurBalance(after), `${label}, slurs`).toBe(slurBalance(before));
  expect(overlaps(after, at), `${label}, overlaps`).toBeLessThanOrEqual(overlaps(before, at));
  expect(danglingTies(after, at), `${label}, ties`).toBeLessThanOrEqual(danglingTies(before, at));
  expect(brokenBeams(after, at), `${label}, beams`).toBeLessThanOrEqual(brokenBeams(before, at));
  for (const [part, range] of before.parts.entries()) {
    for (const [measure, old] of range.measures.entries()) {
      const isNear = part === at.part && Math.abs(measure - at.measure) <= 1;
      const next = after.parts[part]?.measures[measure];
      if (isNear || !next) continue;
      if (textOf(before, old) !== textOf(after, next) && !label.includes('shift') && !label.includes('letter') && !label.includes('accidental')) {
        throw new Error(`${label} changed part ${part}, measure ${measure}`);
      }
    }
  }
}
