/**
 * Purpose: the campaigns and joins of the switches rehearsal (scripts/surfpool/switches.ts; Sprint 37 lane s37c), each
 *          built by the SDK as the site and the keeper build them: a BTC/USD PriceTouch question, its target above the
 *          price so the reader records NO, each with its own target so no two ask the same question (spec §5.9); a
 *          paid Loaf opening (SOL or USDC, with or without a co-creator), a credit opening, a house opening, a plain
 *          or Turbo join, and the two bakers (YES and NO) every campaign gets so it settles as a Split.
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import type { Address, Instruction, KeyPairSigner } from "@solana/kit";

import { Currency, ReaderKind, Side, Tier } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";
import type { CoCreator } from "@brot/sdk/tx";

import * as P from "../../tests/brot/program";
import { clock, expectOk, send, type Sent } from "../validator/rpc";
import { captured } from "../validator/negative-price";
import { refreshPrices } from "../validator/world";
import { readConfigOf, SOL, USD, wallet, type SwitchWorld } from "./switches-world";

/**
 * BTC/USD in the captured devnet account (exponent −8). Every target is above it, so each campaign resolves NO, but
 * the YES campaign's (105%), which the settlement half touches at 107% before the others' deadline (switches-settle.ts).
 */
export const BTC = 8_521_233_806_870n;
export const YES_TARGET_PCT = 105n;
let question = 0n;

/** A campaign the rehearsal opened: its address, what opened it, its currency, and its bakers' wallets. */
export type Opened = { label: string; campaign: Address; usdc: boolean; parties: Address[] };

/** The question of the next campaign: a target of its own, the deadline two days out. */
async function questionOf(w: SwitchWorld, currency = Currency.Sol, pct?: bigint, solFeed = false) {
  question += 1n;
  const now = (await clock(w.rpc)).unixTimestamp;
  await refreshPrices(w.rpc);
  const config = await readConfigOf(w.rpc);
  return {
    id: B.randomCampaignId(),
    feedId: solFeed ? P.SOL_USD_FEED_ID : P.BTC_USD_FEED_ID,
    kind: ReaderKind.PriceTouch,
    direction: P.Direction.Above,
    target: ((solFeed ? captured("sol").price : BTC) * (pct ?? 110n + question)) / 100n,
    deadlineAt: now + 2n * P.DAY,
    epoch: 0n,
    expectedParamsVersion: config.paramsVersion,
    currency,
  };
}

/** The sent opening of `ix` by `payer`, and the campaign it names. */
async function opening(w: SwitchWorld, payer: KeyPairSigner, id: bigint, ix: Instruction) {
  return { sent: await send(w.rpc, payer, [ix]), campaign: await P.campaignPda(id) };
}

/** A paid Loaf by `creator`, in SOL or (with `usdc`) in USDC, with or without a co-creator. */
export async function openPaid(
  w: SwitchWorld,
  creator: KeyPairSigner,
  o: { usdc?: boolean; coCreator?: CoCreator; targetPct?: bigint; solFeed?: boolean } = {},
): Promise<{ sent: Sent; campaign: Address }> {
  const q = await questionOf(w, o.usdc ? Currency.Usdc : Currency.Sol, o.targetPct, o.solFeed);
  const metricAccount = o.solFeed ? P.SOL_USD_ACCOUNT : undefined;
  const args = { ...q, tier: Tier.Loaf, maxLamports: o.usdc ? 500n * USD : 100n * SOL };
  const usdc = o.usdc ? { mint: w.mint } : undefined;
  const ix = await B.buildOpenCampaign({ creator, args, usdc, coCreator: o.coCreator, metricAccount });
  return opening(w, creator, q.id, ix);
}

/** A free opening with one of `creator`'s Levain credits, Loaf tier. */
export async function openWithCredit(w: SwitchWorld, creator: KeyPairSigner) {
  const q = await questionOf(w);
  return opening(w, creator, q.id, await B.buildOpenWithCredit({ creator, args: { ...q, tier: Tier.Loaf } }));
}

/** A free house opening by the house opener. */
export async function openHouse(w: SwitchWorld) {
  const q = await questionOf(w);
  return opening(w, w.houseOpener, q.id, await B.buildHouseOpenCampaign({ opener: w.houseOpener, args: q }));
}

/** A first join of `baker` on `campaign`: `amount` (lamports or units), a Turbo bound when given. */
export async function join(
  w: SwitchWorld,
  baker: KeyPairSigner,
  campaign: Address,
  side: Side,
  amount: bigint,
  o: { maxTurbo?: bigint; usdc?: boolean; expected?: bigint; index?: number; metric?: Address } = {},
): Promise<Sent> {
  const ix = await B.buildJoinCampaign({
    ...{ baker, campaign, metricAccount: o.metric ?? P.BTC_USD_ACCOUNT, side, amount, minReturnBps: 0 },
    ...{ expectedEntryTotal: o.expected ?? 0n, joinIndex: o.index ?? 0, maxTurboLamports: o.maxTurbo ?? 0n },
    usdc: o.usdc ? { mint: w.mint } : undefined,
  });
  await refreshPrices(w.rpc);
  return send(w.rpc, baker, [ix]);
}

/** Two bakers, one a side (NO wins), so the campaign settles as a Split; returns their wallets. */
export async function bake(w: SwitchWorld, campaign: Address, usdc = false, metric?: Address): Promise<Address[]> {
  const [yes, no] = [
    await wallet(w, 5n, usdc ? 200n * USD : undefined),
    await wallet(w, 5n, usdc ? 200n * USD : undefined),
  ];
  const stake = usdc ? 50n * USD : SOL;
  expectOk(await join(w, yes, campaign, Side.Yes, stake, { usdc, metric }), "a YES join");
  expectOk(await join(w, no, campaign, Side.No, 2n * stake, { usdc, metric }), "a NO join");
  return [yes.address, no.address];
}
