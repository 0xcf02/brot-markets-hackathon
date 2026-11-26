/**
 * Purpose: the program's events a service's cluster does not know, or cannot decode (QUESTION-FORMATS-SPEC 1.0.2
 *          sections 9, 15 and 18, item 10: "the indexer, the API and the keeper skip an unknown event and alert, and ship
 *          before the program"; an unknown enum value is a hard error, never a guess). Pure: one landed or simulated
 *          transaction in, read inner instruction by inner instruction under the SDK's decoder rules
 *          (`innerInstructionEvent`, `accountKeysOf`): the events the cluster's build knows (`clusterHasEvent`) out, and
 *          every other event of the program named: one the SDK does not decode (a discriminator it does not list, a
 *          size it does not know), one it decodes but the cluster's build does not have, and one whose discriminator
 *          and size it knows but whose enum value no variant names (`undecodable`: the hard error, which each service
 *          confines to what it touches). The indexer, the API and the keeper import it, as the ledger imports the
 *          keeper's alerter, so the three read the same events.
 *          Since Sprint 51 both read a `CakeRecorded` of either length (`decodeEventBytes`, `innerEvent`).
 * Version: 0.4.0 (Sprint 51: the older `CakeRecorded`; 0.3.0, Sprint 47: the Cake's events, their campaign the `owner` after the Cake and no `seq`; 0.2.0, the fix
 *          round: per inner instruction, the undecodable named instead of thrown, the conventional campaign and `seq`;
 *          red team H2, L3, M4)
 * Sprint:  46 (the question expansion's services, lane qs); 47 (lane qs)
 *
 * A skipped event is never read further than its discriminator, its size and, at the conventional place every
 * campaign event of the program opens with (its campaign, then its `seq`: tests/unknown-events.test.ts holds it for
 * every event the SDK lists, `OFF_CONVENTION` the one exception; the Cake's events have their own place, below), a
 * candidate campaign and `seq`, which the indexer trusts only when they fill a gap of a campaign it knows, or freeze
 * one its transaction names. Only this program can sign for its event authority, so an event-shaped inner instruction of a
 * successful transaction is its own `emit`; its data is at most 1,026 bytes, and a longer string is named undecoded.
 */
import { getAddressDecoder, getBase58Decoder, getBase58Encoder } from "@solana/kit";
import {
  accountKeysOf,
  clusterHasEvent,
  decodeEventData,
  EVENT_AUTHORITY,
  EVENT_IX_TAG,
  EVENTS,
  innerInstructionEvent,
  PROGRAM_ID,
  type Cluster,
  type DecodedEvent,
  type RpcInnerInstruction,
  type RpcTransaction,
} from "@brot/sdk/read";

const CAKE_RECORDED = EVENTS.find((e) => e.name === "CakeRecorded")!;
/** The data length of a `CakeRecorded` Sprint 50's program emitted: without `book_closes_at`, its last 8 bytes (Sprint 51). */
const OLD_CAKE_RECORDED_LEN = 2 + CAKE_RECORDED.decoder.fixedSize - 8;
const widen = (bytes: Uint8Array) => {
  const padded = new Uint8Array(bytes.length + 8);
  padded.set(bytes);
  return padded;
};

/**
 * An event's bytes as the SDK reads them, and, tolerant (Sprint 51; lane qp's review: `CakeRecorded` has TWO valid lengths),
 * a `CakeRecorded` from before the book (no `book_closes_at`) read as one whose book close is 0, which a view serves as none.
 * Never a guess beyond that: any other length is the SDK's rule (null). Deploy order: a service carrying this (or the SDK's
 * own tolerant decoder) must be live before a program that emits the longer event.
 */
export function decodeEventBytes(bytes: Uint8Array): ReturnType<typeof decodeEventData> {
  const event = decodeEventData(bytes);
  if (event || bytes.length !== OLD_CAKE_RECORDED_LEN || bytes[0] !== EVENT_IX_TAG) return event;
  if (bytes[1] !== CAKE_RECORDED.discriminator) return null;
  const widened = decodeEventData(widen(bytes));
  return widened?.name === "CakeRecorded"
    ? ({ ...widened, data: { ...widened.data, bookClosesAt: 0n } } as typeof widened)
    : null;
}

