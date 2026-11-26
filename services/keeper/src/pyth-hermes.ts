/**
 * Purpose: K8's proof as Pyth's price service gives it (QUESTION-FORMATS-SPEC 1.0.3 sections 3.2 and 3.4): the first
 *          update at or after a moment T for one or more feeds, `GET /v2/updates/price/{T}` (Hermes' "first after"
 *          request), its binary answer parsed: the accumulator update (`PNAU`), its one Wormhole VAA and, per feed, the
 *          price message and its Merkle proof. The key goes in the `Authorization` header and nowhere else; it is never
 *          logged, and no error carries it or the URL's query.
 * Version: 0.2.0 (the fix round: no redirect, an 8 s timeout, the VAA cap, a 404 left to the caller; 0.1.0)
 * Sprint:  47 (lane qs: the Cake's price records; the record script)
 *
 * The accumulator layout (Pyth's `wormhole_merkle` update data, read against a devnet poster's transactions in
 * tests/fixtures/cake-tx/): "PNAU", major 1, minor, a trailing header (length, bytes), update type 0 (Wormhole Merkle),
 * the VAA (u16 big-endian length), the number of updates (u8), and per update its message (u16 length) and proof (u8
 * count of 20-byte nodes). A message is type 0 (a price feed): the feed id, price (i64), conf (u64), exponent (i32),
 * publish time (i64), previous publish time (i64), EMA price and conf, big-endian (proof-tx.ts reads the same).
 */
import { parsePriceMessage, type PostedMessage } from "./proof-tx";

export type MerkleUpdate = { message: Uint8Array; proof: Uint8Array[]; parsed: PostedMessage };
export type AccumulatorUpdate = { vaa: Uint8Array; updates: MerkleUpdate[] };

/** The longest VAA the keeper posts (the fix round, red team M1): a devnet VAA is 292 bytes, a 13-signature one 952. */
export const MAX_VAA_BYTES = 2_048;

/**
 * Why a fetch failed: the key is refused the feed (403, `unfetchable`), the service has no update yet or does not know
 * the feed (404: the caller decides by the moment's age), or the service is down or limiting (retry).
 */
export class HermesRefused extends Error {
  constructor(
    readonly status: number,
    readonly unfetchable: boolean,
  ) {
    super(`Hermes answered ${status}`);
  }
}

export type HermesClient = {
  updateAt(feedsHex: readonly string[], at: bigint): Promise<AccumulatorUpdate>;
  /**
   * Every blob of the answer, parsed (Sprint 51 fix round, red team H1): feeds whose first updates sit in different Pythnet
   * slots come back as several blobs, each with its own VAA, and `updateAt` reads only the first. Absent, a caller treats
   * `updateAt`'s one blob as the whole answer.
   */
  updatesAt?(feedsHex: readonly string[], at: bigint): Promise<AccumulatorUpdate[]>;
};

const MAGIC = [0x50, 0x4e, 0x41, 0x55]; // "PNAU"

/** The accumulator update data of a Hermes answer, parsed; throws on anything else. */
export function parseAccumulator(bytes: Uint8Array): AccumulatorUpdate {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const need = (n: number) => {
    if (at + n > bytes.length) throw new Error("accumulator update: truncated");
  };
  need(7);
  if (!MAGIC.every((b, i) => bytes[i] === b)) throw new Error("accumulator update: not PNAU");
  if (bytes[4] !== 1) throw new Error(`accumulator update: major version ${bytes[4]}`);
  at = 6;
  const trailing = bytes[at]!;
  at += 1 + trailing;
  need(3);
  if (bytes[at] !== 0) throw new Error(`accumulator update: type ${bytes[at]} is not Wormhole Merkle`);
  const vaaLength = view.getUint16(at + 1, false);
  if (vaaLength > MAX_VAA_BYTES) throw new Error(`accumulator update: a VAA of ${vaaLength} bytes`);
  at += 3;
  need(vaaLength + 1);
  const vaa = bytes.slice(at, at + vaaLength);
  at += vaaLength;
  const count = bytes[at]!;
  at += 1;
  const updates: MerkleUpdate[] = [];
  for (let u = 0; u < count; u++) {
    need(2);
    const length = view.getUint16(at, false);
    at += 2;
    need(length + 1);
    const message = bytes.slice(at, at + length);
    at += length;
    const nodes = bytes[at]!;
    at += 1;
    need(nodes * 20);
    const proof = Array.from({ length: nodes }, (_, n) => bytes.slice(at + n * 20, at + (n + 1) * 20));
    at += nodes * 20;
    const parsed = parsePriceMessage(withLength(message));
    if (!parsed) throw new Error("accumulator update: a message that is not a price feed message");
    updates.push({ message, proof, parsed });
  }
  return { vaa, updates };
}

/** `parsePriceMessage` reads an instruction's data (8-byte discriminator, u32 length); the same frame around `message`. */
function withLength(message: Uint8Array): Uint8Array {
  const framed = new Uint8Array(12 + message.length);
  new DataView(framed.buffer).setUint32(8, message.length, true);
  framed.set(message, 12);
  return framed;
}

/** The VAA's guardian set index (version u8, then the index, big-endian u32). */
export const guardianSetIndex = (vaa: Uint8Array) => new DataView(vaa.buffer, vaa.byteOffset).getUint32(1, false);

/** K8's rule (`values/price.rs`, `first_at`): the update is the first at or after `at`. */
export const firstAt = (m: Pick<PostedMessage, "publishTime" | "prevPublishTime">, at: bigint) =>
  m.publishTime >= at && m.prevPublishTime < at;

/** Hermes at `url` with `apiKey`; `fetch` and the timeout injectable for tests. */
export function hermesClient(o: {
  url: string;
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): HermesClient {
  const get = o.fetch ?? fetch;
  const base = o.url.replace(/\/+$/, "");
  const blobs = async (feedsHex: readonly string[], at: bigint): Promise<string[]> => {
    const ids = feedsHex.map((f) => `ids[]=${f.replace(/^0x/, "")}`).join("&");
    // A redirect is refused outright: the key never follows one (the fix round, red team L2). 8 s at most [PROP].
    const answer = await get(`${base}/v2/updates/price/${at}?${ids}&encoding=base64&parsed=false`, {
      headers: { accept: "application/json", authorization: `Bearer ${o.apiKey}` },
      redirect: "error",
      signal: AbortSignal.timeout(o.timeoutMs ?? 8_000),
    });
    if (!answer.ok) throw new HermesRefused(answer.status, answer.status === 403);
    const body = (await answer.json()) as { binary?: { encoding?: string; data?: unknown } };
    const data = body.binary?.data;
    if (
      body.binary?.encoding !== "base64" ||
      !Array.isArray(data) ||
      data.length === 0 ||
      data.some((d) => typeof d !== "string")
    )
      throw new Error("Hermes' answer holds no base64 update data");
    return data as string[];
  };
  const parse = (data: string) => parseAccumulator(Uint8Array.from(Buffer.from(data, "base64")));
  return {
    updateAt: async (feedsHex, at) => parse((await blobs(feedsHex, at))[0]!),
    updatesAt: async (feedsHex, at) => (await blobs(feedsHex, at)).map(parse),
  };
}
