/**
 * Purpose: the pot's review, snapshot, settlement and close events as the program writes them (QUESTION-FORMATS-SPEC
 *          1.0.5 section 9; Sprint 50, lane qs), for the indexer's pot tests: `PotConfirmed`, `PotFinalized` (the mode,
 *          the winners' bits, the snapshot's figures), `PotEntrySettled` (what an entry was paid and its net), the fee,
 *          the creator's share, the prize, `PotClosed`. Each is a `FakeEvent` for ./fake-chain.ts's `txOf`; ./pot-chain.ts
 *          re-exports them.
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { VoidReason, type PotSettleMode } from "@brot/sdk/read";

import type { FakeEvent } from "./fake-chain";

const [POT, OPENER, SPONSOR] = [
  "11111111111111111111111111111112",
  "11111111111111111111111111111113",
  "11111111111111111111111111111116",
];
const SOL = 1_000_000_000n;
const ZERO = "11111111111111111111111111111111";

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
