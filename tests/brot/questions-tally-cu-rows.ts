/**
 * Purpose: the worlds of the tally pages the Sprint 54 reviews measured beyond the lane's first rows (the fix round, item 8): today's
 *          `TallyLateJoins` with `n` joins of one baker on one page (the like-for-like unit of the shared page's lines), the shared
 *          page with every join past the knee with Turbo (by the lapse), the guess's counting page with a last entry of `joins`
 *          joins on a price or on a counter whose growth passes an `i64` (question 81, `Distance::Wide`). Each returns the world and
 *          the one instruction to send. Needs the SBF build.
 * Version: 0.1.0
 * Sprint:  54 (the fix round)
 */
import { getAddressEncoder, getProgramDerivedAddress, type Address, type Instruction } from "@solana/kit";

import { injectEntry, injectReviewed } from "./campaigns";
import { initConfig, newId } from "./flows";
import * as S from "./instructions-settlement";
import { encode, layoutSize } from "./layouts";
import * as P from "./program";
import { cakeResolveIx } from "./questions-cake-flow";
import { opened as counterGuess, resolved as counterResolved } from "./questions-counters-guess-kit";
import { COUNTING_BRANCHES } from "./questions-guess-cu-rows";
import { entriesOfGuess, guessOpened, resolveGuess } from "./questions-guess-kit";
import { joinPot, recordAll } from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot } from "./questions-pot-kit";
import { entriesOf, potTallyIx } from "./questions-pot-settle-kit";
import { createWorld, expectOk, fundedWallet, now, send, setTime, type World } from "./setup";
import { JOIN } from "./structs";

type Made = { w: World; ix: Instruction };
const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
const TO = [(FROM[0]! * 98n) / 100n, (FROM[1]! * 110n) / 100n, (FROM[2]! * 98n) / 100n];

/** Today's `TallyLateJoins` with `n` joins of one baker on one page (`slot-matrix-fixtures.ts`'s fixture, widened to `n`). */
export async function todaysTally(n: number): Promise<Made> {
  const w = await createWorld();
  await initConfig(w);
  const baker = await fundedWallet(w);
  const t = now(w.client);
  const { campaign } = await injectReviewed(
    w.client,
    {
      id: newId(),
      kind: P.ReaderKind.PriceTouch,
      metric: (await fundedWallet(w)).address,
      target: 1n,
      creator: (await fundedWallet(w)).address,
      opensAt: t - P.DAY,
      entriesCloseAt: t + P.DAY,
      deadlineAt: t + 2n * P.DAY,
      poolYes: P.SOL * BigInt(n),
      poolNo: 0n,
      extra: { publish_time: t - 61n, entries_untallied: 1 },
    },
    P.Outcome.Yes,
    t + P.HOUR * 6n,
  );
  const entry = await injectEntry(w.client, {
    campaign,
    baker: baker.address,
    amountYes: P.SOL * BigInt(n),
    joinCount: n,
  });
  const joins: Address[] = [];
  for (let i = 0; i < n; i++) {
    const index = new Uint8Array(4);
    new DataView(index.buffer).setUint32(0, i, true);
    const seeds = [
      new TextEncoder().encode("join"),
      getAddressEncoder().encode(campaign),
      getAddressEncoder().encode(baker.address),
      index,
    ];
    const [, bump] = await getProgramDerivedAddress({ programAddress: P.PROGRAM_ID, seeds });
    const join = await P.joinPda(campaign, baker.address, i);
    const data = encode(JOIN, {
      tag: 5,
      version: P.LAYOUT_VERSION.Join,
      bump,
      side: 0,
      campaign,
      baker: baker.address,
      index: i,
      joined_at: t - 120n,
      amount: P.SOL,
    });
    w.client.svm.setAccount({
      address: join,
      data,
      executable: false,
      lamports: w.client.svm.minimumBalanceForRentExemption(BigInt(layoutSize(JOIN))),
      programAddress: P.PROGRAM_ID,
      space: BigInt(data.length),
    } as never);
    joins.push(join);
  }
  return { w, ix: S.tallyLateJoinsIx(baker.address, campaign, entry, joins) };
}

