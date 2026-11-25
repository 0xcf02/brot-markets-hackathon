/**
 * Purpose: the indexer's pot test chain (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2 and 9; Sprint 50, lane qs): a pot's
 *          events as the program writes them (`PotOpened` carrying the question's true content hash, joins, the Cake's
 *          records and resolution under the pot's own `seq`, the snapshot, each settlement and the close), the creating
 *          `pot_open` or `house_pot_open` as the transaction's top-level instruction (the Codama client's encoding), and
 *          a landed transaction listing the pot and its Cake among its accounts. A multiple-choice question of three
 *          prices and "none" by default. Each event is a `FakeEvent` for ./fake-chain.ts's `txOf`.
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { getBase58Decoder, type Address } from "@solana/kit";
import {
  Currency,
  Format,
  Origin,
  PotSettleMode,
  potContentHash,
  potExpandedContent,
  potStoredSubjects,
  SubjectSource,
  Tier,
  VoidReason,
  type PotAsk,
  type RpcTransaction,
} from "@brot/sdk/read";
import { potQuestionArgs } from "@brot/sdk/tx";

import {
  getHousePotOpenInstructionDataEncoder,
  getPotOpenInstructionDataEncoder,
} from "../../../packages/sdk/src/idl/generated/instructions";
import * as K from "./cake-chain";
import { ADDR, type FakeEvent } from "./fake-chain";

const { OPENS } = K;
export const [POT, OPENER, BAKER_A, BAKER_B, SPONSOR] = [ADDR(2), ADDR(3), ADDR(4), ADDR(5), ADDR(6)];
export const CLOSE = OPENS + 500_000n;
export const DEADLINE = OPENS + 600_000n;
export const SOL = 1_000_000_000n;
const ZERO = "11111111111111111111111111111111" as Address;

/** Question 63's shape: the changes of three prices, and "none": four answers. */
export const askF4: PotAsk = {
  format: Format.MultipleChoice,
  answerCount: 4,
  deadlineAt: DEADLINE,
  subjects: [0, 1, 2].map((feedIndex) => ({ source: SubjectSource.PythPrice, feedIndex })),
};
/** Question 71's shape: a price in five ranges (four bounds). */
export const askF5: PotAsk = {
  format: Format.Ranges,
  answerCount: 5,
  deadlineAt: DEADLINE,
  subjects: [{ source: SubjectSource.PythPrice, feedIndex: 3 }],
  values: [6_000n, 7_000n, 8_000n, 9_000n],
};

export type Open = {
  house?: boolean;
  operators?: Address[];
  kept?: boolean;
  sig?: string;
  slot?: number;
  pot?: string;
  /** The accounts the instruction passes after its listed slots (a live price, then the subjects' accounts). */
  extra?: string[];
};

/** The `PotOpened` of `ask` with its true content hash. */
export function potOpened(ask: PotAsk, over: Record<string, unknown> = {}, pot = POT): FakeEvent {
  const currency = (over.currency as number | undefined) ?? Currency.Sol;
  const hash = potContentHash(ask, potExpandedContent(ask, currency, OPENS), potStoredSubjects(ask, "devnet"));
  return {
    name: "PotOpened",
    data: {
      ...{ pot, seq: 0n, cake: ZERO, contentHash: hash, format: ask.format, subjectCount: ask.subjects.length },
      ...{ answerCount: ask.answerCount, origin: Origin.Paid, tier: Tier.Loaf, currency, flags: 0, opener: OPENER },
      ...{
        prizeLamports: 4n * SOL,
        openingFee: SOL,
        opensAt: OPENS,
        entriesCloseAt: CLOSE,
        deadlineAt: ask.deadlineAt,
      },
      ...{ birthValues: Array(10).fill(0n), birthSlot: 10n, questionKey: new Uint8Array(32), feeBps: 1_000 },
      ...{ feeCapBps: 500, creatorShareBps: 100, oneSidedFeeBps: 100, turboSurchargeBps: 0, turboFeeBps: 0 },
      ...{ sponsorPrizeBps: 0, reviewWindowSecs: 43_200, contestStage1Secs: 86_400, contestStage2Secs: 172_800 },
      ...{ minEntryLamports: 1_000_000n, openingUsd: 500n, openingPrice: 0n, openingPriceExponent: 0 },
      openingPricePublishTime: 0n,
      ...over,
    },
  };
}

/** A transaction landing `events` and listing `accounts` (the pot and its Cake), with the creating instruction. */
export function landed(name: string, slot: number, events: FakeEvent[], accounts: string[] = [POT]): RpcTransaction {
  return K.txWith(name, slot, events, accounts);
}

