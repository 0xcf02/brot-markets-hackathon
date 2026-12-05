/**
 * Purpose: the program's events as a node writes them, for the unknown-event tests of the keeper, the indexer and the
 *          read API (Sprint 46, lane qs): a known event encoded by the generated client, a discriminator no list
 *          names, a known one at a size the SDK does not know (an event an upgrade grew), each as an inner instruction
 *          of the program whose one account is its event authority, in a landed transaction (index form) or a
 *          simulation's answer (address form).
 * Version: 0.1.0
 * Sprint:  46 (lane qs)
 */
import { getBase58Decoder } from "@solana/kit";
import { EVENT_AUTHORITY, EVENT_IX_TAG, EVENTS, PROGRAM_ID, type RpcTransaction } from "@brot/sdk/read";

import * as T from "../../../../packages/sdk/src/idl/generated/types";

/** A real-looking address: 31 leading zero bytes, then `n`. */
export const AT = (n: number) => `${"1".repeat(31)}${n}`;
export const SIGNATURE = (name: string) => getBase58Decoder().decode(new Uint8Array(64).fill(name.charCodeAt(0)));

const base58 = (bytes: number[]) => getBase58Decoder().decode(new Uint8Array(bytes));

/** An event's inner-instruction data, `[0xFF, discriminator, payload]`, in base58. */
export const rawEvent = (discriminator: number, payload: number[] = []) =>
  base58([EVENT_IX_TAG, discriminator, ...payload]);

/** A known event's data, encoded by the generated client. */
export function knownEvent(name: string, data: Record<string, unknown>): string {
  const { discriminator } = EVENTS.find((e) => e.name === name)!;
  const encoder = (T as unknown as Record<string, () => { encode(v: never): Iterable<number> }>)[`get${name}Encoder`]();
  return rawEvent(discriminator, [...encoder.encode(data as never)]);
}

/** A `CampaignResolved` of `campaign`: `outcome` 1 YES, 2 NO, 3 Void; the rest zero unless `over` says otherwise. */
export const resolvedData = (campaign: string, over: Record<string, unknown> = {}) => ({
  ...{ campaign, seq: 3n, kind: T.ReaderKind.ClockAtLeast, outcome: 1, voidReason: T.VoidReason.None, metLate: false },
  ...{ observedValue: 0n, readAccount: AT(9), publishTime: 0n, postedSlot: 0n, resolvedAt: 1_800_000_000n },
  ...{ reviewEndsAt: 1_800_043_200n, slot: 0n, epoch: 0n },
  ...over,
});

/** A landed transaction whose instruction 0 emitted `datas` (index form, as `getTransaction` with JSON writes it). */
export function landedTx(name: string, datas: string[], failed = false): RpcTransaction {
  return {
    slot: 100n,
    blockTime: 1_800_000_100n,
    transaction: { signatures: [SIGNATURE(name)], message: { accountKeys: [AT(8), PROGRAM_ID, EVENT_AUTHORITY] } },
    meta: {
      err: failed ? { InstructionError: [0, { Custom: 6000 }] } : null,
      innerInstructions: [
        { index: 0, instructions: datas.map((data) => ({ programIdIndex: 1, accounts: [2], data })) },
      ],
    },
  } as RpcTransaction;
}

/** A simulation's inner instructions for `datas` (address form, as a node writes one it cannot parse). */
export const simulatedInner = (datas: string[]) => [
  { index: 0n, instructions: datas.map((data) => ({ programId: PROGRAM_ID, accounts: [EVENT_AUTHORITY], data })) },
];
