/**
 * Purpose: the common paths every test file starts from: a config initialised with the founder's
 *          values, a team, a paid or free price campaign opened on BTC/USD, an entry.
 * Version: 0.1.1 (Sprint 24: the Loaf tier by default; 0.1.0, Sprint 23: the v2 config and `setLoaf`)
 * Sprint:  02 (pot core on Pinocchio); frozen at the sprint's opening with the program's contract.
 *          Sprint 05: the instructions are built by `@brot/sdk/tx`, so every test on these paths runs the
 *          SDK's builders against the program (tests/sdk/builders.test.ts checks them byte for byte). Sprint 23:
 *          the defaults live in ./config-defaults.ts.
 */

import { type Address, type KeyPairSigner } from "@solana/kit";

import { buildInitializeConfig, buildJoinCampaign, buildOpenCampaign, buildSetTeam, buildSetTiers } from "@brot/sdk/tx";
import type {
  CreationParamsArgs,
  FornadaLimitsArgs,
  LimitParamsArgs,
  ScheduleParamsArgs,
  SwitchesArgs,
  TierTableArgs,
} from "@brot/sdk/tx";

import {
  DEFAULT_FORNADA_LIMITS,
  DEFAULT_LIMITS,
  DEFAULT_PARAMS,
  DEFAULT_SCHEDULE,
  DEFAULT_SWITCHES,
  DEFAULT_TIERS,
  loafOnly,
  tier,
} from "./config-defaults";
import { camel } from "./idl";
import type * as I from "./instructions";
import { decode } from "./layouts";
import * as P from "./program";
import { accountData, expectOk, fundedWallet, now, send, type World } from "./setup";
import { CAMPAIGN, ENTRY, GLOBAL_CONFIG } from "./structs";

export {
  BASE_SWITCHES,
  DEFAULT_FORNADA_LIMITS,
  DEFAULT_LIMITS,
  DEFAULT_PARAMS,
  DEFAULT_SCHEDULE,
  DEFAULT_SWITCHES,
  DEFAULT_TIERS,
} from "./config-defaults";
export { loafOnly, tier } from "./config-defaults";

/** The kit's snake_case values (a section, nested structs and arrays included) as the SDK's builders take them. */
export const sdkValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sdkValue);
  if (value !== null && typeof value === "object" && !(value instanceof Uint8Array))
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [camel(k), sdkValue(v)]));
  return value;
};

/** The kit's snake_case creation parameters as the SDK's builders take them. */
export const sdkParams = (params: Record<string, unknown>) => sdkValue(params) as CreationParamsArgs;

/** The v2 sections the initialization takes, from the kit's snake_case (Sprint 23's defaults where left out). */
export const sdkSections = (over: Partial<Record<"tiers" | "schedule" | "limits" | "switches", object>> = {}) => ({
  tiers: sdkValue(over.tiers ?? DEFAULT_TIERS) as TierTableArgs,
  schedule: sdkValue(over.schedule ?? DEFAULT_SCHEDULE) as ScheduleParamsArgs,
  limits: sdkValue(over.limits ?? DEFAULT_LIMITS) as LimitParamsArgs,
  switches: sdkValue(over.switches ?? DEFAULT_SWITCHES) as SwitchesArgs,
});

/** The Fornada's limits at their defaults, as the SDK's `buildSetLimits` takes them (Sprint 30). */
export const sdkFornada = (over: object = {}) => sdkValue({ ...DEFAULT_FORNADA_LIMITS, ...over }) as FornadaLimitsArgs;

/** Initialises the config with `DEFAULT_PARAMS` (or `params`) and Sprint 23's sections, signed by the upgrade authority. */
export async function initConfig(w: World, params: Record<string, unknown> = DEFAULT_PARAMS) {
  const admin = await fundedWallet(w);
  const feeRecipient = await fundedWallet(w, 1n);
  const ix = await buildInitializeConfig({
    authority: w.upgradeAuthority,
    admin: admin.address,
    feeRecipient: feeRecipient.address,
    params: sdkParams(params),
    ...sdkSections(),
  });
  expectOk(await send(w, [ix]));
  return { admin, feeRecipient };
}

/** Sets the tier table to the Loaf alone at `price_usd`, `prize_bps` and `creator_share_bps`. */
export async function setLoaf(w: World, admin: KeyPairSigner, price_usd: bigint, prize_bps: number, share_bps: number) {
  const tiers = sdkValue(loafOnly(tier(price_usd, prize_bps, share_bps))) as TierTableArgs;
  expectOk(await send(w, [await buildSetTiers({ admin, tiers })]));
}

