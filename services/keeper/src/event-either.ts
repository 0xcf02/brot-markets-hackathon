/**
 * Purpose: an event's bytes as the SDK reads them, and, tolerant (Sprint 51; lane qp's review: `CakeRecorded` has TWO valid
 *          lengths), a `CakeRecorded` from before the book (the program's Sprint 50 build: no `book_closes_at`, its last 8 bytes)
 *          read as one whose book close is 0, which a view serves as none. Never a guess beyond that: any other length is the
 *          SDK's rule (null, an unknown event). The indexer (stored and landed events), the API and the keeper read through it
 *          (unknown-events.ts, the indexer's codec). The SDK's own decoder, lane qw's, takes both in its fix round; until it is
 *          merged this stands. Deploy order: a service that carries this must be live before a program that emits 455 bytes.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { getBase58Decoder, getBase58Encoder } from "@solana/kit";
import { decodeEventData, EVENT_IX_TAG, EVENTS, innerInstructionEvent, type RpcInnerInstruction } from "@brot/sdk/read";

const CAKE_RECORDED = EVENTS.find((e) => e.name === "CakeRecorded")!;
/** The data length of the older `CakeRecorded`: the tag, the discriminator and the payload without its last 8 bytes. */
export const OLD_CAKE_RECORDED_LEN = 2 + CAKE_RECORDED.decoder.fixedSize - 8;
const widen = (bytes: Uint8Array) => {
  const padded = new Uint8Array(bytes.length + 8);
  padded.set(bytes);
  return padded;
};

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
  const data = getBase58Decoder().decode(widen(bytes));
  const widened = innerInstructionEvent({ ...ix, data } as RpcInnerInstruction, keys);
  return widened?.name === "CakeRecorded"
    ? ({ ...widened, data: { ...widened.data, bookClosesAt: 0n } } as typeof widened)
    : null;
}
