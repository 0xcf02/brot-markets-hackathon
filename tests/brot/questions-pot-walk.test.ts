/**
 * Purpose: the randomized walk over a pot's whole lifecycle (QUESTION-FORMATS-SPEC 1.0.5 section 15; the sprint's item 4):
 *          from a seed, a bounded and reproducible run of a paid, credit or house pot (F4 on prices), prizes (a third
 *          party's and the opener's own), joins at random times (several answers a wallet, Turbo, a voucher's principal in
 *          SOL), a winner, a tie, a stale feed (a house failure), an unreadable baseline (an outside cause), a cancel,
 *          the review's end by a confirm, the lapse, a contest nobody re-read or a team's relabel, tally pages in any
 *          order, settlements in any order with a repeat and an early close refused, and the 30-day backstop with any part
 *          of the tally done. I25 (the vault holds `booked_in - booked_out`) is checked after every operation; the end
 *          is checked per payee against `./questions-pot-walk-oracle.ts`, which works each baker's, the creator's and each
 *          sponsor's amount from the joins the walk made with the SDK's math and not from the program's books, and bounds
 *          the fee vault by what it must keep and the floors' dust. Wrong accounts are the review files' (`-review-*`).
 *          A failure names the seed. `BROT_WALK_SEEDS` sets the count (60 a currency by default). Needs the SBF build.
 *          Filter: `bun test tests/ -t "pot walk"`.
 * Version: 0.2.0 (the fix round: per-payee oracle, origins, vouchers, contests, team relabels; 0.1.0, Sprint 50)
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { describe, expect, test } from "bun:test";
import type { Address, Instruction } from "@solana/kit";

import * as P from "./program";
import { cakeResolveIx, later } from "./questions-cake-flow";
import { STAGE2 } from "./questions-pot-contested";
import {
  potAddPrizeIx,
  potCancelIx,
  potConfirmIx,
  potContestIx,
  potJoinIx,
  potVoidIx,
  potVoucherJoinIx,
  recordAll,
} from "./questions-pot-flow";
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
} from "./questions-pot-settle-kit";
import { stream } from "./questions-pot-walk-stream";
import { expected, type Join, type Played } from "./questions-pot-walk-oracle";
import { accountData, balance, expectOk, fundedWallet, now, rentFor, send, setTime } from "./setup";
import { ataOf, feeVaultTokenPda, setTokenAccount, tokenBalance } from "./usdc-kit";
import { USD, usdcBaker } from "./usdc-support";
import { load } from "./vouchers";

const SEEDS = Number(process.env.BROT_WALK_SEEDS ?? 60);
const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
type Walked = { ops: number; seed: number; usdc: boolean; ended: string };
type Step = [string, () => Promise<Instruction>];

async function walk(seed: number, usdc: boolean): Promise<Walked> {
  const r = stream(seed * 2 + (usdc ? 1 : 0));
  const w = await potWorld();
  const path = (["paid", "paid", "credit", "house"] as const)[r.pick(4)]!;
  const opener = path === "paid" ? w.creator : path === "credit" ? w.kol : w.opener;
  const unit = usdc ? 10n * USD : 10n ** 9n;
  const baker = () => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
  const bakers = [await baker(), await baker(), await baker(), await baker()];
  const sponsors = [await baker(), await baker()];
  const voucherWallet = !usdc && r.pick(4) === 0 ? w.baker : null;
  const orderDesc = r.pick(2);
  const at = await openPot(w, ask(w, { usdc, orderDesc }), path);
  const fail = (label: string) => `seed ${seed} ${usdc ? "USDC" : "SOL"} ${path}: ${label}`;
  if (!at.sent.ok) throw new Error(`${fail("open")}: ${at.sent.error}`);
  let ops = 1;
  const run = async (label: string, instruction: Instruction) => {
    const sent = await send(w, [instruction]);
    if (!sent.ok) throw new Error(`${fail(label)}: ${sent.error} ${sent.logs.slice(-6).join(" | ")}`);
    ops++;
    if (!gone(w, at.pot) && !booksEqualVaultAfter(w, at)) throw new Error(fail(`${label}: I25`));
  };
  // An opener's account takes what it pays and what comes back to it (a USDC credit or house opener may hold none yet).
  const openerAta = usdc ? await ataOf(opener.address, w.mint) : null;
  if (openerAta && !w.client.svm.getAccount(openerAta).exists)
    setTokenAccount(w.client, openerAta, w.mint, opener.address, 1_000n * USD);
  const holders = sponsors.filter(() => r.pick(2));
  for (const s of holders) await run("prize", await potAddPrizeIx(w, s, at, 500n));
  const ownPrize = r.pick(3) === 0;
  if (ownPrize) await run("own prize", await potAddPrizeIx(w, opener, at, 20n));
  const cancel = r.pick(7) === 0;
  const played: Join[] = [];
  const keys = bakers.map((b) => b.address);
  let [ended, winners, voidClass]: [string, number, Played["voidClass"]] = ["cancel", 0, null];
  if (cancel) {
    await run("cancel", await potCancelIx(opener, at.pot));
  } else {
    const baseline = r.pick(8) === 0 ? [0n, ...FROM.slice(1)] : FROM;
    expectOk((await recordAll(w, at, 0, baseline)).sent);
    const close = readPot(w, at.pot).entries_close_at as bigint;
    for (let i = r.pick(11); i > 0; i--) {
      const left = Number(close - 7_200n - BigInt(now(w.client)));
      if (left > 3_600) later(w, BigInt(r.pick(Math.floor(left / 3_600) + 1) * 3_600));
      const [who, answer, amount] = [bakers[r.pick(4)]!, r.pick(3), BigInt(1 + r.pick(5)) * unit];
      const turbo = r.pick(4) === 0 ? unit : 0n;
      // The Turbo charged is the program's own figure (a bound the join may not exceed), read as the books' change.
      const was = readPot(w, at.pot).books.turbo[answer] as bigint;
      const when = now(w.client);
      await run("join", await potJoinIx(w, who, at, answer, amount, { turbo }));
      const charged = (readPot(w, at.pot).books.turbo[answer] as bigint) - was;
      played.push({ baker: who.address, answer, amount, turbo: charged, voucher: false, at: when });
    }
    if (voucherWallet && r.pick(2)) {
      const answer = r.pick(3);
      expectOk(await load(w, w.voucherAuthority, voucherWallet.address, 2n * unit));
      played.push({
        baker: voucherWallet.address,
        answer,
        amount: 2n * unit,
        turbo: 0n,
        voucher: true,
        at: now(w.client),
      });
      await run("voucher join", await potVoucherJoinIx(w, voucherWallet, at, answer, w.voucherAuthority.address));
      keys.push(voucherWallet.address);
    }
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
    const pct = [0, 1, 2].map(() => BigInt(90 + r.pick(21)));
    if (r.pick(5) === 0) pct[1] = pct[0]!;
    const stale = r.pick(10) === 0;
    const unreadable = baseline !== FROM;
    expectOk(
      (
        await recordAll(
          w,
          at,
          1,
          FROM.map((v, i) => (v * pct[i]!) / 100n),
          stale ? 61n : undefined,
        )
      ).sent,
    );
    await run("resolve", cakeResolveIx(at.cake, at.pot));
    // "Rises most" is the highest change, "falls most" the lowest (section 6.4); every answer tied at the best wins.
    const best = pct.reduce((m, p) => (orderDesc ? (p < m ? p : m) : p > m ? p : m), orderDesc ? 1_000n : 0n);
    voidClass = stale ? "HouseFailure" : unreadable ? "OutsideCause" : null;
    winners = voidClass ? 0 : pct.reduce((m, p, i) => (p === best ? m | (1 << i) : m), 0);
    ended = stale ? "stale" : unreadable ? "unreadable" : winners & (winners - 1) ? "tie" : "result";
    const route = r.pick(5);
    if (route === 3 && voidClass) {
      await run("team void", await potVoidIx(w.team, at.pot, P.VoidReason.TeamHouseFailure));
      [voidClass, ended] = ["HouseFailure", `${ended}+relabel`];
    } else if (route === 2 && !voidClass) {
      await run("contest", await potContestIx(w.team, at.pot, 1));
      setTime(w.client, (readPot(w, at.pot).contest_stage_ends_at as bigint) + STAGE2);
      ended += "+contest";
    } else if (route === 1) later(w, 12n * 3_600n + 1n);
    else await run("confirm", await potConfirmIx(w.team, at.pot));
  }
  const backstop = !cancel && r.pick(5) === 0;
  if (backstop) {
    later(w, 30n * 86_400n + 1n);
    [ended, voidClass, winners] = ["backstop", "HouseFailure", 0];
  }
  const pot = readPot(w, at.pot);
  const [payer, creator] = [pot.payer as Address, pot.creator as Address];
  const places = holders.map((s) => {
    const book = pot.sponsors.find((x: any) => x.sponsor === s.address);
    return { holder: s.address, pot: book.amount as bigint, brot: book.brot_part as bigint };
  });
  if (ownPrize) places.push({ holder: creator, pot: pot.creator_prize_lamports, brot: pot.creator_prize_brot });
  const plan: Played = {
    joins: played,
    answers: 3,
    winners,
    voidClass,
    info: 0n,
    opens: pot.opens_at as bigint,
    closes: pot.entries_close_at as bigint,
    creator,
    first: played[0]?.baker ?? null,
    house: path === "house",
    houseCancel: cancel && path === "house",
    prize: pot.prize_lamports as bigint,
    openingFee: pot.opening_fee as bigint,
    places,
    terms: {
      feeBps: pot.fee_bps,
      capBps: pot.fee_cap_bps,
      oneSidedBps: pot.one_sided_fee_bps,
      shareBps: pot.creator_share_bps,
      turboBps: pot.turbo_fee_bps,
    },
  };
  const payees = [...new Set<Address>([...keys, ...holders.map((s) => s.address), creator, payer])];
  const hold = async (a: Address) => (usdc ? tokenBalance(w, await ataOf(a, w.mint)) : balance(w, a));
  const feeHolds = async () =>
    usdc ? tokenBalance(w, await feeVaultTokenPda(w.mint)) : balance(w, await P.feeVaultPda());
  const before = new Map<Address, bigint>();
  for (const a of payees) before.set(a, await hold(a));
  const feeBefore = await feeHolds();

  const role = (a: Address) =>
    a === creator
      ? "creator"
      : a === payer
        ? "payer"
        : holders.some((s) => s.address === a)
          ? "sponsor"
          : a === voucherWallet?.address
            ? "voucher"
            : "baker";
  const rents = new Map<Address, bigint>();
  const rests = (): Step[] => {
    const now0 = readPot(w, at.pot);
    const out: Step[] = [["pot_settle_prize", () => prizeIx(w, at, creator)]];
    for (const p of places) out.push(["pot_settle_sponsor_prize", () => sponsorPrizeIx(w, at, p.holder)]);
    if ((now0.snapshot.share as bigint) > 0n && now0.creator_share_settled === 0 && path !== "house")
      out.push(["pot_settle_creator_share", () => shareIx(w, at, creator)]);
    return out;
  };
  if (cancel) {
    const queue: Step[] = [["pot_collect_fee", () => collectFeeIx(w, at)], ...rests()];
    for (const [label, build] of r.shuffle(queue)) await run(label, await build());
  } else {
    const entries = await entriesOf(w, at, keys);
    const joinLen = entries.length ? accountData(w, await P.potJoinPda(entries[0]!.entry, 0)).length : 0;
    for (const e of entries) {
      const n = BigInt(readPotEntry(w, e.entry).join_count);
      rents.set(e.baker, (rents.get(e.baker) ?? 0n) + BigInt(rentFor(w, 192)) + BigInt(rentFor(w, joinLen)) * n);
    }
    // One queue of pages an entry; a page is the next index of its entry, so a queue goes in order and the queues interleave.
    const queues = entries.map((e) => {
      const count = Number(readPotEntry(w, e.entry).join_count);
      const pages: Step[] = [];
      for (let from = 0; from < count;) {
        const [start, page] = [from, Math.min(1 + r.pick(3), count - from)];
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
    // A close before the settlement is done, and a second settlement of one entry, are refused and change nothing.
    expect((await send(w, [await potCloseIx(w, at, payer)])).ok).toBe(false);
    for (const [i, e] of r.shuffle(entries).entries()) {
      await run("pot_settle_entry", await settleEntryIx(w, at, e.baker, e.answer));
      if (i === 0) expect((await send(w, [await settleEntryIx(w, at, e.baker, e.answer)])).ok).toBe(false);
    }
    await run("pot_collect_fee", await collectFeeIx(w, at));
    for (const [label, build] of r.shuffle(rests())) await run(label, await build());
  }
  const closed = expectOk(await send(w, [await potCloseIx(w, at, payer)]));
  ops++;
  const e = closed.events.find((x) => x.name === "PotClosed")!.data as any;
  const closing = usdc ? 0n : e.pot_rent + e.cake_rent + e.vault_rent + e.marker_rent;
  const want = expected(plan);
  const wrong: string[] = [];
  for (const a of payees) {
    const extra = usdc ? 0n : (rents.get(a) ?? 0n) + (a === payer ? closing : 0n);
    const got = (await hold(a)) - before.get(a)!;
    const should = (want.wallets.get(a) ?? 0n) + extra;
    if (got !== should) wrong.push(`${role(a)} ${a.slice(0, 6)}: got ${got}, want ${should}`);
  }
  if (wrong.length) throw new Error(fail(`${ended}: ${wrong.join("; ")}`));
  const fee = (await feeHolds()) - feeBefore;
  expect(fee >= want.floor).toBe(true);
  if (usdc) expect(fee).toBe(want.booked - [...want.wallets.values()].reduce((s, x) => s + x, 0n));
  if (usdc) expect(fee - want.floor <= BigInt(2 * want.entries + 1)).toBe(true);
  for (const account of [at.pot, at.vault, at.cake, at.question]) expect(gone(w, account)).toBe(true);
  if (usdc) expect(gone(w, at.tokenVault)).toBe(true);
  return { ops, seed, usdc, ended };
}

describe("pot walk", () => {
  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: ${SEEDS} seeded lifecycles close to the last unit, each payee paid its own amount, I25 after every operation`, async () => {
      const seen: Record<string, number> = {};
      let ops = 0;
      for (let seed = 1; seed <= SEEDS; seed++) {
        const done = await walk(seed, usdc);
        ops += done.ops;
        seen[done.ended] = (seen[done.ended] ?? 0) + 1;
      }
      console.log(`pot walk ${usdc ? "USDC" : "SOL"}: ${SEEDS} seeds, ${ops} operations, ${JSON.stringify(seen)}`);
      expect(ops > SEEDS * 5).toBe(true);
    }, 1_200_000);
  }
});
