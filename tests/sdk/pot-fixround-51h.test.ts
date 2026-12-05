/**
 * Purpose: the mirrors of Sprint 51's results and joins that had a pinned body and no test of their own (the diff audit's M5, fix
 *          round item 7): `raceIsPercent`, `raceDecidedEarly`, `targetPrice`'s percent branch (the rounding up for an up target and
 *          the cut down for a down one), `lateFrom` (the touch's minute, the minute before it and `CLOCK_MARGIN` less, for a race on
 *          prices; the Cake's `info_at` for any other), `stampCountVerdict` (the curves with a recorded stamp, inside the grace and
 *          after it, voided past the 30-day limit), `newFormatVerdict` and `decisiveMoment` (what each format's judge and stored
 *          moment are). The three demonstrations on stamps are held to the binary where lane qp's stamp kit lands; here each
 *          function is held to the Rust it mirrors by what its body says. Needs no binary.
 *          Filter: `bun test tests/ -t "the mirrors with no test of their own"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { CAKE_RESOLVE_LIMIT_SECS } from "../../packages/sdk/src/read/cake-judge";
import { QUESTION_CONSTANTS } from "../../packages/sdk/src/read/questions-constants";
import { DEADLINE, OPENS } from "../site/pot-fixtures";
import { cakeOfNew } from "../site/pot-new-fixtures";

const six = ["Crypto.SOL/USD", "Crypto.ETH/USD", "Crypto.BTC/USD"];
const DAY_LIMIT = CAKE_RESOLVE_LIMIT_SECS;
/** The fixture's sample bytes carry junk in the books and records: a Cake with none recorded, the graces the program defaults to. */
const clean = (cake: R.Cake): R.Cake => ({
  ...cake,
  recorded: 0,
  reserved: new Uint8Array(cake.reserved.length),
  priceGraceSecs: 600,
  counterGraceSecs: 600,
  bookClosesAt: 0n,
  records: cake.records.map((r) => ({ ...r, baseline: 0n, measure: 0n, eventAt: 0n })),
});
const withRecord = (
  cake: R.Cake,
  i: number,
  patch: Partial<R.Cake["records"][number]>,
  bit?: "measure" | "baseline",
) => ({
  ...cake,
  recorded: bit ? cake.recorded | R.recordBit(i, bit) : cake.recorded,
  records: cake.records.map((r, n) => (n === i ? { ...r, ...patch } : r)),
});

