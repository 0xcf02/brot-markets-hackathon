/**
 * Purpose: what the tests of Sprint 25 share (V5-PROGRAM-SPEC sections 5.2 and 5.3): a world with a house opener, a
 *          credits authority and a KOL besides the opening world's admin, team key and creator; a KOL's grant and the
 *          close of its record, the record read back through the kit's own layout; and the two free openings on the
 *          default question, built by the SDK's builders (so every test on these paths runs them against the program),
 *          with a slot or the bytes changed for the negative tests. An enum byte out of range, which the SDK cannot
 *          encode, goes through the kit's raw builders (./instructions-25.ts) for the program's own refusal. And a
 *          default campaign resolved NO, into its review window.
 * Version: 0.1.1 (Sprint 27: `setRoles` names the voucher authority too)
 * Sprint:  25 (house campaigns and Levain credits); 27
 */
import { type Address, type Instruction, type KeyPairSigner } from "@solana/kit";

import {
  buildCreditsClose,
  buildCreditsSet,
  buildHouseOpenCampaign,
  buildOpenWithCredit,
  buildResolveCampaign,
  buildSetRoles,
} from "@brot/sdk/tx";

import { BTC_PRICE, readCampaign } from "./flows";
import * as I from "./instructions";
import * as I25 from "./instructions-25";
import { decode } from "./layouts";
import { openArgs, openingWorld, type OpeningWorld, type Tamper } from "./opening";
import * as P from "./program";
import { accountData, expectOk, fundedWallet, send, setPriceAccount, setTime, type World } from "./setup";
import { OPENING_CREDITS } from "./structs-v5";

/** 2027-03-16 00:00:00 UTC: the Levain's expiry (section 5.2). */
export const LEVAIN_EXPIRES = 1_805_155_200n;
/** Level 3's package, the ceiling's defaults (spec 1.0 section 3.2). */
export const CEILING = { loaf: 15, batch: 10, bakery: 5 } as const;

export type RolesWorld = OpeningWorld & { opener: KeyPairSigner; authority: KeyPairSigner; kol: KeyPairSigner };

/** The roles the admin names (`admin_set_roles`); a role left out is zero (none). */
export async function setRoles(
  w: World,
  admin: KeyPairSigner,
  roles: { opener?: Address; authority?: Address; voucher?: Address },
) {
  const roleKeys = {
    creditsAuthority: roles.authority ?? P.SYSTEM_PROGRAM_ID,
    houseOpener: roles.opener ?? P.SYSTEM_PROGRAM_ID,
    voucherAuthority: roles.voucher ?? P.SYSTEM_PROGRAM_ID,
  };
  expectOk(await send(w, [await buildSetRoles({ cluster: "devnet", admin, roles: roleKeys })]));
}

/** The opening world with a house opener and a credits authority named, and a KOL holding 100 SOL and no record. */
export async function rolesWorld(): Promise<RolesWorld> {
  const w = await openingWorld();
  const [opener, authority, kol] = [await fundedWallet(w), await fundedWallet(w), await fundedWallet(w)];
  await setRoles(w, w.admin, { opener: opener.address, authority: authority.address });
  return { ...w, opener, authority, kol };
}

export type Grant = {
  loaf?: number;
  batch?: number;
  bakery?: number;
  level?: number;
  expiresAt?: bigint;
  expectedRevision?: number;
};

/** `credits_set` for `creator`: level 1's package by default (5 Loaf, 1 Batch), valid to the Levain's end, revision 0. */
export const grantIx = (authority: KeyPairSigner, creator: Address, g: Grant = {}) =>
  buildCreditsSet({
    authority,
    grant: {
      creator,
      loaf: g.loaf ?? 5,
      batch: g.batch ?? 1,
      bakery: g.bakery ?? 0,
      level: g.level ?? 1,
      expiresAt: g.expiresAt ?? LEVAIN_EXPIRES,
      expectedRevision: g.expectedRevision ?? 0,
    },
  });

export const grant = async (w: World, authority: KeyPairSigner, creator: Address, g: Grant = {}) =>
  send(w, [await grantIx(authority, creator, g)]);

/** `credits_close` of `creator`'s record, its rent to `rentPayer`. */
export const closeCreditsIx = (authority: KeyPairSigner, creator: Address, rentPayer: Address) =>
  buildCreditsClose({ authority, creator, rentPayer });

/** `creator`'s record as the kit's layout reads it, or `null` when the account holds no data. */
export async function readCredits(w: World, creator: Address): Promise<Record<string, any> | null> {
  const account = w.client.svm.getAccount(await P.creditsPda(creator));
  if (!account.exists || account.data.length === 0) return null;
  return decode(OPENING_CREDITS, accountData(w, await P.creditsPda(creator)));
}

