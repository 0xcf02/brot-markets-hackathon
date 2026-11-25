/**
 * Purpose: the JSON shape of a campaign for the site. Amounts are lamport strings, addresses base58, times Unix seconds
 *          (strings for the big integers). The state is the SDK's public state, in snake case for the URL. Since
 *          Sprint 31 the v5 fields too (dto-v5.ts: origin, tier, schedule, sponsors, seeders, Turbo, vouchers), and the
 *          team label from the indexer's team at the opening, never from the config's current team (carried from
 *          Sprint 23's review): `creator_is_team` is the indexer's word when it has the opening; while it lags (the
 *          fix round), a house opening or a creator in the config's current team (`current_team`); with no config read,
 *          the origin alone; and `creator_is_team_from` says which. Since Sprint 49 (lane qs), `cake`: what names a
 *          kind 19 campaign's answers (cake-names.ts), the indexer's word for that opening; `null` on every other kind
 *          and while the indexer has none, and the site then names the campaign as it did before.
 * Version: 0.3.0 (Sprint 49: `cake`; 0.2.1, 2026-11-13: `settle_mode`; 0.2.0, Sprint 31: the v5 fields; the label from the indexer; 0.1.1, Sprint 23: the label against the team)
 * Sprint:  08 (indexer and API, hackathon MVP); 23; 31 (the API DTOs); 49 (lane qs)
 *
 * Assumption: these field names are a first draft for Lucas's screens; the D6 names (TP §6) are not fixed yet.
 */
import { Direction, houseOpening, Outcome, ReaderKind, SettleMode, Status, type PrizeSponsor } from "@brot/sdk/read";
import type { PublicState } from "@brot/sdk/read";

import type { CakeNames } from "./cake-names";
import { v5Fields } from "./dto-v5";
import type { Row } from "./snapshot";

export type PublicCampaign = ReturnType<typeof toCampaign>;

export const STATE_NAME: Record<PublicState, string> = {
  Open: "open",
  Closed: "closed",
  InReview: "in_review",
  Paid: "paid",
  Void: "void",
};

/** What the snapshot's account alone does not say: the indexer's team label and the campaign's open prizes. */
export type CampaignExtra = {
  teamLabel?: boolean | null;
  sponsors?: readonly PrizeSponsor[];
  /** The config's team now, the label's fallback while the indexer has none for the opening; null when unread. */
  team?: readonly string[] | null;
  /** Sprint 49: the indexer's `cake` of this opening (kind 19's names); served only on a kind 19 campaign. */
  cake?: CakeNames | null;
};

/** The label and what decided it: the indexer's team at the opening; else the origin or the team now; else the origin. */
function teamLabelOf(c: Row["campaign"], extra: CampaignExtra) {
  const label = extra.teamLabel ?? null;
  if (label !== null) return { is: label, from: "indexer" as const };
  const team = extra.team ?? null;
  if (team === null) return { is: houseOpening(c), from: "origin" as const };
  return { is: houseOpening(c) || team.includes(c.creator.toString()), from: "current_team" as const };
}

const hex = (bytes: ArrayLike<number>): string => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

const big = (value: bigint | null | undefined): string | null =>
  value === null || value === undefined ? null : value.toString();

export function toCampaign(row: Row, extra: CampaignExtra = {}) {
  const c = row.campaign;
  const label = teamLabelOf(c, extra);
  return {
    address: row.address.toString(),
    id: c.id.toString(),
    state: STATE_NAME[row.view.state],
    kind: ReaderKind[c.kind] ?? "unknown",
    status: Status[c.status] ?? "unknown",
    outcome: Outcome[c.outcome] ?? "unknown",
    creator: c.creator.toString(),
    creator_is_team: label.is,
    pool_yes: big(c.poolYes),
    pool_no: big(c.poolNo),
    prize_lamports: big(c.prizeLamports),
    entries_close_at: big(c.entriesCloseAt),
    deadline_at: big(c.deadlineAt),
    review_ends_at: row.view.reviewEndsAt === null ? null : big(row.view.reviewEndsAt),
    resolved_at: big(c.resolvedAt),
    target: big(c.target),
    metric_account: c.metricAccount.toString(),
    feed_id: hex(c.feedId),
    direction: Direction[c.direction] ?? "unknown",
    price_exponent: c.priceExponent,
    opens_at: big(c.opensAt),
    entries_count: c.entriesOpen,
    fee_bps: c.feeBps,
    one_sided_fee_bps: c.oneSidedFeeBps,
    creator_share_bps: c.creatorShareBps,
    // 2026-11-13: a refund (OneSided, or Refund) is never shown as a payout; null until finalized.
    settle_mode: c.settleMode === SettleMode.Unset ? null : (SettleMode[c.settleMode] ?? null),
    ...v5Fields(c, extra.sponsors ?? []),
    creator_is_team_from: label.from,
    cake: c.kind === ReaderKind.CakeAnswer ? (extra.cake ?? null) : null,
  };
}
