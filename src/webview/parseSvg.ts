const UNSAFE_ELEMENTS = 'script, foreignObject, iframe, animate, set';

/** Turns engraved SVG into a node, without anything that could run or load from a score's text. */
export function parseSvg(svg: string): SVGElement | undefined {
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  if (root.localName !== 'svg') return undefined;
  for (const element of root.querySelectorAll(UNSAFE_ELEMENTS)) element.remove();
  for (const element of [root, ...root.querySelectorAll('*')]) {
    for (const { name, value } of [...element.attributes]) {
      const isExternalLink = /(^|:)href$/i.test(name) && !value.startsWith('#');
      if (/^on/i.test(name) || isExternalLink) element.removeAttribute(name);
    }
  }
  return document.importNode(root, true) as unknown as SVGElement;
}
