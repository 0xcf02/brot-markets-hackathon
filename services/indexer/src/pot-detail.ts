/**
 * Purpose: the pot route's detail as JSON (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 7.2 and 9; Sprint 50, lane qs; the
 *          shape is api/pot-shapes-detail.ts's `PotAnswer` less its summary), pure, from one opening's folded facts
 *          (pot-fold.ts): each answer's books in the question's order, each subject's records with the two marks the
 *          indexer derives (`stale`, a price published more than 60 s after its moment, `CLOSE_MAX_GAP_SECONDS`; and
 *          `exponent_changed`, a measure whose exponent is not its baseline's; a stake pool's record is never stale),
 *          `final` only once a `CakeResolved` is stored, the Cake's own result (its winners; the campaign's `observed` is
 *          not a pot's and is never served), the snapshot and what the settlement paid.
 * Version: 0.2.0 (the fix round: `stale` and `exponent_changed` are null when the indexer cannot tell; 0.1.0)
 * Sprint:  50 (lane qs: the pot)
 */
import { CakeState, SubjectSource, VoidReason, type PotAsk } from "@brot/sdk/read";

import type { PotAnswerBooks, PotRecorded } from "./api/pot-shapes-detail";
import type { PotFormatView } from "./api/pot-shapes-formats";
import type { Facts } from "./pot-fold";
import { formatView } from "./pot-view";

const ZERO = "11111111111111111111111111111111";
const STALE_AFTER = 60n;
const WHAT = ["baseline", "measure"] as const;

export type Detail = {
  answer_books: PotAnswerBooks[];
  records: { subject: number; baseline: PotRecorded | null; measure: PotRecorded | null }[];
  /** Sprint 51: what a race, a period, a count or a ranking adds (pot-view.ts); null on every other format. */
  view: PotFormatView | null;
  result: unknown;
  snapshot: unknown;
  settled: unknown;
};

const text = (n: bigint) => n.toString();

/** Each subject's baseline and measure as the Cake recorded them. */
function recordsOf(f: Facts, sources: readonly (SubjectSource | undefined)[]): Detail["records"] {
  const c = f.opened;
  const out = Array.from({ length: c.subjectCount }, (_, subject) => ({
    subject,
    baseline: null as PotRecorded | null,
    measure: null as PotRecorded | null,
  }));
  for (const d of f.recorded) {
    if (d.what > 1) continue;
    for (const row of out) {
      if (((d.subjects >>> row.subject) & 1) === 0) continue;
      const moment = d.what === 0 ? c.opensAt : c.deadlineAt;
      const source = sources[row.subject];
      const time = d.times[row.subject]!;
      row[WHAT[d.what]!] = {
        ...{ value: text(d.values[row.subject]!), slot: text(d.slots[row.subject]!), time: text(time) },
        // Staleness is a price's: its source is known only when the kept opening verified, else the indexer cannot tell.
        ...{ exponent: d.exponents[row.subject]!, final: f.resolved !== null },
        ...{ stale: source === undefined ? null : source === SubjectSource.PythPrice && time - moment > STALE_AFTER },
        exponent_changed: d.what === 0 ? false : null, // a measure is compared below, when a baseline is stored
      };
    }
  }
  for (const r of out)
    if (r.baseline && r.measure) r.measure.exponent_changed = r.measure.exponent !== r.baseline.exponent;
    else if (r.measure && !r.baseline) r.measure.exponent_changed = null; // a level question has no baseline to compare
  return out;
}

/** The pot's detail. */
export function detailOf(f: Facts, sources: readonly (SubjectSource | undefined)[], ask: PotAsk | null = null): Detail {
  const resolved = f.resolved?.data;
  // A pot the team or the admin voided, or a backstop refunded, after its Cake named a winner names none: the result
  // says the pot's final state and its reason, never the Cake's earlier reading (the fix round, RT-6).
  const reason = f.voided !== VoidReason.None && !f.cancelled ? f.voided : null;
  const voided = reason !== null || resolved?.state === CakeState.Void;
  const bits = (n: number) =>
    Array.from({ length: f.opened.answerCount }, (_, i) => i).filter((i) => ((n >> i) & 1) === 1);
  const s = f.finalized;
  const entries = [...f.entries.values()].filter((e) => e.settled !== null);
  const sum = (pick: (e: (typeof entries)[number]) => bigint) => entries.reduce((n, e) => n + pick(e), 0n);
  return {
    answer_books: f.answers.map((a, answer) => ({
      ...{ answer, pool: text(a.pool), late: text(a.late), turbo: text(a.turbo), late_turbo: text(a.lateTurbo) },
      ...{ weighted: text(a.weighted), wallets: a.wallets.size, joins: a.joins },
    })),
    records: recordsOf(f, sources),
    view: formatView(f, ask),
    result: resolved
      ? {
          state: reason !== null ? "Void" : (CakeState[resolved.state] ?? "unknown"),
          winners: voided ? [] : bits(resolved.winners),
          void_reason: voided ? (VoidReason[reason ?? resolved.voidReason] ?? null) : null,
          resolved_at: text(resolved.resolvedAt),
          resolved_slot: text(resolved.resolvedSlot),
        }
      : null,
    snapshot: s
      ? {
          ...{ mode: ["Split", "OneSided", "NobodyRight", "Refund"][s.settleMode] ?? "unknown" },
          ...{
            early_right: text(s.earlyRight),
            early_wrong: text(s.earlyWrong),
            weighted_right: text(s.weightedRight),
          },
          ...{ fee: text(s.fee), share: text(s.share), distributable: text(s.distributable) },
          ...{ turbo_fee: text(s.turboFee), turbo_distributable: text(s.turboDistributable), backstop: s.backstop },
        }
      : null,
    settled: {
      entries: entries.length,
      paid: text(sum((e) => e.settled!.paid)),
      turbo_paid: text(sum((e) => e.settled!.turboPaid)),
      voucher_to_fee: text(sum((e) => e.settled!.voucherToFee)),
      one_sided_fees: text(sum((e) => e.settled!.oneSidedFee)),
      fee_collected: f.fee ? text(f.fee.fee) : null,
      turbo_fee_collected: f.fee ? text(f.fee.turboFee) : null,
      opening_fee_kept: f.fee ? text(f.fee.openingFeeKept) : null,
      house_share: f.fee ? text(f.fee.houseShare) : null,
      creator_share: f.share ? text(f.share.share) : null,
      prizes: f.prizes.map((p) => ({
        ...{ sponsor: p.sponsor === ZERO ? null : p.sponsor, recipient: p.recipient },
        ...{ amount: text(p.amount), brot_part: text(p.brotPart), returned: p.returned },
      })),
      closed: f.closed
        ? {
            ...{ payer: f.closed.data.payer, pot_rent: text(f.closed.data.potRent) },
            ...{ cake_rent: text(f.closed.data.cakeRent), dust: text(f.closed.data.dust) },
          }
        : null,
    },
  };
}
