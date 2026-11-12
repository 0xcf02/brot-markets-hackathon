/**
 * Purpose: the live token list in the pool-average opening (Sprint 43 §7.4), pure: the read API's answer checked for
 *          its shape (one bad token refuses the whole list), turned into the search's tokens (activity summed over a
 *          token's pools, the oldest pool's age, how many share a ticker), each token that cannot be opened saying why
 *          from the program's error; Most active from the pools' recorded swaps, not a volume; a pasted pool found and
 *          handed back as itself; a failed fetch is no list. Filter: `bun test tests/ -t "live token list"`.
 * Version: 0.1.0
 * Sprint:  43 (finding a token by its ticker)
 */
import { describe, expect, test } from "bun:test";

import { fetchLiveList, liveTokens, parseLiveList, whyNot, type LiveList } from "../../app/features/token-search/live";
import { findAssets, tabCount } from "../../app/features/token-search/tabs";

const NOW = 1_800_000_000;
const DAY = 86_400;
const A = "Dz9mQ9NzkBcCsuGPFJ3r1bS4wgqKMHBPiVuniW8Mbonk";
const B = "egoS1kE1g4JuExTcvG6bB6cg5LWpACQ469uk6DTMuJq";
const C = "3vgopg7xm3EWkXfxmWPUpcf7g939hecfqg18sLuXDzVt";
const P = (n: number) => `Poo${n}`.padEnd(43, "1");
const pool = (n: number, usd: number, swaps24: number, opened: number, refusal: string | null = null) => ({
  address: P(n),
  quote: "SOL" as const,
  usd,
  opened,
  lastSwap: NOW - 60,
  swaps24,
  refusal,
});
const LIST: LiveList = {
  builtAt: NOW,
  floorUsd: 50_000,
  kindOpen: true,
  solUsd: 90,
  tokens: [
    {
      mint: A,
      ticker: "TOM",
      usd: 120_000,
      openable: true,
      pools: [pool(1, 120_000, 3, NOW - 400 * DAY), pool(2, 60_000, 4, NOW - 5 * DAY)],
    },
    { mint: C, ticker: "QUIET", usd: 70_000, openable: true, pools: [pool(4, 70_000, 0, NOW - 9 * DAY)] },
    { mint: B, ticker: "tom", usd: 20_000, openable: false, pools: [pool(3, 20_000, 40, NOW - DAY, "PoolTooShallow")] },
  ],
};

describe("live token list", () => {
  test("the answer's shape: one bad token refuses the whole list", () => {
    expect(parseLiveList(JSON.parse(JSON.stringify(LIST)))).toEqual(LIST);
    expect(parseLiveList({ ...LIST, tokens: [{ ...LIST.tokens[0], pools: [] }] })).toBeNull();
    expect(parseLiveList({ ...LIST, tokens: [{ ...LIST.tokens[0], ticker: 7 }] })).toBeNull();
    expect(parseLiveList({ ...LIST, builtAt: "now" })).toBeNull();
    expect(parseLiveList(null)).toBeNull();
  });

  test("tokens: activity summed, the oldest pool's age, a shared ticker counted, why one cannot be opened", () => {
    const [tom, quiet, other] = liveTokens(LIST);
    expect([tom!.swaps24, tom!.opened, tom!.sameTicker, tom!.why, tom!.name]).toEqual([
      7,
      NOW - 400 * DAY,
      2,
      null,
      null,
    ]);
    expect(quiet!.swaps24).toBe(0);
    expect([other!.openable, other!.why]).toEqual([false, "Under the $50K liquidity floor"]);
    expect(whyNot("PoolMintAuthorityLive", 50_000)).toBe("Its mint can still print or freeze the token");
    expect(whyNot("SomethingNew", 50_000)).toBe("Can't be opened");
    expect(whyNot(null, 50_000)).toBeNull();
  });

  test("Most active from recorded swaps, most first; a token with none is not in it", () => {
    const tokens = liveTokens(LIST);
    const found = findAssets(tokens, [], "trending", "", NOW);
    expect(found.hits.map((a) => (a.type === "pool" ? a.mint : ""))).toEqual([A]);
    expect(tabCount(tokens, "trending", NOW)).toBe(1);
    expect(tabCount(tokens, "new", NOW)).toBe(1); // C; A by its oldest pool is not new, B cannot be opened
  });

  test("a ticker finds both tokens, the openable one listed and the other apart; a pasted pool is itself", () => {
    const tokens = liveTokens(LIST);
    const text = findAssets(tokens, [], "all", "tom", NOW);
    expect(text.hits.map((a) => (a.type === "pool" ? a.mint : ""))).toEqual([A]);
    expect(text.shallow.map((t) => t.mint)).toEqual([B]);
    expect(findAssets(tokens, [], "all", P(2), NOW).pool).toBe(P(2));
  });

  test("a failed or malformed answer is no list, never an error", async () => {
    const ok = (body: unknown) => (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch;
    expect(await fetchLiveList("https://api.example", ok(LIST))).toEqual(LIST);
    expect(await fetchLiveList("https://api.example", ok({ tokens: 1 }))).toBeNull();
    const down = (async () => new Response("", { status: 503 })) as unknown as typeof fetch;
    expect(await fetchLiveList("https://api.example", down)).toBeNull();
    const broken = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(await fetchLiveList("https://api.example", broken)).toBeNull();
  });
});
