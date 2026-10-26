/**
 * Purpose: indexer v3 on the v5 events (V5-PROGRAM-SPEC 1.0 §3, §5.5 to §5.10, §6; Sprint 31), no cluster: a Loaf
 *          campaign with a third-party prize, a sponsor's entry, a seeder's, a Turbo join, a join whose price was
 *          missing, a voucher's join, the house opener's entry and a late join, resolved YES on its price, tallied,
 *          finalized as a Split, paid and collected: its row's v5 terms and totals, each entry's flags, the
 *          settlements, the prize's row, the voucher's life and the Crumbs inputs of its losing side; a credit
 *          campaign cancelled before its first entry; a creator's credits granted then closed; a voucher reclaimed;
 *          a held Crumbs input when the tally disagrees; every v5 event stored and revived exactly.
 * Version: 0.0.1
 * Sprint:  31 (indexer v3)
 */
import { describe, expect, test } from "bun:test";
import { SettleMode } from "@brot/sdk/read";

import { revive, STORED_EVENT, type StoredEvent } from "../src/codec";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { ADDR, lateTallied, noLive, scripted, SOL, txOf, type Script } from "./fake-chain";
import * as V from "./fake-chain-v5";

/** A valid 32-byte address for one base58 character. */
const AT = (c: string) => `${"1".repeat(31)}${c}`;
const [C1, C2, SPONSOR, SEEDER, BAKER, BAKER2] = [ADDR(2), ADDR(4), ADDR(5), ADDR(6), ADDR(7), AT("A")];
const [TEAM, OPENER, VOUCHER, VOUCHER2, KOL, C3, SEALER] = [
  AT("B"),
  AT("C"),
  AT("D"),
  AT("E"),
  AT("F"),
  AT("G"),
  AT("H"),
];
const T0 = 1_800_000_000n;
const F = V.JOIN_FLAGS;

const chain = (): Script => ({
  txs: [
    txOf("a", 9, [V.rolesSet([TEAM], OPENER), V.voucherLoaded(VOUCHER, BAKER2, TEAM, SOL / 5n)]),
    txOf("b", 11, [V.openedV5(C1)]),
    txOf("c", 12, [V.prizeAdded(C1, 1n, SPONSOR, false, 4_250_000_000n, 750_000_000n, 1)]),
    txOf("d", 13, [V.join(C1, 2n, SPONSOR, 0, SOL, [SOL, 0n])]),
    txOf("e", 14, [V.join(C1, 3n, SEEDER, 1, 2n * SOL, [SOL, 2n * SOL], { flags: F.seeder, usd: 200_000_000n })]),
    txOf("f", 15, [
      V.join(C1, 4n, BAKER, 1, SOL, [SOL, 3n * SOL], { flags: F.turbo, turbo: SOL / 20n, usd: 100_000_000n }),
    ]),
    txOf("g", 16, [V.join(C1, 5n, BAKER, 1, SOL / 2n, [SOL, 3_500_000_000n], { flags: F.priceMissing })]),
    txOf("h", 17, [V.voucherUsed(C1, 6n, BAKER2, 1, SOL / 5n, [SOL, 3_700_000_000n], VOUCHER)]),
    txOf("i", 18, [V.join(C1, 7n, OPENER, 0, SOL, [2n * SOL, 3_700_000_000n], { usd: 100_000_000n })]),
    txOf("j", 19, [V.join(C1, 8n, BAKER, 1, 300_000_000n, [2n * SOL, 4n * SOL], { usd: 30_000_000n })]),
    txOf("k", 20, [V.resolvedYes(C1, 9n, T0 + 19n)]),
    txOf("l", 21, [lateTallied(C1, 10n, BAKER, 0n, 300_000_000n)]),
    txOf("m", 22, [
      V.finalizedV5(
        ...[C1, 11n, SettleMode.Split, { winning: 0n, losing: SOL / 20n, fee: SOL / 100n, distributable: 0n }],
        4_250_000_000n,
      ),
    ]),
    txOf("n", 23, [
      V.entrySettled(C1, 12n, SPONSOR, 2n * SOL, SettleMode.Split),
      V.entrySettled(C1, 13n, BAKER2, 0n, SettleMode.Split, 0n, SOL / 5n), // a losing voucher join: its principal
    ]),
    txOf("o", 24, [V.feeCollected(C1, 14n, 380_000_000n, 50_000_000n, SOL / 100n)]),
    txOf("p", 25, [V.prizeSettled(C1, 15n, SPONSOR, 0n)]),
    txOf("q", 26, [V.openedV5(C2, { id: 8n, origin: 1, creditUsed: true, creator: KOL })]),
    txOf("r", 27, [V.cancelledBy(C2, 1n, KOL, true)]),
    txOf("s", 28, [V.creditsSet(KOL, TEAM, 5, 1), V.voucherLoaded(VOUCHER2, BAKER, TEAM, SOL)]),
    txOf("t", 29, [V.creditsClosed(KOL, TEAM), V.voucherReclaimed(VOUCHER2, BAKER, TEAM, SOL)]),
    txOf("u", 30, [V.openedV5(C3, { id: 9n })]),
    txOf("v", 31, [V.sealedHeld(C3, 1n, SEALER), V.join(C3, 2n, SEALER, 0, SOL, [SOL, 0n], { usd: 150_000_000n })]),
  ],
});

