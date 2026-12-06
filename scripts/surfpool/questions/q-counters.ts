/**
 * Purpose: the counter demonstrations on the surfnet (QUESTION-FORMATS-SPEC 3.2, 6.3, 6.4, 6.7, 6.11 and 7.9), in SOL and USDC: the HOUSE opens
 *          a Cake on pools' or vaults' counters (the captured MAINNET DAMM v2 pool, Kamino vault and CLMM pool, written at fresh addresses
 *          with a counter each; their programs are not on an offline surfnet), one operator key named in the opening, every baseline read at
 *          birth, every measure recorded together inside the 300 s grace after the deadline (`buildCounterRecord`), resolved, reviewed
 *          and paid to the unit. `56` a duel of two DAMM v2 pools, `61` of two Kamino vaults, `62` of a DAMM v2 and a CLMM pool (a campaign, kind 19), `67` which of
 *          four pools grew most and `70` which of five vaults (F4), `100` the order of three (F11), `81` a guess of one pool's growth
 *          (F7). 73, 88, 92 and 96 on counters are NOT BUILT (QUESTION-FORMATS-SPEC 7.9). The LiteSVM references are questions-counters.test.ts and
 *          questions-counters-pots.test.ts.
 * Version: 0.1.1 (Sprint 57, lane qw: the header says what holds today)
 * Sprint:  56 (lane qp, Part B)
 *
 *          The operator: the program refuses the house opener's, the team's, the admin's and the named operator's joins on these
 *          demonstrations (`OperatorCannotJoin`) and the LiteSVM tests prove it, but NO run here tries such a join: the key is only named.
 *          TODO (Sprint 57, rule 3, lane qp, not merged when this was written): the orchestrator adds the Surfpool run that tries a
 *          refused key's join, once rule 3 (which widens the refused keys to the role keys on every path) has merged.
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
import { addresses, CLMM, DAMM, VAULT, WSOL, type Src } from "./counter-pools";
import { firstPass, countAgain } from "./q-guess-special";
import { finish, potStart, weekAhead } from "./q-pot";
import type { Scenario } from "./scenarios";
import { advance, check, houseKindsOn, nowOf, switchOn, type QWorld } from "./world";

const HOUSE = 32;
const FORMATS = [Format.MultipleChoice, Format.Ranking, Format.Guess, Format.Duel];

async function start(w: QWorld, usdc: boolean, sources: SubjectSource[]) {
  const cx = await potStart(w, usdc, FORMATS, sources);
  await switchOn(w, "the house", { features: HOUSE });
  await houseKindsOn(w, [19]);
  return cx;
}

/** The measure of every pool together, 30 s past the deadline (inside the grace), by the keeper's wallet. */
async function measure(
  cx: Cx,
  owner: Address,
  pot: boolean,
  pools: Address[],
  growth: bigint[],
  deadlineAt: bigint,
  src: Src,
) {
  await advance(cx.w, deadlineAt + 30n - (await nowOf(cx.w)));
  for (const [i, pool] of pools.entries()) await src.put(cx.w, pool, 1_000n + growth[i]!);
  const ix = await B.buildCounterRecord({ owner, pot, pools });
  expectOk(await send(cx.w.rpc, cx.keeper, [ix]), "the counters' measure");
}