/** `innerInstructionEvent`, tolerant of the older `CakeRecorded` (its program, account and size rules unchanged). */
export function innerEvent(ix: RpcInnerInstruction, keys: readonly string[]): ReturnType<typeof innerInstructionEvent> {
  const event = innerInstructionEvent(ix, keys);
  if (event || typeof ix !== "object" || ix === null || !("data" in ix) || typeof ix.data !== "string") return event;
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(getBase58Encoder().encode(ix.data));
  } catch {
    return null;
  }
  if (bytes.length !== OLD_CAKE_RECORDED_LEN || bytes[1] !== CAKE_RECORDED.discriminator) return null;
  const widened = innerInstructionEvent(
    { ...ix, data: getBase58Decoder().decode(widen(bytes)) } as RpcInnerInstruction,
    keys,
  );
  return widened?.name === "CakeRecorded"
    ? ({ ...widened, data: { ...widened.data, bookClosesAt: 0n } } as typeof widened)
    : null;
}

/** The program's largest event data: the tag, the discriminator and `MAX_EVENT_LEN` (1,024) bytes of payload. */
export const EVENT_BUFFER_LEN = 1_026;
const MAX_BASE58 = Math.ceil((EVENT_BUFFER_LEN * 8) / Math.log2(58)) + 1;

/** The campaign events whose campaign is not at the conventional place (a pool window's comes after the window). */
export const OFF_CONVENTION: readonly string[] = ["PoolWindowClosed"];
/**
 * The Cake's events (Sprint 47; section 9), which open with the Cake: a kind 19 Cake's campaign is the `owner` after it
 * (payload offset 32), and their `seq` is the Cake's own, never the campaign's, so no candidate `seq` is read from them;
 * `CakeReleased` names no campaign at all, as `PoolWindowClosed`'s candidates are never read.
 */
export const CAKE_OWNER_AFTER_CAKE: readonly string[] = ["CakeCreated", "CakeRecorded", "CakeResolved"];
export const NO_CAMPAIGN: readonly string[] = ["CakeReleased"];
const discriminators = (names: readonly string[]) =>
  new Set(EVENTS.filter((e) => names.includes(e.name)).map((e) => e.discriminator));
const offConvention = discriminators([...OFF_CONVENTION, ...NO_CAMPAIGN]);
const ownerAfterCake = discriminators(CAKE_OWNER_AFTER_CAKE);

/** Why an event was skipped: not decoded, not on the cluster, or an enum value no variant names. */
export type UnknownWhy = "not-decoded" | "not-on-cluster" | "undecodable";

export type UnknownEvent = {
  signature: string;
  ixIndex: number;
  innerIndex: number;
  /** Null past the size bound. */
  discriminator: number | null;
  /** The data's length in bytes, the tag and the discriminator included; null past the size bound. */
  length: number | null;
  why: UnknownWhy;
  /** The conventional campaign and `seq` (bytes 2 to 41), when the data is that long: candidates, never facts. */
  campaign: string | null;
  seq: bigint | null;
};

export type ReadEvents = { events: DecodedEvent[]; unknown: UnknownEvent[]; undecodable: UnknownEvent[] };

function addressesOf(ix: RpcInnerInstruction, keys: readonly string[]): { program: unknown; accounts: unknown[] } {
  if ("programIdIndex" in ix) {
    const accounts = Array.isArray(ix.accounts) ? ix.accounts.map((i) => keys[Number(i)]) : [];
    return { program: keys[Number(ix.programIdIndex)], accounts };
  }
  const accounts = "accounts" in ix && Array.isArray(ix.accounts) ? ix.accounts : [];
  return { program: ix.programId, accounts };
}

type Shape = { discriminator: number | null; length: number | null; campaign: string | null; seq: bigint | null };

