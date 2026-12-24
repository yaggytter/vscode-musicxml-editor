import type { ScoreIndex } from './scoreIndex';
import { parseElement, type XmlElement } from './xmlTree';

/** The <score-part> that names a part and its instruments. */
export function partDefinition(index: ScoreIndex, part: number): XmlElement | undefined {
  const id = index.parts[part]?.id;
  const header = index.source.slice(0, index.parts[0]?.start ?? 0);
  return [...header.matchAll(/<score-part\s[\s\S]*?<\/score-part>/g)]
    .map(([xml]) => parseElement(xml))
    .find(({ attributes }) => attributes.id === id);
}
