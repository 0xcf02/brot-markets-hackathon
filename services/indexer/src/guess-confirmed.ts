/**
 * Purpose: the CONFIRMED radius of a typed guess's pot, from the last counting pass's last `PotTallied` (Sprint 53, the pair pass, coordinator H1).
 *          A pass carries two radii, the caller's claim (A, the event's `radius`) and the program's median (B, `radius_b`, zero unless the pass
 *          carries one); when the second confirms, the event's `radius` still names the claim that failed, so it is NOT the confirmed radius.
 *          The events carry no flag for it, so it is told the way the program tells it: the program judges A first and B only when A did not
 *          confirm, and a radius confirms when the counting wallets within it reach a tenth of the pot's counting wallets and those strictly inside it
 *          do not (`radiusVerdict`, the SDK's one place of that rule, asked here of B's own counts `count_within_b` and `count_inside_b` against
 *          `count_total`). B confirms exactly when the program confirmed B: if A confirms, any other radius within the grid has a wallet count
 *          that is either too small (B below A) or too large (B above A), so B never confirms beside a confirmed A, and a pass with no B reports
 *          zero counts, which are too small. Nothing here reads the pot's account (the indexer reads events only); the field to read, `radius_confirmed`,
 *          and the flag `B_CONFIRMED` are the pot's, and this agrees with them on every pot the binary builds (tests/indexer/guess-confirmed.test.ts
 *          and the LiteSVM walk of tests/keeper/guess-keeper.test.ts).
 *          Which tally is "the last" (the fix round, red team L5 and differential I1): a mid-pass tally carries PARTIAL counts, so only the pass's LAST
 *          tally says the verdict: the one with the highest `seq` of the pot (never the store's arrival order), and only when its pass is COMPLETE,
 *          i.e. the `entriesTallied` of the pass's tallies add up to the pot's entries (a skipped event, an indexer older than the event that parked
 *          it, would otherwise be served as if it were whole): `confirmedOf`, which returns null (no radius, no winner, no point) when it is not.
 * Version: 0.2.0 (the fix round: the last tally by `seq`, the complete pass; 0.1.0)
 * Sprint:  53 (lane qs)
 */
import { emptyGuessSums, radiusVerdict, type DecodedEvent } from "@brot/sdk/read";

type Tallied = Extract<DecodedEvent, { name: "PotTallied" }>["data"];

/** The confirmed radius of a pot whose last counting tally is `last` (the pass that confirmed it). */
export function confirmedRadius(last: Pick<Tallied, "radius"> & Partial<Pick<Tallied, "radiusB" | "countTotal" | "countWithinB" | "countInsideB">>): bigint {
  const [total, within, inside] = [last.countTotal ?? 0, last.countWithinB ?? 0, last.countInsideB ?? 0];
  if (last.radiusB === undefined || total === 0) return last.radius;
  try {
    const second = radiusVerdict({ ...emptyGuessSums(), countWithin: within, countInside: inside }, total);
    return second === "Confirmed" ? last.radiusB : last.radius;
  } catch {
    return last.radius; // books that do not add up are the program's refusal, never a radius to serve
  }
}

type Counted = Pick<Tallied, "seq" | "pass" | "radius" | "entriesTallied"> &
  Partial<Pick<Tallied, "radiusB" | "countTotal" | "countWithinB" | "countInsideB">>;

/**
 * The radius the program confirmed, from a pot's counting tallies (`pass >= 1`, duplicates by `seq` changing nothing): the last tally by `seq`
 * judged by `confirmedRadius`, but only when its pass is whole, its tallies' `entriesTallied` adding up to `entries`; else null.
 */
export function confirmedOf(tallies: readonly Counted[], entries: number): bigint | null {
  const bySeq = new Map<bigint, Counted>();
  for (const t of tallies) if (t.pass >= 1) bySeq.set(BigInt(t.seq), t);
  const last = [...bySeq].reduce<[bigint, Counted] | null>((a, b) => (a === null || b[0] > a[0] ? b : a), null)?.[1];
  if (last === undefined) return null;
  const done = [...bySeq.values()].filter((t) => t.pass === last.pass).reduce((n, t) => n + t.entriesTallied, 0);
  return done === entries ? confirmedRadius(last) : null;
}
