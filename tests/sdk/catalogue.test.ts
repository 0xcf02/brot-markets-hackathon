/**
 * Purpose: the question catalogue as data (`CATALOGUE`, packages/sdk/src/read/catalogue) held to its sources: every row's
 *          class, format and number against docs/technical/QUESTION-EXPANSION-INVENTORY.md's own table, the 22 that open
 *          today on a kind the devnet build opens, the three of kinds 9 and 10 (Sprint 46) and the three of kind 19
 *          (Sprints 47 and 48), the counts (D 39, H 26, M 20, X 24: seventeen of the H are the house readers' and the counters' sprints, hidden), every record whole (template, words and three
 *          examples in both languages), and the words of QUESTION-FORMATS-SPEC section 14 (the manipulable sentences
 *          and the rest) verbatim. The manipulable rule: the kinds the spec names (3, 4 and 10) and the four the founder
 *          chose for (1, 2, 5 and 7, FD 2026-11-24), all "Anyone with money". Needs no binary.
 * Version: 0.5.1 (Sprint 54: the header's counts follow the assert; 0.5.0, Sprint 48: row 137, F2 on a pool's yield; 0.4.0, Sprint 47: rows 53 to 55, 54 not offered on devnet,
 *          55 manipulable by its source; 0.3.0, Sprint 46: rows 50 to 52 behind their switches; K1, K2, K5 and K7
 *          confirmed; 0.2.0, the fix round)
 * Sprint:  44 (lane qw); 46; 47; 48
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

  test("the 22 that open today, the 3 a new reader and the 3 a new format opens, then M and X: D 39, H 26, M 20, X 24 (the four R3 questions of the D hidden too; seventeen of the H hidden, the house readers' and the counters' sprints)", () => {
    const inventory = inventoryRows();
    const opens = [...inventory].filter(
      ([, r]) => (r.status === "D" || r.status === "H") && r.build.startsWith("none"),
    );
    // Sprint 46: "Build: reader" rows whose kind the devnet build now reads (kinds 9 and 10: 50, 51 and 52).
    const readNow = [...inventory]
      .filter(([n, r]) => r.status === "D" && r.build.startsWith("reader") && R.catalogueRow(n) !== null)
      .filter(([n]) => R.clusterReadsKind("devnet", R.catalogueRow(n)!.kind!));
    expect(readNow.map(([n]) => n)).toEqual([50, 51, 52]);
    // Sprint 47: "Build: format" rows on kind 19, which the devnet build reads: 53 and 55; 54 is not offered on devnet
    // [FD 2026-11-24]. Sprint 48: 137, F2 on a pool's yield (the inventory's one row past the census).
    const formatNow = [...inventory]
      .filter(([n, r]) => r.status === "D" && r.build.startsWith("format") && R.catalogueRow(n) !== null)
      .filter(([n]) => R.catalogueRow(n)!.kind !== null)
      .filter(([n]) => R.clusterReadsKind("devnet", R.catalogueRow(n)!.kind!) && n !== 54);
    expect(formatNow.map(([n]) => n)).toEqual([53, 55, 137]);
    expect(R.catalogueRow(137)).toMatchObject({
      format: "F2",
      kind: R.ReaderKind.CakeAnswer,
      template: R.FORMAT_TEMPLATES.F2,
    });
    const potNow = [...inventory]
      .filter(
        ([n, r]) =>
          (r.status === "D" || r.status === "H") &&
          [63, 68, 71, 76, 79, 81, 85, 86, 87, 90, 91, 93, 95, 97, 98].includes(n),
      )
      .map(([n]) => n);
    expect(potNow).toEqual([63, 68, 71, 76, 79, 81, 85, 86, 87, 90, 91, 93, 95, 97, 98]);
    // 68 is in the catalogue but no build opens it: the program refuses F4 on anything but a Pyth price (pair_open).
    expect(R.catalogueRow(68)).toMatchObject({ devnetBuildOpens: false });
    expect(R.catalogueRow(68)?.why).toContain("not built yet");
    // Sprint 51: 87, 91 and 95 are house demonstrations on Brot's DBC curves: no wallet opens them from the site.
    for (const n of [87, 91, 95]) {
      expect(R.catalogueRow(n)).toMatchObject({ status: "H", devnetBuildOpens: false, kind: null });
      expect(R.catalogueRow(n)?.why).toContain("house demonstration");
    }
    // Sprint 52: 79, the typed guess on SOL's close, opens from the site; 81, a house guess, waits for the client's counter subjects (the program reads them since Sprint 54).
    expect(R.catalogueRow(79)).toMatchObject({ status: "D", devnetBuildOpens: true, format: "F7", kind: null });
    expect(R.catalogueRow(81)).toMatchObject({ status: "H", devnetBuildOpens: false, format: "F7" });
    expect(R.catalogueRow(81)?.why).toContain("on a counter");
    const demos = [68, 81, 87, 91, 95];
    const built = R.CATALOGUE.filter((row) => row.devnetBuildOpens);
    const offered = [
      ...[...opens, ...readNow, ...formatNow].map(([n]) => n),
      ...potNow.filter((n) => !demos.includes(n)),
    ].sort((a, b) => a - b);
    expect(built.map((row) => row.n)).toEqual(offered);
    expect(built).toHaveLength(38);
    const later = [...inventory].filter(([, r]) => r.status === "M" || r.status === "X").map(([n]) => n);
    const notOffered = R.CATALOGUE.filter((row) => !row.devnetBuildOpens).map((row) => row.n);
    // Sprint 54: 27 and the eight of the house readers' sprint are in the catalogue, hidden (./rows-house.ts).
    // Sprint 55: 26, 28, 31, 35 (kinds 11 to 14) and the counters' 56, 62, 67 and 100 (./rows-house-pools.ts), hidden too.
    const houseHidden = [26, 27, 28, 31, 34, 35, 40, 41, 49, 56, 61, 62, 65, 67, 70, 78, 100];
    // Sprint 55, Part B: R3's four (107, 108, 112, 121) are class D in the inventory and hidden: the program builds them and nothing switches R3 on.
    const ledgerHidden = [107, 108, 112, 121];
    expect(notOffered).toEqual([...later, 54, ...demos, ...houseHidden, ...ledgerHidden].sort((a, b) => a - b));
    for (const n of houseHidden) expect(R.catalogueRow(n)).toMatchObject({ status: "H", devnetBuildOpens: false });
    for (const n of ledgerHidden)
      expect(R.catalogueRow(n)).toMatchObject({
        status: "D",
        devnetBuildOpens: false,
        kind: R.ReaderKind.CakeAnswer,
        reads: ["R3"],
        manipulable: true,
        mover: "anyone-with-money",
      });
    expect(R.catalogueRow(54)?.why).toContain("[FD 2026-11-24]");
    expect(R.catalogueCounts()).toEqual({ D: 39, H: 26, M: 20, X: 24 });
    expect(new Set(R.CATALOGUE.map((row) => row.n)).size).toBe(R.CATALOGUE.length);
  });

  test("the rows a devnet client may offer: built in, read by a reader, and switched on (the red team's L-6)", () => {
    const all = R.rowsOpenOnDevnet((1 << 20) - 1);
    expect(all).toHaveLength(28);
    // Sprint 50: a pot names no kind: its rows open by their format's bit, F4 for 63, F5 for 71 and 76.
    expect(R.potRowsOpen(1 << R.Format.MultipleChoice).map((row) => row.n)).toEqual([63]);
    expect(R.potRowsOpen(1 << R.Format.Ranges).map((row) => row.n)).toEqual([71, 76]);
    // Sprint 51: F8 to F11 open by their own bits; a house demonstration (87, 91, 95) never, whatever the bit.
    expect(R.potRowsOpen(1 << R.Format.Race).map((row) => row.n)).toEqual([85, 86]);
    expect(R.potRowsOpen(1 << R.Format.When).map((row) => row.n)).toEqual([90, 93]);
    expect(R.potRowsOpen(1 << R.Format.HowMany).map((row) => row.n)).toEqual([97]);
    expect(R.potRowsOpen(1 << R.Format.Ranking).map((row) => row.n)).toEqual([98]);
    expect(R.potRowsOpen(1 << R.Format.Guess).map((row) => row.n)).toEqual([79]);
    expect(R.potRowsOpen((1 << R.Format.OverUnder) | (1 << R.Format.Duel))).toEqual([]);
    expect(R.potRowsOpen(0)).toEqual([]);
    // Sprint 47: bit 19 offers 53 and 55, never 54, and since Sprint 48 137; with it off (devnet's switches), none.
    expect(
      R.rowsOpenOnDevnet(447 | (1 << 19))
        .filter((row) => row.kind === R.ReaderKind.CakeAnswer)
        .map((row) => row.n),
    ).toEqual([53, 55, 137]);
    expect(R.rowsOpenOnDevnet(447).some((row) => row.kind === R.ReaderKind.CakeAnswer)).toBe(false);
    for (const row of all) expect([row.n, R.clusterReadsKind("devnet", row.kind!)]).toEqual([row.n, true]);
    // Devnet's live switches on 2026-11-17 (447: kind 6 off, 9 and 10 off): the 22 of today, none of 50, 51 or 52.
    expect(R.rowsOpenOnDevnet(447)).toHaveLength(22);
    expect(R.rowsOpenOnDevnet(447 | (1 << 9)).map((row) => row.n)).toContain(51);
    expect(
      R.rowsOpenOnDevnet(447 | (1 << 10))
        .filter((row) => row.n >= 50 && row.n <= 52)
        .map((row) => row.n),
    ).toEqual([52]);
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
    // Sprint 46: kinds 9 and 10's English, as the site writes it (app/features/campaigns/sentence-questions.ts).
    const questions = readFileSync("app/features/campaigns/sentence-questions.ts", "utf8");
    for (const words of [
      '"The network reaches slot "',
      '"Epoch "',
      '" starts"',
      '" holds at least "',
      '"% of the stake in "',
    ])
      expect(questions).toContain(words);
    for (const t of [R.KIND_TEMPLATES.clockSlot, R.KIND_TEMPLATES.clockEpoch, R.KIND_TEMPLATES.stakeShare])
      expect(t.from).toBe("prop");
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

  test("the manipulable rule: every cheap source carries 'Anyone with money', K1, K2, K5 and K7 by the founder", () => {
    const confirmed = Object.entries(R.MANIPULABLE_KINDS)
      .filter(([, rule]) => rule!.confirmed)
      .map(([k]) => Number(k));
    const K = R.ReaderKind;
    const all = [K.SupplyAtMost, K.DammV2LockedAtLeast, K.StakePoolTvlAtLeast, K.StakeAtLeast, K.DbcGraduated];
    expect(confirmed).toEqual([...all, K.PoolPriceAverage, K.StakeShareAtLeast]);
    // FD 2026-11-24 (the K sentences, "all A"): K1, K2, K5 and K7 carry section 14's sentence A.
    for (const kind of [K.SupplyAtMost, K.DammV2LockedAtLeast, K.DbcGraduated, K.PoolPriceAverage]) {
      expect([kind, R.MANIPULABLE_KINDS[kind]?.mover]).toEqual([kind, "anyone-with-money"]);
      expect([kind, R.manipulableSentence(kind)]).toEqual([kind, R.MANIPULABLE["anyone-with-money"]]);
    }
    expect(R.manipulableSentence(K.StakeAtLeast)?.en).toBe("Anyone with money can move this number");
    expect(R.manipulableSentence(K.StakeShareAtLeast)?.pt).toBe("Qualquer pessoa com dinheiro pode mover este número");
    // Sprint 55, the train's D3 [PROP]: kinds 11 to 15 "anyone with money", 17 and 18 the operator's; none confirmed, so none shows a sentence.
    const proposed = {
      [K.DammV2FeesAtLeast]: "anyone-with-money",
      [K.AmmLockedLpAtLeast]: "anyone-with-money",
      [K.ClmmFeesAtLeast]: "anyone-with-money",
      [K.DbcGraduatedWithin]: "anyone-with-money",
      [K.PepperGraduated]: "anyone-with-money",
      [K.KaminoVaultFeesAtLeast]: "operator",
      [K.HubBurnedAtLeast]: "operator",
    };
    for (const [key, mover] of Object.entries(proposed)) {
      const kind = Number(key) as R.ReaderKind;
      expect([kind, R.MANIPULABLE_KINDS[kind]?.mover, R.MANIPULABLE_KINDS[kind]?.confirmed]).toEqual([
        kind,
        mover,
        false,
      ] as never);
    }
    expect([K.KaminoReserveFeesAtLeast, R.kindIsManipulable(K.KaminoReserveFeesAtLeast)]).toEqual([16, false]);
    // The Clock does not move (section 3.2); a Pyth price is not cheap; kind 6 is retired.
    for (const kind of [K.PriceTouch, K.PriceAtClose, K.CheckinMirror, K.ClockAtLeast])
      expect([kind, R.kindIsManipulable(kind), R.manipulableSentence(kind)]).toEqual([kind, false, null]);
    // The rows carry it by their kind: 21, 22, 23, 52 and 75 (section 3.2), and 18, 19, 20 and 24; kind 19's by its
    // Cake's source (Sprint 47): 55, a stake pool's yield, which a donation to its reserve moves; 53, two prices, not;
    // 137 (Sprint 48), one pool's yield against a line.
    const flagged = R.CATALOGUE.filter((row) => row.devnetBuildOpens)
      .filter((row) => row.manipulable)
      .map((row) => row.n);
    expect(flagged).toEqual([18, 19, 20, 21, 22, 23, 24, 52, 55, 75, 137]);
    expect(
      R.CATALOGUE.filter((row) => row.manipulable && row.devnetBuildOpens).every(
        (row) => row.mover === "anyone-with-money",
      ),
    ).toBe(true);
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
    // "devnet" is a forbidden word in public text (the Sprint 54 train's D2, done in Sprint 55): a template and an example never carry it;
    // a row's `why` is a record for the team, not a page's text.
    for (const row of R.CATALOGUE)
      for (const text of [row.template.en, row.template.pt, ...row.examples.en, ...row.examples.pt])
        expect([row.n, text, /devnet/i.test(text)]).toEqual([row.n, text, false]);
    for (const n of [37, 60, 69, 82, 89])
      expect([n, R.catalogueRow(n)!.why]).toEqual([n, expect.stringContaining("privacy review")]);
    // The format templates generalize section 6's examples: proposals, never "spec".
    for (const template of Object.values(R.FORMAT_TEMPLATES)) expect(template.from).toBe("prop");
  });
});
