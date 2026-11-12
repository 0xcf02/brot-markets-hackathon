/**
 * Purpose: the closing-price kind (`PriceAtClose`, catalogue V3) through the binary: switched off by default; once on,
 *          a BTC/USD campaign opens with its target at the price now ("up or down"), bakers join until entries close
 *          and the join never locks before; after the deadline only Pyth's first update at or after it resolves, YES
 *          or NO with the target itself counting, and the update is recorded; a later one is refused, a gap past the
 *          deadline voids, and so does a day without that update.
 * Version: 0.1.0
 * Sprint:  catalogue V3 (2026-11-11). Needs the SBF build.
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { DEFAULT_SWITCHES } from "./config-defaults";
import { BTC_PRICE, join, openPriceCampaign, readCampaign } from "./flows";
import * as I from "./instructions";
import { openingWorld, type OpeningWorld } from "./opening";
import { proofAccount, recorded, resolveWith } from "./price-support";
import * as P from "./program";
import { setClock } from "./readers";
import { expectError, expectOk, fundedWallet, now, send } from "./setup";

const KIND = P.ReaderKind.PriceAtClose;
const ENTRY = P.SOL / 10n;

/** The opening world with the kind switched on. */
async function closeWorld(): Promise<OpeningWorld> {
  const w = await openingWorld();
  const switches = { ...DEFAULT_SWITCHES, kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | (1 << KIND) };
  expectOk(await send(w, [await I.setSwitchesIx(w.admin, switches)]));
  return w;
}

/** A BTC/USD close campaign a day long, towards `target` (the price now by default). */
async function openClose(w: OpeningWorld, over: { target?: bigint; direction?: number } = {}) {
  const opened = await openPriceCampaign(w, w.creator, {
    kind: KIND,
    target: over.target ?? BTC_PRICE,
    direction: over.direction ?? P.Direction.Above,
    deadlineAt: now(w.client) + P.DAY,
  });
  return { ...opened, deadline: opened.args.deadlineAt };
}

/** An update of BTC/USD at a fresh address, published at `publishTime` after one at `prev`, at `price`. */
const update = (w: OpeningWorld, publishTime: bigint, prev: bigint, price = BTC_PRICE) =>
  proofAccount(w, { publishTime, prevPublishTime: prev, price });

describe("the closing-price kind through the binary", () => {
  test("switched off by default; once on, a target at the price now opens and keeps the feed's exponent", async () => {
    const off = await openingWorld();
    expectError((await openClose(off)).sent, "ReaderKindNotOpen");
    const w = await closeWorld();
    const { sent, campaign } = await openClose(w);
    expectOk(sent);
    expect(readCampaign(w, campaign)).toMatchObject({ kind: KIND, target: BTC_PRICE, price_exponent: -8 });
    expectError((await openClose(w, { target: BTC_PRICE * 10n + 1n })).sent, "TargetUnreachable");
  });

  test("bakers join until entries close, on the price itself, and the join never locks", async () => {
    const w = await closeWorld();
    const { campaign } = await openClose(w);
    expectOk(await join(w, w.creator, campaign, { side: P.Side.Yes, amount: ENTRY }));
    expectOk(await join(w, await fundedWallet(w), campaign, { side: P.Side.No, amount: ENTRY }));
  });

  test("the first update at or after the deadline decides, the target itself counting", async () => {
    for (const [price, yes] of [
      [BTC_PRICE, true],
      [BTC_PRICE - 1n, false],
    ] as const) {
      const w = await closeWorld();
      const { campaign, deadline } = await openClose(w);
      setClock(w.client, { unixTimestamp: deadline + 30n });
      const proof = await update(w, deadline + 1n, deadline - 1n, price);
      const { campaign: c, event } = recorded(w, campaign, await resolveWith(w, campaign, proof));
      expect([c.outcome, c.observed_value]).toEqual([yes ? P.Outcome.Yes : P.Outcome.No, price]);
      expect(event).toMatchObject({ read_account: proof, publish_time: deadline + 1n });
    }
  });

  test("before the deadline nothing resolves; a later update is refused; a gap voids", async () => {
    const w = await closeWorld();
    const { campaign, deadline } = await openClose(w);
    const early = await update(w, deadline, deadline - 1n);
    expectError(await resolveWith(w, campaign, early), "NotResolvableYet");
    setClock(w.client, { unixTimestamp: deadline + 120n });
    const second = await update(w, deadline + 2n, deadline + 1n);
    expectError(await resolveWith(w, campaign, second), "CloseProofNotFirst");
    const gap = await update(w, deadline + 61n, deadline - 3_600n);
    const { campaign: c } = recorded(w, campaign, await resolveWith(w, campaign, gap));
    expect([c.outcome, c.void_reason]).toEqual([P.Outcome.Void, P.VoidReason.StaleFeed]);
  });

  test("a day after the deadline with no first update, anyone voids it", async () => {
    const w = await closeWorld();
    const { campaign, deadline } = await openClose(w);
    setClock(w.client, { unixTimestamp: deadline + P.DAY });
    expectError(await resolveWith(w, campaign, P.PROGRAM_ID as Address), "NotResolvableYet");
    setClock(w.client, { unixTimestamp: deadline + P.DAY + 1n });
    const { campaign: c } = recorded(w, campaign, await resolveWith(w, campaign, P.PROGRAM_ID as Address));
    expect([c.outcome, c.void_reason]).toEqual([P.Outcome.Void, P.VoidReason.StaleFeed]);
  });
});
