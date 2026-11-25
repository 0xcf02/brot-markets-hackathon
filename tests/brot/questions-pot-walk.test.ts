/**
 * Purpose: the randomized walk over a pot's whole lifecycle (QUESTION-FORMATS-SPEC 1.0.5 section 15; the sprint's item
 *          4): from a seed, a bounded and reproducible run of random openings, prizes, joins at random times (several
 *          answers a wallet, Turbo), a winner, a tie, nobody right, one answer only, one automatic void (a stale feed, a
 *          house failure), a cancel, the review's end by a confirm or a lapse, tally pages in any order, settlements in
 *          any order, and the 30-day backstop with any part of the tally done. It does NOT take vouchers, house or
 *          credit pots, a contest, a team's void, an outside-cause void or wrong accounts: the tests of
 *          `questions-pot-review-*.test.ts` take those through the binary, one by one. I25 is checked after every
 *          operation (the vault holds exactly `booked_in - booked_out`: the oracle reads the program's own counters,
 *          so it restates `PotWatch`; only what Brot keeps and what the opener gets back are worked out apart), I27 (a
 *          pot finalizes and closes whatever was tallied), and at the end every account gone and the lamports and units
 *          of every wallet, account and the fee vault summed equal before and after (one sum, not a figure a payee).
 *          A failure names the seed. `BROT_WALK_SEEDS` sets the count (60 a currency by default). Needs the SBF build.
 *          Filter: `bun test tests/ -t "pot walk"`.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { describe, expect, test } from "bun:test";
import type { Instruction } from "@solana/kit";

import { cakeResolveIx, later } from "./questions-cake-flow";
import { potAddPrizeIx, potCancelIx, potConfirmIx, potJoinIx, recordAll } from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot, readPotEntry } from "./questions-pot-kit";
import {
  booksEqualVaultAfter,
  collectFeeIx,
  entriesOf,
  gone,
  potCloseIx,
  potFinalizeIx,
  potTallyIx,
  prizeIx,
  settleEntryIx,
  shareIx,
  sponsorPrizeIx,
  total,
} from "./questions-pot-settle-kit";
import { expectOk, fundedWallet, send, setTime } from "./setup";
import { USD, usdcBaker } from "./usdc-support";

const SEEDS = Number(process.env.BROT_WALK_SEEDS ?? 60);
const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];

/** mulberry32: a small seeded generator, so a failing seed replays. */
function stream(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const pick = (n: number) => Math.floor(next() * n);
  const shuffle = <T>(items: T[]) => {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = pick(i + 1);
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  };
  return { next, pick, shuffle };
}

type Walked = { ops: number; seed: number; usdc: boolean; ended: string };

