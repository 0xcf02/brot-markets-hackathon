/**
 * Purpose: the BD statement and the seeders' rebate count pots (Sprint 52, lane qs, carried from Sprint 51's "what waits"; services/ledger/
 *          src/bd/pot-volume.ts, statements/pot-seeded.ts), on the indexer's file of question 63's life: a finalized Split pot of a
 *          creator a BD is linked to adds its volume to the BD's month, so to the band, once, in the UTC month it was finalized, with no
 *          commission of its own; a house demonstration, a pot the indexer cannot tell is not one (`house_demo` null) and a refunded
 *          pot add nothing; a USDC pot is held apart; a pot of a creator nobody is linked to adds nothing. The rebate: a seeder join
 *          of a finalized pot earns 0.05% of its amount, once, rounded down; a late one, a USDC pot, a demonstration and a pot with
 *          `house_demo` null earn none, and a pot with no seeder join changes nothing (a file with no pots' tables either). No cluster.
 * Version: 0.1.0
 * Sprint:  52 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { PotSettleMode } from "@brot/sdk/read";

import { appendBdRecord, bdRegistryOf } from "../src/bd/registry";
import { bdStatement } from "../src/bd/statement";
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

describe("the BD statement counts a linked creator's pots", () => {
  test("a finalized Split pot's volume reaches the BD's month, once, with no commission of its own", async () => {
    const s = await statementOf(await indexed(life()));
    expect(s.months).toHaveLength(1);
    expect(s.months[0]).toMatchObject({ bd: "bd-1", volume_usd_micros: WHOLE.toString(), held: null });
    expect(s.campaigns).toEqual([]);
    expect(s.file.lines).toEqual([]);
    expect(s.held).toEqual([]);
  });

  test("with two BDs, a pot counts for the one its creator is linked to, and only that one", async () => {
    const s = await statementOf(await indexed(life()), P.OPENER, addr(88));
    expect(s.months.map((m) => [m.bd, m.volume_usd_micros])).toEqual([["bd-1", WHOLE.toString()]]);
    const other = await statementOf(await indexed(life()), addr(88), P.OPENER);
    expect(other.months.map((m) => [m.bd, m.volume_usd_micros])).toEqual([["bd-2", WHOLE.toString()]]);
  });

  test("a creator nobody is linked to, a demonstration, a refund and an open pot add nothing", async () => {
    expect((await statementOf(await indexed(life()), addr(77))).months).toEqual([]);
    for (const txs of [
      life("closed", true),
      life("closed", false, PotSettleMode.Refund),
      life("closed", false, PotSettleMode.OneSided),
    ]) {
      const store = await indexed(txs);
      // The demonstration's row is still in the file; the registry needs its opening time.
      expect((await statementOf(store)).months).toEqual([]);
    }
  });

  test("a pot the indexer cannot tell is not a demonstration counts nothing; a USDC pot is held apart, in no volume", async () => {
    const maybe = await indexed(life());
    maybe.db.run("UPDATE pots SET house_demo = NULL");
    expect((await statementOf(maybe)).months).toEqual([]);
    const usdc = await indexed(life());
    usdc.db.run("UPDATE pots SET currency = 'Usdc'");
    const s = await statementOf(usdc);
    expect(s.months).toEqual([]);
    expect(s.held).toHaveLength(1);
    expect(s.held[0]).toMatchObject({ bd: "bd-1", what: `${P.POT}:1` });
  });

  test("a file with no pots' tables changes nothing", async () => {
    const store = await indexed(life());
    const reg = await registry(store);
    store.db.run("DROP TABLE pots");
    const s = bdStatement({ indexer: store, prices: openDomain(":memory:", PRICES), params: PARAMS, asOf: asOfIndexer(store), registry: reg });
    expect([s.months, s.held]).toEqual([[], []]);
  });
});

describe("the seeders' rebate counts a pot's seeder joins", () => {
  const seeded = (extraFlags: number, n = 1) =>
    life().flatMap((tx, i) =>
      i === 5 ? [tx, P.landed(`s${n}`, 40 + n, [P.joined(100n + BigInt(n), addr(60), 1, P.SOL, { flags: extraFlags })], [P.POT, CAKE])] : [tx],
    );
  const rebateOf = async (store: Store) => seederRebateStatement({ indexer: store, asOf: asOfIndexer(store) });
  const RATE = (P.SOL * SEEDER_REBATE_RATE.num) / SEEDER_REBATE_RATE.den;

  test("0.05% of a seeder join of a finalized pot, rounded down, once; a plain or voucher join earns none", async () => {
    const r = await rebateOf(await indexed(seeded(2)));
    expect(r.lines).toEqual([
      { campaign: `${P.POT}:1`, wallet: addr(60), seeded: P.SOL.toString(), rebate: RATE.toString(), finalized_slot: expect.any(Number) },
    ]);
    expect(r.file.lines).toHaveLength(1);
    expect((await rebateOf(await indexed(seeded(0)))).lines).toEqual([]);
    expect((await rebateOf(await indexed(life()))).lines).toEqual([]);
  });

  test("a seeder join that is late (the program's own rule, from the Cake's info_at) earns none; one before it earns", async () => {
    const withInfo = async (infoAt: bigint) => {
      const store = await indexed(seeded(2));
      const slot = (store.db.query("SELECT opened_slot FROM pots").get() as { opened_slot: number }).opened_slot + 1;
      store.db.run(
        `INSERT INTO events (signature, ix_index, inner_index, slot, ord, block_time, name, subject, data, raw)
         VALUES ('rec', 0, 0, ?, 99, 1, 'CakeRecorded', ?, ?, '')`,
        [slot, P.POT, JSON.stringify({ owner: P.POT, what: 2, infoAt: String(infoAt) })],
      );
      return (await rebateOf(store)).lines;
    };
    expect(await withInfo(P.OPENS + 50n)).toEqual([]); // every join (at +100) is at or after it: late
    expect(await withInfo(P.OPENS + 500n)).toHaveLength(1);
  });

  test("a demonstration, a pot with house_demo null, a refund and an open pot earn none; a USDC pot is held, never lamports", async () => {
    const demo = await indexed(seeded(2));
    demo.db.run("UPDATE pots SET house_demo = 1");
    expect((await rebateOf(demo)).lines).toEqual([]);
    const maybe = await indexed(seeded(2));
    maybe.db.run("UPDATE pots SET house_demo = NULL");
    expect((await rebateOf(maybe)).lines).toEqual([]);
    const refund = await indexed(seeded(2));
    refund.db.run("UPDATE pots SET settle_mode = 'Refund'");
    expect((await rebateOf(refund)).lines).toEqual([]);
    const usdc = await indexed(seeded(2));
    usdc.db.run("UPDATE pots SET currency = 'Usdc'");
    const r = await rebateOf(usdc);
    expect([r.lines, r.held.length]).toEqual([[], 1]);
  });
});
