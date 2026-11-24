/**
 * Purpose: the ledger's counted volume leaves kind 19 house demonstrations out (Sprint 48, lane qs; QUESTION-FORMATS-SPEC
 *          1.0.4 section 7.9 rule 6, "out of every beta and pitch metric" [ORCH 2026-11-24, 25]), no cluster:
 *          `campaignsOf` reads the flag from the indexer's file (a kind 19 opening whose Cake's `CakeCreated` carries
 *          it; not another kind 19 opening, not another kind), and `countedOf`, the one function behind the BD bands,
 *          the US$1M test and the Levain goals, counts nothing of a demonstration's Split while it counts the very same
 *          joins of any other opening.
 * Version: 0.1.0
 * Sprint:  48 (lane qs)
 */
import { describe, expect, test } from "bun:test";

import { openStore } from "../../indexer/src/db/store";
import { createIngest } from "../../indexer/src/ingest";
import * as K from "../../indexer/tests/cake-chain";
import { ADDR, noLive, opened, scripted, txOf } from "../../indexer/tests/fake-chain";
import { PRICES } from "../src/domains";
import { paramsFromConfig } from "../src/prices/valuation";
import { campaignsOf, type Campaign } from "../src/statements/campaigns";
import { countedOf, type Join } from "../src/statements/joins";
import { openDomain } from "../src/store";

const [DEMO, OTHER, PLAIN, CAKE_A, CAKE_B] = [ADDR(2), ADDR(7), ADDR(4), ADDR(5), ADDR(6)];
const SOL = 1_000_000_000n;
const USD = 1_000_000n;
const PARAMS = paramsFromConfig({ entryPriceMaxAge: 120, maxPriceConfBps: 50 });

/** The indexer's file: a kind 19 demonstration, another kind 19 opening and a kind 0 one. */
async function file() {
  const store = openStore(":memory:");
  const txs = [
    K.txWith("a", 10, [K.cakeCreated(CAKE_A, DEMO, { flags: 1 }), K.openedCake(DEMO, CAKE_A)], [CAKE_A, DEMO]),
    K.txWith("b", 11, [K.cakeCreated(CAKE_B, OTHER), K.openedCake(OTHER, CAKE_B)], [CAKE_B, OTHER]),
    txOf("c", 12, [opened(PLAIN)]),
  ];
  await createIngest(scripted({ txs }).rpc, store, { readLive: noLive }).refresh();
  return store;
}

/** Two on-time joins of 1 SOL, US$100 each, by two plain wallets. */
const joins = ["w1", "w2"].map((baker, i): Join => ({
  ...{ signature: `s${i}`, ixIndex: 0, innerIndex: 0, seq: i + 1, baker, side: i === 0 ? "Yes" : "No" },
  ...{ amount: SOL, usdMicros: 100n * USD, priceMissing: false, seeder: false, voucher: false, creator: false },
  ...{ house: false, late: 0, blockTime: 1_800_000_100 + i, within: null },
}));
const split = { mode: "Split", winningTotal: SOL, losingTotal: SOL, refundedLate: 0n, feeTotal: 0n, fromFee: 0n };

describe("the ledger's counted volume and house demonstrations", () => {
  test("campaignsOf names a kind 19 demonstration, and no other opening", async () => {
    const of = new Map(campaignsOf(await file()).map((c) => [c.address, c.houseDemo]));
    expect([of.get(DEMO), of.get(OTHER), of.get(PLAIN)]).toEqual([true, false, false]);
  });

  test("countedOf counts nothing of a demonstration's Split, and the same joins of any other opening", async () => {
    const prices = openDomain(":memory:", PRICES);
    const demo = campaignsOf(await file()).find((c) => c.address === DEMO)!;
    const finalized: Campaign = { ...demo, finalized: { at: 1_800_000_500, slot: 500, snapshot: split } };
    const none = countedOf(finalized, joins, new Map(), prices, PARAMS);
    expect([none.usdMicros, none.wallets.size, none.held]).toEqual([0n, 0, null]);
    const counted = countedOf({ ...finalized, houseDemo: false }, joins, new Map(), prices, PARAMS);
    expect([counted.usdMicros, [...counted.wallets].sort(), counted.held]).toEqual([200n * USD, ["w1", "w2"], null]);
  });
});
