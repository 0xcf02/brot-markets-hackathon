/**
 * Purpose: a campaign's whole life on the surfnet for the question runs (Sprint 56, lane qp), through the SDK's builders as
 *          the site and the keeper build them: the opening of a kind by a paying wallet, two bakers (YES and NO), the
 *          resolution by any wallet, the review window crossed by a time travel, the tallies, the snapshot, every payment and
 *          the close, with every wallet's change set against what the SDK's own math says it is owed (../switches-check.ts)
 *          and the lamports and units counted before and after (../switches-ledger.ts). A kind 19 campaign's Cake is released
 *          at the end, its rent back to the wallet that paid it.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part A)
 */
import type { Address, KeyPairSigner } from "@solana/kit";
import { generateKeyPairSigner } from "@solana/kit";

import {
  ContestDecision,
  ContestStage,
  decodeCampaign,
  decodeEntry,
  PROGRAM_ID,
  Status,
  Tier,
  type Campaign,
} from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import * as P from "../../../tests/brot/program";
import { account, airdrop, expectOk, send } from "../../validator/rpc";
import type { Made } from "../switches-acts";
import { programAccounts } from "../switches-ledger";
import { readConfigOf } from "../switches-world";
import { chargedSend, feeVaultPurse, newFacts, openingRents, quoteOf, rent, type Facts } from "./facts";
import * as M from "./mutant";
import { fresh } from "./prices";
import { advance, nowOf, SOL, USD, wallet, type QWorld } from "./world";

export type Cx = { w: QWorld; usdc: boolean; made: Made; keeper: KeyPairSigner; r3?: boolean; facts: Facts };

export async function newCx(w: QWorld, usdc: boolean): Promise<Cx> {
  const keeper = await generateKeyPairSigner();
  await airdrop(w.rpc, keeper.address, 100n * SOL);
  const cx: Cx = { w, usdc, made: { campaigns: [], vouchers: [], parties: [] }, keeper, facts: newFacts() };
  cx.facts.feeBefore = await feeVaultPurse(cx);
  return cx;
}

/** The opening's arguments of a kind: the question as the SDK takes it, the price bound of a Loaf in the currency. */
export type Ask = {
  kind: number;
  metric: Address;
  target: bigint;
  deadlineAt: bigint;
  epoch?: bigint;
  /** A price kind names its feed; a kind that reads none leaves it zero. */
  feedId?: Uint8Array;
  /** A price kind's direction (the program's `Direction`: 0 above, 1 below); above when left out. */
  direction?: number;
};

type KindAccounts = Pick<Parameters<typeof B.buildOpenCampaign>[0], "curveConfig" | "poolAccounts">;
/** A paid Loaf opening of `a` by a fresh creator (50 SOL, or 2,000 USDC with it), with a DBC curve's config or a kind 7 pool's four accounts. */
export async function openKind(
  cx: Cx,
  a: Ask,
  label: string,
  o: { house?: boolean; operators?: Address[] } & KindAccounts = {},
) {
  const { w } = cx;
  // A house opening is free and by the house opener (a role key of the config), a demonstration's operators named in its trailer.
  const creator = o.house ? w.houseOpener : await wallet(w, 50n, cx.usdc ? 2_000n * USD : undefined);
  await fresh(w);
  const config = await readConfigOf(w.rpc);
  const args = {
    id: B.randomCampaignId(),
    kind: a.kind,
    direction: a.direction ?? P.Direction.Above,
    feedId: a.feedId ?? new Uint8Array(32),
    target: a.target,
    deadlineAt: a.deadlineAt,
    epoch: a.epoch ?? 0n,
    expectedParamsVersion: config.paramsVersion,
    currency: cx.usdc ? 1 : 0,
    tier: Tier.Loaf,
    maxLamports: cx.usdc ? 500n * USD : 100n * SOL,
  };
  const usdc = cx.usdc ? { mint: w.mint } : undefined;
  const ix = o.house
    ? await B.buildHouseOpenCampaign({
        ...{ opener: creator, args, metricAccount: a.metric, usdc, curveConfig: o.curveConfig },
        operators: o.operators,
      })
    : await B.buildOpenCampaign({ creator, args, metricAccount: a.metric, usdc, ...o });
  const campaign = await P.campaignPda(args.id);
  /** The opening, its debit asserted: the tier's price at the SOL/USD price the run wrote, the rents and the fee (a house one pays no price). */
  const sendOpening = async () => {
    const quote = await quoteOf(cx, config, o.house === true);
    const rents = await openingRents(cx, { pot: false, cake: false });
    const owes = cx.usdc ? { sol: rents, usdc: quote.paid } : { sol: rents + quote.paid, usdc: 0n };
    const sent = await chargedSend(cx, creator, [ix], owes, `${label}: the opening`);
    if (sent.ok) cx.facts.opens.set(campaign, { owner: campaign, house: o.house === true, quote });
    if (sent.ok) await M.feerate(cx.w.rpc, campaign, false);
    return sent;
  };
  return { creator, args, ix, campaign, label, send: sendOpening };
}

