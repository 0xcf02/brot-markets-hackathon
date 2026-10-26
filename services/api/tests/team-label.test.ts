/**
 * Purpose: the read API's `creator_is_team` (Sprint 23's scaffold review; Sprint 31, carried from its review), no
 *          cluster: a campaign's label is the indexer's, decided against the team in use at its `CampaignOpened`, read
 *          from the indexer's openings route and matched by address, id and opening time, so a key added to the team
 *          later relabels nothing the indexer labelled. While the indexer has no word on an opening (not read yet, a
 *          reused address, the indexer off or failing), a house opening or a creator in the config's team now is the
 *          team's (`current_team`, the fix round), and with no config read only a house opening (`origin`). Through the
 *          list and the one-campaign routes, and health's error name.
 * Version: 0.2.0 (the fix round: the current team while the indexer lags; Sprint 31: the indexer's label)
 * Sprint:  23 (the scaffold's review round); 31 (the API DTOs)
 */
import { describe, expect, test } from "bun:test";
import { Origin, Outcome, ReaderKind, Status, type Campaign } from "@brot/sdk/read";
import { OpeningsSchema } from "@brot/sdk/schemas";

import { toCampaign } from "../src/dto";
import { createHandler } from "../src/routes";
import type { Snapshot } from "../src/snapshot";
import type { Store } from "../src/store";
import { createTeamLabels } from "../src/team-labels";
import { ZERO_CAMPAIGN } from "./campaign-kit";

const AT = (c: string | number) => `${"1".repeat(31)}${c}`;
const [TEAM, OUTSIDE] = [AT("T"), AT("C")];
const campaign = (id: number, creator: string, origin: number): Campaign =>
  ({
    ...ZERO_CAMPAIGN,
    ...{ id: BigInt(id), kind: ReaderKind.PriceTouch, status: Status.Open, outcome: Outcome.Unresolved, direction: 0 },
    ...{ creator, origin, poolYes: 0n, poolNo: 0n, prizeLamports: 4_500_000_000n, entriesCloseAt: 1_800_000_100n },
    ...{ deadlineAt: 1_800_500_000n, resolvedAt: 0n, target: 1n, metricAccount: AT(9), feedId: new Uint8Array(32) },
    ...{ priceExponent: -8, opensAt: 1_799_000_000n + BigInt(id), entriesOpen: 0, feeBps: 1_000, oneSidedFeeBps: 100 },
    creatorShareBps: origin === Origin.House || creator === TEAM ? 0 : 100,
  }) as unknown as Campaign;
const view = { state: "Open", closedBecause: null, contested: false, reviewEndsAt: null, windowEnded: false };
const rows = [
  campaign(1, TEAM, Origin.Paid), // a team key's paid opening
  campaign(2, TEAM, Origin.House), // a team key's free opening
  campaign(3, OUTSIDE, Origin.Paid), // its creator joined the team after it opened
].map((c, i) => ({ address: AT(i + 2), campaign: c, view }) as unknown as Snapshot["rows"][0]);
const snap = {
  takenAt: "2026-10-25T06:00:00.000Z",
  asOfSlot: 500n,
  chain: { slot: 500n, epoch: 7n, unixTimestamp: 1n },
  rows,
} as Snapshot;
const storeOf = (s: Snapshot): Store => ({ current: () => s, lastError: () => null, refresh: async () => {} });

/** The indexer's openings route over `items` (address, id and team label), as its schema shapes it. */
const indexer = (items: [string, number, boolean][], status = 200) =>
  (async () =>
    new Response(
      JSON.stringify(
        OpeningsSchema.parse({
          ...{ as_of_slot: "500", chain_time: "1", total: items.length, offset: 0, limit: 1_000 },
          items: items.map(([campaign, id, team]) => ({
            ...{ campaign, opening: 1, id: String(id), opens_at: String(1_799_000_000 + id), creator: TEAM },
            ...{ creator_is_team: team, origin: "Paid", closed: false },
          })),
        }),
      ),
      { status },
    )) as unknown as typeof fetch;

