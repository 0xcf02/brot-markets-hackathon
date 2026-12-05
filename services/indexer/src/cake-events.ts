/**
 * Purpose: the Cake's events as the indexer and the read API read them (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 7.9
 *          and 9; Sprint 47, lane qs), pure. `CakeCreated` (45), `CakeReleased` (46), `CakeRecorded` (50) and
 *          `CakeResolved` (51) name their Cake, and all but `CakeReleased` the kind 19 campaign that owns it (`owner`);
 *          their `seq` is the Cake's own, contiguous per Cake from 0, never the campaign's. And the house
 *          demonstrations (section 7.9, Q-14 [FD 2026-11-16]: "no Crumbs, no ranking, no My wins"): a kind 19 opening
 *          whose Cake's `CakeCreated` carries the house-demo flag scores no point and enters no ranking, so
 *          `withoutHouseDemos` keeps only that opening's `CampaignOpened` (a reused address's later openings keep their
 *          number) and drops every other event of it before the points rule reads them.
 * Version: 0.2.0 (Sprint 54: a house opening of kind 9 to 18 is a demonstration too)
 * Sprint:  47 (the Cake and kind 19, lane qs); 54
 *
 * The read API's leaderboard imports `withoutHouseDemos` too (services/api/src/leaderboard.ts), so both compute the
 * same table from the same events, as the keeper's unknown-event reader is shared.
 */
import { CAKE_FLAGS, eventCampaign, Origin, ReaderKind, type DecodedEvent } from "@brot/sdk/read";

import { isDemoKindNumber } from "./demo-kinds";
import { potOf } from "./pot-events";

export const CAKE_EVENTS = ["CakeCreated", "CakeReleased", "CakeRecorded", "CakeResolved"] as const;
export type CakeEvent = Extract<DecodedEvent, { name: (typeof CAKE_EVENTS)[number] }>;
export type CakeCreatedEvent = Extract<DecodedEvent, { name: "CakeCreated" }>;

export const isCakeEvent = (event: DecodedEvent): event is CakeEvent =>
  (CAKE_EVENTS as readonly string[]).includes(event.name);

/** The Cake an event names and the campaign that owns it (none for `CakeReleased`); null for any other event. */
export function cakeOf(event: DecodedEvent): { cake: string; owner: string | null } | null {
  if (!isCakeEvent(event)) return null;
  return { cake: event.data.cake, owner: event.name === "CakeReleased" ? null : event.data.owner };
}

/**
 * The campaign an event belongs to: its `campaign`, or a Cake event's `owner` (a pot's Cake's too: its pot); since
 * Sprint 50 a pot's own events name their pot, so an undecodable one freezes it (pot-events.ts); null for the rest.
 */
export const campaignOf = (event: DecodedEvent): string | null =>
  eventCampaign(event) ?? cakeOf(event)?.owner ?? potOf(event);

/** A Cake's `flags` name a house demonstration (`CAKE_FLAG_HOUSE_DEMO`, set when an operator key is). */
export const isHouseDemo = (flags: number): boolean => (flags & CAKE_FLAGS.houseDemo) !== 0;

/**
 * The events, in chain order, with every event of a house demonstration's opening dropped but its `CampaignOpened`:
 * a kind 19 opening whose metric account is a Cake whose last `CakeCreated` before it carries the flag, or (Sprint 54) a house opening of
 * kind 9 to 18.
 */
export function withoutHouseDemos(events: readonly DecodedEvent[]): DecodedEvent[] {
  const demoCake = new Map<string, boolean>();
  const demoNow = new Map<string, boolean>();
  const out: DecodedEvent[] = [];
  for (const event of events) {
    if (event.name === "CakeCreated") demoCake.set(event.data.cake, isHouseDemo(event.data.flags));
    if (event.name === "CampaignOpened") {
      const d = event.data;
      // kind 19: its Cake's flag; kinds 9 to 18 (Sprint 54, section 5.3): a house opening is a demonstration, whatever keys it names
      const demo = d.kind === ReaderKind.CakeAnswer ? demoCake.get(d.metricAccount) === true : isDemoKindNumber(d.kind) && d.origin === Origin.House;
      demoNow.set(d.campaign, demo);
    } else {
      const campaign = eventCampaign(event);
      if (campaign !== null && demoNow.get(campaign) === true) continue;
    }
    out.push(event);
  }
  return out;
}
