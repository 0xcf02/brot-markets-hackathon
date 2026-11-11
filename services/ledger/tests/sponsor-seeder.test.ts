/**
 * Purpose: the sponsor's BD and the seeders' rebate (Sprint 32; bd/sponsor-bd.ts, seeders/rebate.ts), no cluster, on
 *          indexer files the real ingest built: a third-party prize pays its sponsor's BD 10% of Brot's part, rounded
 *          down, only once it settles with Brot's part kept (a Split, a one-sided pot), never when a void or a house
 *          cancel returned it, nor before it settles, to the BD's wallet in force at the settle; the creator's own
 *          prize, a prize added before the sponsor was registered and a sponsor without a BD pay nothing (Sprint 33);
 *          a seeder join earns 0.05% of its amount per campaign once it is finalized, rounded down; a void, a late
 *          seeder join, a seeder wallet's plain join and an open campaign earn none.
 * Version: 0.1.0 (Sprint 33: earned at the settle, on a part Brot keeps)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs); 33
 */
import { describe, expect, test } from "bun:test";

import { appendBdRecord, bdRegistryOf } from "../src/bd/registry";
import { brotKept, sponsorBdStatement } from "../src/bd/sponsor-bd";
import { appendSponsorRecord, sponsorRegistryOf } from "../src/bd/sponsors";
import { BD, SPONSORS } from "../src/domains";
import { seederRebateStatement } from "../src/seeders/rebate";
import { asOfIndexer } from "../src/statements/facts";
import { CURRENCY_UNKNOWN, lamportsOnly, usdcHeldCount, USDC_NOT_LAMPORTS } from "../src/statements/usdc-held";
import { openDomain } from "../src/store";
import { prizeAdded, prizeSettled } from "../../indexer/tests/fake-chain-v5";
import { addr, Chain, configWith, DAY, FEB, SOL, teamKey, USD } from "./statement-kit";

const [BD_WALLET, SPONSOR, SPONSOR2, CREATOR, SEEDER, BD_WALLET2] = [1, 2, 3, 4, 5, 6].map(addr);
const BROT = 750_000_001n;
const POT = 4n * BROT;

