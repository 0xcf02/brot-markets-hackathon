/**
 * Purpose: the summary of `close_campaign` names the question marker it closes, or says the campaign has none (a
 *          campaign opened before Sprint 24, whose slot the builder fills with the campaign's own address), never the
 *          campaign's address as if it were a marker (Sprint 24's review).
 * Version: 0.0.1
 * Sprint:  24 (the review round)
 */
import { describe, expect, test } from "bun:test";
import { address, generateKeyPairSigner } from "@solana/kit";

import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";

const NO_QUESTION = address("11111111111111111111111111111111");

describe("the close's summary", () => {
  test("names the marker it closes, or says there is none", async () => {
    const [rentPayer, marker] = [(await generateKeyPairSigner()).address, (await generateKeyPairSigner()).address];
    const campaign = await P.campaignPda(42n);
    const words = async (question: typeof marker) =>
      T.summarizeInstructions([await T.buildCloseCampaign({ campaign, rentPayer, question })]).lines[0];
    expect(await words(marker)).toContain(`Close campaign ${campaign} and its question marker ${marker};`);
    const none = await words(NO_QUESTION);
    expect(none).toContain(`Close campaign ${campaign} and no question marker; the rent goes back to ${rentPayer}`);
    expect(none).not.toContain(`question marker ${campaign}`);
  });
});
