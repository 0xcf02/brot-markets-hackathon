/**
 * Purpose: a campaign's JSON from the snapshot's row and what only the indexer knows of its opening (dto.ts), for the
 *          public routes (routes.ts) and the keyed API's reads (keyed/reads.ts), which serve the same shape: the
 *          indexer's team label, the campaign's open prizes, the config's team now (the label's fallback) and, since
 *          Sprint 49, a kind 19 campaign's `cake` and `house_demo` (cake-names.ts), each matched to the opening by its
 *          address, id and opening time (team-labels.ts); dto.ts serves them only when the Cake's deadline is the
 *          campaign's own.
 * Version: 0.2.0 (Sprint 49's fix round: `house_demo`; 0.1.0)
 * Sprint:  49 (lane qs: one helper where routes.ts and keyed/reads.ts each had their own)
 */
import { toCampaign } from "./dto";
import type { Row, Snapshot } from "./snapshot";
import type { TeamLabels } from "./team-labels";

export const campaignOf = (snap: Snapshot, row: Row, labels: TeamLabels | undefined) =>
  toCampaign(row, {
    teamLabel: labels?.labelOf(row.address.toString(), row.campaign.id, row.campaign.opensAt) ?? null,
    sponsors: snap.sponsors?.get(row.address.toString()) ?? [],
    team: snap.team?.map(String) ?? null,
    cake: labels?.cakeOf(row.address.toString(), row.campaign.id, row.campaign.opensAt) ?? null,
    houseDemo: labels?.houseDemoOf(row.address.toString(), row.campaign.id, row.campaign.opensAt) ?? null,
  });
