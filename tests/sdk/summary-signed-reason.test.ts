/**
 * Purpose: the signed-bytes summary refuses `CreatorCancelled` (byte 6) as a signed void reason, by name, as the
 *          program does (`void_reason::signed_reason`, `BadInstructionData`; Sprint 23's scaffold review): a team void
 *          and an admin's stage-2 decision naming it are never trusted, while every other reason they may sign still
 *          is. Needs no binary.
 * Version: 0.0.1
 * Sprint:  23 (the scaffold's review round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Instruction } from "@solana/kit";

import { campaignAddress, ContestDecision, VoidReason } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

const REFUSED = "the program refuses CreatorCancelled as a team's or the admin's void reason (BadInstructionData)";
/** `ix` with its data byte `at` set to `value`. */
const withByte = (ix: Instruction, at: number, value: number): Instruction => {
  const data = Uint8Array.from(ix.data ?? []);
  data[at] = value;
  return { ...ix, data };
};

describe("the summary of a signed void reason", () => {
  test("a team void with CreatorCancelled is refused by name; the team's own reasons are trusted", async () => {
    const [team, campaign] = [await generateKeyPairSigner(), await campaignAddress(9n)];
    const noteHash = new Uint8Array(32);
    const voidWith = (reason: VoidReason) => T.buildTeamVoidCampaign({ teamMember: team, campaign, reason, noteHash });
    const cancelled = T.summarizeInstructions([await voidWith(VoidReason.CreatorCancelled)]);
    expect([cancelled.trusted, cancelled.items[0].trusted]).toEqual([false, false]);
    expect(cancelled.items[0].text).toContain(REFUSED);
    for (const reason of [VoidReason.TeamHouseFailure, VoidReason.TeamOutsideCause]) {
      expect(T.summarizeInstructions([await voidWith(reason)]).trusted).toBe(true);
    }
  });

  test("an admin decision signing CreatorCancelled is refused by name; its Void with a house reason is trusted", async () => {
    const [admin, campaign] = [await generateKeyPairSigner(), await campaignAddress(9n)];
    const decision = ContestDecision.Void;
    const built = await T.buildAdminDecideContest({
      ...{ admin, campaign, decision, voidReason: VoidReason.TeamHouseFailure, noteHash: new Uint8Array(32) },
    });
    expect(T.summarizeInstructions([built]).trusted).toBe(true);
    // The data: the discriminator, the decision, then the void reason (byte 2), then the note's hash.
    expect(built.data?.[2]).toBe(VoidReason.TeamHouseFailure);
    const cancelled = T.summarizeInstructions([withByte(built, 2, VoidReason.CreatorCancelled)]);
    expect([cancelled.trusted, cancelled.items[0].trusted]).toEqual([false, false]);
    expect(cancelled.items[0].text).toContain(REFUSED);
  });
});