async function ingested() {
  const store = openStore(":memory:");
  const ingest = createIngest(scripted(chain()).rpc, store, { readLive: noLive, pageSize: 1_000 });
  expect(await ingest.refresh()).toMatchObject({ processed: 22, gaps: [] });
  return store;
}

const rows = (store: ReturnType<typeof openStore>, sql: string, ...args: (string | number)[]) =>
  store.db.query(sql).all(...args) as Record<string, unknown>[];

describe("indexer v3 on the v5 events", () => {
  test("the campaign's v5 terms and totals, folded from its events", async () => {
    const store = await ingested();
    const [c] = rows(store, "SELECT * FROM campaigns WHERE address = ?", C1);
    expect(c).toMatchObject({
      ...{ origin: "Paid", tier: "Loaf", currency: "Sol", review_window_secs: 21_600, turbo_surcharge_bps: 500 },
      ...{ turbo_fee_bps: 2_000, sponsor_prize_bps: 8_500, question: C1, question_key: "07".repeat(32) },
      ...{ sponsors_count: 1, sponsor_prize_lamports: "4250000000", sponsor_brot_lamports: "750000000" },
      ...{ seeder_no: "2000000000", seeder_yes: "0", turbo_no: "50000000", voucher_no: "200000000" },
      ...{ late_no: "300000000", resolved_publish_time: Number(T0) + 19, settle_mode: "Split", outcome: "Yes" },
      ...{
        turbo_losing: "50000000",
        turbo_fee: "10000000",
        fee_collected: "380000000",
        turbo_fee_collected: "10000000",
      },
      ...{ house_share: "50000000", voucher_to_fee: "200000000", finalized_sponsor_prize_lamports: "4250000000" },
      ...{ entries_open: 3, status: "Settling", cancelled: 0 },
    });
  });

  test("each entry's flags: sponsor, seeder, Turbo, price missing, voucher, house, late", async () => {
    const store = await ingested();
    const got = rows(
      store,
      `SELECT seq, baker, is_sponsor, is_seeder, is_turbo, price_missing, is_voucher, voucher, is_house, late,
         turbo_amount, usd_micros FROM entries WHERE campaign = ? ORDER BY seq`,
      C1,
    );
    expect(
      got.map((r) => [r.seq, r.is_sponsor, r.is_seeder, r.is_turbo, r.price_missing, r.is_voucher, r.is_house, r.late]),
    ).toEqual([
      [2, 1, 0, 0, 0, 0, 0, 0],
      [3, 0, 1, 0, 0, 0, 0, 0],
      [4, 0, 0, 1, 0, 0, 0, 0],
      [5, 0, 0, 0, 1, 0, 0, 0],
      [6, 0, 0, 0, 0, 1, 0, 0],
      [7, 0, 0, 0, 0, 0, 1, 0],
      [8, 0, 0, 0, 0, 0, 0, 1],
    ]);
    expect(got[4]).toMatchObject({ voucher: VOUCHER, baker: BAKER2 });
    expect(got[2]).toMatchObject({ turbo_amount: "50000000", usd_micros: "100000000" });
    // A third-party prize's sponsor is a sponsor; a sealed entry's maker is sealed, never a sponsor (the fix round).
    const flags = "SELECT baker, is_sponsor, is_sealed FROM entries WHERE campaign = ? ORDER BY seq LIMIT 1";
    expect(rows(store, flags, C1)).toEqual([{ baker: SPONSOR, is_sponsor: 1, is_sealed: 0 }]);
    expect(rows(store, flags, C3)).toEqual([{ baker: SEALER, is_sponsor: 0, is_sealed: 1 }]);
  });

  test("the Crumbs inputs of the losing side: own on-time lamports, their USD, the missing prices apart", async () => {
    const store = await ingested();
    const got = rows(store, "SELECT * FROM crumbs_inputs WHERE campaign = ? ORDER BY baker", C1);
    const by = Object.fromEntries(got.map((r) => [r.baker as string, r]));
    expect(Object.keys(by).sort()).toEqual([BAKER, BAKER2, SEEDER].sort());
    expect(by[BAKER]).toMatchObject({
      ...{ losing_side: "No", losing_lamports: "1500000000", usd_micros: "100000000", missing_joins: 1 },
      ...{ missing_lamports: "500000000", excluded_lamports: "300000000", state: "counted", reason: null },
    });
    expect(by[SEEDER]).toMatchObject({ losing_lamports: "0", excluded_lamports: "2000000000", state: "counted" });
    expect(by[BAKER2]).toMatchObject({ losing_lamports: "0", excluded_lamports: "200000000", state: "counted" });
  });

  test("the settlements, the prize's row, the voucher's life, the credits and a cancelled credit campaign", async () => {
    const store = await ingested();
    expect(rows(store, "SELECT recipient, role, paid FROM settlements WHERE campaign = ? ORDER BY seq", C1)).toEqual([
      { recipient: SPONSOR, role: "baker", paid: "2000000000" },
      { recipient: BAKER2, role: "baker", paid: "0" },
      { recipient: SPONSOR, role: "sponsor", paid: "0" },
    ]);
    expect(rows(store, "SELECT sponsor, is_creator, settled, prize_lamports FROM sponsor_prizes")).toEqual([
      { sponsor: SPONSOR, is_creator: 0, settled: 1, prize_lamports: "4250000000" },
    ]);
    expect(rows(store, "SELECT voucher, generation, state, campaign, opening FROM vouchers ORDER BY voucher")).toEqual([
      { voucher: VOUCHER, generation: 1, state: "spent", campaign: C1, opening: 1 },
      { voucher: VOUCHER2, generation: 1, state: "reclaimed", campaign: null, opening: null },
    ]);
    expect(rows(store, "SELECT creator, loaf, revision, grants, closed, set_by FROM credits")).toEqual([
      { creator: KOL, loaf: 5, revision: 1, grants: 1, closed: 1, set_by: TEAM },
    ]);
    const [c2] = rows(store, "SELECT * FROM campaigns WHERE address = ?", C2);
    expect(c2).toMatchObject({
      ...{ origin: "Credit", credit_used: 1, cancelled: 1, credit_burned: 1, status: "Settled" },
      ...{ outcome: "Void", void_reason: "CreatorCancelled", settle_mode: "Refund", creator_is_team: 0 },
    });
  });

  test("a baker whose late joins differ from the program's tally is held, never counted", async () => {
    const script = chain();
    script.txs[11] = txOf("l", 21, [lateTallied(C1, 10n, BAKER, 0n, 0n)]);
    const store = openStore(":memory:");
    await createIngest(scripted(script).rpc, store, { readLive: noLive, pageSize: 1_000 }).refresh();
    const [held] = rows(store, "SELECT state, reason FROM crumbs_inputs WHERE baker = ? AND campaign = ?", BAKER, C1);
    expect(held).toEqual({ state: "held", reason: expect.stringContaining("differ from LateTallied") });
  });

  test("every v5 event is stored with its record and revived exactly (the v3 codec)", async () => {
    const store = await ingested();
    const names = rows(store, "SELECT DISTINCT name FROM events ORDER BY name").map((r) => r.name);
    for (const name of ["CreditsSet", "CreditsClosed", "CampaignCancelled", "SponsorPrizeAdded", "SponsorPrizeSettled"])
      expect(names).toContain(name);
    for (const name of ["VoucherLoaded", "VoucherUsed", "VoucherReclaimed"]) expect(names).toContain(name);
    const stored = store.db.query(`SELECT ${STORED_EVENT}, subject, name FROM events`).all() as (StoredEvent & {
      subject: string | null;
      name: string;
    })[];
    for (const row of stored) expect(revive(row).name as string).toBe(row.name);
    const subjects = stored.filter((r) => r.subject !== null).map((r) => [r.name, r.subject]);
    expect(subjects).toContainEqual(["CreditsSet", KOL]);
    expect(subjects).toContainEqual(["VoucherUsed", VOUCHER]);
  });
});