/** The opening transaction: `PotOpened` and the top-level `pot_open` (or `house_pot_open`) that signed it. */
export function opening(ask: PotAsk, cake: string, o: Open = {}, over: Record<string, unknown> = {}): RpcTransaction {
  const pot = o.pot ?? POT;
  const origin = o.house ? Origin.House : Origin.Paid;
  const extra = o.extra ?? [];
  const tx = landed(
    o.sig ?? "a",
    o.slot ?? 10,
    [potOpened(ask, { cake, origin, ...over }, pot)],
    [pot, cake, ...extra],
  );
  if (o.kept === false) return tx;
  const asked = potQuestionArgs(ask);
  const data = o.house
    ? getHousePotOpenInstructionDataEncoder().encode({
        ...{ asked, currency: Currency.Sol, expectedParamsVersion: 1 },
        operators: [...(o.operators ?? []), ZERO, ZERO].slice(0, 2) as Address[],
      })
    : getPotOpenInstructionDataEncoder().encode({
        ...{ asked, origin: Origin.Paid, tier: Tier.Loaf, currency: Currency.Sol },
        ...{ maxLamports: 0n, expectedParamsVersion: 1 },
      });
  const keys = tx.transaction.message.accountKeys as string[];
  const instructions = [
    {
      programIdIndex: 1,
      accounts: [...Array(o.house ? 10 : 11).fill(0), ...extra.map((a) => keys.indexOf(a))],
      data: getBase58Decoder().decode(data),
    },
  ];
  return { ...tx, transaction: { ...tx.transaction, message: { ...tx.transaction.message, instructions } } } as never;
}

/** `PotJoined`: the baker's money on one answer; `flags` 4 is a voucher join, 8 a join the program did not price. */
export function joined(seq: bigint, baker: string, answer: number, amount: bigint, over: Record<string, unknown> = {}) {
  return {
    name: "PotJoined",
    data: {
      ...{
        pot: POT,
        seq,
        baker,
        answer,
        flags: 0,
        index: 0,
        guess: 0n,
        amount,
        turboAmount: 0n,
        usdMicros: amount / 10_000n,
      },
      ...{ pricePublishTime: 0n, joinedAt: OPENS + 100n, entryTotal: amount, isFirst: false, answerPool: amount },
      joinedSlot: 20n,
      ...over,
    },
  } as FakeEvent;
}

/** A price record of the pot's Cake (`what` 0 baseline, 1 measure) of the subjects in `recs`. */
export const recorded = (cake: string, seq: bigint, what: 0 | 1, recs: K.Rec[]) =>
  K.cakeRecorded(cake, POT, seq, what, recs);

/** `CakeResolved` of the pot's Cake: `winners` the answers' bits; a void names its reason. */
export const resolvedCake = (cake: string, seq: bigint, winners: number, reason?: VoidReason) =>
  K.cakeResolved(cake, POT, seq, winners, reason);

export const confirmed = (seq: bigint): FakeEvent => ({
  name: "PotConfirmed",
  data: { pot: POT, seq, signer: SPONSOR },
});

export function finalized(seq: bigint, mode: PotSettleMode, winners: number, over: Record<string, unknown> = {}) {
  return {
    name: "PotFinalized",
    data: {
      ...{ pot: POT, seq, settleMode: mode, winners, voidReason: VoidReason.None, earlyRight: 2n * SOL },
      ...{ earlyWrong: SOL, weightedRight: 2n * SOL, fee: 100_000_000n, share: 10_000_000n },
      ...{ distributable: 2_890_000_000n + 4n * SOL, turboFee: 0n, turboDistributable: 0n },
      ...{ prizeLamports: 4n * SOL, backstop: false },
      ...over,
    },
  } as FakeEvent;
}

export const entrySettled = (seq: bigint, baker: string, answer: number, paid: bigint, put: bigint) =>
  ({
    name: "PotEntrySettled",
    data: {
      ...{ pot: POT, seq, baker, answer, paid, turboPaid: 0n, net: paid - put },
      ...{ voucherToFee: 0n, oneSidedFee: 0n },
    },
  }) as FakeEvent;

export const feeCollected = (seq: bigint, fee: bigint): FakeEvent => ({
  name: "PotFeeCollected",
  data: { pot: POT, seq, fee, turboFee: 0n, openingFeeKept: 0n, houseShare: 0n },
});

export const shareSettled = (seq: bigint, share: bigint): FakeEvent => ({
  name: "PotCreatorShareSettled",
  data: { pot: POT, seq, creator: OPENER, share },
});

export const prizeSettled = (seq: bigint, amount: bigint, returned = false): FakeEvent => ({
  name: "PotPrizeSettled",
  data: {
    ...{ pot: POT, seq, recipient: OPENER, sponsor: ZERO, amount, brotPart: 0n, returned },
    openingFeeReturned: 0n,
  },
});

export const closedPot = (seq: bigint): FakeEvent => ({
  name: "PotClosed",
  data: {
    ...{ pot: POT, seq, payer: OPENER, potRent: 11_581_440n, cakeRent: 15_144_960n, dust: 3n },
    ...{ vaultRent: 890_880n, markerRent: 1_000_000n },
  },
});

export { OPENS };
