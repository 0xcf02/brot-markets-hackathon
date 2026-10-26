/**
 * Purpose: the sponsor's BD and the seeders' rebate (Sprint 32; bd/sponsor-bd.ts, seeders/rebate.ts), no cluster, on
 *          indexer files the real ingest built: a third-party prize pays its sponsor's BD 10% of Brot's part, rounded
 *          down, from the add whatever the outcome, to the BD's wallet then; the creator's own prize, a prize added
 *          before the sponsor was registered, a sponsor without a BD and a BD ended before the add pay nothing; a seeder
 *          join earns 0.05% of its amount per campaign once it is finalized, rounded down; a void, a late seeder join,
 *          a seeder wallet's plain join and an open campaign earn none.
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { describe, expect, test } from "bun:test";

import { appendBdRecord, bdRegistryOf } from "../src/bd/registry";
import { sponsorBdStatement } from "../src/bd/sponsor-bd";
import { appendSponsorRecord, sponsorRegistryOf } from "../src/bd/sponsors";
import { BD, SPONSORS } from "../src/domains";
import { seederRebateStatement } from "../src/seeders/rebate";
import { asOfIndexer } from "../src/statements/facts";
import { openDomain } from "../src/store";
import { prizeAdded } from "../../indexer/tests/fake-chain-v5";
import { addr, Chain, configWith, DAY, FEB, SOL, teamKey, USD } from "./statement-kit";

const [BD_WALLET, SPONSOR, SPONSOR2, CREATOR, SEEDER] = [addr(1), addr(2), addr(3), addr(4), addr(5)];

describe("the sponsor's BD", () => {
  test("10% of Brot's part of each third-party prize, from the add, to the BD's wallet then", async () => {
    const team = await teamKey();
    const bds = openDomain(":memory:", BD);
    const sponsors = openDomain(":memory:", SPONSORS);
    let t = FEB;
    const bd = async (kind: string, body: unknown) =>
      appendBdRecord(bds, await team.sign(bds, "bd", kind, "bd-1", body, (t += 10)), team.options(t));
    const sp = async (kind: string, subject: string, body: unknown, at: number) =>
      appendSponsorRecord(
        sponsors,
        bdRegistryOf(bds),
        await team.sign(sponsors, "sponsors", kind, subject, body, at),
        team.options(at),
      );
    await bd("bd.register", { payout_wallet: BD_WALLET, referred_by: null });
    await sp("sponsor.register", "sponsor-1", { wallets: [SPONSOR], bd: "bd-1" }, FEB + 1_000);
    await sp("sponsor.register", "sponsor-2", { wallets: [SPONSOR2], bd: null }, FEB + 1_001);
    const chain = new Chain();
    chain.add(FEB, [configWith()]);
    chain.campaign({ address: addr(10), creator: CREATOR, openedAt: FEB + 500, joins: [] });
    const add = (seq: bigint, who: string, creator: boolean, brot: bigint, at: number) =>
      chain.add(at, [{ ...prizeAdded(addr(10), seq, who, creator, 4n * brot, brot, 1) }]);
    add(1n, SPONSOR, false, 750_000_001n, FEB + 900); // before the sponsor's registration: nothing
    add(2n, SPONSOR, false, 750_000_001n, FEB + 2_000); // pays floor(10%) = 75,000,000
    add(3n, CREATOR, true, 750_000_000n, FEB + 2_100); // the creator's own prize: not a sponsorship
    add(4n, SPONSOR2, false, 750_000_000n, FEB + 2_200); // a sponsor without a BD
    const indexer = await chain.indexer();
    const s = sponsorBdStatement({
      ...{ indexer, asOf: asOfIndexer(indexer) },
      ...{ bds: bdRegistryOf(bds), sponsors: sponsorRegistryOf(sponsors) },
    });
    expect(s.file.lines as unknown[]).toEqual([
      { wallet: BD_WALLET, earned: "75000000", components: { "sponsor-bd": "75000000" } },
    ]);
    expect(s.lines.map((l) => [l.sponsor, l.earned])).toEqual([["sponsor-1", "75000000"]]);
  });
});

describe("the seeders' rebate", () => {
  test("0.05% of each seeder join once finalized, per campaign, rounded down; refunds, late and plain joins none", async () => {
    const chain = new Chain();
    chain.add(FEB, [configWith()]);
    const seeded = (n: number, outcome: 1 | 2 | 3, finalized: boolean, amount: bigint) =>
      chain.campaign({
        ...{ address: addr(20 + n), creator: CREATOR, openedAt: FEB + n * DAY, id: BigInt(n), outcome },
        joins: [
          { baker: SEEDER, side: 0, amount, t: FEB + n * DAY + 1, usd: 500n * USD, flags: 2 },
          { baker: SEEDER, side: 1, amount: SOL, t: FEB + n * DAY + 2, usd: 100n * USD }, // a plain join: no rebate
          { baker: addr(30), side: 1, amount: SOL, t: FEB + n * DAY + 3, usd: 100n * USD },
        ],
        finalizedAt: finalized ? FEB + n * DAY + 3_600 : undefined,
      });
    seeded(1, 2, true, 3_999_999_999n); // Split: floor(3,999,999,999 × 5 / 10,000) = 1,999,999
    seeded(2, 3, true, 5n * SOL); // a void refunds it whole: nothing
    seeded(3, 2, false, 5n * SOL); // not finalized yet: nothing
    const t = FEB + 4 * DAY;
    chain.campaign({
      ...{ address: addr(24), creator: CREATOR, openedAt: t, id: 4n, outcome: 1, finalizedAt: t + 3_600 },
      joins: [
        { baker: SEEDER, side: 0, amount: 2n * SOL, t: t + 1, usd: 300n * USD, flags: 2 }, // 1,000,000
        { baker: addr(30), side: 1, amount: SOL, t: t + 2, usd: 150n * USD },
        { baker: SEEDER, side: 0, amount: 9n * SOL, t: t + 60, usd: 1_350n * USD, flags: 2, late: true }, // refunded
      ],
    });
    const indexer = await chain.indexer();
    const s = seederRebateStatement({ indexer, asOf: asOfIndexer(indexer) });
    expect(s.file.lines as unknown[]).toEqual([
      { wallet: SEEDER, earned: "2999999", components: { rebate: "2999999" } },
    ]);
    expect(s.lines.map((l) => [l.seeded, l.rebate])).toEqual([
      ["3999999999", "1999999"],
      ["2000000000", "1000000"],
    ]);
    expect(s.held).toEqual([]);
  });
});
