/**
 * Purpose: the read API's leaderboard and the indexer's `points` table agree on every pot (Sprint 51, lane qs, carried from
 *          Sprint 50's open items; QUESTION-FORMATS-SPEC 1.0.5 section 7.9 rule 6, "a house demonstration earns no point
 *          anywhere"). The indexer's `/api/v1/pot-openings` route serves each opening's two facts (`house_demo`,
 *          `opener_controls`); the API's `createPotOpenings` reads it, and the board scores a pot with that context. Each
 *          case is the same pot on the indexer's fake chain, scored both ways: a paid pot, a demonstration (an operator
 *          key), a keyless house pot and a house pot whose opening is not kept, and an opener on a pot it can move. Also the
 *          route (paged, additive, not public) and the client (a failed read keeps the last context and names only the
 *          error; an item that does not read fails the whole read; before a first read the older rule stands).
 *          Filter: `bun test services/api/tests/pot-openings.test.ts`.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Format, PotSettleMode, SubjectSource, type PotAsk } from "@brot/sdk/read";

import { isIndexerRoute } from "../src/indexer-proxy";
import { createPotOpenings } from "../src/pot-openings";
import { createHandler } from "../src/routes";
import { potOpeningsAnswer } from "../../indexer/src/api/pot-openings";
import { handle } from "../../indexer/src/api/routes";
import { chainEvents } from "../../indexer/src/points";
import { potContext } from "../../indexer/src/pot-context";
import { potPointsRows, withPotPoints } from "../../indexer/src/pot-points";
import { indexed } from "../../indexer/tests/cake-born";
import * as P from "../../indexer/tests/pot-chain";
import { CAKE, life, T } from "../../indexer/tests/pot-life";
import { ADDR } from "../../indexer/tests/fake-chain";
import { history, SNAP } from "./board-kit";

type Store = Awaited<ReturnType<typeof indexed>>;

/** The indexer's route as the API's client reads it: through the real route function, no network. */
const viaRoute = (store: Store): typeof fetch =>
  (async (url: string) => {
    const u = new URL(url);
    return Response.json(potOpeningsAnswer(store, new Map(u.searchParams)));
  }) as never;

const boards = async (store: Store, pots?: ReturnType<typeof createPotOpenings>) => {
  const events = chainEvents(store);
  const handler = createHandler(
    { current: () => SNAP, lastError: () => null, refresh: async () => {} },
    { corsOrigin: "*", cluster: "devnet", history: history([...events]), potOpenings: pots },
  );
  const rows = ((await (await handler(new Request("http://api.test/api/v1/leaderboard"))).json()) as any).rows as {
    wallet: string;
    points: number;
  }[];
  const api = new Map(rows.map((r) => [r.wallet, r.points]));
  const table = withPotPoints([], potPointsRows(events, potContext(store)));
  return { api, indexer: new Map(table.map((r) => [r.wallet, r.points])) };
};
const read = async (store: Store) => {
  const pots = createPotOpenings("http://indexer.test", { fetch: viaRoute(store) });
  await pots.refresh();
  return pots;
};

