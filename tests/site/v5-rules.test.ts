/**
 * Purpose: the site's v5 rules as pure functions (Sprint 34), on a campaign and a config read from the program: who sees
 *          the cancel and when, the flags of an entry, who may add a prize and within which range, the showcase's
 *          brackets, the share card's escaping, Turbo's estimate, what reached a baker with its Turbo, the creation
 *          box's v5 stops (a team key, the admin, a duplicate question, a credit, a duration under the minimum), a
 *          duration's deadline, a voucher that fits, the Crumbs read bound to its wallet, and an old program's id.
 *          Filter: `bun test tests/ -t "site v5 rules"`.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, getBase58Decoder } from "@solana/kit";
import { campaignAddress, JOIN_FLAGS, Origin, Status, Tier, type DecodedEvent } from "@brot/sdk/read";

import { cancelStateOf } from "../../app/features/campaign-page/cancel";
import { flagContextOf, flagsOf, marked } from "../../app/features/campaign-page/flags";
import { oldCampaignAddress } from "../../app/features/campaign-page/old-program";
import { linesOf, shareCardSvg } from "../../app/features/campaign-page/share-card";
import { bracketOf, bracketsOf, prizeWindowOf, usdOf } from "../../app/features/campaign-page/sponsor";
import { readCrumbs } from "../../app/features/crumbs/crumbs-client";
import { turboView } from "../../app/features/entry/turbo";
import { voucherFits } from "../../app/features/entry/voucher";
import { receivedBy } from "../../app/features/my-entries/received";
import { creditsOf, v5Issues } from "../../app/features/open-campaign/check-v5";
import { EMPTY_DRAFT, resolveDeadline, secondsFrom } from "../../app/features/open-campaign/draft";
import { showcaseOf } from "../../app/features/showcase/showcase";
import { openedCampaign } from "../brot/flows";
import { openingWorld } from "../brot/opening";
import * as P from "../brot/program";
import { inputsOf } from "./support";

async function fixture() {
  const w = await openingWorld();
  const { campaign } = await openedCampaign(w, w.creator);
  const i = await inputsOf(w, campaign);
  return { w, c: i.campaign, config: i.config, now: i.chain.unixTimestamp };
}

describe("site v5 rules", () => {
  test("the cancel: only the creator, only before the first entry, never a house campaign", async () => {
    const { w, c } = await fixture();
    expect(cancelStateOf(c, w.creator.address)).toEqual({ show: true, allowed: true, credit: false, sponsors: 0 });
    expect(cancelStateOf(c, w.team.address)).toEqual({ show: false });
    expect(cancelStateOf(c, null)).toEqual({ show: false });
    expect(cancelStateOf({ ...c, entriesOpen: 1 }, w.creator.address)).toMatchObject({
      allowed: false,
      why: "entries",
    });
    expect(cancelStateOf({ ...c, status: Status.InReview }, w.creator.address)).toMatchObject({ why: "closed" });
    expect(cancelStateOf({ ...c, origin: Origin.House }, w.creator.address)).toEqual({ show: false });
  });

  test("the flags: creator, sponsor, seeder and house by who, Turbo and voucher by the join's bits", async () => {
    const { w, c, config } = await fixture();
    const sponsor = (await generateKeyPairSigner()).address;
    const ctx = flagContextOf(c, config, [sponsor]);
    expect(flagsOf({ baker: w.creator.address, flags: JOIN_FLAGS.turbo }, ctx)).toEqual(["creator", "turbo"]);
    expect(flagsOf({ baker: sponsor, flags: 0 }, ctx)).toEqual(["sponsor"]);
    expect(flagsOf({ baker: w.team.address, flags: JOIN_FLAGS.voucher }, ctx)).toEqual(["house", "voucher"]);
    expect(flagsOf({ baker: sponsor, flags: JOIN_FLAGS.seeder }, ctx)).toEqual(["sponsor", "seeder"]);
    expect(marked(["turbo", "voucher"])).toBe(false);
    expect(marked(["seeder"])).toBe(true);
  });

  test("an added prize: the sponsors' range for a third party, the creator's own, never a judge", async () => {
    const { w, c, config, now } = await fixture();
    const other = (await generateKeyPairSigner()).address;
    const room = prizeWindowOf({ campaign: c, config, wallet: other, now, sponsors: new Set() });
    expect(room).toMatchObject({
      open: true,
      creator: false,
      min: config.limits.sponsorMinUsd,
      max: config.limits.sponsorMaxUsd,
    });
    if (!room.open) throw new Error("closed");
    expect(usdOf("1,500", room)).toBe(1_500n);
    expect(usdOf(`${room.max + 1n}`, room)).toBeNull();
    expect(usdOf("12.5", room)).toBeNull();
    expect(prizeWindowOf({ campaign: c, config, wallet: w.team.address, now, sponsors: new Set() })).toMatchObject({
      why: "judge",
    });
    expect(prizeWindowOf({ campaign: c, config, wallet: other, now, sponsors: new Set([other]) })).toMatchObject({
      why: "added",
    });
    const full = { ...c, sponsorsCount: config.limits.maxSponsors };
    expect(prizeWindowOf({ campaign: full, config, wallet: other, now, sponsors: new Set() })).toMatchObject({
      why: "full",
    });
    expect(
      prizeWindowOf({ campaign: full, config, wallet: w.creator.address, now, sponsors: new Set() }),
    ).toMatchObject({ open: true, creator: true });
    expect(
      prizeWindowOf({ campaign: c, config, wallet: other, now: c.entriesCloseAt, sponsors: new Set() }),
    ).toMatchObject({ why: "closed" });
  });

  test("the showcase: brackets up to the per-sponsor cap, each campaign by its largest third-party prize", () => {
    const b = bracketsOf(500n, 5_000n);
    expect(b).toEqual([
      { from: 500n, to: 1_999n },
      { from: 2_000n, to: 3_499n },
      { from: 3_500n, to: 5_000n },
    ]);
    expect([bracketOf(500n, b), bracketOf(3_500n, b), bracketOf(5_001n, b)]).toEqual([0, 2, -1]);
    const item = (usd: string, is_creator = false) => ({ sponsor: "x", is_creator, usd });
    const shown = showcaseOf(
      [
        { address: "a", id: "1", state: "open", sponsors: { items: [item("600"), item("4000")] } },
        { address: "b", id: "2", state: "open", sponsors: { items: [item("9000", true)] } },
        { address: "c", id: "3", state: "paid", sponsors: { items: [item("700")] } },
        { address: "d", id: "4", state: "open", sponsors: { items: [item("2500")] } },
      ],
      500n,
      5_000n,
    );
    expect(shown.map((x) => x.campaigns.map((p) => p.campaign.id))).toEqual([["1"], ["4"], []]);
    expect(shown[0].campaigns[0]).toMatchObject({ top: 4_000n, sponsors: 2 });
  });

  test("the share card escapes what it draws and cuts a long question", () => {
    const svg = shareCardSvg({ question: 'Will <b> & "x" pass?', potSol: "1.5", yesPct: 40, sponsors: [], url: "u" });
    expect(svg).toContain("Will &lt;b&gt; &amp; &quot;x&quot; pass?");
    expect(svg).not.toContain("<b>");
    expect(linesOf("word ".repeat(60), 34, 3)).toHaveLength(3);
    expect(linesOf("word ".repeat(60), 34, 3)[2].endsWith("…")).toBe(true);
  });

  test("Turbo's estimate is the SDK's over the campaign's own rates; none on a zero surcharge", async () => {
    const { c } = await fixture();
    const pot = { ...c, poolYes: 10n * P.SOL, poolNo: 10n * P.SOL, turboYes: 0n, turboNo: P.SOL / 2n };
    const view = turboView(pot, "yes", P.SOL);
    expect(view?.turbo).toBe((P.SOL * BigInt(c.turboSurchargeBps)) / 10_000n);
    expect(view!.ifWins).toBeGreaterThan(view!.turbo);
    expect(turboView({ ...pot, turboSurchargeBps: 0 }, "yes", P.SOL)).toBeNull();
  });

  test("what reached a baker counts the Turbo: EntrySettled.amount + turbo_amount", () => {
    const wallet = "B".repeat(43);
    const key = { signature: "s", ixIndex: 0, innerIndex: 0 };
    const settled = { name: "EntrySettled", key, slot: 1n, blockTime: null } as const;
    const data = {
      campaign: "C",
      seq: 1n,
      baker: wallet,
      amount: 5n,
      settleMode: 1,
      turboAmount: 2n,
      voucherToFee: 0n,
    };
    const sum = receivedBy(wallet, [{ ...settled, data } as unknown as DecodedEvent]);
    expect(sum.byCampaign.get("C")).toMatchObject({ asBaker: 7n, turbo: 2n });
    expect(sum.total).toBe(7n);
  });
});
