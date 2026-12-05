/**
 * Purpose: the indexer's question-expansion test chain (Sprint 46, lane qs): a landed transaction carrying event data
 *          as given (an unknown discriminator, a grown event, any known one), the devnet build's `ConfigChanged` with
 *          the formats section (P-1's switch on or off) and the mainnet build's without it, and a scripted RPC that
 *          counts each address's `getSignaturesForAddress`. Built over ./fake-chain.ts and the keeper's event kit.
 * Version: 0.1.0
 * Sprint:  46 (lane qs)
 */
import { getBase58Decoder } from "@solana/kit";
import { EVENT_AUTHORITY, EVENT_IX_TAG, EVENTS, PROGRAM_ID, type RpcTransaction, type SolanaRpc } from "@brot/sdk/read";

import * as T from "../../../packages/sdk/src/idl/generated/types";
import { ADDR, SIG, scripted, type FakeEvent, type Script } from "./fake-chain";

export { knownEvent, rawEvent } from "../../keeper/tests/kit/events";

/** A landed transaction whose instruction 0 emitted `datas`, listed under `accounts` too. */
export function rawTx(name: string, slot: number, datas: string[], accounts: string[] = []): RpcTransaction {
  return {
    slot: BigInt(slot),
    blockTime: BigInt(1_800_000_000 + slot),
    transaction: {
      signatures: [SIG(name)],
      message: { accountKeys: [ADDR(8), PROGRAM_ID, EVENT_AUTHORITY, ...accounts] },
    },
    meta: {
      err: null,
      innerInstructions: [
        { index: 0, instructions: datas.map((data) => ({ programIdIndex: 1, accounts: [2], data })) },
      ],
    },
  } as RpcTransaction;
}

/** The formats section as `admin_set_formats` sets it, P-1's switch `on` or off. */
export function formatsSection(on: boolean, set = true): T.FormatsSectionArgs {
  return {
    ...{ sectionSet: set, formatsEnabled: 0, publicKinds: 0, publicSources: 0, feeCapBps: 500, priceGraceSecs: 86_400 },
    ...{ counterGraceSecs: 300, cakeMinEntrySecs: 900, cakeMinWindowSecs: 900, subjectFloorsUsd: Array(14).fill(0n) },
    ...{ maxSubjects: 10, maxAnswers: 8, priceFailureHouse: on, reserved: new Uint8Array(14) },
  };
}

/** The devnet build's `ConfigChanged` (735 bytes and the formats section), `ConfigChange` 12 `Formats`. */
export function formatsChanged(on: boolean, set = true): string {
  const base = { ...T.getConfigChangedDecoder().decode(new Uint8Array(1_024)), change: T.ConfigChange.Formats };
  const payload = T.getConfigChangedWithFormatsEncoder().encode({ base, formats: formatsSection(on, set) } as never);
  const { discriminator } = EVENTS.find((e) => e.name === "ConfigChanged")!;
  return getBase58Decoder().decode(new Uint8Array([EVENT_IX_TAG, discriminator, ...payload]));
}

/** A fake chain event of `name` with `data` over its fake-chain default (a `CampaignResolved` voided, say). */
export const withData = (event: FakeEvent, data: Record<string, unknown>): FakeEvent => ({
  ...event,
  data: { ...event.data, ...data },
});

/** ./fake-chain.ts's scripted RPC, with each address's listings counted. */
export function counted(script: Script) {
  const { rpc, reads } = scripted(script);
  const listings = new Map<string, number>();
  const inner = rpc as unknown as Record<string, (...a: unknown[]) => unknown>;
  const wrapped = {
    ...inner,
    getSignaturesForAddress: (at: string, config: unknown) => {
      listings.set(at, (listings.get(at) ?? 0) + 1);
      return inner.getSignaturesForAddress!(at, config);
    },
  };
  return { rpc: wrapped as unknown as SolanaRpc, reads, listings };
}
