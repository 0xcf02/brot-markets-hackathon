/**
 * Purpose: the Cake route's content on the binary's own bytes (Sprint 48's fix round: red team L2, coordinator L6; the
 *          red team's check, adopted): the kind 19 opening's transaction, `cake_create` and the opening together as
 *          LiteSVM landed them, in a node's `getTransaction` shape (the keeper's kit/landed-view.ts), through the
 *          indexer's real ingest and `/api/v1/campaigns/:c/cake`. So the content hash the route rebuilds is held to the
 *          program's, not only to the SDK's mirror: a SOL/ETH duel with `orderDesc` 1 serves its groups and order; an F2
 *          basket of two pool sizes serves its line in lamports and its epochs. Needs the SBF build (the devnet one).
 * Version: 0.1.0
 * Sprint:  48 (lane qs, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { getSignatureFromTransaction } from "@solana/kit";
import { decodeTransactionEvents, type RpcTransaction } from "@brot/sdk/read";

import * as P from "../../../tests/brot/program";
import { openCake } from "../../../tests/brot/questions-cake-flow";
import { addressBytes, cakeWorld, Format, onGrid, Source, type CakeAsk } from "../../../tests/brot/questions-cake-kit";
import { capturedTotals, clockInEpoch, E, POOL_A, POOL_B, setPool } from "../../../tests/brot/questions-cake-pools";
import { expectOk, now } from "../../../tests/brot/setup";
import { landedView } from "../../keeper/tests/kit/landed-view";
import { handle } from "../src/api/routes";
import { cakeCreateData, contentOf } from "../src/cake-content";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { noLive, scripted } from "./fake-chain";

/** Opens `ask`'s Cake and campaign, and keeps their transaction as a node's json answer holds it. */
async function opened(w: Awaited<ReturnType<typeof cakeWorld>>, ask: CakeAsk) {
  const svm = w.client.svm;
  const send = svm.sendTransaction.bind(svm);
  let last: { tx: { messageBytes: Uint8Array }; result: unknown } | null = null;
  svm.sendTransaction = ((tx: never) => {
    const result = send(tx);
    last = { tx, result };
    return result;
  }) as typeof svm.sendTransaction;
  try {
    const o = await openCake(w, ask);
    expectOk(o.sent);
    const { tx, result } = last!;
    const clock = svm.getClock();
    const at = { slot: clock.slot, blockTime: clock.unixTimestamp };
    return { o, tx: landedView(getSignatureFromTransaction(tx as never), tx.messageBytes, result, at) };
  } finally {
    svm.sendTransaction = send;
  }
}

/** The route's answer for `campaign` from an indexer that read only `tx`. */
async function route(tx: RpcTransaction, campaign: string) {
  const store = openStore(":memory:");
  await createIngest(scripted({ txs: [tx] }).rpc, store, { readLive: noLive }).refresh();
  const answer = handle(store, new Request(`http://127.0.0.1:4201/api/v1/campaigns/${campaign}/cake`), {
    corsOrigin: "*",
  });
  return (await answer.json()) as Record<string, any>;
}

describe("the Cake route's content on the binary's bytes", () => {
  test("a price duel, orderDesc 1: the real cake_create rebuilds the CakeCreated's hash; groups and order", async () => {
    const w = await cakeWorld();
    const ask: CakeAsk = {
      format: Format.Duel,
      subjects: [
        { source: Source.PythPrice, group: 0, feed: "SOL" },
        { source: Source.PythPrice, group: 1, feed: "ETH" },
      ],
      deadlineAt: onGrid(now(w.client) + 7n * P.DAY),
      orderDesc: 1,
    };
    const { o, tx } = await opened(w, ask);
    const created = decodeTransactionEvents(tx).find((e) => e.name === "CakeCreated")!;
    const data = cakeCreateData(tx, Number(created.key.ixIndex));
    const facts = data === null ? null : contentOf(created.data as never, data);
    expect([facts?.groups, facts?.orderDesc]).toEqual([[0, 1], true]);
    const body = await route(tx, o.campaign);
    expect(body.subjects.map((s: { group: number }) => s.group)).toEqual([0, 1]);
    expect(body).toMatchObject({ order_desc: true, line: null, epochs: null });
  });

  test("F2 on a basket of two pool sizes: the line in lamports and the epochs", async () => {
    const w = await cakeWorld();
    const T = now(w.client) - 40_000n;
    const [A, B] = [capturedTotals(POOL_A), capturedTotals(POOL_B)];
    clockInEpoch(w, E, 100_000n, T);
    setPool(w, POOL_A, E, A.total, A.supply);
    setPool(w, POOL_B, E, B.total, B.supply);
    const aFirst = Buffer.compare(Buffer.from(addressBytes(POOL_A.at)), Buffer.from(addressBytes(POOL_B.at))) < 0;
    const order = aFirst ? [POOL_A, POOL_B] : [POOL_B, POOL_A];
    const line = (A.total * 20n) / 10_000n + 1n;
    const ask: CakeAsk = {
      format: Format.OverUnder,
      subjects: order.map((p) => ({ source: Source.StakePoolSize, pool: p.at })),
      deadlineAt: onGrid(T + 650_000n),
      ...{ epochStart: E + 1n, epochEnd: E + 3n, line, orderDesc: 0 },
    };
    const { o, tx } = await opened(w, ask);
    const body = await route(tx, o.campaign);
    expect(body.line).toEqual({ value: line.toString(), unit: "lamports" });
    expect(body.epochs).toEqual({ start: (E + 1n).toString(), end: (E + 3n).toString() });
    expect(body.subjects.map((s: { group: number }) => s.group)).toEqual([0, 0]);
  });
});
