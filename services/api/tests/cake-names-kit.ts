/**
 * Purpose: what the read API's kind 19 `cake` tests share (Sprint 49, lane qs; moved from cake-names.test.ts in the fix
 *          round): a live campaign as the snapshot holds it (id 7, opened at `K.OPENS`, its deadline `K.DEADLINE`, each
 *          overridable), and the API served over the real indexer's openings route on its fake chain, with the requests
 *          it made counted and the indexer's status switchable.
 * Version: 0.1.0
 * Sprint:  49 (lane qs, the fix round)
 */
import { Origin, Outcome, ReaderKind, Status, type Campaign, type RpcTransaction } from "@brot/sdk/read";

import { handle as indexerHandle } from "../../indexer/src/api/routes";
import { C, C0, CAKE, indexed } from "../../indexer/tests/cake-born";
import * as K from "../../indexer/tests/cake-chain";
import { ADDR } from "../../indexer/tests/fake-chain";
import { createHandler } from "../src/routes";
import type { Snapshot } from "../src/snapshot";
import type { Store } from "../src/store";
import { createTeamLabels } from "../src/team-labels";
import { ZERO_CAMPAIGN } from "./campaign-kit";

type Over = { id?: bigint; opensAt?: bigint; deadlineAt?: bigint };

/** A live campaign as the snapshot holds it, matching the fake chain's opening unless `over` says otherwise. */
export const row = (address: string, kind: ReaderKind, metric: string, over: Over = {}) => {
  const [id, opensAt, deadlineAt] = [over.id ?? 7n, over.opensAt ?? K.OPENS, over.deadlineAt ?? K.DEADLINE];
  return {
    address,
    campaign: {
      ...ZERO_CAMPAIGN,
      ...{ id, kind, status: Status.Open, outcome: Outcome.Unresolved, creator: ADDR(3), origin: Origin.Paid },
      ...{ metricAccount: metric, opensAt, deadlineAt, entriesCloseAt: deadlineAt - 60n },
    } as unknown as Campaign,
    view: { state: "Open", closedBecause: null, contested: false, reviewEndsAt: null, windowEnded: false },
  } as unknown as Snapshot["rows"][0];
};
export const snapOf = (rows: Snapshot["rows"]) =>
  ({ takenAt: "t", asOfSlot: 30n, chain: { slot: 30n, epoch: 1n, unixTimestamp: 1_800_000_030n }, rows }) as Snapshot;
export const storeOf = (s: Snapshot): Store => ({ current: () => s, lastError: () => null, refresh: async () => {} });
export const SNAP = snapOf([row(C, ReaderKind.CakeAnswer, CAKE), row(C0, ReaderKind.PriceTouch, ADDR(9))]);

export type Cake = Record<string, any> | null;
export type Served = { campaigns: { address: string; kind: string; cake: Cake; house_demo: boolean | null }[] };

/** The API over `snap`, its labels read from the real indexer's routes over `txs`; `calls` are the requests made. */
export async function served(txs: RpcTransaction[], snap = SNAP) {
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
    items: { campaign: string; cake: Cake; house_demo: boolean | null }[];
  };
  const indexerItem = openings.items.find((i) => i.campaign === C) ?? null;
  return { labels, get, calls, state, indexerCake: indexerItem?.cake ?? null, indexerItem };
}
export const cakeAt = (list: Served, at: string) => list.campaigns.find((c) => c.address === at)!.cake;
export const itemAt = (list: Served, at: string) => list.campaigns.find((c) => c.address === at)!;
