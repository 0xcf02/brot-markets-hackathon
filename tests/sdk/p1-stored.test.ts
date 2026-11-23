/**
 * Purpose: P-1 in the SDK's money math against the program's own payouts (QUESTION-FORMATS-SPEC 1.0.2 section 7.10): a
 *          kind 0 or 8 BTC/USD campaign opened with the switch at 0 or at 1, voided by a stale feed, with a baker or
 *          with none, finalized; then what the SDK reads from the stored account (`prizeReturnOf`, `storedVerdict` and
 *          the snapshot's opener return, on the devnet build) is what `settle_prize` returns and what `collect_fee`
 *          keeps. At 0 Brot keeps the opening fee; at 1 a Pyth failure is the house's and it goes back. The mainnet
 *          build, which never reads the byte, classes the same stored account as today. Needs the SBF build.
 *          Filter: `bun test tests/ -t "P-1 in the SDK's money math"`.
 * Version: 0.1.0
 * Sprint:  45 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { decodeCampaign, PROGRAM_ID, prizeReturnOf, snapshotOf, storedVerdict, type Campaign } from "@brot/sdk/read";

import { BTC_PRICE, join, openPriceCampaign, readCampaign } from "../brot/flows";
import { P1_BYTE, p1World, version, type P1Switch } from "../brot/p1-support";
import { resolveWith } from "../brot/price-support";
import * as P from "../brot/program";
import { collectFee, finalize, moved, resolve, settleEntry, settlePrize, tallyAll } from "../brot/sealed-flows";
import { accountData, expectOk, fundedWallet, setTime } from "../brot/setup";
import { rawOf } from "../site/support";

/** A campaign of `kind` opened with the switch at `on`, voided by a stale feed and finalized: the SDK's reading of it,
 * then what the program pays. */
async function voided(on: P1Switch, kind: number, entries: boolean) {
  const w = await p1World(on);
  const close = kind === P.ReaderKind.PriceAtClose;
  const over = { kind, expectedParamsVersion: await version(w), ...(close ? { target: BTC_PRICE } : {}) };
  const opened = await openPriceCampaign(w, w.creator, over);
  expectOk(opened.sent);
  const campaign: Address = opened.campaign;
  expect(accountData(w, campaign)[P1_BYTE]).toBe(on === 1 ? 1 : 0);
  const bruno = await fundedWallet(w);
  if (entries) expectOk(await join(w, bruno, campaign, { side: P.Side.No, amount: P.SOL }));
  if (close) {
    setTime(w.client, (readCampaign(w, campaign).deadline_at as bigint) + P.DAY + 1n);
    expectOk(await resolveWith(w, campaign, PROGRAM_ID as Address));
  } else await resolve(w, campaign, "stale");
  if (entries) await tallyAll(w, campaign, [bruno.address]);
  await finalize(w, campaign);
  const c: Campaign = decodeCampaign(rawOf(w, campaign));
  expect(c.voidReason).toBe(P.VoidReason.StaleFeed);
  const verdict = storedVerdict(c, "devnet");
  const sdk = { back: prizeReturnOf(c, "devnet"), verdict, opener: verdict ? snapshotOf(c, verdict).toOpener : null };
  if (entries) expectOk(await settleEntry(w, campaign, bruno.address));
  const feeVault = await P.feeVaultPda();
  const kept = (await moved(w, [feeVault], () => collectFee(w, campaign))).gains[0];
  const returned = (await moved(w, [w.creator.address], () => settlePrize(w, campaign, w.creator.address))).gains[0];
  return { c, sdk, kept, returned };
}

describe("P-1 in the SDK's money math", () => {
  for (const kind of [P.ReaderKind.PriceTouch, P.ReaderKind.PriceAtClose]) {
    for (const entries of [true, false]) {
      test(`kind ${kind}, ${entries ? "a baker" : "no entry"}: the opening fee's way at the byte's 0 and 1`, async () => {
        for (const on of [0, 1] as const) {
          const { c, sdk, kept, returned } = await voided(on, kind, entries);
          const house = on === 1;
          expect(sdk.verdict).toEqual({ kind: "Void", voidClass: house ? "HouseFailure" : "OutsideCause" });
          expect(sdk.back).toEqual({ prize: c.prizeLamports, openingFee: house ? c.openingFeeLamports : 0n });
          // What the program paid: the prize (and the fee at 1) back to whoever opened, the fee (at 0) to Brot.
          const paid = [returned, kept];
          expect(paid).toEqual([sdk.back.prize + sdk.back.openingFee, c.openingFeeLamports - sdk.back.openingFee]);
          expect(sdk.opener).toBe(returned);
          // The mainnet build never reads the byte: the same account classes as today there.
          expect(storedVerdict(c, "mainnet")).toEqual({ kind: "Void", voidClass: "OutsideCause" });
          expect(prizeReturnOf(c, "mainnet").openingFee).toBe(0n);
        }
      }, 60_000);
    }
  }
});