async function served(fetchImpl: typeof fetch | null) {
  const labels = createTeamLabels(fetchImpl ? "http://127.0.0.1:4241" : null, { fetch: fetchImpl ?? fetch });
  await labels.refresh();
  const handle = createHandler(storeOf(snap), { corsOrigin: "*", cluster: "devnet", labels });
  const get = async (path: string) => (await handle(new Request(`http://api.test${path}`))).json();
  return { labels, get };
}

describe("the read API's team label", () => {
  test("without the indexer's word only a house opening is the team's, from its origin", () => {
    expect(rows.map((r) => toCampaign(r).creator_is_team)).toEqual([false, true, false]);
    expect(rows.map((r) => toCampaign(r).creator_is_team_from)).toEqual(["origin", "origin", "origin"]);
    expect(rows.map((r) => toCampaign(r, { teamLabel: true }).creator_is_team)).toEqual([true, true, true]);
  });

  test("while the indexer lags, the config's team now: a team key's paid opening is the team's at once", async () => {
    const lagging = rows.map((r) => toCampaign(r, { team: [TEAM] }));
    expect(lagging.map((c) => [c.creator_is_team, c.creator_is_team_from])).toEqual([
      [true, "current_team"],
      [true, "current_team"],
      [false, "current_team"],
    ]);
    const { labels } = await served(indexer([[AT(4), 3, false]]));
    const handle = createHandler(storeOf({ ...snap, team: [TEAM, OUTSIDE] } as unknown as Snapshot), {
      corsOrigin: "*",
      cluster: "devnet",
      labels,
    });
    const list = (await (await handle(new Request("http://api.test/api/v1/campaigns"))).json()) as {
      campaigns: { creator_is_team: boolean; creator_is_team_from: string }[];
    };
    expect(list.campaigns.map((c) => [c.creator_is_team, c.creator_is_team_from])).toEqual([
      [true, "current_team"],
      [true, "current_team"],
      [false, "indexer"], // the indexer's word stands: OUTSIDE joined the team after it opened
    ]);
  });

  test("the list and one campaign take the indexer's label at the opening; the current team is never read", async () => {
    // The indexer labels campaign 1 the team's and 3 not, as their CampaignOpened saw the team.
    const { get } = await served(
      indexer([
        [AT(2), 1, true],
        [AT(4), 3, false],
      ]),
    );
    const list = (await get("/api/v1/campaigns")) as {
      campaigns: { creator_is_team: boolean; creator_is_team_from: string }[];
    };
    expect(list.campaigns.map((c) => [c.creator_is_team, c.creator_is_team_from])).toEqual([
      [true, "indexer"],
      [true, "origin"], // the indexer has no row for it yet: its origin, House
      [false, "indexer"],
    ]);
    const one = (await get(`/api/v1/campaigns/${AT(2)}`)) as { campaign: { creator_is_team: boolean } };
    expect(one.campaign.creator_is_team).toBe(true);
  });

  test("an opening matched by its id and opening time: a reused address keeps no old label", async () => {
    const { get } = await served(indexer([[AT(2), 99, true]]));
    const one = (await get(`/api/v1/campaigns/${AT(2)}`)) as {
      campaign: { creator_is_team: boolean; creator_is_team_from: string };
    };
    expect([one.campaign.creator_is_team, one.campaign.creator_is_team_from]).toEqual([false, "origin"]);
  });

  test("a failing or absent indexer keeps the last labels and says so by name in health", async () => {
    const failing = await served(indexer([], 503));
    expect(failing.labels.lastError()).toBe("IndexerStatus");
    expect(((await failing.get("/api/v1/health")) as { team_labels_error: string }).team_labels_error).toBe(
      "IndexerStatus",
    );
    const off = await served(null);
    expect(off.labels.lastError()).toBe("IndexerOff");
  });
});
