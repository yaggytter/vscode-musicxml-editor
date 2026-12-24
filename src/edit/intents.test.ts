import { describe, expect, it } from 'vitest';
import { intentOf, type KeyPress } from './intents';

const press = (key: string, options: Partial<KeyPress> = {}) =>
  intentOf({ key, code: '', shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...options });

describe('keys', () => {
  it.each([
    ['ArrowRight', {}, { type: 'move', move: 'next' }],
    ['ArrowLeft', { ctrlKey: true }, { type: 'move', move: 'previousMeasure' }],
    ['ArrowUp', { shiftKey: true }, { type: 'move', move: 'up' }],
    ['ArrowUp', {}, { type: 'shift', unit: 'step', direction: 1 }],
    ['ArrowDown', { altKey: true }, { type: 'shift', unit: 'semitone', direction: -1 }],
    ['ArrowUp', { metaKey: true }, { type: 'shift', unit: 'octave', direction: 1 }],
    ['a', {}, { type: 'letter', step: 'A' }],
    ['G', { shiftKey: true }, { type: 'addLetter', step: 'G' }],
    ['+', { shiftKey: true }, { type: 'accidental', alter: 1 }],
    ['=', { shiftKey: true }, { type: 'accidental', alter: 0 }],
    ['-', {}, { type: 'accidental', alter: -1 }],
    ['1', { code: 'Digit1' }, { type: 'length', name: '64th' }],
    ['7', { code: 'Numpad7' }, { type: 'length', name: 'whole' }],
    ['.', {}, { type: 'dot' }],
    ['Backspace', {}, { type: 'delete' }],
    ['Enter', { shiftKey: true }, { type: 'addInstrument' }],
    [']', {}, { type: 'cycleInstrument', direction: 1 }],
  ])('REQ-020 key %s %o', (key, options, intent) => {
    expect(press(key, options)).toEqual(intent);
  });

  it.each([
    ['z', { ctrlKey: true }],
    ['s', { ctrlKey: true }],
    ['c', { ctrlKey: true }],
    ['F1', {}],
    ['h', {}],
    ['Tab', {}],
    ['constructor', {}],
  ])('NFR-002 leaves %s %o to VS Code', (key, options) => {
    expect(press(key, options)).toBeUndefined();
  });
});
