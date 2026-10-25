/**
 * Purpose: `accountFilters`, the `getProgramAccounts` filters the keeper and the API list the program's accounts with
 *          (Sprint 23 review): each kind's size and its tag byte at offset 0, so the v2 config, which is as large as a
 *          campaign, is never listed as one; checked on the bytes of a real config and a real campaign in LiteSVM.
 *          Needs the SBF build.
 * Version: 0.0.1
 * Sprint:  23 (v5 foundations)
 */
import { describe, expect, test } from "bun:test";
import { getBase58Encoder, type Address } from "@solana/kit";

import { ACCOUNT_LEN, ACCOUNT_TAG, accountFilters } from "@brot/sdk/read";

import { initConfig, openPriceCampaign } from "../brot/flows";
import * as P from "../brot/program";
import { accountData, createWorld, expectOk, fundedWallet } from "../brot/setup";

/** The filters as a node applies them: the size, and the bytes at the offset. */
function listed(kind: keyof typeof ACCOUNT_TAG, data: Uint8Array): boolean {
  const [size, tag] = accountFilters(kind);
  const bytes = new Uint8Array(getBase58Encoder().encode(tag.memcmp.bytes));
  const at = Number(tag.memcmp.offset);
  return BigInt(data.length) === size.dataSize && bytes.every((byte, i) => data[at + i] === byte);
}

describe("account filters", () => {
  test("each kind is listed by its size and its tag byte", () => {
    for (const kind of Object.keys(ACCOUNT_TAG) as (keyof typeof ACCOUNT_TAG)[]) {
      const [size, tag] = accountFilters(kind);
      expect(size.dataSize).toBe(BigInt(ACCOUNT_LEN[kind]));
      expect([tag.memcmp.offset, [...getBase58Encoder().encode(tag.memcmp.bytes)]]).toEqual([0n, [ACCOUNT_TAG[kind]]]);
    }
  });

  test("the config and a campaign share a size, and the filters still tell them apart", async () => {
    const w = await createWorld();
    await initConfig(w);
    const opened = await openPriceCampaign(w, await fundedWallet(w));
    expectOk(opened.sent);
    const config = accountData(w, await P.configPda());
    const campaign = accountData(w, opened.campaign as Address);
    expect([config.length, campaign.length]).toEqual([ACCOUNT_LEN.campaign, ACCOUNT_LEN.campaign]);
    expect([listed("campaign", campaign), listed("campaign", config)]).toEqual([true, false]);
    expect([listed("globalConfig", config), listed("globalConfig", campaign)]).toEqual([true, false]);
  });
});