/** The house's pot of `format` on `n` pools (a counter of 1,000 each at birth), `answers` answers, its joins and its measure. */
async function counterPot(
  w: QWorld,
  usdc: boolean,
  o: { format: Format; n: number; answers: number; joins: number[]; growth: bigint[]; values?: bigint[]; src?: Src },
) {
  const src = o.src ?? DAMM;
  const cx = await start(w, usdc, [src.source]);
  const pools = await addresses(o.n);
  for (const pool of pools) await src.put(w, pool, 1_000n);
  const operator = (await generateKeyPairSigner()).address;
  const ask: PotAsk = {
    format: o.format,
    answerCount: o.answers,
    subjects: pools.map((account) => ({ source: src.source, field: 0, account })),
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
  await measure(cx, p.pot, true, pools, o.growth, ask.deadlineAt, src);
  return { cx, p, bakers };
}

/** Which of four pools (67, DAMM v2) or five vaults (70, Kamino) grew most; the last answer is "none grew"; two vaults tie at the greatest. */
const which = (src: Src, n: number, growth: bigint[], winners: number) => async (w: QWorld, usdc: boolean) => {
  const { cx, p } = await counterPot(w, usdc, {
    ...{ format: Format.MultipleChoice, n, answers: n + 1, joins: Array.from({ length: n }, (_, i) => i), growth },
    src,
  });
  await resolvePot(cx, p);
  return finish(cx, p, winners, usdc ? "window" : "confirm");
};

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
  const paid = await payPot(cx, p, { outcome: "Yes", winners: 1, guess: { measured: 100n, radius: 0n } });
  return `radius ${pot.guess.radiusConfirmed} after ${passes + 1} passes; ${paid.parties} wallets paid as owed`;
}

/** The house's duel of two pools (a campaign, kind 19): A grows more than B, YES. 56 two DAMM v2 pools, 61 two Kamino vaults, 62 a DAMM v2 pool and a CLMM pool. */
const duel =
  (q: string, a: Src, b: Src, base: [bigint, bigint], after: [bigint, bigint]) => async (w: QWorld, usdc: boolean) => {
    const cx = await newCx(w, usdc);
    const sources = [a.source, b.source];
    await switchOn(w, "kind 19, the duel and the counter sources", {
      ...{ features: (usdc ? 256 : 0) | HOUSE, kinds: [19], formats: [Format.Duel], sources },
    });
    await houseKindsOn(w, [19]);
    const [pa, pb] = await addresses(2);
    await a.put(w, pa!, base[0]);
    await b.put(w, pb!, base[1]);
    const deadlineAt = await weekAhead(w);
    const operator = (await generateKeyPairSigner()).address;
    const subject = (pool: Address, src: Src, group: number) => ({ source: src.source, field: 0, group, pool });
    const question = {
      format: Format.Duel,
      subjects: [subject(pa!, a, 0), subject(pb!, b, 1)],
      deadlineAt,
      mint: WSOL,
    };
    const label = `question ${q}`;
    const opening = await openCakeCampaign(cx, question, label, { house: true, operators: [operator] });
    expectOk(await opening.send(), `${label}: the house's opening`);
    const bakers = await twoBakers(cx, opening.campaign, opening.cake);
    record(cx, label, opening.campaign, [opening.creator.address, ...bakers.map((x) => x.address)]);
    await advance(w, deadlineAt + 30n - (await nowOf(w)));
    await a.put(w, pa!, after[0]);
    await b.put(w, pb!, after[1]);
    const counters = await B.buildCounterRecord({ owner: opening.campaign, pools: [pa!, pb!] });
    expectOk(await send(w.rpc, cx.keeper, [counters]), `${label}: the measures`);
    const cake = await resolveCake(cx, opening.campaign, opening.cake);
    check(cake.winners === 1, `${label}: A grew more, YES`);
    const c = await readCampaign(cx, opening.campaign);
    check(c.status === Status.InReview && c.outcome === Outcome.Yes, `${label}: YES, in review`);
    await tallyAndFinalize(cx);
    const paid = await payAll(cx, { outcome: "Yes" });
    return `A grew more than B, YES; ${paid.parties} wallets paid as owed`;
  };

export const counterRuns: Record<string, Scenario> = {
  "56": duel("56", DAMM, DAMM, [1_000n, 2_000n], [1_050n, 2_020n]),
  "61": duel("61", VAULT, VAULT, [1_000n, 2_000n], [1_600n, 2_100n]),
  "62": duel("62", DAMM, CLMM, [1_000n, 5_000n], [1_900n, 5_300n]),
  "67": which(DAMM, 4, [5n, 50n, 20n, 0n], 0b00010),
  "70": which(VAULT, 5, [10n, 400n, 400n, 0n, 90n], 0b00110),
  "81": q81,
  "100": q100,
};
