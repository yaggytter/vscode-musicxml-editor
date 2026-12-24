import { SaxesParser } from 'saxes';

export interface XmlElement {
  readonly name: string;
  readonly attributes: Readonly<Record<string, string>>;
  /** Range with the element's own tags. */
  readonly outerStart: number;
  outerEnd: number;
  /** Range of the content. */
  readonly start: number;
  end: number;
  text: string;
  readonly children: XmlElement[];
}

export interface TreeHandlers {
  /** Called for every start tag. */
  readonly onOpen?: (name: string) => void;
  /** Called when one of `units` closes, with all its descendants. Units are not kept in their parents. */
  readonly onUnit: (element: XmlElement) => void;
}

/** Walks a well-formed document, building trees only for the named units, to save memory. */
export function walkUnits(source: string, units: ReadonlySet<string>, handlers: TreeHandlers): void {
  const parser = new SaxesParser();
  const stack: XmlElement[] = [];
  let openUnits = 0;
  const addText = (text: string) => {
    const current = stack.at(-1);
    if (current) current.text += text;
  };
  parser.on('text', addText);
  parser.on('cdata', addText);
  parser.on('opentag', ({ name, attributes }) => {
    handlers.onOpen?.(name);
    if (units.has(name)) openUnits += 1;
    const start = parser.position;
    stack.push({
      name,
      attributes,
      outerStart: source.lastIndexOf('<', start - 1),
      outerEnd: start,
      start,
      end: start,
      text: '',
      children: [],
    });
  });
  parser.on('closetag', ({ isSelfClosing }) => {
    const element = stack.pop();
    if (!element) return;
    if (!isSelfClosing) {
      element.end = source.lastIndexOf('</', parser.position - 1);
      element.outerEnd = parser.position;
    }
    if (units.has(element.name)) {
      openUnits -= 1;
      handlers.onUnit(element);
    } else if (openUnits > 0) {
      stack.at(-1)?.children.push(element);
    }
  });
  parser.write(source).close();
}

export function parseElement(xml: string): XmlElement {
  const name = /^\s*<([^\s/>]+)/.exec(xml)?.[1] ?? '';
  let root: XmlElement | undefined;
  walkUnits(xml, new Set([name]), { onUnit: (element) => (root = element) });
  if (!root) throw new Error(`Not an XML element: ${xml.slice(0, 40)}`);
  return root;
}

export function child(element: XmlElement, name: string): XmlElement | undefined {
  return element.children.find((candidate) => candidate.name === name);
}

export function childText(element: XmlElement, name: string): string | undefined {
  return child(element, name)?.text.trim() || undefined;
}

export function childNumber(element: XmlElement, name: string): number | undefined {
  const text = childText(element, name);
  const value = text === undefined ? Number.NaN : Number(text);
  return Number.isFinite(value) ? value : undefined;
}

export function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

/** How a file lays out its elements, so that new ones look like their neighbours. */
export interface XmlStyle {
  readonly eol: string;
  /** Indentation of the element and of one more level. Undefined when everything is on one line. */
  readonly indent: string | undefined;
  readonly unit: string;
}

export const COMPACT: XmlStyle = { eol: '', indent: undefined, unit: '' };

/** Lays out a compact element in the style of the file. The first line has no indentation. */
export function formatElement(xml: string, style: XmlStyle): string {
  if (style.indent === undefined) return xml;
  const write = (element: XmlElement, indent: string): string => {
    if (element.children.length === 0) return xml.slice(element.outerStart, element.outerEnd);
    const inner = indent + style.unit;
    const lines = element.children.map((item) => `${style.eol}${inner}${write(item, inner)}`);
    return `${xml.slice(element.outerStart, element.start)}${lines.join('')}${style.eol}${indent}</${element.name}>`;
  };
  return write(parseElement(xml), style.indent);
}

/** Replaces all children of one name. Existing ones keep their place; new ones follow the schema order. */
export function setChildren(xml: string, name: string, replacements: readonly string[], order: readonly string[]): string {
  const element = parseElement(xml);
  const existing = element.children.filter((item) => item.name === name);
  const style = childStyle(xml, element);
  const formatted = replacements.map((item) => formatElement(item, style));
  const lead = style.indent === undefined ? '' : style.eol + style.indent;

  const [first, ...others] = existing;
  if (first && formatted.length > 0) {
    const removed = [...others].reverse().reduce((result, item) => cutElement(result, item), xml);
    return removed.slice(0, first.outerStart) + formatted.join(lead) + removed.slice(first.outerEnd);
  }
  if (first) return [...existing].reverse().reduce((result, item) => cutElement(result, item), xml);
  if (formatted.length === 0) return xml;

  const rank = order.indexOf(name);
  const before = element.children.findLast((item) => order.indexOf(item.name) <= rank && order.includes(item.name));
  const at = before ? before.outerEnd : element.start;
  if (element.start === element.outerEnd) {
    // <note/> has no place for children yet.
    return `${xml.slice(0, element.outerEnd).replace(/\s*\/>$/, '>')}${formatted.join('')}</${element.name}>`;
  }
  return xml.slice(0, at) + formatted.map((item) => lead + item).join('') + xml.slice(at);
}

export function setChild(xml: string, name: string, replacement: string | undefined, order: readonly string[]): string {
  return setChildren(xml, name, replacement === undefined ? [] : [replacement], order);
}

function childStyle(xml: string, element: XmlElement): XmlStyle {
  const first = element.children[0];
  const lead = first && /(\r?\n)([ \t]*)$/.exec(xml.slice(element.start, first.outerStart));
  if (!lead) return COMPACT;
  const indent = lead[2] ?? '';
  const outer = /(?:^|\n)([ \t]*)<\/[^>]*>\s*$/.exec(xml)?.[1] ?? '';
  return { eol: lead[1] ?? '\n', indent, unit: indent.slice(outer.length) || '  ' };
}

/** Removes an element together with the white space in front of it. */
function cutElement(xml: string, element: XmlElement): string {
  return xml.slice(0, element.outerStart).replace(/\s+$/, '') + xml.slice(element.outerEnd);
}
