// Ontology: actionTypes.selectNote
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MidiSound } from '../score/midiSound';
import { NoteSound } from './noteSound';

const sound = (key: number): MidiSound => ({ key, program: 1, volume: 0.8 });

function setUp(start: () => Promise<void>) {
  const output = { now: 0, start, play: vi.fn(), stopNotes: vi.fn(), suspend: vi.fn() };
  const onProblem = vi.fn();
  return { noteSound: new NoteSound(output, onProblem), output, onProblem };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('REQ-031 selectNote: sounds notes', () => {
  it('only the last one while the sound source starts', async () => {
    const { noteSound, output } = setUp(() => new Promise((done) => setTimeout(done, 100)));
    void noteSound.sound(sound(60));
    void noteSound.sound(sound(62));
    await vi.advanceTimersByTimeAsync(100);
    expect(output.play).toHaveBeenCalledExactlyOnceWith(sound(62), 0, 0.5);
  });

  it('cuts off the one before, and rests after a while', async () => {
    const { noteSound, output } = setUp(() => Promise.resolve());
    await noteSound.sound(sound(60));
    await vi.advanceTimersByTimeAsync(4000);
    await noteSound.sound(sound(62));
    expect(output.stopNotes).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(4000);
    expect(output.suspend).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(output.suspend).toHaveBeenCalledTimes(1);
  });

  it('says why there is no sound', async () => {
    const { noteSound, onProblem } = setUp(() => Promise.reject(new Error('no device')));
    await noteSound.sound(sound(60));
    expect(onProblem).toHaveBeenCalledExactlyOnceWith('音を出せませんでした: no device');
  });
});
