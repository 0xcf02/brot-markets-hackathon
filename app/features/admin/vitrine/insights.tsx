/**
 * Purpose: the numbers that say whether the dough is any good, as the dashboard's tiles: open and click rates on what
 *          was delivered, the median time from the first send to "hot", the category and the text that work best
 *          (only past 50 sends each, so one lucky email does not win), and Umami's visits on the site, with how many
 *          carried a lead's code. Each tile says what it counts.
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { StatTile } from "../dashboard/stat-tile";
import { hours, pct, share, whole } from "./copy";
import type { Overview } from "./schemas";

export function Insights({ o }: { o: Overview }) {
  const count = (name: string) => o.conveyor.steps.find((s) => s.step === name)?.count ?? 0;
  const delivered = count("delivered");
  const { bestCategory: cat, bestVariant: text } = o.rates;
  return (
    <section
      aria-label="Key numbers"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
      data-testid="vitrine-insights"
    >
      <StatTile
        testId="kpi-open"
        label="Open rate"
        value={pct(share(count("opened"), delivered))}
        note={`${whole(count("opened"))} of ${whole(delivered)} delivered loaded the pixel`}
      />
      <StatTile
        testId="kpi-click"
        label="Click rate"
        value={pct(share(count("clicked"), delivered))}
        note={`${whole(count("clicked"))} clicked; scanners can inflate this`}
        accent
      />
      <StatTile
        testId="kpi-hot"
        label="Time to hot"
        value={hours(o.hoursToHot)}
        note={
          o.hotMeasured ? `median of ${whole(o.hotMeasured)} leads, first send to hot` : "no lead has turned hot yet"
        }
      />
      <StatTile
        testId="kpi-category"
        label="Best category"
        value={cat ? `#${cat.key}` : "—"}
        note={cat ? `${pct(cat.clickRate)} click on ${whole(cat.sent)} sends` : "none past 50 sends yet"}
      />
      <StatTile
        testId="kpi-text"
        label="Best text"
        value={text ? text.key : "—"}
        note={text ? `${pct(text.openRate)} open on ${whole(text.sent)} sends` : "none past 50 sends yet"}
      />
      <StatTile
        testId="kpi-umami"
        label="Site visits (Umami)"
        value={o.umami ? whole(o.umami.visits) : "—"}
        note={
          o.umami
            ? `${whole(o.umami.pageviews)} pageviews · ${whole(o.umami.known)} with a lead's code`
            : "Umami is not connected to Vitrine"
        }
      />
    </section>
  );
}
