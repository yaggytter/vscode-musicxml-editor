import { describe, expect, it } from 'vitest';
import { inspectSource } from './inspectSource';

describe('inspectSource', () => {
  it('REQ-001 Score: reads a score-partwise document with a DOCTYPE', () => {
    const source = '<!DOCTYPE score-partwise PUBLIC "x" "http://example.invalid/a.dtd"><score-partwise/>';
    expect(inspectSource(source)).toEqual({ sourceState: 'readable' });
  });

  it('REQ-001 Score: reports the position of broken XML', () => {
    const result = inspectSource('<score-partwise>\n  <part>\n</score-partwise>');
    expect(result.sourceState).toBe('malformed');
    expect(result.problem?.line).toBe(3);
    expect(result.problem?.message).not.toMatch(/\d+:\d+/);
  });

  it.each(['', '   ', '<score-partwise>'])('REQ-001 Score: treats incomplete source %j as malformed', (source) => {
    expect(inspectSource(source).sourceState).toBe('malformed');
  });

  it.each(['<score-timewise/>', '<html/>'])('REQ-001 Score: does not support %s', (source) => {
    expect(inspectSource(source)).toMatchObject({ sourceState: 'unsupported' });
  });
});
