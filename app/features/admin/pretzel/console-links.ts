/**
 * Purpose: the links in the kitchen's console (console.tsx). tmux takes the mouse in the sandbox, so text cannot be
 *          selected by a plain drag, and Claude's sign-in link is longer than a line. Here: the https links of the
 *          terminal's lines, a link that runs to the last column continuing on the next line (tmux does not always
 *          mark a line as wrapped); a link provider that makes them clickable in the terminal; and the latest ones
 *          of the output, which the console lists under the terminal with "Open" and "Copy".
 * Version: 0.1.0
 * Sprint:  Pretzel F2 follow-up (2026-11-02; Lucas could not copy the sign-in link)
 */
import type { IBufferLine, ILinkProvider, Terminal } from "@xterm/xterm";

/** One line of the terminal: its text, and whether it reaches the last column (a link may go on below). */
export type Row = { text: string; full: boolean };
/** A link and where it is: [row, column] of its first and last character, both counted from 0. */
export type Found = { url: string; start: [number, number]; end: [number, number] };

const URL = /https:\/\/[^\s"'<>`]+/g;
const MAX_BLOCK = 40;

/** The links of consecutive rows, joining a row that reaches the last column to the next one. */
export function findUrls(rows: readonly Row[]): Found[] {
  const out: Found[] = [];
  let i = 0;
  while (i < rows.length) {
    let j = i;
    while (j < rows.length - 1 && rows[j].full && j - i < MAX_BLOCK) j++;
    let text = "";
    const starts: number[] = [];
    for (let k = i; k <= j; k++) {
      starts.push(text.length);
      text += rows[k].text;
    }
    const at = (pos: number): [number, number] => {
      let k = starts.length - 1;
      while (starts[k] > pos) k--;
      return [i + k, pos - starts[k]];
    };
    for (const m of text.matchAll(URL)) {
      const url = m[0].replace(/[.,;:!?)\]}]+$/, "");
      if (url.length > "https://".length) out.push({ url, start: at(m.index), end: at(m.index + url.length - 1) });
    }
    i = j + 1;
  }
  return out;
}

function rowOf(line: IBufferLine | undefined, cols: number): Row {
  const raw = line?.translateToString(false) ?? "";
  const full = raw.length >= cols && raw[cols - 1] !== " ";
  return { text: full ? raw.slice(0, cols) : raw.trimEnd(), full };
}

function rows(term: Terminal, from: number, to: number): Row[] {
  const buf = term.buffer.active;
  const out: Row[] = [];
  for (let y = from; y <= to; y++) out.push(rowOf(buf.getLine(y), term.cols));
  return out;
}

/** Makes the links clickable in the terminal; `open` is called with the whole link. */
export function linkProvider(term: Terminal, open: (url: string) => void): ILinkProvider {
  return {
    provideLinks(y, callback) {
      const buf = term.buffer.active;
      const line = y - 1;
      let a = line;
      while (a > 0 && line - a < MAX_BLOCK && rowOf(buf.getLine(a - 1), term.cols).full) a--;
      let b = line;
      while (b < buf.length - 1 && b - line < MAX_BLOCK && rowOf(buf.getLine(b), term.cols).full) b++;
      const links = findUrls(rows(term, a, b))
        .filter((f) => f.start[0] + a <= line && f.end[0] + a >= line)
        .map((f) => ({
          text: f.url,
          range: {
            start: { x: f.start[1] + 1, y: f.start[0] + a + 1 },
            end: { x: f.end[1] + 1, y: f.end[0] + a + 1 },
          },
          decorations: { underline: true, pointerCursor: true },
          activate: (_e: MouseEvent, text: string) => open(text),
        }));
      callback(links.length ? links : undefined);
    },
  };
}

/** The last `max` different links of the output's last 300 lines, newest last. */
export function recentUrls(term: Terminal, max = 3): string[] {
  const buf = term.buffer.active;
  const found = findUrls(rows(term, Math.max(0, buf.length - 300), buf.length - 1)).map((f) => f.url);
  const unique = found.filter((u, k) => found.lastIndexOf(u) === k);
  return unique.slice(-max);
}
