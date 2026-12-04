/**
 * Purpose: the counter demonstrations on the surfnet (QUESTION-FORMATS-SPEC 3.2, 6.3, 6.4, 6.7, 6.11 and 7.9), in SOL and USDC: the HOUSE opens
 *          a Cake on DAMM v2 pools' fee counters (the captured MAINNET pool `damm-sol-usdc`, written at fresh addresses with a counter
 *          each; the program is not on an offline surfnet), one operator key named and barred from every join, every baseline read at
 *          birth, every measure recorded together inside the 300 s grace after the deadline (`buildCounterRecord`), resolved, reviewed
 *          and paid to the unit. `56` a duel of two pools (a campaign, kind 19; stands for 56, 62 and the vault duel 61), `67` which of
 *          four pools grew most (F4; stands for 70 and 96), `100` the order of three (F11), `81` a guess of one pool's growth (F7;
 *          stands for 73, whose ranges and guess share the counter record). The LiteSVM references are questions-counters.test.ts and
 *          questions-counters-pots.test.ts.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part B)
 */
import { generateKeyPairSigner, getAddressEncoder, type Address } from "@solana/kit";

import { Format, Outcome, Status, SubjectSource, type PotAsk } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { expectOk, send } from "../../validator/rpc";
import { newCx, readCampaign, record, tallyAndFinalize, twoBakers, type Cx } from "./campaign-flow";
import { payAll } from "./campaign-pay";
import { openCakeCampaign, resolveCake } from "./cake-flow";
import { joinPot, newBaker, openPot, readPot, resolvePot, review, unitOf } from "./pot-flow";
import { payPot } from "./pot-pay";
import { putFixture } from "./pools";
import { firstPass, countAgain } from "./q-guess-special";
import { finish, potStart, weekAhead } from "./q-pot";
import type { Scenario } from "./scenarios";
import { advance, check, houseKindsOn, nowOf, switchOn, type QWorld } from "./world";

const HOUSE = 32;
const WSOL = "So11111111111111111111111111111111111111112" as Address;
const FORMATS = [Format.MultipleChoice, Format.Ranking, Format.Guess, Format.Duel];

/** `n` fresh addresses in ascending byte order, the order a canonical question names its subjects. */
const addresses = async (n: number) =>
  (await Promise.all(Array.from({ length: n }, async () => (await generateKeyPairSigner()).address))).sort((a, b) =>
    Buffer.compare(Buffer.from(getAddressEncoder().encode(a)), Buffer.from(getAddressEncoder().encode(b))),
  );

/** A DAMM v2 pool at `at`: the captured mainnet pool with `total_lp_a_fee` (a u128 at 568) set to `value`. */
const damm = (w: QWorld, at: Address, value: bigint) =>
  putFixture(w, "damm-sol-usdc", {
    at,
    mutate: (_d, view) => {
      view.setBigUint64(568, value & 0xffff_ffff_ffff_ffffn, true);
      view.setBigUint64(576, value >> 64n, true);
    },
  });

async function start(w: QWorld, usdc: boolean) {
  const cx = await potStart(w, usdc, FORMATS, [SubjectSource.DammV2Fees]);
  await switchOn(w, "the house", { features: HOUSE });
  await houseKindsOn(w, [19]);
  return cx;
}

/** The measure of every pool together, 30 s past the deadline (inside the grace), by the keeper's wallet. */
async function measure(cx: Cx, owner: Address, pot: boolean, pools: Address[], growth: bigint[], deadlineAt: bigint) {
  await advance(cx.w, deadlineAt + 30n - (await nowOf(cx.w)));
  for (const [i, pool] of pools.entries()) await damm(cx.w, pool, 1_000n + growth[i]!);
  const ix = await B.buildCounterRecord({ owner, pot, pools });
  expectOk(await send(cx.w.rpc, cx.keeper, [ix]), "the counters' measure");
}

/** The house's pot of `format` on `n` pools (a counter of 1,000 each at birth), `answers` answers, its joins and its measure. */
async function counterPot(
  w: QWorld,
  usdc: boolean,
  o: { format: Format; n: number; answers: number; joins: number[]; growth: bigint[]; values?: bigint[] },
) {
  const cx = await start(w, usdc);
  const pools = await addresses(o.n);
  for (const pool of pools) await damm(w, pool, 1_000n);
  const operator = (await generateKeyPairSigner()).address;
  const ask: PotAsk = {
    format: o.format,
    answerCount: o.answers,
    subjects: pools.map((account) => ({ source: SubjectSource.DammV2Fees, field: 0, account })),
    deadlineAt: await weekAhead(w),
    values: o.values,
  };
  const p = await openPot(cx, ask, `counters, format ${o.format}`, { house: true, operators: [operator] });
  const unit = unitOf(cx);
  const bakers = [];
  for (const [i, answer] of o.joins.entries()) {
    const baker = await newBaker(cx, p);
    const guess = o.format === Format.Guess;
    const amount = BigInt(i + 1) * unit;
    expectOk(
      await joinPot(cx, baker, p, guess ? 0 : answer, amount, guess ? { guess: BigInt(answer) } : {}),
      `join ${answer}`,
    );
    bakers.push(baker);
  }
  await measure(cx, p.pot, true, pools, o.growth, ask.deadlineAt);
  return { cx, p, bakers };
}

