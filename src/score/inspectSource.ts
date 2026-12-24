import { SaxesParser } from 'saxes';
import type { SourceProblem, SourceState } from '../preview/previewState';

export interface SourceInspection {
  readonly sourceState: SourceState;
  readonly problem?: SourceProblem;
}

const SUPPORTED_ROOT = 'score-partwise';
const TIMEWISE_ROOT = 'score-timewise';

/** Decides whether a source can be read as a score. Never resolves DTDs or external entities. */
// Ontology: objectTypes.Score (REQ-001)
export function inspectSource(source: string): SourceInspection {
  const parser = new SaxesParser();
  let root: string | undefined;
  let problem: SourceProblem | undefined;

  parser.on('opentag', (tag) => {
    root ??= tag.name;
  });
  parser.on('error', (error) => {
    problem ??= {
      message: `XML として読めません: ${error.message.replace(/^(?:.*?:)?\d+:\d+: /, '')}`,
      line: parser.line,
      column: parser.columnIndex + 1,
    };
  });
  parser.write(source).close();

  if (problem) return { sourceState: 'malformed', problem };
  if (root === SUPPORTED_ROOT) return { sourceState: 'readable' };
  return { sourceState: 'unsupported', problem: { message: unsupportedMessage(root) } };
}

function unsupportedMessage(root: string | undefined): string {
  if (root === TIMEWISE_ROOT) {
    return 'score-timewise 形式には対応していません。score-partwise 形式で書き出してください。';
  }
  return `MusicXML の楽譜ではありません(ルート要素: ${root ?? 'なし'})。`;
}