/** Slots a negative test points elsewhere, by name; the free openings' indexes differ by the credits slot. */
export type FreeSlots = { metric?: Address; solUsd?: Address; question?: Address; curveConfig?: Address };

function withSlots(ix: Instruction, s: FreeSlots, credit: boolean): Instruction {
  const at = credit ? { question: 5, metric: 6, solUsd: 7 } : { question: 4, metric: 5, solUsd: 6 };
  let out = ix;
  if (s.question) out = I.withSlot(out, at.question, { address: s.question });
  if (s.solUsd) out = I.withSlot(out, at.solUsd, { address: s.solUsd });
  return out;
}

/** The question of `openArgs(w, over)` in the free openings' shape: no price, nothing to pay. */
function asked(w: World, over: Partial<I.OpenArgs>) {
  const a = openArgs(w, over);
  const question = {
    id: a.id,
    kind: a.kind ?? P.ReaderKind.PriceTouch,
    direction: a.direction ?? P.Direction.Above,
    feedId: a.feedId,
    target: a.target,
    deadlineAt: a.deadlineAt,
    epoch: a.epoch ?? 0n,
    expectedParamsVersion: a.expectedParamsVersion ?? 0,
  };
  return { a, question };
}

/** Whether the SDK's builders can encode `a`'s enum bytes (CLAUDE.md: they cannot encode a kind of 6 or a direction of 2). */
const encodable = (a: I.OpenArgs) => (a.kind ?? 0) <= 5 && (a.direction ?? 0) <= 1 && (a.tier ?? 1) <= 3;

/** Sends one `house_open_campaign` by `opener` on the default question (`over` as `tryOpen` takes it). */
export async function tryHouseOpen(
  w: World,
  opener: KeyPairSigner,
  over: Partial<I.OpenArgs> = {},
  options: { slots?: FreeSlots; tamper?: Tamper } = {},
) {
  const { a, question } = asked(w, over);
  const slots = options.slots ?? {};
  const built = encodable(a)
    ? await buildHouseOpenCampaign({
        opener,
        args: question,
        metricAccount: slots.metric,
        curveConfig: slots.curveConfig,
      })
    : await I25.houseOpenIx(opener, a, slots);
  const ix = withSlots(options.tamper ? await options.tamper(built, a) : built, slots, false);
  const campaign = await P.campaignPda(a.id);
  return { sent: await send(w, [ix]), args: a, campaign, vault: await P.vaultPda(campaign) };
}

/** Sends one `user_open_with_credit` by `creator` for a credit of `tier` (the Loaf's by default). */
export async function tryCreditOpen(
  w: World,
  creator: KeyPairSigner,
  over: Partial<I.OpenArgs> = {},
  options: { slots?: FreeSlots; tamper?: Tamper } = {},
) {
  const { a, question } = asked(w, over);
  const slots = options.slots ?? {};
  const tier = (over.tier ?? P.Tier.Loaf) as 1 | 2 | 3;
  const built = encodable(a)
    ? await buildOpenWithCredit({
        creator,
        args: { ...question, tier },
        metricAccount: slots.metric,
        curveConfig: slots.curveConfig,
      })
    : await I25.openWithCreditIx(creator, { ...a, tier }, slots);
  const ix = withSlots(options.tamper ? await options.tamper(built, a) : built, slots, true);
  const campaign = await P.campaignPda(a.id);
  return { sent: await send(w, [ix]), args: a, campaign, vault: await P.vaultPda(campaign) };
}

/** `tryHouseOpen` or `tryCreditOpen` that must succeed. */
export async function houseOpened(w: World, opener: KeyPairSigner, over: Partial<I.OpenArgs> = {}) {
  const opened = await tryHouseOpen(w, opener, over);
  expectOk(opened.sent);
  return opened;
}
export async function creditOpened(w: World, creator: KeyPairSigner, over: Partial<I.OpenArgs> = {}) {
  const opened = await tryCreditOpen(w, creator, over);
  expectOk(opened.sent);
  return opened;
}

/** A default campaign resolved NO: BTC/USD below its 110% target, read 100 s after the deadline; then in review. */
export async function resolveNo(w: World, campaign: Address) {
  const deadline = readCampaign(w, campaign).deadline_at as bigint;
  setTime(w.client, deadline + 120n);
  const posted = { price: BTC_PRICE, conf: 0n, publishTime: deadline + 100n, postedSlot: w.client.svm.getClock().slot };
  setPriceAccount(w.client, P.BTC_USD_ACCOUNT, "pyth-btc-usd-devnet", posted);
  expectOk(await send(w, [buildResolveCampaign({ campaign, metricAccount: P.BTC_USD_ACCOUNT })]));
}
