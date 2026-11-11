/**
 * Purpose: the indexer's read routes on the v5 events (Sprint 31), each answer checked against its schema in
 *          @brot/sdk/schemas: a campaign's activity carries each entry's v5 flags (sponsor, seeder, voucher, Turbo,
 *          house) and the sponsor's settlement, never a USD value; the openings route gives each opening's team label
 *          as decided at its `CampaignOpened`, filtered by `closed`, paged, and refuses a bad parameter.
 * Version: 0.0.1
 * Sprint:  31 (indexer v3 and the API DTOs)
 */
import { describe, expect, test } from "bun:test";
import { CampaignActivitySchema, OpeningsSchema } from "@brot/sdk/schemas";

import { handle } from "../src/api/routes";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { ADDR, closed, CREATOR, noLive, scripted, SOL, teamSet, txOf } from "./fake-chain";
import * as V from "./fake-chain-v5";

const [C1, C2, C3, TEAM, BAKER] = [ADDR(2), ADDR(4), ADDR(5), ADDR(6), ADDR(7)];

async function store() {
  const s = openStore(":memory:");
  const txs = [
    txOf("a", 10, [teamSet([TEAM])]),
    txOf("b", 11, [V.openedV5(C1, { creator: TEAM })]),
    txOf("c", 12, [V.prizeAdded(C1, 1n, BAKER, false, SOL, SOL / 5n, 1)]),
    txOf("d", 13, [V.join(C1, 2n, BAKER, 0, SOL, [SOL, 0n], { flags: V.JOIN_FLAGS.turbo, turbo: SOL / 20n, usd: 9n })]),
    txOf("e", 14, [V.openedV5(C2, { id: 8n, creator: CREATOR })]),
    txOf("f", 15, [teamSet([TEAM, CREATOR])]),
    txOf("g", 16, [V.openedV5(C3, { id: 9n, creator: CREATOR }), closed(C2, 1n)]),
  ];
  expect(await createIngest(scripted({ txs }).rpc, s, { readLive: noLive }).refresh()).toMatchObject({ gaps: [] });
  return s;
}

const get = async (s: ReturnType<typeof openStore>, path: string) => {
  const response = handle(s, new Request(`http://127.0.0.1:4241${path}`), { corsOrigin: "*" });
  return { status: response.status, body: await response.json() };
};

describe("the indexer's routes on v5", () => {
  test("a campaign's activity: the entry's flags, the Turbo, and no USD value", async () => {
    const s = await store();
    const { status, body } = await get(s, `/api/v1/campaigns/${C1}/activity`);
    expect(status).toBe(200);
    const activity = CampaignActivitySchema.parse(body);
    const entry = activity.items.find((i) => i.type === "entry")!;
    expect(entry).toMatchObject({ is_sponsor: true, is_turbo: true, turbo_amount: "50000000", is_house: false });
    expect(JSON.stringify(body)).not.toContain("usd");
  });

  test("the openings: the team label at each opening, the closed filter, the page and a refusal", async () => {
    const s = await store();
    const all = OpeningsSchema.parse((await get(s, "/api/v1/openings")).body);
    const label = Object.fromEntries(all.items.map((i) => [i.campaign, [i.creator_is_team, i.closed]]));
    // C2 opened before its creator joined the team: never relabelled; C3 after.
    expect(label).toEqual({ [C1]: [true, false], [C2]: [false, true], [C3]: [true, false] });
    const live = OpeningsSchema.parse((await get(s, "/api/v1/openings?closed=false&limit=1")).body);
    expect([live.total, live.items.length, live.limit]).toEqual([2, 1, 1]);
    expect((await get(s, "/api/v1/openings?closed=maybe")).status).toBe(400);
    expect((await get(s, "/api/v1/openings?wallet=x")).status).toBe(400);
  });
});
