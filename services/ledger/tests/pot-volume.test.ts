/**
 * Purpose: the ledger's counted volume counts pots (Sprint 51, lane qs, carried from Sprint 50's open items; QUESTION-FORMATS-
 *          SPEC 1.0.5 sections 7.6 and 7.9 rule 6; services/ledger/src/statements/pot-joins.ts), on the indexer's file of question
 *          63's life: a finalized Split pot adds its on-time joins valued at the program's `usd_micros`, leaving out the opener's
 *          own joins, voucher-funded and seeder joins and the BD's wallets; a join the program did not price is held (a lower
 *          bound) until the price ledger can value it; a late join (the program's own rule, join by join) counts nothing and
 *          the others count; a USDC pot counts at its joins' usd_micros; a demonstration and a refunded pot count nothing; a
 *          file with no pots' tables counts none. The Levain goals add a creator's
 *          own pots to its volume and wallets, by the same function. No cluster.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { PotSettleMode } from "@brot/sdk/read";

import { PRICES, BD } from "../src/domains";
import { bdRegistryOf } from "../src/bd/registry";
import { levainGoals } from "../src/levain/goals";
import { paramsFromConfig } from "../src/prices/valuation";
import { countedPots } from "../src/statements/pot-joins";
import { openDomain } from "../src/store";
import { indexed } from "../../indexer/tests/cake-born";
import { ADDR } from "../../indexer/tests/fake-chain";
import * as P from "../../indexer/tests/pot-chain";
import { CAKE, life, T } from "../../indexer/tests/pot-life";

const PARAMS = paramsFromConfig({ entryPriceMaxAge: 120, maxPriceConfBps: 50 });
const prices = () => openDomain(":memory:", PRICES);
const count = async (txs: ReturnType<typeof life>, excluded = new Map<string, number>()) => {
  const store = await indexed(txs);
  return { store, pots: countedPots(store, excluded, prices(), PARAMS) };
};
/** The fake chain prices a join at `amount / 10,000` micro-dollars: question 63's four joins are US$0.35 from two wallets. */
const WHOLE = (P.SOL + P.SOL + P.SOL + P.SOL / 2n) / 10_000n;
const extra = (n: number, events: ReturnType<typeof P.joined>[]) => P.landed(`x${n}`, 40 + n, events, [P.POT, CAKE]);

