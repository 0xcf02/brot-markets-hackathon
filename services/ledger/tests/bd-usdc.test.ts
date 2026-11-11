/**
 * Purpose: the BD statement counts SOL only (Sprint 37's fix round [FD 2026-10-31, Ronaldo; to review with the
 *          partners]), no cluster, on indexer files the real ingest built: a USDC campaign the BD's link brings is
 *          listed apart as held (`USDC_HELD`) and moves no figure: the BD's earned commission, its month's volume and
 *          band, and the campaign lines are those of the same chain without it.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a, the fix round)
 */
import { describe, expect, test } from "bun:test";

import { appendBdRecord, bdRegistryOf } from "../src/bd/registry";
import { bdStatement } from "../src/bd/statement";
import { BD, PRICES } from "../src/domains";
import { paramsFromConfig } from "../src/prices/valuation";
import { USDC_HELD } from "../src/statements/campaigns";
import { asOfIndexer } from "../src/statements/facts";
import { openDomain } from "../src/store";
import { addr, Chain, configWith, DAY, FEB, SOL, teamKey, USD } from "./statement-kit";

const PARAMS = paramsFromConfig({ entryPriceMaxAge: 120, maxPriceConfBps: 50 });
const [CREATOR, BD_WALLET] = [addr(10), addr(11)];

async function registry(linkAt: number) {
  const team = await teamKey();
  const store = openDomain(":memory:", BD);
  const put = async (kind: string, subject: string, body: unknown, at: number) =>
    appendBdRecord(store, await team.sign(store, "bd", kind, subject, body, at), team.options(at));
  await put("bd.register", "bd-1", { payout_wallet: BD_WALLET, referred_by: null }, linkAt - 10);
  await put("bd.link", "bd-1", { creator: CREATOR }, linkAt);
  return bdRegistryOf(store);
}

/** A two-sided campaign `n` of CREATOR, NO wins, finalized and collected; USDC when `currency` is 1. */
function campaign(chain: Chain, n: number, t: number, currency = 0) {
  const usd = 1_000n * USD;
  return chain.campaign({
    ...{ address: addr(n), creator: CREATOR, openedAt: t, id: BigInt(n), currency },
    joins: [
      { baker: addr(100 + 2 * n), side: 0, amount: 40n * SOL, t: t + 10, usd: (usd * 40n) / 100n },
      { baker: addr(101 + 2 * n), side: 1, amount: 60n * SOL, t: t + 20, usd: (usd * 60n) / 100n },
    ],
    ...{ outcome: 2, finalizedAt: t + 2 * DAY, collectedAt: t + 2 * DAY + 60 },
  });
}

async function statement(withUsdc: boolean) {
  const chain = new Chain();
  chain.add(FEB, [configWith()]);
  campaign(chain, 1, FEB + DAY);
  if (withUsdc) campaign(chain, 2, FEB + 2 * DAY, 1);
  const indexer = await chain.indexer();
  const reg = await registry(FEB + 100);
  const prices = openDomain(":memory:", PRICES);
  return bdStatement({ indexer, prices, params: PARAMS, asOf: asOfIndexer(indexer), registry: reg });
}

describe("the BD statement in USDC", () => {
  test("a USDC campaign is held apart and moves no SOL figure: commission, volume, band and lines unchanged", async () => {
    const [sol, both] = [await statement(false), await statement(true)];
    expect(both.file.lines).toEqual(sol.file.lines);
    expect(both.months).toEqual(sol.months);
    expect(both.campaigns).toEqual(sol.campaigns);
    expect(sol.held).toEqual([]);
    expect(both.held).toEqual([{ bd: "bd-1", what: `${addr(2)}:1`, reason: USDC_HELD }]);
  });
});
