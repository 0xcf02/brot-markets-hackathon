/**
 * Purpose: the campaign on screen, under the switcher. A stopped one is a banner only ("Campanha encerrada em dd/mm ·
 *          arquivo só de leitura") and no sending control at all: its leads' own actions on the counter stay, since
 *          whoever replied may still become a partner. Any other shows its name, state, dates, categories, touches and
 *          quick totals; a paused one its reason; a draft its ramp in words; then its own switches
 *          (campaign-controls.tsx), with today's cap starting from the campaign's.
 * Version: 0.1.0 (2026-11-07)
 * Sprint:  Vitrine by campaign (2026-11-07)
 */
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { Chip } from "../discord/chip";
import { CampaignControls } from "./campaign-controls";
import { CAMPAIGN, datesOf, rampLines, STATUS } from "./copy-campaign";
import type { Overview } from "./schemas";
import type { CampaignListItem } from "./schemas-campaign";

type Props = { campaign: Overview["campaign"]; totals: CampaignListItem["totals"] | null; oven: Overview["oven"] };

export function CampaignCard({ campaign: c, totals, oven }: Props) {
  if (c.status === "stopped")
    return (
      <div data-testid="vitrine-archived">
        <Notice tone="info">
          <strong>{CAMPAIGN.archived(c)}</strong>. {CAMPAIGN.archivedNote}
        </Notice>
      </div>
    );
  const status = c.status;
  return (
    <Card as="section" aria-labelledby="vitrine-campaign" className="space-y-3 p-5" data-testid="vitrine-campaign">
      <h2 id="vitrine-campaign" className="panel-head">
        {CAMPAIGN.title}
        <span className="ml-1">
          <Chip tone={STATUS[status].tone}>{STATUS[status].label}</Chip>
        </span>
      </h2>
      <p className="m-0 text-sm">
        <span className="font-semibold">{c.name}</span>{" "}
        <span className="text-muted">
          · {datesOf(c)} · {CAMPAIGN.categories(c.categories)} · {CAMPAIGN.touches(c.maxTouch)}
        </span>
      </p>
      {totals ? (
        <p className="m-0 text-xs text-dim">{CAMPAIGN.totals(totals.leads, totals.sent, totals.replies)}</p>
      ) : null}
      {status === "paused" ? <p className="m-0 text-sm">{CAMPAIGN.pausedBecause(c.reason)}</p> : null}
      {status === "draft" ? (
        <ul className="m-0 list-disc space-y-1 pl-5 text-sm text-muted" data-testid="campaign-ramp">
          {rampLines(c.ramp).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      <CampaignControls
        id={c.id}
        name={c.name}
        status={status}
        cap={oven.campaignCap ?? oven.capToday}
        masterOff={oven.paused}
      />
    </Card>
  );
}
