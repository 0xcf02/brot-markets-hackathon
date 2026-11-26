/**
 * Purpose: the read API in USDC (Sprint 37, lane s37a; Sprint 29's open item 1), no cluster: a USDC campaign's account
 *          says `currency: "Usdc"` (its amounts are token units), and the indexer's two new public routes, an opening's
 *          token payouts and a wallet's escrows, are forwarded as the others are (the API only adds, TP §6), while the
 *          keeper's list of every escrow owed (`/api/v1/escrows`) stays on the indexer's loopback.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a)
 */
import { describe, expect, test } from "bun:test";
import { Currency, type Campaign } from "@brot/sdk/read";

import { v5Fields } from "../src/dto-v5";
import { INDEXER_ROUTES, isIndexerRoute } from "../src/indexer-proxy";
import { ZERO_CAMPAIGN } from "./campaign-kit";

const C = "Vote111111111111111111111111111111111111111";
const W = "Stake11111111111111111111111111111111111111";

describe("the read API in USDC", () => {
  test("a USDC campaign names its currency; a SOL one stays Sol", () => {
    expect(v5Fields({ ...ZERO_CAMPAIGN, currency: Currency.Usdc } as Campaign, []).currency).toBe("Usdc");
    expect(v5Fields(ZERO_CAMPAIGN as Campaign, []).currency).toBe("Sol");
  });

  test("an opening's payouts and a wallet's escrows are forwarded; the escrows owed are not; the old routes stay", () => {
    expect(isIndexerRoute(`/api/v1/campaigns/${C}/payouts`)).toBe(true);
    expect(isIndexerRoute(`/api/v1/wallets/${W}/escrows`)).toBe(true);
    expect(isIndexerRoute("/api/v1/escrows")).toBe(false);
    expect(isIndexerRoute(`/api/v1/wallets/not-an-address/escrows`)).toBe(false);
    for (const path of ["/api/v1/activity", `/api/v1/wallets/${W}/entries`, `/api/v1/campaigns/${C}/chance`])
      expect(isIndexerRoute(path)).toBe(true);
    // 2026-11-13: a price account's recorded updates, for the site's live chart.
    expect(isIndexerRoute(`/api/v1/feeds/${C}/history`)).toBe(true);
    expect(isIndexerRoute("/api/v1/feeds/not-an-address/history")).toBe(false);
    // 2026-11-12: the closed campaigns, exactly this path.
    expect(isIndexerRoute("/api/v1/closed-campaigns")).toBe(true);
    expect(isIndexerRoute("/api/v1/closed-campaigns/extra")).toBe(false);
    // 2026-11-16: one shared win (shared-win-api.test.ts checks its shape).
    // Sprint 50: a pot's four routes (pot-api.test.ts).
    expect(INDEXER_ROUTES.length).toBe(13);
  });
});