/** An event-shaped inner instruction's discriminator, size and candidates, or null when it is not one. */
function shapeOf(ix: RpcInnerInstruction, keys: readonly string[]): Shape | null {
  if (typeof ix !== "object" || ix === null || !("data" in ix) || typeof ix.data !== "string") return null;
  const { program, accounts } = addressesOf(ix, keys);
  if (program !== PROGRAM_ID || accounts.length !== 1 || accounts[0] !== EVENT_AUTHORITY) return null;
  if (ix.data.length > MAX_BASE58) return { discriminator: null, length: null, campaign: null, seq: null };
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(getBase58Encoder().encode(ix.data));
  } catch {
    return null;
  }
  if (bytes.length < 2 || bytes[0] !== EVENT_IX_TAG) return null;
  if (ownerAfterCake.has(bytes[1]!)) {
    const owner = bytes.length >= 66 ? getAddressDecoder().decode(bytes.subarray(34, 66)) : null;
    return { discriminator: bytes[1]!, length: bytes.length, campaign: owner, seq: null };
  }
  const long = bytes.length >= 42 && !offConvention.has(bytes[1]!);
  return {
    ...{ discriminator: bytes[1]!, length: bytes.length },
    campaign: long ? getAddressDecoder().decode(bytes.subarray(2, 34)) : null,
    seq: long ? new DataView(bytes.buffer, bytes.byteOffset + 34, 8).getBigUint64(0, true) : null,
  };
}

/**
 * The events of `tx` that `cluster`'s build knows, in the order the transaction emitted them, and every other event of
 * the program in it, named. A failed transaction (or one without `meta`) carries none, as the decoder's rule 1 says.
 */
export function readEvents(tx: RpcTransaction, cluster: Cluster): ReadEvents {
  const out: ReadEvents = { events: [], unknown: [], undecodable: [] };
  const meta = tx.meta;
  if (!meta || meta.err !== null) return out;
  const keys = accountKeysOf(tx);
  const signature = tx.transaction.signatures[0] ?? "";
  const slot = BigInt(tx.slot);
  const blockTime = tx.blockTime === null || tx.blockTime === undefined ? null : BigInt(tx.blockTime);
  for (const group of meta.innerInstructions ?? []) {
    const ixIndex = Number(group.index);
    group.instructions.forEach((ix, innerIndex) => {
      const where = { signature, ixIndex, innerIndex };
      let event: ReturnType<typeof innerInstructionEvent>;
      try {
        event = innerEvent(ix, keys);
      } catch {
        const shape = shapeOf(ix, keys);
        if (shape) out.undecodable.push({ ...where, ...shape, why: "undecodable" });
        return;
      }
      if (event && clusterHasEvent(cluster, event.discriminator)) {
        out.events.push({ ...event, key: { signature, ixIndex: group.index, innerIndex }, slot, blockTime });
        return;
      }
      const shape = shapeOf(ix, keys);
      if (shape) out.unknown.push({ ...where, ...shape, why: event ? "not-on-cluster" : "not-decoded" });
    });
  }
  return out;
}

/** The key an unknown event's alert is de-duplicated by: one alert per discriminator and size, not per occurrence. */
export const unknownKey = (u: UnknownEvent): string => `${u.discriminator ?? "long"}:${u.length ?? "long"}:${u.why}`;

/**
 * The alert's detail: where the first one was seen and what it was; never its bytes. An undecodable one also names its
 * conventional campaign and `seq` (candidates: the event's own decoder refused it), for the runbook's first step.
 */
export const unknownDetail = (u: UnknownEvent, cluster: Cluster) => ({
  cluster,
  discriminator: u.discriminator,
  bytes: u.length,
  why: u.why,
  signature: u.signature,
  ix_index: u.ixIndex,
  inner_index: u.innerIndex,
  ...(u.why === "undecodable" ? { campaign: u.campaign, seq: u.seq === null ? null : String(u.seq) } : {}),
});
