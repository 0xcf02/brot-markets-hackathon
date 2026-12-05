/**
 * Purpose: the read API and the Cake (QUESTION-FORMATS-SPEC 1.0.3 sections 7.9 and 9; Sprint 47, lane qs), with no
 *          cluster: the history keeps each `CakeCreated` on the devnet build (its flags name a house demonstration) and
 *          no other Cake event; the leaderboard leaves a house demonstration out, by the indexer's own filter, while
 *          the same campaign without the flag scores; a mainnet-configured API reads the Cake's events ahead of the program (Sprint 57's
 *          A4), as the devnet one does, and names each ahead of its build (`onAhead`); and the indexer's Cake route is forwarded. Transactions from the indexer's fake chain (services/indexer/tests).
 * Version: 0.2.0 (Sprint 57: the mainnet read-ahead; 0.1.0)
 * Sprint:  47 (lane qs); 57
 */
import { describe, expect, test } from "bun:test";
import { pointsTable, SettleMode, type RpcTransaction, type SolanaRpc } from "@brot/sdk/read";

import type { UnknownEvent } from "../../keeper/src/unknown-events";
import * as K from "../../indexer/tests/cake-chain";
import { ADDR, entry, finalized, SOL, txOf } from "../../indexer/tests/fake-chain";
import { createHistory } from "../src/history";
import { isIndexerRoute } from "../src/indexer-proxy";
import { createBoard, leaderboardOf, rankedEvents } from "../src/leaderboard";
import type { Snapshot } from "../src/snapshot";

const [DEMO, PLAIN, DEMO_CAKE, PLAIN_CAKE, A, B] = [ADDR(2), ADDR(3), ADDR(4), ADDR(5), ADDR(6), ADDR(7)];

/** A kind 19 campaign in three transactions named by `n`'s letters: A on YES, B on NO, YES wins, split. */
const played = (n: string, campaign: string, cake: string, flags: number, slot: number): RpcTransaction[] => [
  K.txWith(
    n[0]!,
    slot,
    [K.cakeCreated(cake, campaign, { flags }), K.openedCake(campaign, cake, { id: BigInt(slot) })],
    [cake, campaign],
  ),
  txOf(n[1]!, slot + 1, [entry(campaign, 1n, A, 0, SOL, [SOL, 0n]), entry(campaign, 2n, B, 1, SOL, [SOL, SOL])]),
  K.txWith(
    n[2]!,
    slot + 2,
    [K.cakeResolved(cake, campaign, 1n, 1), K.resolvedCake(campaign, 3n, 1), finalized(campaign, 4n, SettleMode.Split)],
    [cake, campaign],
  ),
];
const TXS = [...played("abc", DEMO, DEMO_CAKE, 1, 10), ...played("def", PLAIN, PLAIN_CAKE, 0, 20)];

/** An RPC listing `txs` newest first, each read back as written. */
function chainOf(txs: RpcTransaction[]) {
  const send = <T>(value: T) => ({ send: async () => value });
  const signatures = [...txs].reverse().map((tx) => ({ signature: tx.transaction.signatures[0], err: null }));
  return {
    getSignaturesForAddress: (_: string, config: { before?: string }) => send(config.before ? [] : signatures),
    getTransaction: (sig: string) => send(txs.find((tx) => tx.transaction.signatures[0] === sig) ?? null),
  } as unknown as SolanaRpc;
}

const SNAP: Snapshot = {
  takenAt: "2026-11-24T00:00:00.000Z",
  asOfSlot: 30n,
  chain: { slot: 30n, epoch: 1n, unixTimestamp: 1_800_000_030n },
  rows: [],
};

describe("the read API and the Cake", () => {
  test("the history keeps CakeCreated and no other Cake event; a house demonstration never scores", async () => {
    const seen: UnknownEvent[] = [];
    const history = createHistory(chainOf(TXS), { onUnknown: (u) => void seen.push(u) });
    await history.refresh();
    expect(seen).toEqual([]); // the devnet build knows all four
    const names = history.events().map((e) => e.name);
    expect(names.filter((n) => n.startsWith("Cake"))).toEqual(["CakeCreated", "CakeCreated"]);
    const lines = createBoard(history)(SNAP);
    expect(lines).toEqual([
      { rank: 1, wallet: A, points: 1 },
      { rank: null, wallet: B, points: 0 },
    ]);
    // Without the filter the demonstration would score: A twice.
    expect(pointsTable(rankedEvents(history.events()), new Map()).find((r) => r.wallet === A)?.points).toBe(2);
    expect(leaderboardOf(history, SNAP, { limit: 10, offset: 0 }, lines).rule).not.toContain("house demonstrations"); // bit 19 off (the fix round, L6)
  });

  test("a mainnet-configured API reads the Cake's events ahead of the program, as the devnet one does (Sprint 57, A4)", async () => {
    const seen: UnknownEvent[] = [];
    const ahead: number[] = [];
    const history = createHistory(chainOf(TXS), {
      ...{ cluster: "mainnet", onUnknown: (u) => void seen.push(u) },
      onAhead: (a) => void ahead.push(a.discriminator),
    });
    await history.refresh();
    expect(seen).toEqual([]);
    expect([...new Set(ahead)].sort()).toEqual([45, 51]); // the Cake's events the TXS carry, beyond the mainnet build
    const names = history.events().map((e) => e.name);
    expect(names.filter((n) => n.startsWith("Cake"))).toEqual(["CakeCreated", "CakeCreated"]);
  });

  test("the indexer's Cake route is forwarded, and nothing beside it", () => {
    expect(isIndexerRoute(`/api/v1/campaigns/${PLAIN}/cake`)).toBe(true);
    expect(isIndexerRoute(`/api/v1/campaigns/${PLAIN}/cakes`)).toBe(false);
    expect(isIndexerRoute(`/api/v1/campaigns/${PLAIN}/cake/records`)).toBe(false);
  });
});
