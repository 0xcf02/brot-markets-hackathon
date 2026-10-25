/**
 * Purpose: the paid opening (TP section 3.4.16, I14; V5-PROGRAM-SPEC section 5.1): a tier's exact price in lamports at
 *          the captured Pyth SOL/USD price, all of it into the vault, split by the tier (Loaf 85/15, Batch 80/20,
 *          Bakery 75/25), with the tier's creator share (1, 1.2 or 1.5%); the creator charged exactly that plus the
 *          three rents; the minimum entry of US$1 at the same price (section 5.11); a campaign on SOL/USD itself; and a
 *          team key that pays a tier pays like any wallet, with no share [AC].
 * Version: 0.1.0 (Sprint 24: the three tiers at their exact prices; the marker's rent; the minimum entry from US$)
 * Sprint:  02 (pot core on Pinocchio), lane D; 24. Runs after the SBF build (Wave 2).
 */
import { describe, expect, test } from "bun:test";

import { openingLamports, readCampaign, readConfig, SOL_CHARGED, SOL_PRICE } from "./flows";
import { CAMPAIGN_LEN, FRESH, openingWorld, QUESTION_LEN, rents, split, tryOpen, VAULT_LEN } from "./opening";
import * as P from "./program";
import { balance, expectError, expectOk, START_TIME, type Event } from "./setup";

/** Section 3.2's tiers: price, prize share and creator share. */
const TIERS = [
  { tier: P.Tier.Loaf, usd: 500n, prizeBps: 8_500n, shareBps: 100 },
  { tier: P.Tier.Batch, usd: 2_500n, prizeBps: 8_000n, shareBps: 120 },
  { tier: P.Tier.Bakery, usd: 10_000n, prizeBps: 7_500n, shareBps: 150 },
] as const;

/** What a paid opening at `t` by `creator` of the default campaign stores and announces. */
function paidOpening(creator: string, target: bigint, t: (typeof TIERS)[number] = TIERS[0], team = false) {
  const { paid, prize, fee } = split(openingLamports(t.usd, SOL_CHARGED), t.prizeBps);
  return {
    creator,
    kind: P.ReaderKind.PriceTouch,
    direction: P.Direction.Above,
    feed_id: P.BTC_USD_FEED_ID,
    metric_account: P.BTC_USD_ACCOUNT,
    target,
    price_exponent: -8,
    max_age: 120,
    template_version: 1,
    opens_at: START_TIME,
    entries_close_at: START_TIME + 6n * P.DAY,
    deadline_at: START_TIME + 7n * P.DAY,
    fee_bps: 1_000,
    one_sided_fee_bps: 100,
    creator_share_bps: team ? 0 : t.shareBps,
    opening_usd: t.usd,
    opening_paid_lamports: paid,
    opening_price: SOL_CHARGED,
    opening_price_exponent: -8,
    opening_price_publish_time: FRESH,
    prize_lamports: prize,
    opening_fee_lamports: fee,
    tier: t.tier,
  };
}

const opened = (events: Event[]) => events.filter((e) => e.name === "CampaignOpened");
const threeRents = (w: Parameters<typeof rents>[0]) => {
  const r = rents(w);
  return r.campaign + r.vault + r.question;
};

