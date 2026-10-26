/**
 * Purpose: the life of each BD-creator link month by month, and which BD a campaign belongs to (V5-PROGRAM-SPEC 1.0
 *          §9.4; D19 "a month-to-month link, with one month of grace"; Sprint 32). A link lives from its record's time;
 *          each closed UTC month of it is a delivery or a miss (bd/delivery.ts; its first month counts from the link's
 *          start); one miss is the grace, a second in a row ends the link at that month's end [FD]; an unlink or the
 *          BD's end ends it at its record's time. A month that cannot be decided (an unpriced join that could make it a
 *          delivery) leaves the link's life unknown from that month's end: every campaign opened after it is held. A
 *          campaign belongs to the BD whose link on its creator lived when the campaign was opened [PROP: a delivery
 *          always pays its BD, and a campaign brought while linked keeps paying after the link ends; the alternative,
 *          pay only for the months the creator was active, is the v2 plan's §5.2]. Pure.
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import type { ValuationParams } from "../prices/valuation";
import type { Store } from "../store";
import type { AsOf } from "../statements/facts";
import { monthEnd, monthOf, monthStart, nextMonth } from "../statements/time";
import { deliveryOf, type CreatorView } from "./delivery";
import type { BdRegistry, Link } from "./registry";
import { MISSED_MONTHS_END } from "./rules";

export type MonthState = { month: string; state: "delivered" | "missed" | "held"; reason?: string };
export type LinkSpan = Link & {
  /** When the link stopped living: its recorded end, or the end of its second missed month in a row. */
  until: number | null;
  untilReason: string | null;
  /** From when its life is unknown, and why. */
  heldFrom: number | null;
  heldReason: string | null;
  months: MonthState[];
};

/** Each link of `creator`, lived out month by month to the statement's chain time. */
export function spansOf(
  reg: BdRegistry,
  creator: string,
  view: CreatorView,
  asOf: AsOf,
  prices: Store,
  params: ValuationParams,
): LinkSpan[] {
  return reg.links
    .filter((l) => l.creator === creator)
    .map((link) => {
      const span: LinkSpan = {
        ...link,
        ...{ until: link.endedAt, untilReason: link.endReason, heldFrom: null, heldReason: null, months: [] },
      };
      const exclude = new Set(reg.bds.get(link.bd)!.wallets.map((w) => w.wallet));
      let missed = 0;
      for (let m = monthOf(link.from); monthEnd(m) <= asOf.chainTime; m = nextMonth(m)) {
        if (link.endedAt !== null && link.endedAt < monthEnd(m)) break;
        const d = deliveryOf(view, m, m === monthOf(link.from) ? link.from : monthStart(m), exclude, prices, params);
        span.months.push(d.state === "held" ? { month: m, state: "held", reason: d.reason } : { month: m, ...d });
        if (d.state === "held") {
          Object.assign(span, { heldFrom: monthEnd(m), heldReason: `${m}: ${d.reason}` });
          break;
        }
        missed = d.state === "missed" ? missed + 1 : 0;
        if (missed >= MISSED_MONTHS_END) {
          Object.assign(span, { until: monthEnd(m), untilReason: `no delivery in ${MISSED_MONTHS_END} months` });
          break;
        }
      }
      return span;
    });
}

export type Attribution = { bd: string } | { held: string } | null;

/** The BD a campaign of `spans`' creator opened at `openedAt` belongs to; held when its link's life is unknown. */
export function attributionOf(spans: readonly LinkSpan[], openedAt: number | null): Attribution {
  if (openedAt === null) return spans.length === 0 ? null : { held: "the opening has no block time" };
  const span = spans.find((s) => s.from <= openedAt && (s.until === null || openedAt < s.until));
  if (!span) return null;
  if (span.heldFrom !== null && openedAt >= span.heldFrom)
    return { held: `the link's life is unknown: ${span.heldReason}` };
  return { bd: span.bd };
}
