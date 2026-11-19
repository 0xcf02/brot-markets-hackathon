/**
 * Purpose: what the LiteSVM tests of kinds 9 and 10 share (QUESTION-FORMATS-SPEC 1.0.2 sections 3.3, 3.4, 6.1 and 12;
 *          questions 50, 51 and 52): a USDC world with both kinds switched on for every origin, the formats section
 *          set, mainnet's epoch schedule and the captured vote account; the clock at a slot, an epoch and the epoch's
 *          start, with SOL/USD republished there; an opening of either kind by any of the three paths, in SOL or USDC;
 *          and every settlement step to the close, with what each payee received.
 * Version: 0.1.0
 * Sprint:  46 (the Clock and stake-share kinds)
 *
 * The SDK's question key leaves the deadline in for kind 10 until lane qw's pass, so an opening here takes the
 * marker from the kit's own key (./question.ts), which the program agrees with; for kind 9 the two keys are equal.
 */
import { address, type Address, type Instruction, type KeyPairSigner } from "@solana/kit";

import { Currency } from "@brot/sdk/read";
import {
  buildCloseCampaign,
  buildCollectFee,
  buildHouseOpenCampaign,
  buildOpenCampaign,
  buildOpenWithCredit,
  buildSettleCreatorShare,
  buildSettleEntry,
  buildSettlePrize,
} from "@brot/sdk/tx";

import { DEFAULT_LIMITS, DEFAULT_SWITCHES } from "./config-defaults";
import { join, newId, readCampaign } from "./flows";
import { defaultFormats } from "./formats-kit";
import { grant } from "./free-openings";
import * as I from "./instructions";
import { version } from "./p1-support";
import * as P from "./program";
import { questionMarkerOf } from "./question";
import { FIXTURES, setFixture, setMainnetEpochSchedule } from "./readers";
import { balance, expectOk, fundedWallet, now, send, setPriceAccount, type World } from "./setup";
import { ataOf, tokenBalance } from "./usdc-kit";
import { joinUsdc, USD, usdcBaker, usdcWorld, V1_ON, type UsdcWorld } from "./usdc-support";
import { tallyAndFinalize } from "./vouchers";

export const CLOCK_SYSVAR = address("SysvarC1ock11111111111111111111111111111111");
export const EPOCH_SCHEDULE_SYSVAR = address("SysvarEpochSchedu1e111111111111111111111111");
export const VOTE = address(FIXTURES["vote-mainnet-top"]!.address);
export const SLOTS_PER_EPOCH = 432_000n;
/** The opening's epoch, and the clock's slot then: 100,000 slots into it. */
export const E0 = 1_047n;
export const S0 = E0 * SLOTS_PER_EPOCH + 100_000n;
const KIND_BITS = (1 << P.ReaderKind.ClockAtLeast) | (1 << P.ReaderKind.StakeShareAtLeast);

export type QuestionsWorld = UsdcWorld;
export type Clock = { slot: bigint; epoch: bigint; unix: bigint; start?: bigint };

/** The first slot of `epoch` on mainnet's schedule (no warmup). */
export const firstSlot = (epoch: bigint) => epoch * SLOTS_PER_EPOCH;

/** The clock at `c` (its epoch's start `c.start`, else `c.unix`); SOL/USD republished at that slot, 5 s before. */
export function clockAt(w: World, c: Clock) {
  const clock = w.client.svm.getClock();
  clock.slot = c.slot;
  clock.epoch = c.epoch;
  clock.leaderScheduleEpoch = c.epoch + 1n;
  clock.unixTimestamp = c.unix;
  clock.epochStartTimestamp = c.start ?? c.unix;
  w.client.svm.setClock(clock);
  setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", { publishTime: c.unix - 5n, postedSlot: c.slot });
}

/** The USDC world with kinds 9 and 10 on for every origin, the formats section set unless `formats` is false, a
 * KOL's Loaf credits, mainnet's schedule, the vote account, and the clock at slot `S0` of epoch `E0`. */
export async function questionsWorld(o: { formats?: boolean } = {}): Promise<QuestionsWorld> {
  const w = await usdcWorld();
  const switches = { kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | KIND_BITS, features_enabled: V1_ON };
  expectOk(await send(w, [await I.setSwitchesIx(w.admin, switches)]));
  const limits = { ...DEFAULT_LIMITS, house_kinds: DEFAULT_LIMITS.house_kinds | KIND_BITS };
  expectOk(await send(w, [await I.setLimitsIx(w.admin, limits)]));
  if (o.formats !== false) expectOk(await send(w, [await I.setFormatsIx(w.admin, defaultFormats())]));
  expectOk(await grant(w, w.authority, w.kol.address, { loaf: 10 }));
  setMainnetEpochSchedule(w.client);
  setFixture(w.client, "vote-mainnet-top");
  clockAt(w, { slot: S0, epoch: E0, unix: now(w.client) });
  return w;
}

export type Path = "paid" | "credit" | "house";
export type Ask = {
  kind: number;
  metric: Address;
  target: bigint;
  deadlineAt: bigint;
  epoch?: bigint;
  usdc?: boolean;
  path?: Path;
};

