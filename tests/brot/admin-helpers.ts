/**
 * Purpose: what the admin test files share: the zero key, the one-event check, the ConfigChanged
 *          snapshot check against the stored config, a look-alike config, and each creation
 *          parameter one step past its bound with the error it must get.
 * Version: 0.1.0 (Sprint 23: the snapshot carries every v2 section; the v2 creation parameters' bounds, the opening
 *          price, its split and the share moved to the tier table)
 * Sprint:  02 (pot core on Pinocchio); lane B; 23
 */
import { expect } from "bun:test";
import { address, generateKeyPairSigner, lamports, type Address, type Instruction } from "@solana/kit";

import type { BrotErrorName } from "./errors";
import { DEFAULT_PARAMS, readConfig } from "./flows";
import { decode, encode, layoutSize } from "./layouts";
import * as P from "./program";
import { expectError, send, type Sent, type World } from "./setup";
import { GLOBAL_CONFIG } from "./structs";
import { FORMATS_SECTION } from "./structs-questions";

/** The all-zero key: "no key" in `pending_admin` and in every team slot past `team_len`. */
export const ZERO = address("11111111111111111111111111111111");

type Ok = Extract<Sent, { ok: true }>;

/** The data of the one event `sent` emitted, which must be `name`. */
export function onlyEvent(sent: Ok, name: string) {
  expect(sent.events.map((e) => e.name)).toEqual([name]);
  return sent.events[0].data;
}

/** `sent` emitted one ConfigChanged for `change`, signed by `signer`, carrying the stored config. */
export async function expectSnapshot(w: World, sent: Ok, change: number, signer: Address) {
  const event = onlyEvent(sent, "ConfigChanged");
  const c = await readConfig(w);
  const stored = {
    admin: c.admin,
    pending_admin: c.pending_admin,
    fee_recipient: c.fee_recipient,
    team_len: c.team_len,
    team: c.team,
    params: c.params,
    tiers: c.tiers,
    schedule: c.schedule,
    limits: c.limits,
    roles: c.roles,
    switches: c.switches,
    kind_params: c.kind_params,
    usdc_mint: c.usdc_mint,
    fee_vault_token_bump: c.fee_vault_token_bump,
    fornada: c.fornada,
  };
  // Sprint 44: the devnet build's ConfigChanged carries the formats section too, as the reserve stores it
  // (QUESTION-FORMATS-SPEC section 9; ./admin-formats.test.ts shows it is always there on that build).
  const formats = "formats" in event ? { formats: decode(FORMATS_SECTION, c._reserved as Uint8Array) } : {};
  expect(event).toEqual({ change, signer, ...stored, ...formats });
  return event;
}

/** Sends `ix` and expects the program error `name`; `label` says which case failed. */
export async function expectRefused(w: World, label: string, ix: Instruction, name: BrotErrorName) {
  try {
    expectError(await send(w, [ix]), name);
  } catch (error) {
    throw new Error(`${label}: ${(error as Error).message}`);
  }
}

/**
 * A copy of the real config at another address, owned by the program and naming `attacker` as
 * admin, pending admin and only team key: what a forged config would look like.
 */
export async function lookAlikeConfig(w: World, attacker: Address) {
  const real = await readConfig(w);
  const forged = { ...real, admin: attacker, pending_admin: attacker, team_len: 1, team: [attacker] };
  const at = (await generateKeyPairSigner()).address;
  w.client.svm.setAccount({
    address: at,
    data: encode(GLOBAL_CONFIG, forged),
    executable: false,
    lamports: lamports(P.SOL),
    programAddress: P.PROGRAM_ID,
    space: BigInt(layoutSize(GLOBAL_CONFIG)),
  });
  return at;
}

