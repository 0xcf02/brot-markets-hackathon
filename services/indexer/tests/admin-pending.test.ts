/**
 * Purpose: Brot's revenue on the way (the admin panel), no cluster: an open two-sided campaign gives its YES and NO
 *          figures (the house fee on the losing side, the creator's share from the pot, the opening fee); a recorded
 *          NO, a one-sided pot (each baker's one-sided fee, none for the first baker), a void by an outside cause (the
 *          opening fee) and by a house failure (nothing), a late entry left out of the losing side, and a house
 *          campaign's share counted with the fee (Sprint 25); and a campaign whose fee was collected, or that is
 *          closed, is not counted.
 * Version: 0.1.1 (Sprint 25: a house campaign's share, Brot's)
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19); 25
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { computeAdminMetrics } from "../src/admin/routes";
import { openStore } from "../src/db/store";
import { adminFile, NOW, SOL, sol, W } from "./admin-file";
import { addCampaign, addEntry, AT, SIGN } from "./rows";

describe("Brot's revenue on the way", () => {
  test("the shared file: B, open, is 0.6 SOL if YES wins and 0.8 if NO wins; A closed and C collected are out", () => {
    const { store, close } = adminFile();
    try {
      const p = computeAdminMetrics(store, NOW).pending;
      expect([p.recorded, p.recorded_campaigns, p.open_low, p.open_high, p.open_campaigns]).toEqual([
        ...["0", "0", sol(0.6), sol(0.8), "1"],
      ]);
      expect(p.campaigns.map((c) => [c.id, c.recorded, c.if_yes, c.if_no])).toEqual([
        ["11", false, sol(0.6), sol(0.8)],
      ]);
    } finally {
      close();
    }
  });

  const dir = mkdtempSync(join(tmpdir(), "brot-indexer-admin-"));
  const store = openStore(join(dir, "index.sqlite"));
  afterAll(() => (store.close(), rmSync(dir, { recursive: true, force: true })));
  let n = 0;
  const set = (address: string, sql: string, values: (string | number)[] = []) =>
    store.db.run(`UPDATE campaigns SET ${sql} WHERE address = ?`, [...values, address]);
  const event = (address: string, name: string, data: Record<string, string>) =>
    store.db.run(
      `INSERT INTO events (signature, ix_index, inner_index, slot, ord, block_time, name, campaign, opening, seq, data, raw)
       VALUES (?, 0, 0, 970, ?, ?, ?, ?, 1, ?, ?, 'x')`,
      [SIGN(`event${++n}`), 970 + n, NOW, name, address, 700 + n, JSON.stringify(data)],
    );
  const late = (address: string, baker: string, lateNo: bigint) =>
    event(address, "LateTallied", { baker, lateYesAdded: "0", lateNoAdded: String(lateNo) });

  test("recorded results, one-sided fees, voids and late entries, each as collect_fee would take it", () => {
    // R1, in review, NO won: YES lost 2 SOL, so 0.2 SOL of fee (the creator's 0.05 comes from the pot) + 0.5 opening.
    const r1 = addCampaign(store, { address: AT(2), id: "41", status: "InReview", outcome: "No" });
    addEntry(store, r1, W(1), "Yes", 2n * SOL);
    addEntry(store, r1, W(2), "No", 3n * SOL);
    // R2, paying out one-sided: the first baker pays nothing, the other 1% of 2 SOL; + 0.5 opening.
    const r2 = addCampaign(store, {
      address: AT(3),
      id: "42",
      status: "Settling",
      outcome: "Yes",
      settle_mode: "OneSided",
    });
    addEntry(store, r2, W(3), "Yes", SOL);
    addEntry(store, r2, W(4), "Yes", 2n * SOL);
    set(AT(3), "outcome = 'Yes'");
    store.db.run("UPDATE entries SET is_first = 1 WHERE campaign = ? AND baker = ?", [AT(3), W(3)]);
    // R3 and R4, voided: an outside cause keeps the 0.5 opening fee, a house failure gives it back.
    for (const [at, id, reason] of [
      [AT(4), "43", "StaleFeed"],
      [AT(5), "44", "TeamHouseFailure"],
    ] as const) {
      const v = addCampaign(store, { address: at, id, status: "InReview", outcome: "Void", void_reason: reason });
      addEntry(store, v, W(5), "Yes", SOL);
    }
    // R5, a house campaign, YES won: NO holds 2 SOL, 1 of them late, so the fee is on 1 SOL only, 0.1 SOL, and the
    // house's 1% share of the 2 SOL pot, 0.02 SOL, goes to Brot with it (Sprint 25).
    const free = { creator_is_team: 1, opening_fee_lamports: "0", prize_lamports: "0", opening_paid_lamports: "0" };
    const r5 = addCampaign(store, { address: AT(6), id: "45", status: "InReview", outcome: "Yes", ...free });
    addEntry(store, r5, W(6), "Yes", SOL);
    addEntry(store, r5, W(7), "No", 2n * SOL);
    late(AT(6), W(7), SOL);
    // R6, closed, and R7, paying out with its fee already collected: neither counts.
    const r6 = addCampaign(store, { address: AT(7), id: "46", status: "Settled", outcome: "No", closed: 1 });
    addEntry(store, r6, W(8), "Yes", SOL);
    const r7 = addCampaign(store, {
      address: AT(8),
      id: "47",
      status: "Settling",
      outcome: "No",
      settle_mode: "Split",
    });
    addEntry(store, r7, W(8), "Yes", SOL);
    addEntry(store, r7, W(9), "No", SOL);
    event(AT(8), "FeeCollected", { amount: "600000000", openingFeeKept: "500000000" });

    const p = computeAdminMetrics(store, NOW).pending;
    expect(p.campaigns.every((c) => c.recorded && c.if_yes === c.if_no)).toBe(true);
    expect(p.campaigns.map((c) => [c.id, c.if_yes])).toEqual([
      ["41", sol(0.7)],
      ["42", sol(0.52)],
      ["43", sol(0.5)],
      ["45", sol(0.12)],
    ]);
    expect([p.recorded, p.recorded_campaigns, p.open_low, p.open_campaigns]).toEqual([sol(1.84), "4", "0", "0"]);
  });
});