/** The shared page of one entry with `joins` joins, EVERY join past the knee with Turbo, the pot final by the lapse. */
export async function sharedPastKnee(joins: number): Promise<Made> {
  const w = await potWorld();
  const at = await openPot(w, ask(w));
  expectOk(at.sent);
  expectOk((await recordAll(w, at, 0, FROM)).sent);
  const pot = readPot(w, at.pot);
  const [opens, close] = [BigInt(pot.opens_at), BigInt(pot.entries_close_at)];
  const unit = 10n ** 9n;
  const [early, baker] = [await fundedWallet(w, 1_000n), await fundedWallet(w, 1_000n)];
  expectOk(await joinPot(w, early, at, 0, unit));
  setTime(w.client, opens + (close - opens) / 2n + 1n);
  for (let i = 0; i < joins; i++) expectOk(await joinPot(w, baker, at, 1, unit, { turbo: unit }));
  setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
  expectOk((await recordAll(w, at, 1, TO)).sent);
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
  setTime(w.client, BigInt(readPot(w, at.pot).review_ends_at));
  const [entry] = await entriesOf(w, at, [baker.address]);
  return { w, ix: await potTallyIx(at, entry!.entry, entry!.baker, 0, joins) };
}

/** The guess's counting page on a price: the last entry of the pass has `joins` joins, each with Turbo and past the knee; the pot final by the lapse. */
export async function guessLapse(joins: number): Promise<Made> {
  const b = COUNTING_BRANCHES.find((x) => x.name.includes("all three together on a question"))!;
  const { w, at } = await guessOpened(false);
  const [opens, close] = [BigInt(readPot(w, at.pot).opens_at), BigInt(readPot(w, at.pot).entries_close_at)];
  const bakers = [];
  for (const _ of b.crowd) bakers.push(await fundedWallet(w, 1_000n));
  for (const i of [1, 2, 0]) {
    const [g, u] = b.crowd[i]!;
    if (i === 0) setTime(w.client, opens + (close - opens) / 2n + 1n);
    const guess = (i === 0 ? 99n : g) * E8;
    const amount = u * P.SOL;
    for (let j = 0; j < (i === 0 ? joins : 1); j++)
      expectOk(await joinPot(w, bakers[i]!, at, 0, amount, { guess, ...(i === 0 ? { turbo: amount } : {}) }));
  }
  expectOk(await resolveGuess(w, at, 50n * E8 + E8 / 2n, b.claim));
  setTime(w.client, BigInt(readPot(w, at.pot).review_ends_at));
  const entries = await entriesOfGuess(
    w,
    at,
    bakers.map((x) => x.address),
  );
  for (const e of entries.slice(1)) expectOk(await send(w, [await potTallyIx(at, e.entry, e.baker, 0, 1)]));
  return { w, ix: await potTallyIx(at, entries[0]!.entry, entries[0]!.baker, 0, joins) };
}

/** The counting page on a COUNTER of growth `growth` (question 81): the last entry has `joins` joins with Turbo, past the knee, final by the lapse. */
export async function counterGuessLapse(growth: bigint, joins: number): Promise<Made> {
  const crowd: [bigint, bigint][] = [
    [1_000n, 2n],
    [950n, 3n],
    [970n, 1n],
  ];
  const r = await counterGuess(false);
  expectOk(r.at.sent);
  const pot0 = readPot(r.w, r.at.pot);
  const [opens, close] = [BigInt(pot0.opens_at), BigInt(pot0.entries_close_at)];
  const bakers = [];
  for (const _ of crowd) bakers.push(await fundedWallet(r.w, 1_000n));
  for (const i of [1, 2, 0]) {
    const [g, u] = crowd[i]!;
    const amount = u * P.SOL;
    if (i === 0) setTime(r.w.client, opens + (close - opens) / 2n + 1n);
    for (let j = 0; j < (i === 0 ? joins : 1); j++)
      expectOk(await joinPot(r.w, bakers[i]!, r.at, 0, amount, { guess: g, ...(i === 0 ? { turbo: amount } : {}) }));
  }
  expectOk(await counterResolved(r, growth, growth)); // a wrong claim: the farthest distance of the grid
  setTime(r.w.client, BigInt(readPot(r.w, r.at.pot).review_ends_at));
  const entries = await entriesOfGuess(
    r.w,
    r.at,
    bakers.map((b) => b.address),
  );
  for (const e of entries.slice(1)) expectOk(await send(r.w, [await potTallyIx(r.at, e.entry, e.baker, 0, 1)]));
  return { w: r.w, ix: await potTallyIx(r.at, entries[0]!.entry, entries[0]!.baker, 0, joins) };
}
