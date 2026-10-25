/**
 * Purpose: "opened by the team" in the indexer (Sprint 23's scaffold review), no cluster: a campaign's row decides it
 *          from its creator against the team the indexer knows at its `CampaignOpened` (the last `ConfigChanged`
 *          before it), so a team key's paid opening, recorded `Paid` on-chain since Sprint 23 (spec 1.0 §3.3, §5.1),
 *          is the team's in the row, the KPIs and the admin's wallet count, as in v1; a house opening always is; a key
 *          added to the team later relabels only the openings after it, even when an older campaign is projected again.
 * Version: 0.0.1
 * Sprint:  23 (the scaffold's review round)
 */
import { describe, expect, test } from "bun:test";

import { wallets } from "../src/admin/wallets";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { computeKpis } from "../src/kpis";
import { ADDR, CREATOR, entry, noLive, opened, scripted, SOL, teamSet, txOf, type Script } from "./fake-chain";

const TEAM = ADDR(6);
const [PAID_TEAM, HOUSE, OUTSIDE, LATER] = [ADDR(2), ADDR(4), ADDR(5), ADDR(7)];
const paid = { openingUsd: 500n, creatorShareBps: 0 };

describe("opened by the team, in the indexer", () => {
  test("a team key's paid opening is the team's, from the team known at its CampaignOpened", async () => {
    const script: Script = {
      txs: [
        txOf("a", 10, [teamSet([TEAM])]),
        txOf("b", 11, [opened(PAID_TEAM, { creator: TEAM, ...paid })]),
        txOf("c", 12, [opened(HOUSE, { creator: TEAM, creatorIsTeam: true, openingUsd: 0n, creatorShareBps: 0 })]),
        txOf("d", 13, [opened(OUTSIDE, { creator: CREATOR })]),
        // The creator joins the team after its first opening: only its later opening is the team's.
        txOf("e", 14, [teamSet([TEAM, CREATOR])]),
        txOf("f", 15, [opened(LATER, { creator: CREATOR, ...paid })]),
        txOf("g", 16, [entry(OUTSIDE, 1n, ADDR(8), 0, SOL, [SOL, 0n])]),
      ],
    };
    const store = openStore(":memory:");
    const ingest = createIngest(scripted(script).rpc, store, { readLive: noLive, pageSize: 1_000 });
    expect(await ingest.refresh()).toMatchObject({ processed: 7, gaps: [] });
    const rows = store.db
      .query("SELECT address, creator_is_team, opening_usd FROM campaigns ORDER BY address")
      .all() as { address: string; creator_is_team: number; opening_usd: string }[];
    expect(rows.map((r) => [r.address, r.creator_is_team, r.opening_usd])).toEqual([
      [PAID_TEAM, 1, "500"],
      [HOUSE, 1, "0"],
      [OUTSIDE, 0, "500"], // projected again at slot 16, after the change: still the team it knew at slot 13
      [LATER, 1, "500"],
    ]);
    const kpis = computeKpis(store, [], 1_800_000_000);
    expect([kpis.openings.total, kpis.openings.by_team]).toEqual([4, 3]);
    expect(wallets(store, 1_800_000_000)).toMatchObject({ creators: "2", creators_outside_team: "1" });
  });
});
