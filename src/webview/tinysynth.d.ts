declare module 'webaudio-tinysynth' {
  /** General MIDI sound source on Web Audio. Only the parts in use are described. */
  export default class WebAudioTinySynth {
    constructor(options?: { readonly quality?: 0 | 1; readonly useReverb?: 0 | 1; readonly voices?: number });
    getAudioContext(): AudioContext;
    setMasterVol(volume: number): void;
    /** Programs count from 0. */
    setProgram(channel: number, program: number): void;
    /** Times are those of the audio context. */
    noteOn(channel: number, key: number, velocity: number, time?: number): void;
    noteOff(channel: number, key: number, time?: number): void;
    allSoundOff(channel: number): void;
  }
}
