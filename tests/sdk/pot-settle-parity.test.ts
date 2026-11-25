/**
 * Purpose: the pot's settlement mirrors and builders against the binary (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1 and 7.2
 *          to 7.5; Sprint 50): a pot of "which rises most" (and "falls most") through the SDK's own builders from the tally
 *          to the close, in SOL and in USDC, with a Turbo, a late join, a sponsor and the creator's prize. Before each
 *          instruction the mirror says what it will do; the program's event says what it did: `potTake` the stored
 *          snapshot, `potOwed` each entry's payout, Turbo, one-sided fee and voucher principal, `potKept` the fee,
 *          `potOpeningReturn` the opener's return, `potSponsorReturn` each prize, and `potVaultHeld` the vault (I25) after
 *          every step; `potPublicState` follows the pot through Final, Paid and its progress. And `potStandingRow`, the
 *          page's "what this answer would pay", against the payout of a real entry of that size at that time.
 *          Needs the SBF build. Filter: `bun test tests/ -t "a pot's settlement against the binary"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import type { Address, Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { cakeResolveIx, later } from "../brot/questions-cake-flow";
import { joinPot, potAddPrizeIx, potConfirmIx, recordAll } from "../brot/questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot } from "../brot/questions-pot-kit";
import { entriesOf, held } from "../brot/questions-pot-settle-kit";
import { expectOk, fundedWallet, now, send, setTime, type Sent, type World } from "../brot/setup";
import { USD, usdcBaker } from "../brot/usdc-support";
import { raw } from "./pot-join-both";

/** The summary trusts the very instruction the SDK built, on the pot as the screen read it; then it lands. */
async function ship(w: World, pot: Address, ix: Instruction) {
  const read = new Map([[pot as string, R.decodePot(raw(w, pot)!)]]);
  const item = T.summarizeInstructions([ix], { context: { cluster: "devnet", pots: read } }).items[0]!;
  expect([item.name, item.trusted, item.text]).toEqual([item.name, true, item.text]);
  return send(w, [ix]);
}

const chainOf = (w: World): R.ChainTime => {
  const clock = w.client.svm.getClock();
  return { slot: clock.slot, epoch: clock.epoch, unixTimestamp: clock.unixTimestamp };
};

/** A resolved, confirmed pot with entries on every answer, ready to tally. */
async function confirmed(usdc: boolean, orderDesc: number) {
  const w = await potWorld();
  const o = await openPot(w, ask(w, { usdc, orderDesc }));
  expectOk(o.sent);
  const stake = usdc ? 10n * USD : 10n ** 9n;
  const baker = () => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
  const [b0, b1, b2, b3, sponsor] = [await baker(), await baker(), await baker(), await baker(), await baker()];
  expectOk(await send(w, [await potAddPrizeIx(w, sponsor, o, 500n)]));
  expectOk(await send(w, [await potAddPrizeIx(w, w.creator, o, 20n)]));
  expectOk((await recordAll(w, o, 0, [60_000n * E8, 100n * E8, 3_000n * E8])).sent);
  expectOk(await joinPot(w, b0, o, 0, stake));
  expectOk(await joinPot(w, b1, o, 1, 2n * stake, { turbo: stake }));
  expectOk(await joinPot(w, b2, o, 2, stake));
  expectOk(await joinPot(w, b0, o, 1, stake));
  later(w, 5n * 86_400n);
  expectOk(await joinPot(w, b3, o, 1, 3n * stake));
  expectOk(await joinPot(w, b3, o, 0, stake));
  setTime(w.client, (readPot(w, o.pot).deadline_at as bigint) + 30n);
  expectOk((await recordAll(w, o, 1, [63_000n * E8, 110n * E8, 2_940n * E8])).sent);
  expectOk(await send(w, [cakeResolveIx(o.cake, o.pot)]));
  expectOk(await send(w, [await potConfirmIx(w.team, o.pot)]));
  const bakers = [b0, b1, b2, b3].map((b) => b.address);
  return { w, o, bakers, sponsors: [sponsor.address, w.creator.address], payer: w.creator.address };
}

