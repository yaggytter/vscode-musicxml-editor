// Ontology: actionTypes.changeNoteSound
// Ontology: actionTypes.endPlayback
// Ontology: actionTypes.refreshPreview
// Ontology: actionTypes.changePitchView
// Ontology: actionTypes.changeZoom
import { describe, expect, it } from 'vitest';
import { beginRefresh, changePitchView, changeZoom, finishRefresh, openPreviewState, changeNoteSound, endPlayback, startPlayback, stopPlayback } from './previewState';

describe('preview state', () => {
  it('REQ-004 openPreview: starts at written pitch and 100%', () => {
    expect(openPreviewState()).toMatchObject({ displayState: 'updating', pitchView: 'written', zoomPercent: 100 });
  });

  it('REQ-001 refreshPreview: goes from updating to current when the source is readable', () => {
    const updating = beginRefresh(finishRefresh(openPreviewState(), 'malformed', { message: 'x' }));
    expect(updating.displayState).toBe('updating');
    expect(finishRefresh(updating, 'readable')).toMatchObject({ displayState: 'current', problem: undefined });
  });

  it.each(['malformed', 'unsupported'] as const)('REQ-001 refreshPreview: is stale when the source is %s', (state) => {
    const problem = { message: 'broken', line: 3 };
    expect(finishRefresh(openPreviewState(), state, problem)).toMatchObject({ displayState: 'stale', problem });
  });

  it('REQ-004 changePitchView: changes only the pitch view', () => {
    const before = openPreviewState();
    expect(changePitchView(before, 'sounding')).toEqual({ ...before, pitchView: 'sounding' });
  });

  it.each([[150, 150], [10, 25], [1000, 400], [99.6, 100], [Number.NaN, 100]])(
    'REQ-001 changeZoom: %d%% becomes %d%%',
    (requested, expected) => {
      expect(changeZoom(openPreviewState(), requested).zoomPercent).toBe(expected);
    },
  );
});

describe('sound', () => {
  it('REQ-031 changeNoteSound: is on at first and does not touch playing', () => {
    const playing = startPlayback(openPreviewState());
    expect(playing.isNoteSoundOn).toBe(true);
    expect(changeNoteSound(playing, false)).toEqual({ ...playing, isNoteSoundOn: false });
  });

  it('REQ-030 startPlayback, stopPlayback and endPlayback: change the playback state', () => {
    const stopped = openPreviewState();
    expect(stopped.playbackState).toBe('stopped');
    expect(startPlayback(stopped).playbackState).toBe('playing');
    expect(stopPlayback(startPlayback(stopped))).toEqual(stopped);
    expect(endPlayback(startPlayback(stopped), 'no device')).toMatchObject({ playbackState: 'stopped', rejection: 'no device' });
  });
});
