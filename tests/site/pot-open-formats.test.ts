/**
 * Purpose: the creation box's four formats (QUESTION-FORMATS-SPEC 1.0.6 sections 6.8 to 6.11 and 14; Sprint 52, carried from 51):
 *          the draft's reading (dates at 00:00 UTC, percents in basis points, a count's edges, a target at its feed's exponent),
 *          each unfinished draft a gap and never a thrown error, the targets read back at the review step, **each shape offered only
 *          by its own format bit and its own public source** (hidden while off: nothing offered, nothing read), the plan's reads, and
 *          every new sentence free of the words the brand bars. Needs no binary except for the config's bytes (LiteSVM, in
 *          process). Filter: `bun test tests/ -t "the creation box's four formats"`.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { potShapesOffered } from "../../app/features/pot/gate";
import { FORMATS_OPEN, gapLine, GAPS_NEW, ledeMore, SHAPE_LABELS_NEW } from "../../app/features/pot/copy-open-formats";
import { POT_COPY } from "../../app/features/pot/copy";
import { openPlan } from "../../app/features/pot-open/plan";
import { FIRST_DRAFT, type PotDraft, type PotWorld } from "../../app/features/pot-open/question";
import { askOfDraft, bpsOf, datesOf, dateAt, edgesOf, targetsRead } from "../../app/features/pot-open/question-formats";
import * as P from "../brot/program";
import { potWorld } from "../brot/questions-pot-kit";

const NOW = 1_800_000_007n;
const chain: R.ChainTime = { slot: 1_047n * 432_000n + 100_000n, epoch: 1_047n, unixTimestamp: NOW };
const [BTC, ETH, SOL] = ["Crypto.BTC/USD", "Crypto.ETH/USD", "Crypto.SOL/USD"];
const world = (over: Partial<PotWorld> = {}): PotWorld => ({
  chain,
  exponent: null,
  pace: null,
  exponents: { [BTC]: -8, [SOL]: -8 },
  ...over,
});
const draft = (over: Partial<PotDraft> = {}, f: Partial<PotDraft["f"]> = {}): PotDraft => ({
  ...FIRST_DRAFT,
  ...over,
  f: { ...FIRST_DRAFT.f, ...f },
});
const row = (ticker: string, up: boolean, target: string) => ({ ticker, up, target });

async function configOf(o: { public?: boolean; formats?: number; sources?: number } = {}) {
  const w = await potWorld(o);
  const a = w.client.svm.getAccount(await P.configPda());
  if (!a.exists) throw new Error("no config");
  return R.decodeGlobalConfig({ owner: a.programAddress, data: new Uint8Array(a.data) });
}
const bit = (f: R.Format) => 1 << f;
const CLOCK = 1 << R.SubjectSource.Clock;

describe("the creation box's four formats", () => {
  test("a race: a target per price, in dollars at its feed's exponent or in basis points, each way", () => {
    const money = askOfDraft(
      draft({ shape: "race" }, { race: [row(BTC, true, "100000"), row(SOL, false, "80.5")] }),
      world(),
    );
    if (!("ask" in money)) throw new Error("a gap");
    expect(money.ask.values).toEqual([10_000_000_000_000n, 8_050_000_000n]);
    expect(money.ask.subjects.map((s) => [s.field, s.direction])).toEqual([
      [0, R.Direction.Above],
      [0, R.Direction.Below],
    ]);
    expect([money.ask.format, money.ask.answerCount]).toEqual([R.Format.Race, 3]);
    // A target is stored at its own feed's scale: at -6 the same words are other integers.
    const six = askOfDraft(
      draft({ shape: "race" }, { race: [row(BTC, true, "1"), row(SOL, true, "2")] }),
      world({ exponents: { [BTC]: -6, [SOL]: -8 } }),
    );
    expect("ask" in six && six.ask.values).toEqual([1_000_000n, 200_000_000n]);
    const percent = askOfDraft(
      draft({ shape: "race" }, { raceMode: "percent", race: [row(BTC, true, "10"), row(SOL, false, "99.99")] }),
      world({ exponents: undefined }),
    );
    expect("ask" in percent && percent.ask.values).toEqual([1_000n, 9_999n]);
  });

  test("a race: each draft that lacks something is a gap, never a thrown error", () => {
    const gap = (f: Partial<PotDraft["f"]>, w = world()) => askOfDraft(draft({ shape: "race" }, f), w);
    const two = [row(BTC, true, "1"), row(SOL, true, "2")];
    expect(gap({ race: two.slice(0, 1) })).toEqual({ gap: "tickers" });
    expect(gap({ race: [...two, ...two, row(ETH, true, "3")] })).toEqual({ gap: "tickers" });
    expect(gap({ race: [row("Crypto.NOPE/USD", true, "1"), two[1]!] })).toEqual({ gap: "tickers" });
    expect(gap({ race: [row(BTC, true, ""), two[1]!] })).toEqual({ gap: "targets" });
    expect(gap({ race: [row(BTC, true, "0"), two[1]!] })).toEqual({ gap: "targets" });
    expect(gap({ race: [row(BTC, true, "1.123456789"), two[1]!] })).toEqual({ gap: "targets" });
    expect(gap({ race: two }, world({ exponents: { [BTC]: -8 } }))).toEqual({ gap: "price" });
    // A fall of 100% or more is no target (the program caps a falling percent under 10,000 bps).
    expect(gap({ raceMode: "percent", race: [row(BTC, false, "100"), row(SOL, true, "1")] })).toEqual({
      gap: "targets",
    });
    expect(gap({ raceMode: "percent", race: [row(BTC, true, "10000"), row(SOL, true, "1")] })).toMatchObject({
      ask: {},
    });
    expect(gap({ raceMode: "percent", race: [row(BTC, true, "10000.01"), row(SOL, true, "1")] })).toEqual({
      gap: "targets",
    });
    expect(askOfDraft(draft({ shape: "race", days: "0" }), world())).toEqual({ gap: "days" });
  });

  test("when: the dates split the periods, the last date follows them, a slot or an epoch is the wait", () => {
    expect([dateAt("2026-12-03"), dateAt("2026-02-30"), dateAt("2026-12-3"), dateAt("1999-01-01")]).toEqual([
      1_796_256_000n,
      null,
      null,
      null,
    ]);
    expect(datesOf("2026-12-03, 2026-12-05")).toEqual([1_796_256_000n, 1_796_428_800n]);
    for (const bad of [
      "",
      "2026-12-05, 2026-12-03",
      "2026-12-03, 2026-12-03",
      "x",
      "2026-12-01,2026-12-02,2026-12-03,2026-12-04,2026-12-05,2026-12-06,2026-12-07",
    ])
      expect([bad, datesOf(bad)]).toEqual([bad, null]);
    const when = (f: Partial<PotDraft["f"]>) =>
      askOfDraft(
        draft(
          { shape: "when" },
          { periods: "2026-12-03, 2026-12-05", until: "2026-12-07", whenValue: "530000000", ...f },
        ),
        world(),
      );
    const slot = when({});
    if (!("ask" in slot)) throw new Error("a gap");
    expect([
      slot.ask.format,
      slot.ask.answerCount,
      slot.ask.deadlineAt,
      slot.ask.epochStart,
      slot.ask.epochEnd,
    ]).toEqual([R.Format.When, 4, 1_796_601_600n, 0n, 0n]);
    expect(slot.ask.values).toEqual([1_796_256_000n, 1_796_428_800n, 0n, 0n, 0n, 0n, 0n, 530_000_000n]);
    expect(slot.ask.subjects).toEqual([{ source: R.SubjectSource.Clock, field: 0 }]);
    const epoch = when({ whenKind: "epoch", whenValue: "1124" });
    expect("ask" in epoch && [epoch.ask.epochStart, epoch.ask.values![7], epoch.ask.subjects[0]!.field]).toEqual([
      1_124n,
      0n,
      1,
    ]);
    expect(when({ periods: "" })).toEqual({ gap: "periods" });
    expect(when({ until: "" })).toEqual({ gap: "until" });
    expect(when({ until: "2026-12-05" })).toEqual({ gap: "until" });
    expect(when({ whenValue: "" })).toEqual({ gap: "waits" });
    expect(when({ whenValue: "0" })).toEqual({ gap: "waits" });
    expect(when({ whenValue: "1.5" })).toEqual({ gap: "waits" });
  });

  test("how many and in what order: the edges, the direction, the smallest change, three prices", () => {
    expect([edgesOf("1, 3", 5), edgesOf("1", 5), edgesOf("3, 1", 5), edgesOf("1, 6", 5), edgesOf("0, 2", 5)]).toEqual([
      [1n, 3n],
      null,
      null,
      null,
      null,
    ]);
    expect([
      bpsOf("5", 1_000_000n),
      bpsOf("0.25", 1_000_000n),
      bpsOf("0", 1_000_000n, true),
      bpsOf("0", 1_000_000n),
    ]).toEqual([500n, 25n, 0n, null]);
    const count = (more: Partial<PotDraft> = {}, f: Partial<PotDraft["f"]> = {}) =>
      askOfDraft(draft({ shape: "count", tickers: [BTC, SOL, ETH], ...more }, { edges: "1, 2", ...f }), world());
    const got = count();
    if (!("ask" in got)) throw new Error("a gap");
    // Higher by default and no minimum: M is zero and the order flag is off.
    expect([got.ask.format, got.ask.answerCount, got.ask.orderDesc, got.ask.values![7]]).toEqual([
      R.Format.HowMany,
      3,
      false,
      0n,
    ]);
    const lower = count({}, { higher: false, minChange: "99.99" });
    expect("ask" in lower && [lower.ask.orderDesc, lower.ask.values![7]]).toEqual([true, 9_999n]);
    expect(count({}, { higher: false, minChange: "100" })).toEqual({ gap: "change" });
    expect(count({}, { minChange: "-1" })).toEqual({ gap: "change" });
    expect(count({}, { edges: "1, 4" })).toEqual({ gap: "edges" });
    expect(count({ tickers: [] })).toEqual({ gap: "tickers" });
    expect(
      count({
        tickers: Array(11)
          .fill(BTC)
          .map((_, i) => `Crypto.NOPE${i}/USD`),
      }),
    ).toEqual({ gap: "tickers" });
    const rank = (tickers: string[]) => askOfDraft(draft({ shape: "rank", tickers }), world());
    const ordered = rank([BTC, SOL, ETH]);
    expect("ask" in ordered && [ordered.ask.format, ordered.ask.answerCount, ordered.ask.values]).toEqual([
      R.Format.Ranking,
      6,
      undefined,
    ]);
    expect(rank([BTC, SOL])).toEqual({ gap: "tickers" });
    expect(rank([BTC, SOL, SOL])).toEqual({ gap: "tickers" });
  });

  test("the review reads a race's targets back in the units typed; a scale error shows", () => {
    const d = draft({ shape: "race" }, { race: [row(BTC, true, "100000"), row(SOL, false, "80")] });
    const q = askOfDraft(d, world());
    if (!("ask" in q)) throw new Error("a gap");
    expect(targetsRead(q.ask, d, world())).toBe("BTC at or above US$100,000, SOL at or below US$80");
    const pct = draft({ shape: "race" }, { raceMode: "percent", race: [row(BTC, true, "10"), row(SOL, false, "5.5")] });
    const p = askOfDraft(pct, world());
    expect("ask" in p && targetsRead(p.ask, pct, world())).toBe("BTC up 10%, SOL down 5.5%");
    expect(FORMATS_OPEN.targetsAre("x")).toBe("Targets: x");
    // Another question reads back nothing here.
    const rank = askOfDraft(draft({ shape: "rank", tickers: [BTC, SOL, ETH] }), world());
    expect("ask" in rank && targetsRead(rank.ask, d, world())).toBeNull();
  });

  test("each shape is offered only by its own format bit AND its own public source; nothing is offered or read otherwise", async () => {
    const off = await configOf({ formats: 0 });
    expect([potShapesOffered(off, "someone"), potShapesOffered(null, "someone")]).toEqual([[], []]);
    const race = await configOf({ formats: bit(R.Format.Race) });
    expect(potShapesOffered(race, "someone")).toEqual(["race"]);
    // F9 reads the Clock: a bit alone offers nothing to a public wallet until the Clock is public.
    const whenOff = await configOf({ formats: bit(R.Format.When) });
    expect(potShapesOffered(whenOff, "someone")).toEqual([]);
    const when = await configOf({ formats: bit(R.Format.When), sources: CLOCK });
    expect(potShapesOffered(when, "someone")).toEqual(["when"]);
    const rest = await configOf({ formats: bit(R.Format.HowMany) | bit(R.Format.Ranking) });
    expect(potShapesOffered(rest, "someone")).toEqual(["count", "rank"]);
    const all = await configOf({
      formats:
        bit(R.Format.MultipleChoice) |
        bit(R.Format.Race) |
        bit(R.Format.When) |
        bit(R.Format.HowMany) |
        bit(R.Format.Ranking),
      sources: CLOCK,
    });
    expect(potShapesOffered(all, "someone")).toEqual(["rises", "falls", "race", "when", "count", "rank"]);
    // No source public: nothing for a public wallet; the house opener sees every shape whose bit is on.
    const closed = await configOf({ formats: bit(R.Format.Race) | bit(R.Format.Ranking), public: false });
    expect([potShapesOffered(closed, "someone"), potShapesOffered(closed, null)]).toEqual([[], []]);
    expect(potShapesOffered(closed, String(closed.roles.houseOpener))).toEqual(["race", "rank"]);
    expect(potShapesOffered(race, "someone", "mainnet")).toEqual([]);
    // What the box reads: each price's exponent only for a race that is offered, and only while the opener edits.
    expect(openPlan(race, "someone", "race", "idle")).toMatchObject({
      reading: true,
      exponents: true,
      exponent: false,
      pace: false,
    });
    expect(openPlan(race, "someone", "race", "review")).toMatchObject({ reading: false, exponents: false });
    expect(openPlan(rest, "someone", "race", "idle")).toMatchObject({ shape: "count", exponents: false });
    expect(openPlan(off, "someone", "race", "idle")).toMatchObject({
      offered: [],
      shape: null,
      reading: false,
      exponents: false,
    });
  });

  test("the new sentences name no word the brand bars, and each hint is one short line and a tip", () => {
    const barred = /\b(race|market|bet|devnet|long|short|odds|over\/under|dead heat|this week|brot)\b/i;
    // The words only, never the keys (a key such as `race` is code, and never reaches the page).
    const words = (x: unknown): string[] =>
      typeof x === "string" ? [x] : x && typeof x === "object" ? Object.values(x).flatMap(words) : [];
    const all = words([
      FORMATS_OPEN,
      GAPS_NEW,
      SHAPE_LABELS_NEW,
      ledeMore(["race", "when", "count", "rank", "rises", "ranges", "slot"]),
      FORMATS_OPEN.targetsAre("x"),
    ]);
    expect(all.filter((w) => barred.test(w))).toEqual([]);
    for (const hint of [
      FORMATS_OPEN.race.hint,
      FORMATS_OPEN.race.percentHint,
      FORMATS_OPEN.when.hint,
      FORMATS_OPEN.count.hint,
      FORMATS_OPEN.rank.hint,
    ]) {
      expect(hint).toHaveLength(2);
      for (const sentence of hint) expect(sentence.length).toBeLessThan(110);
    }
    expect(POT_COPY.open.lede(["race"])).toBe(ledeMore(["race"]));
    expect(POT_COPY.open.lede(["rises", "falls"])).toContain("rises or falls most");
    expect(gapLine("race", "tickers", POT_COPY.open.gaps)).toBe("Choose two to four prices.");
    expect(gapLine("rank", "tickers", POT_COPY.open.gaps)).toBe("Choose three prices.");
    expect(gapLine("rises", "tickers", POT_COPY.open.gaps)).toBe(POT_COPY.open.gaps.tickers);
    expect(gapLine("when", "periods", POT_COPY.open.gaps)).toBe(GAPS_NEW.periods);
  });

  test("a price asked twice is a gap that says so; a count needs two prices at least; the legends come from the approval table", () => {
    const twice = askOfDraft(
      draft({ shape: "race" }, { race: [row(BTC, true, "100000"), row(BTC, false, "50000")] }),
      world(),
    );
    expect(twice).toEqual({ gap: "duplicate" });
    expect(gapLine("race", "duplicate", { duplicate: GAPS_NEW.duplicate })).toBe("Choose each price once.");
    // One price can never be asked of a count: two edges are needed and none may be above the number of prices.
    expect(askOfDraft(draft({ shape: "count", tickers: [SOL] }, { edges: "1, 2" }), world())).toEqual({
      gap: "tickers",
    });
    expect(gapLine("count", "tickers", {})).toBe("Choose two to ten prices.");
    expect(FORMATS_OPEN.count.legend).toBe("Prices (2 to 10)");
  });
});
