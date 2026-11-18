/**
 * Purpose: row 10 of TP section 3.4.10 (T17; X0.5, opening half): a retried opening with the same
 *          id fails on the existing account and charges nothing twice, while an address funded in
 *          advance does not block an opening (the question marker's included); and when entries close and how
 *          long the review lasts, from the schedule section (V5-PROGRAM-SPEC section 5.4, through the program).
 * Version: 0.1.0 (Sprint 24: the schedule section's tables; the marker funded in advance)
 * Sprint:  02 (pot core on Pinocchio), lane D; 24. Runs after the SBF build (Wave 2).
 */
import { describe, expect, test } from "bun:test";
import { lamports } from "@solana/kit";

import { newId, openingLamports, readCampaign, readConfig, SOL_CHARGED } from "./flows";
import { tryHouseOpen } from "./free-openings";
import { openArgs, openingWorld, rents, split, tryOpen } from "./opening";
import * as P from "./program";
import { questionMarkerOf } from "./question";
import { balance, expectError, expectOk, now } from "./setup";

describe("retried opening fails on its id", () => {
  test("the same id twice: AlreadyInitialized, and nothing charged twice", async () => {
    const w = await openingWorld();
    const first = await tryOpen(w, w.creator);
    expectOk(first.sent);
    const afterFirst = { creator: balance(w, w.creator.address), vault: balance(w, first.vault) };

    // A rebuilt transaction reuses the saved id (T17), whoever signs it.
    const retry = await tryOpen(w, w.creator, { id: first.args.id, deadlineAt: first.args.deadlineAt });
    expectError(retry.sent, "AlreadyInitialized");
    // A team key's house opening with the same id meets the same account (Sprint 25: its free opening).
    const byTeam = await tryHouseOpen(w, w.team, { id: first.args.id });
    expectError(byTeam.sent, "AlreadyInitialized");

    expect(balance(w, w.creator.address)).toBe(afterFirst.creator);
    expect(balance(w, first.vault)).toBe(afterFirst.vault);
    expect((await readConfig(w)).open_campaigns).toBe(1);
    expect(readCampaign(w, first.campaign).creator).toBe(w.creator.address);
  });

  test("a campaign address funded in advance still opens, topped up to its rent", async () => {
    const w = await openingWorld();
    const id = newId();
    const prefunded = 1_000_000n;
    w.client.svm.airdrop(await P.campaignPda(id), lamports(prefunded));
    const before = balance(w, w.creator.address);
    const { sent, campaign, vault } = await tryOpen(w, w.creator, { id });
    expectOk(sent);
    const rent = rents(w);
    const paid = openingLamports(500n, SOL_CHARGED);
    expect(balance(w, campaign)).toBe(rent.campaign);
    expect(before - balance(w, w.creator.address)).toBe(rent.campaign - prefunded + rent.vault + rent.question + paid);
    expect(balance(w, vault)).toBe(rent.vault + paid);
    expect(readCampaign(w, campaign)).toMatchObject({ tag: 2, id, creator: w.creator.address });
  });

  test("a vault address funded in advance still opens; the surplus is never bookkept (I15)", async () => {
    const w = await openingWorld();
    const id = newId();
    const prefunded = 2n * P.SOL;
    w.client.svm.airdrop(await P.vaultPda(await P.campaignPda(id)), lamports(prefunded));
    const before = balance(w, w.creator.address);
    const { sent, campaign, vault } = await tryOpen(w, w.creator, { id });
    expectOk(sent);
    const rent = rents(w);
    const { paid, prize, fee } = split(openingLamports(500n, SOL_CHARGED));
    // Already above its rent, the vault needs no top-up: the creator pays the campaign's and the marker's rents.
    expect(before - balance(w, w.creator.address)).toBe(rent.campaign + rent.question + paid);
    expect(balance(w, vault)).toBe(prefunded + paid);
    const stored = readCampaign(w, campaign);
    expect(stored).toMatchObject({ opening_paid_lamports: paid, prize_lamports: prize, opening_fee_lamports: fee });
    expect(stored).toMatchObject({ pool_yes: 0n, pool_no: 0n });
  });

  test("a question marker's address funded in advance still opens, topped up to its rent", async () => {
    const w = await openingWorld();
    const args = openArgs(w);
    const marker = await questionMarkerOf({ ...args, kind: 0, direction: 0, metric: P.BTC_USD_ACCOUNT, epoch: 0n });
    w.client.svm.airdrop(marker, lamports(1_000n));
    const { sent, campaign } = await tryOpen(w, w.creator, args);
    expectOk(sent);
    expect(balance(w, marker)).toBe(rents(w).question);
    expect(readCampaign(w, campaign).question).toBe(marker);
  });
});

describe("the schedule: when entries close and how long the review lasts", () => {
  test("V5-PROGRAM-SPEC section 5.4: entries close by the table, and every campaign reviews for 12 hours, from 15 minutes to 200 days", async () => {
    const w = await openingWorld();
    const MIN = 60n;
    // (duration, entries close this long before the deadline, the review window copied: 12 hours whatever the
    // duration, the default schedule's equal bounds since 2026-11-17)
    const rows: [bigint, bigint, number][] = [
      [15n * MIN, 225n, 43_200],
      [30n * MIN, 450n, 43_200],
      [P.HOUR, 15n * MIN, 43_200],
      [P.DAY, 6n * P.HOUR, 43_200],
      [3n * P.DAY, 18n * P.HOUR, 43_200],
      [7n * P.DAY, P.DAY, 43_200],
      [30n * P.DAY, 36n * P.HOUR, 43_200],
      [90n * P.DAY, 108n * P.HOUR, 43_200],
      [200n * P.DAY, 7n * P.DAY, 43_200],
    ];
    for (const [duration, lead, review] of rows) {
      const opensAt = now(w.client);
      const deadlineAt = opensAt + duration;
      const { sent, campaign } = await tryHouseOpen(w, w.team, { deadlineAt });
      expectOk(sent);
      const stored = readCampaign(w, campaign);
      expect([stored.opens_at, stored.deadline_at - stored.entries_close_at]).toEqual([opensAt, lead]);
      expect([stored.deadline_at, stored.review_window_secs]).toEqual([deadlineAt, review]);
      expect([stored.contest_stage1_secs, stored.contest_stage2_secs]).toEqual([86_400, 172_800]);
    }
  });
});
