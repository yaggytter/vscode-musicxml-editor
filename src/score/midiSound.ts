import type { PlacedNote } from './measure';
import { partDefinition } from './partDefinition';
import type { PartState } from './partState';
import { percussionOf, usualKey } from './percussion';
import { programOf } from './programNames';
import type { ScoreIndex } from './scoreIndex';
import { pitchOf } from './soundingPitch';
import { semitones } from './transposition';
import { childNumber, childText, parseElement, type XmlElement } from './xmlTree';

/** One sound of the General MIDI sound source. */
export interface MidiSound {
  readonly key: number;
  /** Counted from 1. Undefined for the drum kit. */
  readonly program: number | undefined;
  /** From 0 to 1. */
  readonly volume: number;
}

export type SoundOf = (item: PlacedNote, state: PartState) => MidiSound | undefined;

/** MIDI counts octaves from one below those of MusicXML. */
const MIDI_OCTAVE_SHIFT = 12;
const DEFAULT_VOLUME = 0.8;

/** How the notes of a part sound. Rests are silent. */
// Ontology: objectTypes.Part (REQ-030)
export function partSounds(index: ScoreIndex, part: number): SoundOf {
  const definition = partDefinition(index, part);
  const midi = definition?.children.filter(({ name }) => name === 'midi-instrument') ?? [];
  const drums = new Map(percussionOf(index, part).map(({ id, midiKey }) => [id, midiKey]));
  const usualProgram = programOf(definition ? namesOf(definition) : []);
  const programs = new Map(
    definition?.children.filter(({ name }) => name === 'score-instrument').map((item) => [item.attributes.id, programOf([...instrumentNames(item), ...partNames(definition)])]),
  );
  const midiOf = (id: string | undefined) => midi.find(({ attributes }) => attributes.id === id) ?? midi[0];

  return ({ note, xml }, state) => {
    if (note.kind === 'rest') return undefined;
    const instrument = midiOf(note.instrument);
    const volume = volumeOf(instrument);
    if (note.pitch) {
      const { chromatic } = pitchOf(state.pitch, note.staff).declared;
      const program = instrument && childNumber(instrument, 'midi-program');
      return { key: semitones(note.pitch) + MIDI_OCTAVE_SHIFT + chromatic, program: program ?? programs.get(note.instrument) ?? usualProgram, volume };
    }
    const known = drums.get(note.instrument ?? '');
    const key = known ?? usualKey(note.display?.step, note.display?.octave, childText(parseElement(xml), 'notehead'));
    return { key, program: undefined, volume };
  };
}

/** How an instrument sounds that is chosen for entry. */
export function drumSound(index: ScoreIndex, part: number, id: string): MidiSound | undefined {
  const drum = percussionOf(index, part).find((item) => item.id === id);
  const midi = partDefinition(index, part)?.children.find(({ name, attributes }) => name === 'midi-instrument' && attributes.id === id);
  return drum && { key: drum.midiKey, program: undefined, volume: volumeOf(midi) };
}

function volumeOf(midi: XmlElement | undefined): number {
  const percent = midi && childNumber(midi, 'volume');
  return percent === undefined ? DEFAULT_VOLUME : Math.min(1, Math.max(0, percent / 100));
}

function namesOf(definition: XmlElement): readonly string[] {
  const instruments = definition.children.filter(({ name }) => name === 'score-instrument');
  return [...instruments.flatMap(instrumentNames), ...partNames(definition)];
}

function instrumentNames(instrument: XmlElement): readonly string[] {
  return [childText(instrument, 'instrument-name'), childText(instrument, 'instrument-sound')].flatMap((name) => name ?? []);
}

function partNames(definition: XmlElement): readonly string[] {
  return [childText(definition, 'part-name')].flatMap((name) => name ?? []);
}