describe("the leaderboard and the points table agree on every pot", () => {
  test("a paid pot, a demonstration, a keyless house pot and one whose opening is not kept", async () => {
    const keyless = life();
    keyless[0] = P.opening(P.askF4, CAKE, { house: true });
    const maybe = life();
    maybe[0] = P.opening(P.askF4, CAKE, { house: true, kept: false });
    const cases: [string, ReturnType<typeof life>, number][] = [
      ["paid", life(), 1],
      ["a demonstration", life("closed", true), 0],
      ["a keyless house pot", keyless, 1],
      ["a house pot with no opening kept", maybe, 0],
    ];
    for (const [name, txs, points] of cases) {
      const store = await indexed(txs);
      const { api, indexer } = await boards(store, await read(store));
      expect([name, api.get(T.A) ?? 0, indexer.get(T.A) ?? 0]).toEqual([name, points, points]);
      expect([name, [...api]]).toEqual([name, [...indexer]]); // the whole table, wallet by wallet
    }
  });

  test("before a first good read the older rule stands: a paid pot scores, a house pot is a maybe", async () => {
    const store = await indexed(life("closed", true));
    const unread = createPotOpenings("http://indexer.test", {
      fetch: (async () => new Response("no", { status: 503 })) as never,
    });
    await unread.refresh();
    expect([unread.current(), unread.lastError()]).toEqual([null, "IndexerStatus"]);
    expect((await boards(store, unread)).api.get(T.A) ?? 0).toBe(0);
    const paid = await indexed(life());
    expect((await boards(paid, unread)).api.get(T.A)).toBe(1);
  });

  test("the opener's rule is the indexer's: a price scores for its opener, a curve does not", async () => {
    const txs = life();
    txs.splice(5, 0, P.landed("0", 14, [P.joined(100n, P.OPENER, 1, P.SOL / 4n)], [P.POT, CAKE]));
    const store = await indexed(txs);
    const { api, indexer } = await boards(store, await read(store));
    expect([api.get(P.OPENER), indexer.get(P.OPENER)]).toEqual([1, 1]);
    // Five curves: whoever pays the rest of a curve completes it, so the opener on the winner scores nothing, here too.
    const curves = [6, 7, 8, 9, 5].map((n) => ADDR(n));
    const ask = {
      ...{ format: Format.MultipleChoice, answerCount: 6, deadlineAt: P.DEADLINE },
      subjects: curves.map((account) => ({ source: SubjectSource.DbcGraduation, account: account as never })),
    } as PotAsk;
    const moved = await indexed([
      P.opening(ask, CAKE, { extra: curves }),
      P.landed("b", 11, [P.joined(1n, P.OPENER, 1, P.SOL)], [P.POT, CAKE]),
      P.landed("c", 12, [P.joined(2n, T.A, 1, P.SOL)], [P.POT, CAKE]),
      P.landed("d", 13, [P.finalized(3n, PotSettleMode.Split, 0b10)], [P.POT, CAKE]),
    ]);
    const both = await boards(moved, await read(moved));
    expect([both.api.get(P.OPENER), both.api.get(T.A)]).toEqual([0, 1]);
    expect([...both.api]).toEqual([...both.indexer]);
  });

  test("the client keeps the last good context when a read fails, and names only the error", async () => {
    const store = await indexed(life());
    let fail = false;
    const inner = viaRoute(store);
    const pots = createPotOpenings("http://indexer.test", {
      fetch: ((url: string) => (fail ? Promise.reject(new Error("boom http://secret.local")) : inner(url))) as never,
    });
    await pots.refresh();
    const [before, version] = [pots.current(), pots.version()];
    expect(before?.demo?.(P.POT, 1)).toBe(false);
    fail = true;
    await pots.refresh();
    expect([pots.current(), pots.version(), pots.lastError()]).toEqual([before, version, "Error"]);
    fail = false;
    await pots.refresh();
    expect([pots.version(), pots.lastError()]).toEqual([version, null]); // the same facts: no new version
  });

  test("an item that does not read fails the whole read; the forwarding off reads nothing", async () => {
    const bad = (item: unknown) =>
      createPotOpenings("http://indexer.test", {
        fetch: (async () => Response.json({ total: 1, items: [item] })) as never,
      });
    for (const item of [
      { pot: "p", opening: "1", house_demo: false, opener_controls: false },
      { pot: "p", opening: 1, house_demo: "no", opener_controls: false },
      { pot: "p", opening: 1, house_demo: null, opener_controls: 0 },
    ]) {
      const pots = bad(item);
      await pots.refresh();
      expect([pots.current(), pots.lastError()]).toEqual([null, "TypeError"]);
    }
    const off = createPotOpenings(null);
    await off.refresh();
    expect([off.current(), off.lastError()]).toEqual([null, "IndexerOff"]);
  });
});

describe("the indexer's pot-openings route", () => {
  const call = (store: Store, path: string) =>
    handle(store, new Request(`http://indexer.test${path}`), { corsOrigin: "*" });

  test("every opening, in (pot, opening) order, paged, with the two facts and nothing about a wallet", async () => {
    const second = [
      P.opening(P.askF4, CAKE, { sig: "A", slot: 60 }),
      P.landed("B", 61, [P.joined(1n, T.A, 1, P.SOL)], [P.POT, CAKE]),
    ];
    const store = await indexed([...life(), ...second]); // the same address opened twice: two openings
    const answer = (await (await call(store, "/api/v1/pot-openings")).json()) as any;
    expect(answer.items.map((i: any) => [i.opening, i.house_demo, i.opener_controls])).toEqual([
      [1, false, false],
      [2, false, false],
    ]);
    expect(Object.keys(answer.items[0]).sort()).toEqual(["house_demo", "opener_controls", "opening", "pot"]);
    const page = (await (await call(store, "/api/v1/pot-openings?limit=1&offset=0")).json()) as any;
    expect([page.items.length, page.total, page.limit, page.offset]).toEqual([1, answer.total, 1, 0]);
    expect((await call(store, "/api/v1/pot-openings?limit=0")).status).toBe(400);
    expect((await call(store, "/api/v1/pot-openings?x=1")).status).toBe(400);
  });

  test("an older file without the pots' tables answers an empty page, and the API never forwards the route", async () => {
    const store = await indexed(life());
    store.db.run("DROP TABLE pots");
    expect(((await (await call(store, "/api/v1/pot-openings")).json()) as any).items).toEqual([]);
    expect(isIndexerRoute("/api/v1/pot-openings")).toBe(false);
  });
});
