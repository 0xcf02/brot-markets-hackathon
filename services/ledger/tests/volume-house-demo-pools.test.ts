/**
 * Purpose: the ledger's counted volume and the seeders' rebate leave a HOUSE opening of kind 9 to 18 out (Sprint 54, lane qs; QUESTION-FORMATS-SPEC sections
 *          5.3, 7.9 and 7.6 [FD 2026-11-24, "1 opcao a, pode tirar"]; the program's `readers/demo_operators.rs` since Sprint 53): `campaignsOf` reads the flag
 *          from the opening's own origin, as the same seeder join earns 0.05% on a paid opening of the same kind and nothing on the house's, and a house
 *          opening of kind 0 is none (kind 0 has no demonstration). No cluster.
 * Version: 0.1.0
 * Sprint:  54 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { ReaderKind } from "@brot/sdk/read";

import { seederRebateStatement } from "../src/seeders/rebate";
import { campaignsOf } from "../src/statements/campaigns";
import { asOfIndexer } from "../src/statements/facts";
import { addr, Chain, configWith, DAY, FEB } from "./statement-kit";

const HOUSE = 2; // Origin::House
const SOL = 1_000_000_000n;
const USD = 1_000_000n;

describe("kinds 9 to 18 and the counted volume", () => {
  test("a house opening of a demonstration kind is one, a paid one of the same kind is not, a house kind 0 is not; the seeder's rebate follows", async () => {
    const chain = new Chain();
    chain.add(FEB, [configWith()]);
    const seeder = addr(50);
    const cases = [
      { kind: ReaderKind.DammV2FeesAtLeast, origin: HOUSE, demo: true },
      { kind: ReaderKind.DammV2FeesAtLeast, origin: 0, demo: false },
      { kind: ReaderKind.DbcGraduatedWithin, origin: HOUSE, demo: true },
      { kind: ReaderKind.ClockAtLeast, origin: HOUSE, demo: true },
      { kind: ReaderKind.PriceTouch, origin: HOUSE, demo: false },
    ];
    for (const [n, c] of cases.entries()) {
      const [address, t] = [addr(20 + n), FEB + (n + 1) * DAY];
      chain.campaign({
        ...{ address, creator: addr(40), openedAt: t, id: BigInt(n + 1), origin: c.origin, finalizedAt: t + 3_600 },
        opening: { kind: c.kind, metricAccount: addr(60 + n), target: 1_000n, feedId: new Uint8Array(32) },
        joins: [
          { baker: seeder, side: 0, amount: 2n * SOL, t: t + 1, usd: 300n * USD, flags: 2 },
          { baker: addr(30), side: 1, amount: SOL, t: t + 2, usd: 150n * USD },
        ],
      });
    }
    const indexer = await chain.indexer();
    expect(campaignsOf(indexer).map((c) => c.houseDemo)).toEqual(cases.map((c) => c.demo));
    const s = seederRebateStatement({ indexer, asOf: asOfIndexer(indexer) });
    // the same seeder join earns its 0.05% only where the opening is no demonstration: the paid kind 11 (index 1) and the house kind 0 (index 4)
    expect(s.lines.map((l) => l.campaign).sort()).toEqual([`${addr(21)}:1`, `${addr(24)}:1`].sort());
    expect(s.held).toEqual([]);
  });
});
