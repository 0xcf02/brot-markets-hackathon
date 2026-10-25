/**
 * Purpose: today's values in the v5 fields of an opening, on the binary (Sprint 23's scaffold review): read by nothing
 *          until their sprints, so that an upgrade finds every campaign set. A paid opening, a team key's included, is
 *          `Paid` at the Loaf tier; a team key's free one `House` with no tier. Each carries the compiled review window
 *          (6 hours) and contest stages (24 and 48 hours), the Loaf's `prize_bps` as the pot part of an added prize
 *          (a house campaign's too, spec §5.5), and the limits section's Turbo rates; `CampaignOpened` carries each,
 *          the question key and the later fields at zero. The host test is programs/brot-markets/tests/open_v5_fields.rs.
 *          Runs after the SBF build.
 * Version: 0.0.1
 * Sprint:  23 (the scaffold's review round)
 */
import { describe, expect, test } from "bun:test";

import { DEFAULT_LIMITS, DEFAULT_TIERS, readCampaign } from "./flows";
import { FREE, openingWorld, tryOpen } from "./opening";
import * as P from "./program";
import { expectOk } from "./setup";

const HOUR = 3_600;
const LOAF_PRIZE_BPS = (DEFAULT_TIERS.tiers as { prize_bps: number }[])[0].prize_bps;
const TODAY = {
  review_window_secs: Number(P.REVIEW_WINDOW_SECONDS),
  contest_stage1_secs: 24 * HOUR,
  contest_stage2_secs: 48 * HOUR,
  sponsor_prize_bps: LOAF_PRIZE_BPS,
  turbo_surcharge_bps: DEFAULT_LIMITS.turbo_surcharge_bps,
  turbo_fee_bps: DEFAULT_LIMITS.turbo_fee_bps,
};
/** The v5 fields an opening leaves zero until their sprints. */
const LATER = { currency: P.Currency.Sol, seeder_until: 0n, credit_used: false, co_creator_share_bps: 0 };

describe("the v5 fields an opening writes today", () => {
  test("a paid opening, a team key's included, is the Loaf with today's windows, split and Turbo rates", async () => {
    const w = await openingWorld();
    for (const creator of [w.creator, w.team]) {
      const { sent, campaign } = await tryOpen(w, creator);
      const event = expectOk(sent).events.find((e) => e.name === "CampaignOpened")?.data;
      const want = { origin: P.Origin.Paid, tier: P.Tier.Loaf, ...TODAY };
      expect(readCampaign(w, campaign)).toMatchObject({ ...want, ...LATER });
      expect(event).toMatchObject({ ...want, ...LATER, question_key: new Uint8Array(32) });
    }
  });

  test("a team key's free opening is House with no tier, and the Loaf's split all the same", async () => {
    const w = await openingWorld();
    const { sent, campaign } = await tryOpen(w, w.team, FREE);
    const want = { origin: P.Origin.House, tier: P.Tier.None, ...TODAY, creator_share_bps: 0 };
    expect(readCampaign(w, campaign)).toMatchObject({ ...want, ...LATER });
    const event = expectOk(sent).events.find((e) => e.name === "CampaignOpened")?.data;
    expect(event).toMatchObject({ ...want, ...LATER });
  });
});
