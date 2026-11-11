/**
 * Purpose: the MVP's switches in the rehearsal, one at a time (scripts/surfpool/switches.ts; Sprint 37 lane s37c):
 *          turned on, the act it gates done once, turned off, the same act refused (`FeatureDisabled`), and what the
 *          program still takes with it off (a plain join after the Turbo, a grant of zeros and the record's close after
 *          the credits). The V1 switches and the kind are in switches-v1.ts. Every campaign, voucher and credit made
 *          here is left for the settlement half (switches-settle.ts), which runs with every switch off.
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import { creditsAddress, decodeOpeningCredits, Side, voucherAddress } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import * as P from "../../tests/brot/program";
import { account, clock, expectOk, send } from "../validator/rpc";
import { refreshPrices } from "../validator/world";
import { bake, join, openHouse, openPaid, openWithCredit, type Opened } from "./switches-open";
import { flip, readConfigOf, refused, SOL, wallet, type SwitchWorld } from "./switches-world";

const OFF = "FeatureDisabled";

/**
 * The world's campaigns and vouchers, every wallet that may be paid, and the fix round's outcomes for the settlement
 * half: the campaign the YES proof touches, the one a team key voids, and the two USDC winners who cannot take a payout
 * as is (one with no USDC account, which opens its own; one frozen, thawed later).
 */
export type Made = {
  campaigns: Opened[];
  vouchers: Address[];
  parties: Address[];
  yes?: Address;
  voided?: Address;
  usdcMissing?: KeyPairSigner;
  usdcFrozen?: Address;
};

export async function paidWithBakers(
  w: SwitchWorld,
  made: Made,
  label: string,
  o: Parameters<typeof openPaid>[2] = {},
) {
  const creator = await wallet(w, 50n, o?.usdc ? 2_000n * 1_000_000n : undefined);
  const { sent, campaign } = await openPaid(w, creator, o);
  expectOk(sent, `${label}: the opening`);
  const parties = [
    creator.address,
    ...(o?.coCreator ? [o.coCreator.signer.address] : []),
    ...(await bake(w, campaign, o?.usdc, o?.solFeed ? P.SOL_USD_ACCOUNT : undefined)),
  ];
  made.campaigns.push({ label, campaign, usdc: o?.usdc === true, parties });
  made.parties.push(...parties);
  return { creator, campaign };
}

/** Two plain Loafs for the fix round's outcomes: one the YES proof touches, one voided by its stale feed. */
export async function outcomes(w: SwitchWorld, made: Made) {
  made.yes = (await paidWithBakers(w, made, "a Loaf that resolves YES", { targetPct: 105n })).campaign;
  // On SOL/USD, whose sponsored account the settlement half leaves stale past the deadline: `StaleFeed`, a void.
  made.voided = (await paidWithBakers(w, made, "a Loaf voided by a stale feed", { solFeed: true })).campaign;
}

/** PriceTouch on (the kind every campaign here uses), and SPONSOR: a prize added, then refused once off. */
export async function sponsor(w: SwitchWorld, made: Made) {
  await flip(w, "kind PriceTouch on", { kindsOn: ["price-touch"] });
  await flip(w, "SPONSOR on", { on: ["sponsor"] });
  const { campaign } = await paidWithBakers(w, made, "a paid Loaf with a prize");
  const add = async (who: Awaited<ReturnType<typeof wallet>>) => {
    await refreshPrices(w.rpc);
    const version = (await readConfigOf(w.rpc)).paramsVersion;
    const ix = await B.buildSponsorAddPrize({
      sponsor: who,
      campaign,
      usd: 500n,
      maxLamports: 100n * SOL,
      expectedParamsVersion: version,
    });
    return send(w.rpc, who, [ix]);
  };
  const [first, second] = [await wallet(w, 50n), await wallet(w, 50n)];
  made.parties.push(first.address, second.address);
  expectOk(await add(first), "sponsor_add_prize with SPONSOR on");
  await flip(w, "SPONSOR off", { off: ["sponsor"] });
  refused(w, await add(second), OFF, "sponsor_add_prize with SPONSOR off");
  return campaign;
}

/** SEEDER: a seeder's join on the campaign `on`, then another seeder refused once off. */
export async function seeder(w: SwitchWorld, made: Made, on: Address) {
  await flip(w, "SEEDER on", { on: ["seeder"] });
  const seed = async (who: Awaited<ReturnType<typeof wallet>>) => {
    await refreshPrices(w.rpc);
    const version = (await readConfigOf(w.rpc)).paramsVersion;
    const ix = await B.buildSeederJoinCampaign({
      ...{ seeder: who, campaign: on, metricAccount: P.BTC_USD_ACCOUNT, side: Side.Yes, usd: 500n },
      ...{
        maxLamports: 100n * SOL,
        minReturnBps: 0,
        expectedEntryTotal: 0n,
        expectedParamsVersion: version,
        joinIndex: 0,
      },
    });
    return send(w.rpc, who, [ix]);
  };
  const [first, second] = [await wallet(w, 50n), await wallet(w, 50n)];
  made.parties.push(first.address, second.address);
  expectOk(await seed(first), "seeder_join_campaign with SEEDER on");
  await flip(w, "SEEDER off", { off: ["seeder"] });
  refused(w, await seed(second), OFF, "seeder_join_campaign with SEEDER off");
}

