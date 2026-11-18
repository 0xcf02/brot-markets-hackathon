/**
 * Purpose: the question catalogue as data (`CATALOGUE`, packages/sdk/src/read/catalogue) held to its sources: every row's
 *          class, format and number against docs/technical/QUESTION-EXPANSION-INVENTORY.md's own table, the 22 that open
 *          today on a kind the devnet build opens, the counts (D 18, H 4, M 20, X 24), every record whole (template,
 *          words and three examples in both languages), and the words of QUESTION-FORMATS-SPEC section 14 (the
 *          manipulable sentences and the rest) verbatim. The manipulable rule: the two kinds the spec names, confirmed;
 *          the four it leaves to the catalogue, proposals no page shows. Needs no binary.
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import * as R from "@brot/sdk/read";

const INVENTORY = readFileSync("docs/technical/QUESTION-EXPANSION-INVENTORY.md", "utf8");
const SPEC = readFileSync("docs/technical/QUESTION-FORMATS-SPEC.md", "utf8");

/** The inventory's section 5 rows: number, class, build and format, as its tables write them. */
function inventoryRows(): Map<number, { status: string; format: string; build: string }> {
  const rows = new Map<number, { status: string; format: string; build: string }>();
  for (const [, n, status, , , format, build] of INVENTORY.matchAll(
    /^\| (\d+) \| ([DHMX]) \| ([^|]*) \| ([^|]*) \| ([^|]*) \| ([^|]*) \|/gm,
  ))
    rows.set(Number(n), { status, format: format.trim(), build: build.trim() });
  return rows;
}

describe("the question catalogue as data", () => {
  test("every row's class and format are the inventory's", () => {
    const inventory = inventoryRows();
    for (const row of R.CATALOGUE) {
      const source = inventory.get(row.n);
      // "F1, S2" (30) and "F4 (F8)" name the format first.
      expect([row.n, row.status, row.format] as unknown[]).toEqual([
        row.n,
        source?.status,
        source?.format.split(/[ ,]/)[0],
      ]);
    }
  });

  test("the 22 that open today, then the M and X rows: D 18, H 4, M 20, X 24", () => {
    const inventory = inventoryRows();
    const opens = [...inventory].filter(
      ([, r]) => (r.status === "D" || r.status === "H") && r.build.startsWith("none"),
    );
    expect(R.openRows().map((row) => row.n)).toEqual(opens.map(([n]) => n).sort((a, b) => a - b));
    expect(R.openRows()).toHaveLength(22);
    const later = [...inventory].filter(([, r]) => r.status === "M" || r.status === "X").map(([n]) => n);
    expect(R.CATALOGUE.filter((row) => !row.opens).map((row) => row.n)).toEqual(later.sort((a, b) => a - b));
    expect(R.catalogueCounts()).toEqual({ D: 18, H: 4, M: 20, X: 24 });
    expect(new Set(R.CATALOGUE.map((row) => row.n)).size).toBe(R.CATALOGUE.length);
  });

  test("an open row's kind opens in the devnet build; the retired kind's row does not open", () => {
    for (const row of R.openRows()) expect([row.n, R.clusterOpensKind("devnet", row.kind!)]).toEqual([row.n, true]);
    expect(R.catalogueRow(25)).toMatchObject({ status: "X", opens: false, kind: R.ReaderKind.CheckinMirror });
    expect(R.rowsOfKind(R.ReaderKind.StakePoolTvlAtLeast).map((row) => row.n)).toEqual([21, 22, 75]);
  });

  test("every record is whole: a template, words and three examples, in English and in Portuguese", () => {
    for (const row of R.CATALOGUE) {
      const { template, words, examples } = row;
      expect([row.n, template.en.length > 0, template.pt.length > 0]).toEqual([row.n, true, true]);
      expect([row.n, words.en.length > 0, words.pt.length > 0]).toEqual([row.n, true, true]);
      expect([row.n, examples.en.length, examples.pt.length]).toEqual([row.n, 3, 3]);
      if (!row.opens) expect([row.n, (row.why ?? "").length > 0]).toEqual([row.n, true]);
    }
    // The site's template v1 is the English of today's kinds (app/features/campaigns/sentence.ts).
    const site = readFileSync("app/features/campaigns/sentence.ts", "utf8");
    for (const words of [" reaches ", " supply falls to ", " liquidity units locked for good", " SOL staked in "])
      expect(site).toContain(words);
  });

  test("section 14's words, verbatim: the two manipulable sentences and the rest", () => {
    const quoted = (text: string) => SPEC.includes(`"${text}"`);
    for (const words of [...Object.values(R.MANIPULABLE), ...Object.values(R.SITE_WORDS)]) {
      expect([words.en, quoted(words.en) || SPEC.includes(words.en)]).toEqual([words.en, true]);
      expect([words.pt, quoted(words.pt) || SPEC.includes(words.pt)]).toEqual([words.pt, true]);
    }
    // The two manipulable sentences, each exactly as section 14's row quotes it.
    for (const words of Object.values(R.MANIPULABLE))
      expect([quoted(words.en), quoted(words.pt)]).toEqual([true, true]);
  });

  test("the manipulable rule: a stake pool's size and a validator's stake, confirmed; K1, K2, K5 and K7 proposed", () => {
    const confirmed = Object.entries(R.MANIPULABLE_KINDS)
      .filter(([, rule]) => rule!.confirmed)
      .map(([k]) => Number(k));
    expect(confirmed).toEqual([R.ReaderKind.StakePoolTvlAtLeast, R.ReaderKind.StakeAtLeast]);
    expect(R.manipulableSentence(R.ReaderKind.StakePoolTvlAtLeast)).toEqual(R.MANIPULABLE["anyone-with-money"]);
    expect(R.manipulableSentence(R.ReaderKind.StakeAtLeast)?.en).toBe("Anyone with money can move this number");
    for (const kind of [R.ReaderKind.SupplyAtMost, R.ReaderKind.DammV2LockedAtLeast, R.ReaderKind.DbcGraduated]) {
      expect([kind, R.kindIsManipulable(kind), R.manipulableSentence(kind)]).toEqual([kind, true, null]);
    }
    for (const kind of [R.ReaderKind.PriceTouch, R.ReaderKind.PriceAtClose, R.ReaderKind.CheckinMirror])
      expect([kind, R.kindIsManipulable(kind)]).toEqual([kind, false]);
    // The rows carry it by their kind: 21, 22, 23 and 75 (section 3.2), and the four proposals.
    const flagged = R.openRows()
      .filter((row) => row.manipulable)
      .map((row) => row.n);
    expect(flagged).toEqual([18, 19, 20, 21, 22, 23, 24, 75]);
  });
});
