/**
 * Purpose: the Levain goals (Sprint 32; levain/goals.ts), no cluster, on indexer files the real ingest built: exactly
 *          US$60,000 from exactly 100 wallets reaches level 2 and prepares its package (10 Loaf, 5 Batch, 1 Bakery, the
 *          record's expiry, its revision as `expected_revision`); a micro-dollar or a wallet less does not; US$250,000
 *          from 350 wallets reaches level 3 at once (15, 10, 5: levels are not cumulative); a campaign opened before the
 *          first grant does not count; a level only an unpriced join could reach is held, nothing prepared; and a BD
 *          linked to the KOL later leaves its wallet's earlier joins counted (the second review).
 * Version: 0.1.0 (the second review: a later link)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { describe, expect, test } from "bun:test";

import { appendBdRecord, bdRegistryOf, type BdRegistry } from "../src/bd/registry";
import { BD, PRICES } from "../src/domains";
import { levainGoals } from "../src/levain/goals";
import { paramsFromConfig } from "../src/prices/valuation";
import { asOfIndexer } from "../src/statements/facts";
import { openDomain } from "../src/store";
import { creditsSet } from "../../indexer/tests/fake-chain-v5";
import { addr, Chain, configWith, DAY, FEB, MAR, SOL, teamKey, USD, type JoinSpec } from "./statement-kit";

const PARAMS = paramsFromConfig({ entryPriceMaxAge: 120, maxPriceConfBps: 50 });
const [KOL, AUTHORITY] = [addr(1), addr(2)];

type Opts = { openedAt?: number; unpriced?: boolean; bds?: BdRegistry };
/** A KOL granted at FEB + DAY; one campaign of `wallets` wallets worth `usd`, opened at `openedAt`. */
async function goalsOf(wallets: number, usd: bigint, o: Opts = {}) {
  const chain = new Chain();
  chain.add(FEB, [configWith()]);
  chain.add(FEB + DAY, [creditsSet(KOL, AUTHORITY, 5, 1)]);
  const t = o.openedAt ?? FEB + 2 * DAY;
  const joins: JoinSpec[] = [];
  for (let i = 0; i < wallets; i += 1) {
    const share = i === 0 ? usd - (usd / BigInt(wallets)) * BigInt(wallets - 1) : usd / BigInt(wallets);
    const unpriced = o.unpriced === true && i === 1;
    joins.push({
      ...{ baker: addr(1_000 + i), side: (i % 2) as 0 | 1, amount: SOL, t: t + 1 + Math.floor(i / 50) },
      ...{ usd: unpriced ? 0n : share, flags: unpriced ? 8 : 0 },
    });
  }
  chain.campaign({ address: addr(9), creator: KOL, openedAt: t, joins, finalizedAt: MAR, outcome: 2 });
  const indexer = await chain.indexer();
  return levainGoals({
    ...{ indexer, prices: openDomain(":memory:", PRICES), params: PARAMS, asOf: asOfIndexer(indexer) },
    bds: o.bds ?? bdRegistryOf(openDomain(":memory:", BD)),
  });
}

describe("the Levain goals", () => {
  test("US$60,000 from 100 wallets prepares level 2's package; a micro-dollar or a wallet less does not", async () => {
    const reached = await goalsOf(100, 60_000n * USD);
    expect(reached.packages).toEqual([
      {
        ...{ creator: KOL, level: 2, loaf: 10, batch: 5, bakery: 1, expires_at: "1805000000", expected_revision: 1 },
        ...{ volume_usd_micros: (60_000n * USD).toString(), wallets: 100 },
      },
    ]);
    expect((await goalsOf(100, 60_000n * USD - 1n)).packages).toEqual([]);
    expect((await goalsOf(99, 60_000n * USD)).packages).toEqual([]);
  });

  test("US$250,000 from 350 wallets: level 3's package at once; a campaign before the first grant counts nothing", async () => {
    const [top] = (await goalsOf(350, 250_000n * USD)).packages;
    expect([top?.level, top?.loaf, top?.batch, top?.bakery]).toEqual([3, 15, 10, 5]);
    const before = await goalsOf(350, 250_000n * USD, { openedAt: FEB + DAY - 100 });
    expect([before.packages, before.progress[0]?.volume_usd_micros]).toEqual([[], "0"]);
  });

  test("a level only an unpriced join could reach is held, nothing prepared", async () => {
    const g = await goalsOf(100, 60_000n * USD, { unpriced: true });
    expect([g.packages, g.progress[0]?.held]).toEqual([[], expect.stringContaining("no usable SOL/USD price")]);
  });

  test("a BD linked to the KOL later never shrinks what its wallet's earlier joins counted", async () => {
    const [team, store] = [await teamKey(), openDomain(":memory:", BD)];
    const put = async (kind: string, body: unknown, at: number) =>
      appendBdRecord(store, await team.sign(store, "bd", kind, "bd-1", body, at), team.options(at));
    await put("bd.register", { payout_wallet: addr(1_000), referred_by: null }, FEB); // a wallet that joins below
    await put("bd.link", { creator: KOL }, MAR + 10 * DAY); // linked after the campaign
    const g = await goalsOf(100, 60_000n * USD, { bds: bdRegistryOf(store) });
    expect(g.packages.map((p) => [p.level, p.wallets])).toEqual([[2, 100]]);
  });
});
