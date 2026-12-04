/**
 * Purpose: the house's pots on DBC curves' graduation stamps (QUESTION-FORMATS-SPEC 6.4, 7.9; questions 68, 87, 91 and 95), SOL and USDC, on
 *          the captured MAINNET pool `dbc-pool-stage0` written at fresh addresses (a curve on its way) and, once a curve "graduates",
 *          rewritten with its stage and its `finish_curve_timestamp` (offsets 308 and 344, as Meteora's swap writes them; the program is
 *          not on an offline surfnet). Bakers join before any stamp; the keeper records each stamp (`cake_record`, what 2), the pot
 *          resolves, is reviewed and paid to the unit. `68` which of five curves graduates first (F4: the earliest stamp wins, the last
 *          answer is none), `87` a race of two (F8: the earliest stamp closes the book one review window later), `91` the period a curve
 *          graduates in (F9) and `95` how many of four graduate (F10). 92 (how long a curve takes) is NOT BUILT (spec 7.9).
 * Version: 0.1.0
 * Sprint:  56 (lane qp, fix round)
 */
import { generateKeyPairSigner, type Address } from "@solana/kit";

import { Format, SubjectSource, type PotAsk } from "@brot/sdk/read";

import { expectOk } from "../../validator/rpc";
import { addresses } from "./counter-pools";
import { joinPot, newBaker, openPot, readPotCake, recordPot, resolvePot, unitOf, type PotRef } from "./pot-flow";
import { putFixture } from "./pools";
import { finish, potStart, weekAhead } from "./q-pot";
import type { Scenario } from "./scenarios";
import { advance, houseKindsOn, nowOf, switchOn, type QWorld } from "./world";

const HOUSE = 32;
const DAY = 86_400n;
const AT = { migrationProgress: 308, finishCurveTimestamp: 344 };
const onGrid = (at: bigint, grid = 300n) => at - (((at % grid) + grid) % grid);

/** The captured stage-0 pool at `at`, a curve on its way, or (with a stamp) one that completed at `stamp`. */
const curve = (w: QWorld, at: Address, stamp?: bigint) =>
  putFixture(w, "dbc-pool-stage0", {
    at,
    mutate: (_d, view) => {
      if (stamp === undefined) return;
      view.setUint8(AT.migrationProgress, 1);
      view.setBigUint64(AT.finishCurveTimestamp, stamp, true);
    },
  });

type Shape = {
  format: Format;
  curves: number;
  answers: number;
  values?: bigint[] | ((t: bigint) => bigint[]);
  deadline?: (t: bigint) => bigint;
  joins: number[];
  /** The curves that graduate, each at its seconds after the start. */
  stamps: Record<number, bigint>;
  winners: number;
  /** A race's book stays open one review window after the first stamp. */
  book?: boolean;
  /** Seconds past the deadline a pot with curves left unrecorded waits (the grace) before it resolves. */
  grace?: bigint;
};

const dbcPot =
  (q: string, o: Shape): Scenario =>
  async (w, usdc) => {
    const cx = await potStart(w, usdc, [o.format], [SubjectSource.DbcGraduation]);
    await switchOn(w, "the house", { features: HOUSE });
    await houseKindsOn(w, [19]);
    const list = await addresses(o.curves);
    for (const at of list) await curve(w, at);
    const t = await nowOf(w);
    const operator = (await generateKeyPairSigner()).address;
    const ask: PotAsk = {
      format: o.format,
      answerCount: o.answers,
      subjects: list.map((account) => ({ source: SubjectSource.DbcGraduation, field: 0, account })),
      deadlineAt: o.deadline ? onGrid(o.deadline(t)) : await weekAhead(w),
      values: typeof o.values === "function" ? o.values(t) : o.values,
    };
    const p: PotRef = await openPot(cx, ask, `question ${q}`, { house: true, operators: [operator] });
    const unit = unitOf(cx);
    for (const [i, answer] of o.joins.entries())
      expectOk(await joinPot(cx, await newBaker(cx, p), p, answer, BigInt(i + 1) * unit), `join ${answer}`);
    const order = Object.entries(o.stamps)
      .map(([k, s]) => [Number(k), t + s] as const)
      .sort((a, b) => Number(a[1] - b[1]));
    for (const [k, at] of order) {
      await advance(w, at + 100n - (await nowOf(w)));
      await curve(w, list[k]!, at);
      expectOk(
        await recordPot(cx, p, "stamp", { subjects: [k], proofs: [list[k]!] }),
        `question ${q}: the stamp of ${k}`,
      );
    }
    if (o.book) await advance(w, (await readPotCake(cx, p.cake)).bookClosesAt - (await nowOf(w)));
    else if (o.grace !== undefined) await advance(w, ask.deadlineAt + o.grace - (await nowOf(w)));
    await resolvePot(cx, p);
    return finish(cx, p, o.winners, usdc ? "window" : "confirm");
  };

export const dbcRuns: Record<string, Scenario> = {
  "68": dbcPot("68", {
    ...{ format: Format.MultipleChoice, curves: 5, answers: 6, joins: [0, 2, 5], winners: 0b000100 },
    ...{ stamps: { 2: 100n, 1: 3_000n }, grace: 90_000n },
  }),
  "87": dbcPot("87", {
    ...{ format: Format.Race, curves: 2, answers: 3, joins: [0, 1, 2], winners: 0b010, book: true },
    stamps: { 1: 600n },
  }),
  "91": dbcPot("91", {
    ...{ format: Format.When, curves: 1, answers: 4, joins: [0, 1], winners: 0b0001 },
    ...{ values: (t: bigint) => [t + 2n * DAY, t + 4n * DAY], deadline: (t) => t + 5n * DAY },
    stamps: { 0: DAY },
  }),
  "95": dbcPot("95", {
    ...{ format: Format.HowMany, curves: 4, answers: 3, values: [1n, 3n], joins: [0, 1, 2], winners: 0b010 },
    ...{ stamps: { 0: 600n, 2: 700n }, grace: DAY + 1n },
  }),
};
