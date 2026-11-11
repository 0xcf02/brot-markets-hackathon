/**
 * Purpose: the Turbo pool through settlement on the binary (V5-PROGRAM-SPEC 1.0.5 sections 5.7 and 8, I16; Sprint 28),
 *          every edge case of section 5.7: a Split with Turbo on both sides (Brot's 20% of the losing side's on-time
 *          Turbo collected with the fee, each winner paid pro rata and never less than its own Turbo), a Split with no
 *          Turbo winner (the losers' Turbo back less the fee), a Split with no losing Turbo (no fee, each Turbo back),
 *          OneSided (every Turbo back whole, no one-sided fee on it), a Refund (every Turbo back) and a late Turbo (back
 *          whole). Each payout equals the SDK's mirror (`turboOwed`), the snapshot is named by `CampaignFinalized`, and
 *          the campaign closes on its books with the Turbo's dust swept (I1′, I6′). Runs after the SBF build.
 */
import { describe, expect, test } from "bun:test";

import { SettleMode } from "@brot/sdk/read";
import { buildFinalizeCampaign, buildTallyLateJoins } from "@brot/sdk/tx";

import { BTC_PRICE, join, readCampaign } from "./flows";
import { resolveNo } from "./free-openings";
import { setBtc } from "./invariant-harness";
import { resolveWith } from "./price-support";
import * as P from "./program";
import { expectOk, fundedWallet, now, send, setTime } from "./setup";
import { closesWithTurbo, settledTurbo, surcharge, turboJoin } from "./turbo-support";
import { opened, resolveVoid, tallyAndFinalize, voucherWorld } from "./vouchers";

const SOL = P.SOL;
/** The YES touch: the 110% target crossed by 1%. */
const TOUCH = (BTC_PRICE * 11n * 101n) / (10n * 100n);

/** A world, a campaign and three funded bakers. */
async function three() {
  const w = await voucherWorld();
  const { campaign } = await opened(w);
  return { w, campaign, bakers: [w.baker, await fundedWallet(w), await fundedWallet(w)] };
}

const finalized = (sent: Awaited<ReturnType<typeof send>>) =>
  sent.ok ? sent.events.find((e) => e.name === "CampaignFinalized")?.data : undefined;

