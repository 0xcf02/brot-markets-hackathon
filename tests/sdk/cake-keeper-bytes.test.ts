/**
 * Purpose: the SDK's Cake builders (packages/sdk/src/tx/builders/cake.ts, tx/reread.ts, tx/builders/campaign.ts)
 *          against the keeper's own (services/keeper/src/cake-ix.ts, lane qs, Sprint 47), byte for byte and account
 *          for account: `cake_record` with its proofs or pools after the four slots, for a baseline and a measure,
 *          one to ten subjects; `cake_resolve` with no radius; `cake_release` to the stored payer; kind 19's
 *          resolution pair in order; and the re-read with no proof, one, and up to four after its six slots. Equal
 *          here, the keeper can send the SDK's builders instead of its own (lane qs does the switch, Sprint 48). Needs
 *          no binary. Filter: `bun test tests/ -t "the keeper's Cake instructions"`.
 * Version: 0.1.0
 * Sprint:  48 (lane qw: Sprint 47's open item 5)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address, type Instruction } from "@solana/kit";

import * as T from "@brot/sdk/tx";

import {
  cakeRecordIx,
  cakeReleaseIx,
  cakeRereadIx,
  cakeResolutionIxs,
  cakeResolveIx,
} from "../../services/keeper/src/cake-ix";
import * as P from "../brot/program";

const shape = (ix: Instruction) => ({
  program: ix.programAddress,
  data: Array.from(ix.data ?? []),
  accounts: (ix.accounts ?? []).map((a) => [a.address, a.role]),
});

const keys = async (n: number): Promise<Address[]> =>
  Promise.all(Array.from({ length: n }, async () => (await generateKeyPairSigner()).address));

/** The keeper's mask of the subjects named (cake-duty.ts builds the same: bit `i` for subject `i`). */
const maskOf = (subjects: readonly number[]) => subjects.reduce((m, i) => m | (1 << i), 0);

describe("the keeper's Cake instructions against the SDK's builders", () => {
  test("cake_record, a baseline and a measure, one to ten subjects with their proofs or pools", async () => {
    const owner = await P.campaignPda(4_801n);
    const cake = await P.cakePda(owner);
    const proofs = await keys(10);
    const cases: number[][] = [[0], [1], [0, 1], [0, 2, 5], [3, 9], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]];
    for (const subjects of cases) {
      const accounts = proofs.slice(0, subjects.length);
      for (const [what, word] of [
        [0, "baseline"],
        [1, "measure"],
      ] as const) {
        const sdk = await T.buildCakeRecord({ owner, what: word, subjects, accounts });
        const keeper = await cakeRecordIx(cake, owner, what, maskOf(subjects), accounts);
        expect(shape(keeper)).toEqual(shape(sdk));
      }
    }
  });

  test("cake_resolve with no radius, and cake_release to the payer", async () => {
    const owner = await P.campaignPda(4_802n);
    const cake = await P.cakePda(owner);
    const [payer] = await keys(1);
    expect(shape(await cakeResolveIx(cake, owner))).toEqual(shape(await T.buildCakeResolve({ owner })));
    expect(shape(await cakeReleaseIx(cake, owner, payer!))).toEqual(
      shape(await T.buildCakeRelease({ owner, payer: payer! })),
    );
  });

  test("kind 19's resolution pair, in order, and the re-read with zero to five proofs", async () => {
    const campaign = await P.campaignPda(4_803n);
    const cake = await P.cakePda(campaign);
    const [keeperResolve, keeperCampaign] = await cakeResolutionIxs(cake, campaign);
    expect(shape(keeperResolve!)).toEqual(shape(await T.buildCakeResolve({ owner: campaign })));
    expect(shape(keeperCampaign!)).toEqual(shape(T.buildResolveCampaign({ campaign, metricAccount: cake })));
    const proofs = await keys(5);
    for (let n = 0; n <= 5; n++) {
      const [first, ...rest] = proofs.slice(0, n);
      const sdk = await T.buildRereadCampaign({
        campaign,
        metricAccount: cake,
        ...(first ? { proofAccount: first } : {}),
        extraProofs: rest,
      });
      expect(shape(await cakeRereadIx(campaign, cake, proofs.slice(0, n)))).toEqual(shape(sdk));
    }
  });
});
