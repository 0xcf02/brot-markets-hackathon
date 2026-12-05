/**
 * Purpose: what a pot's route adds for the four formats of Sprint 51 (QUESTION-FORMATS-SPEC 1.0.5 sections 6.8 to 6.11; lane qs;
 *          the shapes in api/pot-shapes-formats.ts), from the program's events on the indexer's fake chain: a race's targets,
 *          each subject's earliest touch, the touch it replaced and a tie, the book's close and the first minute; a period's
 *          boundaries and the crossing interval of a slot (narrow, widened, the read), an epoch's exact start and a curve's
 *          stamp; a count's subjects, what each changed and whether it counted (strictly, never an equal price), the count only
 *          once the Cake is resolved; a ranking's changes and its six orders; and every answer named in the question's own
 *          order, never sorted by money. Before the Cake is resolved nothing derived is served. No cluster.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Direction, Format, SubjectSource, VoidReason, type PotAsk } from "@brot/sdk/read";

import { get, indexed } from "./cake-born";
import { ADDR } from "./fake-chain";
import * as P from "./pot-chain";
import { CAKE } from "./pot-life";

const { OPENS, DEADLINE } = P;
const prices = (n: number, over: Record<string, unknown> = {}) =>
  Array.from({ length: n }, (_, feedIndex) => ({ source: SubjectSource.PythPrice, feedIndex, ...over }));
const step = (n: number, ...events: Parameters<typeof P.landed>[2]) =>
  P.landed(String.fromCharCode(98 + n), 11 + n, events, [P.POT, CAKE]);
const route = async (ask: PotAsk, steps: ReturnType<typeof step>[]) =>
  get(await indexed([P.opening(ask, CAKE), ...steps]), `/api/v1/pots/${P.POT}`);
const rec = (i: number, value: bigint, time: bigint, slot = 100n) => ({ i, value, time, slot });

describe("F8, a race", () => {
  const ask: PotAsk = {
    ...{ format: Format.Race, answerCount: 3, deadlineAt: DEADLINE },
    subjects: [
      { source: SubjectSource.PythPrice, feedIndex: 3, field: 0, direction: Direction.Above },
      { source: SubjectSource.PythPrice, feedIndex: 0, field: 0, direction: Direction.Above },
    ],
    values: [8_000n, 70_000n],
  };
  const T = (m: number) => OPENS + BigInt(m) * 60n;

  test("the targets, each subject's earliest touch, the one it replaced, a tie and the book's close", async () => {
    const book = { infoAt: T(5), bookClosesAt: T(10) + 43_200n };
    const body = await route(ask, [
      step(0, P.recorded(CAKE, 1n, 3, [rec(0, 8_100n, T(10), 300n)], { infoAt: T(10), bookClosesAt: T(10) + 43_200n })),
      step(1, P.recorded(CAKE, 2n, 3, [rec(0, 8_050n, T(5), 301n)], book)),
      step(2, P.recorded(CAKE, 3n, 3, [rec(1, 70_100n, T(5), 302n)], book)),
    ]);
    expect(body.names.answers.map((a: { kind: string }) => a.kind)).toEqual(["subject", "subject", "none"]);
    const view = body.view;
    expect(view).toMatchObject({ kind: "race", hold_secs: 43_200, book_closes_at: String(T(10) + 43_200n) });
    expect(view.first_touch_minute).toBe(String(T(5)));
    expect(view.subjects[0]).toMatchObject({
      subject: 0,
      direction: "up",
      target: { kind: "price", value: "8000", price: "8000" },
    });
    expect(view.subjects[0].touch).toMatchObject({ minute: String(T(5)), price: "8050", exponent: -8, slot: "301" });
    expect(view.subjects[0].replaced.map((t: { minute: string }) => t.minute)).toEqual([String(T(10))]);
    expect(view.subjects[1].touch).toMatchObject({ minute: String(T(5)), price: "70100" }); // the tie
    expect(view.subjects[1].replaced).toEqual([]);
  });

  test("no record yet: the book closes an hour after the deadline, nothing is touched", async () => {
    const body = await route(ask, []);
    expect(body.view).toMatchObject({
      kind: "race",
      first_touch_minute: null,
      book_closes_at: String(DEADLINE + 3_600n),
    });
    expect(body.view.subjects.map((s: { touch: unknown }) => s.touch)).toEqual([null, null]);
  });

  test("a percent target is the baseline moved by its bps once recorded; a down target is below it", async () => {
    const pct: PotAsk = {
      ...ask,
      subjects: [
        { source: SubjectSource.PythPrice, feedIndex: 3, field: 1, direction: Direction.Above },
        { source: SubjectSource.PythPrice, feedIndex: 0, field: 1, direction: Direction.Below },
      ],
      values: [1_000n, 500n],
    };
    const before = await route(pct, []);
    expect(before.view.subjects.map((s: { target: unknown }) => s.target)).toEqual([
      { kind: "percent", value: "1000", price: null, exponent: null },
      { kind: "percent", value: "500", price: null, exponent: null },
    ]);
    const after = await route(pct, [
      step(0, P.recorded(CAKE, 1n, 0, [rec(0, 100_000n, OPENS), rec(1, 60_000n, OPENS)])),
    ]);
    expect(
      after.view.subjects.map((s: { target: { price: string }; direction: string }) => [s.direction, s.target.price]),
    ).toEqual([
      ["up", "110000"],
      ["down", "57000"],
    ]);
  });
});

describe("F9, when", () => {
  const [b0, b1, N] = [OPENS + 200_000n, OPENS + 400_000n, 530_000_000n];
  const slotAsk: PotAsk = {
    ...{ format: Format.When, answerCount: 4, deadlineAt: DEADLINE },
    subjects: [{ source: SubjectSource.Clock, field: 0 }],
    values: [b0, b1, 0n, 0n, 0n, 0n, 0n, N],
  };

  test("the periods are named in order, and the crossing interval of a slot is served once recorded", async () => {
    const open = await route(slotAsk, []);
    expect(
      open.names.answers.map((a: { kind: string; low: string | null; high: string | null }) => [a.kind, a.low, a.high]),
    ).toEqual([
      ["range", null, String(b0)],
      ["range", String(b0), String(b1)],
      ["range", String(b1), String(DEADLINE)],
      ["none", null, null],
    ]);
    expect(open.view).toMatchObject({ kind: "when", target: { kind: "slot", value: String(N) }, crossing: null });
    expect(open.view.boundaries).toEqual([String(b0), String(b1)]);
    const t = OPENS + 210_000n;
    const done = await route(slotAsk, [
      step(0, P.recorded(CAKE, 1n, 4, [rec(0, t, t - 10n, N + 10n)], { infoAt: t - 10n })),
    ]);
    expect(done.view.crossing).toEqual({
      ...{ lower: String(t - 10n), lower_widened: String(t - 20n), upper: String(t) },
      ...{ slot: String(N + 10n), exact: false },
    });
  });

  test("an epoch's start is exact", async () => {
    const epoch: PotAsk = {
      ...slotAsk,
      subjects: [{ source: SubjectSource.Clock, field: 1 }],
      values: [b0, b1],
      epochStart: 1_234n,
    };
    const start = OPENS + 100_000n;
    const body = await route(epoch, [step(0, P.recorded(CAKE, 1n, 4, [rec(0, start, start, 99n)], { infoAt: start }))]);
    expect(body.view.target).toEqual({ kind: "epoch", value: "1234" });
    expect(body.view.crossing).toEqual({
      lower: String(start),
      lower_widened: String(start),
      upper: String(start),
      slot: "99",
      exact: true,
    });
  });
});

describe("F10, how many", () => {
  const ask: PotAsk = {
    ...{ format: Format.HowMany, answerCount: 3, deadlineAt: DEADLINE, orderDesc: false },
    subjects: prices(5),
    values: [2n, 4n, 0n, 0n, 0n, 0n, 0n, 0n],
  };
  const base = [100n, 100n, 100n, 100n, 100n];
  const end = [104n, 99n, 100n, 120n, 101n];

  test("the count ranges are named; what each subject changed and whether it counted comes once the Cake is resolved", async () => {
    const records = [
      step(
        0,
        P.recorded(
          CAKE,
          1n,
          0,
          base.map((v, i) => rec(i, v, OPENS)),
        ),
      ),
      step(
        1,
        P.recorded(
          CAKE,
          2n,
          1,
          end.map((v, i) => rec(i, v, DEADLINE)),
        ),
      ),
    ];
    const before = await route(ask, records);
    expect(before.names.answers.map((a: { low: string; high: string | null }) => [a.low, a.high])).toEqual([
      ["0", "2"],
      ["2", "4"],
      ["4", null],
    ]);
    expect(before.view.range_edges).toEqual(["2", "4"]);
    expect(before.view.subjects.map((s: { met: unknown; change_bps: unknown }) => [s.met, s.change_bps])).toEqual(
      Array(5).fill([null, null]),
    );
    expect(before.view.count).toBeNull();
    const done = await route(ask, [...records, step(2, P.resolvedCake(CAKE, 3n, 0b010))]);
    expect(done.view).toMatchObject({ kind: "count", direction: "higher", threshold_bps: 0, count: 3 });
    // 104 and 120 and 101 rose; 99 fell; 100 is equal and does not count.
    expect(done.view.subjects.map((s: { met: boolean }) => s.met)).toEqual([true, false, false, true, true]);
    expect(done.view.subjects.map((s: { change_bps: string }) => s.change_bps)).toEqual([
      "400",
      "-100",
      "0",
      "2000",
      "100",
    ]);
  });

  test("a minimum change is strict: M = 4% counts 104 only if it ends past it, and lower reads the other way", async () => {
    const strict = { ...ask, values: [2n, 4n, 0n, 0n, 0n, 0n, 0n, 400n] };
    const body = await route(strict, [
      step(
        0,
        P.recorded(
          CAKE,
          1n,
          0,
          base.map((v, i) => rec(i, v, OPENS)),
        ),
      ),
      step(
        1,
        P.recorded(
          CAKE,
          2n,
          1,
          end.map((v, i) => rec(i, v, DEADLINE)),
        ),
      ),
      step(2, P.resolvedCake(CAKE, 3n, 0b001)),
    ]);
    expect(body.view.subjects.map((s: { met: boolean }) => s.met)).toEqual([false, false, false, true, false]);
    expect(body.view.count).toBe(1);
    const lower = await route({ ...ask, orderDesc: true }, [
      step(
        0,
        P.recorded(
          CAKE,
          1n,
          0,
          base.map((v, i) => rec(i, v, OPENS)),
        ),
      ),
      step(
        1,
        P.recorded(
          CAKE,
          2n,
          1,
          end.map((v, i) => rec(i, v, DEADLINE)),
        ),
      ),
      step(2, P.resolvedCake(CAKE, 3n, 0b001)),
    ]);
    expect(lower.view).toMatchObject({ direction: "lower", count: 1 });
  });

  test("on curves (question 95) a subject counts when it has a stamp; a void has no count", async () => {
    const curves = [6, 7, 8].map((n) => ADDR(n));
    const house: PotAsk = {
      ...{ format: Format.HowMany, answerCount: 3, deadlineAt: DEADLINE, orderDesc: false },
      subjects: curves.map((account) => ({ source: SubjectSource.DbcGraduation, account: account as never })),
      values: [1n, 2n, 0n, 0n, 0n, 0n, 0n, 0n],
    };
    const open = P.opening(house, CAKE, { house: true, operators: [P.SPONSOR as never], extra: curves });
    const stamps = [
      step(0, P.recorded(CAKE, 1n, 2, [rec(0, OPENS + 50n, OPENS + 50n, 0n)])),
      step(1, P.recorded(CAKE, 2n, 2, [rec(2, OPENS + 90n, OPENS + 90n, 0n)])),
    ];
    const at = async (steps: ReturnType<typeof step>[]) =>
      get(await indexed([open, ...steps]), `/api/v1/pots/${P.POT}`);
    const before = await at(stamps);
    // `met` stays null until `CakeResolved` (diff audit L2), whatever the stamps say.
    expect(before.view.subjects.map((s: { met: boolean | null }) => s.met)).toEqual([null, null, null]);
    expect(before.view.count).toBeNull();
    const done = await at([...stamps, step(2, P.resolvedCake(CAKE, 3n, 0b100))]);
    expect(done.view.subjects.map((s: { met: boolean | null; measure: string | null }) => [s.met, s.measure])).toEqual([
      [true, String(OPENS + 50n)],
      [false, null],
      [true, String(OPENS + 90n)],
    ]);
    expect(done.view.count).toBe(2);
    const voided = await at([...stamps, step(2, P.resolvedCake(CAKE, 3n, 0, VoidReason.MissedWindow))]);
    expect(voided.view.count).toBeNull();
  });
});

describe("F11, a ranking", () => {
  const ask: PotAsk = {
    ...{ format: Format.Ranking, answerCount: 6, deadlineAt: DEADLINE, orderDesc: false },
    subjects: prices(3),
  };

  test("the six orders are named in lexicographic order; the changes are served once the Cake is resolved", async () => {
    const records = [
      step(
        0,
        P.recorded(
          CAKE,
          1n,
          0,
          [100n, 100n, 100n].map((v, i) => rec(i, v, OPENS)),
        ),
      ),
      step(
        1,
        P.recorded(
          CAKE,
          2n,
          1,
          [103n, 110n, 90n].map((v, i) => rec(i, v, DEADLINE)),
        ),
      ),
    ];
    const body = await route(ask, [...records, step(2, P.resolvedCake(CAKE, 3n, 0b000100))]);
    expect(body.names.answers.map((a: { kind: string; order: number[] }) => [a.kind, a.order])).toEqual([
      ["order", [0, 1, 2]],
      ["order", [0, 2, 1]],
      ["order", [1, 0, 2]],
      ["order", [1, 2, 0]],
      ["order", [2, 0, 1]],
      ["order", [2, 1, 0]],
    ]);
    expect(body.view.order).toBe("highest_first");
    expect(body.view.orders).toEqual([
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ]);
    expect(body.view.subjects.map((s: { change_bps: string }) => s.change_bps)).toEqual(["300", "1000", "-1000"]);
    expect(body.result.winners).toEqual([2]); // [1, 0, 2]: the biggest change first
    const before = await route(ask, records);
    expect(before.view.subjects.map((s: { change_bps: unknown }) => s.change_bps)).toEqual([null, null, null]);
  });
});