/** Each creation parameter one step past a bound, and the error that names it (TP section 3.4.1). */
export const OUT_OF_RANGE: [string, Record<string, unknown>, BrotErrorName][] = [
  ["fee of 10.01%", { fee_bps: 1_001 }, "FeeBpsAboveCeiling"],
  ["one-sided fee of 1.01%", { one_sided_fee_bps: 101 }, "OneSidedFeeBpsAboveCeiling"],
  ["no open campaign allowed", { max_open_campaigns: 0 }, "MaxOpenCampaignsOutOfRange"],
  ["10,001 open campaigns", { max_open_campaigns: 10_001 }, "MaxOpenCampaignsOutOfRange"],
  ["minimum entry of 999,999 lamports", { min_entry_lamports: 999_999n }, "MinEntryOutOfRange"],
  ["minimum entry above 1 SOL", { min_entry_lamports: 1_000_000_001n }, "MinEntryOutOfRange"],
  ["SOL/USD feed id of zeros", { sol_usd_feed_id: new Uint8Array(32) }, "SolUsdFeedIdZero"],
  ["SOL/USD price age of 0 s", { max_price_age: 0 }, "MaxPriceAgeOutOfRange"],
  ["SOL/USD price age of 301 s", { max_price_age: 301 }, "MaxPriceAgeOutOfRange"],
  ["SOL/USD confidence of 0", { max_price_conf_bps: 0 }, "MaxPriceConfOutOfRange"],
  ["SOL/USD confidence of 1.01%", { max_price_conf_bps: 101 }, "MaxPriceConfOutOfRange"],
  ["join-time price age of 29 s", { campaign_max_age: 29 }, "CampaignMaxAgeOutOfRange"],
  ["join-time price age of 301 s", { campaign_max_age: 301 }, "CampaignMaxAgeOutOfRange"],
  // Sprint 23's v2 fields: the specification names no error of their own, so `LimitOutOfRange` [PROP].
  ["join USD price age of 0 s", { entry_price_max_age: 0 }, "LimitOutOfRange"],
  ["join USD price age of 601 s", { entry_price_max_age: 601 }, "LimitOutOfRange"],
  ["minimum entry of US$0", { min_entry_usd: 0n }, "LimitOutOfRange"],
  ["minimum entry of US$101", { min_entry_usd: 101n }, "LimitOutOfRange"],
  ["sealed floor of US$0", { sealed_floor_usd: 0n }, "LimitOutOfRange"],
  ["sealed floor of US$5,001", { sealed_floor_usd: 5_001n }, "LimitOutOfRange"],
  ["sealed split of 89.99%", { sealed_prize_bps: 8_999 }, "LimitOutOfRange"],
  ["sealed split of 100.01%", { sealed_prize_bps: 10_001 }, "LimitOutOfRange"],
];

/** Each offered tier one step past a bound, as a Loaf-only table, and the error that names it (Sprint 23). */
export const TIER_OUT_OF_RANGE: [string, Record<string, unknown>, BrotErrorName][] = [
  ["a tier price of 0 US$", { price_usd: 0n }, "TierPriceOutOfRange"],
  ["a tier price of 50,001 US$", { price_usd: 50_001n }, "TierPriceOutOfRange"],
  ["a prize of 69.99%", { prize_bps: 6_999 }, "TierPrizeOutOfRange"],
  ["a prize of 100.01%", { prize_bps: 10_001 }, "TierPrizeOutOfRange"],
  ["a creator share of 2.01%", { creator_share_bps: 201 }, "TierShareAboveCeiling"],
];

/** Every floor at once, and every ceiling at once: both are valid parameters. */
export const ALL_FLOORS = {
  ...DEFAULT_PARAMS,
  fee_bps: 0,
  one_sided_fee_bps: 0,
  max_open_campaigns: 1,
  min_entry_lamports: 1_000_000n,
  max_price_age: 1,
  max_price_conf_bps: 1,
  campaign_max_age: 30,
  entry_price_max_age: 1,
  min_entry_usd: 1n,
  sealed_floor_usd: 1n,
  sealed_prize_bps: 9_000,
};
export const ALL_CEILINGS = {
  ...DEFAULT_PARAMS,
  fee_bps: 1_000,
  one_sided_fee_bps: 100,
  max_open_campaigns: 10_000,
  min_entry_lamports: 1_000_000_000n,
  max_price_age: 300,
  max_price_conf_bps: 100,
  campaign_max_age: 300,
  entry_price_max_age: 600,
  min_entry_usd: 100n,
  sealed_floor_usd: 5_000n,
  sealed_prize_bps: 10_000,
};
