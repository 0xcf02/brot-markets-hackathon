/**
 * Purpose: the read half's hand-written values the relay depends on (Sprint 08), checked so they cannot drift: the
 *          instruction discriminators of the country gate (the sealed entry's since Sprint 15, the seeder's and the
 *          voucher's spend since Sprint 27) against the Codama client generated from the IDL, and the program ids it
 *          accepts in a transaction against the tx half's and the Sprint 03 record. Needs no binary.
 * Version: 0.1.3 (Sprint 26: the added prize; 0.1.2, Sprint 27: the seeder's entry and the voucher's spend)
 * Sprint:  08 (indexer, API, relay and points); 15 (lane L15: the sealed entry); 26; 27
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";
import { SEEDER_JOIN_CAMPAIGN_DISCRIMINATOR } from "../../packages/sdk/src/idl/generated/instructions/seederJoinCampaign";
import { SPONSOR_ADD_PRIZE_DISCRIMINATOR } from "../../packages/sdk/src/idl/generated/instructions/sponsorAddPrize";
import { SPONSOR_JOIN_CAMPAIGN_DISCRIMINATOR } from "../../packages/sdk/src/idl/generated/instructions/sponsorJoinCampaign";
import { USER_JOIN_CAMPAIGN_DISCRIMINATOR } from "../../packages/sdk/src/idl/generated/instructions/userJoinCampaign";
import { FORNADA_BUY_TICKET_DISCRIMINATOR } from "../../packages/sdk/src/idl/generated/instructions/fornadaBuyTicket";
import { USER_JOIN_WITH_VOUCHER_DISCRIMINATOR } from "../../packages/sdk/src/idl/generated/instructions/userJoinWithVoucher";
import { USER_OPEN_CAMPAIGN_DISCRIMINATOR } from "../../packages/sdk/src/idl/generated/instructions/userOpenCampaign";

describe("the relay's constants match their sources", () => {
  test("the open, join, sealed, added-prize, seeder and voucher-join discriminators are the generated client's", () => {
    expect(R.INSTRUCTION_DISCRIMINATOR).toEqual({
      userOpenCampaign: USER_OPEN_CAMPAIGN_DISCRIMINATOR,
      userJoinCampaign: USER_JOIN_CAMPAIGN_DISCRIMINATOR,
      sponsorJoinCampaign: SPONSOR_JOIN_CAMPAIGN_DISCRIMINATOR,
      sponsorAddPrize: SPONSOR_ADD_PRIZE_DISCRIMINATOR,
      seederJoinCampaign: SEEDER_JOIN_CAMPAIGN_DISCRIMINATOR,
      userJoinWithVoucher: USER_JOIN_WITH_VOUCHER_DISCRIMINATOR,
      // Sprint 30: a Fornada ticket's stake (the relay's gate reads the first three only).
      fornadaBuyTicket: FORNADA_BUY_TICKET_DISCRIMINATOR,
    });
  });

  test("ComputeBudget is the tx half's, and Lighthouse the address Sprint 03 recorded", () => {
    expect(T.COMPUTE_BUDGET_PROGRAM_ID).toBe(R.COMPUTE_BUDGET_PROGRAM_ID);
    expect(readFileSync("knowledge-base/tecnologia/lighthouse.md", "utf8")).toContain(R.LIGHTHOUSE_PROGRAM_ID);
  });
});
