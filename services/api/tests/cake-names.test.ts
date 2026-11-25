/**
 * Purpose: a live kind 19 campaign's `cake` on the read API (Sprint 49, lane qs; src/cake-names.ts, team-labels.ts,
 *          campaign-of.ts, dto.ts), with no cluster: the real indexer's openings route over its fake chain is the
 *          API's source, read in the one request the team labels already make; the list, one campaign and the keyed
 *          API's campaigns carry the indexer's `cake` unchanged (a duel; an over/under with its line and epochs; an
 *          unverified content's nulls); another kind, an opening the indexer does not have, a reused address (another
 *          id) and an absent indexer carry `null`; a failing indexer keeps the last names; and the check rebuilds the
 *          object from known fields only and gives `null` for anything it does not know.
 * Version: 0.1.0
 * Sprint:  49 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Origin, Outcome, ReaderKind, Status, SubjectSource, type Campaign, type RpcTransaction } from "@brot/sdk/read";

import { handle as indexerHandle } from "../../indexer/src/api/routes";
import { born, C, C0, CAKE, duel, f2, indexed, POOL_A, type Born } from "../../indexer/tests/cake-born";
import * as K from "../../indexer/tests/cake-chain";
import { ADDR, opened, txOf } from "../../indexer/tests/fake-chain";
import { parseCakeNames } from "../src/cake-names";
import { keyedRead } from "../src/keyed/reads";
import { createHandler } from "../src/routes";
import type { Snapshot } from "../src/snapshot";
import type { Store } from "../src/store";
import { createTeamLabels } from "../src/team-labels";
import { ZERO_CAMPAIGN } from "./campaign-kit";

/** A live campaign as the snapshot holds it, matching the fake chain's opening (id 7, opened at `K.OPENS`). */
const row = (address: string, kind: ReaderKind, metric: string, id = 7n) =>
  ({
    address,
    campaign: {
      ...ZERO_CAMPAIGN,
      ...{ id, kind, status: Status.Open, outcome: Outcome.Unresolved, creator: ADDR(3), origin: Origin.Paid },
      ...{ metricAccount: metric, opensAt: K.OPENS, deadlineAt: K.DEADLINE, entriesCloseAt: K.DEADLINE - 60n },
    } as unknown as Campaign,
    view: { state: "Open", closedBecause: null, contested: false, reviewEndsAt: null, windowEnded: false },
  }) as unknown as Snapshot["rows"][0];
const snapOf = (rows: Snapshot["rows"]) =>
  ({ takenAt: "t", asOfSlot: 30n, chain: { slot: 30n, epoch: 1n, unixTimestamp: 1_800_000_030n }, rows }) as Snapshot;
const storeOf = (s: Snapshot): Store => ({ current: () => s, lastError: () => null, refresh: async () => {} });
const SNAP = snapOf([row(C, ReaderKind.CakeAnswer, CAKE), row(C0, ReaderKind.PriceTouch, ADDR(9))]);

type Cake = Record<string, any> | null;
type Served = { campaigns: { address: string; kind: string; cake: Cake }[] };

/** The API over `snap`, its labels read from the real indexer's routes over `txs`; `calls` are the requests made. */
async function served(txs: RpcTransaction[], snap = SNAP) {
  const store = await indexed(txs);
  const calls: string[] = [];
  const state = { status: 200 };
  const fetchImpl = (async (url: string) => {
    calls.push(new URL(url).pathname + new URL(url).search);
    if (state.status !== 200) return new Response("{}", { status: state.status });
    return indexerHandle(store, new Request(url), { corsOrigin: "*" });
  }) as unknown as typeof fetch;
  const labels = createTeamLabels("http://127.0.0.1:4201", { fetch: fetchImpl });
  await labels.refresh();
  const api = createHandler(storeOf(snap), { corsOrigin: "*", cluster: "devnet", labels });
  const get = async <T>(path: string) => (await (await api(new Request(`http://api.test${path}`))).json()) as T;
  const openings = (await (
    await indexerHandle(store, new Request("http://i/api/v1/openings"), { corsOrigin: "*" })
  ).json()) as {
    items: { campaign: string; cake: Cake }[];
  };
  const indexerCake = openings.items.find((i) => i.campaign === C)?.cake ?? null;
  return { labels, get, calls, state, indexerCake };
}
const OTHER = txOf("h", 20, [opened(C0)]);
const cakeAt = (list: Served, at: string) => list.campaigns.find((c) => c.address === at)!.cake;

