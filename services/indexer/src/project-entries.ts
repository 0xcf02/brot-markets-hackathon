/**
 * Purpose: the `entries` rows of one opening (TP §4; Sprint 08; Sprint 31 for v5): one per join, an `EntryAdded` or a
 *          `VoucherUsed` (the voucher's join, spec 1.0 §6), with its flags as the program wrote them (TURBO, SEEDER,
 *          VOUCHER, PRICE_MISSING), its Turbo, its USD value and price time, and who made it: the creator's own wallet
 *          (BR-26), a sponsor of this opening (a wallet that added a prize to it, the creator's own prize aside: the
 *          indexer matches the sponsors, spec 1.0 §5.5 [FD 2026-10-24]), the maker of a sealed entry in it (its own
 *          `is_sealed` flag since the fix round, never `is_sponsor`), or a house key: a house entry is any entry made
 *          with a house or team key (Ronaldo, 2026-10-25), a team key or the house opener at that join (team-at.ts).
 *          And whether the join was late: only on a YES price result, at or after the YES proof's publish time (the
 *          program's rule, join_tally.rs), read from the join's block time; `null` while the result is not known or a
 *          block time is missing. Pure. Since Sprint 47, kind 19's arm too (`LateRule::of`): a YES whose stored publish
 *          time, the Cake's `info_at`, is not zero.
 * Version: 0.0.3 (Sprint 47: kind 19's late arm; 0.0.2, the fix round: the sealed flag; decision A)
 * Sprint:  31 (indexer v3); 47 (lane qs)
 *
 * The late flag compares the block time with the cut-off: the program compares the join's `joined_at`, its clock's
 * Unix time, which is the block time a node reports for that slot. crumbs-inputs.ts checks the flag's sum against the
 * program's own `LateTallied` totals and holds a baker whose sums differ.
 */
import { JOIN_FLAGS, Side, type DecodedEvent } from "@brot/sdk/read";

import type { CampaignRow } from "./campaign-row";
import { isHouseKey, keysBefore, type Place, type Timeline } from "./team-at";

export type Placed = { event: DecodedEvent; place: Place };
export type Value = string | number | null;
export type Row = Record<string, Value>;

/** The opening's sponsors: each third-party prize's sponsor. */
export function sponsorsOf(events: readonly Placed[]): Set<string> {
  const sponsors = new Set<string>();
  for (const { event } of events)
    if (event.name === "SponsorPrizeAdded" && !event.data.isCreator) sponsors.add(event.data.sponsor);
  return sponsors;
}

/** The opening's sealed entries' makers. */
export function sealedOf(events: readonly Placed[]): Set<string> {
  const sealed = new Set<string>();
  for (const { event } of events) if (event.name === "SealedFeeHeld") sealed.add(event.data.sponsor);
  return sealed;
}

/** A join at `blockTime` was late (1), on time (0), or not known yet (null). */
export function lateOf(row: CampaignRow | null, blockTime: bigint | null): number | null {
  if (row === null || row.outcome === "Unresolved") return null;
  // Sprint 47: kind 19's arm (`late_arm`), a YES whose Cake gave a crossing time, never at zero (no event).
  const cake = row.kind === "CakeAnswer" && row.resolved_publish_time !== null && row.resolved_publish_time !== 0;
  if (row.outcome !== "Yes" || (row.kind !== "PriceTouch" && !cake)) return 0;
  if (row.resolved_publish_time === null || blockTime === null) return null;
  return Number(blockTime) >= row.resolved_publish_time ? 1 : 0;
}

const bit = (flags: number, b: number) => ((flags & b) !== 0 ? 1 : 0);

/** One row per join of the opening; `base` gives each row's key and place. */
export function entryRows(
  row: CampaignRow | null,
  events: readonly Placed[],
  timeline: Timeline,
  base: (event: DecodedEvent) => Row,
): Row[] {
  const [sponsors, sealed] = [sponsorsOf(events), sealedOf(events)];
  const out: Row[] = [];
  for (const { event, place } of events) {
    if (event.name !== "EntryAdded" && event.name !== "VoucherUsed") continue;
    const d = event.data;
    const voucher = event.name === "VoucherUsed" ? event.data.voucher : null;
    out.push({
      ...base(event),
      baker: d.baker,
      side: Side[d.side],
      amount: d.amount.toString(),
      is_first: d.isFirst ? 1 : 0,
      is_creator: row !== null && row.creator === d.baker ? 1 : 0,
      pool_yes_after: d.poolYes.toString(),
      pool_no_after: d.poolNo.toString(),
      flags: d.flags,
      turbo_amount: d.turboAmount.toString(),
      usd_micros: d.usdMicros.toString(),
      price_publish_time: Number(d.pricePublishTime),
      is_turbo: bit(d.flags, JOIN_FLAGS.turbo) || (d.turboAmount > 0n ? 1 : 0),
      is_seeder: bit(d.flags, JOIN_FLAGS.seeder),
      is_voucher: voucher !== null ? 1 : bit(d.flags, JOIN_FLAGS.voucher),
      price_missing: bit(d.flags, JOIN_FLAGS.priceMissing),
      is_sponsor: sponsors.has(d.baker) ? 1 : 0,
      is_sealed: sealed.has(d.baker) ? 1 : 0,
      is_house: isHouseKey(keysBefore(timeline, place), d.baker) ? 1 : 0,
      voucher,
      late: lateOf(row, event.blockTime),
    });
  }
  return out;
}
