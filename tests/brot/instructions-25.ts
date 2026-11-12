/**
 * Purpose: the kit's hand-written layouts and builders of Sprint 25's four instructions (V5-PROGRAM-SPEC sections 4.2,
 *          5.2 and 5.3), the independent oracle tests/brot/idl.test.ts holds to the IDL and tests/sdk/builders.test.ts
 *          holds the SDK's builders to, byte for byte: `credits_set` (33), `credits_close` (34),
 *          `user_open_with_credit` (35) and `house_open_campaign` (36), with their accounts in the order of
 *          programs/brot-markets/src/instructions/interface.rs.
 * Version: 0.1.0
 * Sprint:  25 (house campaigns and Levain credits; out of the scaffold's stub table)
 */
import { type Address, type TransactionSigner } from "@solana/kit";

import { data, eventSlots, ix, ro, rw, signer, type OpenArgs } from "./instructions";
import { encode, type Layout } from "./layouts";
import * as P from "./program";
import { questionKeyOf } from "./question";

/** `CreditsSetArgs`, 51 bytes. */
export const CREDITS_SET_ARGS: Layout = [
  ["creator", "pubkey"],
  ["loaf", "u16"],
  ["batch", "u16"],
  ["bakery", "u16"],
  ["level", "u8"],
  ["expires_at", "i64"],
  ["expected_revision", "u32"],
];
/** The question an opening asks, as the free openings carry it after their own leading fields. */
const QUESTION: Layout = [
  ["kind", "u8"],
  ["direction", "u8"],
  ["feed_id", { bytes: 32 }],
  ["target", "i128"],
  ["deadline_at", "i64"],
  ["epoch", "u64"],
  ["expected_params_version", "u32"],
];
/** `OpenWithCreditArgs`, 114 bytes: V1's co-creator and its split, then the currency (Sprint 29). */
export const OPEN_WITH_CREDIT_ARGS: Layout = [
  ["id", "u64"],
  ["tier", "u8"],
  ...QUESTION,
  ["co_creator", "pubkey"],
  ["co_creator_share_bps", "u16"],
  ["currency", "u8"],
];
/** `HouseOpenArgs`, 79 bytes: no tier, nothing to pay; the currency appended (Sprint 29). */
export const HOUSE_OPEN_ARGS: Layout = [["id", "u64"], ...QUESTION, ["currency", "u8"]];

export type Grant = {
  creator: Address;
  loaf: number;
  batch: number;
  bakery: number;
  level: number;
  expiresAt: bigint;
  expectedRevision: number;
};

/** `credits_set`: the authority signs and pays a new record's rent; the config is read. */
export async function creditsSetIx(authority: TransactionSigner, g: Grant) {
  const args = encode(CREDITS_SET_ARGS, {
    creator: g.creator,
    loaf: g.loaf,
    batch: g.batch,
    bakery: g.bakery,
    level: g.level,
    expires_at: g.expiresAt,
    expected_revision: g.expectedRevision,
  });
  const accounts = [signer(authority, true), ro(await P.configPda()), rw(await P.creditsPda(g.creator))];
  accounts.push(ro(P.SYSTEM_PROGRAM_ID), ...eventSlots());
  return ix(accounts, data(P.IX.CREDITS_SET, args));
}

/** `credits_close`: no arguments; the record and its stored rent payer are writable. */
export async function creditsCloseIx(authority: TransactionSigner, creator: Address, rentPayer: Address) {
  const accounts = [signer(authority), ro(await P.configPda()), rw(await P.creditsPda(creator)), rw(rentPayer)];
  return ix([...accounts, ...eventSlots()], data(P.IX.CREDITS_CLOSE));
}

/** The question's fields and the opening's accounts, as `openCampaignIx` derives them. */
async function opening(a: OpenArgs, slots: { metric?: Address; question?: Address }) {
  const kind = a.kind ?? P.ReaderKind.PriceTouch;
  const direction = a.direction ?? P.Direction.Above;
  const metric = slots.metric ?? (await P.sponsoredPriceAccount(a.feedId));
  const key = questionKeyOf({ ...a, kind, direction, metric, epoch: a.epoch ?? 0n });
  const campaign = await P.campaignPda(a.id);
  const fields = {
    id: a.id,
    kind,
    direction,
    feed_id: a.feedId,
    target: a.target,
    deadline_at: a.deadlineAt,
    epoch: a.epoch ?? 0n,
    expected_params_version: a.expectedParamsVersion ?? 0,
  };
  const question = slots.question ?? (await P.questionPda(key));
  return { fields, metric, campaign, vault: await P.vaultPda(campaign), question };
}

/** Slots a test points elsewhere; `curveConfig` follows the listed accounts, read-only, as `DbcGraduated` passes it. */
type Slots = { metric?: Address; question?: Address; curveConfig?: Address; poolAccounts?: Address[] };

/** `user_open_with_credit`: the creator's own record third; no co-creator before V1. */
export async function openWithCreditIx(creator: TransactionSigner, a: OpenArgs, slots: Slots = {}) {
  const o = await opening(a, slots);
  const args = encode(OPEN_WITH_CREDIT_ARGS, {
    ...o.fields,
    tier: a.tier ?? P.Tier.Loaf,
    co_creator: P.SYSTEM_PROGRAM_ID,
    co_creator_share_bps: 0,
  });
  const accounts = [signer(creator, true), rw(await P.configPda()), rw(await P.creditsPda(creator.address))];
  accounts.push(rw(o.campaign), rw(o.vault), rw(o.question), ro(o.metric), ro(P.SOL_USD_ACCOUNT));
  accounts.push(ro(P.SYSTEM_PROGRAM_ID), ...eventSlots());
  if (slots.curveConfig) accounts.push(ro(slots.curveConfig));
  return ix(accounts, data(P.IX.USER_OPEN_WITH_CREDIT, args));
}

/** `house_open_campaign`: the config is read only. */
export async function houseOpenIx(opener: TransactionSigner, a: OpenArgs, slots: Slots = {}) {
  const o = await opening(a, slots);
  const args = encode(HOUSE_OPEN_ARGS, o.fields);
  const accounts = [signer(opener, true), ro(await P.configPda()), rw(o.campaign), rw(o.vault), rw(o.question)];
  accounts.push(ro(o.metric), ro(P.SOL_USD_ACCOUNT), ro(P.SYSTEM_PROGRAM_ID), ...eventSlots());
  if (slots.curveConfig) accounts.push(ro(slots.curveConfig));
  for (const account of slots.poolAccounts ?? []) accounts.push(ro(account));
  return ix(accounts, data(P.IX.HOUSE_OPEN_CAMPAIGN, args));
}
