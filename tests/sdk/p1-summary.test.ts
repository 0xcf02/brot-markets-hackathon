/**
 * Purpose: P-1 in the signed-bytes summary (QUESTION-FORMATS-SPEC 1.0.2 section 7.10): the admin's stage-2 void of a
 *          contested price campaign names where the 10% opening fee goes as the program's `campaign_void_class` decides
 *          it. Read with the campaign: a `StaleFeed` on kind 0 or 8 holding P-1's byte at 1 refunds the fee (a Pyth
 *          failure is Brot's) on the devnet build, keeps it at 0 and on the mainnet build; not read: the rule, with
 *          both branches where the build reads the byte. Also the formats section's words now that P-1's copy at
 *          opening reads its switch. Needs no binary. Filter: `bun test tests/ -t "P-1 in the summary"`.
 *          Sprint 47's fix round: the relabel check (`relabel_allowed`) on each arm, with the class-change sentence.
 * Version: 0.1.1
 * Sprint:  45 (lane qw); 47
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Instruction } from "@solana/kit";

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
    // The campaign not read: the rule, with P-1's branch on a devnet build only, the one that reads the byte (I-2).
    const rule = "(unless it is a price campaign, kinds 0 and 8, opened while the Pyth-failure switch was on";
    expect(text({ cluster: "devnet" })).toContain(`${stays} ${rule}`);
    expect(text({})).toContain(`${stays};`);
    expect(text({ cluster: "mainnet" })).toContain(`${stays};`);
  });

  test("a team key's void: where the fee goes, and a relabel that changes the stored class (red team L-4)", async () => {
    const team = await generateKeyPairSigner();
    const campaign = await R.campaignAddress(47n);
    const baker = (await generateKeyPairSigner()).address;
    const voidAs = (reason: R.VoidReason) =>
      T.buildTeamVoidCampaign({ teamMember: team, campaign, reason, noteHash: NOTE });
    const text = async (reason: R.VoidReason, context: T.SummaryContext) =>
      T.summarizeInstructions([await voidAs(reason)], { context }).items[0].text;
    const stale = (byte: number) =>
      stored({ kind: R.ReaderKind.PriceTouch, firstBaker: baker, voidReason: R.VoidReason.StaleFeed }, byte);
    const at1 = new Map([[campaign, stale(1)]]);
    // At byte 1 a stale feed is a house failure: since Sprint 47 the program refuses its outside-cause relabel
    // (HouseFailureRelabel), so the summary flags it and never says the fee stays (ORCH 2026-11-24, decision 13).
    const outside = T.summarizeInstructions([await voidAs(R.VoidReason.TeamOutsideCause)], {
      context: { campaigns: at1, cluster: "devnet" },
    });
    expect(outside.trusted).toBe(false);
    expect(outside.items[0].text).toContain("HouseFailureRelabel");
    expect(outside.items[0].text).not.toContain("the 10% opening fee stays with Brot");
    // A kind 19 MissedWindow at byte 1 is refused the same way; on mainnet's build no byte is read.
    const missed = new Map([
      [
        campaign,
        stored({ kind: R.ReaderKind.CakeAnswer, firstBaker: baker, voidReason: R.VoidReason.MissedWindow }, 1),
      ],
    ]);
    expect(
      T.summarizeInstructions([await voidAs(R.VoidReason.TeamOutsideCause)], {
        context: { campaigns: missed, cluster: "devnet" },
      }).trusted,
    ).toBe(false);
    expect(R.relabelRefused(stale(1), R.VoidReason.TeamOutsideCause, "mainnet")).toBe(false);
    // At byte 0 the same relabel changes no class: nothing more is said.
    const at0 = await text(R.VoidReason.TeamOutsideCause, {
      campaigns: new Map([[campaign, stale(0)]]),
      cluster: "devnet",
    });
    expect(at0).not.toContain("this changes");
    // Confirming the stale feed as the team's own StaleFeed keeps the class; the house failure reason turns it.
    expect(await text(R.VoidReason.StaleFeed, { campaigns: at1, cluster: "devnet" })).toContain(
      "goes back to whoever opened",
    );
    expect(
      await text(R.VoidReason.TeamHouseFailure, { campaigns: new Map([[campaign, stale(0)]]), cluster: "devnet" }),
    ).toContain("into a house failure, the opening fee back to whoever opened");
    // Not read: the reason's own class; a reason the program refuses from a team key adds nothing.
    expect(await text(R.VoidReason.TeamHouseFailure, {})).toContain("goes back to whoever opened");
    expect(await text(R.VoidReason.None, {})).toBe(`Void campaign ${campaign} (None), note hash ${"03".repeat(32)}`);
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

  test("the relabel check on every arm (diff audit L-1): the class change at byte 0, the admin's stage 2, a stored YES", async () => {
    const [team, admin] = [await generateKeyPairSigner(), await generateKeyPairSigner()];
    const campaign = await R.campaignAddress(47n);
    const baker = (await generateKeyPairSigner()).address;
    const said = async (ix: Promise<Instruction>, c: R.Campaign) =>
      T.summarizeInstructions([await ix], { context: { campaigns: new Map([[campaign, c]]), cluster: "devnet" } });
    const outside = () =>
      T.buildTeamVoidCampaign({ teamMember: team, campaign, reason: R.VoidReason.TeamOutsideCause, noteHash: NOTE });
    // A kind 2 MissedWindow (it always holds 0): the team's outside cause passes, and the class change is said.
    const missed = stored({ kind: 2, firstBaker: baker, voidReason: R.VoidReason.MissedWindow }, 0);
    const changed = await said(outside(), missed);
    expect(changed.trusted).toBe(true);
    expect(changed.items[0].text).toContain(
      "; this changes the stored MissedWindow (a house failure, the opening fee back to whoever opened) into an outside cause, the opening fee kept by Brot",
    );
    // The admin's stage-2 void, outside cause, over a byte-1 stale feed: HouseFailureRelabel, never "stays with Brot".
    const stale = stored({ kind: R.ReaderKind.PriceTouch, firstBaker: baker, voidReason: R.VoidReason.StaleFeed }, 1);
    const decide = T.buildAdminDecideContest({
      ...{ admin, campaign, decision: R.ContestDecision.Void },
      ...{ voidReason: R.VoidReason.TeamOutsideCause, noteHash: NOTE },
    });
    const refused = await said(decide, stale);
    expect([refused.trusted, refused.items[0].text]).toEqual([false, expect.stringContaining("HouseFailureRelabel")]);
    expect(refused.items[0].text).not.toContain("stays with Brot");
    // A stored YES at byte 1 is no house failure: the outside cause passes, trusted.
    const yes = stored({ kind: R.ReaderKind.PriceTouch, firstBaker: baker, outcome: R.Outcome.Yes }, 1);
    expect((await said(outside(), yes)).trusted).toBe(true);
    expect(R.relabelRefused(yes, R.VoidReason.TeamOutsideCause)).toBe(false);
  });
});
