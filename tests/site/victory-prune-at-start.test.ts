/**
 * Purpose: a flag of a seen win older than `SEEN_DAYS` goes at the START of the wallet's look, also for a wallet whose newest transactions
 *          paid it nothing (Sprint 54, privacy L1): the prune ran only from `wasSeen` and `markSeen`, which a look reaches only for a campaign
 *          or a pot the wallet was paid in, so such a flag could stay for good. `findWins` and `findPotWins` call `pruneAtLookStart` first.
 *          A flag under 90 days old stays, and the prune runs once per page load. Needs no binary.
 *          Filter: `bun test tests/site/victory-prune-at-start.test.ts`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw, fix round)
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { SolanaRpc } from "@brot/sdk/read";

import { findWins } from "../../app/features/victory/find-wins";
import { findPotWins } from "../../app/features/victory/pot-wins";
import { forgetPruned, SEEN_DAYS } from "../../app/features/victory/seen";

const DAY = 86_400_000;
const store = new Map<string, string>();
const storage = {
  get length() {
    return store.size;
  },
  key: (i: number) => [...store.keys()][i] ?? null,
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
const g = globalThis as { window?: unknown };

const old = `brot-win-seen:CampaignOld:Wallet`;
const fresh = `brot-win-seen:CampaignNew:Wallet`;
function browser() {
  store.clear();
  forgetPruned();
  g.window = { localStorage: storage, sessionStorage: { getItem: () => null, setItem: () => {} } };
  store.set(old, String(Date.now() - (SEEN_DAYS + 1) * DAY));
  store.set(fresh, String(Date.now() - 10 * DAY));
}
afterEach(() => {
  delete g.window;
  store.clear();
});

describe("the old flags go at the start of a look", () => {
  test("findWins: a wallet with no paid campaign still prunes the flag past its days, and keeps a younger one", async () => {
    browser();
    const look = await findWins(
      {} as SolanaRpc,
      "Wallet",
      async () => null,
      async () => [],
    );
    expect(look).toEqual({ wins: [], complete: true });
    expect([...store.keys()]).toEqual([fresh]);
  });

  test("findPotWins: a wallet with no paid pot does the same", async () => {
    browser();
    const look = await findPotWins(
      { paid: [], missed: 0 },
      "Wallet",
      async () => null,
      () => true,
    );
    expect(look.wins).toEqual([]);
    expect([...store.keys()]).toEqual([fresh]);
  });

  test("once per page load: a flag that turns old later waits for the next load", async () => {
    browser();
    await findWins(
      {} as SolanaRpc,
      "Wallet",
      async () => null,
      async () => [],
    );
    store.set(old, String(Date.now() - (SEEN_DAYS + 1) * DAY));
    await findWins(
      {} as SolanaRpc,
      "Wallet",
      async () => null,
      async () => [],
    );
    expect(store.has(old)).toBe(true);
    forgetPruned();
    await findWins(
      {} as SolanaRpc,
      "Wallet",
      async () => null,
      async () => [],
    );
    expect(store.has(old)).toBe(false);
  });
});
