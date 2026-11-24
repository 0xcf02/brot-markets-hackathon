/**
 * Purpose: kind 19's builders beyond the one-to-one pairs of ./builders.test.ts (QUESTION-FORMATS-SPEC 1.0.3 sections
 *          4.1, 5.1 and 5.3): a Cake on stake pools passes them after its listed slots, as the test kit does; a kind 19
 *          re-read passes its extra proofs after its six (at most four); and the builders refuse a pool subject with no
 *          pool and a record's subjects out of order. Moved out of ./builders.test.ts in Sprint 47's fix round (diff
 *          audit L-2). Needs no binary. Filter: `bun test tests/ -t "kind 19's builders"`.
 * Version: 0.1.0
 * Sprint:  47 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import * as T from "@brot/sdk/tx";

import * as IL from "../brot/instructions-14-15";
import * as P from "../brot/program";
import { cakeCreateIx } from "../brot/questions-cake-kit";
import { poolLine, shape } from "./cake-pairs";

describe("kind 19's builders", () => {
  test("a Cake on stake pools passes them after the listed slots; a kind 19 re-read its extra proofs", async () => {
    const who = await generateKeyPairSigner();
    const [a, b] = [(await generateKeyPairSigner()).address, (await generateKeyPairSigner()).address];
    const campaign = await P.campaignPda(47n);
    const pools = poolLine(a, b);
    const sdk = await T.buildCakeCreate({ payer: who, campaign, ask: pools.sdk });
    expect(shape(sdk)).toEqual(shape(await cakeCreateIx(who, campaign, pools.kit)));
    const cake = await P.cakePda(campaign);
    const reread = await T.buildRereadCampaign({ campaign, metricAccount: cake, proofAccount: a, extraProofs: [b, a] });
    const config = await P.configPda();
    const kit = IL.rereadCampaignIx(campaign, config, cake, a);
    expect(shape(reread)).toEqual({ ...shape(kit), accounts: [...shape(kit).accounts, [b, 0], [a, 0]] });
    await expect(
      T.buildRereadCampaign({ campaign, metricAccount: cake, extraProofs: [a, a, a, a, a] }),
    ).rejects.toThrow("at most 4");
    await expect(
      T.buildCakeCreate({ payer: who, campaign, ask: { ...pools.sdk, subjects: [{ source: 1 }] } }),
    ).rejects.toThrow("names its pool");
    await expect(
      T.buildCakeRecord({ owner: campaign, what: "baseline", subjects: [1, 0], accounts: [a, b] }),
    ).rejects.toThrow("ascending");
  });
});
