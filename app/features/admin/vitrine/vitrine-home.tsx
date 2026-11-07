/**
 * Purpose: the Vitrine page, read top to bottom as the outreach's story: Baked says the one thing that matters now,
 *          the conveyor shows how far the dough got, the tiles say whether it is any good, the counter holds the leads
 *          that bit (with what to do about them), the oven is the machine and its switches, then who reads what, the
 *          latest events and what the page cannot see. Read again every 30 seconds (the dashboard's AutoRefresh).
 *          Since 0.2.0 it is one campaign's page: the switcher and the campaign (or its archive banner) on top, and
 *          the stages of its sends per touch after the tiles.
 * Version: 0.2.0 (2026-11-07: by campaign, the stages; 0.1.1, 2026-11-03: Baked's line from copy-baked.ts)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02); Vitrine by campaign (2026-11-07)
 */
import { AutoRefresh } from "../dashboard/auto-refresh";
import { Baked } from "./baked";
import { BlindSpots } from "./blind-spots";
import { CampaignCard } from "./campaign-card";
import { CampaignSwitcher } from "./campaign-switcher";
import { Conveyor } from "./conveyor";
import { bakedSays } from "./copy-baked";
import { Counter } from "./counter";
import { Deck } from "./deck";
import { Feed } from "./feed";
import { Insights } from "./insights";
import { Oven } from "./oven";
import type { Overview } from "./schemas";
import type { CampaignListItem } from "./schemas-campaign";
import { StagesFunnel } from "./stages";
import { When } from "./when";

type Props = { overview: Overview; campaigns: readonly CampaignListItem[] | null };

export function VitrineHome({ overview: o, campaigns }: Props) {
  const totals = campaigns?.find((c) => c.id === o.campaign.id)?.totals ?? null;
  return (
    <div className="space-y-5" data-testid="vitrine-home">
      <CampaignSwitcher campaigns={campaigns} current={o.campaign} />
      <CampaignCard campaign={o.campaign} totals={totals} oven={o.oven} />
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
      <StagesFunnel stages={o.stages} />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Counter leads={o.counter} />
        <Oven oven={o.oven} days={o.days} status={o.campaign.status} />
      </div>
      <Deck o={o} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Feed feed={o.feed} />
        <BlindSpots machine={o.machine} />
      </div>
    </div>
  );
}
