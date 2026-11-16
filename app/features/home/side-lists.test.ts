/**
 * Purpose: the home page's side boxes (side-lists.ts): "Answered recently" lists a campaign the keeper already paid and
 *          closed, for 72 hours after its review ends (the founder asked for at least 24 hours after the answer,
 *          2026-11-14), newest first, never an unlisted one and at most four; "Closing soon" never lists a closed one.
 * Version: 0.1.0
 * Sprint:  10 (campaign list), in the UI overhaul; outside the roadmap, 2026-11-14
 */
import { describe, expect, test } from "bun:test";

import type { Campaign } from "@/lib/api-client";
import { closedCard } from "@/features/campaigns/closed";
import { ISLAND_FIRST, NOBODY_ENTERED, ONE_SIDED } from "@/features/campaigns/closed-fixtures";
import { toCard } from "@/features/campaigns/model";
import { ANSWERED_WINDOW, answeredAt, answeredRecently, closingSoon } from "./side-lists";

const HOUR = 3_600n;
const REVIEW_END = BigInt(ONE_SIDED.review_ends_at ?? "0");

function live(over: Partial<Campaign>): Campaign {
  return {
    ...{ address: "RevRevRevRevRevRevRevRevRevRevRevRevRevRe", id: "12", state: "open", kind: "PriceTouch" },
    ...{ status: "Open", outcome: "Unresolved", creator: "creator", creator_is_team: true },
    ...{ pool_yes: "1000000000", pool_no: "1000000000", prize_lamports: "0", entries_close_at: "1794600000" },
    ...{ deadline_at: "1794900000", review_ends_at: null, resolved_at: "0", target: "8366041574000" },
    ...{ metric_account: "APgzQGGdv2qCgBkX6aHVkrGePtBVDDg68GiqaM7rmtf5", price_exponent: -8, direction: "Above" },
    ...{ feed_id: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43", opens_at: "1794100000" },
    ...{ entries_count: 2, fee_bps: 1000, one_sided_fee_bps: 100, creator_share_bps: 100 },
    ...over,
  };
}

const ids = (cards: { id: string }[]) => cards.map((c) => c.id);

describe("answered recently", () => {
  test("a campaign the keeper paid and closed stays for 72 hours after its review ends, so 24 hours after it is there", () => {
    const at = (now: bigint) => ids(answeredRecently([closedCard(ONE_SIDED, now)], now));
    expect(at(REVIEW_END + 3n * HOUR)).toEqual([ONE_SIDED.id]);
    expect(at(REVIEW_END + 24n * HOUR)).toEqual([ONE_SIDED.id]);
    expect(at(REVIEW_END + ANSWERED_WINDOW)).toEqual([ONE_SIDED.id]);
    expect(at(REVIEW_END + ANSWERED_WINDOW + 1n)).toEqual([]);
  });

  test("a closed campaign without a review counts from its close; one nobody entered is unlisted and left out", () => {
    const closedAt = BigInt(ISLAND_FIRST.closed_at ?? "0");
    const island = closedCard(ISLAND_FIRST, closedAt);
    expect(answeredAt(island)).toBe(closedAt);
    expect(ids(answeredRecently([island], closedAt + HOUR))).toEqual([ISLAND_FIRST.id]);
    // Unlisted from 24 hours after its opening with no entry (model.ts), well inside its 72 hours.
    const late = BigInt(NOBODY_ENTERED.opens_at) + 25n * HOUR;
    expect(answeredRecently([closedCard(NOBODY_ENTERED, late)], late)).toEqual([]);
  });

  test("a live campaign in review leads the closed answers, and an open one is never an answer", () => {
    const now = REVIEW_END + 2n * HOUR;
    const reviewing = toCard(
      live({ state: "in_review", status: "InReview", outcome: "Yes", review_ends_at: String(now + 4n * HOUR) }),
      now,
    );
    const open = toCard(live({ id: "10", address: "OpenOpenOpenOpenOpenOpenOpenOpenOpenOpenOp" }), now);
    expect(ids(answeredRecently([closedCard(ONE_SIDED, now), open, reviewing], now))).toEqual(["12", ONE_SIDED.id]);
  });

  test("at most four, newest first", () => {
    const now = REVIEW_END + 10n * HOUR;
    const cards = [1n, 2n, 3n, 4n, 5n].map((h) => ({
      ...closedCard(ONE_SIDED, now),
      id: `c${h}`,
      reviewEndsAt: REVIEW_END + h * HOUR,
    }));
    expect(ids(answeredRecently(cards, now))).toEqual(["c5", "c4", "c3", "c2"]);
  });
});

describe("closing soon", () => {
  test("lists listed open campaigns by the close of entries, never a closed one", () => {
    const now = 1_794_200_000n;
    const later = toCard(live({ id: "20", entries_close_at: "1794500000" }), now);
    const sooner = toCard(live({ id: "21", entries_close_at: "1794300000" }), now);
    expect(ids(closingSoon([closedCard(ONE_SIDED, now), later, sooner], now))).toEqual(["21", "20"]);
  });
});
