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
import { cakeLive, readCake } from "./questions-cake-read";
import { potConfirmIx } from "./questions-pot-flow";
import {
  ask,
  CHOICE,
  FIXTURE,
  openPot,
  PotFormat,
  potWorld,
  readPot,
  readPotEntry,
  type PotAsk,
  type PotAt,
} from "./questions-pot-kit";
import { entriesOf, gone, potFinalizeIx, potTallyIx, settleAll, total } from "./questions-pot-settle-kit";
import { balance, expectError, expectOk, send, setPriceAccount, setTime, type World } from "./setup";
import { ataOf, tokenBalance } from "./usdc-kit";
import type { UsdcWorld } from "./usdc-support";

export const E8 = 100_000_000n;
export type Feed = keyof typeof FIXTURE;
/** The feeds' prices as the fixtures hold them (exponent −8): BTC US$85,212, SOL US$119.2, ETH US$1,696. */
export const LIVE: Record<Feed, bigint> = {
  ...(Object.fromEntries(Object.keys(FIXTURE).map((k) => [k, 8_521_233_806_870n])) as Record<Feed, bigint>),
  SOL: 11_921_844_516n,
  ETH: 169_584_104_951n,
};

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

/** The absolute target of a subject of the tests' races (a percent race takes +10% in bps). */
export const TARGET: Record<Feed, bigint> = {
  ...(Object.fromEntries(Object.keys(FIXTURE).map((k) => [k, 100_000n * E8])) as Record<Feed, bigint>),
  SOL: 140n * E8,
  ETH: 2_000n * E8,
};

/** A race on `feeds` (in ascending feed id: WBTC, BTC, SOL, ETH) opened by a wallet, the live accounts fresh. */
export async function openRaceOf(feeds: readonly Feed[], o: { usdc?: boolean; percent?: boolean } = {}) {
  const w = await potWorld({ formats: (1 << 2) | (1 << PotFormat.Race) });
  const live = await installLive(w, feeds);
  const targets = feeds.map((f) => (o.percent ? 1_000n : TARGET[f]));
  const a = raceAsk(ask(w).deadlineAt, { feeds, targets, percent: o.percent, usdc: o.usdc });
  const at = await openPot(w, a, "paid", o.percent ? {} : { extra: live });
  const pot = readPot(w, at.pot);
  return { w, at, live, feeds, opens: minuteOf(pot.opens_at as bigint), deadline: pot.deadline_at as bigint };
}

/** A race on BTC and SOL (absolute targets US$100,000 and US$140, or +10% in bps) opened by a wallet, live accounts fresh. */
export const openRace = (o: { usdc?: boolean; percent?: boolean } = {}) => openRaceOf(["BTC", "SOL"], o);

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

/** The race's price subjects as its Cake holds them, by feed (empty for a race on curves). */
export function feedsOf(w: World, at: PotAt): Feed[] {
  const cake = readCake(w, at.cake);
  const names = Object.keys(FEEDS) as Feed[];
  const out: Feed[] = [];
  for (let i = 0; i < Number(cake.subject_count); i++) {
    const id = Buffer.from(cake.subjects[i].feed_id as Uint8Array).toString("hex");
    const name = names.find((n) => FEEDS[n].id === id);
    if (name) out.push(name);
  }
  return out;
}

/**
 * `cake_record` `what` 5 (Sprint 52, part B): a race's liveness of subject `i`, the first update at or after the DEADLINE as K8's proof,
 * published `gap` seconds after it (2 s by default), at `price` in `exponent`. `mask` names another subject set than `1 << i`.
 */
export async function alive(
  w: World,
  at: PotAt,
  i: number,
  feed: Feed,
  o: { gap?: bigint; price?: bigint; exponent?: number; mask?: number; at?: bigint } = {},
) {
  const deadline = readPot(w, at.pot).deadline_at as bigint;
  const [proof] = await proofsAt(w, deadline, [[FIXTURE[feed], o.price ?? LIVE[feed]]], o.gap ?? 2n, o.exponent);
  return send(w, [cakeRecordIx(at.cake, at.pot, 5, o.mask ?? 1 << i, [proof!], o.at ?? 0n)]);
}