/** TURBO: a Turbo join on `on`, then a Turbo join refused once off while a plain join still lands. */
export async function turbo(w: SwitchWorld, made: Made, on: Address) {
  await flip(w, "TURBO on", { on: ["turbo"] });
  const [first, second] = [await wallet(w, 20n), await wallet(w, 20n)];
  made.parties.push(first.address, second.address);
  expectOk(await join(w, first, on, Side.No, SOL, { maxTurbo: SOL }), "a Turbo join with TURBO on");
  await flip(w, "TURBO off", { off: ["turbo"] });
  refused(w, await join(w, second, on, Side.Yes, SOL, { maxTurbo: SOL }), OFF, "a Turbo join with TURBO off");
  expectOk(await join(w, second, on, Side.Yes, SOL), "a plain join with TURBO off still lands");
}

/** VOUCHER: two vouchers loaded, one spent on `on`; once off the other cannot be spent nor a third loaded. */
export async function voucher(w: SwitchWorld, made: Made, on: Address) {
  await flip(w, "VOUCHER on", { on: ["voucher"] });
  const baker = await wallet(w, 5n);
  made.parties.push(baker.address, w.voucherAuthority.address);
  const load = async (nonce: bigint) =>
    send(w.rpc, w.voucherAuthority, [
      await B.buildVoucherLoad({ loader: w.voucherAuthority, baker: baker.address, lamports: SOL / 2n, nonce }),
    ]);
  const spend = async (nonce: bigint) => {
    await refreshPrices(w.rpc);
    const ix = await B.buildJoinWithVoucher({
      ...{ baker, campaign: on, metricAccount: P.BTC_USD_ACCOUNT, nonce, loader: w.voucherAuthority.address },
      ...{ side: Side.No, minReturnBps: 0, expectedEntryTotal: 0n, joinIndex: 0 },
    });
    return send(w.rpc, baker, [ix]);
  };
  expectOk(await load(1n), "voucher_load 1 with VOUCHER on");
  expectOk(await load(2n), "voucher_load 2 with VOUCHER on");
  expectOk(await spend(1n), "user_join_with_voucher (voucher 1) with VOUCHER on");
  await flip(w, "VOUCHER off", { off: ["voucher"] });
  refused(w, await spend(2n), OFF, "user_join_with_voucher (voucher 2) with VOUCHER off");
  refused(w, await load(3n), OFF, "voucher_load with VOUCHER off");
  made.vouchers.push(await voucherAddress(baker.address, 2n));
}

/** CREDITS: a grant and a credit opening; once off a second grant and the second credit are refused, while a grant of
 * zeros (the removal, FD 2026-10-26) and the record's close still pass. */
export async function credits(w: SwitchWorld, made: Made) {
  await flip(w, "CREDITS on", { on: ["credits"] });
  const kol = await wallet(w, 50n);
  const other = await wallet(w, 1n);
  const expiresAt = (await clock(w.rpc)).unixTimestamp + 30n * P.DAY;
  const record = async (who: Address) => decodeOpeningCredits((await account(w.rpc, await creditsAddress(who)))!);
  const grant = async (creator: Address, loaf: number, expectedRevision: number) =>
    send(w.rpc, w.creditsAuthority, [
      await B.buildCreditsSet({
        authority: w.creditsAuthority,
        grant: { creator, loaf, batch: 0, bakery: 0, level: 1, expiresAt, expectedRevision },
      }),
    ]);
  expectOk(await grant(kol.address, 2, 0), "credits_set (two Loaf credits) with CREDITS on");
  const { sent, campaign } = await openWithCredit(w, kol);
  expectOk(sent, "user_open_with_credit with CREDITS on");
  const parties = [kol.address, ...(await bake(w, campaign))];
  made.campaigns.push({ label: "a credit opening", campaign, usdc: false, parties });
  made.parties.push(...parties, w.creditsAuthority.address);
  await flip(w, "CREDITS off", { off: ["credits"] });
  refused(w, await grant(other.address, 1, 0), OFF, "credits_set (a new grant) with CREDITS off");
  refused(w, (await openWithCredit(w, kol)).sent, OFF, "user_open_with_credit with CREDITS off");
  expectOk(await grant(kol.address, 0, (await record(kol.address)).revision), "a grant of zeros with CREDITS off");
  const close = await B.buildCreditsClose({
    authority: w.creditsAuthority,
    creator: kol.address,
    rentPayer: w.creditsAuthority.address,
  });
  expectOk(await send(w.rpc, w.creditsAuthority, [close]), "credits_close with CREDITS off");
}

/** HOUSE: a house opening, then refused once off. */
export async function house(w: SwitchWorld, made: Made) {
  await flip(w, "HOUSE on", { on: ["house"] });
  const { sent, campaign } = await openHouse(w);
  expectOk(sent, "house_open_campaign with HOUSE on");
  const parties = [w.houseOpener.address, ...(await bake(w, campaign))];
  made.campaigns.push({ label: "a house campaign", campaign, usdc: false, parties });
  made.parties.push(...parties);
  await flip(w, "HOUSE off", { off: ["house"] });
  refused(w, (await openHouse(w)).sent, OFF, "house_open_campaign with HOUSE off");
}
