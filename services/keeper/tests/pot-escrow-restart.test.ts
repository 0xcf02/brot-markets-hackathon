/**
 * Purpose: a pot's payout moved into an escrow is released after a restart (Sprint 50, lane qs, the fix round: red team
 *          RT-0, diff audit M2), on LiteSVM with the binary: a winner's token account is frozen, the keeper takes the pot
 *          to its close and the payout goes to the winner's escrow of the pot; the indexer reads the chain, and its owed
 *          escrows (`/api/v1/escrows`, which a started keeper is seeded from) and the wallet's own list hold it, with
 *          its `token_payouts` row; then a NEW keeper memory seeded only from the indexer, the account thawed, releases
 *          it and the winner holds its units. Fails at 295de9d2, where a pot's payout was in no list.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import { expect, test } from "bun:test";

import { escrowPda } from "../../../tests/brot/escrow-kit";
import { gone } from "../../../tests/brot/questions-pot-settle-kit";
import { ataOf, setTokenState, tokenBalance } from "../../../tests/brot/usdc-kit";
import type { UsdcWorld } from "../../../tests/brot/usdc-support";
import { handle } from "../../indexer/src/api/routes";
import { openStore } from "../../indexer/src/db/store";
import { createIngest } from "../../indexer/src/ingest";
import { noLive } from "../../indexer/tests/fake-chain";
import { Backoff } from "../src/backoff";
import { releaseEscrows, seedFromIndexer } from "../src/usdc-escrows";
import { createUsdcState } from "../src/usdc-state";
import { opened, toReview, toTheClose } from "./kit/pot-life";

test("a pot's escrowed payout survives the keeper's restart: the indexer lists it and a new keeper releases it", async () => {
  const l = await opened(true);
  const w = l.w as UsdcWorld;
  const { at, k, people } = l;
  const winner = people[0]!.address;
  const winnerAta = await ataOf(winner, w.mint);
  setTokenState(w, winnerAta, 2); // frozen: the payout cannot go to it
  await toReview(l);
  await toTheClose(l);
  expect(gone(w, at.pot)).toBe(true);
  const escrow = await escrowPda(at.pot, winner, w.mint);
  const owed = tokenBalance(w, escrow);
  expect(owed > 0n).toBe(true);

  const store = openStore(":memory:");
  const ingest = createIngest(k.chain.rpc, store, { readLive: noLive, cluster: "devnet" });
  for (let i = 0; i < 6; i++) {
    const report = await ingest.refresh();
    if (report.listed === 0 && !report.waiting) break;
  }
  const get = async (path: string) =>
    (await handle(store, new Request(`http://x${path}`), { corsOrigin: "*" }).json()) as Record<string, any>;
  expect((await get(`/api/v1/pots/${at.pot}`)).phase).toBe("closed");
  const mine = await get(`/api/v1/wallets/${winner}/escrows`);
  expect(mine.items.map((i: any) => [i.escrow, i.source, i.recipient])).toEqual([[escrow, at.pot, winner]]);
  expect(store.db.query("SELECT count(*) AS n FROM token_payouts WHERE destination = 'escrow'").get()).toEqual({
    n: 1,
  });

  // The keeper restarts: a new memory, seeded from the indexer alone (main.ts does it with fetch over HTTP).
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: URL | string) => {
    const u = new URL(String(url));
    return handle(store, new Request(u.toString()), { corsOrigin: "*" });
  }) as never;
  const fresh = createUsdcState();
  try {
    expect(await seedFromIndexer(fresh, "http://indexer.test")).toBe(1);
  } finally {
    globalThis.fetch = realFetch;
  }
  expect(fresh.escrows.has(escrow)).toBe(true);
  const ctx = { landing: k.landing, backoff: new Backoff(0), now: () => Date.now() } as never;
  expect(await releaseEscrows(ctx, fresh)).toEqual([]); // the account is still frozen: it waits
  setTokenState(w, winnerAta, 1); // thawed
  const released = await releaseEscrows(ctx, fresh);
  expect(released.map((r) => r.outcome)).toEqual(["landed"]);
  expect(tokenBalance(w, escrow)).toBe(0n);
  expect(tokenBalance(w, winnerAta) >= owed).toBe(true);
}, 240_000);