describe("the mirrors with no test of their own", () => {
  const percent = (down = false) =>
    clean(
      cakeOfNew({
        format: R.Format.Race,
        symbols: ["Crypto.BTC/USD", "Crypto.SOL/USD"],
        answers: 3,
        field: 1,
        directions: [down ? 1 : 0, down ? 1 : 0],
        targets: [1_000n, 1_000n],
      }),
    );
  const absolute = clean(
    cakeOfNew({
      format: R.Format.Race,
      symbols: ["Crypto.BTC/USD", "Crypto.SOL/USD"],
      answers: 3,
      targets: [100n, 140n],
    }),
  );

  test("raceIsPercent and targetPrice's percent branch round toward the side that refuses more", () => {
    expect([R.raceIsPercent(percent()), R.raceIsPercent(absolute)]).toEqual([true, false]);
    expect(
      R.raceIsPercent(cakeOfNew({ format: R.Format.Race, symbols: ["Crypto.SOL/USD"], clock: true, answers: 2 })),
    ).toBe(false);
    // +10% of a baseline of 1,001 is 1,101.1: an up target rounds UP to 1,102; -10% is 900.9: a down target rounds DOWN to 900.
    const up = withRecord(percent(), 0, { baseline: 1_001n });
    expect(R.targetPrice(up, 0, true)).toBe(1_102n);
    const down = withRecord(percent(true), 0, { baseline: 1_001n });
    expect(R.targetPrice(down, 0, false)).toBe(900n);
    // An exact scale needs no rounding, and an absolute target is its own price.
    expect(R.targetPrice(withRecord(percent(), 0, { baseline: 1_000n }), 0, true)).toBe(1_100n);
    expect(R.targetPrice(absolute, 1, true)).toBe(140n);
  });

  test("raceDecidedEarly: a book closed at or before the deadline, and only for a race", () => {
    const d = DEADLINE;
    const race = (bookClosesAt: bigint | undefined, format: R.Format | undefined = R.Format.Race) => ({
      state: R.CakeState.Resolved,
      infoAt: 0n,
      format,
      bookClosesAt,
      deadlineAt: d,
    });
    expect(R.raceDecidedEarly(race(d - 1n))).toBe(true);
    expect(R.raceDecidedEarly(race(d))).toBe(true);
    expect(R.raceDecidedEarly(race(d + 1n))).toBe(false);
    expect(R.raceDecidedEarly(race(0n))).toBe(false);
    expect(R.raceDecidedEarly(race(undefined))).toBe(false);
    expect(R.raceDecidedEarly(race(d - 1n, R.Format.MultipleChoice))).toBe(false);
    expect(R.raceDecidedEarly(undefined)).toBe(false);
  });

  test("lateFrom: a price race's touch minus the minute before and the margin; any other Cake's info_at", () => {
    const touched = { ...absolute, infoAt: 1_800_000_600n };
    const margin = BigInt(QUESTION_CONSTANTS.CLOCK_MARGIN_SECS);
    expect(R.lateFrom(touched)).toBe(1_800_000_600n - (120n + margin));
    expect(R.lateFrom({ ...absolute, infoAt: 0n })).toBe(0n);
    const count = { ...cakeOfNew({ format: R.Format.HowMany, symbols: six, answers: 3 }), infoAt: 1_800_000_600n };
    expect(R.lateFrom(count)).toBe(1_800_000_600n);
  });

  const stamps = (n: number) =>
    clean(
      cakeOfNew({
        format: R.Format.HowMany,
        symbols: six.slice(0, n),
        answers: 3,
        bounds: [1n, 2n],
      }),
    );
  const onCurves = (cake: R.Cake) => ({
    ...cake,
    subjects: cake.subjects.map((s) => ({ ...s, source: R.SubjectSource.DbcGraduation })),
  });

  test("stampCountVerdict: the curves with a stamp, waiting inside the grace and counting after it, void past the limit", () => {
    const cake = onCurves(stamps(3));
    const grace = BigInt(cake.priceGraceSecs);
    const deadline = cake.content.deadlineAt;
    // Nothing stamped and inside the grace: not yet.
    expect(R.stampCountVerdict(cake, deadline)).toEqual({ kind: "NotYet" });
    // Every curve stamped: the count is known at once (3 stamps is the "2 or more" range, bit 2).
    const all = [0, 1, 2].reduce((c, i) => withRecord(c, i, { measure: 1n }, "measure"), cake);
    expect(R.stampCountVerdict(all, deadline)).toEqual({ kind: "Winners", mask: 1 << 2 });
    // After the grace the curves that were stamped count and the rest do not: one stamp is the "1" range, bit 1.
    const one = withRecord(cake, 0, { measure: 1n }, "measure");
    expect(R.stampCountVerdict(one, deadline + grace + 1n)).toEqual({ kind: "Winners", mask: 1 << 1 });
    expect(R.stampCountVerdict(cake, deadline + grace + 1n)).toEqual({ kind: "Winners", mask: 1 << 0 });
    // Past the 30-day limit nothing is decided: the house's failure.
    expect(R.stampCountVerdict(cake, deadline + DAY_LIMIT + 1n)).toEqual({
      kind: "Void",
      reason: R.VoidReason.MissedWindow,
    });
  });

  test("newFormatVerdict and decisiveMoment: a race, F9 and F10 on stamps by their own judge; the others are not this file's", () => {
    const chain = (t: bigint): R.ChainTime => ({ slot: 1n, epoch: 1n, unixTimestamp: t });
    const race = { ...absolute, bookClosesAt: 0n };
    expect(R.newFormatVerdict(race, chain(race.content.deadlineAt))).toEqual(
      R.raceVerdict(race, race.content.deadlineAt),
    );
    const when = clean(cakeOfNew({ format: R.Format.When, symbols: ["Crypto.SOL/USD"], clock: true, answers: 3 }));
    expect(R.newFormatVerdict(when, chain(OPENS))).toEqual(R.whenVerdict(when, chain(OPENS)));
    const count = onCurves(stamps(3));
    expect(R.newFormatVerdict(count, chain(count.content.deadlineAt))).toEqual(
      R.stampCountVerdict(count, count.content.deadlineAt),
    );
    // F10 on prices and F11 are judged once every record is made (`countWinners`, `rankWinners`): none here.
    expect(R.newFormatVerdict(stamps(3), chain(OPENS))).toBeNull();
    expect(
      R.newFormatVerdict(cakeOfNew({ format: R.Format.Ranking, symbols: six, answers: 6 }), chain(OPENS)),
    ).toBeNull();
    // The moment the Cake stores: a race's earliest event (the deadline when none), every other Cake's deadline.
    expect(R.decisiveMoment(race)).toBe(race.content.deadlineAt);
    const touched = withRecord(race, 1, { eventAt: 1_800_000_660n }, "measure");
    expect(R.decisiveMoment(touched)).toBe(1_800_000_660n);
    expect(R.decisiveMoment(when)).toBe(when.content.deadlineAt);
  });
});