describe("a pot's counted volume", () => {
  test("every on-time join of a finalized Split pot at its program value, from its distinct wallets", async () => {
    const { pots } = await count(life());
    expect(pots).toHaveLength(1);
    expect(pots[0]).toMatchObject({ pot: P.POT, opening: 1, creator: P.OPENER });
    expect([pots[0]!.counted.usdMicros, pots[0]!.counted.wallets.size, pots[0]!.counted.held]).toEqual([
      WHOLE,
      2,
      null,
    ]);
  });

  test("the opener's own join, a voucher-funded one and a seeder's are left out, and so is a BD's wallet", async () => {
    const txs = life();
    txs.splice(
      5,
      0,
      extra(1, [P.joined(100n, P.OPENER, 1, P.SOL)]),
      extra(2, [P.joined(101n, T.A, 1, P.SOL, { flags: 4 })]),
    );
    txs.splice(7, 0, extra(3, [P.joined(102n, P.BAKER_B, 1, P.SOL, { flags: 2 })]));
    const { pots } = await count(txs);
    expect([pots[0]!.counted.usdMicros, pots[0]!.counted.wallets.size]).toEqual([WHOLE, 2]); // the extras add nothing
    const bd = await count(life(), new Map([[T.A, 0]]));
    expect([bd.pots[0]!.counted.usdMicros, [...bd.pots[0]!.counted.wallets]]).toEqual([
      (P.SOL + P.SOL / 2n) / 10_000n,
      [T.B],
    ]);
  });

  test("a join the program did not price is held, a lower bound, until the price ledger can value it", async () => {
    const txs = life();
    txs.splice(5, 0, extra(1, [P.joined(100n, ADDR_C, 2, P.SOL, { flags: 8, usdMicros: 0n })]));
    const { pots } = await count(txs);
    expect(pots[0]!.counted.usdMicros).toBe(WHOLE); // the unpriced join adds nothing yet
    expect(pots[0]!.counted.held).toContain("join");
  });

  test("a demonstration and a refund count nothing, and a file with no pots' tables counts none", async () => {
    for (const txs of [
      life("closed", true),
      life("closed", false, PotSettleMode.OneSided),
      life("closed", false, PotSettleMode.Refund),
    ])
      expect((await count(txs)).pots).toEqual([]);
    const store = await indexed(life());
    store.db.run("DROP TABLE pots");
    expect(countedPots(store, new Map(), prices(), PARAMS)).toEqual([]);
  });

  /** A `CakeRecorded` of `what` with the Cake's `info_at`, in the opening's slots; joins `seq` moved to `joinedAt`. */
  async function withInfo(what: number, infoAt: bigint, moved: Record<number, bigint> = {}) {
    const store = await indexed(life());
    const slot = (store.db.query("SELECT opened_slot FROM pots").get() as { opened_slot: number }).opened_slot + 1;
    store.db.run(
      `INSERT INTO events (signature, ix_index, inner_index, slot, ord, block_time, name, subject, data, raw)
       VALUES ('rec', 0, 0, ?, 99, 1, 'CakeRecorded', ?, ?, '')`,
      [slot, P.POT, JSON.stringify({ owner: P.POT, what, infoAt: String(infoAt) })],
    );
    for (const [seq, at] of Object.entries(moved))
      store.db.run(
        `UPDATE events SET data = json_set(data, '$.joinedAt', ?) WHERE name = 'PotJoined' AND json_extract(data, '$.seq') = ?`,
        [String(at), String(seq)],
      );
    return countedPots(store, new Map(), prices(), PARAMS)[0]!.counted;
  }
  const HALF = P.SOL / 2n / 10_000n; // the fourth join's value: US$0.0.. of the half SOL, the one a late join takes off

  test("a late join counts nothing and every other join counts, as a campaign's do: one late join does not hold the pot", async () => {
    // Touch race: late from 180 s before `info_at`. The fourth join (joined at +500) and the third (+250) are late for a touch at +281 + ...
    const none = await withInfo(3, P.OPENS + 281n); // late from OPENS + 101: every join (at +100) is on time
    expect([none.usdMicros, none.held]).toEqual([WHOLE, null]);
    const one = await withInfo(3, P.OPENS + 281n, { 4: P.OPENS + 500n });
    expect([one.usdMicros, one.wallets.size]).toEqual([WHOLE - HALF, 2]); // the half-SOL join is returned whole
    // Any other format: late from `info_at` itself, so a join 30 s before it counts, and one at it does not.
    const plain = await withInfo(2, P.OPENS + 281n, { 3: P.OPENS + 250n, 4: P.OPENS + 281n });
    expect(plain.usdMicros).toBe(WHOLE - HALF);
    const race = await withInfo(3, P.OPENS + 281n, { 3: P.OPENS + 250n, 4: P.OPENS + 281n });
    expect(race.usdMicros).toBe(WHOLE - HALF - P.SOL / 10_000n); // the third join, 31 s before, is inside the touch race's 180 s
  });

  test("a USDC pot counts at its joins' usd_micros, the rate a campaign's USDC join counts", async () => {
    const usdc = await indexed(life());
    usdc.db.run("UPDATE pots SET currency = 'Usdc'");
    const counted = countedPots(usdc, new Map(), prices(), PARAMS)[0]!.counted;
    expect([counted.usdMicros, counted.wallets.size]).toEqual([WHOLE, 2]);
  });
});

describe("the Levain goals count a creator's pots", () => {
  test("the volume and the wallets of its own pots reach the progress, the others' do not", async () => {
    const store = await indexed(life());
    // Two creators hold Levain credits granted before the pot opened (the grant's block time is the pot's, minus a day).
    const opensAt = (store.db.query("SELECT opens_at FROM pots").get() as { opens_at: number }).opens_at;
    for (const [n, creator] of [P.OPENER, ADDR(9)].entries()) {
      store.db.run(
        `INSERT INTO credits (creator, loaf, batch, bakery, level, expires_at, revision, set_by, rent_payer, grants, updated_slot, closed)
         VALUES (?, 5, 0, 0, 1, 1900000000, 1, ?, ?, 1, 1, 0)`,
        [creator, P.SPONSOR, P.SPONSOR],
      );
      store.db.run(
        `INSERT INTO events (signature, ix_index, inner_index, slot, ord, block_time, name, subject, data, raw)
         VALUES (?, 0, 0, 1, ?, ?, 'CreditsSet', ?, '{}', '')`,
        [`grant${n}`, n, opensAt - 86_400, creator],
      );
    }
    const goals = levainGoals({
      ...{ indexer: store, prices: prices(), params: PARAMS, bds: bdRegistryOf(openDomain(":memory:", BD)) },
      asOf: { slot: 1n, chainTime: opensAt + 86_400, genesis: "test" },
    });
    const byCreator = Object.fromEntries(goals.progress.map((p) => [p.creator, [p.volume_usd_micros, p.wallets]]));
    expect(byCreator).toEqual({ [P.OPENER]: [WHOLE.toString(), 2], [ADDR(9)]: ["0", 0] });
  });
});

const ADDR_C = ADDR(7);