/** Every price subject of the race not yet recorded proven alive at its deadline (the clock moves to 10 s past it when it is still before it). */
export async function aliveAll(w: World, at: PotAt) {
  const deadline = readPot(w, at.pot).deadline_at as bigint;
  if (w.client.svm.getClock().unixTimestamp < deadline) clockAt(w, deadline + 10n);
  const feeds = feedsOf(w, at);
  const made = cakeLive(w, at.cake).made;
  for (let i = 0; i < feeds.length; i++) if (!(made & (1 << i))) expectOk(await alive(w, at, i, feeds[i]!));
}

/**
 * The clock at the book's close, and `cake_resolve`. A race with no touch on Pyth prices pays "none" only with every subject proven alive
 * at the deadline (Sprint 52): the liveness records are made first.
 */
export async function resolveAtClose(w: World, at: PotAt) {
  const held = book(w, at);
  if (held.info === 0n && held.cake.format === PotFormat.Race) await aliveAll(w, at);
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
 * No team act: every join is tallied, `pot_finalize` is refused one second before the review window ends (`PotNotFinal`) and
 * taken at its end (a race decided early is paid before its deadline: the caller reads the clock).
 */
export async function finalizeByLapse(w: UsdcWorld, at: PotAt, bakers: Address[]) {
  const ends = readPot(w, at.pot).review_ends_at as bigint;
  setTime(w.client, ends - 1n);
  expectError(await send(w, [await potFinalizeIx(at)]), "PotNotFinal");
  // The lapse made the question final: now its joins are tallied, and the snapshot is taken.
  setTime(w.client, ends);
  for (const e of await entriesOf(w, at, bakers)) {
    const count = Number(readPotEntry(w, e.entry).join_count);
    expectOk(await send(w, [await potTallyIx(at, e.entry, e.baker, 0, count)]));
  }
  expectOk(await send(w, [await potFinalizeIx(at)]));
}

/** What a wallet holds in the pot's currency (SOL, or USDC in its token account), whether or not the pot still exists. */
export const purse = async (w: UsdcWorld, usdc: boolean, wallet: Address) =>
  usdc ? tokenBalance(w, await ataOf(wallet, w.mint)) : balance(w, wallet);

/**
 * A pot from its resolution to its close: the team confirms, every entry is tallied, finalized and settled, and the
 * wallets, the pot's accounts and the fee vault hold what they held in all (every unit at a named payee).
 */
export async function closeOut(
  w: UsdcWorld,
  at: PotAt,
  bakers: KeyPairSigner[],
  usdc: boolean,
  o: { lapse?: boolean } = {},
) {
  const payer = readPot(w, at.pot).payer as Address;
  const people = bakers.map((b) => b.address);
  const wallets = [...new Set([payer, w.creator.address, ...people])];
  const held = [at.pot, at.vault, at.cake, at.question];
  for (const e of await entriesOf(w, at, people)) {
    held.push(e.entry);
    for (let j = 0; j < Number(readPotEntry(w, e.entry).join_count); j++) held.push(await P.potJoinPda(e.entry, j));
  }
  if (o.lapse) await finalizeByLapse(w, at, people);
  else expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  if (usdc) held.push(at.tokenVault);
  const mid = await total(w, wallets, held, usdc);
  const inVault = usdc ? tokenBalance(w, at.tokenVault) : 0n;
  await settleAll(w, at, people, { payer, finalized: o.lapse });
  for (const a of [at.pot, at.vault, at.cake, at.question])
    if (!gone(w, a)) throw new Error("an account of the pot is left");
  const after = await total(w, wallets, [], usdc);
  if (after.sol !== mid.sol || after.units !== mid.units + inVault)
    throw new Error(`a unit moved: ${[mid.sol, mid.units, inVault, after.sol, after.units].join(" ")}`);
}
