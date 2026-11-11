/**
 * Purpose: the read API's `creator_is_team` (Sprint 23's scaffold review), no cluster: a campaign is the team's when it
 *          is a house opening or its creator is on the config's team, a team key's paid opening (`origin` `Paid` since
 *          Sprint 23) included, as v1 labelled it; without the config's team only a house opening is. Through the list
 *          and the one-campaign routes, both from the snapshot's team.
 * Version: 0.0.1
 * Sprint:  23 (the scaffold's review round)
 */
import { describe, expect, test } from "bun:test";
import { Origin, Outcome, ReaderKind, Status, type Campaign } from "@brot/sdk/read";

import { toCampaign } from "../src/dto";
import { createHandler } from "../src/routes";
import type { Snapshot } from "../src/snapshot";
import type { Store } from "../src/store";

const AT = (c: string | number) => `${"1".repeat(31)}${c}`;
const [TEAM, OUTSIDE] = [AT("T"), AT("C")];
const campaign = (id: number, creator: string, origin: number): Campaign =>
  ({
    ...{ id: BigInt(id), kind: ReaderKind.PriceTouch, status: Status.Open, outcome: Outcome.Unresolved, direction: 0 },
    ...{ creator, origin, poolYes: 0n, poolNo: 0n, prizeLamports: 4_500_000_000n, entriesCloseAt: 1_800_000_100n },
    ...{ deadlineAt: 1_800_500_000n, resolvedAt: 0n, target: 1n, metricAccount: AT(9), feedId: new Uint8Array(32) },
    ...{ priceExponent: -8, opensAt: 1_799_000_000n, entriesOpen: 0, feeBps: 1_000, oneSidedFeeBps: 100 },
    creatorShareBps: origin === Origin.House || creator === TEAM ? 0 : 100,
  }) as unknown as Campaign;
const view = { state: "Open", closedBecause: null, contested: false, reviewEndsAt: null, windowEnded: false };
const rows = [
  campaign(1, TEAM, Origin.Paid), // a team key's paid opening
  campaign(2, TEAM, Origin.House), // a team key's free opening
  campaign(3, OUTSIDE, Origin.Paid),
].map((c, i) => ({ address: AT(i + 2), campaign: c, view }) as unknown as Snapshot["rows"][0]);
const snap = (team: readonly string[] | null): Snapshot =>
  ({
    takenAt: "2026-10-25T06:00:00.000Z",
    asOfSlot: 500n,
    chain: { slot: 500n, epoch: 7n, unixTimestamp: 1n },
    rows,
    team,
  }) as Snapshot;
const storeOf = (s: Snapshot): Store => ({ current: () => s, lastError: () => null, refresh: async () => {} });
const get = async (s: Snapshot, path: string) =>
  (await (
    await createHandler(storeOf(s), { corsOrigin: "*", cluster: "devnet" })(new Request(`http://api.test${path}`))
  ).json()) as {
    campaigns?: { creator_is_team: boolean }[];
    campaign?: { creator_is_team: boolean };
  };

describe("the read API's team label", () => {
  test("a team key's paid opening is the team's against the config's team; a house opening always", () => {
    expect(rows.map((r) => toCampaign(r, [TEAM]).creator_is_team)).toEqual([true, true, false]);
    expect(rows.map((r) => toCampaign(r).creator_is_team)).toEqual([false, true, false]);
  });

  test("the list and one campaign label from the snapshot's team; an unread config labels house openings only", async () => {
    expect((await get(snap([TEAM]), "/api/v1/campaigns")).campaigns?.map((c) => c.creator_is_team)).toEqual([
      true,
      true,
      false,
    ]);
    expect((await get(snap([TEAM]), `/api/v1/campaigns/${AT(2)}`)).campaign?.creator_is_team).toBe(true);
    expect((await get(snap(null), `/api/v1/campaigns/${AT(2)}`)).campaign?.creator_is_team).toBe(false);
  });
});