describe("a live kind 19 campaign's cake on the read API", () => {
  test("the list, one campaign and the keyed campaigns carry the indexer's names; one request, as before", async () => {
    const { get, calls, labels, indexerCake } = await served([born(duel), OTHER]);
    expect(indexerCake).toMatchObject({ format: "Duel", order_desc: true, line: null, epochs: null });
    expect(indexerCake!.subjects.map((s: { group: number }) => s.group)).toEqual([0, 1]);
    const list = await get<Served>("/api/v1/campaigns");
    expect([cakeAt(list, C), cakeAt(list, C0)]).toEqual([indexerCake, null]);
    expect((await get<{ campaign: { cake: Cake } }>(`/api/v1/campaigns/${C}`)).campaign.cake).toEqual(indexerCake);
    expect(calls).toEqual(["/api/v1/openings?closed=false&limit=1000&offset=0"]);
    const keyed = keyedRead({ view: "campaigns", address: null }, new URL("http://api.test/x"), SNAP, labels, {});
    expect(cakeAt((await keyed.json()) as Served, C)).toEqual(indexerCake);
    // Every field the campaign had before is still there, the new one last.
    expect(Object.keys(list.campaigns[0]!).slice(-2)).toEqual(["creator_is_team_from", "cake"]);
  });

  test("an over/under's line and epochs; an unverified content's nulls: served as the indexer says", async () => {
    const yielded = await served([born(f2(SubjectSource.StakePoolYield, [POOL_A], 250n))]);
    expect(cakeAt(await yielded.get<Served>("/api/v1/campaigns"), C)).toMatchObject({
      ...{ format: "OverUnder", line: { value: "250", unit: "bps" }, epochs: { start: "700", end: "702" } },
      subjects: [{ source: "StakePoolYield", field: 0, key: POOL_A, group: 0 }],
    });
    for (const o of [{ tamper: true }, { kept: false }] as Born[]) {
      const { get, indexerCake } = await served([born(duel, o)]);
      const cake = cakeAt(await get<Served>("/api/v1/campaigns"), C);
      expect(cake).toEqual(indexerCake);
      expect([cake!.order_desc, cake!.subjects.map((s: { group: null }) => s.group)]).toEqual([null, [null, null]]);
    }
  });

  test("null: the CakeCreated not indexed, the opening not indexed, a reused address, the indexer off", async () => {
    const lost = K.txWith("a", 10, [K.openedCake(C, CAKE)], [CAKE, C]);
    expect(cakeAt(await (await served([lost])).get<Served>("/api/v1/campaigns"), C)).toBeNull();
    expect(cakeAt(await (await served([OTHER])).get<Served>("/api/v1/campaigns"), C)).toBeNull();
    const reused = snapOf([row(C, ReaderKind.CakeAnswer, CAKE, 99n)]);
    expect(cakeAt(await (await served([born(duel)], reused)).get<Served>("/api/v1/campaigns"), C)).toBeNull();
    const off = createHandler(storeOf(SNAP), { corsOrigin: "*", cluster: "devnet", labels: createTeamLabels(null) });
    const list = (await (await off(new Request("http://api.test/api/v1/campaigns"))).json()) as Served;
    expect(cakeAt(list, C)).toBeNull();
  });

  test("another kind never carries a cake, whatever the indexer says; a failing indexer keeps the last names", async () => {
    const asPrice = snapOf([row(C, ReaderKind.PriceTouch, ADDR(9))]);
    const wrong = await served([born(duel)], asPrice);
    expect(wrong.labels.cakeOf(C, 7n, K.OPENS)).not.toBeNull();
    expect(cakeAt(await wrong.get<Served>("/api/v1/campaigns"), C)).toBeNull();
    const { labels, get, state, indexerCake } = await served([born(duel)]);
    state.status = 503;
    await labels.refresh();
    expect(labels.lastError()).toBe("IndexerStatus");
    expect(cakeAt(await get<Served>("/api/v1/campaigns"), C)).toEqual(indexerCake);
  });
});

describe("the check of the indexer's cake", () => {
  const good = {
    ...{ format: "OverUnder", deadline_at: "1800600000", order_desc: false },
    subjects: [{ source: "StakePoolSize", field: 0, key: POOL_A, group: 0 }],
    ...{ line: { value: "-5000000000", unit: "lamports" as const }, epochs: { start: "700", end: "702" } },
  };

  test("a known shape is rebuilt from its known fields only", () => {
    expect(parseCakeNames(good)).toEqual(good);
    const noisy = { ...good, wallet: "x", subjects: [{ ...good.subjects[0], baseline: { value: "1" } }] };
    expect(parseCakeNames(noisy)).toEqual(good);
    expect(parseCakeNames({ ...good, line: null, epochs: null, order_desc: null })).toMatchObject({ line: null });
    const feed = { ...good.subjects[0], key: "a1".repeat(32), group: null };
    expect(parseCakeNames({ ...good, subjects: [feed] })?.subjects).toEqual([feed]);
  });

  test("null for null, an absent field or anything unknown", () => {
    const subject = good.subjects[0]!;
    const bad: unknown[] = [
      ...[null, undefined, "Duel", [], {}],
      ...[
        { ...good, format: 3 },
        { ...good, format: "over under" },
        { ...good, deadline_at: 1_800_600_000 },
      ],
      ...[
        { ...good, subjects: [] },
        { ...good, subjects: Array(11).fill(subject) },
        { ...good, subjects: "x" },
      ],
      ...[
        { ...good, subjects: [{ ...subject, key: "0x" }] },
        { ...good, subjects: [{ ...subject, group: 256 }] },
      ],
      ...[
        { ...good, subjects: [{ ...subject, field: -1 }] },
        { ...good, subjects: [{ ...subject, source: "" }] },
      ],
      ...[
        { ...good, subjects: [{ source: "PythPrice", field: 0, key: POOL_A }] },
        { ...good, order_desc: "true" },
      ],
      ...[
        { ...good, line: { value: "1", unit: "sol" } },
        { ...good, line: { value: "1.5", unit: "bps" } },
      ],
      ...[
        { ...good, line: undefined },
        { ...good, epochs: { start: "700" } },
        { ...good, epochs: { start: -1, end: 2 } },
      ],
    ];
    for (const raw of bad) expect([JSON.stringify(raw), parseCakeNames(raw)]).toEqual([JSON.stringify(raw), null]);
  });
});
