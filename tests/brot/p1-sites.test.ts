/**
 * Purpose: P-1's three call sites through the binary (QUESTION-FORMATS-SPEC 1.0.2 section 7.10), the byte at 0 and at
 *          1: a kind 0 BTC/USD campaign with a baker and a sponsor's sealed entry, voided by a stale feed (`StaleFeed`),
 *          and a kind 8 one voided the same way, each run to `close_campaign`. At 0 (today's rule) Brot keeps the
 *          opening fee (`collect_fee`) and the sealed entry's fee (`settle_sealed_fee`); at 1 a Pyth failure is the
 *          house's: the opening fee returns with the prize (`settle_prize`) and the sealed fee to its sponsor. The
 *          snapshot's own class, which stores nothing apart, is tested on the host (`tests/p1_void_sites.rs`). With no
 *          entry the whole opening payment returns at 1 (I5′). Kind 0's `UnreadableAccount`, from another exponent and
 *          from an account Pyth's receiver does not own, follows the byte the same way. Needs the SBF build. Filter:
 *          `bun test tests/ -t "P-1's three sites"`.
 * Version: 0.1.0
 * Sprint:  45 (P-1)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { BTC_PRICE, join, openPriceCampaign, readCampaign } from "./flows";
import { P1_BYTE, p1World, version, type P1Switch } from "./p1-support";
import { resolveWith } from "./price-support";
import * as P from "./program";
import { sealedCharge, sealedEntry } from "./sealed-support";
import {
  closeCampaign,
  collectFee,
  finalize,
  moved,
  resolve,
  settleEntry,
  settlePrize,
  settleSealedFee,
  tallyAll,
} from "./sealed-flows";
import { accountData, expectOk, fundedWallet, setPriceAccount, setTime } from "./setup";

/** How kind 0's sponsored account voids it after the deadline: stale, another exponent, or an unreadable account. */
type Cause = "stale" | "exponent" | "unreadable";

async function voidKind0(w: Awaited<ReturnType<typeof p1World>>, campaign: Address, cause: Cause) {
  if (cause === "stale") return resolve(w, campaign, "stale");
  const deadline = readCampaign(w, campaign).deadline_at as bigint;
  setTime(w.client, deadline + 61n);
  const publishTime = deadline + 30n;
  const change = cause === "exponent" ? { exponent: -7 } : { owner: P.PYTH_LEGACY_RECEIVER_ID };
  setPriceAccount(w.client, P.BTC_USD_ACCOUNT, "pyth-btc-usd-devnet", { publishTime, ...change });
  expectOk(await resolveWith(w, campaign));
}

/** Kind 8's stale void: a day after the deadline with no first update (`readers/price_close.rs`). */
async function staleClose(w: Awaited<ReturnType<typeof p1World>>, campaign: Address) {
  setTime(w.client, (readCampaign(w, campaign).deadline_at as bigint) + P.DAY + 1n);
  expectOk(await resolveWith(w, campaign, P.PROGRAM_ID as Address));
}

/** A campaign of `kind` with the switch at `on`, a baker and (optionally) a sealed entry, voided by a stale feed, run
 * through every settlement to its close; what each destination received. */
async function lifecycle(on: P1Switch, kind: number, entries: boolean, cause: Cause = "stale") {
  const w = await p1World(on);
  const close = kind === P.ReaderKind.PriceAtClose;
  const over = { kind, expectedParamsVersion: await version(w), ...(close ? { target: BTC_PRICE } : {}) };
  const opened = await openPriceCampaign(w, w.creator, over);
  expectOk(opened.sent);
  const { campaign } = opened;
  expect(accountData(w, campaign)[P1_BYTE]).toBe(on === 1 ? 1 : 0);
  const [sponsor, bruno] = [await fundedWallet(w, 1_000n), await fundedWallet(w)];
  if (entries) {
    expectOk(await sealedEntry(w, sponsor, campaign, { side: P.Side.Yes }));
    expectOk(await join(w, bruno, campaign, { side: P.Side.No, amount: P.SOL }));
  }
  if (close) await staleClose(w, campaign);
  else await voidKind0(w, campaign, cause);
  const reason = cause === "stale" ? P.VoidReason.StaleFeed : P.VoidReason.UnreadableAccount;
  expect(readCampaign(w, campaign)).toMatchObject({ outcome: P.Outcome.Void, void_reason: reason });
  if (entries) await tallyAll(w, campaign, [sponsor.address, bruno.address]);
  await finalize(w, campaign);
  const c = readCampaign(w, campaign);
  if (entries) for (const baker of [sponsor, bruno]) expectOk(await settleEntry(w, campaign, baker.address));
  const feeVault = await P.feeVaultPda();
  const collected = await moved(w, [feeVault], () => collectFee(w, campaign));
  const prize = await moved(w, [w.creator.address], () => settlePrize(w, campaign, w.creator.address));
  const sealed = entries
    ? (await moved(w, [sponsor.address, feeVault], () => settleSealedFee(w, campaign, sponsor.address))).gains
    : [0n, 0n];
  expectOk(await closeCampaign(w, campaign, w.creator.address));
  return {
    prize: c.prize_lamports as bigint,
    opening: c.opening_fee_lamports as bigint,
    collected: collected.gains[0],
    toCreator: prize.gains[0],
    sealed: { sponsor: sealed[0], feeVault: sealed[1] },
  };
}

describe("P-1's three sites through the binary", () => {
  const { fee } = sealedCharge(500n);

  for (const kind of [P.ReaderKind.PriceTouch, P.ReaderKind.PriceAtClose]) {
    test(`kind ${kind} voided StaleFeed, the byte at 0: Brot keeps the opening fee and the sealed fee`, async () => {
      const r = await lifecycle(0, kind, true);
      expect(r.collected).toBe(r.opening);
      expect(r.toCreator).toBe(r.prize);
      expect(r.sealed.feeVault).toBe(fee);
      expect(r.sealed.sponsor).toBeLessThan(fee);
    });

    test(`kind ${kind} voided StaleFeed, the byte at 1: the opening fee and the sealed fee go back`, async () => {
      const r = await lifecycle(1, kind, true);
      expect(r.collected).toBe(0n);
      expect(r.toCreator).toBe(r.prize + r.opening);
      expect(r.sealed.feeVault).toBe(0n);
      expect(r.sealed.sponsor).toBeGreaterThan(fee);
    });

    test(`kind ${kind} with no entry: at 1 the whole opening payment returns (I5′), at 0 Brot keeps its fee`, async () => {
      const [zero, one] = [await lifecycle(0, kind, false), await lifecycle(1, kind, false)];
      expect([zero.collected, zero.toCreator]).toEqual([zero.opening, zero.prize]);
      expect([one.collected, one.toCreator]).toEqual([0n, one.prize + one.opening]);
    });
  }

  for (const cause of ["exponent", "unreadable"] as const) {
    test(`kind 0 voided UnreadableAccount (${cause}): Brot keeps the fees at 0, both go back at 1`, async () => {
      const [zero, one] = [await lifecycle(0, 0, true, cause), await lifecycle(1, 0, true, cause)];
      expect([zero.collected, zero.toCreator, zero.sealed.feeVault]).toEqual([zero.opening, zero.prize, fee]);
      expect([one.collected, one.toCreator, one.sealed.feeVault]).toEqual([0n, one.prize + one.opening, 0n]);
    });
  }
});
