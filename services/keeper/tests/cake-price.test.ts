/**
 * Purpose: the steps of a kind 19 price record (src/cake-price.ts's `priceSteps`; Sprint 47, lane qs), from an
 *          accumulator update built of a devnet poster's captured VAA and Merkle update (tests/fixtures/cake-tx/): the
 *          encoded VAA in one transaction; per subject proven, its `post_update` and the keeper's `cake_record` naming
 *          that subject alone, in one transaction under 1,232 bytes; a subject whose feed the answer lacks, or whose
 *          update is not the first at or after the moment, left unproven; and the VAA closed last.
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { address, createNoopSigner, generateKeyPairSigner } from "@solana/kit";

import { priceSteps } from "../src/cake-price";
import { TX_BYTES, wireSize, type LandingContext } from "../src/landing";
import { parseAccumulator } from "../src/pyth-hermes";
import { capturedData } from "./kit/tx-shape";

const KEEPER = address("8hVuTo69CRiKdbbMDTKhymnXXAVi6zqCikLz4EuDZbjo");
const CAKE = address("AGnCQMX3eoZG1qRE5XesNfZuecTDTHUFu6LysesB46tT");
const CAMPAIGN = address("2Q2Zk8j4uw2QRaxkgpno2jaT3uzVXpmsfoT2frg3u9Bi");

function capturedUpdate() {
  const written = capturedData("vaa-post.json", 2);
  const vaa = written.subarray(16, 16 + new DataView(written.buffer, written.byteOffset).getUint32(12, true));
  const posted = capturedData("close.json", 0);
  const length = new DataView(posted.buffer, posted.byteOffset).getUint32(8, true);
  const message = posted.subarray(12, 12 + length);
  // `post_update`'s data: the discriminator, the message (u32 length), the proof (u32 count of 20-byte nodes).
  const nodes = posted[12 + length]!;
  const proof = posted.subarray(16 + length, 16 + length + 20 * nodes);
  const u16 = (n: number) => [n >> 8, n & 255];
  return parseAccumulator(
    Uint8Array.from([
      ...[0x50, 0x4e, 0x41, 0x55, 1, 0, 0, 0],
      ...u16(vaa.length),
      ...vaa,
      1,
      ...u16(length),
      ...message,
      nodes,
      ...proof,
    ]),
  );
}

const payer = createNoopSigner(KEEPER);
const deps = {
  landing: { payer } as unknown as LandingContext,
  rent: async () => 2_367_280n,
  newSigner: () => generateKeyPairSigner(),
  treasuryId: () => 206,
};

describe("a price record's steps", () => {
  test("one VAA transaction, then each proven subject's post and record in one transaction under 1,232 bytes", async () => {
    const update = capturedUpdate();
    const m = update.updates[0]!.parsed;
    const due = [
      { subject: 0, what: 1 as const, source: 0, window: "due" as const, at: m.publishTime, feedId: m.feedId },
      {
        subject: 1,
        what: 1 as const,
        source: 0,
        window: "due" as const,
        at: m.publishTime,
        feedId: new Uint8Array(32),
      },
    ];
    const steps = await priceSteps(deps, CAKE, CAMPAIGN, m.publishTime, due, update);
    expect(steps.vaaSteps.length).toBe(1);
    expect(steps.unproven).toEqual([1]);
    expect(steps.records.length).toBe(1);
    const [post, record] = steps.records[0]!.step;
    expect(record!.accounts!.map((a) => a.address).slice(0, 2)).toEqual([CAKE, CAMPAIGN]);
    expect(record!.accounts![4]!.address).toBe(post!.accounts![4]!.address);
    expect(Array.from(record!.data!.subarray(0, 4))).toEqual([60, 1, 1, 0]);
    expect(wireSize(payer, steps.records[0]!.step)).toBeLessThanOrEqual(TX_BYTES);
    expect(steps.close[0]!.accounts![1]!.address).toBe(post!.accounts![1]!.address);
  });

  test("an update that is not the first at or after the moment proves nothing", async () => {
    const update = capturedUpdate();
    const m = update.updates[0]!.parsed;
    const due = [
      { subject: 0, what: 0 as const, source: 0, window: "due" as const, at: m.publishTime + 1n, feedId: m.feedId },
    ];
    const steps = await priceSteps(deps, CAKE, CAMPAIGN, m.publishTime + 1n, due, update);
    expect([steps.records.length, steps.unproven]).toEqual([0, [0]]);
  });
});
