/**
 * Purpose: P-1 in the signed-bytes summary (QUESTION-FORMATS-SPEC 1.0.2 section 7.10): the admin's stage-2 void of a
 *          contested price campaign names where the 10% opening fee goes as the program's `campaign_void_class` decides
 *          it. Read with the campaign: a `StaleFeed` on kind 0 or 8 holding P-1's byte at 1 refunds the fee (a Pyth
 *          failure is Brot's) on the devnet build, keeps it at 0 and on the mainnet build; not read: the rule, with
 *          both branches where the build reads the byte. Also the formats section's words now that P-1's copy at
 *          opening reads its switch. Needs no binary. Filter: `bun test tests/ -t "P-1 in the summary"`.
 * Version: 0.1.0
 * Sprint:  45 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

const NOTE = new Uint8Array(32).fill(3);

/** A stored campaign, every field zero but the tag, then `over`, P-1's byte at `byte` (no entry unless a baker is named). */
function stored(over: Partial<R.Campaign>, byte: number): R.Campaign {
  const data = new Uint8Array(R.ACCOUNT_LEN.campaign);
  data.set([R.ACCOUNT_TAG.campaign, R.LAYOUT_VERSION.campaign]);
  data[R.PRICE_FAILURE_HOUSE_OFFSET] = byte;
  return { ...R.getCampaignDecoder().decode(data), ...over };
}

describe("P-1 in the summary", () => {
  test("the admin's StaleFeed void: the fee's way from the campaign's byte, on the cluster's build", async () => {
    const admin = await generateKeyPairSigner();
    const campaign = await R.campaignAddress(45n);
    const baker = (await generateKeyPairSigner()).address;
    const ix = await T.buildAdminDecideContest({
      admin,
      campaign,
      decision: R.ContestDecision.Void,
      voidReason: R.VoidReason.StaleFeed,
      noteHash: NOTE,
    });
    const text = (context: T.SummaryContext) => T.summarizeInstructions([ix], { context }).items[0].text;
    const stays = "every entry and the prize go back, and the 10% opening fee stays with Brot";
    const back = "every entry and the prize go back, and the 10% opening fee goes back to whoever opened";
    for (const kind of [R.ReaderKind.PriceTouch, R.ReaderKind.PriceAtClose]) {
      for (const byte of [0, 1]) {
        const read = stored({ kind, firstBaker: baker }, byte);
        const campaigns = new Map([[campaign, read]]);
        expect(text({ campaigns, cluster: "devnet" })).toContain(byte === 1 ? back : `${stays};`);
        expect(text({ campaigns, cluster: "mainnet" })).toContain(`${stays};`);
        expect(text({ campaigns })).toContain(byte === 1 ? back : `${stays};`);
      }
      // No entry in the pot: the whole opening payment at 1 (I5′).
      const empty = new Map([[campaign, stored({ kind }, 1)]]);
      expect(text({ campaigns: empty, cluster: "devnet" })).toContain(
        "the prize and the 10% opening fee go back to whoever opened (no entry is in the pot)",
      );
    }
    // Another kind keeps today's rule at 1: a Pyth failure is P-1's only on the price kinds.
    const other = new Map([[campaign, stored({ kind: R.ReaderKind.SupplyAtMost, firstBaker: baker }, 1)]]);
    expect(text({ campaigns: other, cluster: "devnet" })).toContain(`${stays};`);
    // The campaign not read: the rule, with P-1's branch where the build reads the byte.
    const rule = "(unless it is a price campaign opened while the Pyth-failure switch was on";
    expect(text({ cluster: "devnet" })).toContain(`${stays} ${rule}`);
    expect(text({})).toContain(rule);
    expect(text({ cluster: "mainnet" })).toContain(`${stays};`);
    expect(text({ cluster: "mainnet" })).not.toContain(rule);
  });

  test("a house failure's reason is unchanged, and ExponentChanged is one", async () => {
    const admin = await generateKeyPairSigner();
    const campaign = await R.campaignAddress(46n);
    const decide = (voidReason: R.VoidReason) =>
      T.buildAdminDecideContest({ admin, campaign, decision: R.ContestDecision.Void, voidReason, noteHash: NOTE });
    const item = async (reason: R.VoidReason) =>
      T.summarizeInstructions([await decide(reason)], { context: {} }).items[0];
    expect((await item(R.VoidReason.TeamHouseFailure)).text).toContain("goes back to whoever opened; note hash");
    expect((await item(R.VoidReason.TeamOutsideCause)).text).toContain("stays with Brot; note hash");
    expect((await item(R.VoidReason.MissedWindow)).text).toContain("goes back to whoever opened; note hash");
    // `ExponentChanged` (9): no signer passes it, but its class is a house failure, as math/void.rs has it.
    expect(R.voidClassOf(R.VoidReason.ExponentChanged)).toBe("HouseFailure");
  });
});
