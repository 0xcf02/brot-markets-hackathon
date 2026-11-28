/**
 * Purpose: a typed guess's page (QUESTION-FORMATS-SPEC 1.0.6 sections 6.7 and 14; Sprint 52): the grid in the feed's own scale; what may be typed
 *          (`parseGuess`: a value off the grid or out of range is refused with one short line and a tip, never rounded; a value finer than
 *          the feed's scale is off the grid); the wallet's one guess shown and only added to; the standing; the page says guesses are
 *          public on-chain; no figure of what a guess pays is made and nothing is called a floor; the value, the radius and the winners
 *          in plain words once there is a result (a pass running, the same again, the confirmed radius), the backstop's date; the
 *          picture's bins and its route read (public data, no wallet in a request); and **nothing renders and nothing is read while
 *          the guess format's bit is off**, before the config, off the cluster, or for a public wallet while the source is not public. Needs
 *          no binary beyond the config's bytes. Filter: `bun test tests/ -t "a typed guess's page"`.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import { PotFormatViewSchema } from "@brot/sdk/schemas";

import { GUESS } from "../../app/features/pot/guess-copy";
import { moneyText } from "../../app/features/pot/model-parts";
import { guessPageModel, parseGuess, type GuessGridView } from "../../app/features/pot/guess-model";
import { guessBins } from "../../app/features/pot/guess-bins";
import { potFormatsOn, potItemShown, potShapesOffered } from "../../app/features/pot/gate";
import { readGuesses } from "../../app/features/pot/use-guess-view";
import { questionOf } from "../../app/features/pot/question-line";
import * as P from "../brot/program";
import { potWorld } from "../brot/questions-pot-kit";
import { at, cakeOf, OPENS, potOf, UNIT } from "./pot-fixtures";

const E8 = 100_000_000n;
const grid: GuessGridView = { min: 10n * E8, max: 410n * E8, step: 1n * E8, exponent: -8 };
const guessCake = (more: Partial<R.Cake> = {}): R.Cake => {
  const base = cakeOf({ format: R.Format.Guess, symbols: ["Crypto.SOL/USD"], answers: 0 });
  return {
    ...base,
    ...more,
    content: {
      ...base.content,
      guessMin: grid.min,
      guessMax: grid.max,
      guessStep: grid.step,
      deadlineAt: OPENS + 604_800n,
    },
  };
};
const guessPot = (fields: Partial<R.Pot> = {}): R.Pot => {
  const pot = potOf({ money: [], fields: { answerCount: 0, entryCount: 3 } });
  return {
    ...pot,
    answerCount: 0,
    entryCount: 3,
    guessCountMin: 10_000_000n,
    books: { ...pot.books, pool: [5n * UNIT, 0n, 0n, 0n, 0n, 0n, 0n, 0n] },
    ...fields,
  };
};
const RESULT = OPENS + 700_000n;
const resolved = (guessState: number, over: Record<string, unknown> = {}, extra: Partial<R.Pot> = {}): R.Pot => {
  const p = guessPot({
    status: R.Status.InReview,
    resolvedAt: RESULT,
    reviewEndsAt: RESULT + 43_200n,
    guessState,
    ...extra,
  });
  return { ...p, guess: { ...p.guess, pass: 1, entriesPassed: 2, radiusConfirmed: 0n, ...over } } as R.Pot;
};

describe("a typed guess's page", () => {
  test("what may be typed: a point of the grid; a value between steps, out of range or not a number is refused, never rounded", () => {
    expect(parseGuess("120", grid)).toEqual({ value: 120n * E8 });
    expect(parseGuess(" 120.0 ", grid)).toEqual({ value: 120n * E8 });
    expect(parseGuess("10", grid)).toEqual({ value: 10n * E8 });
    expect(parseGuess("410", grid)).toEqual({ value: 410n * E8 });
    const off = parseGuess("120.5", grid);
    expect("why" in off && off.why[0]).toBe("That value is not on the grid.");
    expect("why" in off && off.why[1]).toBe("Try a step of US$1 from US$10 to US$410.");
    // Finer than the feed's scale: off the grid, not rounded.
    expect("why" in parseGuess("120.1234567891", grid)).toBe(true);
    expect(parseGuess("9", grid)).toEqual({ why: GUESS.range("US$10", "US$410") });
    expect(parseGuess("411", grid)).toEqual({ why: GUESS.range("US$10", "US$410") });
    for (const bad of ["", "abc", "-5", "1e2", "12,5", "1.2.3"])
      expect([bad, "why" in parseGuess(bad, grid)]).toEqual([bad, true]);
    // A step of 5: only multiples from the minimum.
    const five = { ...grid, step: 5n * E8 };
    expect([parseGuess("15", five), parseGuess("16", five)]).toEqual([
      { value: 15n * E8 },
      { why: GUESS.off("US$10", "US$410", "US$5") },
    ]);
  });

  test("the page: the grid, the public note, the standing, the wallet's one guess; no figure and no floor", () => {
    const pot = guessPot();
    const cake = guessCake();
    expect(guessPageModel({ pot: { ...pot, answerCount: 3 }, cake, chain: at(OPENS + 10n) })).toBeNull();
    expect(guessPageModel({ pot, cake: cakeOf({}), chain: at(OPENS + 10n) })).toBeNull();
    const page = guessPageModel({ pot, cake, chain: at(OPENS + 10n) })!;
    expect(page.gridLine[0]).toBe("Type a value from US$10 to US$410, in steps of US$1.");
    expect(page.publicNote[0]).toBe("Guesses are public on-chain.");
    expect(page.standing).toBe("3 guesses, 5 SOL entered so far");
    expect([page.open, page.mine, page.measuredLine, page.radiusLine, page.backstopLine]).toEqual([
      true,
      null,
      null,
      null,
      null,
    ]);
    const entry = { amount: 2n * UNIT, guess: 123n * E8 } as R.PotEntry;
    const mine = guessPageModel({ pot, cake, chain: at(OPENS + 10n), entries: [entry] })!;
    expect(mine.mine).toEqual({ guess: 123n * E8, text: "US$123", money: "2 SOL" });
    expect(GUESS.oneEach(mine.mine!.text, mine.mine!.money)[1]).toContain("2 SOL");
    // What the money does is said without a figure, and nothing is promised as a floor.
    // Its one figure is the stake that makes a wallet count (the pot's own minimum), never what a guess would pay: with that figure taken
    // out, no digit is left (fix round, differential L4: a promised multiple or a percent added to the line would now fail here).
    const minimum = `${moneyText(pot.guessCountMin, false)} SOL`;
    expect(page.paysLine[1]).toContain(`staked ${minimum} or more`);
    expect(page.paysLine.join(" ").replace(minimum, "")).not.toMatch(/\d|floor|at least|guarantee|up to/i);
    expect(questionOf(cake, [])).toBe(`Guess SOL's closing value on ${R.formatUtc(OPENS + 604_800n)}.`);
  });

  test("the value, the radius and the winners in plain words: waiting for the result, a pass running, a miss, the same again, the confirmed radius", () => {
    const cake = guessCake({ state: R.CakeState.Resolved, measured: 120n * E8 });
    const REVIEW_ENDS = RESULT + 43_200n;
    const settled = at(REVIEW_ENDS + 60n);
    // In review the value is in but nothing can be counted yet: no "being counted", no backstop.
    const waiting = guessPageModel({ pot: resolved(1), cake, chain: at(RESULT + 60n) })!;
    expect(waiting.measuredLine).toBe("The value: US$120");
    expect([waiting.radiusLine, waiting.backstopLine]).toEqual([GUESS.waiting, null]);
    // The question is final (a 12-hour window lapsed): the pass counts, and the backstop is 30 days from THAT moment.
    const counting = guessPageModel({ pot: resolved(1), cake, chain: settled })!;
    expect(counting.radiusLine).toEqual(["The value is in. The guesses are being counted.", "2 of 3 counted so far."]);
    expect(counting.backstopLine).toBe(GUESS.backstop(R.formatUtc(REVIEW_ENDS + 2_592_000n)));
    // A 30-day window lapses at its own moment, and the backstop follows it.
    const long = resolved(1, {}, { reviewEndsAt: RESULT + 2_592_000n });
    expect(guessPageModel({ pot: long, cake, chain: at(RESULT + 2_592_000n + 5n) })!.backstopLine).toBe(
      GUESS.backstop(R.formatUtc(RESULT + 2n * 2_592_000n)),
    );
    const again = guessPageModel({ pot: resolved(1, { pass: 2 }), cake, chain: settled })!;
    expect(again.radiusLine?.[0]).toBe("The guesses are being counted again.");
    // A pass that missed is not "being counted again": the next one waits for someone to ask for it.
    const missed = guessPageModel({ pot: resolved(2), cake, chain: settled })!;
    expect([missed.view?.phase, missed.radiusLine]).toEqual(["failed", GUESS.failed(1)]);
    expect(missed.radiusLine?.join(" ")).not.toMatch(/being counted/);
    // Confirmed but not yet split by the snapshot: the closest guesses are known, and who shares is the snapshot's to say (fix round, red team L2).
    const done = guessPageModel({ pot: resolved(3, { pass: 2, radiusConfirmed: 15n * E8 }), cake, chain: settled })!;
    expect(done.radiusLine).toEqual([
      "The closest guesses are known.",
      "A guess is among them if it is within US$15 of the value: from US$105 to US$135.",
    ]);
    expect([done.backstopLine, done.measured, done.radius, done.shared]).toEqual([null, 120n * E8, 15n * E8, false]);
    // After the snapshot split the pot, the closest guesses share it.
    const split = guessPageModel({
      pot: resolved(
        3,
        { pass: 2, radiusConfirmed: 15n * E8 },
        { status: R.Status.Settling, settleMode: R.PotSettleMode.Split },
      ),
      cake,
      chain: settled,
    })!;
    expect(split.radiusLine).toEqual([
      "The closest guesses share the pot.",
      "A guess wins if it is within US$15 of the value: from US$105 to US$135.",
    ]);
    expect(split.shared).toBe(true);
    // A radius wider than the value reaches down to zero, never below it.
    const wide = guessPageModel({ pot: resolved(3, { radiusConfirmed: 500n * E8 }), cake, chain: settled })!;
    expect(wide.radiusLine?.[1]).toContain("from US$0 to US$620");
    // A pot with no entry says so; a void has no value, no radius and no count (the header says why).
    const empty = guessPageModel({ pot: resolved(1, {}, { entryCount: 0 }), cake, chain: settled })!;
    expect([empty.nobody, empty.radiusLine]).toEqual([true, GUESS.nobody]);
    const voided = guessPageModel({
      pot: resolved(1, {}, { voidReason: R.VoidReason.TeamHouseFailure, finalAt: RESULT + 100n }),
      cake,
      chain: settled,
    })!;
    expect([voided.measuredLine, voided.radiusLine, voided.backstopLine]).toEqual([null, null, null]);
  });

  test("what may be typed, exactly: trailing zeros past the scale, a positive exponent, never a rounding", () => {
    expect(parseGuess("120.000000000", grid)).toEqual({ value: 120n * E8 });
    expect("why" in parseGuess("120.000000001", grid)).toBe(true);
    // An exponent of 2: the raw unit is 100 dollars. A grid of 1,000 to 2,000, step 100 (raw 10 to 20, step 1).
    const big: GuessGridView = { min: 10n, max: 20n, step: 1n, exponent: 2 };
    expect(parseGuess("1200", big)).toEqual({ value: 12n });
    expect("why" in parseGuess("1250", big)).toBe(true);
    expect(parseGuess("1200.00", big)).toEqual({ value: 12n });
    expect("why" in parseGuess("999", big)).toBe(true);
  });

  test("the sentences use none of the words the brand bars, and each notice is one short line and a tip", () => {
    const barred = /\b(race|market|bet|devnet|long|short|odds|over\/under|dead heat|this week|brot|floor)\b/i;
    const words = (x: unknown): string[] =>
      typeof x === "string"
        ? [x]
        : Array.isArray(x)
          ? x.flatMap(words)
          : x && typeof x === "object"
            ? Object.values(x).flatMap(words)
            : [];
    const sample = [
      GUESS.place,
      GUESS.add,
      GUESS.label,
      GUESS.grid("US$10", "US$410", "US$1"),
      GUESS.publicNote,
      GUESS.oneEach("US$1", "1 SOL"),
      GUESS.reviewNote,
      GUESS.waiting,
      GUESS.failed(1),
      GUESS.nobody,
      GUESS.off("a", "b", "c"),
      GUESS.range("a", "b"),
      GUESS.format,
      GUESS.pays("0.1 SOL"),
      GUESS.pays(null),
      GUESS.standing(1, "1 SOL"),
      GUESS.measured("US$1"),
      GUESS.counting(1, 2),
      GUESS.recounting(2),
      GUESS.confirmed("a", "b", "c"),
      GUESS.winners(1),
      GUESS.backstop("d"),
      GUESS.pictureTitle,
      GUESS.yours,
      GUESS.value,
    ];
    expect(words(sample).filter((w) => barred.test(w))).toEqual([]);
    for (const notice of [
      GUESS.publicNote,
      GUESS.pays("0.1 SOL"),
      GUESS.pays(null),
      GUESS.format,
      GUESS.grid("a", "b", "c"),
      GUESS.counting(1, 2),
      GUESS.waiting,
      GUESS.failed(1),
      GUESS.nobody,
      GUESS.reviewNote,
    ]) {
      expect(notice).toHaveLength(2);
      expect(notice[0].length).toBeLessThan(70);
    }
  });

  test("the picture: bins of one weight, every guess counted once, none outside the grid; the route's view carries no wallet", async () => {
    const bins = guessBins(
      grid,
      [10n, 120n, 120n, 120n, 410n, 9n, 411n].map((v) => v * E8),
      10,
    );
    expect(bins.reduce((a, b) => a + b, 0)).toBe(5);
    expect([bins[0], bins[9]]).toEqual([1, 1]);
    const urls: string[] = [];
    const api = (view: unknown) => ({
      getPot: async (address: string, opening?: number) => {
        urls.push(`${address}?${opening ?? ""}`);
        return { view };
      },
    });
    const wallet = "7AviUf9nL62mcxNbQGKm4nKDQnPjswo6c5MX4D57HmyE";
    expect(await readGuesses("PotAddr", 2, api({ kind: "guess", guesses: ["1200000000", "-5"], winners: 4 }))).toEqual({
      guesses: [1_200_000_000n, -5n],
      winners: 4,
      guessCount: 2,
      state: null,
      confirmedRadius: null,
      final: null,
    });
    // Lane qs's final shape (values only, `guess_count`, `confirmed_radius`) through the SDK's own schema, then the page's reader;
    // the earlier shape's rows (a wallet and an amount beside each guess) are read for the guess alone: no wallet reaches the page.
    const example = {
      kind: "guess",
      grid: { min: "10000000000", max: "20000000000", step: "100000000", points: "101" },
      exponent: -8,
      final: true,
      measured: "14210000000",
      claimed_radius: "300000000",
      passes: [{ pass: 1, radius: "300000000" }],
      pass_count: 1,
      state: "confirmed",
      confirmed_radius: "300000000",
      winners: 2,
      guess_count: 3,
      guesses: ["14000000000", "14100000000", "15000000000"],
    };
    const parsed = PotFormatViewSchema.parse(example);
    expect(await readGuesses("PotAddr", undefined, api(parsed))).toEqual({
      guesses: [14_000_000_000n, 14_100_000_000n, 15_000_000_000n],
      winners: 2,
      guessCount: 3,
      state: "confirmed",
      confirmedRadius: 300_000_000n,
      final: true,
    });
    const old = PotFormatViewSchema.parse({
      kind: "guess",
      guesses: [{ baker: wallet, guess: "14000000000", amount: "5", joined_at: "1", distance: "1", within: true }],
    });
    expect(JSON.stringify(old, (_, v) => (typeof v === "bigint" ? String(v) : v))).not.toContain(wallet);
    expect((await readGuesses("PotAddr", undefined, api(old)))?.guesses).toEqual([14_000_000_000n]);
    expect(await readGuesses("PotAddr", undefined, api({ kind: "race" }))).toBeNull();
    expect(await readGuesses("PotAddr", undefined, api(null))).toBeNull();
    expect(
      await readGuesses("PotAddr", undefined, { getPot: async () => Promise.reject(new Error("down")) }),
    ).toBeNull();
    expect(urls).toEqual(["PotAddr?2", "PotAddr?", "PotAddr?", "PotAddr?", "PotAddr?"]);
    for (const url of urls) expect(url).not.toContain(wallet);
  });

  test("hidden while off: the guess format's bit alone shows it, never before the config, off devnet or for a source not public", async () => {
    const cfg = async (o: { formats?: number; public?: boolean }) => {
      const w = await potWorld(o);
      const a = w.client.svm.getAccount(await P.configPda());
      if (!a.exists) throw new Error("no config");
      return R.decodeGlobalConfig({ owner: a.programAddress, data: new Uint8Array(a.data) });
    };
    const on = await cfg({ formats: 1 << R.Format.Guess });
    const off = await cfg({ formats: 1 << R.Format.MultipleChoice });
    const closed = await cfg({ formats: 1 << R.Format.Guess, public: false });
    const named = { format: "Guess", subjects: [{ source: "PythPrice" }] };
    expect(potFormatsOn(on)).toEqual([R.Format.Guess]);
    expect([potFormatsOn(off), potFormatsOn(null), potFormatsOn(on, "mainnet")]).toEqual([
      [R.Format.MultipleChoice],
      [],
      [],
    ]);
    expect([
      potItemShown(on, named, "someone"),
      potItemShown(off, named, "someone"),
      potItemShown(null, named, "someone"),
    ]).toEqual([true, false, false]);
    expect([
      potItemShown(closed, named, "someone"),
      potItemShown(closed, named, String(closed.roles.houseOpener)),
    ]).toEqual([false, true]);
    // The creation box does not offer a guess (the team and the house's own tools open it in this build).
    expect(potShapesOffered(on, "someone")).not.toContain("guess" as never);
  });
});