describe("opening charges the tier's exact price at the pyth price", () => {
  test("the Loaf: the exact lamports at the captured SOL/USD price, into the vault, 85/15 bookkept (I14)", async () => {
    const w = await openingWorld();
    const before = balance(w, w.creator.address);
    const { sent, args, campaign, vault } = await tryOpen(w, w.creator);
    const ok = expectOk(sent);
    const expected = paidOpening(w.creator.address, args.target);
    const rent = rents(w);

    // Charged at price − conf (founder answer 2): ceil(500 × 10^17 ÷ 11,921,189,032) = 4,194,212,496 lamports,
    // 85% of it the prize, 3,565,080,621, and the rest the opening fee, 629,131,875.
    expect(expected).toMatchObject({ opening_paid_lamports: 4_194_212_496n, prize_lamports: 3_565_080_621n });
    expect(expected.opening_fee_lamports).toBe(629_131_875n);
    expect(before - balance(w, w.creator.address)).toBe(expected.opening_paid_lamports + threeRents(w));
    expect(balance(w, vault)).toBe(rent.vault + expected.opening_paid_lamports);
    expect(balance(w, campaign)).toBe(rent.campaign);

    const stored = readCampaign(w, campaign);
    const head = { tag: 2, version: P.LAYOUT_VERSION.Campaign, id: args.id, rent_payer: w.creator.address };
    expect(stored).toMatchObject({ ...expected, ...head, origin: P.Origin.Paid });
    expect(stored).toMatchObject({ status: P.Status.Open, outcome: 0, pool_yes: 0n, pool_no: 0n, event_seq: 1n });
    // Section 5.11: US$1 at the same charged price, rounded up.
    expect(stored.min_entry_lamports).toBe(openingLamports(1n, SOL_CHARGED));
    expect((await readConfig(w)).open_campaigns).toBe(1);

    const events = opened(ok.events);
    expect(events).toHaveLength(1);
    expect(events[0].data).toMatchObject({ ...expected, origin: P.Origin.Paid, campaign, seq: 0n, id: args.id });

    const cu = ok.computeUnits;
    console.log(`T19: Campaign ${CAMPAIGN_LEN} bytes, rent ${rent.campaign} lamports (LiteSVM)`);
    console.log(
      `T19: vault ${VAULT_LEN} bytes, rent ${rent.vault}; marker ${QUESTION_LEN} bytes, rent ${rent.question}`,
    );
    console.log(`T19: a paid opening (the Loaf, BTC/USD campaign) used ${cu} compute units`);
  });

  test("the Batch and the Bakery pay their own exact prices, split and shared by their own rates", async () => {
    for (const t of TIERS.slice(1)) {
      const w = await openingWorld();
      const before = balance(w, w.creator.address);
      const opened = await tryOpen(w, w.creator, { tier: t.tier, maxLamports: 100n * P.SOL });
      const { sent, campaign, vault } = opened;
      expectOk(sent);
      const expected = paidOpening(w.creator.address, opened.args.target, t);
      expect(readCampaign(w, campaign)).toMatchObject({ ...expected, sponsor_prize_bps: Number(t.prizeBps) });
      expect(balance(w, vault)).toBe(rents(w).vault + expected.opening_paid_lamports);
      expect(before - balance(w, w.creator.address)).toBe(expected.opening_paid_lamports + threeRents(w));
    }
  });

  test("a campaign on SOL/USD itself: one account in both price slots, charged like any other", async () => {
    const w = await openingWorld();
    const onSol = { feedId: P.SOL_USD_FEED_ID, direction: P.Direction.Below, target: (SOL_PRICE * 9n) / 10n };
    const { sent, campaign, vault } = await tryOpen(w, w.creator, onSol);
    const ok = expectOk(sent);
    const { paid, prize, fee } = split(openingLamports(500n, SOL_CHARGED));
    const stored = { metric_account: P.SOL_USD_ACCOUNT, feed_id: P.SOL_USD_FEED_ID, opening_price: SOL_CHARGED };
    const money = { opening_paid_lamports: paid, prize_lamports: prize, opening_fee_lamports: fee };
    expect(readCampaign(w, campaign)).toMatchObject({ ...stored, ...money, direction: P.Direction.Below });
    expect(balance(w, vault)).toBe(rents(w).vault + paid);
    expect(opened(ok.events)[0].data).toMatchObject({ ...stored, ...money });
  });

  test("max_lamports at the price opens, one lamport below is refused (T25)", async () => {
    const w = await openingWorld();
    const price = openingLamports(500n, SOL_CHARGED);
    expectError((await tryOpen(w, w.creator, { maxLamports: price - 1n })).sent, "OpeningAboveMaxLamports");
    const atPrice = await tryOpen(w, w.creator, { maxLamports: price });
    expectOk(atPrice.sent);
    expect(readCampaign(w, atPrice.campaign).opening_paid_lamports).toBe(price);
  });
});

describe("team opening with a prize", () => {
  test("a team key paying a tier pays like any wallet, 85/15, with a zero creator share [AC]", async () => {
    const w = await openingWorld();
    const before = balance(w, w.team.address);
    const { sent, args, campaign, vault } = await tryOpen(w, w.team);
    const ok = expectOk(sent);
    const expected = paidOpening(w.team.address, args.target, TIERS[0], true);
    expect(before - balance(w, w.team.address)).toBe(expected.opening_paid_lamports + threeRents(w));
    expect(balance(w, vault)).toBe(rents(w).vault + expected.opening_paid_lamports);
    // A team key's paid opening is `Paid`, inside the valve, with no creator share (V5-PROGRAM-SPEC section 5.1).
    const stored = { ...expected, rent_payer: w.team.address, origin: P.Origin.Paid };
    expect(readCampaign(w, campaign)).toMatchObject(stored);
    expect(opened(ok.events)[0].data).toMatchObject({ ...expected, creator_share_bps: 0, origin: P.Origin.Paid });
  });

  test("a team key that pays meets the same bound and the same tier table", async () => {
    const w = await openingWorld();
    const price = openingLamports(500n, SOL_CHARGED);
    expectError((await tryOpen(w, w.team, { maxLamports: price - 1n })).sent, "OpeningAboveMaxLamports");
    expectError((await tryOpen(w, w.team, { tier: 4 })).sent, "TierUnknown");
  });
});
