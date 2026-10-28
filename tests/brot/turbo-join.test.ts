/**
 * Purpose: a join with the Turbo on the binary (V5-PROGRAM-SPEC 1.0.5 section 5.7; Sprint 28): the surcharge,
 *          `floor(amount × 5%)` at the campaign's copied rate, paid on top from the baker's wallet into the vault (a
 *          voucher join's too, its entry still from the voucher), flagged TURBO on the `Join`, bookkept per side in
 *          the `Join`, the `Entry` and the campaign and never in the pools, named by `EntryAdded` and `VoucherUsed`.
 *          Refused, with nothing moved: a surcharge above the signed `max_turbo_lamports` (`TurboAboveMaxLamports`),
 *          a zero surcharge (`TurboTooSmall`), and a Turbo while the TURBO switch is off (`FeatureDisabled`), which
 *          leaves a join without Turbo untouched. Runs after the SBF build.
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { DEFAULT_LIMITS, DEFAULT_SWITCHES, join, readCampaign, readEntry } from "./flows";
import * as I from "./instructions";
import { decode, layoutSize } from "./layouts";
import * as P from "./program";
import { accountData, balance, expectError, expectOk, rentFor, send } from "./setup";
import { ENTRY, JOIN } from "./structs";
import { surcharge, turboJoin } from "./turbo-support";
import { load, opened, spend, switchesIx, voucherWorld } from "./vouchers";

const SOL = P.SOL;
const TURBO = P.FEATURE.Turbo;

const readJoin = async (w: Parameters<typeof readEntry>[0], campaign: Address, baker: Address, index = 0) =>
  decode(JOIN, accountData(w, await P.joinPda(campaign, baker, index)));

describe("a join with the Turbo", () => {
  test("pays 5% on top into the vault, flagged TURBO, bookkept per side apart from the pools", async () => {
    const w = await voucherWorld();
    const { campaign, vault } = await opened(w);
    const amount = 2n * SOL + 7n;
    const turbo = surcharge(amount);
    expect(turbo).toBe(100_000_000n);
    const [bakerBefore, vaultBefore] = [balance(w, w.baker.address), balance(w, vault)];
    const sent = expectOk(await turboJoin(w, w.baker, campaign, P.Side.Yes, amount));
    const rents = rentFor(w, layoutSize(ENTRY)) + rentFor(w, layoutSize(JOIN));
    expect(bakerBefore - balance(w, w.baker.address)).toBe(amount + turbo + rents);
    expect(balance(w, vault) - vaultBefore).toBe(amount + turbo);
    expect(readCampaign(w, campaign)).toMatchObject({ pool_yes: amount, turbo_yes: turbo, turbo_no: 0n });
    expect(await readEntry(w, campaign, w.baker.address)).toMatchObject({ amount_yes: amount, turbo_yes: turbo });
    const record = await readJoin(w, campaign, w.baker.address);
    expect(record).toMatchObject({ amount, turbo_amount: turbo });
    expect(Number(record.flags) & P.JOIN_FLAG.Turbo).toBe(P.JOIN_FLAG.Turbo);
    expect(sent.events[0].data).toMatchObject({ amount, turbo_amount: turbo });

    // A second join on NO without the Turbo: no flag, nothing on the NO side's Turbo.
    expectOk(await join(w, w.baker, campaign, { side: P.Side.No, amount: SOL, expectedEntryTotal: amount }));
    expect(Number((await readJoin(w, campaign, w.baker.address, 1)).flags) & P.JOIN_FLAG.Turbo).toBe(0);
    expect(readCampaign(w, campaign)).toMatchObject({ pool_no: SOL, turbo_yes: turbo, turbo_no: 0n });
  });

  test("a voucher join's Turbo comes from the baker's own SOL, its entry from the voucher", async () => {
    const w = await voucherWorld();
    const { campaign, vault } = await opened(w);
    expectOk(await load(w, w.voucherAuthority, w.baker.address, SOL));
    const turbo = surcharge(SOL);
    const [bakerBefore, vaultBefore] = [balance(w, w.baker.address), balance(w, vault)];
    const sent = expectOk(await spend(w, w.baker, campaign, { side: P.Side.No, maxTurboLamports: turbo }));
    const rents = rentFor(w, layoutSize(ENTRY)) + rentFor(w, layoutSize(JOIN));
    expect(bakerBefore - balance(w, w.baker.address)).toBe(turbo + rents);
    expect(balance(w, vault) - vaultBefore).toBe(SOL + turbo);
    expect(readCampaign(w, campaign)).toMatchObject({ pool_no: SOL, voucher_no: SOL, turbo_no: turbo });
    const flags = Number((await readJoin(w, campaign, w.baker.address)).flags);
    expect(flags & (P.JOIN_FLAG.Turbo | P.JOIN_FLAG.Voucher)).toBe(P.JOIN_FLAG.Turbo | P.JOIN_FLAG.Voucher);
    expect(sent.events[0]).toMatchObject({ name: "VoucherUsed", data: { amount: SOL, turbo_amount: turbo } });
  });

  test("a surcharge above the signed bound is refused, on both joins, and the exact bound joins", async () => {
    const w = await voucherWorld();
    const { campaign, vault } = await opened(w);
    const amount = 3n * SOL;
    const watched = [w.baker.address, vault];
    const before = watched.map((a) => balance(w, a));
    const short = { side: P.Side.Yes, amount, maxTurboLamports: surcharge(amount) - 1n };
    expectError(await join(w, w.baker, campaign, short), "TurboAboveMaxLamports");
    expectOk(await load(w, w.voucherAuthority, w.baker.address, SOL));
    expectError(await spend(w, w.baker, campaign, { maxTurboLamports: surcharge(SOL) - 1n }), "TurboAboveMaxLamports");
    expect(watched.map((a) => balance(w, a))).toEqual(before);
    expectOk(await turboJoin(w, w.baker, campaign, P.Side.Yes, amount));
    // A bound above the surcharge charges the surcharge, never the bound.
    expectOk(await spend(w, w.baker, campaign, { maxTurboLamports: 10n * SOL }));
    expect(readCampaign(w, campaign).turbo_yes).toBe(surcharge(amount) + surcharge(SOL));
  });

  test("a zero surcharge is refused: a campaign that copied a rate of 0 sells no Turbo", async () => {
    const w = await voucherWorld();
    expectOk(await send(w, [await I.setLimitsIx(w.admin, { ...DEFAULT_LIMITS, turbo_surcharge_bps: 0 })]));
    const { campaign } = await opened(w);
    expect(readCampaign(w, campaign).turbo_surcharge_bps).toBe(0);
    expectError(
      await join(w, w.baker, campaign, { side: P.Side.No, amount: SOL, maxTurboLamports: SOL }),
      "TurboTooSmall",
    );
    // The rate raised later is not this campaign's: it still sells none; a join without the Turbo goes through.
    expectOk(await send(w, [await I.setLimitsIx(w.admin, DEFAULT_LIMITS)]));
    expectError(
      await join(w, w.baker, campaign, { side: P.Side.No, amount: SOL, maxTurboLamports: SOL }),
      "TurboTooSmall",
    );
    expectOk(await join(w, w.baker, campaign, { side: P.Side.No, amount: SOL }));
  });

  test("the TURBO switch off refuses only a new Turbo; a join without it goes on, and so does the Turbo already in", async () => {
    const w = await voucherWorld();
    const { campaign } = await opened(w);
    expectOk(await turboJoin(w, w.baker, campaign, P.Side.Yes, SOL));
    expectOk(await send(w, [await switchesIx(w.admin, DEFAULT_SWITCHES.features_enabled & ~TURBO)]));
    const again = { side: P.Side.Yes, amount: SOL, expectedEntryTotal: SOL, maxTurboLamports: surcharge(SOL) };
    expectError(await join(w, w.baker, campaign, again), "FeatureDisabled");
    expectOk(await load(w, w.voucherAuthority, w.baker.address, SOL));
    expectError(await spend(w, w.baker, campaign, { maxTurboLamports: surcharge(SOL) }), "FeatureDisabled");
    expectOk(await join(w, w.baker, campaign, { ...again, maxTurboLamports: 0n }));
    expect(readCampaign(w, campaign)).toMatchObject({ pool_yes: 2n * SOL, turbo_yes: surcharge(SOL) });
  });
});
