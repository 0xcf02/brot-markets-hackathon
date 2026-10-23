/**
 * Purpose: the few Markdown blocks a meeting's summary uses (the bot writes it, in Portuguese), parsed without a
 *          library: headings (# to ###), paragraphs, bulleted and numbered lists, and inline **bold** and `code`. Text
 *          stays text: nothing becomes HTML, so React escapes all of it and a summary cannot carry markup or a script.
 *          Anything else (a table, a quote, a link) is shown as the plain text it is.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
export type Block =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] };

export type Span = { kind: "text" | "bold" | "code"; text: string };

const HEADING = /^(#{1,3})\s+(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

const startsBlock = (line: string) => HEADING.test(line.trim()) || BULLET.test(line) || NUMBERED.test(line);

export function parseSummary(markdown: string): Block[] {
  const blocks: Block[] = [];
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const heading = HEADING.exec(line.trim());
    if (heading) {
      const level = heading[1].length as 1 | 2 | 3;
      blocks.push({ kind: "heading", level, text: heading[2].replace(/\s+#+$/, "").trim() });
      i++;
      continue;
    }
    const list = BULLET.test(line) ? BULLET : NUMBERED.test(line) ? NUMBERED : null;
    if (list) {
      const items: string[] = [];
      for (; i < lines.length && list.test(lines[i]); i++) items.push((list.exec(lines[i])?.[1] ?? "").trim());
      blocks.push({ kind: "list", ordered: list === NUMBERED, items });
      continue;
    }
    const para: string[] = [line.trim()];
    for (i++; i < lines.length && lines[i].trim() && !startsBlock(lines[i]); i++) para.push(lines[i].trim());
    blocks.push({ kind: "paragraph", text: para.join(" ") });
  }
  return blocks;
}

const BOLD = /^\*\*[^*]+\*\*$/;
const CODE = /^`[^`]+`$/;

/** **bold** and `code` spans, in order; an unclosed mark stays as text. */
export const spans = (text: string): Span[] =>
  text
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .filter(Boolean)
    .map((part): Span => {
      if (BOLD.test(part)) return { kind: "bold", text: part.slice(2, -2) };
      if (CODE.test(part)) return { kind: "code", text: part.slice(1, -1) };
      return { kind: "text", text: part };
    });