describe("the Turbo pool follows the campaign's settle mode (section 5.7)", () => {
  test("a Split: 20% of the losing side's Turbo to Brot, the rest pro rata to the winners, never below their own", async () => {
    const { w, campaign, bakers } = await three();
    const [a, b, c] = bakers;
    // NO wins: a and b on NO with Turbo, c on YES with Turbo and a NO-side join without.
    expectOk(await turboJoin(w, a, campaign, P.Side.No, 3n * SOL));
    expectOk(await turboJoin(w, b, campaign, P.Side.No, SOL + 333n));
    expectOk(await turboJoin(w, c, campaign, P.Side.Yes, 7n * SOL));
    await resolveNo(w, campaign);
    const tW = surcharge(3n * SOL) + surcharge(SOL + 333n);
    const tL = surcharge(7n * SOL);
    const fee = (tL * 2_000n) / 10_000n;
    await tallyAndFinalize(w, campaign, [a.address, b.address, c.address]);
    const c0 = readCampaign(w, campaign);
    expect(c0).toMatchObject({ settle_mode: SettleMode.Split, turbo_fee: fee, turbo_distributable: tW + tL - fee });
    const back = [await settledTurbo(w, campaign, a.address), await settledTurbo(w, campaign, b.address)];
    expect(back[0]).toBeGreaterThanOrEqual(surcharge(3n * SOL));
    expect(back[1]).toBeGreaterThanOrEqual(surcharge(SOL + 333n));
    expect(await settledTurbo(w, campaign, c.address)).toBe(0n);
    const dust = await closesWithTurbo(w, campaign);
    expect(dust).toBe(tW + tL - fee - back[0] - back[1]);
    expect(dust < 2n).toBe(true);
  });

  test("the snapshot is named by CampaignFinalized: T_W, T_L, the Turbo fee and the pool", async () => {
    const { w, campaign, bakers } = await three();
    const [a, b] = bakers;
    expectOk(await turboJoin(w, a, campaign, P.Side.No, 2n * SOL));
    expectOk(await turboJoin(w, b, campaign, P.Side.Yes, 4n * SOL));
    await resolveNo(w, campaign);
    for (const baker of [a, b])
      expectOk(await send(w, [await buildTallyLateJoins({ campaign, baker: baker.address, from: 0, to: 1 })]));
    setTime(w.client, (readCampaign(w, campaign).review_ends_at as bigint) + 1n);
    const event = finalized(await send(w, [await buildFinalizeCampaign({ campaign })]));
    const [tW, tL] = [surcharge(2n * SOL), surcharge(4n * SOL)];
    expect(event).toMatchObject({ turbo_winning: tW, turbo_losing: tL, turbo_fee: tL / 5n });
    expect(event?.turbo_distributable).toBe(tW + tL - tL / 5n);
  });

  test("a Split with no Turbo winner: each losing Turbo back less the 20% fee", async () => {
    const { w, campaign, bakers } = await three();
    const [a, b, c] = bakers;
    // The winner joins without the Turbo; the losers with it.
    expectOk(await join(w, a, campaign, { side: P.Side.No, amount: 2n * SOL }));
    expectOk(await turboJoin(w, b, campaign, P.Side.Yes, SOL));
    expectOk(await turboJoin(w, c, campaign, P.Side.Yes, 3n * SOL));
    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, [a.address, b.address, c.address]);
    const tL = surcharge(SOL) + surcharge(3n * SOL);
    const fee = (tL * 2_000n) / 10_000n;
    expect(readCampaign(w, campaign)).toMatchObject({ turbo_fee: fee, turbo_distributable: tL - fee });
    expect(await settledTurbo(w, campaign, a.address)).toBe(0n);
    expect(await settledTurbo(w, campaign, b.address)).toBe(((tL - fee) * surcharge(SOL)) / tL);
    expect(await settledTurbo(w, campaign, c.address)).toBe(((tL - fee) * surcharge(3n * SOL)) / tL);
    expect(await closesWithTurbo(w, campaign)).toBeLessThan(2n);
  });

  test("a Split with no losing Turbo: no fee, each winning Turbo back exactly", async () => {
    const { w, campaign, bakers } = await three();
    const [a, b] = bakers;
    expectOk(await turboJoin(w, a, campaign, P.Side.No, 2n * SOL));
    expectOk(await join(w, b, campaign, { side: P.Side.Yes, amount: SOL }));
    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, [a.address, b.address]);
    expect(readCampaign(w, campaign)).toMatchObject({ settle_mode: SettleMode.Split, turbo_fee: 0n });
    expect(await settledTurbo(w, campaign, a.address)).toBe(surcharge(2n * SOL));
    expect(await settledTurbo(w, campaign, b.address)).toBe(0n);
    expect(await closesWithTurbo(w, campaign)).toBe(0n);
  });

  test("OneSided: every Turbo back whole, with no Turbo fee and no one-sided fee on it", async () => {
    const { w, campaign, bakers } = await three();
    const [a, b] = bakers;
    expectOk(await turboJoin(w, a, campaign, P.Side.Yes, 2n * SOL));
    expectOk(await turboJoin(w, b, campaign, P.Side.Yes, 5n * SOL));
    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, [a.address, b.address]);
    expect(readCampaign(w, campaign)).toMatchObject({ settle_mode: SettleMode.OneSided, turbo_fee: 0n });
    expect(await settledTurbo(w, campaign, a.address)).toBe(surcharge(2n * SOL));
    expect(await settledTurbo(w, campaign, b.address)).toBe(surcharge(5n * SOL));
    expect(await closesWithTurbo(w, campaign)).toBe(0n);
  });

  test("a Refund (a stale-feed void): every Turbo back whole", async () => {
    const { w, campaign, bakers } = await three();
    const [a, b] = bakers;
    expectOk(await turboJoin(w, a, campaign, P.Side.Yes, 2n * SOL));
    expectOk(await turboJoin(w, b, campaign, P.Side.No, SOL));
    await resolveVoid(w, campaign);
    await tallyAndFinalize(w, campaign, [a.address, b.address]);
    expect(readCampaign(w, campaign)).toMatchObject({ settle_mode: SettleMode.Refund, turbo_fee: 0n });
    expect(await settledTurbo(w, campaign, a.address)).toBe(surcharge(2n * SOL));
    expect(await settledTurbo(w, campaign, b.address)).toBe(surcharge(SOL));
    expect(await closesWithTurbo(w, campaign)).toBe(0n);
  });

  test("a late Turbo comes back whole and stays out of the pool", async () => {
    const { w, campaign, bakers } = await three();
    const [a, b, late] = bakers;
    expectOk(await turboJoin(w, a, campaign, P.Side.Yes, 2n * SOL));
    expectOk(await turboJoin(w, b, campaign, P.Side.No, SOL));
    // The late baker joins NO with the Turbo; the YES proof is dated at that join, so the join is late (question 7).
    setTime(w.client, now(w.client) + 10n);
    setBtc(w, BTC_PRICE, now(w.client) - 5n);
    const at = now(w.client);
    expectOk(await turboJoin(w, late, campaign, P.Side.No, 4n * SOL));
    setBtc(w, TOUCH, at);
    expectOk(await resolveWith(w, campaign));
    setTime(w.client, at + 61n);
    await tallyAndFinalize(w, campaign, [a.address, b.address, late.address]);
    const [tW, tL] = [surcharge(2n * SOL), surcharge(SOL)];
    expect(readCampaign(w, campaign)).toMatchObject({
      ...{ outcome: P.Outcome.Yes, late_turbo_no: surcharge(4n * SOL), turbo_no: tL + surcharge(4n * SOL) },
      ...{ turbo_fee: tL / 5n, turbo_distributable: tW + tL - tL / 5n },
    });
    expect(await settledTurbo(w, campaign, late.address)).toBe(surcharge(4n * SOL));
    expect(await settledTurbo(w, campaign, a.address)).toBe(tW + tL - tL / 5n);
    expect(await settledTurbo(w, campaign, b.address)).toBe(0n);
    expect(await closesWithTurbo(w, campaign)).toBe(0n);
  });
});
