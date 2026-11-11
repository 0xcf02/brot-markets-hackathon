/**
 * Purpose: the v5 events of the indexer's no-cluster tests (V5-PROGRAM-SPEC 1.0 §6, §6.1; Sprint 31), as the
 *          program writes them once Sprints 24 to 28 fill its rules: a join with its flags, Turbo, USD value and price
 *          time; a voucher's join; an added prize and its settlement; a sealed entry's fee; a YES proof's publish time;
 *          finalize's Turbo snapshot; a settled entry's Turbo and voucher principal; the fee's parts; a creator's
 *          cancel; the credits and the vouchers; a config change naming the team and the house opener. Each is a
 *          `FakeEvent` for fake-chain.ts's `txOf`, its other fields at zero.
 * Version: 0.0.1
 * Sprint:  31 (indexer v3)
 */
import { JOIN_FLAGS, Origin, SettleMode, Tier } from "@brot/sdk/read";

import { opened, resolved, teamSet, type FakeEvent } from "./fake-chain";

export { JOIN_FLAGS };
const ZERO = "11111111111111111111111111111111";

/** A v5 opening: a Loaf by default, with the schedule, the Turbo and sponsor rates and its question. */
export const openedV5 = (campaign: string, over: Record<string, unknown> = {}): FakeEvent =>
  opened(campaign, {
    ...{ origin: Origin.Paid, tier: Tier.Loaf, reviewWindowSecs: 21_600, contestStage1Secs: 86_400 },
    ...{ contestStage2Secs: 172_800, turboSurchargeBps: 500, turboFeeBps: 2_000, sponsorPrizeBps: 8_500 },
    ...{ seederUntil: 1_800_250_000n, question: campaign, questionKey: new Uint8Array(32).fill(7) },
    ...over,
  });

type JoinMore = { flags?: number; turbo?: bigint; usd?: bigint; priceTime?: bigint };

/** An `EntryAdded`: `side` 0 is YES. */
export const join = (
  campaign: string,
  seq: bigint,
  baker: string,
  side: 0 | 1,
  amount: bigint,
  pools: readonly bigint[],
  more: JoinMore = {},
): FakeEvent => ({
  name: "EntryAdded",
  data: {
    ...{ campaign, seq, baker, side, isFirst: false, amount, poolYes: pools[0], poolNo: pools[1] },
    ...{ flags: more.flags ?? 0, turboAmount: more.turbo ?? 0n, usdMicros: more.usd ?? 0n },
    pricePublishTime: more.priceTime ?? 0n,
  },
});

/** A `VoucherUsed`: the whole voucher as the entry, VOUCHER flagged. */
export const voucherUsed = (
  campaign: string,
  seq: bigint,
  baker: string,
  side: 0 | 1,
  amount: bigint,
  pools: readonly bigint[],
  voucher: string,
  nonce = 1n,
): FakeEvent => ({
  name: "VoucherUsed",
  data: {
    ...join(campaign, seq, baker, side, amount, pools, { flags: JOIN_FLAGS.voucher }).data,
    ...{ voucher, nonce },
  },
});

export const prizeAdded = (
  campaign: string,
  seq: bigint,
  sponsor: string,
  isCreator: boolean,
  prize: bigint,
  brot: bigint,
  count: number,
): FakeEvent => ({
  name: "SponsorPrizeAdded",
  data: {
    ...{ campaign, seq, sponsor, isCreator, usd: 500n, paid: prize + brot, prizeLamports: prize, brotLamports: brot },
    ...{ price: 10_000_000_000n, exponent: -8, publishTime: 1_799_999_000n, sponsorPrizeLamports: prize },
    sponsorsCount: count,
  },
});

export const prizeSettled = (campaign: string, seq: bigint, sponsor: string, returned: bigint): FakeEvent => ({
  name: "SponsorPrizeSettled",
  data: { campaign, seq, sponsor, prizeReturned: returned, rentReturned: 1_781_760n },
});

