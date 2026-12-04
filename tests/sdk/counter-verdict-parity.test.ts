/**
 * Purpose: the results of a Cake on counters in the SDK against the binary (QUESTION-FORMATS-SPEC 1.0.6 sections 3.2, 3.4, 6.3, 6.4, 6.7 and 6.11; Sprint 54's
 *          questions 56, 67, 81 and 100, mirrored in Sprint 55): `newFormatVerdict` (read/math/pot-verdicts-counters.ts) from the Cake's own bytes, read at
 *          each step, against what `cake_resolve` then writes: not yet before the measures are recorded, the winners of a duel (YES 1, NO 2, a tie NO,
 *          `order_desc` flipping it), of F4 (the greatest growth, every tie, "none grew" the last answer when no pool grew), of F11 (every order the
 *          growths allow), F7's measured value, a counter that fell (`UnreadableAccount`), and a measure nobody recorded inside the grace
 *          (`MissedWindow`). Needs the SBF build. Filter: `bun test tests/ -t "counter results in the SDK"`.
 * Version: 0.1.0
 * Sprint:  55 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address } from "@solana/kit";

import * as R from "@brot/sdk/read";

import { cakeRecordIx, cakeResolveIx, later, openCake } from "../brot/questions-cake-flow";
import { CakeState, Format as KitFormat, onGrid, Source, type CakeAsk } from "../brot/questions-cake-kit";
import { readCake } from "../brot/questions-cake-read";
import { addresses, counterWorld, OPERATORS, setDamm, WSOL } from "../brot/questions-counters-kit";
import { ask, openPot, PotFormat, potWorld, readPot, ZERO } from "../brot/questions-pot-kit";
import { expectOk, now, send, setTime, type World } from "../brot/setup";
import { raw } from "./pot-open-both";

const WEEK = 7n * 86_400n;
const FORMATS = (1 << PotFormat.MultipleChoice) | (1 << PotFormat.Ranking) | (1 << PotFormat.Guess);
const BASE = 1_000n;

const chain = (w: World) => {
  const c = w.client.svm.getClock();
  return { unixTimestamp: c.unixTimestamp, slot: c.slot, epoch: c.epoch };
};
const sdkVerdict = (w: World, cake: Address) => R.newFormatVerdict(R.viewCake(raw(w, cake)!), chain(w));

/** What the program wrote when it resolved the Cake: the winners' mask, or the void's reason. */
function stored(w: World, cake: Address) {
  const c = readCake(w, cake);
  return c.state === CakeState.Void
    ? ({ kind: "Void", reason: c.void_reason } as const)
    : ({ kind: "Winners", mask: c.winners } as const);
}

/** `n` DAMM v2 pools counting `BASE` in field 0, the Cake's baselines. */
async function pools(w: World, n: number) {
  const made = await addresses(n);
  for (const p of made) setDamm(w, p, { lpA: BASE });
  return made;
}
const grow = (w: World, made: Address[], by: bigint[]) => made.forEach((p, i) => setDamm(w, p, { lpA: BASE + by[i]! }));

describe("counter results in the SDK: a duel (question 56)", () => {
  const rows: [string, bigint[], number, number][] = [
    ["A grows more: YES", [500n, 100n], 0, 1],
    ["B grows more: NO", [100n, 500n], 0, 2],
    ["a tie is NO", [300n, 300n], 0, 2],
    ["order_desc 1, the lower growth wins: A lower is YES", [100n, 500n], 1, 1],
    ["order_desc 1, a tie is NO", [300n, 300n], 1, 2],
  ];
  for (const [name, by, orderDesc, mask] of rows)
    test(name, async () => {
      const w = await counterWorld();
      const made = await pools(w, 2);
      const a: CakeAsk = {
        format: KitFormat.Duel,
        subjects: made.map((pool, i) => ({ source: Source.DammV2Fees, field: 0, group: i, pool })),
        deadlineAt: onGrid(now(w.client) + WEEK),
        mint: WSOL,
        operators: OPERATORS,
        orderDesc,
      };
      const o = await openCake(w, a, "house");
      expectOk(o.sent);
      expect(sdkVerdict(w, o.cake)).toEqual({ kind: "NotYet" });
      later(w, a.deadlineAt + 10n - now(w.client));
      expect(sdkVerdict(w, o.cake)).toEqual({ kind: "NotYet" });
      grow(w, made, by);
      expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, made)]));
      expect(sdkVerdict(w, o.cake)).toEqual({ kind: "Winners", mask });
      expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
      expect(stored(w, o.cake)).toEqual({ kind: "Winners", mask });
    });

  test("a counter that fell voids UnreadableAccount; nobody recorded inside the grace is MissedWindow", async () => {
    for (const record of [true, false]) {
      const w = await counterWorld();
      const made = await pools(w, 2);
      const a: CakeAsk = {
        format: KitFormat.Duel,
        subjects: made.map((pool, i) => ({ source: Source.DammV2Fees, field: 0, group: i, pool })),
        deadlineAt: onGrid(now(w.client) + WEEK),
        mint: WSOL,
        operators: OPERATORS,
      };
      const o = await openCake(w, a, "house");
      expectOk(o.sent);
      later(w, a.deadlineAt + 10n - now(w.client));
      if (record) {
        grow(w, made, [-1n, 5n]);
        expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, made)]));
      } else later(w, 400n);
      const want = {
        kind: "Void" as const,
        reason: record ? R.VoidReason.UnreadableAccount : R.VoidReason.MissedWindow,
      };
      expect(sdkVerdict(w, o.cake)).toEqual(want);
      expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
      expect(stored(w, o.cake)).toEqual(want);
    }
  });
});

