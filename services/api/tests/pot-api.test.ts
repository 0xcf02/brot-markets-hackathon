/**
 * Purpose: the read API and a pot (Sprint 50, lane qs; QUESTION-FORMATS-SPEC 1.0.5 sections 7.6 and 9), no cluster: the four
 *          pot routes are the indexer's and the API forwards each with its path and query unchanged (and no look-alike);
 *          a pot's ranking point reaches `/api/v1/leaderboard` from the program's events, by the function the indexer's
 *          `points` table calls, beside a campaign's; a house pot, a hedge and a one-sided pot score nothing; and the
 *          history keeps the three events a pot's point reads.
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { Origin, PotSettleMode, Side, type DecodedEvent } from "@brot/sdk/read";

import { createIndexerProxy, isIndexerRoute } from "../src/indexer-proxy";
import { createHandler } from "../src/routes";
import { createStore } from "../src/store";
import { ADDR, call, entry, EVENTS, history, WALLET } from "./board-kit";

const POT = ADDR(2);
const [OPENER, WIN, HEDGE, LOSER] = [WALLET(5), WALLET(6), WALLET(7), WALLET(8)];

const at = (name: string, n: number, data: Record<string, unknown>) =>
  ({
    name,
    discriminator: 0,
    data: { pot: POT, seq: BigInt(n), ...data },
    key: { signature: `p${n}`, ixIndex: 0, innerIndex: 0 },
    slot: BigInt(100 + n),
    blockTime: null,
  }) as unknown as DecodedEvent;
const opened = (n: number, origin = Origin.Paid) => at("PotOpened", n, { origin, opener: OPENER, answerCount: 4 });
const joined = (n: number, baker: string, answer: number) => at("PotJoined", n, { baker, answer, amount: 5n });
const finalized = (n: number, mode: PotSettleMode, winners: number) =>
  at("PotFinalized", n, { settleMode: mode, winners });

const pointsOf = async (events: DecodedEvent[]) => {
  const rows = (await call(history([...EVENTS, ...events]), "/api/v1/leaderboard")).body.rows as {
    wallet: string;
    points: number;
    rank: number | null;
  }[];
  return new Map(rows.map((r) => [r.wallet, r]));
};

describe("the ranking point of a pot, on the leaderboard", () => {
  test("a wallet wholly on the winners scores beside its campaign points; a hedge and the loser do not", async () => {
    const rows = await pointsOf([
      opened(0),
      joined(1, WIN, 1),
      joined(2, HEDGE, 1),
      joined(3, HEDGE, 0),
      joined(4, LOSER, 0),
      finalized(5, PotSettleMode.Split, 0b10),
    ]);
    expect(rows.get(WIN)?.points).toBe(1);
    expect(rows.get(HEDGE)).toMatchObject({ points: 0, rank: null });
    expect(rows.get(LOSER)).toMatchObject({ points: 0, rank: null });
    expect(rows.has(OPENER)).toBe(false); // it entered nothing
  });

  test("it adds to the same wallet's campaign points, and a house, one-sided or void pot scores nothing", async () => {
    // WALLET(2) already scores on a campaign in EVENTS (it entered the NO side of the paid one).
    const base = await pointsOf([]);
    const scored = base.get(WALLET(2))?.points ?? 0;
    const more = await pointsOf([opened(0), joined(1, WALLET(2), 1), finalized(2, PotSettleMode.Split, 0b10)]);
    expect(more.get(WALLET(2))?.points).toBe(scored + 1);
    const none = [
      [opened(0, Origin.House), joined(1, WIN, 1), finalized(2, PotSettleMode.Split, 0b10)],
      [opened(0), joined(1, WIN, 1), finalized(2, PotSettleMode.OneSided, 0b10)],
      [opened(0), joined(1, WIN, 1), finalized(2, PotSettleMode.Refund, 0)],
    ];
    for (const events of none) expect((await pointsOf(events)).get(WIN)?.points ?? 0).toBe(0);
    expect(entry(ADDR(1), WIN, Side.Yes, 1).name).toBe("EntryAdded"); // the kit's own events stay as they were
  });
});

const seen: string[] = [];
const indexer = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: (request) => {
    const url = new URL(request.url);
    seen.push(`${url.pathname}${url.search}`);
    return new Response(JSON.stringify({ as_of_slot: "9", chain_time: null, items: [] }), {
      headers: { "content-type": "application/json", "cache-control": "public, max-age=0, s-maxage=5" },
    });
  },
});
afterAll(() => indexer.stop(true));

const SIGNATURE = "5".repeat(88);
const WIN_KEY = `${SIGNATURE}.0.1`;
const CORS = "https://v5.brot.markets";
const handler = (base: string | null) =>
  createHandler(createStore({} as never), { corsOrigin: CORS, cluster: "devnet", indexer: createIndexerProxy(base) });

describe("the read API forwards a pot's four routes", () => {
  test("only the exact paths are indexer routes", () => {
    for (const path of [
      "/api/v1/pots",
      `/api/v1/pots/${POT}`,
      `/api/v1/wallets/${WIN}/pot-entries`,
      `/api/v1/pot-wins/${WIN_KEY}`,
    ])
      expect(isIndexerRoute(path)).toBe(path.length > 0 && !path.includes("undefined"));
    for (const path of [
      "/api/v1/pots/",
      "/api/v1/pots/short",
      `/api/v1/pots/${POT}/cake`,
      `/api/v1/wallets/${POT}/pot-entry`,
      "/api/v1/pot-wins/abc",
      `/api/v1/pot-wins/${SIGNATURE}`,
    ])
      expect(isIndexerRoute(path)).toBe(false);
  });

  test("a request reaches the indexer with its query unchanged and comes back with the API's CORS", async () => {
    const h = handler(`http://127.0.0.1:${indexer.port}`);
    for (const path of [
      `/api/v1/pots?closed=true&limit=5`,
      `/api/v1/pots/${POT}?opening=2`,
      `/api/v1/pot-wins/${WIN_KEY}`,
    ]) {
      const answer = await h(new Request(`http://127.0.0.1:4220${path}`));
      expect(answer.status).toBe(200);
      expect(answer.headers.get("access-control-allow-origin")).toBe(CORS);
    }
    expect(seen).toEqual([
      `/api/v1/pots?closed=true&limit=5`,
      `/api/v1/pots/${POT}?opening=2`,
      `/api/v1/pot-wins/${WIN_KEY}`,
    ]);
  });

  test("with the forwarding off it is a 503 in the API's error shape, never an empty list", async () => {
    const answer = await handler(null)(new Request("http://127.0.0.1:4220/api/v1/pots"));
    expect([answer.status, ((await answer.json()) as { error: { code: string } }).error.code]).toEqual([
      503,
      "indexer_unavailable",
    ]);
  });
});
