/**
 * Purpose: the Vitrine page, read top to bottom as the outreach's story: Baked says the one thing that matters now,
 *          the conveyor shows how far the dough got, the tiles say whether it is any good, the counter holds the leads
 *          that bit (with what to do about them), the oven is the machine and its switches, then who reads what, the
 *          latest events and what the page cannot see. Read again every 30 seconds (the dashboard's AutoRefresh).
 * Version: 0.1.1 (2026-11-03: Baked's line from copy-baked.ts)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { AutoRefresh } from "../dashboard/auto-refresh";
import { Baked } from "./baked";
import { BlindSpots } from "./blind-spots";
import { Conveyor } from "./conveyor";
import { bakedSays } from "./copy-baked";
import { Counter } from "./counter";
import { Deck } from "./deck";
import { Feed } from "./feed";
import { Insights } from "./insights";
import { Oven } from "./oven";
import type { Overview } from "./schemas";
import { When } from "./when";

export function VitrineHome({ overview: o }: { overview: Overview }) {
  return (
    <div className="space-y-5" data-testid="vitrine-home">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Baked line={bakedSays(o)} />
        <div className="flex items-center gap-2 text-xs text-dim">
          <span>
            Read <When iso={o.asOf} />
          </span>
          <AutoRefresh />
        </div>
      </div>
      <Conveyor conveyor={o.conveyor} />
      <Insights o={o} />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Counter leads={o.counter} />
        <Oven oven={o.oven} days={o.days} />
      </div>
      <Deck o={o} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Feed feed={o.feed} />
        <BlindSpots machine={o.machine} />
      </div>
    </div>
  );
}