/** The house's pot on `n` pools, the measures recorded at `by`, then the clock's verdict and the program's. */
async function pot(format: number, n: number, by: bigint[], over: { orderDesc?: number; record?: boolean } = {}) {
  const w = await potWorld({ formats: FORMATS });
  const made = await pools(w, n);
  const operator = (await generateKeyPairSigner()).address;
  const a = ask(w, {
    format,
    answerCount: format === PotFormat.Ranking ? 6 : format === PotFormat.Guess ? 0 : n + 1,
    operators: [operator, ZERO],
    counters: made.map((pool) => ({ pool })),
    ...(format === PotFormat.Guess ? { values: [0n, 1_000n, 10n] } : {}),
    ...(over.orderDesc ? { orderDesc: over.orderDesc } : {}),
  });
  const at = await openPot(w, a, "house", { extra: made });
  expectOk(at.sent);
  setTime(w.client, BigInt(readPot(w, at.pot).deadline_at) + 30n);
  grow(w, made, by);
  if (over.record !== false) {
    const mask = (1 << n) - 1;
    expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 1, mask, made)]));
  }
  return { w, at, made };
}
const resolveIt = async (r: Awaited<ReturnType<typeof pot>>) => {
  expectOk(await send(r.w, [cakeResolveIx(r.at.cake, r.at.pot)]));
  return stored(r.w, r.at.cake);
};

describe("counter results in the SDK: F4, F11 and F7 on pools (questions 67, 100 and 81)", () => {
  const f4: [string, bigint[], number][] = [
    ["the greatest growth wins", [5n, 9n, 2n, 4n], 0b0010],
    ["a tie at the greatest: both win", [9n, 9n, 2n, 4n], 0b0011],
    ["no pool grew: the last answer, none grew", [0n, 0n, 0n, 0n], 0b10000],
  ];
  for (const [name, by, mask] of f4)
    test(`F4: ${name}`, async () => {
      const r = await pot(PotFormat.MultipleChoice, 4, by);
      expect(sdkVerdict(r.w, r.at.cake)).toEqual({ kind: "Winners", mask });
      expect(await resolveIt(r)).toEqual({ kind: "Winners", mask });
    });

  test("F4: a pool that fell voids UnreadableAccount, both sides", async () => {
    const r = await pot(PotFormat.MultipleChoice, 3, [5n, -3n, 1n]);
    const want = { kind: "Void" as const, reason: R.VoidReason.UnreadableAccount };
    expect(sdkVerdict(r.w, r.at.cake)).toEqual(want);
    expect(await resolveIt(r)).toEqual(want);
  });

  for (const [orderDesc, by] of [
    [0, [5n, 9n, 5n]],
    [1, [5n, 9n, 5n]],
    [0, [3n, 2n, 1n]],
  ] as const)
    test(`F11: growths ${by.join(", ")}, order_desc ${orderDesc}: every order the growths allow wins`, async () => {
      const r = await pot(PotFormat.Ranking, 3, [...by], { orderDesc });
      const v = sdkVerdict(r.w, r.at.cake);
      expect(v?.kind).toBe("Winners");
      expect(await resolveIt(r)).toEqual(v as never);
    });

  test("F7: the measured value is the pool's growth, and the program stores it", async () => {
    const r = await pot(PotFormat.Guess, 1, [335n]);
    expect(sdkVerdict(r.w, r.at.cake)).toEqual({ kind: "Winners", mask: 1 });
    const cake = R.viewCake(raw(r.w, r.at.cake)!);
    expect(R.counterMeasuredOf(cake)).toBe(335n);
    await resolveIt(r);
    expect(BigInt(readCake(r.w, r.at.cake).measured)).toBe(335n);
  });

  test("a measure not recorded: not yet inside the grace, MissedWindow after it", async () => {
    const r = await pot(PotFormat.MultipleChoice, 3, [1n, 2n, 3n], { record: false });
    expect(sdkVerdict(r.w, r.at.cake)).toEqual({ kind: "NotYet" });
    setTime(r.w.client, BigInt(readPot(r.w, r.at.pot).deadline_at) + 400n);
    const want = { kind: "Void" as const, reason: R.VoidReason.MissedWindow };
    expect(sdkVerdict(r.w, r.at.cake)).toEqual(want);
    expect(await resolveIt(r)).toEqual(want);
  });
});
