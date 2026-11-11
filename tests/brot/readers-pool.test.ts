/**
 * Purpose: the pool-price kind (`PoolPriceAverage`) through the binary, on the captured wSOL/FLOAT Raydium pool
 *          (Sprint 43): switched off by default; once on, a target far from the pool's price opens and keeps the gap
 *          cap; the pool's own accounts are required; bakers join until entries close, and not while swaps are off;
 *          `track_pool_window` copies the window as the ring turns, then resolution records YES or NO by the median,
 *          exactly on the target counting, or voids a quiet or a lost window; the window closes only after settlement.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind). Needs the SBF build.
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { join, newId, readCampaign } from "./flows";
import * as I from "./instructions";
import { type OpeningWorld } from "./opening";
import * as P from "./program";
import { GAP, KIND, POOL, POOL_ACCOUNTS, RECORD, poolWorld, spotOfCaptured, writePool, writeRecord } from "./pool-kit";
import { closePoolWindowIx, poolWindowPda, trackPoolWindowIx } from "./pool-window-kit";
import { expectError, expectOk, now, send, setTime } from "./setup";

const ENTRY = P.SOL / 10n;

async function openPool(w: OpeningWorld, target: bigint, over: { accounts?: Address[]; direction?: number } = {}) {
  const id = newId();
  const args = {
    id,
    kind: KIND,
    direction: over.direction ?? P.Direction.Above,
    feedId: new Uint8Array(32),
    target,
    deadlineAt: now(w.client) + P.DAY,
    tier: P.Tier.Loaf,
    maxLamports: 10n * P.SOL,
  };
  const ix = await I.openCampaignIx(w.creator, args, { metric: POOL, poolAccounts: over.accounts ?? POOL_ACCOUNTS });
  return { sent: await send(w, [ix]), campaign: await P.campaignPda(id) };
}

/** The window copied as the keeper would: the ring rewritten each `chunk` entries, a track after each. */
async function trackWindow(
  w: OpeningWorld,
  campaign: Address,
  price: (t: bigint) => bigint,
  skip = (_: bigint) => false,
) {
  const c = readCampaign(w, campaign);
  const [start, end] = [c.entries_close_at as bigint, c.deadline_at as bigint];
  const stamps: bigint[] = [];
  for (let t = start - 60n; t <= end + 60n; t += GAP) if (!skip(t)) stamps.push(t);
  let cumulative = 0n;
  const cumulatives = stamps.map((t, i) => (i === 0 ? 0n : (cumulative += price(stamps[i - 1]) * (t - stamps[i - 1]))));
  for (let from = 0; from < stamps.length; from += 60) {
    const part = stamps.slice(from, from + 100);
    setTime(w.client, part[part.length - 1] + 1n);
    writeRecordAt(w, part, cumulatives.slice(from, from + 100));
    expectOk(await send(w, [await trackPoolWindowIx(w.creator, campaign, POOL, RECORD)]));
  }
}

/** `writeRecord` with explicit cumulatives (a varying price). */
function writeRecordAt(w: OpeningWorld, stamps: bigint[], cumulatives: bigint[]) {
  // A constant price between consecutive entries: write each pair's own slope as the kit's record does.
  writeRecord(w, stamps, 0n);
  const record = w.client.svm.getAccount(RECORD);
  if (!record.exists) throw new Error("no record");
  const data = new Uint8Array(record.data);
  const view = new DataView(data.buffer);
  cumulatives.forEach((c, i) => {
    view.setBigUint64(43 + i * 40 + 24, c & ((1n << 64n) - 1n), true);
    view.setBigUint64(43 + i * 40 + 32, c >> 64n, true);
  });
  w.client.svm.setAccount({ ...record, data });
}

describe("the pool-price kind on the captured Raydium pool", () => {
  test("switched off by default; once on, a far target opens and keeps the gap cap", async () => {
    const w = await poolWorld();
    const off = await poolWorld();
    expectOk(await send(off, [await I.setSwitchesIx(off.admin, { kinds_enabled: 0b11_1111, features_enabled: 63 })]));
    expectError((await openPool(off, spotOfCaptured() * 2n)).sent, "ReaderKindNotOpen");
    const { sent, campaign } = await openPool(w, spotOfCaptured() * 2n);
    expectOk(sent);
    expect(readCampaign(w, campaign)).toMatchObject({ kind: KIND, max_age: Number(GAP), status: P.Status.Open });
  });

  test("the pool's own four accounts, a target far enough, and the pool's swaps on", async () => {
    const w = await poolWorld();
    const spot = spotOfCaptured();
    const swapped = [POOL_ACCOUNTS[0], POOL_ACCOUNTS[1], POOL_ACCOUNTS[3], POOL_ACCOUNTS[2]];
    expectError((await openPool(w, spot * 2n, { accounts: swapped })).sent, "PoolRecordMismatch");
    expectError((await openPool(w, (spot * 105n) / 100n)).sent, "TargetTooClose");
    expectError((await openPool(w, spot / 2n)).sent, "TargetAlreadyTouched");
    const { campaign } = await openPool(w, spot * 2n);
    expectOk(await join(w, w.creator, campaign, { side: P.Side.Yes, amount: ENTRY }));
    writePool(w, now(w.client), true);
    expectError(await join(w, w.creator, campaign, { side: P.Side.No, amount: ENTRY }), "OutcomeKnowable");
  });

  test("the window copied as the ring turns, then YES or NO by the median, the target itself counting", async () => {
    for (const [target, yes] of [
      [0n, true],
      [1n, false],
    ] as const) {
      const w = await poolWorld();
      const spot = spotOfCaptured();
      const { campaign } = await openPool(w, spot * 2n);
      await trackWindow(w, campaign, () => spot * 2n - target);
      const window = await poolWindowPda(campaign);
      expectOk(await send(w, [I.resolveCampaignIx(campaign, POOL, window)]));
      const c = readCampaign(w, campaign);
      expect([c.outcome, c.observed_value]).toEqual([yes ? P.Outcome.Yes : P.Outcome.No, spot * 2n - target]);
      expectError(await send(w, [await closePoolWindowIx(campaign, w.creator.address)]), "PoolWindowInUse");
    }
  });

  test("a silence over the gap cap voids as the house's failure; resolution waits for the window", async () => {
    const w = await poolWorld();
    const { campaign } = await openPool(w, spotOfCaptured() * 2n);
    const c = readCampaign(w, campaign);
    const hole = (c.entries_close_at as bigint) + 3_600n;
    const window = await poolWindowPda(campaign);
    setTime(w.client, (c.deadline_at as bigint) + 61n);
    expectError(await send(w, [I.resolveCampaignIx(campaign, POOL, P.PROGRAM_ID)]), "NotResolvableYet");
    await trackWindow(
      w,
      campaign,
      () => spotOfCaptured(),
      (t) => t > hole && t < hole + 600n,
    );
    expectOk(await send(w, [I.resolveCampaignIx(campaign, POOL, window)]));
    const r = readCampaign(w, campaign);
    expect([r.outcome, r.void_reason]).toEqual([P.Outcome.Void, P.VoidReason.PoolTooQuiet]);
  });
});