export const sealedHeld = (campaign: string, seq: bigint, sponsor: string): FakeEvent => ({
  name: "SealedFeeHeld",
  data: {
    ...{ campaign, seq, sponsor, entryUsd: 500n, paid: 5n, entryLamports: 4n, feeLamports: 1n, feeTotal: 1n },
    ...{ price: 10_000_000_000n, exponent: -8, publishTime: 0n },
  },
});

/** A YES on a price campaign, whose proof was published at `publishTime`: joins from then on are late. */
export const resolvedYes = (campaign: string, seq: bigint, publishTime: bigint): FakeEvent => {
  const event = resolved(campaign, seq, 1);
  return { ...event, data: { ...event.data, publishTime } };
};

export const finalizedV5 = (
  campaign: string,
  seq: bigint,
  settleMode: SettleMode,
  turbo: { winning: bigint; losing: bigint; fee: bigint; distributable: bigint },
  sponsorPrize = 0n,
): FakeEvent => ({
  name: "CampaignFinalized",
  data: {
    ...{ campaign, seq, settleMode, winningTotal: 0n, losingTotal: 0n, refundedLate: 0n, feeTotal: 0n },
    ...{ fromPot: 0n, fromFee: 0n, distributable: 0n, turboWinning: turbo.winning, turboLosing: turbo.losing },
    ...{ turboFee: turbo.fee, turboDistributable: turbo.distributable, sponsorPrizeLamports: sponsorPrize },
  },
});

export const entrySettled = (
  campaign: string,
  seq: bigint,
  baker: string,
  amount: bigint,
  settleMode: SettleMode,
  turbo = 0n,
  voucherToFee = 0n,
): FakeEvent => ({
  name: "EntrySettled",
  data: { campaign, seq, baker, amount, settleMode, turboAmount: turbo, voucherToFee },
});

export const feeCollected = (
  campaign: string,
  seq: bigint,
  amount: bigint,
  house: bigint,
  turbo: bigint,
): FakeEvent => ({
  name: "FeeCollected",
  data: { campaign, seq, amount, openingFeeKept: 0n, houseShare: house, turboFee: turbo },
});

export const cancelledBy = (campaign: string, seq: bigint, signer: string, creditBurned: boolean): FakeEvent => ({
  name: "CampaignCancelled",
  data: { campaign, seq, signer, origin: Origin.Credit, creditBurned, valveReleased: true },
});

export const creditsSet = (creator: string, signer: string, loaf: number, revision: number): FakeEvent => ({
  name: "CreditsSet",
  data: {
    ...{ signer, creator, loaf, batch: 1, bakery: 0, level: 1, expiresAt: 1_805_000_000n, revision },
    rentPayer: signer,
  },
});

export const creditsClosed = (creator: string, signer: string): FakeEvent => ({
  name: "CreditsClosed",
  data: { signer, creator, rentPayer: signer, rentReturned: 1_781_760n },
});

export const voucherLoaded = (voucher: string, baker: string, loadedBy: string, lamports: bigint): FakeEvent => ({
  name: "VoucherLoaded",
  data: { loadedBy, baker, voucher, lamports, nonce: 1n, expiresAt: 1_805_184_000n },
});

export const voucherReclaimed = (voucher: string, baker: string, loadedBy: string, lamports: bigint): FakeEvent => ({
  name: "VoucherReclaimed",
  data: { voucher, baker, loadedBy, lamports, nonce: 1n, rentReturned: 1_559_040n },
});

/** A `ConfigChanged` naming the team and the house opener. */
export const rolesSet = (team: readonly string[], houseOpener: string): FakeEvent => {
  const event = teamSet(team);
  const roles = { creditsAuthority: ZERO, houseOpener, voucherAuthority: ZERO };
  return { ...event, data: { ...event.data, roles } };
};
