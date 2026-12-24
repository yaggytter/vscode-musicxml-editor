// Ontology: actionTypes.startPlayback
import { describe, expect, it } from 'vitest';
import { indexScore } from '../score/scoreIndex';
import { playOrder } from './playOrder';
import { note, score } from './testScore';

const FORWARD = '<barline location="left"><repeat direction="forward"/></barline>';
const BACKWARD = '<barline location="right"><repeat direction="backward"/></barline>';
const ending = (numbers: string, xml: string, isRepeated: boolean) =>
  `<barline location="left"><ending number="${numbers}" type="start"/></barline>${xml}<barline location="right"><ending number="${numbers}" type="stop"/>${isRepeated ? '<repeat direction="backward"/>' : ''}</barline>`;
const sound = (attributes: string) => `<direction><direction-type><words>x</words></direction-type><sound ${attributes}/></direction>`;
const BAR = note('C4', 4);

/** The bars in the order they are played, counted from 1. */
const order = (...bars: string[]) => playOrder(indexScore(score([{ bars }]))).map((bar) => bar + 1).join(' ');

describe('REQ-030 startPlayback: order of the measures', () => {
  it('plays straight through without repeats', () => expect(order(BAR, BAR, BAR)).toBe('1 2 3'));
  it('repeats from the start', () => expect(order(BAR, BAR + BACKWARD, BAR)).toBe('1 2 1 2 3'));
  it('repeats a section', () => expect(order(BAR, FORWARD + BAR, BAR + BACKWARD, BAR)).toBe('1 2 3 2 3 4'));
  it('repeats as often as written', () => expect(order(BAR + BACKWARD.replace('/>', ' times="3"/>'), BAR)).toBe('1 1 1 2'));
  it('starts a second section after the first one', () => expect(order(BAR + BACKWARD, BAR + BACKWARD)).toBe('1 1 2 2'));
  it('takes first and second endings', () =>
    expect(order(BAR, ending('1', BAR, true), ending('2', BAR, false), BAR, BAR + BACKWARD)).toBe('1 2 1 3 4 5 4 5'));
  it('repeats when only the first ending has a bracket', () => {
    expect(order(BAR, ending('1', BAR, true), BAR)).toBe('1 2 1 3');
    expect(order(BAR, ending('1', BAR, true), BAR, BAR + BACKWARD, BAR)).toBe('1 2 1 3 4 3 4 5');
  });
  it('plays a second ending once although it has a repeat sign', () =>
    expect(order(BAR, ending('1', BAR, true), ending('2', BAR, true), BAR)).toBe('1 2 1 3 4'));
  it('takes an ending for several passes', () => expect(order(BAR, ending('1, 2', BAR, true), ending('3', BAR, false))).toBe('1 2 1 2 1 3'));
  it('goes back to the start until Fine', () => expect(order(BAR, BAR + sound('fine="yes"'), BAR + sound('dacapo="yes"'))).toBe('1 2 3 1 2'));
  it('goes to the segno and on to the coda, with the last ending only', () =>
    expect(
      order(
        BAR,
        sound('segno="s"') + BAR + FORWARD,
        ending('1', BAR, true),
        ending('2', BAR, false),
        BAR + sound('tocoda="c"'),
        BAR + sound('dalsegno="s"'),
        sound('coda="c"') + BAR,
      ),
    ).toBe('1 2 3 2 4 5 6 2 4 5 7'));
  it('ends when the coda comes before the jump to it', () =>
    expect(order(sound('coda="c"') + BAR, BAR + sound('tocoda="c"'), BAR + sound('dacapo="yes"'))).toBe('1 2 3 1 2 1 2 3'));
  it('ignores marks in comments', () => expect(order(BAR, `${BAR}<!-- ${BACKWARD} -->`)).toBe('1 2'));
});
