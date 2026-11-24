/**
 * Purpose: the sponsor's share card (Sprint 34): a 1200 × 630 picture of a campaign's question, its pot and the prizes
 *          added to it, as an SVG string drawn in the browser from what the page read on-chain, and turned into a PNG
 *          there. Nothing renders on the server, so the card costs the shared server nothing (the sprint's risk, retired
 *          by design [PROP]). Every text is escaped; the wallets are shortened, never named: a sponsor's name and logo
 *          stay in the registry until the sponsor's contract says they may be shown [PROP].
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
export type CardInput = {
  question: string;
  potSol: string;
  /** The pot's currency (2026-11-11): "SOL" unless a USDC campaign's. */
  unit?: "SOL" | "USDC";
  yesPct: number | null;
  /** Sprint 47: kind 19's answers' names, in place of YES and NO. */
  answers?: { yes: string; no: string };
  sponsors: readonly { who: string; usd: bigint }[];
  url: string;
};

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The question cut into lines of at most `width` characters, at most `max` lines, the last ending "…" when cut. */
export function linesOf(text: string, width = 34, max = 3): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length <= width) line = next;
    else {
      if (line) lines.push(line);
      line = word.length > width ? `${word.slice(0, width - 1)}…` : word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= max) return lines;
  return [...lines.slice(0, max - 1), `${lines[max - 1].slice(0, width - 1)}…`];
}

export function shareCardSvg(c: CardInput): string {
  const q = linesOf(c.question)
    .map((l, i) => `<text x="64" y="${150 + i * 62}" font-size="52" font-weight="700">${escape(l)}</text>`)
    .join("");
  const sponsors = c.sponsors
    .slice(0, 3)
    .map(
      (s, i) =>
        `<text x="64" y="${452 + i * 34}" font-size="26">${escape(s.who)} · US$${s.usd.toLocaleString("en-US")}</text>`,
    )
    .join("");
  const [yes, no] = c.answers ? [c.answers.yes, c.answers.no] : ["YES", "NO"];
  const chance = c.yesPct === null ? "" : ` · ${yes} ${c.yesPct}% / ${no} ${100 - c.yesPct}%`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">`,
    `<rect width="1200" height="630" fill="#f6efe3"/>`,
    `<g font-family="system-ui, -apple-system, Segoe UI, sans-serif" fill="#2a1d12">`,
    `<text x="64" y="76" font-size="28" font-weight="700">Brot · On-chain campaign</text>`,
    q,
    `<text x="64" y="380" font-size="34" font-weight="700">Pot ${escape(c.potSol)} ${c.unit ?? "SOL"}${escape(chance)}</text>`,
    c.sponsors.length ? `<text x="64" y="420" font-size="24" fill="#6b5a48">Sponsored by</text>` : "",
    sponsors,
    `<text x="64" y="596" font-size="22" fill="#6b5a48">${escape(c.url)}</text>`,
    `</g></svg>`,
  ].join("");
}

/** The card as a PNG blob, drawn on a canvas in the browser; `null` when the browser cannot draw it. */
export async function cardPng(svg: string): Promise<Blob | null> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [1200, 630];
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(image, 0, 0);
    return await new Promise((done) => canvas.toBlob(done, "image/png"));
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
