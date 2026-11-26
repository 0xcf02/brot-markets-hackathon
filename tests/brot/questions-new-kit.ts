/**
 * Purpose: what the LiteSVM tests of Sprint 51's four formats share (QUESTION-FORMATS-SPEC 1.0.5 sections 6.8 to 6.11): the
 *          sponsored price accounts a race's opening and joins read, a race, a count and a ranking as a test names them,
 *          the touch and the Clock crossing as `cake_record` takes them, the book's close, and a pot taken from its
 *          resolution to its close with every unit at a named payee.
 * Version: 0.1.0
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, proofsAt } from "./questions-cake-flow";
import { FEEDS, feedBytes } from "./questions-cake-kit";
import { readCake } from "./questions-cake-read";
import { potConfirmIx } from "./questions-pot-flow";
import {
  ask,
  CHOICE,
  FIXTURE,
  openPot,
  PotFormat,
  potWorld,
  readPot,
  type PotAsk,
  type PotAt,
} from "./questions-pot-kit";
import { entriesOf, gone, settleAll, total } from "./questions-pot-settle-kit";
import { expectOk, send, setPriceAccount, setTime, type World } from "./setup";
import { tokenBalance } from "./usdc-kit";
import type { UsdcWorld } from "./usdc-support";

export const E8 = 100_000_000n;
export type Feed = (typeof CHOICE)[number];
/** The feeds' prices as the fixtures hold them (exponent −8): BTC US$85,212, SOL US$119.2, ETH US$1,696. */
export const LIVE: Record<Feed, bigint> = { BTC: 8_521_233_806_870n, SOL: 11_921_844_516n, ETH: 169_584_104_951n };

/** A feed's sponsored account: SOL/USD's and BTC/USD's are the world's, ETH/USD's is made here. */
export async function sponsoredOf(feed: Feed): Promise<Address> {
  return P.sponsoredPriceAccount(feedBytes(FEEDS[feed].id));
}

/** Each feed's sponsored account written fresh at the clock (a join reads it), at `prices` or the fixture's own. */
export async function installLive(w: World, feeds: readonly Feed[], prices: Partial<Record<Feed, bigint>> = {}) {
  const clock = w.client.svm.getClock();
  const accounts: Address[] = [];
  for (const feed of feeds) {
    const at = await sponsoredOf(feed);
    setPriceAccount(w.client, at, FIXTURE[feed], {
      ...(prices[feed] === undefined ? {} : { price: prices[feed] }),
      publishTime: clock.unixTimestamp - 5n,
      postedSlot: clock.slot,
    });
    accounts.push(at);
  }
  return accounts;
}

/** A race: the subjects in ascending feed id (BTC, SOL, ETH), a target each, absolute or in bps, and its way. */
export function raceAsk(
  deadlineAt: bigint,
  o: { feeds?: readonly Feed[]; targets: bigint[]; percent?: boolean; down?: boolean[]; usdc?: boolean },
): PotAsk {
  const feeds = o.feeds ?? CHOICE;
  return {
    format: PotFormat.Race,
    feeds,
    deadlineAt,
    usdc: o.usdc,
    answerCount: feeds.length + 1,
    values: o.targets,
    marks: feeds.map((_, i) => ({ field: o.percent ? 1 : 0, direction: o.down?.[i] ? 1 : 0 })),
  };
}

/** A race on BTC and SOL (absolute targets US$100,000 and US$140, or +10% in bps) opened by a wallet, live accounts fresh. */
export async function openRace(o: { usdc?: boolean; percent?: boolean } = {}) {
  const w = await potWorld({ formats: (1 << 2) | (1 << PotFormat.Race) });
  const feeds: Feed[] = ["BTC", "SOL"];
  const live = await installLive(w, feeds);
  const targets = o.percent ? [1_000n, 1_000n] : [100_000n * E8, 140n * E8];
  const a = raceAsk(ask(w).deadlineAt, { feeds, targets, percent: o.percent, usdc: o.usdc });
  const at = await openPot(w, a, "paid", o.percent ? {} : { extra: live });
  const pot = readPot(w, at.pot);
  return { w, at, live, feeds, opens: minuteOf(pot.opens_at as bigint), deadline: pot.deadline_at as bigint };
}

/** `cake_record` `what` 3: a touch of subject `i` at `minute`, proven by `price` published `gap` seconds after it. */
export async function touch(w: World, at: PotAt, i: number, feed: Feed, minute: bigint, price: bigint, gap = 2n) {
  const [proof] = await proofsAt(w, minute, [[FIXTURE[feed], price]], gap);
  return send(w, [cakeRecordIx(at.cake, at.pot, 3, 1 << i, [proof!], minute)]);
}

/** The clock at `t` seconds. */
export const clockAt = (w: World, t: bigint) => setTime(w.client, t);

/** The Cake's book as it stands. */
export const book = (w: World, at: PotAt) => {
  const c = readCake(w, at.cake);
  return { closes: c.book_closes_at as bigint, hold: c.book_hold_secs as number, info: c.info_at as bigint, cake: c };
};

/** The clock at the book's close, and `cake_resolve`. */
export async function resolveAtClose(w: World, at: PotAt) {
  clockAt(w, book(w, at).closes);
  return send(w, [cakeResolveIx(at.cake, at.pot)]);
}

/** Records every subject's price proof at `t` (a baseline at the opening's minute, a measure at the deadline). */
export async function recordPrices(
  w: World,
  at: PotAt,
  what: 0 | 1,
  prices: bigint[],
  feeds: readonly Feed[] = CHOICE,
  gap?: bigint,
) {
  const pot = readPot(w, at.pot);
  const t = what === 0 ? minuteOf(pot.opens_at as bigint) : (pot.deadline_at as bigint);
  const proofs = await proofsAt(
    w,
    t,
    feeds.map((f, i) => [FIXTURE[f], prices[i]!] as [string, bigint]),
    gap,
  );
  return send(w, [cakeRecordIx(at.cake, at.pot, what, (1 << feeds.length) - 1, proofs)]);
}

/**
 * A pot from its resolution to its close: the team confirms, every entry is tallied, finalized and settled, and the
 * wallets, the pot's accounts and the fee vault hold what they held in all (every unit at a named payee).
 */
export async function closeOut(w: UsdcWorld, at: PotAt, bakers: KeyPairSigner[], usdc: boolean) {
  const payer = readPot(w, at.pot).payer as Address;
  const people = bakers.map((b) => b.address);
  const wallets = [...new Set([payer, w.creator.address, ...people])];
  const held = [at.pot, at.vault, at.cake, at.question];
  for (const e of await entriesOf(w, at, people)) held.push(e.entry, await P.potJoinPda(e.entry, 0));
  expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  if (usdc) held.push(at.tokenVault);
  const mid = await total(w, wallets, held, usdc);
  const inVault = usdc ? tokenBalance(w, at.tokenVault) : 0n;
  await settleAll(w, at, people, { payer });
  for (const a of [at.pot, at.vault, at.cake, at.question])
    if (!gone(w, a)) throw new Error("an account of the pot is left");
  const after = await total(w, wallets, [], usdc);
  if (after.sol !== mid.sol || after.units !== mid.units + inVault)
    throw new Error(`a unit moved: ${JSON.stringify([mid, after])}`);
}
