/**
 * Purpose: a moment's proofs (src/cake-price.ts; Sprint 47, lane qs, and its fix round), from an accumulator update
 *          built of a devnet poster's captured VAA and Merkle update (tests/fixtures/cake-tx/): the encoded VAA in one
 *          transaction, one `post_update` a feed under 1,232 bytes, a feed the answer lacks or whose update is not the
 *          first at or after the moment left unproven; on a fake landing (kit/fake-landing.ts), a post that fails still
 *          closes the VAA (red team M1), the fetched update is kept so a retry asks Pyth's service nothing (coordinator
 *          M3), a proof posted once is never posted again, and a VAA over the cap is refused before anything is sent.
 * Version: 0.2.0 (the fix round: the moment's proofs, the close in `finally`, the kept update, the VAA cap)
 * Sprint:  47 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { createNoopSigner, generateKeyPairSigner, type Address } from "@solana/kit";
import { hexToBytes } from "@brot/sdk/read";

import { postProofs, proofKey, proofSteps } from "../src/cake-price";
import { feedHex } from "../src/cake-rules";
import { TX_BYTES, wireSize, type LandingContext } from "../src/landing";
import { parseAccumulator, type AccumulatorUpdate } from "../src/pyth-hermes";
import { fakeLanding } from "./kit/fake-landing";
import { capturedData } from "./kit/tx-shape";

const u16 = (n: number) => [n >> 8, n & 255];
function accumulator(vaaPad = 0) {
  const written = capturedData("vaa-post.json", 2);
  const vaa = written.subarray(16, 16 + new DataView(written.buffer, written.byteOffset).getUint32(12, true));
  const posted = capturedData("close.json", 0);
  const length = new DataView(posted.buffer, posted.byteOffset).getUint32(8, true);
  const message = posted.subarray(12, 12 + length);
  // `post_update`'s data: the discriminator, the message (u32 length), the proof (u32 count of 20-byte nodes).
  const nodes = posted[12 + length]!;
  const proof = posted.subarray(16 + length, 16 + length + 20 * nodes);
  const v = [...vaa, ...new Array(vaaPad).fill(0)];
  return Uint8Array.from([
    0x50,
    0x4e,
    0x41,
    0x55,
    1,
    0,
    0,
    0,
    ...u16(v.length),
    ...v,
    1,
    ...u16(length),
    ...message,
    nodes,
    ...proof,
  ]);
}

const deps = (landing: LandingContext, update: AccumulatorUpdate, calls = { n: 0 }) => ({
  landing,
  hermes: { updateAt: async () => (calls.n++, update) },
  rent: async () => 2_367_280n,
  newSigner: () => generateKeyPairSigner(),
  treasuryId: () => 206,
});
const POST = hexToBytes("855fcfaf0b4f762c");
const CLOSE = hexToBytes("30ddaec6e7079826");

describe("a moment's proofs", () => {
  test("one VAA transaction, then one post a feed under 1,232 bytes; a feed the answer lacks is unproven", async () => {
    const update = parseAccumulator(accumulator());
    const m = update.updates[0]!.parsed;
    const payer = createNoopSigner("8hVuTo69CRiKdbbMDTKhymnXXAVi6zqCikLz4EuDZbjo" as Address);
    const landing = { payer } as unknown as LandingContext;
    const missingFeed = "00".repeat(32);
    const steps = await proofSteps(deps(landing, update), m.publishTime, [feedHex(m.feedId), missingFeed], update);
    expect([steps.vaaSteps.length, steps.posts.length, steps.unproven]).toEqual([1, 1, [missingFeed]]);
    expect(wireSize(payer, steps.posts[0]!.step)).toBeLessThanOrEqual(TX_BYTES);
    expect(steps.close[0]!.accounts![1]!.address).toBe(steps.posts[0]!.step[0]!.accounts![1]!.address);
    const late = await proofSteps(deps(landing, update), m.publishTime + 1n, [feedHex(m.feedId)], update);
    expect([late.posts.length, late.unproven]).toEqual([0, [feedHex(m.feedId)]]);
  });

  test("a failing post still closes the VAA; the retry reuses the kept update; a posted proof is never posted again", async () => {
    const update = parseAccumulator(accumulator());
    const m = update.updates[0]!.parsed;
    const feed = feedHex(m.feedId);
    const store = { updates: new Map(), proofs: new Map<string, Address>() };
    const calls = { n: 0 };
    const failing = fakeLanding([POST]);
    const first = await postProofs(deps(await failing.landing(), update, calls), store, m.publishTime, [feed]);
    expect(first.failed).toContain("posting");
    expect([failing.count(failing.sent, CLOSE), store.proofs.size, calls.n]).toEqual([1, 0, 1]);
    const working = fakeLanding();
    const second = await postProofs(deps(await working.landing(), update, calls), store, m.publishTime, [feed]);
    expect([second.failed, calls.n, store.proofs.has(proofKey(feed, m.publishTime))]).toEqual([null, 1, true]);
    expect([working.count(working.sent, POST), working.count(working.sent, CLOSE)]).toEqual([1, 1]);
    const third = fakeLanding();
    await postProofs(deps(await third.landing(), update, calls), store, m.publishTime, [feed]);
    expect([third.sent.length, calls.n]).toEqual([0, 1]);
  });

  test("a VAA over the 2,048-byte cap is refused before anything is created", () => {
    expect(() => parseAccumulator(accumulator(2_000))).toThrow("a VAA of");
  });
});
