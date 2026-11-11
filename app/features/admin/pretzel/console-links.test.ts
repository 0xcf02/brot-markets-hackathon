/**
 * Purpose: the console's links (console-links.ts): a sign-in link wrapped over several full lines is found whole,
 *          with where it starts and ends; a link on a short line is not joined to the next; trailing punctuation is
 *          not part of a link; only https links count.
 * Version: 0.1.0
 * Sprint:  Pretzel F2 follow-up (2026-11-02)
 */
import { describe, expect, test } from "bun:test";

import { findUrls, type Row } from "./console-links";

const COLS = 40;
const wrap = (prefix: string, text: string): Row[] => {
  const all = prefix + text;
  const out: Row[] = [];
  for (let i = 0; i < all.length; i += COLS) {
    const part = all.slice(i, i + COLS);
    out.push({ text: part, full: part.length === COLS });
  }
  return out;
};

const SIGN_IN =
  "https://claude.com/cai/oauth/authorize?code=true&client_id=9d1c250a&response_type=code&scope=org%3Acreate_api_key+user%3Aprofile&state=d1foKDUmC1bNNaC6";

describe("links in the console", () => {
  test("a link wrapped over full lines comes back whole, with its start and end", () => {
    const rows: Row[] = [
      { text: "Browser didn't open? Use the url below", full: false },
      { text: "", full: false },
      ...wrap("", SIGN_IN),
      { text: "", full: false },
      { text: " Paste code here if prompted >", full: false },
    ];
    const found = findUrls(rows);
    expect(found).toHaveLength(1);
    expect(found[0].url).toBe(SIGN_IN);
    expect(found[0].start).toEqual([2, 0]);
    const last = 2 + Math.ceil(SIGN_IN.length / COLS) - 1;
    expect(found[0].end).toEqual([last, (SIGN_IN.length - 1) % COLS]);
  });

  test("a link indented on its first line is still whole", () => {
    const found = findUrls(wrap("   ", SIGN_IN));
    expect(found[0].url).toBe(SIGN_IN);
    expect(found[0].start).toEqual([0, 3]);
  });

  test("a short line is not joined to the next; punctuation and http are left out", () => {
    const rows: Row[] = [
      { text: "see https://brot.markets/pitch.", full: false },
      { text: "next-line-text", full: false },
      { text: "old http://example.com and (https://brot.markets/news)", full: false },
    ];
    expect(findUrls(rows).map((f) => f.url)).toEqual(["https://brot.markets/pitch", "https://brot.markets/news"]);
  });
});
