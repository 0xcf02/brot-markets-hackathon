/**
 * Purpose: one line of the card's tables cut into rows that fit a width, two rows at most, the last one ending in "…"
 *          when the rest does not fit. Pure: the canvas passes its own measure, the tests a fixed-width one.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
export function wrap(measure: (s: string) => number, line: string, width: number, rows = 2): string[] {
  const words = line.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let current = "";
  let i = 0;
  for (; i < words.length; i++) {
    const next = current ? `${current} ${words[i]}` : words[i];
    if (measure(next) <= width || !current) {
      current = next;
      continue;
    }
    out.push(current);
    if (out.length === rows - 1) break;
    current = words[i];
  }
  let last = i < words.length ? words.slice(i).join(" ") : current;
  if (measure(last) > width) {
    while (last.length > 1 && measure(`${last}…`) > width) last = last.slice(0, -1).trimEnd();
    last = `${last}…`;
  }
  out.push(last);
  return out;
}