/** Sets `count` fresh team keys and returns them. */
export async function setTeam(w: World, admin: KeyPairSigner, count = 2) {
  const team = await Promise.all(Array.from({ length: count }, () => fundedWallet(w)));
  expectOk(await send(w, [await buildSetTeam({ cluster: "devnet", admin, team: team.map((t) => t.address) })]));
  return team;
}

/** BTC/USD in the captured devnet account: 85,212.33806870 US$ (exponent −8). */
export const BTC_PRICE = 8_521_233_806_870n;
/** SOL/USD in the captured devnet account: 119.21844516 US$ (exponent −8). */
export const SOL_PRICE = 11_921_844_516n;
/** The captured SOL/USD confidence: 0.00655484 US$. */
export const SOL_CONF = 655_484n;
/** The price a paid opening is charged at, `price − conf` (founder answer 2, 2026-10-09). */
export const SOL_CHARGED = SOL_PRICE - SOL_CONF;

let nextId = 1n;
/** A fresh campaign id; real clients draw it at random (T17). */
export const newId = () => nextId++;

/**
 * Opens a price campaign: BTC/USD above 110% of its captured price (plus the id, in raw units, so each default
 * opening asks its own question), seven days from now, paying
 * the Loaf tier (US$500) with a generous `max_lamports`, unless `over` says otherwise.
 */
export async function openPriceCampaign(w: World, creator: KeyPairSigner, over: Partial<I.OpenArgs> = {}) {
  const id = newId();
  const args: I.OpenArgs = {
    id,
    feedId: P.BTC_USD_FEED_ID,
    direction: P.Direction.Above,
    // One question per campaign (section 5.9): the default target moves by the id, in raw units (10^-8 US$).
    target: (BTC_PRICE * 11n) / 10n + id,
    deadlineAt: now(w.client) + 7n * P.DAY,
    tier: P.Tier.Loaf,
    maxLamports: 10n * P.SOL,
    ...over,
  };
  const sdkArgs = {
    ...args,
    tier: args.tier ?? P.Tier.Loaf,
    kind: args.kind ?? P.ReaderKind.PriceTouch,
    direction: args.direction ?? P.Direction.Above,
    epoch: args.epoch ?? 0n,
    expectedParamsVersion: args.expectedParamsVersion ?? 0,
  };
  const sent = await send(w, [await buildOpenCampaign({ creator, args: sdkArgs })]);
  const campaign = await P.campaignPda(args.id);
  return { sent, args, campaign, vault: await P.vaultPda(campaign) };
}

/** `openPriceCampaign` that must succeed. */
export async function openedCampaign(w: World, creator: KeyPairSigner, over: Partial<I.OpenArgs> = {}) {
  const opened = await openPriceCampaign(w, creator, over);
  expectOk(opened.sent);
  return opened;
}

/** Joins `campaign` (whose metric account is read from it) with `amount` lamports on `side`. */
/** The index of this baker's next Join in the campaign: the entry's `join_count`, or 0 before the entry exists. */
export async function nextJoinIndex(w: World, campaign: Address, baker: Address): Promise<number> {
  const entry = await P.entryPda(campaign, baker);
  // An address funded in advance holds lamports but no data: no entry, no joins yet.
  const account = w.client.svm.getAccount(entry);
  if (!account.exists || account.data.length === 0) return 0;
  return Number(decode(ENTRY, accountData(w, entry)).join_count);
}

export async function join(w: World, baker: KeyPairSigner, campaign: Address, a: I.JoinArgs) {
  const metric = readCampaign(w, campaign).metric_account as Address;
  const joinIndex = a.joinIndex ?? (await nextJoinIndex(w, campaign, baker.address));
  const ix = await buildJoinCampaign({
    baker,
    campaign,
    metricAccount: metric,
    side: a.side,
    amount: a.amount,
    minReturnBps: a.minReturnBps ?? 0,
    expectedEntryTotal: a.expectedEntryTotal ?? 0n,
    joinIndex,
    maxTurboLamports: a.maxTurboLamports ?? 0n,
  });
  return send(w, [ix]);
}

export const readConfig = async (w: World) => decode(GLOBAL_CONFIG, accountData(w, await P.configPda()));
export const readCampaign = (w: World, campaign: Address) => decode(CAMPAIGN, accountData(w, campaign));
export const readEntry = async (w: World, campaign: Address, baker: Address) =>
  decode(ENTRY, accountData(w, await P.entryPda(campaign, baker)));

/** `ceil(usd × 10^(9 − e) ÷ p)`: the lamports a paid opening costs (TP section 3.4.16). */
export function openingLamports(usd: bigint, price: bigint, exponent = -8) {
  const numerator = usd * 10n ** BigInt(9 - exponent);
  return (numerator + price - 1n) / price;
}
