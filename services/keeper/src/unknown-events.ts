/**
 * Purpose: the program's events a service's cluster does not know (QUESTION-FORMATS-SPEC 1.0.2 sections 9 and 18, item
 *          10: "the indexer, the API and the keeper skip an unknown event and alert, and ship before the program"). Pure:
 *          one landed or simulated transaction in, the events the cluster's build knows out, and the others named. A
 *          known event is one the SDK decodes (`decodeTransactionEvents`, its four decoder rules) whose discriminator
 *          the cluster's list holds (`clusterHasEvent`); an unknown one is an inner instruction of this program whose
 *          one account is its event authority and whose data starts with the event tag, but which the SDK does not
 *          decode (a discriminator it does not list, or a size it does not know: an event the upgrade grew), or one
 *          the SDK decodes and the cluster's build does not have. The indexer, the API and the keeper import it, as the
 *          ledger imports the keeper's alerter, so the three skip the same events.
 * Version: 0.1.0
 * Sprint:  46 (the question expansion's services, lane qs)
 *
 * An unknown event is never read further: only its discriminator and size are named. A known event that carries an
 * enum value its decoder does not list still throws (the SDK's codecs refuse it): that is a hard error, never a skip
 * (section 15). Only this program can sign for its event authority, so an event-shaped inner instruction of a successful
 * transaction is the program's own `emit`; its data is at most `EVENT_BUFFER_LEN` (1,026 bytes, events/self_cpi.rs),
 * and a longer string is named without being decoded, since base58 decoding costs the square of the length.
 */
import { getBase58Encoder } from "@solana/kit";
import {
  accountKeysOf,
  clusterHasEvent,
  decodeTransactionEvents,
  EVENT_AUTHORITY,
  EVENT_IX_TAG,
  PROGRAM_ID,
  type Cluster,
  type DecodedEvent,
  type RpcInnerInstruction,
  type RpcTransaction,
} from "@brot/sdk/read";

/** The program's largest event data: the tag, the discriminator and `MAX_EVENT_LEN` (1,024) bytes of payload. */
export const EVENT_BUFFER_LEN = 1_026;
/** The longest base58 string `EVENT_BUFFER_LEN` bytes can be, plus one character for the rounding. */
const MAX_BASE58 = Math.ceil((EVENT_BUFFER_LEN * 8) / Math.log2(58)) + 1;

/** Why an event was skipped: the SDK does not decode it, or the cluster's build has no such event. */
export type UnknownWhy = "not-decoded" | "not-on-cluster";

/** An event skipped: where it sits (the decoder's rule 4), its discriminator (null past the size bound), its size. */
export type UnknownEvent = {
  signature: string;
  ixIndex: number;
  innerIndex: number;
  discriminator: number | null;
  /** The data's length in bytes, the tag and the discriminator included; null past the size bound. */
  length: number | null;
  why: UnknownWhy;
};

export type ReadEvents = { events: DecodedEvent[]; unknown: UnknownEvent[] };

/** The program and accounts of `ix`, as addresses, whichever way the node wrote them (the decoder's rule 3). */
function addressesOf(ix: RpcInnerInstruction, keys: readonly string[]): { program: unknown; accounts: unknown[] } {
  if ("programIdIndex" in ix) {
    const accounts = Array.isArray(ix.accounts) ? ix.accounts.map((i) => keys[Number(i)]) : [];
    return { program: keys[Number(ix.programIdIndex)], accounts };
  }
  const accounts = "accounts" in ix && Array.isArray(ix.accounts) ? ix.accounts : [];
  return { program: ix.programId, accounts };
}

/** An event-shaped inner instruction's discriminator and size, or null when `ix` is not one of the program's events. */
function shapeOf(ix: RpcInnerInstruction, keys: readonly string[]) {
  if (typeof ix !== "object" || ix === null || !("data" in ix) || typeof ix.data !== "string") return null;
  const { program, accounts } = addressesOf(ix, keys);
  if (program !== PROGRAM_ID || accounts.length !== 1 || accounts[0] !== EVENT_AUTHORITY) return null;
  if (ix.data.length > MAX_BASE58) return { discriminator: null, length: null };
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(getBase58Encoder().encode(ix.data));
  } catch {
    return null;
  }
  if (bytes.length < 2 || bytes[0] !== EVENT_IX_TAG) return null;
  return { discriminator: bytes[1]!, length: bytes.length };
}

/**
 * The events of `tx` that `cluster`'s build knows, in the order the transaction emitted them, and every other event of
 * the program in it, named. A failed transaction (or one without `meta`) carries none, as the decoder's rule 1 says.
 */
export function readEvents(tx: RpcTransaction, cluster: Cluster): ReadEvents {
  const decoded = decodeTransactionEvents(tx);
  const events = decoded.filter((e) => clusterHasEvent(cluster, e.discriminator));
  const unknown: UnknownEvent[] = decoded
    .filter((e) => !clusterHasEvent(cluster, e.discriminator))
    .map((e) => ({
      ...{ signature: e.key.signature, ixIndex: Number(e.key.ixIndex), innerIndex: Number(e.key.innerIndex) },
      ...{ discriminator: e.discriminator, length: null, why: "not-on-cluster" as const },
    }));
  const meta = tx.meta;
  if (!meta || meta.err !== null) return { events, unknown };
  const seen = new Set(decoded.map((e) => `${Number(e.key.ixIndex)}:${Number(e.key.innerIndex)}`));
  const keys = accountKeysOf(tx);
  const signature = tx.transaction.signatures[0] ?? "";
  for (const group of meta.innerInstructions ?? []) {
    const ixIndex = Number(group.index);
    group.instructions.forEach((ix, innerIndex) => {
      if (seen.has(`${ixIndex}:${innerIndex}`)) return;
      const shape = shapeOf(ix, keys);
      if (shape) unknown.push({ signature, ixIndex, innerIndex, ...shape, why: "not-decoded" });
    });
  }
  unknown.sort((a, b) => a.ixIndex - b.ixIndex || a.innerIndex - b.innerIndex);
  return { events, unknown };
}

/** The key an unknown event's alert is de-duplicated by: one alert per discriminator and size, not per occurrence. */
export const unknownKey = (u: UnknownEvent): string => `${u.discriminator ?? "long"}:${u.length ?? "long"}:${u.why}`;

/** The alert's detail: where the first one was seen and what it was; never its bytes. */
export const unknownDetail = (u: UnknownEvent, cluster: Cluster) => ({
  cluster,
  discriminator: u.discriminator,
  bytes: u.length,
  why: u.why,
  signature: u.signature,
  ix_index: u.ixIndex,
  inner_index: u.innerIndex,
});
