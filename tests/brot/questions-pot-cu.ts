/**
 * Purpose: section 13's budgets for the pot (QUESTION-FORMATS-SPEC 1.0.5), each a world brought to the instruction to
 *          measure: `pot_open` (220k CU for ten subjects: this build's closed list stops at eight price subjects, the
 *          feeds Brot records, so it is measured on three prices and on eight, on every path in SOL and in USDC),
 *          `pot_join` (today's join plus 15%, in SOL and in USDC), the pot's `cake_record` and `cake_resolve` (150k and
 *          120k CU, the ten-subject lines), and one `pot_reread` page (1.2M CU, here the six proofs of three prices).
 *          scripts/measure-cu.ts prints them and ./questions-pot-cu.test.ts holds them under their lines.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review)
 */
import type { Address, Instruction } from "@solana/kit";

import { cakeRecordIx, cakeResolveIx, minuteOf } from "./questions-cake-flow";
import type { FEEDS } from "./questions-cake-kit";
import {
  choiceProofs,
  joinPot,
  potContestIx,
  potJoinIx,
  potRereadIx,
  recordAll,
  resolvePot,
} from "./questions-pot-flow";
import { ask, E8, potOpenIx, potWorld, readPot, openPot, type Path } from "./questions-pot-kit";
import { BASELINES } from "./slot-matrix-fixtures";
import { expectOk, fundedWallet, send, setTime, type World } from "./setup";
import { openUsdc, joinUsdc, USD, usdcBaker, usdcWorld } from "./usdc-support";
import * as P from "./program";

/** Eight of the nine feeds Brot records on devnet (), in ascending feed-id order: this build's most. */
export const EIGHT: (keyof typeof FEEDS)[] = ["PYTH", "USDT", "JITOSOL", "XAU", "WBTC", "BTC", "SOL", "ETH"];

/** Section 13's lines; `pot_join`'s are today's joins plus 15%, measured below by `todaysJoin`. */
export const POT_BUDGETS = {
  "pot_open (three prices, paid, SOL)": 220_000,
  "pot_open (eight prices, paid, SOL)": 220_000,
  "pot_open (eight prices, paid, USDC)": 220_000,
  "pot_open (eight prices, credit, SOL)": 220_000,
  "pot_open (eight prices, house, SOL)": 220_000,
  "pot_open (eight prices, house, USDC)": 220_000,
  "cake_record (a pot's three price proofs)": 150_000,
  "cake_resolve (a pot's three price subjects)": 120_000,
  "pot_reread (one page, six price proofs)": 1_200_000,
} as const;

type Make = () => Promise<{ w: World; ix: Instruction }>;

const opening =
  (feeds: (keyof typeof FEEDS)[], path: Path, usdc: boolean): Make =>
  async () => {
    const w = await potWorld();
    const a = ask(w, { feeds, usdc });
    return { w, ix: await potOpenIx(w, a, path) };
  };

const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
const TO = [63_000n * E8, 110n * E8, 2_940n * E8];

/** An open pot with one baker in, ready for its records. */
async function opened() {
  const w = await potWorld();
  const o = await openPot(w, ask(w));
  expectOk(o.sent);
  expectOk(await joinPot(w, await fundedWallet(w), o, 1, P.SOL));
  return { w, o };
}

export const POT_CU: Record<keyof typeof POT_BUDGETS, Make> = {
  "pot_open (three prices, paid, SOL)": opening(["BTC", "SOL", "ETH"], "paid", false),
  "pot_open (eight prices, paid, SOL)": opening(EIGHT, "paid", false),
  "pot_open (eight prices, paid, USDC)": opening(EIGHT, "paid", true),
  "pot_open (eight prices, credit, SOL)": opening(EIGHT, "credit", false),
  "pot_open (eight prices, house, SOL)": opening(EIGHT, "house", false),
  "pot_open (eight prices, house, USDC)": opening(EIGHT, "house", true),
  "cake_record (a pot's three price proofs)": async () => {
    const { w, o } = await opened();
    const t = minuteOf(readPot(w, o.pot).opens_at as bigint);
    return { w, ix: cakeRecordIx(o.cake, o.pot, 0, 0b111, await choiceProofs(w, t, FROM)) };
  },
  "cake_resolve (a pot's three price subjects)": async () => {
    const { w, o } = await opened();
    expectOk((await recordAll(w, o, 0, FROM)).sent);
    setTime(w.client, (readPot(w, o.pot).deadline_at as bigint) + 30n);
    expectOk((await recordAll(w, o, 1, TO)).sent);
    return { w, ix: cakeResolveIx(o.cake, o.pot) };
  },
  "pot_reread (one page, six price proofs)": async () => {
    const { w, o } = await opened();
    const [b0, b1, b2, m0, m1, m2] = (await resolvePot(w, o, FROM, TO)) as Address[];
    expectOk(await send(w, [await potContestIx(w.team, o.pot, 1)]));
    setTime(w.client, (readPot(w, o.pot).contest_stage_ends_at as bigint) + 1n);
    return { w, ix: await potRereadIx(o, [b0!, m0!, b1!, m1!, b2!, m2!]) };
  },
};

/**
 * How many bakers each join figure is measured over: an account address that takes more bump tries costs more CU
 * (every failed try is a derivation), so a single run differs from the next by a few thousand; the least of several is
 * the path's own cost, the same for today's join and the pot's.
 */
const RUNS = 24;
const least = (values: number[]) => Math.min(...values);

/** Today's `join_campaign` of a first-time baker, in SOL and in USDC (the pot's join lines are 115% of these). */
export async function todaysJoin(): Promise<{ sol: number; usdc: number }> {
  const sol: number[] = [];
  const usdc: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const today = await BASELINES.UserJoinCampaign!();
    const sent = await send(today.w, [today.ix]);
    if (!sent.ok) throw new Error(`today's join: ${sent.error}`);
    sol.push(Number(sent.computeUnits));
    const w = await usdcWorld();
    const campaign = await openUsdc(w);
    expectOk(campaign.sent);
    const joined = await joinUsdc(w, await usdcBaker(w), campaign.campaign, P.Side.Yes, 10n * USD);
    if (!joined.ok) throw new Error(`today's USDC join: ${joined.error}`);
    usdc.push(Number(joined.computeUnits));
  }
  return { sol: least(sol), usdc: least(usdc) };
}

/** A first join to an answer of a pot, and a later join to the same answer, in SOL or USDC: the least of `RUNS`. */
export async function potJoins(usdc: boolean) {
  const first: number[] = [];
  const later: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const w = await potWorld();
    const o = await openPot(w, ask(w, { usdc }));
    expectOk(o.sent);
    const baker = usdc ? await usdcBaker(w) : await fundedWallet(w);
    const stake = usdc ? 10n * USD : P.SOL;
    const one = await send(w, [await potJoinIx(w, baker, o, 1, stake)]);
    const two = await send(w, [await potJoinIx(w, baker, o, 1, stake)]);
    if (!one.ok || !two.ok) throw new Error("a pot join was refused");
    first.push(Number(one.computeUnits));
    later.push(Number(two.computeUnits));
  }
  return { first: least(first), later: least(later) };
}
