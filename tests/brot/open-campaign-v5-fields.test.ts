/**
 * Purpose: the fields an opening copies, on the binary (V5-PROGRAM-SPEC sections 3.2, 3.3 and 5.9): a paid opening is
 *          `Paid` at the tier it named, with its prize split as the pot part of an added prize; a credit opening
 *          `Credit` at its credit's tier, the tier's share and split, nothing paid and its credit marked; a house one
 *          `House` with no tier, the house share copied and the Loaf's split. Each carries the schedule's review window
 *          and contest stages, the limits section's Turbo rates and its question marker, whose key `CampaignOpened`
 *          names (the kit's own SHA-256, ./question.ts); a later change of the schedule or the limits reaches only the
 *          campaigns opened after it. The host test is programs/brot-markets/tests/open_v5_fields.rs. Runs after the
 *          SBF build.
 * Version: 0.3.0 (Sprint 27: the seeder window, `seeder_until`; 0.2.0, Sprint 25: the credit and house openings;
 *          0.1.0, Sprint 24: the tier named, the schedule's windows, the question marker and its key)
 * Sprint:  23 (the scaffold's review round); 24; 25; 27
 */
import { describe, expect, test } from "bun:test";

import { seederUntil } from "@brot/sdk/read";

import { DEFAULT_LIMITS, DEFAULT_SCHEDULE, readCampaign } from "./flows";
import { grant, rolesWorld, tryCreditOpen, tryHouseOpen } from "./free-openings";
import * as I from "./instructions";
import { openingWorld, tryOpen } from "./opening";
import * as P from "./program";
import { questionKeyOf, questionMarkerOf } from "./question";
import { decode } from "./layouts";
import { accountData, expectOk, fundedWallet, send } from "./setup";
import { QUESTION_MARKER } from "./structs-v5";

const HOUR = 3_600;
const COPIED = {
  review_window_secs: 12 * HOUR,
  contest_stage1_secs: 24 * HOUR,
  contest_stage2_secs: 48 * HOUR,
  turbo_surcharge_bps: DEFAULT_LIMITS.turbo_surcharge_bps,
  turbo_fee_bps: DEFAULT_LIMITS.turbo_fee_bps,
};
/** The v5 fields an opening leaves zero until their sprints. */
const LATER = { currency: P.Currency.Sol, credit_used: false, co_creator_share_bps: 0 };

/** Sprint 27: the seeder window, the first `seeder_window_bps` of the entry window, as the SDK computes it. */
function expectSeederWindow(c: Record<string, any>, event: Record<string, any> | undefined, bps: number) {
  const until = seederUntil(c.opens_at, c.entries_close_at, bps);
  expect(c.seeder_until).toBe(until);
  if (event) expect(event.seeder_until).toBe(until);
  expect(c.opens_at < until && until < c.entries_close_at).toBe(true);
}

/** The question the default price campaign of `args` asks. */
const questionOf = (args: { target: bigint; deadlineAt: bigint }) => ({
  ...args,
  kind: P.ReaderKind.PriceTouch,
  direction: P.Direction.Above,
  metric: P.BTC_USD_ACCOUNT,
  epoch: 0n,
});