describe("the sponsor's BD", () => {
  test("Brot keeps its part on 0 or the pot part returned, never on the pot and Brot's part together", () => {
    expect(brotKept({ prize: POT, brot: BROT }, 0n)).toBe(true);
    expect(brotKept({ prize: POT, brot: BROT }, POT)).toBe(true);
    expect(brotKept({ prize: POT, brot: BROT }, POT + BROT)).toBe(false);
    expect(brotKept({ prize: POT, brot: 0n }, 0n)).toBe(false);
  });

  test("10% of Brot's part once the prize settles with it kept, to the BD's wallet at the settle", async () => {
    const team = await teamKey();
    const bds = openDomain(":memory:", BD);
    const sponsors = openDomain(":memory:", SPONSORS);
    const bd = async (kind: string, body: unknown, at: number) =>
      appendBdRecord(bds, await team.sign(bds, "bd", kind, "bd-1", body, at), team.options(at));
    const sp = async (kind: string, subject: string, body: unknown, at: number) =>
      appendSponsorRecord(
        sponsors,
        bdRegistryOf(bds),
        await team.sign(sponsors, "sponsors", kind, subject, body, at),
        team.options(at),
      );
    await bd("bd.register", { payout_wallet: BD_WALLET, referred_by: null }, FEB + 10);
    await sp("sponsor.register", "sponsor-1", { wallets: [SPONSOR], bd: "bd-1" }, FEB + 1_000);
    await sp("sponsor.register", "sponsor-2", { wallets: [SPONSOR2], bd: null }, FEB + 1_001);
    await bd("bd.wallet", { payout_wallet: BD_WALLET2 }, FEB + 3_000); // effective at FEB + 3,600
    const chain = new Chain();
    chain.add(FEB, [configWith()]);
    for (let n = 10; n <= 15; n++)
      chain.campaign({ address: addr(n), creator: CREATOR, openedAt: FEB + 500, joins: [] });
    const seqs = new Map<number, bigint>(); // each campaign's events in seq order, without a gap
    const seq = (c: number) => seqs.set(c, (seqs.get(c) ?? 0n) + 1n).get(c)!;
    const add = (c: number, who: string, creator: boolean, at: number) =>
      chain.add(at, [prizeAdded(addr(c), seq(c), who, creator, POT, BROT, 1)]);
    const settle = (c: number, who: string, returned: bigint, at: number) =>
      chain.add(at, [prizeSettled(addr(c), seq(c), who, returned)]);
    add(10, SPONSOR, false, FEB + 900); // before the sponsor's registration: nothing
    settle(10, SPONSOR, 0n, FEB + 5_000);
    add(11, SPONSOR, false, FEB + 2_000); // a Split: 0 returned, earns floor(10%) to the first wallet
    settle(11, SPONSOR, 0n, FEB + 3_100);
    add(12, SPONSOR, false, FEB + 2_000); // a void: the pot part and Brot's part returned, nothing
    settle(12, SPONSOR, POT + BROT, FEB + 5_000);
    add(13, SPONSOR, false, FEB + 2_000); // a one-sided pot: the pot part returned, earns, to the new wallet
    settle(13, SPONSOR, POT, FEB + 6_000);
    add(14, SPONSOR, false, FEB + 2_000); // not settled yet: nothing, not held
    add(15, CREATOR, true, FEB + 2_100); // the creator's own prize: not a sponsorship
    settle(15, CREATOR, 0n, FEB + 3_200);
    add(15, SPONSOR2, false, FEB + 2_200); // a sponsor without a BD
    settle(15, SPONSOR2, 0n, FEB + 5_000);
    const indexer = await chain.indexer();
    const s = sponsorBdStatement({
      ...{ indexer, asOf: asOfIndexer(indexer) },
      ...{ bds: bdRegistryOf(bds), sponsors: sponsorRegistryOf(sponsors) },
    });
    const sorted = [BD_WALLET, BD_WALLET2].sort();
    expect(s.file.lines as unknown[]).toEqual(
      sorted.map((wallet) => ({ wallet, earned: "75000000", components: { "sponsor-bd": "75000000" } })),
    );
    expect(s.lines.map((l) => [l.campaign.split(":")[0], l.wallet, l.earned])).toEqual([
      [addr(11), BD_WALLET, "75000000"],
      [addr(13), BD_WALLET2, "75000000"],
    ]);
    expect(s.held).toEqual([]);
  });

  test("a settle with no block time is held, and so is one whose add is not indexed", async () => {
    const chain = new Chain();
    chain.add(FEB, [configWith()]);
    chain.campaign({ address: addr(20), creator: CREATOR, openedAt: FEB + 500, joins: [] });
    chain.campaign({ address: addr(21), creator: CREATOR, openedAt: FEB + 500, joins: [] });
    chain.add(FEB + 600, [prizeAdded(addr(20), 1n, SPONSOR, false, POT, BROT, 1)]);
    chain.add(FEB + 700, [prizeSettled(addr(20), 2n, SPONSOR, 0n)], { untimed: true });
    chain.add(FEB + 800, [prizeSettled(addr(21), 1n, SPONSOR, 0n)]);
    const indexer = await chain.indexer();
    const s = sponsorBdStatement({
      ...{ indexer, asOf: asOfIndexer(indexer) },
      ...{
        bds: bdRegistryOf(openDomain(":memory:", BD)),
        sponsors: sponsorRegistryOf(openDomain(":memory:", SPONSORS)),
      },
    });
    expect(s.held.map((h) => h.reason)).toEqual([
      "the prize was added or settled with no block time",
      "the prize's add is not indexed",
    ]);
  });
});

