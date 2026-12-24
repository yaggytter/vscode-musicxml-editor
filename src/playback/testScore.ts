/** Builds small scores for tests. Bars hold the XML inside of <measure>. */
export function score(parts: readonly { readonly definition?: string; readonly bars: readonly string[] }[]): string {
  const list = parts.map(({ definition = '<part-name>Piano</part-name>' }, part) => `<score-part id="P${part}">${definition}</score-part>`);
  const bodies = parts.map(({ bars }, part) => `<part id="P${part}">${bars.map((bar, index) => `<measure number="${index + 1}">${bar}</measure>`).join('')}</part>`);
  return `<score-partwise version="4.0"><part-list>${list.join('')}</part-list>${bodies.join('')}</score-partwise>`;
}

/** 4/4 with one division to a quarter note. */
export const START = '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';

export function note(pitch: string, duration: number, extra = ''): string {
  const [step, octave] = [pitch.charAt(0), pitch.slice(1)];
  return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration>${extra}</note>`;
}

export const rest = (duration: number) => `<note><rest/><duration>${duration}</duration></note>`;
