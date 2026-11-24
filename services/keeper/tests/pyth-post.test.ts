/**
 * Purpose: the keeper posts K8's proof as a devnet poster on the upgraded Pyth generation does (src/pyth-post.ts,
 *          src/pyth-hermes.ts; Sprint 47, lane qs), held to its captured transactions (tests/fixtures/cake-tx/): the
 *          encoded VAA's creation, initialization, write and verification in one transaction, byte for byte with the
 *          same accounts and flags; `post_update` with its message, proof and treasury; `close_encoded_vaa` and
 *          `reclaim_rent`; the guardian set, config and treasury PDAs; and an accumulator update built from the
 *          captured VAA and Merkle update parsed back to them (no Hermes call: the keeper holds no key here).
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { address, createNoopSigner } from "@solana/kit";

import { firstAt, guardianSetIndex, parseAccumulator } from "../src/pyth-hermes";
import {
  closeEncodedVaaIx,
  guardianSet,
  postUpdateIx,
  receiverConfig,
  receiverTreasury,
  reclaimRentIx,
  vaaGroups,
  WORMHOLE_ID,
} from "../src/pyth-post";
import { capturedData, capturedShape, capturedTx, compiledShape } from "./kit/tx-shape";

const POSTER = address("8hVuTo69CRiKdbbMDTKhymnXXAVi6zqCikLz4EuDZbjo");
const VAA_ACCOUNT = address("3Ls1bg6YafMapNLwZMmNn63sEAiwWYjskJqyaddMsBTZ");
const poster = createNoopSigner(POSTER);
const vaaSigner = createNoopSigner(VAA_ACCOUNT);

/** The VAA the poster wrote (write_encoded_vaa: discriminator, index, length, bytes). */
const written = capturedData("vaa-post.json", 2);
const vaa = written.subarray(16, 16 + new DataView(written.buffer, written.byteOffset).getUint32(12, true));
/** The Merkle update the poster's first `post_update` carried in close.json. */
const posted = capturedData("close.json", 0);
const view = new DataView(posted.buffer, posted.byteOffset, posted.byteLength);
const messageLength = view.getUint32(8, true);
const message = posted.slice(12, 12 + messageLength);
const nodes = view.getUint32(12 + messageLength, true);
const proof = Array.from({ length: nodes }, (_, n) =>
  posted.slice(16 + messageLength + 20 * n, 16 + messageLength + 20 * (n + 1)),
);
const treasuryId = posted[16 + messageLength + 20 * nodes]!;

describe("the encoded VAA, as the devnet poster sent it", () => {
  test("its guardian set is the VAA's index 1, at the captured address", async () => {
    expect(guardianSetIndex(vaa)).toBe(1);
    expect(await guardianSet(1)).toBe(address("59LY6jV5LcoEdXrhNhX7AJQmW1gHUHQWSLy3299CgGBY"));
  });

  test("created, initialized, written whole and verified in one transaction, byte for byte", async () => {
    const lamports = BigInt(capturedTx("vaa-post.json").meta.postBalances[1]);
    const groups = await vaaGroups(poster, vaaSigner, vaa, lamports, await guardianSet(1), () => true);
    expect(groups.length).toBe(1);
    expect(compiledShape(POSTER, groups[0]!)).toEqual(capturedShape("vaa-post.json"));
  });

  test("a VAA too large for one transaction is split, the rest written with the verification", async () => {
    const set = await guardianSet(1);
    const fits = (ixs: { data?: ArrayLike<number> }[]) => ixs.reduce((n, ix) => n + (ix.data?.length ?? 0), 0) <= 200;
    const groups = await vaaGroups(poster, vaaSigner, vaa, 1n, set, fits as never);
    expect(groups.length).toBe(2);
    const [first, second] = groups;
    const firstWrite = first![2]!.data!;
    const secondWrite = second![0]!.data!;
    const cut = new DataView(Uint8Array.from(secondWrite).buffer).getUint32(8, true);
    expect(cut).toBeGreaterThan(0);
    expect(firstWrite.length - 16 + (secondWrite.length - 16)).toBe(vaa.length);
    expect(second![1]!.programAddress).toBe(WORMHOLE_ID);
  });
});

describe("the receiver's post_update and the closes", () => {
  test("the config and the treasury are the captured PDAs", async () => {
    expect(await receiverConfig()).toBe(address("H3R4M45f2gyqp6geVUruapzZdyxpgGZ96UnWkDM3ndye"));
    expect(treasuryId).toBe(206);
    expect(await receiverTreasury(treasuryId)).toBe(address("2CKhd3cNr4tqAsBeHfuDnmqoTajnSr9ie9QbPXi94qe9"));
  });

  test("post_update, close_encoded_vaa and reclaim_rent as the poster's last transaction sent them", async () => {
    const shape = capturedShape("close.json");
    const ours = shape.filter((ix) => ix.program !== "G6tAikdQGsfpNMK5GuK39QxLHyPBosePgBnJQMAoJNMt");
    const account = createNoopSigner(address(ours[0]!.accounts[4]!.address));
    const reclaimed = ours.slice(2).map((ix) => address(ix.accounts[1]!.address));
    const ixs = [
      await postUpdateIx(poster, VAA_ACCOUNT, { message, proof }, account, treasuryId),
      closeEncodedVaaIx(poster, VAA_ACCOUNT),
      ...reclaimed.map((at) => reclaimRentIx(poster, at)),
    ];
    const mine = compiledShape(POSTER, ixs);
    expect(mine.map((ix) => ix.data)).toEqual(ours.map((ix) => ix.data));
    expect(mine.map((ix) => ix.accounts.map((a) => a.address))).toEqual(
      ours.map((ix) => ix.accounts.map((a) => a.address)),
    );
    // A flag is the transaction's: compare each of our accounts' flags with the captured transaction's.
    for (const [i, ix] of mine.entries())
      for (const [j, meta] of ix.accounts.entries()) expect(meta).toEqual(ours[i]!.accounts[j]!);
  });
});

describe("the accumulator update", () => {
  test("built from the captured VAA and Merkle update, it parses back to them, the message K8's first update", () => {
    const u16 = (n: number) => Uint8Array.of(n >> 8, n & 255);
    const bytes = Uint8Array.from([
      ...[0x50, 0x4e, 0x41, 0x55, 1, 0, 0, 0],
      ...u16(vaa.length),
      ...vaa,
      1,
      ...u16(message.length),
      ...message,
      proof.length,
      ...proof.flatMap((p) => [...p]),
    ]);
    const parsed = parseAccumulator(bytes);
    expect(parsed.vaa).toEqual(Uint8Array.from(vaa));
    expect(parsed.updates.length).toBe(1);
    expect(parsed.updates[0]!.message).toEqual(message);
    expect(parsed.updates[0]!.proof).toEqual(proof);
    const m = parsed.updates[0]!.parsed;
    expect(firstAt(m, m.publishTime)).toBe(m.prevPublishTime < m.publishTime);
    expect(firstAt(m, m.publishTime + 1n)).toBe(false);
    expect(() => parseAccumulator(bytes.subarray(0, 40))).toThrow("truncated");
    expect(() => parseAccumulator(Uint8Array.from([0, 0, 0, 0, 1, 0, 0]))).toThrow("not PNAU");
  });
});