describe("RT-1: a USDC campaign in the sponsor's BD and the seeders' rebate", () => {
  test("its prize's BD earns in USDC; its seeder joins are held; nothing is paid as lamports", async () => {
    // A registered BD for the sponsor: the prize would earn, so it is held (one with no BD is not, the reviews).
    const team = await teamKey();
    const bds = openDomain(":memory:", BD);
    const sponsors = openDomain(":memory:", SPONSORS);
    await appendBdRecord(
      bds,
      await team.sign(bds, "bd", "bd.register", "bd-1", { payout_wallet: BD_WALLET, referred_by: null }, FEB + 10),
      team.options(FEB + 10),
    );
    const sp = await team.sign(sponsors, "sponsors", "sponsor.register", "sponsor-1", { wallets: [SPONSOR], bd: "bd-1" }, FEB + 20);
    await appendSponsorRecord(sponsors, bdRegistryOf(bds), sp, team.options(FEB + 20));
    const chain = new Chain();
    chain.add(FEB, [configWith()]);
    chain.campaign({ address: addr(40), creator: CREATOR, openedAt: FEB + 500, joins: [], currency: 1 });
    // Added once the registry's records are in force (they take effect after the registry's delay).
    chain.add(FEB + 2_000, [prizeAdded(addr(40), 1n, SPONSOR, false, POT, BROT, 1)]);
    chain.add(FEB + 2_100, [prizeSettled(addr(40), 2n, SPONSOR, 0n)]);
    const t = FEB + DAY;
    chain.campaign({
      ...{ address: addr(41), creator: CREATOR, openedAt: t, id: 41n, outcome: 2, finalizedAt: t + 3_600, currency: 1 },
      joins: [
        { baker: SEEDER, side: 0, amount: 500n * USD, t: t + 1, usd: 500n * USD, flags: 2 },
        { baker: addr(30), side: 1, amount: 100n * USD, t: t + 2, usd: 100n * USD },
      ],
    });
    const indexer = await chain.indexer();
    const registries = { bds: bdRegistryOf(bds), sponsors: sponsorRegistryOf(sponsors) };
    const bd = sponsorBdStatement({ indexer, asOf: asOfIndexer(indexer), ...registries });
    // 2026-11-11 ("o BD deverá receber em USDC", Ronaldo): the BD earns 10% of Brot's part in USDC units, no lamport.
    expect(bd.file.lines as unknown[]).toEqual([{ wallet: BD_WALLET, earned: "0", earned_usdc: "75000000" }]);
    expect(bd.lines.map((l) => [l.currency, l.brot_lamports, l.earned])).toEqual([["USDC", `${BROT}`, "75000000"]]);
    expect(bd.held).toEqual([]);
    // With no BD for the sponsor nothing is owed, and nothing is held.
    const none = { bds: bdRegistryOf(openDomain(":memory:", BD)), sponsors: sponsorRegistryOf(openDomain(":memory:", SPONSORS)) };
    expect(sponsorBdStatement({ indexer, asOf: asOfIndexer(indexer), ...none }).file.lines).toEqual([]);
    // The seeders' rebate has no USDC rule yet: held, never paid as lamports.
    const rebate = seederRebateStatement({ indexer, asOf: asOfIndexer(indexer) });
    expect(rebate.file.lines).toEqual([]);
    expect(rebate.lines).toEqual([]);
    expect(rebate.held).toEqual([{ what: `${addr(41)}:1`, reason: USDC_NOT_LAMPORTS }]);
    expect(usdcHeldCount([...bd.held, ...rebate.held])).toBe(1);
  });
});

describe("RT-1: the opening's currency, read from the indexer's file", () => {
  test("SOL pays; USDC, an unknown currency and a missing row are held, each with its reason", () => {
    const file = (row: { currency: string } | null) =>
      ({ db: { prepare: () => ({ get: () => row }) } }) as unknown as Parameters<typeof lamportsOnly>[0];
    expect(lamportsOnly(file({ currency: "Sol" }))("a", 1)).toBeNull();
    expect(lamportsOnly(file({ currency: "Usdc" }))("a", 1)).toBe(USDC_NOT_LAMPORTS);
    expect(lamportsOnly(file({ currency: "unknown" }))("a", 1)).toBe(CURRENCY_UNKNOWN);
    expect(lamportsOnly(file(null))("a", 1)).toBe(CURRENCY_UNKNOWN);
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
