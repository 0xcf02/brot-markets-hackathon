/**
 * Purpose: the BD statement carries a linked creator's pots APART and the seeders' rebate pays none (Sprint 52, lane qs; the fix round,
 *          decision 5, red team M3, differential D-10 and D-11; services/ledger/src/bd/pot-volume.ts): a finalized Split pot of a creator a BD
 *          is linked to is listed in `pots` (informational) in the UTC month it was finalized, once; it feeds no month's band, no commission,
 *          no fixed pay and no payout, and a month holding only pots has no month line; a house demonstration, a pot the indexer cannot tell
 *          is not one (`house_demo` null), a refund and a one-sided pot are not listed, a USDC pot is held apart. The rebate: a seeder join
 *          of a pot earns nothing (the program sets no seeder flag on a pot; until the founders rule on pots none is paid), whatever its
 *          time, currency or state. A file with no pots' tables changes nothing. No cluster.
 * Version: 0.2.0 (the fix round: apart and informational)
 * Sprint:  52 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { PotSettleMode } from "@brot/sdk/read";

import { appendBdRecord, bdRegistryOf } from "../src/bd/registry";
import { bdStatement, forBd } from "../src/bd/statement";
import { BD, PRICES } from "../src/domains";
import { paramsFromConfig } from "../src/prices/valuation";
import { REGISTRY_DELAY } from "../src/record-rows";
import { seederRebateStatement, SEEDER_REBATE_RATE } from "../src/seeders/rebate";
import type { AsOf } from "../src/statements/facts";
import { openDomain } from "../src/store";
import { indexed } from "../../indexer/tests/cake-born";
import * as P from "../../indexer/tests/pot-chain";
import { CAKE, life } from "../../indexer/tests/pot-life";
import { addr, LOCAL_GENESIS, teamKey } from "./statement-kit";

const PARAMS = paramsFromConfig({ entryPriceMaxAge: 120, maxPriceConfBps: 50 });
const WHOLE = (P.SOL + P.SOL + P.SOL + P.SOL / 2n) / 10_000n;
const BD_WALLET = addr(11);

type Store = Awaited<ReturnType<typeof indexed>>;
/** The file names no cluster (no first start of an indexer here): the statement is as of the last block time. */
const asOfIndexer = (store: Store): AsOf => ({
  slot: 1n,
  chainTime: (store.db.query("SELECT MAX(block_time) AS t FROM events").get() as { t: number }).t,
  genesis: LOCAL_GENESIS,
});
/** A registry with bd-1 linked to `creator` before the pot opened. */
async function registry(store: Store, creator = P.OPENER, second?: string) {
  const opensAt = (store.db.query("SELECT opens_at FROM pots").get() as { opens_at: number }).opens_at;
  const at = opensAt - REGISTRY_DELAY - 1_000;
  const team = await teamKey();
  const bd = openDomain(":memory:", BD);
  const put = async (kind: string, subject: string, body: unknown, t: number) =>
    appendBdRecord(bd, await team.sign(bd, "bd", kind, subject, body, t), team.options(t));
  await put("bd.register", "bd-1", { payout_wallet: BD_WALLET, referred_by: null }, at - 10);
  await put("bd.link", "bd-1", { creator }, at);
  if (second) {
    await put("bd.register", "bd-2", { payout_wallet: addr(12), referred_by: null }, at + 1);
    await put("bd.link", "bd-2", { creator: second }, at + 2); // each record's time is after its predecessor's
  }
  return bdRegistryOf(bd);
}
const statementOf = async (store: Store, creator?: string, second?: string) =>
  bdStatement({
    ...{ indexer: store, prices: openDomain(":memory:", PRICES), params: PARAMS, asOf: asOfIndexer(store) },
    registry: await registry(store, creator, second),
  });