describe("a pot's settlement against the binary", () => {
  for (const usdc of [false, true]) {
    for (const orderDesc of [0, 1]) {
      test(`${usdc ? "USDC" : "SOL"}, which ${orderDesc ? "falls" : "rises"} most: the SDK's builders and mirrors, tally to close`, async () => {
        const { w, o, bakers, sponsors, payer } = await confirmed(usdc, orderDesc);
        const mint = usdc ? w.usdc : undefined;
        const potNow = () => R.decodePot(raw(w, o.pot)!);
        const books = () => expect(R.potVaultHeld(potNow())).toBe(held(w, o));
        const event = (sent: Sent, name: string) => {
          expectOk(sent);
          return (sent as Extract<Sent, { ok: true }>).events.find((e) => e.name === name)!.data as Record<string, any>;
        };
        const entries = await entriesOf(w, o, bakers);
        // The question is final once the team confirms: the pot reads Final, with nothing tallied, nothing paid.
        let view = R.potPublicState(potNow(), chainOf(w));
        expect([view.state, view.final, view.progress?.joinsTallied]).toEqual(["Final", true, 0]);

        // The tally, an entry at a time, in pages of two joins at most (the entry's join count comes from the program).
        for (const e of entries) {
          const total = R.decodePotEntry(raw(w, e.entry)!).joinCount;
          for (let from = 0; from < total; from += 2) {
            const to = Math.min(from + 2, total);
            expectOk(
              await ship(w, o.pot, await T.buildPotTally({ pot: o.pot, baker: e.baker, answer: e.answer, from, to })),
            );
          }
        }
        const tallied = potNow();
        expect(tallied.joinsTallied).toBe(tallied.joinCount);

        // The snapshot: the mirror's, before the program writes it.
        const cake = R.viewCake(raw(w, o.cake)!);
        const taken = R.potTake(tallied, cake.winners, false);
        const finalized = await ship(w, o.pot, await T.buildPotFinalize({ pot: o.pot }));
        expectOk(finalized);
        const pot = potNow();
        const s = pot.snapshot;
        expect([pot.settleMode, pot.winners, pot.backstop]).toEqual([taken.snap.mode, cake.winners, 0]);
        expect([s.earlyRight, s.earlyWrong, s.weightedRight, s.distributable, s.fee, s.share]).toEqual([
          taken.snap.right,
          taken.snap.wrong,
          taken.snap.weightedRight,
          taken.snap.distributable,
          taken.snap.fee,
          taken.snap.share,
        ]);
        expect([s.turboRight, s.turboWrong, s.turboFee, s.turboDistributable]).toEqual([
          taken.sums.turboRight,
          taken.sums.turboWrong,
          taken.turbo.fee,
          taken.turbo.distributable,
        ]);
        expect(event(finalized, "PotFinalized")).toMatchObject({
          settle_mode: taken.snap.mode,
          distributable: taken.snap.distributable,
        });
        view = R.potPublicState(pot, chainOf(w));
        expect([view.state, view.settleMode, view.progress?.entriesSettled, view.progress?.entryCount]).toEqual([
          "Paid",
          R.PotSettleMode.Split,
          0,
          entries.length,
        ]);
        books();

        // Each entry: what the mirror says it is owed is what the program pays, its Turbo and its fees too.
        for (const e of entries) {
          const owed = R.potOwed(potNow(), R.decodePotEntry(raw(w, e.entry)!));
          const sent = await send(w, [
            await T.buildPotSettleEntry({ pot: o.pot, baker: e.baker, answer: e.answer, usdc: mint }),
          ]);
          expectOk(sent);
          expect(event(sent, "PotEntrySettled")).toMatchObject({
            paid: owed.payout.amount,
            turbo_paid: owed.turbo,
            one_sided_fee: owed.payout.oneSidedFee,
            voucher_to_fee: owed.payout.voucherToFee,
          });
          books();
        }
        expect(R.potPublicState(potNow(), chainOf(w)).progress?.entriesSettled).toBe(entries.length);

        // The fee, the creator's share, the opening prize, each sponsor's prize.
        const kept = R.potKept(potNow());
        const fee = await ship(w, o.pot, await T.buildPotCollectFee({ pot: o.pot, usdc: mint }));
        expectOk(fee);
        expect(event(fee, "PotFeeCollected")).toMatchObject({
          fee: kept.amount,
          turbo_fee: kept.turboFee,
          opening_fee_kept: kept.opening,
          house_share: kept.houseShare,
        });
        books();
        const share = potNow();
        if (share.creatorShareSettled === 0) {
          const sent = await send(w, [
            await T.buildPotSettleCreatorShare({ pot: o.pot, creator: share.creator, usdc: mint }),
          ]);
          expectOk(sent);
          expect(event(sent, "PotCreatorShareSettled").share).toBe(share.snapshot.share);
          books();
        }
        const back = R.potOpeningReturn(potNow());
        const prize = await ship(
          w,
          o.pot,
          await T.buildPotSettlePrize({ pot: o.pot, recipient: pot.creator, usdc: mint }),
        );
        expectOk(prize);
        expect(event(prize, "PotPrizeSettled")).toMatchObject({
          amount: back.prize,
          opening_fee_returned: back.opening,
        });
        books();
        for (const sponsor of sponsors) {
          const at = potNow();
          const place = sponsor === at.creator ? 3 : at.sponsors.findIndex((x) => x.sponsor === sponsor);
          const owedBack = R.potSponsorReturn(at, R.potPrizeParts(at, place));
          const sent = await ship(w, o.pot, await T.buildPotSettleSponsorPrize({ pot: o.pot, sponsor, usdc: mint }));
          expectOk(sent);
          expect(event(sent, "PotPrizeSettled")).toMatchObject({ amount: owedBack.pot, brot_part: owedBack.brot });
          books();
        }
        const done = R.potPublicState(potNow(), chainOf(w));
        expect([done.state, done.settled]).toEqual(["Paid", true]);
        const close = await send(w, [
          await T.buildPotClose({ pot: o.pot, rentPayer: payer, question: o.question, usdc: mint }),
        ]);
        expectOk(close);
        expect(event(close, "PotClosed")).toBeDefined();
        for (const gone of [o.pot, o.vault, o.cake, o.question] as Address[])
          expect(raw(w, gone)?.data.length ?? 0).toBe(0);
      });
    }
  }

  test("what an answer would pay: the standing's figure is what a real entry of that size, at that time, is paid", async () => {
    const stake = 10n ** 9n;
    // Prices at the baselines, then the end: each answer in turn rises most (BTC, SOL, ETH are answers 0, 1, 2).
    const ends = [
      [66_000n, 100n, 3_000n],
      [60_000n, 120n, 3_000n],
      [60_000n, 100n, 3_600n],
    ];
    for (const answer of [0, 1, 2]) {
      const w = await potWorld();
      const o = await openPot(w, ask(w, { orderDesc: 0 }));
      expectOk(o.sent);
      expectOk((await recordAll(w, o, 0, [60_000n * E8, 100n * E8, 3_000n * E8])).sent);
      const [x, y, entrant] = [
        await fundedWallet(w, 1_000n),
        await fundedWallet(w, 1_000n),
        await fundedWallet(w, 1_000n),
      ];
      expectOk(await joinPot(w, x, o, 0, 2n * stake));
      expectOk(await joinPot(w, y, o, 1, stake));
      // One SOL entered now on `answer`, whether it holds money or not, is what the standing says it pays if it wins.
      const rows = R.potStanding(R.decodePot(raw(w, o.pot)!), BigInt(now(w.client)), stake);
      expect(rows.map((r) => r.empty)).toEqual([false, false, true]);
      expectOk(await joinPot(w, entrant, o, answer, stake));
      setTime(w.client, (readPot(w, o.pot).deadline_at as bigint) + 30n);
      expectOk(
        (
          await recordAll(
            w,
            o,
            1,
            ends[answer]!.map((v) => v * E8),
          )
        ).sent,
      );
      expectOk(await send(w, [cakeResolveIx(o.cake, o.pot)]));
      expectOk(await send(w, [await potConfirmIx(w.team, o.pot)]));
      const entries = await entriesOf(w, o, [x.address, y.address, entrant.address]);
      for (const e of entries) {
        const total = R.decodePotEntry(raw(w, e.entry)!).joinCount;
        expectOk(
          await ship(
            w,
            o.pot,
            await T.buildPotTally({ pot: o.pot, baker: e.baker, answer: e.answer, from: 0, to: total }),
          ),
        );
      }
      expectOk(await ship(w, o.pot, await T.buildPotFinalize({ pot: o.pot })));
      const mine = entries.find((e) => e.baker === entrant.address)!;
      const owed = R.potOwed(R.decodePot(raw(w, o.pot)!), R.decodePotEntry(raw(w, mine.entry)!));
      expect([answer, mine.answer, owed.payout.amount]).toEqual([answer, answer, rows[answer]!.pays]);
    }
  });
});
