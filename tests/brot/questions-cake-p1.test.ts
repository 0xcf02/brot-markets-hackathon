/**
 * Purpose: P-1 on kind 19 at the sites its void tests did not reach (QUESTION-FORMATS-SPEC 1.0.3 sections 7.10 and 15,
 *          "with entries and with none, at each of the three call sites"; coordinator L-5): every kind 19 campaign
 *          holds P-1's byte at 1, so a `StaleFeed` void is a house failure. With no entry the whole opening payment
 *          returns (I5′); with a sponsor's sealed entry and a baker, the opening fee returns with the prize and the
 *          sealed entry's fee to its sponsor (`settle_sealed_fee`). The snapshot's and `collect_fee`'s rows with plain
 *          entries: ./questions-cake-voids.test.ts. Needs the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "kind 19 P-1 sites"`.
 * Version: 0.1.0
 * Sprint:  47 (the fix round)
 */
import { describe, expect, test } from "bun:test";

import { buildResolveCampaign } from "@brot/sdk/tx";

import { join, readCampaign } from "./flows";
import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, openCake, proofsAt } from "./questions-cake-flow";
import { cakeWorld, Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { sealedCharge, sealedEntry } from "./sealed-support";
import {
  closeCampaign,
  collectFee,
  finalize,
  moved,
  settleEntry,
  settlePrize,
  settleSealedFee,
  tallyAll,
} from "./sealed-flows";
import { accountData, expectOk, fundedWallet, now, send } from "./setup";

const E8 = 100_000_000n;

/** A paid SOL-against-ETH duel, with a sealed entry and a baker when `entries`, voided `StaleFeed` and run to its
 * close: what the fee vault, the opener and the sponsor received. */
async function staleVoid(entries: boolean) {
  const w = await cakeWorld();
  const t0 = now(w.client);
  const ask: CakeAsk = {
    format: Format.Duel,
    subjects: [
      { source: Source.PythPrice, group: 0, feed: "SOL" },
      { source: Source.PythPrice, group: 1, feed: "ETH" },
    ],
    deadlineAt: onGrid(t0 + 7n * P.DAY),
  };
  const o = await openCake(w, ask);
  expectOk(o.sent);
  expect(accountData(w, o.campaign)[765]).toBe(1);
  const [sponsor, bruno] = [await fundedWallet(w, 1_000n), await fundedWallet(w)];
  if (entries) {
    expectOk(await sealedEntry(w, sponsor, o.campaign, { side: P.Side.Yes }));
    expectOk(await join(w, bruno, o.campaign, { side: P.Side.No, amount: P.SOL }));
  }
  const prices: [string, bigint][] = [
    ["pyth-sol-usd-devnet", 100n * E8],
    ["pyth-eth-usd-devnet", 3_000n * E8],
  ];
  // Published 90 s after the opening's minute: recorded, marked stale, so the Cake voids `StaleFeed`.
  expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0b11, await proofsAt(w, minuteOf(t0), prices, 90n))]));
  expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
  expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: o.cake })]));
  expect(readCampaign(w, o.campaign)).toMatchObject({ outcome: P.Outcome.Void, void_reason: P.VoidReason.StaleFeed });
  if (entries) await tallyAll(w, o.campaign, [sponsor.address, bruno.address]);
  await finalize(w, o.campaign);
  const c = readCampaign(w, o.campaign);
  if (entries) for (const baker of [sponsor, bruno]) expectOk(await settleEntry(w, o.campaign, baker.address));
  const feeVault = await P.feeVaultPda();
  const collected = await moved(w, [feeVault], () => collectFee(w, o.campaign));
  const prize = await moved(w, [w.creator.address], () => settlePrize(w, o.campaign, w.creator.address));
  const sealed = entries
    ? (await moved(w, [sponsor.address, feeVault], () => settleSealedFee(w, o.campaign, sponsor.address))).gains
    : [0n, 0n];
  expectOk(await closeCampaign(w, o.campaign, w.creator.address));
  return {
    prize: c.prize_lamports as bigint,
    opening: c.opening_fee_lamports as bigint,
    collected: collected.gains[0],
    toCreator: prize.gains[0],
    sealed: { sponsor: sealed[0]!, feeVault: sealed[1]! },
  };
}

describe("kind 19 P-1 sites", () => {
  test("kind 19 voided StaleFeed with no entry: the whole opening payment returns (I5′)", async () => {
    const r = await staleVoid(false);
    expect([r.collected, r.toCreator]).toEqual([0n, r.prize + r.opening]);
  });

  test("kind 19 voided StaleFeed with a sealed entry: the opening fee and the sealed entry's fee go back", async () => {
    const { fee } = sealedCharge(500n);
    const r = await staleVoid(true);
    expect([r.collected, r.toCreator]).toEqual([0n, r.prize + r.opening]);
    expect(r.sealed.feeVault).toBe(0n);
    expect(r.sealed.sponsor).toBeGreaterThan(fee);
  });
});
