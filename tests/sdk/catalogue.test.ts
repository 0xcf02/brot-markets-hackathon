/**
 * Purpose: the question catalogue as data (`CATALOGUE`, packages/sdk/src/read/catalogue) held to its sources: every row's
 *          class, format and number against docs/technical/QUESTION-EXPANSION-INVENTORY.md's own table, the 22 that open
 *          today on a kind the devnet build opens, the counts (D 18, H 4, M 20, X 24), every record whole (template,
 *          words and three examples in both languages), and the words of QUESTION-FORMATS-SPEC section 14 (the
 *          manipulable sentences and the rest) verbatim. The manipulable rule: the two kinds the spec names, confirmed;
 *          the four it leaves to the catalogue, proposals no page shows. Needs no binary.
 * Version: 0.2.0 (the fix round: the rows a devnet client may offer, K7 among the proposals, the strings' rules)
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
    const built = R.CATALOGUE.filter((row) => row.devnetBuildOpens);
    expect(built.map((row) => row.n)).toEqual(opens.map(([n]) => n).sort((a, b) => a - b));
    expect(built).toHaveLength(22);
    const later = [...inventory].filter(([, r]) => r.status === "M" || r.status === "X").map(([n]) => n);
    expect(R.CATALOGUE.filter((row) => !row.devnetBuildOpens).map((row) => row.n)).toEqual(later.sort((a, b) => a - b));
    expect(R.catalogueCounts()).toEqual({ D: 18, H: 4, M: 20, X: 24 });
    expect(new Set(R.CATALOGUE.map((row) => row.n)).size).toBe(R.CATALOGUE.length);
  });

  test("the rows a devnet client may offer: built in, read by a reader, and switched on (the red team's L-6)", () => {
    const all = R.rowsOpenOnDevnet((1 << 20) - 1);
    expect(all).toHaveLength(22);
    for (const row of all) expect([row.n, R.clusterReadsKind("devnet", row.kind!)]).toEqual([row.n, true]);
    // Devnet's live switches on 2026-11-17 (447: kind 6 off): every built row; only kinds 1 to 3 (14): six rows.
    expect(R.rowsOpenOnDevnet(447)).toHaveLength(22);
    expect(R.rowsOpenOnDevnet(14).map((row) => row.n)).toEqual([19, 20, 21, 22, 75]);
    expect(R.rowsOpenOnDevnet(0)).toEqual([]);
    expect(R.catalogueRow(25)).toMatchObject({
      status: "X",
      devnetBuildOpens: false,
      kind: R.ReaderKind.CheckinMirror,
    });
    expect(R.rowsOfKind(R.ReaderKind.StakePoolTvlAtLeast).map((row) => row.n)).toEqual([21, 22, 75]);
  });

  test("every record is whole: a template, words and three examples, in English and in Portuguese", () => {
    for (const row of R.CATALOGUE) {
      const { template, words, examples } = row;
      expect([row.n, template.en.length > 0, template.pt.length > 0]).toEqual([row.n, true, true]);
      expect([row.n, words.en.length > 0, words.pt.length > 0]).toEqual([row.n, true, true]);
      expect([row.n, examples.en.length, examples.pt.length]).toEqual([row.n, 3, 3]);
      if (!row.devnetBuildOpens) expect([row.n, (row.why ?? "").length > 0]).toEqual([row.n, true]);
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
    const proposed = [R.ReaderKind.SupplyAtMost, R.ReaderKind.DammV2LockedAtLeast, R.ReaderKind.DbcGraduated];
    for (const kind of [...proposed, R.ReaderKind.PoolPriceAverage]) {
      expect([kind, R.kindIsManipulable(kind), R.manipulableSentence(kind)]).toEqual([kind, true, null]);
    }
    for (const kind of [R.ReaderKind.PriceTouch, R.ReaderKind.PriceAtClose, R.ReaderKind.CheckinMirror])
      expect([kind, R.kindIsManipulable(kind)]).toEqual([kind, false]);
    // The rows carry it by their kind: 21, 22, 23 and 75 (section 3.2), and the four proposals.
    const flagged = R.CATALOGUE.filter((row) => row.devnetBuildOpens)
      .filter((row) => row.manipulable)
      .map((row) => row.n);
    expect(flagged).toEqual([18, 19, 20, 21, 22, 23, 24, 75]);
  });
  test("the catalogue's strings: no barred word, no founder's name, no claim of its own, Bags behind a privacy review", () => {
    // Section 14 and D-m: never "market", "bet", "odds", "race", "over/under", "dead heat"; Q-6: never "this week".
    const barred =
      /\b(market|markets|mercado|mercados|bet|bets|aposta|odds|race|corrida|over\/under|dead heat|long|short)\b|this week|esta semana/i;
    for (const row of R.CATALOGUE) {
      const strings = [row.template.en, row.template.pt, ...row.examples.en, ...row.examples.pt, row.why ?? ""];
      for (const text of strings) expect([row.n, text, barred.test(text)]).toEqual([row.n, text, false]);
      // Privacy L-1 and L-2: a decision by its date and where its reason is written, never a person or a claim.
      expect([row.n, /Ronaldo|at will|co-signature|can force|tip root/.test(row.why ?? "")]).toEqual([row.n, false]);
    }
    for (const n of [37, 60, 69, 82, 89])
      expect([n, R.catalogueRow(n)!.why]).toEqual([n, expect.stringContaining("privacy review")]);
    // The format templates generalize section 6's examples: proposals, never "spec".
    for (const template of Object.values(R.FORMAT_TEMPLATES)) expect(template.from).toBe("prop");
  });
});
