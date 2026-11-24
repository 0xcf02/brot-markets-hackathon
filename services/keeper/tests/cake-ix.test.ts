/**
 * Purpose: the keeper's Cake instructions (src/cake-ix.ts, built by the SDK's builders since Sprint 48) equal the Codama
 *          client's from the Shank IDL, byte for byte: `cake_record` with its proofs after the four slots, `cake_resolve`
 *          with no radius, `cake_release` with the payer; kind 19's resolution pair in order; and the re-read with its
 *          first proof in the proof slot and the rest after the six slots. A Cake that is not at `["cake", owner]` is
 *          refused, as the program refuses it; a mask names its subjects in ascending order.
 * Version: 0.2.0 (Sprint 48: the SDK's builders, the Cake at its owner's address; 0.1.0, Sprint 47)
 * Sprint:  47 (lane qs); 48 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { address, type Instruction } from "@solana/kit";
import { cakeAddress, PROGRAM_ID } from "@brot/sdk/read";

import {
  getCakeRecordInstruction,
  getCakeReleaseInstruction,
  getCakeResolveInstruction,
} from "../../../packages/sdk/src/idl/generated/instructions";
import {
  cakeRecordIx,
  cakeReleaseIx,
  cakeRereadIx,
  cakeResolutionIxs,
  cakeResolveIx,
  subjectsOf,
} from "../src/cake-ix";

// Any four distinct addresses (taken from the captured fixtures); the Cake is the owner's.
const OWNER = address("8hVuTo69CRiKdbbMDTKhymnXXAVi6zqCikLz4EuDZbjo");
const OTHER = address("3Ls1bg6YafMapNLwZMmNn63sEAiwWYjskJqyaddMsBTZ");
const PAYER = address("H3R4M45f2gyqp6geVUruapzZdyxpgGZ96UnWkDM3ndye");
const P1 = address("AGnCQMX3eoZG1qRE5XesNfZuecTDTHUFu6LysesB46tT");
const P2 = address("2Q2Zk8j4uw2QRaxkgpno2jaT3uzVXpmsfoT2frg3u9Bi");

const plain = (ix: Instruction) => ({
  program: ix.programAddress,
  data: Array.from(ix.data ?? []),
  accounts: (ix.accounts ?? []).map((a) => [a.address, a.role]),
});
const opts = { programAddress: PROGRAM_ID };

describe("the Cake's instructions against the Codama client", () => {
  test("cake_record, its proofs after the four slots", async () => {
    const CAKE = await cakeAddress(OWNER);
    const codama = getCakeRecordInstruction({ cake: CAKE, owner: OWNER, what: 1, subjects: 0b101, at: 0 }, opts);
    const withProofs = { ...codama, accounts: [...codama.accounts, ...[P1, P2].map((p) => ({ address: p, role: 0 }))] };
    expect(plain(await cakeRecordIx(CAKE, OWNER, 1, 0b101, [P1, P2]))).toEqual(plain(withProofs as never));
  });

  test("cake_resolve with no radius, and cake_release", async () => {
    const CAKE = await cakeAddress(OWNER);
    expect(plain(await cakeResolveIx(CAKE, OWNER))).toEqual(
      plain(getCakeResolveInstruction({ cake: CAKE, owner: OWNER, radius: 0 }, opts) as never),
    );
    expect(plain(await cakeReleaseIx(CAKE, OWNER, PAYER))).toEqual(
      plain(getCakeReleaseInstruction({ cake: CAKE, owner: OWNER, payer: PAYER }, opts) as never),
    );
  });

  test("kind 19's resolution is cake_resolve then resolve_campaign on the Cake; the re-read carries its proofs", async () => {
    const CAKE = await cakeAddress(OWNER);
    const [first, second] = await cakeResolutionIxs(CAKE, OWNER);
    expect(Array.from(first!.data!)[0]).toBe(61);
    expect(second!.accounts![1]!.address).toBe(CAKE);
    const reread = await cakeRereadIx(OWNER, CAKE, [P1, P2]);
    expect(reread.accounts!.map((a) => a.address).slice(2, 4)).toEqual([CAKE, P1]);
    expect(reread.accounts!.length).toBe(7);
    expect(reread.accounts![6]!.address).toBe(P2);
    expect((await cakeRereadIx(OWNER, CAKE, [])).accounts![3]!.address).toBe(PROGRAM_ID);
  });

  test("a Cake not at its owner's address is refused; a mask names its subjects in ascending order", async () => {
    await expect(cakeRecordIx(OTHER, OWNER, 0, 0b1, [P1])).rejects.toThrow("is not owner");
    await expect(cakeResolveIx(OTHER, OWNER)).rejects.toThrow("is not owner");
    await expect(cakeReleaseIx(OTHER, OWNER, PAYER)).rejects.toThrow("is not owner");
    await expect(cakeResolutionIxs(OTHER, OWNER)).rejects.toThrow("is not owner");
    expect([subjectsOf(0b1), subjectsOf(0b1000000101), subjectsOf(0)]).toEqual([[0], [0, 2, 9], []]);
  });
});