describe("the BD statement carries a linked creator's pots apart", () => {
  test("a finalized Split pot is listed once, in its month, and feeds nothing: no month line, no commission, no fixed pay", async () => {
    const s = await statementOf(await indexed(life()));
    expect(s.pots).toEqual([{ bd: "bd-1", month: expect.stringMatching(/^\d{4}-\d{2}$/), volume_usd_micros: WHOLE.toString(), held: null }]);
    expect(s.months).toEqual([]); // a month holding only pots produces no payable line
    expect(s.campaigns).toEqual([]);
    expect(s.file.lines).toEqual([]);
    expect(s.held).toEqual([]);
  });

  test("the figure never reaches a band: a pot of any volume leaves the statement's month lines and file as the file without pots", async () => {
    const store = await indexed(life());
    const withPots = await statementOf(store);
    const reg = await registry(store);
    store.db.run("DROP TABLE pots");
    const without = bdStatement({ indexer: store, prices: openDomain(":memory:", PRICES), params: PARAMS, asOf: asOfIndexer(store), registry: reg });
    expect(withPots.pots.length).toBe(1);
    expect(JSON.stringify([withPots.months, withPots.file, withPots.campaigns])).toBe(JSON.stringify([without.months, without.file, without.campaigns]));
  });

  test("with two BDs, a pot is listed for the one its creator is linked to, and only that one; forBd cuts the rest", async () => {
    const s = await statementOf(await indexed(life()), P.OPENER, addr(88));
    expect(s.pots.map((m) => [m.bd, m.volume_usd_micros])).toEqual([["bd-1", WHOLE.toString()]]);
    expect(forBd(s, "bd-1").pots).toHaveLength(1);
    expect(forBd(s, "bd-2").pots).toEqual([]);
    const other = await statementOf(await indexed(life()), addr(88), P.OPENER);
    expect(other.pots.map((m) => [m.bd, m.volume_usd_micros])).toEqual([["bd-2", WHOLE.toString()]]);
  });

  test("a creator nobody is linked to, a demonstration, a refund and an open pot are not listed", async () => {
    expect((await statementOf(await indexed(life()), addr(77))).pots).toEqual([]);
    for (const txs of [
      life("closed", true),
      life("closed", false, PotSettleMode.Refund),
      life("closed", false, PotSettleMode.OneSided),
    ]) {
      const store = await indexed(txs);
      // The demonstration's row is still in the file; the registry needs its opening time.
      expect((await statementOf(store)).pots).toEqual([]);
    }
  });

  test("a pot the indexer cannot tell is not a demonstration is not listed; a USDC pot is held apart, in no figure", async () => {
    const maybe = await indexed(life());
    maybe.db.run("UPDATE pots SET house_demo = NULL");
    expect((await statementOf(maybe)).pots).toEqual([]);
    const usdc = await indexed(life());
    usdc.db.run("UPDATE pots SET currency = 'Usdc'");
    const s = await statementOf(usdc);
    expect([s.pots, s.months]).toEqual([[], []]);
    expect(s.held).toHaveLength(1);
    expect(s.held[0]).toMatchObject({ bd: "bd-1", what: `${P.POT}:1` });
  });

  test("a file with no pots' tables changes nothing", async () => {
    const store = await indexed(life());
    const reg = await registry(store);
    store.db.run("DROP TABLE pots");
    const s = bdStatement({ indexer: store, prices: openDomain(":memory:", PRICES), params: PARAMS, asOf: asOfIndexer(store), registry: reg });
    expect([s.months, s.pots, s.held]).toEqual([[], [], []]);
  });
});

describe("the seeders' rebate pays a pot's seeder joins nothing", () => {
  const seeded = (extraFlags: number, n = 1) =>
    life().flatMap((tx, i) =>
      i === 5 ? [tx, P.landed(`s${n}`, 40 + n, [P.joined(100n + BigInt(n), addr(60), 1, P.SOL, { flags: extraFlags })], [P.POT, CAKE])] : [tx],
    );
  const rebateOf = async (store: Store) => seederRebateStatement({ indexer: store, asOf: asOfIndexer(store) });

  test("a seeder join of a finalized pot earns nothing until the founders rule on pots, whatever its time, currency or state", async () => {
    expect(SEEDER_REBATE_RATE.num).toBe(5n); // the campaigns' 0.05% is unchanged
    const plain = await rebateOf(await indexed(seeded(2)));
    expect([plain.lines, plain.file.lines, plain.held]).toEqual([[], [], []]);
    for (const mutate of [
      "UPDATE pots SET house_demo = 1",
      "UPDATE pots SET house_demo = NULL",
      "UPDATE pots SET settle_mode = 'Refund'",
      "UPDATE pots SET currency = 'Usdc'",
    ]) {
      const store = await indexed(seeded(2));
      store.db.run(mutate);
      const r = await rebateOf(store);
      expect([mutate, r.lines, r.file.lines, r.held]).toEqual([mutate, [], [], []]);
    }
    expect((await rebateOf(await indexed(seeded(0)))).lines).toEqual([]);
    expect((await rebateOf(await indexed(life()))).lines).toEqual([]);
  });
});
