/**
 * Purpose: a count's and a ranking's views (QUESTION-FORMATS-SPEC 1.0.5 sections 6.10 and 6.11; Sprint 51, lane qs; the shapes
 *          are api/pot-shapes-formats.ts's `PotCountView` and `PotRankView`), pure, from the folded opening and the verified
 *          ask: each subject's baseline and measure and, once the Cake is resolved and only then, the change it made
 *          (`(measure - baseline) * 10000 / baseline` toward zero, in bps) and whether it counted (strictly past the minimum
 *          change M; an equal price never counts; on a curves' question, whether it has a stamp); the count once the Cake is
 *          resolved and not void; the ranking's six orders. The verdict stays the Cake's.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { CakeState, SubjectSource, VoidReason, type PotAsk } from "@brot/sdk/read";

import type { PotChangeView, PotCountView, PotRankView } from "./api/pot-shapes-formats";
import type { Facts } from "./pot-fold";
import { ORDERS } from "./pot-names-formats";
import { lastOf, recordsOf, text, valuesOf, type Rec } from "./pot-view-kit";

/** `(measure - baseline) * 10000 / baseline`, toward zero; null for a baseline at or below zero. */
const changeOf = (b: bigint, m: bigint) => (b > 0n ? ((m - b) * 10_000n) / b : null);

/** Each subject's records and, once the Cake is resolved, its change. */
function changes(f: Facts, recs: Rec[]): PotChangeView[] {
  const final = f.resolved !== null;
  return Array.from({ length: f.opened.subjectCount }, (_, i) => {
    const b = lastOf(recs, [0], i)?.d.values[i];
    const m = lastOf(recs, [1], i)?.d.values[i];
    const change = final && b !== undefined && m !== undefined ? changeOf(b, m) : null;
    return {
      ...{ subject: i, baseline: b === undefined ? null : text(b), measure: m === undefined ? null : text(m) },
      change_bps: change === null ? null : text(change),
    };
  });
}

export function count(f: Facts, ask: PotAsk): PotCountView {
  const [v, recs] = [valuesOf(ask), recordsOf(f)];
  const [lower, m] = [ask.orderDesc === true, v[7]!];
  const final = f.resolved !== null;
  const stamps = ask.subjects[0]?.source === SubjectSource.DbcGraduation;
  const subjects = changes(f, recs).map((c, i) => {
    const stamp = lastOf(recs, [2], i);
    let met: boolean | null = null;
    // `met` stays null until `CakeResolved`, as the shape says (diff audit L2): a stamp recorded early is not yet "the count".
    if (stamps) met = final ? stamp !== null : null;
    else if (final && c.baseline !== null && c.measure !== null && BigInt(c.baseline) > 0n) {
      const [b, now] = [BigInt(c.baseline), BigInt(c.measure) * 10_000n];
      met = lower ? now < b * (10_000n - m) : now > b * (10_000n + m);
    }
    return { ...c, ...(stamps ? { measure: stamp ? text(stamp.d.times[i] ?? 0n) : null } : {}), met };
  });
  const decided = final && f.voided === VoidReason.None && f.resolved!.data.state === CakeState.Resolved;
  return {
    kind: "count",
    direction: lower ? "lower" : "higher",
    threshold_bps: Number(m),
    range_edges: v.slice(0, Math.max(0, f.opened.answerCount - 1)).map(text),
    subjects,
    count: decided && subjects.every((s) => s.met !== null) ? subjects.filter((s) => s.met).length : null,
  };
}

export function rank(f: Facts, ask: PotAsk): PotRankView {
  return {
    kind: "rank",
    order: ask.orderDesc === true ? "lowest_first" : "highest_first",
    subjects: changes(f, recordsOf(f)),
    orders: ORDERS.map((o) => [...o]),
  };
}
