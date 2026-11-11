/**
 * Purpose: the panel's door (relay.ts) for Q4's paths, without a server: the search and "My cards" let through and
 *          nothing near them, and the search's query (its words, one board, archived) checked on its way.
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
import { describe, expect, test } from "bun:test";

import type { AdminSettings } from "../access/settings";
import { knownPath, relay, type RelayDeps } from "./relay";

const WALLET = "4Evdawm5YNEhScXzocBmmVmaHtJti4tNa85xZrKfaWHn";
const ID = "0f8c2a3e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const S: AdminSettings = {
  ...{ secret: "s".repeat(48), origin: "https://brot.markets", secure: true, basePath: "/dev0x", chain: "devnet" },
  ...{ indexer: null, bot: null, pretzel: null, vitrine: null, roles: new Map([[WALLET, "CTO"]]) },
  ledger: null,
  brioche: { url: "http://127.0.0.1:4310", token: "k".repeat(40) },
};

function deps(answer: () => Response) {
  const seen: { url: string }[] = [];
  const fetcher = (async (url: string) => {
    seen.push({ url });
    return answer();
  }) as unknown as typeof fetch;
  const d: RelayDeps = { settings: () => S, session: async () => ({ wallet: WALLET, expiresAt: 2_000_000_000 }), fetcher };
  return { d, seen };
}
const req = (path: string) => new Request(`https://brot.markets/dev0x/admin/brioche/api/${path}`);

describe("the relay's Q4 paths (search and my cards)", () => {
  test("search and me/cards pass; nothing near them does", () => {
    for (const p of ["search", "me/cards"]) expect(knownPath(p)).toBe(true);
    for (const p of ["search/x", "me/cards/1", `me/cards/${ID}`]) expect(knownPath(p)).toBe(false);
  });

  test("the search's words, board and archived pass, checked; nothing else does", async () => {
    const { d, seen } = deps(() => Response.json({ query: "", hits: [] }));
    await relay(req(`search?q=capta%C3%A7%C3%A3o%20deck&board=${ID}&archived=1&x=1`), ["search"], d);
    expect(seen[0].url).toBe(`http://127.0.0.1:4310/internal/brioche/search?q=capta%C3%A7%C3%A3o+deck&board=${ID}&archived=1`);
    await relay(req(`search?q=${"a".repeat(101)}&board=nope`), ["search"], d);
    expect(seen[1].url.endsWith("/internal/brioche/search")).toBe(true);
    await relay(req("me/cards?q=x"), ["me", "cards"], d);
    expect(seen[2].url.endsWith("/internal/brioche/me/cards")).toBe(true);
  });
});
