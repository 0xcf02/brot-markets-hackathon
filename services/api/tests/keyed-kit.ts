/**
 * Purpose: what the keyed API's tests share (Sprint 38), no cluster: a snapshot with an open and a paid campaign, a
 *          fake ledger that answers a key's use from a table (counting calls, so a test sees when none was made, and
 *          able to say `unavailable`), keys of the right shape with their hashes, and the keyed handler built with
 *          small limits a test can reach. Never a real key: every key here is made from repeated characters.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { Outcome, ReaderKind, Status, type Campaign } from "@brot/sdk/read";

import { createHandler } from "../src/routes";
import { keyHash } from "../src/keyed/key";
import type { KeyLedger, KeyUse } from "../src/keyed/ledger";
import type { KeyedLimits } from "../src/keyed/limits";
import { createKeyedHandler, type KeyedDeps } from "../src/keyed/routes";
import type { Snapshot } from "../src/snapshot";
import type { Store } from "../src/store";
import { ZERO_CAMPAIGN } from "./campaign-kit";

export const AT = (c: string) => `${"1".repeat(31)}${c}`;
export const [OPEN, PAID, WALLET] = [AT("2"), AT("3"), AT("W")];
export const PEER = "203.0.113.7";

const campaign = (id: bigint, status: Status, outcome: Outcome) =>
  ({
    ...ZERO_CAMPAIGN,
    ...{ id, kind: ReaderKind.PriceTouch, status, outcome, creator: AT("C"), metricAccount: AT("9") },
    ...{ poolYes: 3_000_000_000n, poolNo: 1_000_000_000n, opensAt: 1_800_000_000n, entriesCloseAt: 1_800_090_000n },
    ...{ deadlineAt: 1_800_100_000n, resolvedAt: status === Status.Open ? 0n : 1_800_100_500n, turboYes: 50_000_000n },
  }) as Campaign;
const view = (state: string) => ({
  state,
  closedBecause: null,
  contested: false,
  reviewEndsAt: null,
  windowEnded: false,
});

export const SNAP = {
  ...{
    takenAt: "2026-10-31T06:00:00.000Z",
    asOfSlot: 900n,
    chain: { slot: 900n, epoch: 9n, unixTimestamp: 1_800_050_000n },
  },
  rows: [
    { address: OPEN, campaign: campaign(1n, Status.Open, Outcome.Unresolved), view: view("Open") },
    { address: PAID, campaign: campaign(2n, Status.Settled, Outcome.Yes), view: view("Paid") },
  ],
  sponsors: new Map(),
} as unknown as Snapshot;
export const store: Store = { current: () => SNAP, lastError: () => null, refresh: async () => {} };

/** A key of the right shape: its id 11 zeros and `c`, its secret 43 of `s`. */
export const KEY = (c: string, s = "A") => `brot_${"0".repeat(11)}${c}_${s.repeat(43)}`;
export const ID = (c: string) => `${"0".repeat(11)}${c}`;

/** A ledger answering from `quotas` (by key id, keyed by hash), counting each day's use; `down` says unavailable. */
export function fakeLedger(quotas: Record<string, number>) {
  const byHash = new Map(Object.entries(quotas).map(([key, quota]) => [keyHash(key), { keyId: KEY_ID(key), quota }]));
  const used = new Map<string, number>();
  const state = { calls: 0, down: false, revoked: new Set<string>() };
  const ledger: KeyLedger = async (hash): Promise<KeyUse> => {
    state.calls += 1;
    if (state.down) return { ok: false, reason: "unavailable" };
    const key = byHash.get(hash);
    if (!key || state.revoked.has(hash)) return { ok: false, reason: "unknown" };
    const n = used.get(hash) ?? 0;
    const counts = { keyId: key.keyId, quota: key.quota, used: n, day: "2027-01-15" };
    if (n >= key.quota) return { ok: false, reason: "quota", ...counts };
    used.set(hash, n + 1);
    return { ok: true, ...counts, used: n + 1 };
  };
  return { ledger, state };
}
const KEY_ID = (key: string) => key.slice(5, 17);

const minute = (count: number, maxKeys = 10_000, overflowBuckets = 1_024) => ({
  count,
  windowMs: 60_000,
  maxKeys,
  overflowBuckets,
});
export const SMALL: KeyedLimits = {
  ...{
    perAddress: minute(50),
    perNetwork: minute(500),
    preAuth: minute(100),
    perKey: minute(40),
    joinsPerKey: minute(20),
    total: minute(500),
    joinsTotal: minute(50),
  },
  ...{ joinsInFlight: 2, joinTimeoutMs: 2_000, ledgerPerSecond: 1_000 },
};
export { minute };

/** A store before the first chain read: no snapshot. */
export const EMPTY: Store = { current: () => null, lastError: () => null, refresh: async () => {} };

/** The whole read API with the keyed handler built from `d` (the routes' own wiring), at `now` in milliseconds. */
export function keyedApi(d: Partial<KeyedDeps> & Pick<KeyedDeps, "ledger">, now = 1_800_050_000_000) {
  const keyed = createKeyedHandler({
    ...{ store, prepare: async () => Promise.reject(new Error("no preparation in this test")), limits: SMALL },
    ...{ now: () => now, salt: new Uint8Array(32).fill(5) },
    ...d,
  });
  const handle = createHandler(store, { corsOrigin: "*", cluster: "devnet", keyed });
  return (path: string, init: RequestInit & { key?: string | null; peer?: string | null } = {}) => {
    const headers = new Headers(init.headers);
    if (init.key) headers.set("authorization", `Bearer ${init.key}`);
    return handle(
      new Request(`http://api.test${path}`, { ...init, headers }),
      init.peer === undefined ? PEER : init.peer,
    );
  };
}