async function q67(w: QWorld, usdc: boolean) {
  const { cx, p } = await counterPot(w, usdc, {
    format: Format.MultipleChoice,
    n: 4,
    answers: 5,
    joins: [0, 1, 2, 3],
    growth: [5n, 50n, 20n, 0n],
  });
  await resolvePot(cx, p);
  return finish(cx, p, 0b00010, usdc ? "window" : "confirm");
}

async function q100(w: QWorld, usdc: boolean) {
  const { cx, p } = await counterPot(w, usdc, {
    format: Format.Ranking,
    n: 3,
    answers: 6,
    joins: [0, 3, 3, 5],
    growth: [10n, 30n, 20n],
  });
  await resolvePot(cx, p);
  return finish(cx, p, 0b001000, usdc ? "window" : "confirm");
}

/** Question 81: guesses of one pool's growth on a grid of 0 to 200; the growth is 100. */
async function q81(w: QWorld, usdc: boolean) {
  const guesses = [95, 98, 100, 100, 103, 120];
  const { cx, p, bakers } = await counterPot(w, usdc, {
    format: Format.Guess,
    n: 1,
    answers: 0,
    joins: guesses,
    growth: [100n],
    values: [0n, 200n, 1n],
  });
  await resolvePot(cx, p, 0n);
  await review(cx, p, "confirm");
  await firstPass(cx, p, bakers);
  let passes = 0;
  while ((await readPot(cx, p.pot)).guessState === 2) {
    expectOk(
      await send(w.rpc, cx.keeper, [await B.buildPotGuessRecount({ pot: p.pot, radius: 0n })]),
      "pot_guess_recount",
    );
    await countAgain(cx, p, bakers);
    if (++passes > 12) throw new Error("the recount never ended");
  }
  const pot = await readPot(cx, p.pot);
  check(pot.guessState === 3, "question 81: the radius is confirmed");
  const paid = await payPot(cx, p);
  return `radius ${pot.guess.radiusConfirmed} after ${passes + 1} passes; ${paid.parties} wallets paid as owed`;
}

/** Question 56: the house's duel of two pools (A grows 50, B 20: A grows more, YES). */
async function q56(w: QWorld, usdc: boolean) {
  const cx = await newCx(w, usdc);
  await switchOn(w, "kind 19, the duel and the counter source", {
    ...{ features: (usdc ? 256 : 0) | HOUSE, kinds: [19], formats: [Format.Duel], sources: [SubjectSource.DammV2Fees] },
  });
  await houseKindsOn(w, [19]);
  const [a, b] = await addresses(2);
  await damm(w, a!, 1_000n);
  await damm(w, b!, 2_000n);
  const deadlineAt = await weekAhead(w);
  const operator = (await generateKeyPairSigner()).address;
  const subject = (pool: Address, group: number) => ({ source: SubjectSource.DammV2Fees, field: 0, group, pool });
  const q = { format: Format.Duel, subjects: [subject(a!, 0), subject(b!, 1)], deadlineAt, mint: WSOL };
  const opening = await openCakeCampaign(cx, q, "question 56", { house: true, operators: [operator] });
  expectOk(await opening.send(), "question 56: the house's opening");
  const bakers = await twoBakers(cx, opening.campaign, opening.cake);
  record(cx, "question 56", opening.campaign, [opening.creator.address, ...bakers.map((x) => x.address)]);
  await advance(w, deadlineAt + 30n - (await nowOf(w)));
  await damm(w, a!, 1_050n);
  await damm(w, b!, 2_020n);
  expectOk(
    await send(w.rpc, cx.keeper, [await B.buildCounterRecord({ owner: opening.campaign, pools: [a!, b!] })]),
    "question 56: the measures",
  );
  const cake = await resolveCake(cx, opening.campaign, opening.cake);
  check(cake.winners === 1, "question 56: A grew more, YES");
  const c = await readCampaign(cx, opening.campaign);
  check(c.status === Status.InReview && c.outcome === Outcome.Yes, "question 56: YES, in review");
  await tallyAndFinalize(cx);
  const paid = await payAll(cx);
  return `A +50 over B +20, YES; ${paid.parties} wallets paid as owed`;
}

export const counterRuns: Record<string, Scenario> = { "56": q56, "67": q67, "81": q81, "100": q100 };