/** The ordinary join of the runs: `amount` of the campaign's currency, no Turbo, the first join of this baker. */
export async function joinOne(
  cx: Cx,
  baker: KeyPairSigner,
  campaign: Address,
  metric: Address,
  side: number,
  amount: bigint,
) {
  await fresh(cx.w);
  const ix = await B.buildJoinCampaign({
    ...{ baker, campaign, metricAccount: metric, side, amount, minReturnBps: 0, expectedEntryTotal: 0n, joinIndex: 0 },
    usdc: cx.usdc ? { mint: cx.w.mint } : undefined,
    r3: cx.r3,
  });
  const turbo = 0n;
  const rents = (await rent(cx, 192)) + (await rent(cx, 160));
  const owes = cx.usdc ? { sol: rents, usdc: amount } : { sol: rents + amount + turbo, usdc: 0n };
  const extra = await M.overdebit(baker, await P.vaultPda(campaign), campaign, cx.usdc ? cx.w.mint : undefined);
  const sent = await chargedSend(cx, baker, [ix, ...extra], owes, "a join");
  if (sent.ok)
    cx.facts.joins.push({
      ...{ owner: campaign, baker: baker.address, answer: side, amount, turbo, guess: 0n },
      at: await nowOf(cx.w),
    });
  return sent;
}

/** Two bakers, YES with `stake` and NO with twice it; returns their wallets. */
export async function twoBakers(cx: Cx, campaign: Address, metric: Address) {
  const stake = cx.usdc ? 50n * USD : SOL;
  const bakers: KeyPairSigner[] = [];
  for (const side of [P.Side.Yes, P.Side.No]) {
    const baker = await wallet(cx.w, 5n, cx.usdc ? 200n * USD : undefined);
    expectOk(
      await joinOne(cx, baker, campaign, metric, side, side === P.Side.Yes ? stake : 2n * stake),
      `join ${side}`,
    );
    bakers.push(baker);
  }
  return bakers;
}

/** Records a campaign the run made, with the wallets that may be paid (the creator, the bakers). */
export function record(cx: Cx, label: string, campaign: Address, parties: Address[]) {
  cx.made.campaigns.push({ label, campaign, usdc: cx.usdc, parties });
  cx.made.parties.push(...parties);
}

export const readCampaign = async (cx: Cx, campaign: Address): Promise<Campaign> =>
  decodeCampaign((await account(cx.w.rpc, campaign))!);

/** `resolve_campaign` by the keeper's wallet. */
export async function resolve(cx: Cx, campaign: Address, metric: Address, proof?: Address) {
  const ix = B.buildResolveCampaign({ campaign, metricAccount: metric, proofAccount: proof });
  return send(cx.w.rpc, cx.keeper, [ix]);
}

export async function tallyAndFinalize(cx: Cx) {
  await tallyAll(cx);
  await finalizeAll(cx);
}

/** Every entry of the program with joins still to tally, tallied (the contest's exits need it too). */
export async function tallyAll(cx: Cx) {
  const { w } = cx;
  for (const a of (await programAccounts(w)).filter((a) => a.tag === "entry")) {
    const e = decodeEntry({ owner: PROGRAM_ID, data: a.data });
    if (e.joinsTallied >= e.joinCount) continue;
    const ix = await B.buildTallyLateJoins({
      campaign: e.campaign,
      baker: e.baker,
      from: e.joinsTallied,
      to: e.joinCount,
    });
    expectOk(await send(w.rpc, cx.keeper, [ix]), "tally_late_joins");
  }
}

/** The clock past each review window, then the snapshot of every campaign not yet finalized. */
export async function finalizeAll(cx: Cx) {
  const { w } = cx;
  const ends = await Promise.all(cx.made.campaigns.map(async (c) => (await readCampaign(cx, c.campaign)).reviewEndsAt));
  const latest = ends.reduce((m, e) => (e > m ? e : m), 0n);
  const nowTime = await nowOf(w);
  if (latest > nowTime) await advance(w, latest - nowTime + 5n);
  for (const c of cx.made.campaigns) {
    const s = (await readCampaign(cx, c.campaign)).status;
    if (s === Status.Settling || s === Status.Settled) continue;
    expectOk(
      await send(w.rpc, cx.keeper, [await B.buildFinalizeCampaign({ campaign: c.campaign })]),
      `finalize ${c.label}`,
    );
  }
}