/** An opening of `a` by its path (the creator pays, the KOL's credit, the house opener), the marker from the kit. */
export async function openQuestion(w: QuestionsWorld, a: Ask) {
  const id = newId();
  const currency = a.usdc ? Currency.Usdc : Currency.Sol;
  const usdc = a.usdc ? w.usdc : undefined;
  const question = {
    id,
    kind: a.kind,
    direction: P.Direction.Above,
    feedId: new Uint8Array(32),
    target: a.target,
    deadlineAt: a.deadlineAt,
    epoch: a.epoch ?? 0n,
    expectedParamsVersion: await version(w),
    currency,
  };
  const metricAccount = a.metric;
  const path = a.path ?? "paid";
  let ix: Instruction;
  if (path === "paid") {
    const maxLamports = a.usdc ? 500n * USD : 10n * P.SOL;
    ix = await buildOpenCampaign({
      creator: w.creator,
      args: { ...question, tier: P.Tier.Loaf, maxLamports },
      metricAccount,
      usdc,
    });
  } else if (path === "credit") {
    ix = await buildOpenWithCredit({ creator: w.kol, args: { ...question, tier: P.Tier.Loaf }, metricAccount, usdc });
  } else {
    ix = await buildHouseOpenCampaign({ opener: w.opener, args: question, metricAccount, usdc });
  }
  const slot = path === "credit" ? 5 : 4;
  const asked = { kind: a.kind, direction: P.Direction.Above, metric: a.metric, target: a.target };
  const marker = await questionMarkerOf({ ...asked, deadlineAt: a.deadlineAt, epoch: a.epoch ?? 0n, currency });
  const sdkMarker = ix.accounts![slot]!.address;
  const sent = await send(w, [I.withSlot(ix, slot, { address: marker })]);
  return { sent, campaign: await P.campaignPda(id), marker, sdkMarker };
}

/** `openQuestion` that must succeed. */
export async function opened(w: QuestionsWorld, a: Ask) {
  const o = await openQuestion(w, a);
  expectOk(o.sent);
  return o;
}

/**
 * Two bakers, YES then NO, `stake` each in the campaign's currency; `spent` is what each paid in (a SOL join also pays
 * its Entry's and its Join's rent, which settlement returns).
 */
export async function bake(w: QuestionsWorld, campaign: Address, usdc: boolean) {
  const stake = usdc ? 10n * USD : P.SOL;
  const bakers: KeyPairSigner[] = [];
  const spent: bigint[] = [];
  for (const side of [P.Side.Yes, P.Side.No]) {
    const baker = usdc ? await usdcBaker(w) : await fundedWallet(w);
    const before = balance(w, baker.address);
    const joined = usdc
      ? await joinUsdc(w, baker, campaign, side, stake)
      : await join(w, baker, campaign, { side, amount: stake });
    expectOk(joined);
    spent.push(usdc ? stake : before - balance(w, baker.address));
    bakers.push(baker);
  }
  return { bakers, stake, spent };
}

/** What `who` holds: lamports for a SOL campaign, units in its ATA for a USDC one. */
async function holding(w: QuestionsWorld, who: Address, usdc: boolean) {
  return usdc ? tokenBalance(w, await ataOf(who, w.mint)) : balance(w, who);
}

/**
 * From a resolved campaign to its close: every baker tallied and the snapshot after the review, each entry settled,
 * the creator share, the fee, the prize, the close. Returns what each baker and the opener received, and the fee.
 */
export async function settleAll(w: QuestionsWorld, campaign: Address, bakers: KeyPairSigner[]) {
  const k0 = readCampaign(w, campaign);
  const isUsdc = k0.currency === Currency.Usdc;
  const usdc = isUsdc ? w.usdc : undefined;
  await tallyAndFinalize(
    w,
    campaign,
    bakers.map((b) => b.address),
  );
  const k = readCampaign(w, campaign);
  const creator = k.creator as Address;
  const paid: bigint[] = [];
  for (const baker of bakers) {
    const before = await holding(w, baker.address, isUsdc);
    expectOk(await send(w, [await buildSettleEntry({ campaign, baker: baker.address, usdc })]));
    paid.push((await holding(w, baker.address, isUsdc)) - before);
  }
  if (!k.creator_share_settled) expectOk(await send(w, [await buildSettleCreatorShare({ campaign, creator, usdc })]));
  if (!k.fee_collected) expectOk(await send(w, [await buildCollectFee({ campaign, usdc })]));
  const before = await holding(w, creator, isUsdc);
  if (!k.prize_settled) expectOk(await send(w, [await buildSettlePrize({ campaign, recipient: creator, usdc })]));
  const toOpener = (await holding(w, creator, isUsdc)) - before;
  const close = { campaign, rentPayer: k.rent_payer as Address, question: k.question as Address, usdc };
  expectOk(await send(w, [await buildCloseCampaign(close)]));
  const gone = !w.client.svm.getAccount(campaign).exists;
  return { mode: k.settle_mode as number, paid, toOpener, gone, fee: k.fee_total as bigint, k };
}