async function walk(seed: number, usdc: boolean): Promise<Walked> {
  const r = stream(seed * 2 + (usdc ? 1 : 0));
  const w = await potWorld();
  const unit = usdc ? 10n * USD : 10n ** 9n;
  const baker = () => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
  const bakers = [await baker(), await baker(), await baker(), await baker()];
  const sponsors = [await baker(), await baker()];
  const wallets = [w.creator.address, ...sponsors.map((s) => s.address), ...bakers.map((b) => b.address)];
  const before = await total(w, wallets, [], usdc);
  const at = await openPot(w, ask(w, { usdc, orderDesc: r.pick(2) }));
  expectOk(at.sent);
  const accounts = [at.pot, at.vault, at.cake, at.question];
  const check = (label: string) => {
    if (!gone(w, at.pot) && !booksEqualVaultAfter(w, at)) throw new Error(`seed ${seed} ${usdc}: ${label}: I25`);
  };
  let ops = 1;
  const run = async (label: string, instruction: Instruction) => {
    expectOk(await send(w, [instruction]));
    ops++;
    check(label);
  };
  const holders: typeof sponsors = [];
  for (const s of sponsors) if (r.pick(2)) holders.push(s);
  for (const s of holders) await run("prize", await potAddPrizeIx(w, s, at, 500n));
  const creatorPrize = r.pick(3) === 0;
  if (creatorPrize) await run("creator prize", await potAddPrizeIx(w, w.creator, at, 20n));
  const cancel = r.pick(7) === 0;
  let ended = "cancel";
  if (cancel) {
    await run("cancel", await potCancelIx(w.creator, at.pot));
  } else {
    expectOk((await recordAll(w, at, 0, FROM)).sent);
    const joins = r.pick(11);
    const close = readPot(w, at.pot).entries_close_at as bigint;
    for (let i = 0; i < joins; i++) {
      const left = Number(close - 7_200n - BigInt(w.client.svm.getClock().unixTimestamp));
      if (left > 3_600) later(w, BigInt(r.pick(Math.floor(left / 3_600) + 1) * 3_600));
      const turbo = r.pick(4) === 0 ? unit : 0n;
      const amount = BigInt(1 + r.pick(5)) * unit;
      await run("join", await potJoinIx(w, bakers[r.pick(4)]!, at, r.pick(3), amount, { turbo }));
    }
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
    const kind = r.pick(10);
    const tie = r.pick(5) === 0;
    const pct = [0, 1, 2].map(() => BigInt(90 + r.pick(21)));
    if (tie) pct[1] = pct[0]!;
    const stale = kind === 0;
    const measures = FROM.map((v, i) => (v * pct[i]!) / 100n);
    expectOk((await recordAll(w, at, 1, measures, stale ? 61n : undefined)).sent);
    await run("resolve", cakeResolveIx(at.cake, at.pot));
    ended = stale ? "stale" : tie ? "tie" : "result";
    if (r.pick(2)) await run("confirm", await potConfirmIx(w.team, at.pot));
    else later(w, 12n * 3_600n + 1n);
  }
  const backstop = !cancel && r.pick(5) === 0;
  if (backstop) {
    later(w, 30n * 86_400n + 1n);
    ended = "backstop";
  }
  const keys = bakers.map((b) => b.address);
  const settle = async () => {
    const entries = await entriesOf(w, at, keys);
    type Step = [string, () => Promise<Instruction>];
    // One queue of pages a tallied entry; a page is the next index of its entry, so a queue goes in order, and the
    // queues interleave in any order.
    const queues = entries.map((e) => {
      const count = Number(readPotEntry(w, e.entry).join_count);
      const pages: Step[] = [];
      for (let from = 0; from < count;) {
        const page = Math.min(1 + r.pick(3), count - from);
        const start = from;
        pages.push(["pot_tally", () => potTallyIx(at, e.entry, e.baker, start, page)]);
        from += page;
      }
      return pages;
    });
    const ordered: Step[] = [];
    for (let live = queues.filter((q) => q.length); live.length; live = queues.filter((q) => q.length)) {
      ordered.push(live[r.pick(live.length)]!.shift()!);
    }
    const part = backstop ? r.pick(ordered.length + 1) : ordered.length;
    for (const [label, build] of ordered.slice(0, part)) await run(label, await build());
    await run("pot_finalize", await potFinalizeIx(at));
    for (const [label, build] of ordered.slice(part)) await run(label, await build());
    for (const e of r.shuffle(entries)) await run("pot_settle_entry", await settleEntryIx(w, at, e.baker, e.answer));
    await run("pot_collect_fee", await collectFeeIx(w, at));
    const pot = readPot(w, at.pot);
    const rest: [string, () => Promise<Instruction>][] = [
      ["pot_settle_prize", () => prizeIx(w, at, pot.creator)],
      ...holders.map((s): [string, () => Promise<Instruction>] => [
        "pot_settle_sponsor_prize",
        () => sponsorPrizeIx(w, at, s.address),
      ]),
    ];
    if (creatorPrize) rest.push(["pot_settle_sponsor_prize", () => sponsorPrizeIx(w, at, w.creator.address)]);
    if ((pot.snapshot.share as bigint) > 0n && pot.creator_share_settled === 0)
      rest.push(["pot_settle_creator_share", () => shareIx(w, at, pot.creator)]);
    for (const [label, build] of r.shuffle(rest)) await run(label, await build());
    await run("pot_close", await potCloseIx(w, at, w.creator.address));
  };
  if (cancel) {
    const rest: [string, () => Promise<Instruction>][] = [
      ["pot_collect_fee", () => collectFeeIx(w, at)],
      ["pot_settle_prize", () => prizeIx(w, at, w.creator.address)],
      ...holders.map((s): [string, () => Promise<Instruction>] => [
        "pot_settle_sponsor_prize",
        () => sponsorPrizeIx(w, at, s.address),
      ]),
    ];
    if (creatorPrize) rest.push(["pot_settle_sponsor_prize", () => sponsorPrizeIx(w, at, w.creator.address)]);
    for (const [label, build] of r.shuffle(rest)) await run(label, await build());
    await run("pot_close", await potCloseIx(w, at, w.creator.address));
  } else {
    await settle();
  }
  for (const account of accounts) expect(gone(w, account)).toBe(true);
  if (usdc) expect(gone(w, at.tokenVault)).toBe(true);
  expect(await total(w, wallets, accounts, usdc)).toEqual(before);
  return { ops, seed, usdc, ended };
}

describe("pot walk", () => {
  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: ${SEEDS} seeded lifecycles close to the last unit with I25 after every operation`, async () => {
      const seen: Record<string, number> = {};
      let ops = 0;
      for (let seed = 1; seed <= SEEDS; seed++) {
        const done = await walk(seed, usdc);
        ops += done.ops;
        seen[done.ended] = (seen[done.ended] ?? 0) + 1;
      }
      console.log(`pot walk ${usdc ? "USDC" : "SOL"}: ${SEEDS} seeds, ${ops} operations, ${JSON.stringify(seen)}`);
      expect(ops > SEEDS * 5).toBe(true);
    }, 600_000);
  }
});