describe("the fields an opening copies", () => {
  test("each paid tier with its split, the schedule's windows and the Turbo rates", async () => {
    const w = await openingWorld();
    // The Bakery's US$10,000 alone is about 84 SOL at the captured price: a second creator pays it.
    const rich = await fundedWallet(w, 200n);
    const rows = [
      [w.creator, P.Tier.Loaf, 8_500, 100],
      [w.creator, P.Tier.Batch, 8_000, 120],
      [rich, P.Tier.Bakery, 7_500, 150],
    ] as const;
    for (const [creator, tier, prize, share] of rows) {
      const { sent, args, campaign } = await tryOpen(w, creator, { tier, maxLamports: 100n * P.SOL });
      const event = expectOk(sent).events.find((e) => e.name === "CampaignOpened")?.data;
      const question = await questionMarkerOf(questionOf(args));
      const want = { origin: P.Origin.Paid, tier, sponsor_prize_bps: prize, creator_share_bps: share, ...COPIED };
      expect(readCampaign(w, campaign)).toMatchObject({ ...want, ...LATER, question });
      const key = questionKeyOf(questionOf(args));
      expect(event).toMatchObject({ ...want, ...LATER, question, question_key: key });
      expectSeederWindow(readCampaign(w, campaign), event, DEFAULT_LIMITS.seeder_window_bps);
      // The marker names the campaign and holds the key (V5-PROGRAM-SPEC section 3.5).
      const marker = decode(QUESTION_MARKER, accountData(w, question));
      expect(marker).toMatchObject({ tag: 8, version: 1, campaign, key_hash: key });
    }
  });

  test("a house opening is House with no tier, the house share copied and the Loaf's split all the same", async () => {
    const w = await rolesWorld();
    // Section 3.2 [G0]: `house_share_bps` is copied into each house campaign at opening; a later change reaches only the
    // house campaigns opened after it.
    const first = await tryHouseOpen(w, w.opener);
    const want = { origin: P.Origin.House, tier: P.Tier.None, sponsor_prize_bps: 8_500, ...COPIED };
    expect(readCampaign(w, first.campaign)).toMatchObject({ ...want, ...LATER, creator_share_bps: 100 });
    const event = expectOk(first.sent).events.find((e) => e.name === "CampaignOpened")?.data;
    expect(event).toMatchObject({ ...want, ...LATER, creator_share_bps: 100 });
    expectSeederWindow(readCampaign(w, first.campaign), event, DEFAULT_LIMITS.seeder_window_bps);
    expectOk(await send(w, [await I.setLimitsIx(w.admin, { ...DEFAULT_LIMITS, house_share_bps: 150 })]));
    const second = await tryHouseOpen(w, w.team);
    expectOk(second.sent);
    expect(readCampaign(w, second.campaign)).toMatchObject({ ...want, creator_share_bps: 150 });
    expect(readCampaign(w, first.campaign).creator_share_bps).toBe(100);
  });

  test("a credit opening is Credit at the tier it names: its share and split, nothing paid, the credit marked", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 1, batch: 1, bakery: 1 }));
    for (const [tier, prize, share] of [
      [P.Tier.Loaf, 8_500, 100],
      [P.Tier.Batch, 8_000, 120],
      [P.Tier.Bakery, 7_500, 150],
    ] as const) {
      const { sent, campaign } = await tryCreditOpen(w, w.kol, { tier });
      const want = { origin: P.Origin.Credit, tier, sponsor_prize_bps: prize, creator_share_bps: share, ...COPIED };
      const free = { opening_usd: 0n, opening_paid_lamports: 0n, prize_lamports: 0n, opening_fee_lamports: 0n };
      expect(readCampaign(w, campaign)).toMatchObject({ ...want, ...free, credit_used: true });
      const event = expectOk(sent).events.find((e) => e.name === "CampaignOpened")?.data;
      expect(event).toMatchObject({ ...want, ...free, credit_used: true });
    }
  });

  test("a later schedule or limits change reaches only the campaigns opened after it (section 3.2)", async () => {
    const w = await openingWorld();
    const first = await tryOpen(w, w.creator);
    expectOk(first.sent);
    const schedule = {
      ...DEFAULT_SCHEDULE,
      review_min_secs: 2 * HOUR,
      review_max_secs: 2 * HOUR,
      contest_stage1_secs: 2 * HOUR,
    };
    expectOk(await send(w, [await I.setScheduleIx(w.admin, schedule)]));
    const limits = { ...DEFAULT_LIMITS, turbo_fee_bps: 1_000, seeder_window_bps: 2_500 };
    expectOk(await send(w, [await I.setLimitsIx(w.admin, limits)]));
    const second = await tryOpen(w, w.creator, { expectedParamsVersion: 1 });
    expectOk(second.sent);
    expect(readCampaign(w, first.campaign)).toMatchObject(COPIED);
    expectSeederWindow(readCampaign(w, first.campaign), undefined, DEFAULT_LIMITS.seeder_window_bps);
    const changed = { review_window_secs: 2 * HOUR, contest_stage1_secs: 2 * HOUR, turbo_fee_bps: 1_000 };
    expect(readCampaign(w, second.campaign)).toMatchObject(changed);
    expectSeederWindow(readCampaign(w, second.campaign), undefined, 2_500);
  });
});
