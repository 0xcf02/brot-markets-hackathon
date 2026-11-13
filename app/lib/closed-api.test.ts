/**
 * Purpose: the site's client for the closed campaigns (2026-11-12), against a fake fetch: the query it sends (only what
 *          is given), the shared schema checking the answer (a drifted shape is an error, never half a list), the API's
 *          own refusal code kept, an unreachable API named, and the pages read in order up to the bound.
 * Version: 0.1.0
 * Sprint:  10 (site: campaign list); the closed campaigns' history
 */
import { describe, expect, test } from "bun:test";

import { ISLAND_FIRST, ISLAND_SECOND } from "../features/campaigns/closed-fixtures";
import { ApiError } from "./api-client";
import { CLOSED_PAGES_MAX, listClosedCampaigns, loadAllClosed } from "./closed-api";

const page = (items: unknown[], over: Record<string, unknown> = {}) => ({
  ...{ as_of_slot: "9", chain_time: "1794498410", total: items.length, offset: 0, limit: 100, items },
  ...over,
});
const answer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("the closed campaigns' client", () => {
  test("it asks only for what it is given and returns the checked page", async () => {
    const seen: string[] = [];
    const fetch = async (url: string) => (seen.push(url), answer(page([ISLAND_SECOND])));
    const got = await listClosedCampaigns(
      { campaign: ISLAND_SECOND.campaign, limit: 100 },
      { base: "http://api/", fetch },
    );
    expect(seen).toEqual([`http://api/api/v1/closed-campaigns?campaign=${ISLAND_SECOND.campaign}&limit=100`]);
    expect(got.items[0]).toEqual(ISLAND_SECOND);
    await listClosedCampaigns({}, { base: "http://api", fetch });
    expect(seen[1]).toBe("http://api/api/v1/closed-campaigns");
  });

  test("a shape the schema refuses is an error, not an empty list", async () => {
    const drifted = { ...ISLAND_FIRST, outcome: "Maybe" };
    await expect(
      listClosedCampaigns({}, { base: "http://api", fetch: async () => answer(page([drifted])) }),
    ).rejects.toThrow();
  });

  test("the API's refusal keeps its code; an API that does not answer is named", async () => {
    const refused = answer({ error: { code: "unknown_parameter", message: "Unknown query parameter: x" } }, 400);
    const bad = await listClosedCampaigns({}, { base: "http://api", fetch: async () => refused }).catch((e) => e);
    expect(bad).toBeInstanceOf(ApiError);
    expect([bad.code, bad.status]).toEqual(["unknown_parameter", 400]);
    const down = await listClosedCampaigns(
      {},
      { base: "http://api", fetch: async () => Promise.reject(new Error("x")) },
    ).catch((e) => e);
    expect([down.code, down.status]).toEqual(["unreachable", 0]);
    const unavailable = answer({ error: { code: "indexer_unavailable", message: "no" } }, 503);
    expect(
      (await listClosedCampaigns({}, { base: "http://api", fetch: async () => unavailable }).catch((e) => e)).code,
    ).toBe("indexer_unavailable");
  });

  test("it reads every page in order, and says when the bound cut it short", async () => {
    const many = Array.from({ length: 230 }, (_, i) => ({ ...ISLAND_FIRST, opening: i + 1 }));
    const fetch = async (url: string) => {
      const offset = Number(new URL(url).searchParams.get("offset"));
      return answer(page(many.slice(offset, offset + 100), { total: 230, offset }));
    };
    const all = await loadAllClosed({ base: "http://api", fetch });
    expect([all.items.length, all.items[229]?.opening, all.complete, all.asOfSlot]).toEqual([230, 230, true, "9"]);
    const tall = await loadAllClosed({
      base: "http://api",
      fetch: async (url) => {
        const offset = Number(new URL(url).searchParams.get("offset"));
        return answer(page(many.slice(0, 100), { total: 100 * (CLOSED_PAGES_MAX + 5), offset }));
      },
    });
    expect([tall.items.length, tall.complete]).toEqual([100 * CLOSED_PAGES_MAX, false]);
  });
});
