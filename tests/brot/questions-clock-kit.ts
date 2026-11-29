/**
 * Purpose: what the LiteSVM tests of kinds 9 and 10 share (QUESTION-FORMATS-SPEC 1.0.2 sections 3.3, 3.4, 6.1 and 12;
 *          questions 50, 51 and 52): a USDC world with both kinds switched on for every origin, the formats section
 *          set, mainnet's epoch schedule and the captured vote account; the clock at a slot, an epoch and the epoch's
 *          start, with SOL/USD republished there; and an opening of either kind by any of the three paths, in SOL or
 *          USDC. The bakers and the settlement to the close: ./questions-clock-settle.ts.
 * Version: 0.2.0 (the fix round: both kinds public by default, `values_public` being checked at a wallet's opening)
 * Sprint:  46 (the Clock and stake-share kinds)
 *
 * The SDK's question key leaves the deadline in for kind 10 until lane qw's pass, so an opening here takes the
 * marker from the kit's own key (./question.ts), which the program agrees with; for kind 9 the two keys are equal.
 */
import { address, type Address, type Instruction } from "@solana/kit";

import { Currency } from "@brot/sdk/read";
import { buildHouseOpenCampaign, buildOpenCampaign, buildOpenWithCredit } from "@brot/sdk/tx";

import { DEFAULT_LIMITS, DEFAULT_SWITCHES } from "./config-defaults";
import { newId } from "./flows";
import { defaultFormats } from "./formats-kit";
import { grant } from "./free-openings";
import * as I from "./instructions";
import { version } from "./p1-support";
import * as P from "./program";
import { questionMarkerOf } from "./question";
import { FIXTURES, setFixture, setMainnetEpochSchedule } from "./readers";
import { expectOk, now, send, setPriceAccount, type World } from "./setup";
import { USD, usdcWorld, V1_ON, type UsdcWorld } from "./usdc-support";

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

/** `values_public`'s bits that let any wallet open kinds 9 and 10: the kinds' own, and their sources' (the Clock 4,
 * the vote stake 3). */
export const PUBLIC = {
  public_kinds: (1 << P.ReaderKind.ClockAtLeast) | (1 << P.ReaderKind.StakeShareAtLeast),
  public_sources: (1 << 4) | (1 << 3),
};

/** The USDC world with kinds 9 and 10 on for every origin, the formats section set unless `formats` is false (both
 * kinds public unless `public` is false), a KOL's Loaf credits, mainnet's schedule, the vote account, and the clock at
 * slot `S0` of epoch `E0`. */
export async function questionsWorld(o: { formats?: boolean; public?: boolean } = {}): Promise<QuestionsWorld> {
  const w = await usdcWorld();
  const switches = { kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | KIND_BITS, features_enabled: V1_ON };
  expectOk(await send(w, [await I.setSwitchesIx(w.admin, switches)]));
  const limits = { ...DEFAULT_LIMITS, house_kinds: DEFAULT_LIMITS.house_kinds | KIND_BITS };
  expectOk(await send(w, [await I.setLimitsIx(w.admin, limits)]));
  const section = o.public === false ? defaultFormats() : { ...defaultFormats(), ...PUBLIC };
  if (o.formats !== false) expectOk(await send(w, [await I.setFormatsIx(w.admin, section)]));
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
  /** The house path's operator keys: raw bytes appended to the instruction's data (Sprint 53; the SDK's builder does not know them). */
  trailer?: Uint8Array;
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
    if (a.trailer) ix = { ...ix, data: Uint8Array.from([...ix.data!, ...a.trailer]) };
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
