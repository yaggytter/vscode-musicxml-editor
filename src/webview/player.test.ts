// Ontology: actionTypes.startPlayback
// Ontology: actionTypes.stopPlayback
// Ontology: actionTypes.endPlayback
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayedNote } from '../playback/performance';
import { Player } from './player';

const played = (noteId: string, at: number, sounds = 0.5): PlayedNote => ({ noteId, at, duration: 0.5, sounds, key: 60, program: 1, volume: 0.8 });
const passage = (from: number, until: number, notes: readonly PlayedNote[], isLast: boolean) => ({ from, until, notes, isLast });

/** An audio clock that runs with the fake timers. */
function setUp(start: () => Promise<void> = () => Promise.resolve()) {
  const log: string[] = [];
  const output = {
    get now() { return performance.now() / 1000; },
    latency: 0,
    start,
    play: ({ noteId }: PlayedNote, at: number, seconds: number) => void log.push(`${noteId}@${at.toFixed(2)}+${seconds}`),
    silence: () => void log.push('silence'),
    unmute: () => undefined,
    suspend: () => undefined,
  };
  const shown: string[] = [];
  const events = {
    onSounding: (ids: ReadonlySet<string>) => void shown.push([...ids].join(',')),
    onNeedMore: vi.fn(),
    onEnd: vi.fn(),
  };
  return { player: new Player(output, events), log, shown, events };
}

beforeEach(() => void vi.useFakeTimers({ now: 0, toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'] }));
afterEach(() => void vi.useRealTimers());

describe('player', () => {
  it('REQ-030 startPlayback: plays the notes in time and shows those that sound', async () => {
    const { player, log, shown, events } = setUp();
    player.receive({ run: 1, part: 0, passage: passage(0, 1, [played('a', 0), played('b', 0.5), played('tied', 0.5, 0)], true) });
    await vi.advanceTimersByTimeAsync(3000);
    expect(log).toEqual(['a@0.10+0.5', 'b@0.60+0.5', 'silence']);
    expect(shown).toEqual(['a', 'b,tied', '']);
    expect(events.onEnd).toHaveBeenCalledExactlyOnceWith(1, undefined);
  });

  it('REQ-030 startPlayback: asks for the next passage once, before the first one ends', async () => {
    const { player, log, events } = setUp();
    player.receive({ run: 1, part: 0, passage: passage(0, 8, [played('a', 0)], false) });
    await vi.advanceTimersByTimeAsync(3000);
    expect(events.onNeedMore).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(events.onNeedMore).toHaveBeenCalledExactlyOnceWith(1);
    player.receive({ run: 1, part: 0, passage: passage(8, 9, [played('b', 8)], true) });
    await vi.advanceTimersByTimeAsync(6000);
    expect(log).toEqual(['a@0.10+0.5', 'b@8.10+0.5', 'silence']);
  });

  it('REQ-030 startPlayback: waits instead of rushing when a passage comes late', async () => {
    const { player, log } = setUp();
    player.receive({ run: 1, part: 0, passage: passage(0, 1, [], false) });
    await vi.advanceTimersByTimeAsync(5000);
    player.receive({ run: 1, part: 0, passage: passage(1, 2, [played('b', 1)], true) });
    await vi.advanceTimersByTimeAsync(100);
    expect(log).toEqual(['b@5.00+0.5']);
  });

  it('REQ-030 stopPlayback: silences the sound and can start again', async () => {
    const { player, log, shown, events } = setUp();
    player.receive({ run: 1, part: 0, passage: passage(0, 9, [played('a', 0), played('b', 2)], true) });
    await vi.advanceTimersByTimeAsync(200);
    player.stop();
    await vi.advanceTimersByTimeAsync(3000);
    expect(log).toEqual(['a@0.10+0.5', 'silence']);
    expect(shown).toEqual(['a', '']);
    expect(events.onEnd).not.toHaveBeenCalled();
    player.receive({ run: 2, part: 0, passage: passage(0, 1, [played('c', 0)], true) });
    await vi.advanceTimersByTimeAsync(200);
    expect(log.at(-1)).toBe('c@3.30+0.5');
  });

  it('REQ-030 endPlayback: says why when there is no sound', async () => {
    const { player, events } = setUp(() => Promise.reject(new Error('no device')));
    player.receive({ run: 1, part: 0, passage: passage(0, 1, [played('a', 0)], true) });
    await vi.advanceTimersByTimeAsync(100);
    expect(events.onEnd).toHaveBeenCalledExactlyOnceWith(1, '再生できませんでした: no device');
  });
});
