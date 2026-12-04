/**
 * Purpose: the events of a transaction the kit sent, decoded by the SDK (`@brot/sdk/read`), the way an
 *          indexer reads them: the LiteSVM result put in the RPC's `getTransaction` shape and passed to
 *          `decodeTransactionEvents`, decoder rules and all. For the events the kit also lays out by hand
 *          (tests/brot/events.ts), both decodings must agree, so every LiteSVM test checks the SDK.
 * Version: 0.1.0
 * Sprint:  05 (SDK): the test kit uses the SDK; Sprint 02's `decodeEvent` stays for raw bytes
 */
import { getBase58Decoder, type Address } from "@solana/kit";

import { decodeTransactionEvents, type RpcTransaction } from "@brot/sdk/read";

import { EVENTS } from "./events";
import { normalized } from "./idl";
import { decode, layoutSize, type Layout } from "./layouts";
import { CONFIG_CHANGED_DEVNET } from "./structs-questions";
import * as P from "./program";

export type Event = { name: string; data: Record<string, any> };

type Compiled = { programIdIndex(): number; accounts(): Uint8Array; data(): Uint8Array };
type Inner = { instruction(): Compiled };

/** Decodes `[0xFF, discriminator, payload]` with the kit's own layouts; null for anything else. */
export function decodeEvent(data: Uint8Array): Event | null {
  if (data[0] !== P.IX.EMIT_EVENT) return null;
  const found = Object.entries(EVENTS).find(([, e]) => e.discriminator === data[1]);
  return found ? { name: found[0], data: decode(shortened(found[0], found[1].layout, data), data, 2) } : null;
}

/**
 * `CakeRecorded` has three valid lengths: 447 bytes before Sprint 51 (no `book_closes_at`), 455 until Sprint 55 (no `data_hash` and
 * `crossing_slot`) and 495 since; an event already on a cluster decodes with the layout it was written in (`ConfigChanged`'s pattern).
 */
function shortened(name: string, layout: Layout, bytes: Uint8Array): Layout {
  if (name !== "CakeRecorded") return layout;
  const full = 2 + layoutSize(layout);
  if (bytes.length === full - 8 - 40) return layout.slice(0, -3);
  return bytes.length === full - 40 ? layout.slice(0, -2) : layout;
}

/**
 * The layout an event's bytes decode with: its own, but the devnet build's `ConfigChanged`, which carries the formats
 * section after its 735 bytes (Sprint 44, QUESTION-FORMATS-SPEC section 9).
 */
function layoutOf(name: string, layout: Layout, bytes: Uint8Array): Layout {
  const devnet = name === "ConfigChanged" && bytes.length === 2 + layoutSize(CONFIG_CHANGED_DEVNET);
  return devnet ? CONFIG_CHANGED_DEVNET : shortened(name, layout, bytes);
}

const json = (value: unknown) => JSON.stringify(value, (_, v) => (typeof v === "bigint" ? `${v}n` : v));

/**
 * The SDK's events of a successful LiteSVM transaction whose static keys are `keys`, `inner` being its
 * inner instructions per top-level instruction. An event the kit lays out comes back with the kit's
 * snake_case fields, after a check that the SDK decoded the same values; any other event comes back as
 * the SDK decodes it (camelCase).
 */
export function sentEvents(signature: string, keys: readonly Address[], inner: Inner[][]): Event[] {
  const compiled = inner.map((list) => list.map((entry) => entry.instruction()));
  const tx: RpcTransaction = {
    slot: 0n,
    transaction: { signatures: [signature], message: { accountKeys: keys } },
    meta: {
      err: null,
      innerInstructions: compiled.map((list, index) => ({
        index,
        instructions: list.map((ix) => ({
          programIdIndex: ix.programIdIndex(),
          accounts: Array.from(ix.accounts()),
          data: getBase58Decoder().decode(ix.data()),
        })),
      })),
      loadedAddresses: { writable: [], readonly: [] },
    },
  };
  return decodeTransactionEvents(tx).map((event) => {
    const found = EVENTS[event.name];
    if (!found) return { name: event.name, data: event.data as Record<string, any> };
    const bytes = compiled[event.key.ixIndex][event.key.innerIndex].data();
    const kit = decode(layoutOf(event.name, found.layout, bytes), bytes, 2);
    if (json(normalized(kit)) !== json(normalized(event.data))) {
      throw new Error(`the SDK decodes ${event.name} differently from the kit: ${json(normalized(event.data))}`);
    }
    return { name: event.name, data: kit };
  });
}
